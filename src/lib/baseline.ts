/** Settings every new switch should get before it goes into the network. */
import { exosEntry } from './acl';
import { exosDescription, exosName, exosVlanNames } from './exos';
import { formatIP, parseIP } from './ip';
import { formatPrefix, parseCIDR } from './prefix';

export interface BaseInput {
  platform: 'exos' | 'cisco-ios';
  name: string;
  location: string;
  contact: string;
  zone: string;
  mgmtVlan: string;
  mgmtId: string;
  mgmtAddress: string;
  gateway: string;
  admins: string;
  ntp: string;
  dns: string;
  domain: string;
  syslog: string;
  radius: string;
  snmpUser: string;
  loop: boolean;
  loopVlans: string;
  idle: number;
  banner: string;
}

export const ZONES = [
  { value: 'cet', label: 'Central Europe', exos: 'configure timezone name MET 60 autodst name MDT begins every last sunday march at 1 ends every last sunday october at 1', cisco: ['clock timezone CET 1 0', 'clock summer-time CEST recurring last Sun Mar 2:00 last Sun Oct 3:00'] },
  { value: 'uk', label: 'United Kingdom, Ireland, Portugal', exos: 'configure timezone name GMT 0 autodst name BST begins every last sunday march at 1 ends every last sunday october at 1', cisco: ['clock timezone GMT 0 0', 'clock summer-time BST recurring last Sun Mar 1:00 last Sun Oct 2:00'] },
  { value: 'eastern', label: 'US Eastern', exos: 'configure timezone name EST -300 autodst name EDT', cisco: ['clock timezone EST -5 0', 'clock summer-time EDT recurring'] },
  { value: 'pacific', label: 'US Pacific', exos: 'configure timezone name PST -480 autodst name PDT', cisco: ['clock timezone PST -8 0', 'clock summer-time PDT recurring'] },
  { value: 'utc', label: 'UTC', exos: 'configure timezone 0 noautodst', cisco: ['clock timezone UTC 0 0'] },
];

export interface Section {
  title: string;
  why: string;
  code: string;
  /** A policy file the commands refer to. It has to exist first. */
  file?: { name: string; code: string };
}

const list = (s: string) => s.split(/[\s,]+/).filter(Boolean);
const addresses = (s: string, what: string) =>
  list(s).map((x) => {
    try {
      return formatIP(parseIP(x));
    } catch {
      throw new Error(`${what}: "${x}" is not an IP address.`);
    }
  });
const host = (s: string, what: string) =>
  list(s).map((x) => {
    if (!/^[A-Za-z0-9.:-]+$/.test(x)) throw new Error(`${what}: "${x}" is not a name or address.`);
    return x;
  });
