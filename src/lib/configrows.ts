/**
 * Rows of the config builder. Each row is a set of form fields that maps to one line of the
 * text format in configgen.ts, so the form, the text view and the URL always agree.
 */
import {
  formatVlanList,
  lagPort,
  generateConfig,
  parsePortLine,
  parseRouteLine,
  parseVlanLine,
  parseVlanList,
  type ConfigSpec,
  type LagSpec,
  type PortSpec,
  type RouteSpec,
  type Vendor,
  type VlanSpec,
} from './configgen';
import { expandPorts } from './configdiff';
import { exosVlanNames, isExosPortList } from './exos';
import { formatIP, parseIP } from './ip';
import { formatPrefix, prefixLast, type Prefix } from './prefix';

export interface VlanRow {
  id: string;
  name: string;
  v4: string;
  v6: string;
}

export interface PortRow {
  iface: string;
  mode: 'access' | 'trunk';
  vlans: string;
  native: string;
  description: string;
}

export interface RouteRow {
  prefix: string;
  nextHop: string;
}

export interface LagRow {
  members: string;
  mode: string;
  /** Number of the group. Empty: the position in the list. */
  id: string;
}

export const blankLag: LagRow = { members: '', mode: 'lacp', id: '' };
export const blankVlan: VlanRow = { id: '', name: '', v4: '', v6: '' };
export const blankPort: PortRow = { iface: '', mode: 'access', vlans: '', native: '', description: '' };
export const blankRoute: RouteRow = { prefix: '', nextHop: '' };

