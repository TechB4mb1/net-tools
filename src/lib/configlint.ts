/** Point out settings in a device configuration that are risky or often forgotten. */
import { expandPorts, settings, type Platform } from './configdiff';
import { parseCIDR, prefixToRange, formatPrefix, relation, type ParsedCIDR } from './prefix';
import { parseIP } from './ip';

export type Severity = 'risk' | 'warn' | 'info';

export interface Finding {
  id: string;
  severity: Severity;
  title: string;
  detail: string;
  /** Commands that fix it, where a general answer exists. */
  fix?: string;
}

export const LINTED: Platform[] = ['exos', 'cisco-ios'];

/** `show configuration` leaves out defaults, so a missing line means the default applies. */
function lintExos(text: string): Finding[] {
  const lines = settings(text, 'exos').map((s) => s.text);
  const has = (re: RegExp) => lines.some((l) => re.test(l));
  const last = (on: RegExp, off: RegExp, initial: boolean) => lines.reduce((v, l) => (on.test(l) ? true : off.test(l) ? false : v), initial);
  const out: Finding[] = [];
  const add = (id: string, severity: Severity, title: string, detail: string, fix?: string) => out.push({ id, severity, title, detail, fix });

  if (last(/^enable telnet\b/i, /^disable telnet\b/i, true))
    add('telnet', 'risk', 'Telnet is on', 'Telnet sends passwords as readable text, and EXOS has it on by default. Make sure that SSH works before you turn it off.', 'enable ssh2\ndisable telnet');
  if (!last(/^enable ssh2\b/i, /^disable ssh2\b/i, false)) add('ssh', 'warn', 'SSH is off', 'EXOS has SSH off by default. You need it for encrypted access.', 'enable ssh2');
  if (last(/^enable web http\b(?!s)/i, /^disable web http\b(?!s)/i, false)) add('http', 'risk', 'Web access without encryption is on', 'HTTP sends the login as readable text.', 'disable web http');

  const v1v2 = last(/^enable snmp access( snmp-v1v2c)?$/i, /^disable snmp access( snmp-v1v2c)?$/i, false);
  const community = lines.map((l) => l.match(/^configure snmp add community (?:readonly|readwrite) (?!encrypted|hex)(\S+)/i)?.[1]).filter(Boolean) as string[];
  const weak = community.filter((c) => /^(public|private)$/i.test(c));
  if (weak.length)
    add(
      'snmp-default',
      'risk',
      `SNMP uses the well-known community "${weak[0]}"`,
      'Everybody knows this name, so everyone who reaches the switch can read it, and with "private" also change it.',
      weak.map((c) => `configure snmp delete community ${/^private$/i.test(c) ? 'readwrite' : 'readonly'} ${c}`).join('\n'),
    );
  if (v1v2) add('snmp-v2', 'warn', 'SNMP version 1 and 2c is on', 'These versions send the community name as readable text. Version 3 encrypts.', 'disable snmp access snmp-v1v2c\nenable snmp access snmpv3');
  if (has(/^configure snmpv3 add user \S+ .*authentication md5/i) || has(/ privacy des /i))
    add('snmpv3-weak', 'warn', 'An SNMPv3 user has weak encryption', 'MD5 and DES are outdated. Create the user again with SHA and AES.');

  if (!has(/^configure ntp (server|peer) add /i) && !has(/^configure sntp-client (primary|secondary) /i))
    add('ntp', 'warn', 'No time server', 'Without the right time you cannot line up the log with other devices, and certificate checks can fail.', 'enable ntp\nconfigure ntp server add <server>\nenable ntp vlan <vlan>');
  else if (has(/^configure ntp (server|peer) add /i) && !has(/^enable ntp$/i)) add('ntp-off', 'warn', 'NTP servers are set, but NTP is off', 'The server entries have no effect until you turn NTP on.', 'enable ntp');
  if (!has(/^configure syslog add /i)) add('syslog', 'warn', 'The log stays on the switch', 'The log memory is small and overwrites itself. Send a copy to a log server.', 'configure syslog add <server> local7\nenable syslog');
  else if (!has(/^enable syslog\b/i)) add('syslog-off', 'warn', 'A log server is set, but syslog is off', 'Nothing is sent until you turn it on.', 'enable syslog');

  if (!has(/^enable stpd\b/i) && !has(/^enable elrp-client\b/i) && !has(/^enable eaps\b/i) && !has(/^enable erps\b/i))
    add('loop', 'warn', 'No loop protection', 'Neither spanning tree nor ELRP is on. One wrong patch cable can take down the network.', 'enable elrp-client\nconfigure elrp-client periodic <vlan> ports all interval 1 seconds log-and-trap disable-port duration 300');
  if (!has(/^configure (ssh2|telnet) access-profile /i)) add('mgmt-acl', 'info', 'SSH can be reached from every network', 'An access profile limits the login to your management network.', 'configure ssh2 access-profile <policy>');
  if (!has(/^enable radius( mgmt-access)?$/i) && !has(/^enable tacacs/i)) add('aaa', 'info', 'Logins use local accounts only', 'With RADIUS or TACACS+ everyone has a personal account that you can lock in one place.');
  if (!has(/^configure snmp sysname /i)) add('sysname', 'info', 'The switch has no name', 'A name shows up in the prompt, the log and in LLDP.', 'configure snmp sysname <name>');

  // Link aggregation without LACP cannot detect a wrongly patched member.
  const lags = lines.map((l) => l.match(/^enable sharing (\S+) group(?:ing)? (\S+)(.*)$/i)).filter((m): m is RegExpMatchArray => !!m);
  const statics = lags.filter((m) => !/\blacp\b/i.test(m[3])).map((m) => m[1]);
  if (statics.length) add('static-lag', 'info', `Link aggregation without LACP on ${statics.join(', ')}`, 'A static group keeps sending into a link that is patched wrongly. LACP notices that. Both ends have to agree.');

  mlagFindings(lines).forEach((f) => out.push(f));
  subnetFindings(lines).forEach((f) => out.push(f));
  return out;
}

