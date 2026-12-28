/** Two EXOS switches that act as one towards servers and other switches (MLAG). */
import { compactPorts, expandPorts } from './configdiff';
import { exosSharing } from './configgen';
import { exosDescription, exosName, exosVlanNames, isExosPortList } from './exos';
import { formatIP } from './ip';
import { parseCIDR } from './prefix';
import { parseVlanLine, parseVlanList, type VlanSpec } from './configgen';

export interface MlagRow {
  name: string;
  portsA: string;
  portsB: string;
  vlans: string;
  native: string;
}
export const blankMlag: MlagRow = { name: '', portsA: '', portsB: '', vlans: '', native: '' };

export interface PairSettings {
  nameA: string;
  nameB: string;
  iscPortsA: string;
  iscPortsB: string;
  iscVlan: number;
  /** Two addresses are taken from here. */
  iscNet: string;
  lacpMac: string;
}

export interface Link {
  name: string;
  a: string[];
  b: string[];
  vlans: number[];
  native?: number;
}

const ports = (s: string, what: string): string[] => {
  const t = s.replace(/\s+/g, '');
  if (!isExosPortList(t)) throw new Error(`${what}: write ports as 1 or 1:1, such as 1:1-2.`);
  return [...new Set(expandPorts(t))];
};

export function parseLink(r: MlagRow): { link?: Link; error?: string; todo?: boolean } {
  if (!r.portsA.trim() || !r.portsB.trim()) return { error: 'Enter the port on both switches.', todo: true };
  if (!r.vlans.trim() && !r.native.trim()) return { error: 'Enter at least one VLAN.', todo: true };
  try {
    const native = r.native.trim() ? parseVlanList(r.native)[0] : undefined;
    const vlans = r.vlans.trim() ? parseVlanList(r.vlans).filter((v) => v !== native) : [];
    return { link: { name: r.name.trim(), a: ports(r.portsA, 'First switch'), b: ports(r.portsB, 'Second switch'), vlans, native } };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export interface Pair {
  a: string;
  b: string;
  problems: string[];
}

export function parseVlans(text: string): VlanSpec[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseVlanLine);
}

export function buildPair(s: PairSettings, declared: VlanSpec[], links: Link[]): Pair {
  const problems: string[] = [];
  const iscA = ports(s.iscPortsA, 'Link between the switches');
  const iscB = ports(s.iscPortsB, 'Link between the switches');
  if (iscA.length < 2 || iscB.length < 2) problems.push('Use at least two cables between the switches. If this link fails, the pair can no longer coordinate.');
  const net = parseCIDR(s.iscNet);
  if (net.ip.version !== 4 || net.len > 30) throw new Error('The network between the switches needs at least two IPv4 addresses, such as 10.255.255.0/30.');
  const address = (n: bigint) => formatIP({ version: 4, value: net.prefix.network + n });
  const mac = s.lacpMac.trim();
  if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(mac)) throw new Error('Write the LACP address as 02:00:00:00:00:01.');
  if (parseInt(mac.slice(0, 2), 16) & 1) throw new Error('This LACP address is a multicast address. The second digit has to be even, such as 02:…');
  if (!(parseInt(mac.slice(0, 2), 16) & 2)) problems.push('The LACP address looks like the address of a real device. One that starts with 02 cannot collide with hardware.');

  const ids = [...new Set([...declared.map((v) => v.id), ...links.flatMap((l) => [...l.vlans, ...(l.native ? [l.native] : [])])])].sort((x, y) => x - y);
  if (ids.includes(s.iscVlan)) throw new Error(`VLAN ${s.iscVlan} is used for the link between the switches. Choose a number that you do not use anywhere else.`);
  const names = exosVlanNames(ids.map((id) => ({ id, name: declared.find((v) => v.id === id)?.name ?? '' })));
  if (declared.some((v) => v.addresses.length)) problems.push('Gateway addresses are left out. Two switches cannot share one address without VRRP, which this page does not cover.');
  for (const side of ['a', 'b'] as const) {
    const all = [...(side === 'a' ? iscA : iscB), ...links.flatMap((l) => l[side])];
    const twice = all.find((p, i) => all.indexOf(p) !== i);
    if (twice) problems.push(`Port ${twice} is used twice on ${side === 'a' ? s.nameA : s.nameB}.`);
  }

  const build = (side: 'a' | 'b'): string => {
    const isc = side === 'a' ? iscA : iscB;
    const peer = exosName(side === 'a' ? s.nameB : s.nameA, side === 'a' ? 'switch-b' : 'switch-a');
    const out = [
      `# ${side === 'a' ? s.nameA : s.nameB}`,
      '# VLANs, the same on both switches',
      ...ids.filter((id) => id !== 1).map((id) => `create vlan ${names.get(id)} tag ${id}`),
      `configure vlan Default delete ports ${compactPorts([...isc, ...links.flatMap((l) => l[side])])}`,
      '# Link between the two switches. It carries every VLAN',
      exosSharing(isc, true),
      `create vlan isc tag ${s.iscVlan}`,
      `configure vlan isc add ports ${isc[0]} tagged`,
      `configure vlan isc ipaddress ${address(side === 'a' ? 1n : 2n)}/${net.len}`,
      ...ids.map((id) => `configure vlan ${names.get(id)} add ports ${isc[0]} tagged`),
      '# Partner switch',
      `create mlag peer ${peer}`,
      `configure mlag peer ${peer} ipaddress ${address(side === 'a' ? 2n : 1n)}`,
      `configure mlag peer ${peer} lacp-mac ${mac.toLowerCase()}`,
    ];
    if (links.length) out.push('# Connections that end on both switches');
    links.forEach((l, i) => {
      const p = l[side];
      out.push(exosSharing(p, true));
      if (l.native) out.push(`configure vlan ${names.get(l.native)} add ports ${p[0]} untagged`);
      for (const id of l.vlans) out.push(`configure vlan ${names.get(id)} add ports ${p[0]} tagged`);
      const text = exosDescription(l.name);
      if (text) out.push(`configure ports ${p[0]} description-string ${text}`);
      out.push(`enable mlag port ${p[0]} peer ${peer} id ${i + 1}`);
    });
    return out.join('\n');
  };
  return { a: build('a'), b: build('b'), problems };
}
