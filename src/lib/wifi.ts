/** Wi-Fi channel plans (EU and US) and radio power conversion. */
import { ParseError } from './ip';

export type Band = '2.4' | '5' | '6';
export type Region = 'eu' | 'us';

export const REGIONS = [
  { value: 'eu', label: 'Europe (ETSI)' },
  { value: 'us', label: 'United States (FCC)' },
] as const;

export const BANDS = [
  { value: '2.4', label: '2.4 GHz', widths: [20, 40] },
  { value: '5', label: '5 GHz', widths: [20, 40, 80, 160] },
  { value: '6', label: '6 GHz', widths: [20, 40, 80, 160, 320] },
] as const;

/** A range of 20 MHz channels sharing the same rules. */
interface Segment {
  band: Band;
  first: number;
  last: number;
  dfs?: boolean;
  indoor?: boolean;
  /** Maximum EIRP in dBm. A function where the limit depends on the channel width. */
  eirp: number | ((width: number) => number);
}

const PLANS: Record<Region, Segment[]> = {
  eu: [
    { band: '2.4', first: 1, last: 13, eirp: 20 },
    { band: '5', first: 36, last: 48, indoor: true, eirp: 23 },
    { band: '5', first: 52, last: 64, indoor: true, dfs: true, eirp: 23 },
    { band: '5', first: 100, last: 140, dfs: true, eirp: 30 },
    { band: '6', first: 1, last: 93, indoor: true, eirp: 23 },
  ],
  us: [
    { band: '2.4', first: 1, last: 11, eirp: 36 },
    { band: '5', first: 36, last: 48, eirp: 36 },
    { band: '5', first: 52, last: 64, dfs: true, eirp: 30 },
    { band: '5', first: 100, last: 144, dfs: true, eirp: 30 },
    { band: '5', first: 149, last: 165, eirp: 36 },
    // Low-power indoor: 5 dBm/MHz, so wider channels may use more power, up to 30 dBm.
    { band: '6', first: 1, last: 233, indoor: true, eirp: (w) => Math.min(30, Math.round(5 + 10 * Math.log10(w))) },
  ],
};

export interface Channel {
  band: Band;
  /** Center channel number, which names the whole block at this width. */
  number: number;
  width: number;
  /** MHz */
  center: number;
  low: number;
  high: number;
  /** The 20 MHz channels it is made of, any of which can be the primary. */
  members: number[];
  dfs: boolean;
  /** 5600-5650 MHz weather radar range in Europe: 10 minute radar check instead of 1. */
  longCac: boolean;
  indoor: boolean;
  maxEirp: number;
}

const BASE: Record<Band, number> = { '2.4': 2407, '5': 5000, '6': 5950 };

export const centerFrequency = (band: Band, channel: number): number => BASE[band] + 5 * channel;

/** First 20 MHz channel of each wide block, as multiples of `width` from these anchors. */
const ANCHORS: Record<'5' | '6', number[]> = { '5': [36, 100, 149], '6': [1] };

export function channelPlan(region: Region, band: Band, width: number): Channel[] {
  const segments = PLANS[region].filter((s) => s.band === band);
  const find = (ch: number) => segments.find((s) => ch >= s.first && ch <= s.last);
  const step = band === '2.4' ? 1 : 4;
  const count = width / 20;
  const starts: number[] = [];
  if (band === '2.4') {
    for (let c = segments[0].first; c <= segments[0].last; c++) starts.push(c);
  } else {
    for (const [i, anchor] of ANCHORS[band].entries()) {
      const end = ANCHORS[band][i + 1] ?? 254;
      // 320 MHz blocks overlap by half (320-1 and 320-2 in the standard).
      const stride = (width === 320 ? count / 2 : count) * 4;
      for (let c = anchor; c < end; c += stride) starts.push(c);
    }
  }
  const out: Channel[] = [];
  for (const start of starts) {
    // 2.4 GHz: 40 MHz is two 20 MHz channels four numbers apart.
    const members = Array.from({ length: count }, (_, i) => start + i * 4);
    const rules = members.map(find);
    if (rules.some((r) => !r)) continue;
    const number = start + (count - 1) * 2;
    const center = centerFrequency(band, number);
    const low = center - width / 2;
    const high = center + width / 2;
    const dfs = rules.some((r) => r!.dfs);
    out.push({
      band,
      number,
      width,
      center,
      low,
      high,
      members: step === 1 && width === 20 ? [start] : members,
      dfs,
      longCac: region === 'eu' && dfs && low < 5650 && high > 5600,
      indoor: rules.some((r) => r!.indoor),
      maxEirp: Math.min(...rules.map((r) => (typeof r!.eirp === 'function' ? r!.eirp(width) : r!.eirp))),
    });
  }
  return out;
}

export const channelsOverlap = (a: Channel, b: Channel): boolean => a.low < b.high && b.low < a.high;

