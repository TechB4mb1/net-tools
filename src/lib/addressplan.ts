/** Find free space in address blocks that are partly in use, and place new subnets into it. */
import { bitsOf, formatIP, ParseError } from './ip';
import { blockSize, formatPrefix, formatRange, parseCIDR, parseList, parseRangeOrPrefix, prefixLast, prefixToRange, rangeToPrefixes, mergeRanges, relation, summarize, type ListEntry, type Prefix, type Range } from './prefix';
import { lengthForHosts, usableHosts } from './vlsm';

export interface RequestRow {
  name: string;
  vlan: string;
  /** A host count ("50") or a prefix length ("/26" or "/64"). */
  size: string;
}

export const blankRequest: RequestRow = { name: '', vlan: '', size: '' };

export interface UsedEntry {
  range: Range;
  name: string;
}

export const parseBlock = (s: string): Prefix => {
  const c = parseCIDR(s);
  if (c.len === bitsOf(c.ip.version)) throw new ParseError(`"${s}": add a prefix length, such as /16`);
  return c.prefix;
};

/** "10.0.0.0/24 USERS" or "10.0.0.10 - 10.0.0.20 printers". */
export function parseUsed(s: string): UsedEntry {
  const m = s.trim().match(/^(\S+\s*-\s*[0-9a-f.:]+(?=\s|$)|\S+(?:\s+255\.[\d.]+)?)\s*(.*)$/i)!;
  return { range: parseRangeOrPrefix(m[1]), name: m[2].trim() };
}

export interface Placement {
  row: number;
  name: string;
  vlan: string;
  prefix?: Prefix;
  /** The extra /64 for the same segment. */
  v6?: Prefix;
  usable?: bigint;
  error?: string;
}

export interface BlockUse {
  block: Prefix;
  used: bigint;
  planned: bigint;
  total: bigint;
  /** Free space after the new subnets are placed, as aligned prefixes. */
  free: Prefix[];
}

export interface AddressPlan {
  blocks: ListEntry<Prefix>[];
  used: ListEntry<UsedEntry>[];
  /** Used entries that share addresses with another one or lie outside every block. */
  warnings: string[];
  placements: Placement[];
  use: BlockUse[];
}

/** Parts of `r` that are not covered by `taken` (merged and sorted). */
function subtract(r: Range, taken: Range[]): Range[] {
  const out: Range[] = [];
  let start = r.start;
  for (const t of taken) {
    if (t.version !== r.version || t.end < r.start || t.start > r.end) continue;
    if (t.start > start) out.push({ version: r.version, start, end: t.start - 1n });
    if (t.end + 1n > start) start = t.end + 1n;
  }
  if (start <= r.end) out.push({ version: r.version, start, end: r.end });
  return out;
}

function sizeOf(row: RequestRow, p2p31: boolean): { version: 4 | 6; len: number } {
  const s = row.size.trim();
  const m = s.match(/^\/(\d{1,3})$/);
  if (m) {
    const len = Number(m[1]);
    if (len > 128) throw new ParseError('A prefix length is at most /32 for IPv4 and /128 for IPv6.');
    return { version: len > 32 ? 6 : 4, len };
  }
  if (!/^\d+$/.test(s)) throw new ParseError('Enter a number of hosts, or a length such as /24.');
  return { version: 4, len: lengthForHosts(Number(s), { p2p31 }) };
}

/** Take the smallest free block that fits, so large ones stay whole. */
function take(free: Prefix[], version: 4 | 6, len: number): Prefix | undefined {
  let best = -1;
  free.forEach((f, i) => {
    if (f.version === version && f.len <= len && (best < 0 || f.len > free[best].len)) best = i;
  });
  if (best < 0) return undefined;
  const [block] = free.splice(best, 1);
  const prefix: Prefix = { version, network: block.network, len };
  const start = block.network + blockSize(version, len);
  if (start <= prefixLast(block)) free.splice(best, 0, ...rangeToPrefixes({ version, start, end: prefixLast(block) }));
  return prefix;
}