const clean = (s: string) => s.replace(/["\r\n]/g, ' ').trim();

export function baseSettings(i: BaseInput): Section[] {
  const zone = ZONES.find((z) => z.value === i.zone) ?? ZONES[0];
  const mgmt = i.mgmtAddress.trim() ? parseCIDR(i.mgmtAddress) : null;
  if (mgmt && mgmt.len >= (mgmt.ip.version === 4 ? 31 : 127)) throw new Error('Address of the switch: add the subnet length, such as /24.');
  const id = i.mgmtId.trim() ? Number(i.mgmtId) : 0;
  if (id && !(id >= 1 && id <= 4094)) throw new Error('A VLAN ID is from 1 to 4094.');
  const input = {
    ntp: host(i.ntp, 'Time servers'),
    dns: addresses(i.dns, 'DNS servers'),
    syslog: addresses(i.syslog, 'Log servers'),
    radius: addresses(i.radius, 'RADIUS server').slice(0, 1),
    gateway: addresses(i.gateway, 'Gateway').slice(0, 1),
    admins: list(i.admins).map((n) => parseCIDR(n)),
  };
  const parts = i.platform === 'exos' ? exos(i, zone.exos, mgmt, id, input) : cisco(i, zone.cisco, mgmt, id, input);
  return parts.filter((p) => p.lines.length).map((p) => ({ title: p.title, why: p.why, code: p.lines.join('\n'), file: p.file }));
}

type Parsed = { ntp: string[]; dns: string[]; syslog: string[]; radius: string[]; gateway: string[]; admins: ReturnType<typeof parseCIDR>[] };
type Part = { title: string; why: string; lines: string[]; file?: Section['file'] };
type Address = ReturnType<typeof parseCIDR> | null;

function exos(i: BaseInput, zone: string, mgmt: Address, id: number, x: Parsed): Part[] {
  // Traffic of the switch itself leaves through VR-Default when the management VLAN is a normal VLAN.
  const vr = 'vr VR-Default';
  const vlan = exosVlanNames([{ id: id || 1, name: i.mgmtVlan }]).get(id || 1)!;
  const from = mgmt ? formatIP(mgmt.ip) : '<switch address>';
  const user = exosName(i.snmpUser, 'monitoring');
  const policy = 'SSH-ADMINS';
  return [
    {
      title: 'Management network',
      why: 'The switch gets its own address in a VLAN that only administrators can reach.',
      lines: [
        ...(id > 1 ? [`create vlan ${vlan} tag ${id}`, `configure vlan ${vlan} add ports <uplinks> tagged`] : []),
        ...(mgmt ? [`configure vlan ${vlan} ipaddress ${from}/${mgmt.len}`] : []),
        ...x.gateway.map((g) => `configure iproute add default ${g}`),
        ...x.dns.map((d) => `configure dns-client add name-server ${d} ${vr}`),
        ...(i.domain.trim() ? [`configure dns-client add domain-suffix ${host(i.domain, 'Domain')[0]}`] : []),
      ],
    },
    {
      title: 'Name and time',
      why: 'Logs from several devices only fit together when names and clocks are right.',
      lines: [
        `configure snmp sysname ${exosDescription(i.name) || 'SW-01'}`,
        ...(i.location.trim() ? [`configure snmp syslocation "${clean(i.location)}"`] : []),
        ...(i.contact.trim() ? [`configure snmp syscontact "${clean(i.contact)}"`] : []),
        zone,
        ...x.ntp.map((s) => `configure ntp server add ${s} ${vr}`),
        ...(x.ntp.length ? ['enable ntp', `enable ntp vlan ${vlan}`] : []),
      ],
    },
    {
      title: 'Secure access',
      why: 'SSH replaces Telnet, which sends passwords in plain text. The account command asks for the new password.',
      lines: [
        'enable ssh2',
        'disable telnet',
        'disable web http',
        'configure account admin',
        `configure cli idle-timeout ${i.idle}`,
        ...(x.admins.length
          ? [
              `check policy ${policy}`,
              `configure ssh2 access-profile ${policy}`,
            ]
          : []),
      ],
      file: x.admins.length ? { name: policy, code: x.admins.map((a, n) => exosEntry(`admins-${n + 1}`, [`source-address ${formatPrefix(a.prefix)}`], 'permit')).join('\n') } : undefined,
    },
    ...(x.radius.length
      ? [
          {
            title: 'Personal logins',
            why: 'Administrators log in with their own account, checked by the RADIUS server. The local account stays for emergencies.',
            lines: [`configure radius mgmt-access primary server ${x.radius[0]} client-ip ${from} ${vr}`, 'configure radius mgmt-access primary shared-secret <secret>', 'enable radius mgmt-access'],
          },
        ]
      : []),
    {
      title: 'Logging',
      why: 'The log on the switch is small. A copy on a server survives a crash and helps after an incident.',
      lines: x.syslog.length ? [...x.syslog.slice(0, 4).map((s) => `configure syslog add ${s} ${vr} local7`), 'enable syslog'] : [],
    },
    {
      title: 'Monitoring',
      why: 'SNMP version 3 encrypts the data and checks who asks. Versions 1 and 2c do neither.',
      lines: i.snmpUser.trim()
        ? [
            'configure snmpv3 add access readers sec-model usm sec-level priv read-view defaultAdminView',
            `configure snmpv3 add user ${user} authentication sha <password-1> privacy aes 128 <password-2>`,
            `configure snmpv3 add group readers user ${user} sec-model usm`,
            'enable snmp access snmpv3',
            'disable snmp access snmp-v1v2c',
          ]
        : [],
    },
    {
      title: 'Loop protection',
      why: 'ELRP sends test packets. When one comes back, there is a loop, and the port is switched off for 5 minutes.',
      lines: i.loop
        ? [
            'enable elrp-client',
            ...(list(i.loopVlans).length ? list(i.loopVlans) : ['<vlan>']).map((v) => `configure elrp-client periodic ${v} ports all interval 1 seconds log-and-trap disable-port egress duration 300`),
            'configure elrp-client disable-ports exclude <uplinks>',
          ]
        : [],
    },
    {
      title: 'Banner',
      why: 'Shown before the login. The command waits for the text. An empty line ends it.',
      lines: i.banner.trim() ? ['configure banner before-login', ...i.banner.trim().split('\n').filter((l) => l.trim()).slice(0, 23).map((l) => l.slice(0, 79)), ''] : [],
    },
  ];
}

function cisco(i: BaseInput, zone: string[], mgmt: Address, id: number, x: Parsed): Part[] {
  const source = id ? [`Vlan${id}`] : [];
  const mask = (len: number) => formatIP({ version: 4, value: ((1n << 32n) - 1n) ^ ((1n << BigInt(32 - len)) - 1n) });
  const wildcard = (len: number) => formatIP({ version: 4, value: (1n << BigInt(32 - len)) - 1n });
  const v4 = x.admins.filter((a) => a.ip.version === 4);
  return [
    {
      title: 'Management network',
      why: 'The switch gets its own address in a VLAN that only administrators can reach.',
      lines: [
        ...(id ? [`vlan ${id}`, ...(i.mgmtVlan.trim() ? [` name ${i.mgmtVlan.trim().replace(/\s+/g, '_')}`] : [])] : []),
        ...(mgmt && id
          ? [`interface Vlan${id}`, mgmt.ip.version === 4 ? ` ip address ${formatIP(mgmt.ip)} ${mask(mgmt.len)}` : ` ipv6 address ${formatIP(mgmt.ip)}/${mgmt.len}`, ' no shutdown', 'exit']
          : []),
        ...x.gateway.map((g) => (g.includes(':') ? `ipv6 route ::/0 ${g}` : `ip default-gateway ${g}`)),
        ...(x.dns.length ? [`ip name-server ${x.dns.join(' ')}`] : ['no ip domain lookup']),
        ...(i.domain.trim() ? [`ip domain name ${host(i.domain, 'Domain')[0]}`] : []),
      ],
    },
    {
      title: 'Name and time',
      why: 'Logs from several devices only fit together when names and clocks are right.',
      lines: [
        `hostname ${i.name.trim().replace(/[^A-Za-z0-9-]+/g, '-') || 'SW-01'}`,
        ...zone,
        'service timestamps log datetime msec localtime show-timezone',
        ...x.ntp.map((s) => `ntp server ${s}`),
        ...(i.location.trim() ? [`snmp-server location ${clean(i.location)}`] : []),
        ...(i.contact.trim() ? [`snmp-server contact ${clean(i.contact)}`] : []),
      ],
    },
    {
      title: 'Secure access',
      why: 'SSH replaces Telnet, which sends passwords in plain text. Keep your session open until a second login works.',
      lines: [
        'username admin privilege 15 algorithm-type sha256 secret <password>',
        'crypto key generate rsa modulus 3072',
        'ip ssh version 2',
        'no ip http server',
        'no ip http secure-server',
        'service password-encryption',
        ...(v4.length ? ['ip access-list standard SSH-ADMINS', ...v4.map((a) => ` permit ${formatIP({ version: 4, value: a.prefix.network })}${a.len === 32 ? '' : ` ${wildcard(a.len)}`}`)] : []),
        'line vty 0 15',
        ' transport input ssh',
        ...(x.radius.length ? [] : [' login local']),
        ` exec-timeout ${i.idle} 0`,
        ...(v4.length ? [' access-class SSH-ADMINS in'] : []),
        'exit',
      ],
    },
    ...(x.radius.length
      ? [
          {
            title: 'Personal logins',
            why: 'Administrators log in with their own account, checked by the RADIUS server. The local account works when the server does not answer.',
            lines: [
              'radius server ADMIN-LOGIN',
              ` address ${x.radius[0].includes(':') ? 'ipv6' : 'ipv4'} ${x.radius[0]} auth-port 1812 acct-port 1813`,
              ' key <secret>',
              'exit',
              'aaa new-model',
              'aaa authentication login default group radius local',
              'aaa authorization exec default group radius local',
            ],
          },
        ]
      : []),
    {
      title: 'Logging',
      why: 'The log on the switch is small. A copy on a server survives a crash and helps after an incident.',
      lines: x.syslog.length ? [...x.syslog.map((s) => `logging host ${s}`), 'logging trap informational', ...source.map((s) => `logging source-interface ${s}`)] : [],
    },
    {
      title: 'Monitoring',
      why: 'SNMP version 3 encrypts the data and checks who asks. Versions 1 and 2c do neither.',
      lines: i.snmpUser.trim() ? ['snmp-server group READERS v3 priv', `snmp-server user ${exosName(i.snmpUser, 'monitoring')} READERS v3 auth sha <password-1> priv aes 128 <password-2>`] : [],
    },
    {
      title: 'Loop protection',
      why: 'Spanning tree blocks loops. BPDU guard switches a user port off when someone connects a switch to it.',
      lines: i.loop ? ['spanning-tree mode rapid-pvst', 'spanning-tree portfast bpduguard default'] : [],
    },
    { title: 'Banner', why: 'Shown before the login.', lines: i.banner.trim() ? ['banner login ^', ...i.banner.trim().replace(/\^/g, '').split('\n'), '^'] : [] },
  ];
}