/** VLAN name → member ports. */
function members(lines: string[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const l of lines) {
    const m = l.match(/^conf(?:ig(?:ure)?)? (?:vlan )?(\S+) (add|delete) ports? (\S+)/i);
    if (!m) continue;
    const set = map.get(m[1].toLowerCase()) ?? new Set<string>();
    for (const p of expandPorts(m[3])) m[2].toLowerCase() === 'add' ? set.add(p) : set.delete(p);
    map.set(m[1].toLowerCase(), set);
  }
  return map;
}

function vlanAddresses(lines: string[]): { vlan: string; address: ParsedCIDR }[] {
  return lines.flatMap((l) => {
    const m = l.match(/^conf(?:ig(?:ure)?)? vlan (\S+) (?:ipaddress|add secondary-ipaddress) (\S+)(?: (\d+\.\d+\.\d+\.\d+))?/i);
    if (!m) return [];
    try {
      return [{ vlan: m[1], address: parseCIDR(m[2].includes('/') ? m[2] : `${m[2]} ${m[3] ?? ''}`.trim()) }];
    } catch {
      return [];
    }
  });
}

/** Every VLAN on an MLAG port also has to be on the link between the two peers. */
function mlagFindings(lines: string[]): Finding[] {
  const out: Finding[] = [];
  const vlans = members(lines);
  const names = new Map(lines.flatMap((l) => l.match(/^(?:create|configure) vlan (\S+)/i)?.[1] ?? []).map((n) => [n.toLowerCase(), n]));
  for (const l of lines) {
    const m = l.match(/^configure mlag peer (\S+) ipaddress (\S+)/i);
    if (!m) continue;
    let isc: string | undefined;
    try {
      const peer = parseIP(m[2]);
      isc = vlanAddresses(lines).find(({ address: a }) => a.ip.version === peer.version && relation(prefixToRange(a.prefix), { version: peer.version, start: peer.value, end: peer.value }) !== 'disjoint')?.vlan;
    } catch {
      continue;
    }
    const link = isc ? vlans.get(isc.toLowerCase()) : undefined;
    if (!link?.size) {
      out.push({ id: `mlag-isc-${m[1]}`, severity: 'warn', title: `The link to MLAG peer ${m[1]} was not found`, detail: `No VLAN with member ports has an address in the subnet of ${m[2]}.` });
      continue;
    }
    const ports = lines.flatMap((x) => x.match(new RegExp(`^enable mlag port (\\S+) peer ${m[1].replace(/[^\w-]/g, '\\$&')} `, 'i'))?.[1] ?? []);
    const missing = [...vlans].filter(([name, set]) => name !== isc!.toLowerCase() && ports.some((p) => set.has(p)) && ![...link].some((p) => set.has(p)));
    if (missing.length) {
      const list = missing.map(([n]) => names.get(n) ?? n);
      out.push({
        id: `mlag-vlans-${m[1]}`,
        severity: 'risk',
        title: `${list.length === 1 ? 'A VLAN is' : `${list.length} VLANs are`} missing on the link between the MLAG peers`,
        detail: `${list.join(', ')} ${list.length === 1 ? 'is' : 'are'} on an MLAG port but not on the inter-switch link. If one MLAG link fails, this traffic is lost.`,
        fix: list.map((n) => `configure vlan ${n} add ports ${[...link][0]} tagged`).join('\n'),
      });
    }
  }
  return out;
}

