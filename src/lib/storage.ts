/** Usable capacity of RAID, ZFS, Ceph and vSAN. Sizes in terabytes (TB, 10^12 bytes), as drives are sold. */

export type StorageKind = 'raid' | 'zfs' | 'ceph' | 'vsan';

export interface Layout {
  id: string;
  label: string;
  /** Drives per group for RAID and ZFS, hosts for Ceph and vSAN. */
  min: number;
  /** Failures survived in every case. */
  survives: number;
  /** Usable share for a group of n. */
  share: (n: number) => number;
  /** Mirrors need an even number of drives. */
  even?: boolean;
  note?: string;
}

const parity = (id: string, label: string, p: number, min: number, note?: string): Layout => ({ id, label, min, survives: p, share: (n) => (n - p) / n, note });
const fixed = (id: string, label: string, min: number, survives: number, share: number, note?: string): Layout => ({ id, label, min, survives, share: () => share, note });

export const LAYOUTS: Record<StorageKind, Layout[]> = {
  raid: [
    parity('raid6', 'RAID 6 (two parity drives)', 2, 4),
    { id: 'raid10', label: 'RAID 10 (striped mirrors)', min: 4, survives: 1, share: () => 0.5, even: true, note: 'A second failure is survived only if it hits another mirror pair.' },
    { id: 'raid1', label: 'RAID 1 (mirror of two)', min: 2, survives: 1, share: (n) => 1 / n },
    parity('raid5', 'RAID 5 (one parity drive)', 1, 3, 'While a drive is rebuilt there is no protection. With large drives this takes long, so RAID 6 is the safer choice.'),
    { id: 'raid0', label: 'RAID 0 (no protection)', min: 1, survives: 0, share: () => 1, note: 'One failed drive loses everything.' },
  ],
  zfs: [
    parity('raidz2', 'RAIDZ2 (two parity drives)', 2, 4),
    { id: 'mirror', label: 'Mirror of two', min: 2, survives: 1, share: (n) => 1 / n, note: 'The best choice for virtual machines, because every mirror adds random write speed.' },
    parity('raidz3', 'RAIDZ3 (three parity drives)', 3, 5),
    parity('raidz1', 'RAIDZ1 (one parity drive)', 1, 3, 'While a drive is rebuilt there is no protection.'),
  ],
  ceph: [
    fixed('r3', 'Replica 3, minimum 2', 3, 2, 1 / 3, 'With two hosts down, the data is still there, but writes stop until a second copy exists again.'),
    fixed('ec42', 'Erasure coding 4+2', 6, 2, 4 / 6, 'Slower for small writes than replicas. Needs one host per part.'),
    fixed('ec22', 'Erasure coding 2+2', 4, 2, 0.5),
    fixed('r2', 'Replica 2 (not recommended)', 2, 1, 0.5, 'During a repair a single further error loses data.'),
  ],
  vsan: [
    fixed('ftt1-mirror', 'One failure, mirror (RAID 1)', 3, 1, 0.5),
    fixed('ftt1-r5', 'One failure, RAID 5 (3+1, original storage architecture)', 4, 1, 0.75),
    fixed('ftt1-r5s', 'One failure, RAID 5 (2+1, Express Storage Architecture)', 3, 1, 2 / 3),
    fixed('ftt1-r5l', 'One failure, RAID 5 (4+1, Express Storage Architecture)', 6, 1, 0.8),
    fixed('ftt2-r6', 'Two failures, RAID 6 (4+2)', 6, 2, 4 / 6),
    fixed('ftt2-mirror', 'Two failures, mirror (RAID 1)', 5, 2, 1 / 3),
  ],
};

export interface StorageInput {
  kind: StorageKind;
  layout: string;
  /** Size of one drive in TB. */
  size: number;
  /** RAID and ZFS: drives per group. Ceph and vSAN: drives per host. */
  drives: number;
  /** RAID and ZFS: groups in the pool. Ceph and vSAN: hosts. */
  groups: number;
  spares: number;
  /** Percent to keep free. Ceph works this out from the repair space instead. */
  reserve: number;
  /** Speed at which one drive is rebuilt, MB/s. */
  rebuild: number;
}

export interface StorageResult {
  raw: number;
  /** After protection, before keeping space free. */
  net: number;
  /** What you should plan to fill. */
  usable: number;
  fill: number;
  share: number;
  survives: number;
  drives: number;
  rebuildHours: number;
  notes: string[];
  error?: string;
}

/** Ceph stops moving data to a disk that is this full, so a repair has to end below it. */
const CEPH_BACKFILLFULL = 0.9;

export function capacity(i: StorageInput): StorageResult {
  const layout = LAYOUTS[i.kind].find((l) => l.id === i.layout) ?? LAYOUTS[i.kind][0];
  const hosts = i.kind === 'ceph' || i.kind === 'vsan';
  const n = hosts ? i.groups : i.drives;
  const data = i.drives * i.groups;
  const raw = data * i.size;
  const share = layout.share(n);
  const notes: string[] = [];
  let error: string | undefined;
  if (n < layout.min) error = `${layout.label} needs at least ${layout.min} ${hosts ? 'hosts' : 'drives per group'}.`;
  else if (layout.even && n % 2) error = `${layout.label} needs an even number of drives.`;
  if (layout.note) notes.push(layout.note);

  let fill = 1 - i.reserve / 100;
  if (i.kind === 'ceph') {
    // After the largest failure that Ceph repairs by itself, the rest has to stay below the backfill limit.
    const pieces = i.layout === 'r2' ? 2 : i.layout === 'r3' ? 3 : i.layout === 'ec22' ? 4 : 6;
    if (i.groups > pieces) {
      fill = (CEPH_BACKFILLFULL * (i.groups - 1)) / i.groups;
      notes.push('The plan leaves room to rebuild one lost host on the others.');
    } else {
      fill = i.drives > 1 ? (CEPH_BACKFILLFULL * (i.drives - 1)) / i.drives : 0.5;
      notes.push(`With ${i.groups} hosts, the parts of a lost host have nowhere to go: the pool runs with less protection until the host is back. The plan leaves room to rebuild one lost disk inside its host. One more host would allow a full repair.`);
    }
    if (data < 12) notes.push('Proxmox recommends at least 12 disks for a small cluster.');
  } else if (i.kind === 'vsan') {
    if (i.groups === layout.min) notes.push('With the minimum number of hosts, vSAN cannot restore the protection after a host failure. Plan one more host.');
  } else {
    if (!i.spares) notes.push('No spare drive: the rebuild starts only after someone replaces the failed one.');
    if (i.drives > 12 && !['raid10', 'raid0'].includes(i.layout)) notes.push('More than 12 drives in one group make a rebuild slow and risky. Use several smaller groups.');
  }
  return {
    raw: raw + i.spares * i.size,
    net: raw * share,
    usable: raw * share * fill,
    fill,
    share,
    survives: layout.survives,
    drives: data + i.spares,
    rebuildHours: (i.size * 1e6) / i.rebuild / 3600,
    notes,
    error,
  };
}

/** Terabytes to tebibytes, the unit most systems show. */
export const toTiB = (tb: number): number => (tb * 1e12) / 2 ** 40;
export const toTB = (tib: number): number => (tib * 2 ** 40) / 1e12;
