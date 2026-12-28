/** Availability of a chain of components, some of them redundant. */
import { num } from './rows';

export interface PartRow {
  name: string;
  /** Percent, such as 99.9. */
  availability: string;
  /** Installed units. */
  count: string;
  /** Units that have to work. */
  needed: string;
}

export const blankPart: PartRow = { name: '', availability: '', count: '1', needed: '1' };

export const MINUTES_PER_YEAR = 365.25 * 24 * 60;

export interface Part {
  row: number;
  name: string;
  /** Unavailability of the whole group. Kept instead of the availability, because 1 - 1e-12 loses digits. */
  down: number;
  count: number;
  needed: number;
}

/** Probability that fewer than `k` of `n` independent units work, when each one is down with probability `q`. */
export function groupDown(q: number, n: number, k: number): number {
  let total = 0;
  for (let failed = n - k + 1; failed <= n; failed++) total += choose(n, failed) * q ** failed * (1 - q) ** (n - failed);
  return Math.min(1, total);
}

function choose(n: number, k: number): number {
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

export function parsePart(r: PartRow, row: number): { part?: Part; error?: string; todo?: boolean } {
  const a = num(r.availability);
  const count = Number(r.count || '1');
  const needed = Number(r.needed || '1');
  if (!r.availability.trim()) return { error: 'Enter the availability of one unit in percent.', todo: true };
  if (Number.isNaN(a) || a <= 0 || a > 100) return { error: 'The availability has to be above 0 and at most 100 percent.' };
  if (!Number.isInteger(count) || count < 1 || count > 50) return { error: 'The number of units has to be from 1 to 50.' };
  if (!Number.isInteger(needed) || needed < 1 || needed > count) return { error: 'The needed units have to be from 1 to the number installed.' };
  return { part: { row, name: r.name.trim() || `Component ${row + 1}`, down: groupDown(1 - a / 100, count, needed), count, needed } };
}

/** All parts have to work. */
export const chainDown = (parts: { down: number }[]): number => 1 - parts.reduce((up, p) => up * (1 - p.down), 1);

/** "99.95 %", with enough digits to tell apart the nines. */
export function formatPercent(down: number): string {
  if (down <= 0) return '100 %';
  const digits = Math.min(12, Math.max(1, Math.ceil(-Math.log10(down)) + 0));
  return `${Number((100 * (1 - down)).toFixed(Math.max(2, digits)))} %`;
}

export function formatMinutes(m: number): string {
  if (m <= 0) return 'none';
  if (m < 1) return `${Number((m * 60).toPrecision(2))} seconds`;
  if (m < 120) return `${Number(m.toPrecision(3))} minutes`;
  if (m < 2880) return `${Number((m / 60).toPrecision(3))} hours`;
  return `${Number((m / 1440).toPrecision(3))} days`;
}

/** Availability from the mean time between failures and the mean time to repair, both in hours. */
export const fromMtbf = (mtbf: number, mttr: number): number => (mtbf / (mtbf + mttr)) * 100;