function subnetFindings(lines: string[]): Finding[] {
  const list = vlanAddresses(lines);
  const out: Finding[] = [];
  list.forEach((a, i) =>
    list.slice(0, i).forEach((b) => {
      if (a.vlan !== b.vlan && relation(prefixToRange(a.address.prefix), prefixToRange(b.address.prefix)) !== 'disjoint')
        out.push({
          id: `overlap-${a.vlan}-${b.vlan}`,
          severity: 'warn',
          title: `${a.vlan} and ${b.vlan} have overlapping subnets`,
          detail: `${formatPrefix(a.address.prefix)} and ${formatPrefix(b.address.prefix)} share addresses.`,
        });
    }),
  );
  return out;
}

function lintCisco(text: string): Finding[] {
  const list = settings(text, 'cisco-ios');
  const has = (re: RegExp, path?: RegExp) => list.some((s) => re.test(s.text) && (!path || path.test(s.path)));
  const out: Finding[] = [];
  const add = (id: string, severity: Severity, title: string, detail: string, fix?: string) => out.push({ id, severity, title, detail, fix });
  if (has(/^transport input .*(telnet|all)/i, /^line vty/i) || (has(/^line vty/i) && !has(/^transport input /i, /^line vty/i)))
    add('telnet', 'risk', 'Telnet is allowed or not ruled out', 'Telnet sends passwords as readable text. State SSH explicitly on every vty line.', 'line vty 0 15\n transport input ssh');
  if (has(/^ip http server$/i)) add('http', 'risk', 'Web access without encryption is on', 'HTTP sends the login as readable text.', 'no ip http server');
  const weak = list.map((s) => s.text.match(/^snmp-server community (public|private)\b/i)?.[1]).find(Boolean);
  if (weak) add('snmp-default', 'risk', `SNMP uses the well-known community "${weak}"`, 'Everybody knows this name.', `no snmp-server community ${weak}`);
  if (has(/^snmp-server community /i)) add('snmp-v2', 'warn', 'SNMP version 1 and 2c is on', 'These versions send the community name as readable text. Version 3 encrypts.');
  if (has(/^enable password /i)) add('enable-password', 'risk', 'The enable password is stored weakly', '"enable secret" stores a hash instead.', 'enable secret <password>\nno enable password');
  if (has(/^username \S+ .*password /i)) add('user-password', 'warn', 'A user has a password instead of a secret', '"username … secret" stores a hash instead of a reversible password.');
  if (!has(/^(ntp server|sntp server) /i)) add('ntp', 'warn', 'No time server', 'Without the right time you cannot line up the log with other devices.', 'ntp server <server>');
  if (!has(/^logging (host )?\d/i) && !has(/^logging host /i)) add('syslog', 'warn', 'The log stays on the device', 'Send a copy to a log server.', 'logging host <server>');
  if (has(/^no spanning-tree vlan/i)) add('loop', 'warn', 'Spanning tree is off for some VLANs', 'One wrong patch cable can take down these VLANs.');
  if (!has(/^aaa new-model$/i)) add('aaa', 'info', 'Logins use local accounts only', 'With RADIUS or TACACS+ everyone has a personal account that you can lock in one place.');
  if (has(/^line vty/i) && !has(/^access-class /i, /^line vty/i)) add('mgmt-acl', 'info', 'The login can be reached from every network', 'An access class limits it to your management network.');
  return out;
}

const ORDER: Severity[] = ['risk', 'warn', 'info'];

export function lintConfig(text: string, platform: Platform): Finding[] {
  if (!text.trim()) return [];
  const found = platform === 'exos' ? lintExos(text) : platform === 'cisco-ios' ? lintCisco(text) : [];
  return found.sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity));
}
