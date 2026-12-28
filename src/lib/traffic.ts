/**
 * Access lists from a table of who may talk to whom.
 *
 * Switch ACLs do not remember connections. Every allowed service therefore needs a second entry
 * for the answers, which match on the source port. Each zone gets one list, applied where its
 * traffic enters the switch.
 */
import { ciscoV4Operand, ciscoV6Operand, exosEntry } from './acl';
import { exosVlanNames } from './exos';
import { formatPrefix, parseCIDR, relation, prefixToRange, type Prefix } from './prefix';

export interface ZoneRow {
  name: string;
  vlan: string;
  networks: string;
}
export interface RuleRow {
  from: string;
  to: string;
  protocol: string;
  ports: string;
}

export const blankZone: ZoneRow = { name: '', vlan: '', networks: '' };
export const blankRule: RuleRow = { from: '', to: '', protocol: 'tcp', ports: '' };

/** Everything that is not one of the zones. */
export const INTERNET = 'Internet';
export const PROTOCOLS = [
  { value: 'tcp', label: 'TCP' },
  { value: 'udp', label: 'UDP' },
  { value: 'tcp+udp', label: 'TCP and UDP' },
  { value: 'icmp', label: 'Ping (ICMP)' },
  { value: 'any', label: 'Everything' },
];

export interface Zone {
  name: string;
  vlan?: number;
  networks: Prefix[];
}
export interface PortRange {
  from: number;
  to: number;
}
export interface Rule {
  from: string;
  to: string;
  protocols: ('tcp' | 'udp' | 'icmp' | 'any')[];
  ports: PortRange[];
}

interface Checked<T> {
  value?: T;
  error?: string;
  todo?: boolean;
  warn?: string;
}

