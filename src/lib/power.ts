/** Power over Ethernet budget, rack load, UPS runtime and heat. */
import { num } from './rows';

/** What the switch has to reserve at its port, and what reaches the device. IEEE 802.3af, at and bt. */
export const POE_CLASSES = [
  { id: '1', pse: 4, pd: 3.84, standard: '802.3af (PoE)' },
  { id: '2', pse: 7, pd: 6.49, standard: '802.3af (PoE)' },
  { id: '3', pse: 15.4, pd: 13, standard: '802.3af (PoE)' },
  { id: '4', pse: 30, pd: 25.5, standard: '802.3at (PoE+)' },
  { id: '5', pse: 45, pd: 40, standard: '802.3bt type 3' },
  { id: '6', pse: 60, pd: 51, standard: '802.3bt type 3' },
  { id: '7', pse: 75, pd: 62, standard: '802.3bt type 4' },
  { id: '8', pse: 90, pd: 71.3, standard: '802.3bt type 4' },
];

export interface PoeRow {
  name: string;
  count: string;
  /** Class number, or "" when the watts are known. */
  cls: string;
  watts: string;
}
export const blankPoe: PoeRow = { name: '', count: '1', cls: '4', watts: '' };

export interface LoadRow {
  name: string;
  count: string;
  watts: string;
}
export const blankLoad: LoadRow = { name: '', count: '1', watts: '' };

export interface Parsed {
  count: number;
  /** Per device */
  watts: number;
  error?: string;
  todo?: boolean;
}

export function parsePoe(r: PoeRow): Parsed {
  const count = Number(r.count || '1');
  const watts = r.watts.trim() ? num(r.watts) : (POE_CLASSES.find((c) => c.id === r.cls)?.pse ?? NaN);
  if (!Number.isInteger(count) || count < 0) return { count: 0, watts: 0, error: 'The number has to be whole.' };
  if (Number.isNaN(watts)) return { count: 0, watts: 0, error: 'Choose a class or enter the watts.', todo: !r.watts.trim() };
  if (watts > 90) return { count, watts, error: 'PoE delivers at most 90 W per port.' };
  return { count, watts };
}

export function parseLoad(r: LoadRow): Parsed {
  const count = Number(r.count || '1');
  const watts = num(r.watts);
  if (!r.watts.trim()) return { count: 0, watts: 0, error: 'Enter the power of one device in watts.', todo: true };
  if (!Number.isInteger(count) || count < 0 || Number.isNaN(watts)) return { count: 0, watts: 0, error: 'Use numbers, and a whole number of devices.' };
  return { count, watts };
}

const total = (list: Parsed[]) => list.reduce((n, p) => n + (p.error ? 0 : p.count * p.watts), 0);
const units = (list: Parsed[]) => list.reduce((n, p) => n + (p.error ? 0 : p.count), 0);

export interface PoePlan {
  watts: number;
  devices: number;
  /** Switches needed for the power and for the ports, each. */
  byPower: number;
  byPorts: number;
  switches: number;
  /** Share of the budget in use with that many switches. */
  use: number;
}

export function planPoe(list: Parsed[], budget: number, ports: number, reserve: number): PoePlan {
  const watts = total(list);
  const devices = units(list);
  const usable = budget * (1 - reserve / 100);
  // Devices cannot be split, so fill switch by switch, the largest first.
  const bins: { w: number; p: number }[] = [];
  const all = list.filter((p) => !p.error).flatMap((p) => Array.from({ length: Math.min(p.count, 5000) }, () => p.watts));
  for (const w of all.sort((a, b) => b - a)) {
    const bin = bins.find((b) => b.w + w <= usable + 1e-9 && b.p < ports);
    if (bin) {
      bin.w += w;
      bin.p++;
    } else bins.push({ w, p: 1 });
  }
  const switches = bins.length;
  return { watts, devices, byPower: usable > 0 ? Math.ceil(watts / usable - 1e-9) : 0, byPorts: ports > 0 ? Math.ceil(devices / ports) : 0, switches, use: switches ? watts / (switches * budget) : 0 };
}

export interface RackInput {
  volts: number;
  /** Breaker of one feed, amperes. */
  breaker: number;
  /** Two feeds, each able to carry everything alone. */
  dual: boolean;
  phases: 1 | 3;
  powerFactor: number;
  /** UPS */
  upsVa: number;
  upsW: number;
  batteryWh: number;
  upsEfficiency: number;
  price: number;
}

export interface RackPlan {
  watts: number;
  va: number;
  amps: number;
  /** 80 % of the breaker for continuous load. */
  limit: number;
  feedUse: number;
  upsUse: number;
  minutes: number;
  btu: number;
  /** kW of cooling */
  heat: number;
  kwhYear: number;
  costYear: number;
  problems: string[];
}

export function planRack(list: Parsed[], i: RackInput): RackPlan {
  const watts = total(list);
  const va = watts / i.powerFactor;
  const amps = i.phases === 3 ? va / (Math.sqrt(3) * i.volts) : va / i.volts;
  const limit = i.breaker * 0.8;
  const problems: string[] = [];
  if (amps > i.breaker) problems.push(`The load needs ${amps.toFixed(1)} A, more than the ${i.breaker} A breaker allows.`);
  else if (amps > limit) problems.push(`The load needs ${amps.toFixed(1)} A. Plan continuous loads for at most 80 % of the breaker, here ${limit.toFixed(1)} A.`);
  if (i.dual && !problems.length && amps > limit / 2) problems.push('If one feed fails, the other one takes everything. That works here, but do not add load to each feed up to its own limit.');
  const upsUse = Math.max(i.upsVa ? va / i.upsVa : 0, i.upsW ? watts / i.upsW : 0);
  if (upsUse > 1) problems.push('The load is larger than the UPS can carry.');
  else if (upsUse > 0.8) problems.push('The UPS is loaded above 80 %. There is little room for growth or for a start-up peak.');
  return {
    watts,
    va,
    amps,
    limit,
    feedUse: amps / i.breaker,
    upsUse,
    minutes: watts > 0 && upsUse <= 1 ? ((i.batteryWh * i.upsEfficiency) / 100 / watts) * 60 : 0,
    btu: watts * 3.412,
    heat: watts / 1000,
    kwhYear: (watts * 8766) / 1000,
    costYear: ((watts * 8766) / 1000) * i.price,
    problems,
  };
}
