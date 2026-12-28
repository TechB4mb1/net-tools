import { NumField, useNum } from '../components/number';
import { Card, ErrorText, Notice, Select, Stat, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { fmt } from '../lib/rows';
import { formatHours } from '../lib/backup';
import { capacity, LAYOUTS, toTiB, type StorageInput, type StorageKind } from '../lib/storage';

const KINDS: { value: StorageKind; label: string }[] = [
  { value: 'raid', label: 'RAID controller or Linux RAID' },
  { value: 'zfs', label: 'ZFS (Proxmox, TrueNAS)' },
  { value: 'ceph', label: 'Ceph (Proxmox cluster)' },
  { value: 'vsan', label: 'VMware vSAN' },
];
const RESERVE: Record<StorageKind, number> = { raid: 10, zfs: 20, ceph: 0, vsan: 30 };

const size = (tb: number) => `${fmt(tb)} TB`;
const tib = (tb: number) => `${fmt(toTiB(tb))} TiB`;

export default function StorageCapacity() {
  const [kindRaw, setKind] = useQueryState('kind', 'raid');
  const kind = KINDS.some((k) => k.value === kindRaw) ? (kindRaw as StorageKind) : 'raid';
  // A new key per kind, so each one starts with its own defaults.
  return <Capacity key={kind} kind={kind} setKind={setKind} />;
}

function Capacity({ kind, setKind }: { kind: StorageKind; setKind: (k: string) => void }) {
  const hosts = kind === 'ceph' || kind === 'vsan';
  const [layoutRaw, setLayout] = useQueryState('layout', '');
  const layouts = LAYOUTS[kind];
  const layout = layouts.some((l) => l.id === layoutRaw) ? layoutRaw : layouts[0].id;
  const drive = useNum('size', 3.84, { min: 0.01, max: 1000 });
  const drives = useNum('drives', hosts ? 4 : 8, { min: 1, max: 200, whole: true });
  const groups = useNum('groups', hosts ? 4 : 1, { min: 1, max: 200, whole: true });
  const spares = useNum('spares', hosts ? 0 : 1, { max: 100, whole: true });
  const reserve = useNum('reserve', RESERVE[kind], { max: 90 });
  const rebuild = useNum('rebuild', 150, { min: 1 });

  const input: StorageInput = { kind, layout, size: drive.value, drives: drives.value, groups: groups.value, spares: hosts ? 0 : spares.value, reserve: reserve.value, rebuild: rebuild.value };
  const r = capacity(input);

  return (
    <>
      <ToolHeader title="Storage capacity">How much space is left after protection and free space, for RAID, ZFS, Ceph and vSAN, and what the system survives.</ToolHeader>
      <Card>
        <div className="row">
          <Select label="System" value={kind} onChange={setKind} options={KINDS} />
          <Select label="Protection" value={layout} onChange={setLayout} options={layouts.map((l) => ({ value: l.id, label: l.label }))} />
        </div>
        <div className="row">
          <NumField label="Size of one drive, TB" state={drive} />
          <NumField label={hosts ? 'Data drives per host' : 'Drives per group'} state={drives} />
          <NumField label={hosts ? 'Hosts' : 'Groups in the pool'} state={groups} />
          {!hosts && <NumField label="Spare drives" state={spares} />}
        </div>
        <div className="row">
          {kind !== 'ceph' && <NumField label="Keep free, %" state={reserve} hint={kind === 'zfs' ? 'ZFS gets slow when it is almost full' : kind === 'vsan' ? 'For repairs and maintenance' : 'For growth and snapshots'} />}
          <NumField label="Rebuild speed, MB/s" state={rebuild} hint="Slower while the system is in use" />
        </div>
      </Card>
      {r.error ? (
        <ErrorText>{r.error}</ErrorText>
      ) : (
        <Card title="Result">
          <div className="stats">
            <Stat label="Plan to fill at most" value={size(r.usable)} sub={tib(r.usable)} />
            <Stat label="After protection" value={size(r.net)} sub={`${tib(r.net)}, ${fmt(r.share * 100)} % of the drives`} />
            <Stat label="Bought" value={size(r.raw)} sub={`${r.drives} drives`} />
            <Stat label="Survives in any case" value={`${r.survives} ${hosts ? (r.survives === 1 ? 'host' : 'hosts') : r.survives === 1 ? 'drive' : 'drives'}`} sub={hosts || input.groups === 1 ? undefined : 'per group'} />
            <Stat label="Rebuild of one drive" value={formatHours(r.rebuildHours)} sub="at the speed above" />
          </div>
          {kind === 'ceph' && <p>Fill Ceph to at most {fmt(r.fill * 100)} %. It warns at 85 % and stops all writes at 95 %.</p>}
          {r.notes.map((n) => (
            <Notice key={n} tone={/loses|no protection|cannot|nowhere|slow and risky/.test(n) ? 'warn' : 'info'}>
              {n}
            </Notice>
          ))}
          <p className="hint">Drives are sold in TB (10¹² bytes), most systems show TiB (2⁴⁰ bytes). File system overhead of a few percent is not included. Protection against failed drives does not replace a backup.</p>
        </Card>
      )}
    </>
  );
}
