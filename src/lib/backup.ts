/** Backup storage, backup window and restore time. */

export interface BackupInput {
  /** Data to protect, TB. */
  source: number;
  /** Percent of the data that changes per day. */
  change: number;
  /** Percent saved by compression and deduplication. */
  reduction: number;
  /** Growth until the end of the planning period, percent. */
  growth: number;
  daily: number;
  weekly: number;
  monthly: number;
  yearly: number;
  /** Full backups share unchanged blocks (XFS reflink or ReFS block cloning). */
  cloning: boolean;
  /** Free working space on top, percent. */
  headroom: number;
  /** MB/s */
  backupSpeed: number;
  restoreSpeed: number;
  /** Mbit/s to the second site. 0 = none. */
  link: number;
}

export interface BackupResult {
  full: number;
  increment: number;
  parts: { label: string; tb: number; points: number }[];
  /** All restore points, TB. */
  data: number;
  repository: number;
  /** Hours */
  fullTime: number;
  incrementTime: number;
  restoreTime: number;
  firstCopy: number;
  dailyCopy: number;
}

const hours = (tb: number, mbPerSecond: number) => (tb * 1e6) / mbPerSecond / 3600;

export function planBackup(i: BackupInput): BackupResult {
  const source = i.source * (1 + i.growth / 100);
  const keep = 1 - i.reduction / 100;
  const c = i.change / 100;
  const full = source * keep;
  const increment = source * c * keep;

  // An older period only counts for points that the newer one does not already cover.
  const weeks = i.weekly;
  const months = Math.max(0, i.monthly - Math.floor((i.weekly * 7) / 30));
  const years = Math.max(0, i.yearly - Math.floor((i.monthly * 30) / 365));
  /** What a full backup adds: everything, or with cloning only what changed since the previous one. */
  const cost = (days: number) => (i.cloning ? full * (1 - (1 - c) ** days) : full);
  const older = (n: number, days: number, covered: number) => (i.cloning ? Math.max(0, n - Math.floor(covered / days)) : n);
  const w = older(weeks, 7, i.daily);
  const parts = [
    { label: 'Daily chain (one full, the rest incremental)', tb: i.daily > 0 ? full + (i.daily - 1) * increment : 0, points: i.daily },
    { label: 'Weekly full backups', tb: w * cost(7), points: weeks },
    { label: 'Monthly full backups', tb: months * cost(30), points: i.monthly },
    { label: 'Yearly full backups', tb: years * cost(365), points: i.yearly },
  ].filter((p) => p.points > 0);
  // Without a daily chain, one complete copy still has to exist.
  if (!i.daily && i.cloning && parts.length) parts[0].tb += full;
  const data = parts.reduce((n, p) => n + p.tb, 0);
  return {
    full,
    increment,
    parts,
    data,
    repository: data * (1 + i.headroom / 100),
    fullTime: hours(source, i.backupSpeed),
    incrementTime: hours(source * c, i.backupSpeed),
    restoreTime: hours(source, i.restoreSpeed),
    firstCopy: i.link ? hours(full, i.link / 8) : 0,
    dailyCopy: i.link ? hours(increment, i.link / 8) : 0,
  };
}

export function formatHours(h: number): string {
  if (h < 1 / 60) return 'under a minute';
  if (h < 2) return `${Math.round(h * 60)} minutes`;
  if (h < 72) return `${Number(h.toFixed(1))} hours`;
  return `${Number((h / 24).toFixed(1))} days`;
}