export function parseZone(r: ZoneRow): Checked<Zone> {
  if (!r.name.trim()) return { error: 'Enter the name of the VLAN.', todo: true };
  if (!r.networks.trim()) return { error: 'Enter the subnet.', todo: true };
  if (r.name.trim().toLowerCase() === INTERNET.toLowerCase()) return { error: `"${INTERNET}" stands for everything outside your zones. Choose another name.` };
  const vlan = r.vlan.trim() ? Number(r.vlan) : undefined;
  if (vlan !== undefined && !(vlan >= 1 && vlan <= 4094)) return { error: 'A VLAN ID is from 1 to 4094.' };
  try {
    return { value: { name: r.name.trim(), vlan, networks: r.networks.split(/[\s,]+/).filter(Boolean).map((n) => parseCIDR(n).prefix) } };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export function parsePorts(s: string): PortRange[] {
  return s
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((p) => {
      const m = p.match(/^(\d+)(?:-(\d+))?$/);
      const from = Number(m?.[1]);
      const to = Number(m?.[2] ?? m?.[1]);
      if (!m || from < 1 || to > 65535 || from > to) throw new Error(`"${p}" is not a port from 1 to 65535 or a range such as 8000-8010.`);
      return { from, to };
    });
}

export function parseRule(r: RuleRow, zones: Zone[]): Checked<Rule> {
  if (!r.from || !r.to) return { error: 'Choose where the connection starts and where it goes.', todo: true };
  const find = (n: string) => zones.find((z) => z.name.toLowerCase() === n.trim().toLowerCase())?.name ?? (n.toLowerCase() === INTERNET.toLowerCase() ? INTERNET : undefined);
  const [from, to] = [find(r.from), find(r.to)];
  if (!from || from === INTERNET) return { error: `There is no zone "${r.from}" in step 1.` };
  if (!to) return { error: `There is no zone "${r.to}" in step 1.` };
  if (from === to) return { error: 'Traffic inside a zone is always allowed.' };
  const protocols = (r.protocol === 'tcp+udp' ? ['tcp', 'udp'] : [PROTOCOLS.some((p) => p.value === r.protocol) ? r.protocol : 'tcp']) as Rule['protocols'];
  const usesPorts = protocols.some((p) => p === 'tcp' || p === 'udp');
  try {
    const ports = usesPorts ? parsePorts(r.ports) : [];
    if (usesPorts && !ports.length) return { error: 'Enter the ports of the service, such as 443 or 80,443.', todo: true };
    return { value: { from, to, protocols, ports } };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export interface Options {
  /** What happens to traffic no rule mentions. */
  rest: 'zones' | 'all';
}

/** One line of a list, before it is written for a platform. */
interface Line {
  name: string;
  action: 'permit' | 'deny';
  version: 4 | 6;
  src?: Prefix;
  dst?: Prefix;
  protocol?: 'tcp' | 'udp' | 'icmp';
  srcPort?: PortRange;
  dstPort?: PortRange;
  /** Only answers to connections that already exist (Cisco, TCP). */
  established?: boolean;
}

function linesFor(zone: Zone, zones: Zone[], rules: Rule[], opts: Options): Line[] {
  const out: Line[] = [];
  const versions = ([4, 6] as const).filter((v) => zone.networks.some((n) => n.version === v));
  const nets = (z: Zone | undefined, v: 4 | 6): (Prefix | undefined)[] => (z ? z.networks.filter((n) => n.version === v) : [undefined]);
  const byName = (n: string) => zones.find((z) => z.name === n);
  // All IPv4 lines come first: mixing families uses more ACL hardware on EXOS.
  for (const version of versions) {
    const add = (l: Omit<Line, 'version'>) => out.push({ ...l, version });
    const tag = version === 6 ? 'v6-' : '';
    add({ name: `${tag}dhcp`, action: 'permit', protocol: 'udp', dstPort: version === 4 ? { from: 67, to: 68 } : { from: 546, to: 547 } });
    // Neighbor discovery is part of ICMPv6. Without it, IPv6 stops working.
    if (version === 6) add({ name: 'v6-icmp', action: 'permit', protocol: 'icmp' });
    for (const n of nets(zone, version)) add({ name: `${tag}inside`, action: 'permit', dst: n });
    const allow = (rule: Rule, back: boolean) => {
      const other = back ? rule.from : rule.to;
      for (const src of nets(zone, version))
        for (const dst of nets(byName(other), version))
          for (const p of rule.protocols) {
            const base = { name: `${tag}${back ? 'answer' : 'to'}-${other}`, action: 'permit' as const, src, dst };
            if (p === 'any') add(base);
            else if (p === 'icmp') add({ ...base, protocol: 'icmp' });
            else for (const port of rule.ports) add({ ...base, protocol: p, ...(back ? { srcPort: port, established: p === 'tcp' } : { dstPort: port }) });
          }
    };
    rules.filter((r) => r.from === zone.name && r.to !== INTERNET).forEach((r) => allow(r, false));
    rules.filter((r) => r.to === zone.name).forEach((r) => allow(r, true));
    for (const z of zones) if (z !== zone) for (const n of nets(z, version)) if (n) add({ name: `${tag}no-${z.name}`, action: 'deny', dst: n });
    if (opts.rest === 'all') {
      rules.filter((r) => r.from === zone.name && r.to === INTERNET).forEach((r) => allow(r, false));
      add({ name: `${tag}rest`, action: 'deny' });
    }
  }
  const seen = new Set<string>();
  return out.filter((l) => {
    const key = JSON.stringify(l, (_, v) => (typeof v === 'bigint' ? String(v) : v));
    return !seen.has(key) && seen.add(key);
  });
}

export interface ZoneList {
  zone: string;
  name: string;
  code: string;
  apply: string;
  entries: number;
}

const ALL: Record<4 | 6, string> = { 4: '0.0.0.0/0', 6: '::/0' };

function exosLines(lines: Line[]): string {
  const count = new Map<string, number>();
  return lines
    .map((l) => {
      const base = l.name.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 26);
      const n = (count.get(base) ?? 0) + 1;
      count.set(base, n);
      const port = (side: string, p?: PortRange) => (p ? [`${side}-port ${p.from === p.to ? p.from : `${p.from} - ${p.to}`}`] : []);
      // An address condition keeps every entry to one IP family, and keeps the denies away from ARP.
      const conditions = [
        l.src || !l.dst ? `source-address ${l.src ? formatPrefix(l.src) : ALL[l.version]}` : '',
        l.dst ? `destination-address ${formatPrefix(l.dst)}` : '',
        l.protocol ? `protocol ${l.protocol === 'icmp' ? (l.version === 4 ? 1 : 58) : l.protocol}` : '',
        ...port('source', l.srcPort),
        ...port('destination', l.dstPort),
      ].filter(Boolean);
      return exosEntry(n > 1 ? `${base}-${n}` : base, conditions, l.action);
    })
    .join('\n');
}

function ciscoLines(lines: Line[], version: 4 | 6): string[] {
  const at = (p?: Prefix) => (!p ? 'any' : version === 4 ? ciscoV4Operand(p) : ciscoV6Operand(p));
  const port = (p?: PortRange) => (!p ? '' : p.from === p.to ? ` eq ${p.from}` : ` range ${p.from} ${p.to}`);
  return lines
    .filter((l) => l.version === version)
    .map((l) => ` ${l.action} ${l.protocol ?? (version === 4 ? 'ip' : 'ipv6')} ${at(l.src)}${port(l.srcPort)} ${at(l.dst)}${port(l.dstPort)}${l.established ? ' established' : ''}`);
}

export function trafficLists(platform: 'exos' | 'cisco-ios', zones: Zone[], rules: Rule[], opts: Options): ZoneList[] {
  const names = exosVlanNames(zones.map((z, i) => ({ id: -1 - i, name: z.name })));
  return zones.map((zone, i) => {
    const lines = linesFor(zone, zones, rules, opts);
    const vlan = names.get(-1 - i)!;
    const list = `FROM-${vlan}`.slice(0, 32);
    if (platform === 'exos') {
      return { zone: zone.name, name: list, code: exosLines(lines), entries: lines.length, apply: [`edit policy ${list}`, `check policy ${list} access-list`, `configure access-list ${list} vlan ${vlan} ingress`].join('\n') };
    }
    const out: string[] = [];
    const bind: string[] = [];
    for (const version of [4, 6] as const) {
      if (!lines.some((l) => l.version === version)) continue;
      const name = version === 4 ? list : `${list.slice(0, 29)}-V6`;
      out.push(version === 4 ? `ip access-list extended ${name}` : `ipv6 access-list ${name}`, ...ciscoLines(lines, version));
      // Cisco denies everything at the end, EXOS permits it.
      if (opts.rest === 'zones') out.push(` permit ${version === 4 ? 'ip' : 'ipv6'} any any`);
      bind.push(version === 4 ? ` ip access-group ${name} in` : ` ipv6 traffic-filter ${name} in`);
    }
    return { zone: zone.name, name: list, code: out.join('\n'), entries: lines.length, apply: [`interface Vlan${zone.vlan ?? '<id>'}`, ...bind].join('\n') };
  });
}

/** What may go from one zone to another, for the overview. */
export function allowed(from: string, to: string, rules: Rule[], opts: Options): string[] {
  if (from === to) return ['all'];
  if (to === INTERNET && opts.rest === 'zones') return ['all'];
  const port = (p: PortRange) => (p.from === p.to ? String(p.from) : `${p.from}-${p.to}`);
  return rules
    .filter((r) => r.from === from && r.to === to)
    .flatMap((r) => (r.protocols[0] === 'any' ? ['all'] : r.protocols[0] === 'icmp' ? ['ping'] : [`${r.protocols.join('+')} ${r.ports.map(port).join(',')}`]));
}

export function zoneOverlap(zones: Zone[], i: number): string | null {
  for (const other of zones.slice(0, i))
    for (const a of zones[i].networks)
      for (const b of other.networks) if (relation(prefixToRange(a), prefixToRange(b)) !== 'disjoint') return `${formatPrefix(a)} overlaps ${formatPrefix(b)} in ${other.name}.`;
  return null;
}