export function planAddresses(blockText: string, usedText: string, rows: RequestRow[], opts: { p2p31: boolean; with6: boolean }): AddressPlan {
  const blocks = parseList(blockText, parseBlock);
  const used = parseList(usedText, parseUsed);
  const bases = summarize(blocks.flatMap((b) => (b.value ? [prefixToRange(b.value)] : [])));
  const entries = used.flatMap((u) => (u.value ? [u.value] : []));
  const warnings: string[] = [];
  const label = (u: UsedEntry) => {
    const [p, ...more] = rangeToPrefixes(u.range);
    return `${more.length ? formatRange(u.range) : formatPrefix(p)}${u.name ? ` (${u.name})` : ''}`;
  };
  entries.forEach((u, i) => {
    const other = entries.slice(0, i).find((o) => ['equal', 'partial'].includes(relation(o.range, u.range)));
    if (other) warnings.push(`${label(u)} overlaps ${label(other)}.`);
    if (bases.length && !bases.some((b) => relation(prefixToRange(b), u.range) !== 'disjoint')) warnings.push(`${label(u)} is outside your blocks.`);
  });

  const taken = mergeRanges(entries.map((u) => u.range));
  const free = bases.flatMap((b) => subtract(prefixToRange(b), taken).flatMap(rangeToPrefixes));
  const placements: Placement[] = rows.map((r, row) => ({ row, name: r.name.trim(), vlan: r.vlan.trim() }));
  const wanted = rows.flatMap((r, row) => {
    try {
      return [{ row, ...sizeOf(r, opts.p2p31) }];
    } catch (e) {
      placements[row].error = (e as Error).message;
      return [];
    }
  });
  // Largest first, so small subnets do not break up the space a large one needs.
  for (const w of [...wanted].sort((a, b) => a.len - b.len || a.row - b.row)) {
    const p = placements[w.row];
    if (!bases.some((b) => b.version === w.version)) {
      p.error = `None of your blocks is IPv${w.version}.`;
      continue;
    }
    p.prefix = take(free, w.version, w.len);
    if (p.prefix && w.version === 4) p.usable = usableHosts(w.len);
    if (!p.prefix) p.error = `No free /${w.len} left.`;
  }
  // IPv6 in row order, so the /64s follow the list.
  if (opts.with6 && bases.some((b) => b.version === 6)) {
    for (const p of placements) if (p.prefix?.version === 4) p.v6 = take(free, 6, 64);
  }

  const inBlock = (b: Prefix, r: Range): bigint => {
    const x = prefixToRange(b);
    if (relation(x, r) === 'disjoint') return 0n;
    return (r.end < x.end ? r.end : x.end) - (r.start > x.start ? r.start : x.start) + 1n;
  };
  const planned = placements.flatMap((p) => [p.prefix, p.v6].filter((x): x is Prefix => !!x)).map(prefixToRange);
  const use = bases.map((block): BlockUse => {
    const sum = (list: Range[]) => list.reduce((n, r) => n + inBlock(block, r), 0n);
    const left = free.filter((f) => relation(prefixToRange(block), prefixToRange(f)) !== 'disjoint');
    return { block, used: sum(taken), planned: sum(planned), total: blockSize(block.version, block.len), free: rangesSorted(left) };
  });
  return { blocks, used, warnings, placements, use };
}

const rangesSorted = (list: Prefix[]): Prefix[] => summarize(list.map(prefixToRange));

/** First or last usable address of a subnet, with its length. */
export function gatewayOf(p: Prefix, which: 'first' | 'last'): string {
  const p2p = p.len >= bitsOf(p.version) - 1;
  // The first IPv6 address is the subnet-router anycast address. IPv6 has no broadcast address.
  const value = which === 'first' ? p.network + (p2p ? 0n : 1n) : prefixLast(p) - (p2p || p.version === 6 ? 0n : 1n);
  return `${formatIP({ version: p.version, value })}/${p.len}`;
}

/** VLAN lines for the config generator: "10 USERS 10.0.0.1/24". A missing ID becomes "?". */
export const vlanLines = (placements: Placement[], which: 'first' | 'last'): string =>
  placements
    .filter((p) => p.prefix)
    .map((p) => [p.vlan || '?', p.name.replace(/[\s/:#]+/g, '_'), gatewayOf(p.prefix!, which), p.v6 && gatewayOf(p.v6, which)].filter(Boolean).join(' '))
    .join('\n');

/** The new entries in the format of the "in use" list. */
export const usedLines = (placements: Placement[]): string =>
  placements
    .flatMap((p) => [p.prefix, p.v6].filter((x): x is Prefix => !!x).map((x) => [formatPrefix(x), p.name, p.vlan && `VLAN ${p.vlan}`].filter(Boolean).join(' ')))
    .join('\n');