/** Largest set of channels that do not touch each other's spectrum (greedy, lowest first). */
export function nonOverlapping(channels: Channel[]): Channel[] {
  const out: Channel[] = [];
  for (const c of [...channels].sort((a, b) => a.high - b.high)) {
    if (!out.length || c.low >= out[out.length - 1].high) out.push(c);
  }
  return out;
}

/** The set normally used for planning. 2.4 GHz keeps the usual 1/6/11 so it fits in with neighbors. */
export function recommendedSet(channels: Channel[]): Channel[] {
  if (channels[0]?.band === '2.4' && channels[0].width === 20) return channels.filter((c) => [1, 6, 11].includes(c.number));
  return nonOverlapping(channels);
}

/** Read "36", "36/80" or "42/80": a primary or center channel with an optional width. */
export function parseInUse(input: string, region: Region, band: Band): Channel {
  const m = input.trim().match(/^(\d+)(?:\s*[/@]\s*(\d+))?$/);
  if (!m) throw new ParseError(`Cannot read "${input}": use a channel, or channel/width such as 36/80`);
  const number = Number(m[1]);
  const width = Number(m[2] ?? 20);
  if (!(BANDS.find((b) => b.value === band)!.widths as readonly number[]).includes(width)) throw new ParseError(`${width} MHz is not a channel width in the ${band} GHz band`);
  const plan = channelPlan(region, band, width);
  const found = plan.find((c) => c.number === number) ?? plan.find((c) => c.members.includes(number));
  if (!found) throw new ParseError(`Channel ${number} at ${width} MHz is not available in this region and band`);
  return found;
}

export interface Occupancy {
  channel: Channel;
  /** Neighbors on exactly this channel: airtime is shared fairly. */
  same: number;
  /** Neighbors covering only part of it, or reaching in from the side. */
  partial: number;
}

export function occupancy(channels: Channel[], inUse: Channel[]): Occupancy[] {
  return channels.map((channel) => {
    const hits = inUse.filter((u) => channelsOverlap(channel, u));
    const same = hits.filter((u) => u.number === channel.number && u.width === channel.width).length;
    return { channel, same, partial: hits.length - same };
  });
}

/** Least disturbed channels: free ones first, then shared ones; partial overlap counts double. */
export function bestChannels(occ: Occupancy[]): Occupancy[] {
  if (!occ.length) return [];
  const score = (o: Occupancy) => o.same + 2 * o.partial;
  const min = Math.min(...occ.map(score));
  return occ.filter((o) => score(o) === min);
}

/* ---------- Power ---------- */

export const dbmToMw = (dbm: number): number => 10 ** (dbm / 10);
export const mwToDbm = (mw: number): number => 10 * Math.log10(mw);

/** Power with a fitting unit, from picowatts to kilowatts. */
export function formatPower(mw: number): string {
  const units: [number, string][] = [
    [1e6, 'kW'],
    [1e3, 'W'],
    [1, 'mW'],
    [1e-3, 'µW'],
    [1e-6, 'nW'],
    [1e-9, 'pW'],
    [1e-12, 'fW'],
  ];
  const [factor, name] = units.find(([f]) => mw >= f * 0.9995) ?? units[units.length - 1];
  return `${Number((mw / factor).toPrecision(4))} ${name}`;
}

/** Radiated power: transmitter output plus antenna gain, minus cable and connector loss. */
export const eirp = (txDbm: number, gainDbi: number, lossDb: number): number => txDbm + gainDbi - lossDb;

export interface PowerLimit {
  region: Region;
  label: string;
  dbm: number;
  note?: string;
}

export const POWER_LIMITS: PowerLimit[] = [
  { region: 'eu', label: '2.4 GHz, channels 1-13', dbm: 20 },
  { region: 'eu', label: '5 GHz, channels 36-64', dbm: 23, note: 'Indoor. 52-64 need DFS, and TPC for full power.' },
  { region: 'eu', label: '5 GHz, channels 100-140', dbm: 30, note: 'DFS. 27 dBm without TPC.' },
  { region: 'eu', label: '6 GHz low power indoor', dbm: 23, note: 'Indoor only, at most 10 dBm/MHz.' },
  { region: 'eu', label: '6 GHz very low power', dbm: 14, note: 'Indoor and outdoor.' },
  { region: 'us', label: '2.4 GHz, channels 1-11', dbm: 36, note: '30 dBm transmitter output with a 6 dBi antenna.' },
  { region: 'us', label: '5 GHz, channels 36-48', dbm: 36 },
  { region: 'us', label: '5 GHz, channels 52-144', dbm: 30, note: 'DFS.' },
  { region: 'us', label: '5 GHz, channels 149-165', dbm: 36 },
  { region: 'us', label: '6 GHz low power indoor', dbm: 30, note: 'Indoor only, at most 5 dBm/MHz: 18 dBm at 20 MHz, 24 dBm at 80 MHz.' },
  { region: 'us', label: '6 GHz standard power', dbm: 36, note: 'Needs automated frequency coordination (AFC).' },
];