/** Stands for a required field that is still empty, so an unfinished row survives a reload. */
const GAP = '?';
const orGap = (s: string) => s.replace(/\s+/g, '') || GAP;
const unGap = (s = '') => (s === GAP ? '' : s);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** Non-empty lines. "#" starts a comment; in port lines only at the start, because descriptions may contain it. */
function lines(text: string, trailingComments: boolean): string[] {
  return text
    .split('\n')
    .map((l) => (trailingComments ? l.replace(/#.*$/, '') : l.replace(/^\s*#.*$/, '')).trim())
    .filter(Boolean);
}

const looksLikeAddress = (t: string) => /[/:]/.test(t) || /^\d+\.[\d.]*$/.test(t);

export const vlanRows = (text: string): VlanRow[] =>
  lines(text, true).map((line) => {
    const [id, ...rest] = words(line);
    const addresses = rest.filter(looksLikeAddress);
    return {
      id: unGap(id),
      name: rest.filter((t) => !looksLikeAddress(t)).join('_'),
      v4: addresses.filter((t) => !t.includes(':')).join(' '),
      v6: addresses.filter((t) => t.includes(':')).join(' '),
    };
  });

export const portRows = (text: string): PortRow[] =>
  lines(text, false).map((line) => {
    const [iface, mode = '', vlans, ...rest] = words(line);
    const trunk = mode.toLowerCase() === 'trunk';
    const native = trunk && rest[0]?.toLowerCase() === 'native' && /^\d+$/.test(rest[1] ?? '') ? rest[1] : '';
    return { iface: unGap(iface), mode: trunk ? 'trunk' : 'access', vlans: unGap(vlans), native, description: rest.slice(native ? 2 : 0).join(' ') };
  });

export const routeRows = (text: string): RouteRow[] =>
  lines(text, true).map((line) => {
    const [prefix, ...rest] = words(line);
    return { prefix: unGap(prefix), nextHop: unGap(rest.join('')) };
  });

const vlanLine = (r: VlanRow) =>
  r.id || r.name || r.v4 || r.v6 ? [orGap(r.id), r.name.trim().replace(/[\s/:]+/g, '_'), ...words(`${r.v4} ${r.v6}`.replace(/,/g, ' '))].filter(Boolean).join(' ') : '';

const portLine = (r: PortRow) =>
  r.iface || r.vlans || r.native || r.description || r.mode === 'trunk'
    ? [orGap(r.iface), r.mode, orGap(r.vlans), r.mode === 'trunk' && r.native ? `native ${r.native}` : '', r.description.trim()].filter(Boolean).join(' ')
    : '';

const routeLine = (r: RouteRow) => (r.prefix || r.nextHop ? `${orGap(r.prefix)} ${orGap(r.nextHop)}` : '');

const toText = <T>(rows: T[], line: (r: T) => string) => rows.map(line).filter(Boolean).join('\n');
export const vlanText = (rows: VlanRow[]) => toText(rows, vlanLine);
export const portText = (rows: PortRow[]) => toText(rows, portLine);
export const routeText = (rows: RouteRow[]) => toText(rows, routeLine);

/* ---------- Checks ---------- */

/** "todo": a required field is empty. "error": the row is left out of the configuration. */
export type Tone = 'todo' | 'error' | 'warn' | 'ok';
export interface RowNote {
  tone: Tone;
  text: string;
}

export interface CheckedConfig {
  spec: ConfigSpec;
  lags: RowNote[][];
  vlans: RowNote[][];
  ports: RowNote[][];
  routes: RowNote[][];
  code: string;
}

/** How ports are written on each platform. */
export const PORT_EXAMPLE: Record<Vendor, string> = { exos: '1:1', 'cisco-ios': 'Gi1/0/1', junos: 'ge-0/0/0', routeros: 'ether1' };

const inPrefix = (value: bigint, p: Prefix) => value >= p.network && value <= prefixLast(p);
const overlaps = (a: Prefix, b: Prefix) => a.version === b.version && (inPrefix(a.network, b) || inPrefix(b.network, a));
const vlanLabel = (v: VlanSpec) => (v.name ? `${v.name} (${v.id})` : `VLAN ${v.id}`);

function parsed<R, S>(rows: R[], missing: (r: R) => string, parse: (r: R) => S): { spec?: S; notes: RowNote[] }[] {
  return rows.map((r) => {
    const todo = missing(r);
    if (todo) return { notes: [{ tone: 'todo', text: todo }] };
    try {
      return { spec: parse(r), notes: [] };
    } catch (e) {
      return { notes: [{ tone: 'error', text: (e as Error).message }] };
    }
  });
}

function parseLag(vendor: Vendor, r: LagRow, i: number): LagSpec {
  const id = r.id.trim() ? Number(r.id) : i + 1;
  if (!Number.isInteger(id) || id < 0 || id > 4096) throw new Error('The number has to be from 0 to 4096.');
  const list = r.members.split(/[\s,]+/).filter(Boolean);
  const members = [...new Set(vendor === 'exos' ? list.flatMap(expandPorts) : list)];
  if (members.length < 2) throw new Error('Enter at least two ports.');
  return { id, members, lacp: r.mode !== 'static' };
}

const shortIface = (s: string) => s.toLowerCase().replace(/^port-channel/, 'po');

/** Parse all rows, explain each one and point out what is likely to go wrong on the device. */
export function checkConfig(vendor: Vendor, input: { vlans: VlanRow[]; lags?: LagRow[]; ports: PortRow[]; routes: RouteRow[]; bridge: string }): CheckedConfig {
  const lagRows = input.lags ?? [];
  const lags = parsed(
    lagRows,
    (r) => (r.members.trim() ? '' : 'Enter the ports that belong together.'),
    (r) => parseLag(vendor, r, lagRows.indexOf(r)),
  );
  const vlans = parsed(
    input.vlans,
    (r) => (r.id.trim() ? '' : 'Enter a VLAN ID from 1 to 4094.'),
    (r) => parseVlanLine(vlanLine(r)),
  );
  const ports = parsed(
    input.ports,
    (r) => (!r.iface.trim() ? `Enter a port, such as ${PORT_EXAMPLE[vendor]}.` : !r.vlans.trim() ? (r.mode === 'trunk' ? 'Choose at least one VLAN.' : 'Choose a VLAN.') : ''),
    (r) => parsePortLine(portLine(r)),
  );
  const routes = parsed(
    input.routes,
    (r) => (!r.prefix.trim() ? 'Enter a destination. 0.0.0.0/0 is the default route.' : !r.nextHop.trim() ? 'Enter the next hop.' : ''),
    (r) => parseRouteLine(routeLine(r)),
  );
  const specs = <S>(list: { spec?: S }[]) => list.flatMap((x) => (x.spec ? [x.spec] : []));
  const spec: ConfigSpec = { lags: specs(lags), vlans: specs(vlans), ports: specs(ports), routes: specs(routes), bridge: input.bridge };

  const exosNames = exosVlanNames(spec.vlans);
  const subnets = spec.vlans.flatMap((v) => v.addresses.map((a) => ({ vlan: v, prefix: a.prefix, value: a.ip.value })));
  const label = (id: number) => {
    const v = spec.vlans.find((x) => x.id === id);
    return v ? vlanLabel(v) : `VLAN ${id}`;
  };

  for (const [i, { spec: v, notes }] of vlans.entries()) {
    if (!v) continue;
    if (vlans.slice(0, i).some((o) => o.spec?.id === v.id)) notes.push({ tone: 'warn', text: `VLAN ${v.id} is listed more than once.` });
    if (vendor === 'exos' && v.name && exosNames.get(v.id) !== v.name) notes.push({ tone: 'warn', text: `EXOS does not accept this name here, so it becomes ${exosNames.get(v.id)}.` });
    for (const a of v.addresses) {
      const shown = formatIP(a.ip);
      if (a.ip.version === 4 && a.len < 31) {
        if (a.ip.value === a.prefix.network) notes.push({ tone: 'warn', text: `${shown} is the network address of ${formatPrefix(a.prefix)}. A gateway needs a host address.` });
        if (a.ip.value === prefixLast(a.prefix)) notes.push({ tone: 'warn', text: `${shown} is the broadcast address of ${formatPrefix(a.prefix)}. A gateway needs a host address.` });
      }
      const clash = subnets.find((s) => s.vlan !== v && s.vlan.id !== v.id && overlaps(s.prefix, a.prefix));
      if (clash) notes.push({ tone: 'warn', text: `${formatPrefix(a.prefix)} overlaps ${formatPrefix(clash.prefix)} in ${vlanLabel(clash.vlan)}. Each VLAN needs its own subnet.` });
    }
    if (!notes.length) {
      const nets = v.addresses.map((a) => formatPrefix(a.prefix));
      notes.push({ tone: 'ok', text: nets.length ? `This device is the gateway for ${nets.join(' and ')}.` : 'Switching only. This device has no address here.' });
    }
  }

  const usedPorts = spec.ports.flatMap((p) => (vendor === 'exos' ? expandPorts(p.iface) : [p.iface])).map(shortIface);
  for (const [i, { spec: l, notes }] of lags.entries()) {
    if (!l) continue;
    const name = lagPort(vendor, l);
    const before = lags.slice(0, i).flatMap((o) => (o.spec ? [o.spec] : []));
    if (vendor === 'exos' && !l.members.every(isExosPortList)) notes.push({ tone: 'warn', text: 'EXOS ports are written 1 on a single switch or 1:1 on a stack.' });
    if (vendor !== 'exos' && l.members.every(isExosPortList)) notes.push({ tone: 'warn', text: `Ports on this platform look like ${PORT_EXAMPLE[vendor]}.` });
    const twice = l.members.find((m) => before.some((o) => o.members.includes(m)));
    if (twice) notes.push({ tone: 'warn', text: `${twice} is already in another group.` });
    if (vendor !== 'exos' && before.some((o) => o.id === l.id)) notes.push({ tone: 'warn', text: `Number ${l.id} is used twice.` });
    if (!usedPorts.includes(shortIface(name))) notes.push({ tone: 'warn', text: `Add ${name} in step 4 to give the group its VLANs.` });
    if (!notes.length)
      notes.push({ tone: 'ok', text: `${l.members.length} links act as one, called ${name}. ${l.lacp ? 'The other side needs LACP too.' : 'The other side needs a static group too. A wrong cable can cause a loop.'}` });
  }

  for (const [i, { spec: p, notes }] of ports.entries()) {
    if (!p) continue;
    const own = vendor === 'exos' ? expandPorts(p.iface) : [p.iface];
    const inGroup = spec.lags!.find((l) => l.members.some((m) => own.some((o) => o.toLowerCase() === m.toLowerCase()) && m !== lagPort(vendor, l)));
    if (inGroup) notes.push({ tone: 'warn', text: `This port belongs to a group from step 3. Use ${lagPort(vendor, inGroup)} here, which stands for the whole group.` });
    if (isExosPortList(p.iface) !== (vendor === 'exos'))
      notes.push({
        tone: 'warn',
        text:
          vendor === 'exos'
            ? `${p.iface} is not an EXOS port name. Use 1 on a single switch or 1:1 on a stack.`
            : `${p.iface} is not a port name on this platform. Ports look like ${PORT_EXAMPLE[vendor]}.`,
      });
    if (ports.slice(0, i).some((o) => o.spec?.iface.toLowerCase() === p.iface.toLowerCase())) notes.push({ tone: 'warn', text: `${p.iface} is listed more than once.` });
    if (!notes.length) notes.push({ tone: 'ok', text: explainPort(p, label) });
  }

  for (const { spec: r, notes } of routes) {
    if (!r) continue;
    const hop = parseIP(r.nextHop);
    const via = subnets.find((s) => s.prefix.version === hop.version && inPrefix(hop.value, s.prefix));
    if (/^fe[89ab]/i.test(r.nextHop)) {
      notes.push({
        tone: 'warn',
        text:
          vendor === 'exos'
            ? 'A link-local next hop needs its VLAN. Replace <vlan> in the command with the VLAN name.'
            : 'A link-local next hop also needs the outgoing interface. Add it to the command.',
      });
    } else if (via?.value === hop.value) {
      notes.push({ tone: 'warn', text: `${r.nextHop} is this device's own address in ${vlanLabel(via.vlan)}. Use the address of the next router.` });
    } else if (!via && subnets.length) {
      notes.push({ tone: 'warn', text: `${r.nextHop} is not in any subnet from step 2. The next hop must be directly connected.` });
    }
    if (!notes.length) notes.push({ tone: 'ok', text: explainRoute(r, via && vlanLabel(via.vlan)) });
  }

  const notes = (list: { notes: RowNote[] }[]) => list.map((x) => x.notes);
  return { spec, lags: notes(lags), vlans: notes(vlans), ports: notes(ports), routes: notes(routes), code: generateConfig(vendor, spec) };
}

function explainPort(p: PortSpec, label: (id: number) => string): string {
  if (p.mode === 'access') return `Devices here are in ${label(p.vlans[0])} and send untagged frames.`;
  const tagged = p.vlans.filter((id) => id !== p.native);
  const list = tagged.length > 6 ? `VLANs ${formatVlanList(tagged)}` : tagged.map(label).join(', ');
  return [tagged.length ? `Tagged: ${list}.` : '', p.native ? `Untagged: ${label(p.native)}.` : 'No untagged VLAN.'].filter(Boolean).join(' ');
}

const explainRoute = (r: RouteSpec, vlan?: string) =>
  `${r.prefix.len === 0 ? `All other IPv${r.version} traffic` : `Traffic to ${formatPrefix(r.prefix)}`} goes to ${r.nextHop}${vlan ? ` in ${vlan}` : ''}.`;

/** Add or remove one VLAN in a typed list. Text that does not parse is left alone. */
export function toggleVlan(list: string, id: number): string {
  try {
    const ids = list.trim() ? parseVlanList(list) : [];
    return formatVlanList(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id].sort((a, b) => a - b));
  } catch {
    return list;
  }
}

export function vlansIn(list: string): number[] {
  try {
    return parseVlanList(list);
  } catch {
    return [];
  }
}

/* ---------- Explaining and applying the result ---------- */

const MEANINGS: Record<Vendor, [RegExp, string, string][]> = {
  exos: [
    [/^create vlan/m, 'create vlan … tag', 'Creates the VLAN and sets its ID.'],
    [/^enable sharing/m, 'enable sharing … grouping', 'Joins several links into one. The first port then stands for the group. "lacp" lets both sides check that they agree.'],
    [/^configure vlan Default delete ports/m, 'configure vlan Default delete ports', 'Every port starts untagged in the VLAN Default. It has to leave Default before another VLAN can use it untagged.'],
    [/ untagged$/m, 'add ports … untagged', 'For end devices, which know nothing about VLANs. A port can be untagged in one VLAN only.'],
    [/ tagged$/m, 'add ports … tagged', 'For uplinks. Each frame carries its VLAN ID, so one port can hold many VLANs.'],
    [/description-string/, 'description-string', 'A label for the port. EXOS allows no spaces in it.'],
    [/^configure vlan \S+ ipaddress/m, 'configure vlan … ipaddress', 'Gives the switch an address in the VLAN. Clients use it as their gateway.'],
    [/^enable ipforwarding/m, 'enable ipforwarding', 'Turns on routing for the VLAN. Without it, the gateway answers but does not forward traffic to other networks.'],
    [/^configure iproute/m, 'configure iproute add', 'Adds a static route.'],
  ],
  'cisco-ios': [
    [/^vlan \d/m, 'vlan …', 'Creates the VLAN.'],
    [/channel-group/, 'channel-group … mode', 'Joins the port to a group. "active" uses LACP, "on" does not. Settings then go on Port-channel.'],
    [/^interface Vlan/m, 'interface Vlan…', 'Gives the switch an address in the VLAN. Clients use it as their gateway.'],
    [/mode access/, 'switchport mode access', 'For end devices. The port is untagged in one VLAN.'],
    [/portfast/, 'spanning-tree portfast', 'Lets an end device connect without waiting for spanning tree. Do not use it towards another switch.'],
    [/mode trunk/, 'switchport mode trunk', 'For uplinks. The allowed list replaces the one already on the port.'],
    [/^ip(v6)? route/m, 'ip route', 'Adds a static route. On a switch it needs IP routing turned on ("ip routing").'],
  ],
  junos: [
    [/vlan-id/, 'set vlans … vlan-id', 'Creates the VLAN.'],
    [/802\.3ad/, 'ether-options 802.3ad', 'Joins the port to the group ae…. Its own unit 0 has to go first.'],
    [/irb/, 'irb unit …', 'Gives the switch an address in the VLAN. Clients use it as their gateway.'],
    [/interface-mode access/, 'interface-mode access', 'For end devices. The port is untagged in one VLAN.'],
    [/interface-mode trunk/, 'interface-mode trunk', 'For uplinks. The VLANs in the list are tagged, except the native one.'],
    [/static route/, 'static route', 'Adds a static route.'],
  ],
  routeros: [
    [/interface bonding/, '/interface bonding', 'Joins several links into one. The ports must not be in a bridge themselves.'],
    [/bridge port/, '/interface bridge port', 'Adds the ports to the bridge. "pvid" is the VLAN for untagged frames.'],
    [/bridge vlan/, '/interface bridge vlan', 'Sets which ports carry which VLAN, tagged or untagged.'],
    [/^\/interface vlan/m, '/interface vlan', 'Gives the router an interface in each VLAN that has a gateway.'],
    [/^\/ip(v6)? route/m, '/ip route', 'Adds a static route.'],
    [/vlan-filtering/, 'vlan-filtering=yes', 'Makes the bridge enforce the VLANs. It comes last because a mistake can lock you out.'],
  ],
};

/** The kinds of commands that occur in `code`, with what they do. */
export const explainCode = (vendor: Vendor, code: string): { command: string; text: string }[] =>
  MEANINGS[vendor].filter(([re]) => re.test(code)).map(([, command, text]) => ({ command, text }));

export interface ApplyStep {
  title: string;
  text: string;
  code?: string;
}

/** How to bring the configuration onto the device without losing access to it. */
export function applySteps(vendor: Vendor, spec: ConfigSpec): ApplyStep[] {
  const has = (v: 4 | 6) => spec.routes.some((r) => r.version === v) || spec.vlans.some((x) => x.addresses.some((a) => a.ip.version === v));
  const show = (vlan: string[], v4: string, v6: string) => [...vlan, has(4) && v4, has(6) && v6].filter(Boolean).join('\n');
  const access = 'If your own connection uses one of these ports or VLANs, it can drop halfway through. Use the console port in that case.';
  switch (vendor) {
    case 'exos': {
      const ports = spec.ports.map((p) => p.iface).filter(isExosPortList);
      return [
        { title: 'Keep a way in', text: access },
        { title: 'Paste the commands', text: 'Log in as an administrator and paste them in small groups, so you notice an error right away.' },
        { title: 'Check the result', text: 'Look for the right VLANs on each port, and for your routes.', code: show(['show vlan', ...(ports.length ? [`show ports ${ports.join(',')} no-refresh`] : []), ...(spec.lags?.length ? ['show sharing', 'show lacp'] : [])], 'show iproute', 'show iproute ipv6') },
        { title: 'Save it', text: 'Save only when everything works. Until then, a reboot brings the old configuration back.', code: 'save configuration' },
      ];
    }
    case 'cisco-ios':
      return [
        { title: 'Keep a way in', text: access },
        { title: 'Paste the commands', text: 'Enter configuration mode first, and leave it with "end".', code: 'configure terminal' },
        { title: 'Check the result', text: 'Look for the right VLANs on each port, and for your routes.', code: show(['show vlan brief', 'show interfaces trunk', ...(spec.lags?.length ? ['show etherchannel summary'] : [])], 'show ip route', 'show ipv6 route') },
        { title: 'Save it', text: 'Save only when everything works. Until then, a reload brings the old configuration back.', code: 'copy running-config startup-config' },
      ];
    case 'junos':
      return [
        { title: 'Paste the commands', text: 'Enter configuration mode first. Nothing is active until you commit.', code: 'configure' },
        { title: 'Try it with a way back', text: 'This activates the configuration and undoes it after 5 minutes unless you confirm.', code: 'show | compare\ncommit check\ncommit confirmed 5' },
        { title: 'Check the result', text: 'Look for the right VLANs on each port, and for your routes.', code: `run show vlans\n${spec.lags?.length ? 'run show lacp interfaces\n' : ''}run show route` },
        { title: 'Confirm it', text: 'Confirm within the 5 minutes to keep the configuration.', code: 'commit' },
      ];
    case 'routeros':
      return [
        { title: 'Keep a way in', text: 'Turn on Safe Mode in the terminal first. It undoes the changes if your connection drops.' },
        { title: 'Paste the commands', text: `The bridge has to exist already. Leave out the last line, which turns on VLAN filtering, until the rest is in place.` },
        { title: 'Check the result', text: 'Look for the right VLANs on each port, and for your routes.', code: show(['/interface bridge vlan print'], '/ip route print', '/ipv6 route print') },
        { title: 'Keep it', text: 'Run the last line, check that you still have access, and leave Safe Mode. RouterOS saves changes by itself.' },
      ];
  }
}
