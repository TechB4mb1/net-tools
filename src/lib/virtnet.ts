/** Network of a virtualization host together with the switch ports it is plugged into. */
import { compactPorts, expandPorts } from './configdiff';
import { exosSharing, formatVlanList, parseVlanLine, type VlanSpec } from './configgen';
import { exosDescription, exosVlanNames, isExosPortList } from './exos';
import { formatIP, parseIP } from './ip';
import { formatMaskV4, parseCIDR } from './prefix';

export type Hypervisor = 'proxmox' | 'esxi' | 'hyperv';
export const HYPERVISORS: { value: Hypervisor; label: string }[] = [
  { value: 'proxmox', label: 'Proxmox VE' },
  { value: 'esxi', label: 'VMware ESXi, standard switch' },
  { value: 'hyperv', label: 'Hyper-V, embedded teaming (SET)' },
];
export const NIC_EXAMPLE: Record<Hypervisor, string> = { proxmox: 'eno1,eno2', esxi: 'vmnic0,vmnic1', hyperv: 'NIC1,NIC2' };

export type SwitchSetup = 'one' | 'mlag' | 'two';

export interface HostNet {
  hypervisor: Hypervisor;
  host: string;
  nics: string;
  /** Proxmox only: the others do not support LACP here. */
  lacp: boolean;
  setup: SwitchSetup;
  portsA: string;
  portsB: string;
  mlagId: string;
  mgmtVlan: string;
  /** Untagged on the wire. */
  mgmtNative: boolean;
  address: string;
  gateway: string;
  vlans: string;
  jumbo: boolean;
}

export interface CodePart {
  title: string;
  text?: string;
  code: string;
}
export interface HostNetResult {
  host: CodePart[];
  switches: CodePart[];
  check: string;
  notes: string[];
}

const portList = (s: string, what: string): string[] => {
  const t = s.replace(/\s+/g, '');
  if (!isExosPortList(t)) throw new Error(`${what}: write ports as 1 or 1:1, such as 1:1,2:1.`);
  return [...new Set(expandPorts(t))];
};

const vlanName = (v: VlanSpec) => v.name || `VLAN${v.id}`;

export function buildHostNet(i: HostNet): HostNetResult {
  const nics = [...new Set(i.nics.split(',').map((n) => n.trim()).filter(Boolean))];
  if (!nics.length) throw new Error('Enter at least one network card.');
  // Windows names may contain spaces. Everything else could break out of the command.
  if (nics.some((n) => !(i.hypervisor === 'hyperv' ? /^[\w .()#-]+$/ : /^[\w.-]+$/).test(n))) throw new Error('Separate the names of the network cards with commas. This name contains characters that are not allowed.');
  const mgmt = Number(i.mgmtVlan);
  if (!Number.isInteger(mgmt) || mgmt < 1 || mgmt > 4094) throw new Error('Management VLAN: enter an ID from 1 to 4094.');
  const addr = parseCIDR(i.address);
  if (addr.ip.version !== 4 || addr.len > 30) throw new Error('Address of the host: enter an IPv4 address with its length, such as 10.0.99.21/24.');
  const gw = i.gateway.trim() ? parseIP(i.gateway) : null;
  const gateway = gw ? formatIP(gw) : '';
  const listed = i.vlans
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map(parseVlanLine);
  const guests = listed.filter((v, n) => v.id !== mgmt && listed.findIndex((o) => o.id === v.id) === n);
  const all: VlanSpec[] = [listed.find((v) => v.id === mgmt) ?? { id: mgmt, name: 'MGMT_HOSTS', addresses: [] }, ...guests].sort((a, b) => a.id - b.id);
  const lacp = i.hypervisor === 'proxmox' && i.lacp && nics.length > 1;
  const notes: string[] = [];

  if (nics.length === 1) notes.push('With one network card, a single cable or port takes the host offline. Use at least two.');
  if (lacp && i.setup === 'two') throw new Error('LACP needs a stack or an MLAG pair. With two separate switches, turn LACP off.');
  if (gw && (gw.version !== 4 || gw.value >> BigInt(32 - addr.len) !== addr.ip.value >> BigInt(32 - addr.len))) notes.push('The gateway is not in the subnet of the host.');
  if (i.jumbo) notes.push('Large frames only work if every device in the VLAN and every switch on the way allows them. The checks below contain a ping that must not be split.');

  const a = portList(i.portsA, i.setup === 'one' ? 'Switch ports' : 'First switch');
  const b = i.setup === 'one' ? [] : portList(i.portsB, 'Second switch');
  if (a.length + b.length !== nics.length)
    notes.push(`The host has ${nics.length} network ${nics.length === 1 ? 'card' : 'cards'}, but you entered ${a.length + b.length} switch ${a.length + b.length === 1 ? 'port' : 'ports'}.`);

  const names = exosVlanNames(all);
  const switchCode = (ports: string[]): string => {
    // A group is addressed by its first port, single ports one by one.
    const use = lacp ? [ports[0]] : ports;
    const list = compactPorts(use);
    const out = all.filter((v) => v.id !== 1).map((v) => `create vlan ${names.get(v.id)} tag ${v.id}`);
    if (lacp || !(i.mgmtNative && mgmt === 1)) out.push(`configure vlan Default delete ports ${compactPorts(ports)}`);
    // Matches bond-lacp-rate fast on the host, so a dead link is noticed after 3 instead of 90 seconds.
    if (lacp) out.push(exosSharing(ports, true), `configure sharing ${ports[0]} lacp timeout short`);
    for (const v of all) out.push(`configure vlan ${names.get(v.id)} add ports ${list} ${v.id === mgmt && i.mgmtNative ? 'untagged' : 'tagged'}`);
    for (const p of use) out.push(`configure ports ${p} description-string ${exosDescription(i.host) || 'host'}`);
    if (i.jumbo) out.push(`enable jumbo-frame ports ${compactPorts(ports)}`);
    if (lacp && i.setup === 'mlag') out.push(`enable mlag port ${ports[0]} peer <peer> id ${i.mlagId.trim() || '<id>'}`);
    return out.join('\n');
  };
  const text = lacp ? 'The ports form one group with LACP.' : 'Normal ports with the same VLANs. Do not join them with "enable sharing", because this host does not use LACP.';
  const mlag = lacp && i.setup === 'mlag' ? ' Replace <peer> with the name of the other switch. The ID is the same on both.' : '';
  const switches: CodePart[] =
    i.setup === 'one'
      ? [{ title: 'Switch or stack', text, code: switchCode(a) }]
      : [
          { title: 'First switch', text: text + mlag, code: switchCode(a) },
          { title: 'Second switch', code: switchCode(b) },
        ];

  const input: Input = { nics, mgmt, ip: formatIP(addr.ip), len: addr.len, gateway, guests, lacp, native: i.mgmtNative, jumbo: i.jumbo };
  const host = i.hypervisor === 'proxmox' ? proxmox(input) : i.hypervisor === 'esxi' ? esxi(input) : hyperv(input);
  return { ...host, switches, notes: [...notes, ...host.notes] };
}

interface Input {
  nics: string[];
  mgmt: number;
  ip: string;
  len: number;
  gateway: string;
  guests: VlanSpec[];
  lacp: boolean;
  native: boolean;
  jumbo: boolean;
}
type HostPart = Omit<HostNetResult, 'switches'>;
const lines = (list: (string | false | '')[]) => list.filter((l): l is string => typeof l === 'string').join('\n');

function proxmox({ nics, mgmt, ip, len, gateway, guests, lacp, native, jumbo }: Input): HostPart {
  const bond = nics.length > 1;
  const mtu = jumbo ? ['    mtu 9000'] : [];
  const address = [`    address ${ip}/${len}`, ...(gateway ? [`    gateway ${gateway}`] : [])];
  // An untagged management network uses the bridge itself, a tagged one gets an interface on it.
  const vids = formatVlanList([...guests.map((g) => g.id), ...(native ? [] : [mgmt])].sort((x, y) => x - y)).replace(/,/g, ' ');
  const code = [
    'auto lo',
    'iface lo inet loopback',
    '',
    ...nics.flatMap((n) => [`iface ${n} inet manual`, ...mtu]),
    '',
    ...(bond
      ? [
          'auto bond0',
          'iface bond0 inet manual',
          `    bond-slaves ${nics.join(' ')}`,
          '    bond-miimon 100',
          ...(lacp ? ['    bond-mode 802.3ad', '    bond-lacp-rate fast', '    bond-xmit-hash-policy layer2+3'] : ['    bond-mode active-backup', `    bond-primary ${nics[0]}`]),
          ...mtu,
          '',
        ]
      : []),
    'auto vmbr0',
    `iface vmbr0 inet ${native ? 'static' : 'manual'}`,
    ...(native ? address : []),
    `    bridge-ports ${bond ? 'bond0' : nics[0]}`,
    '    bridge-stp off',
    '    bridge-fd 0',
    '    bridge-vlan-aware yes',
    `    bridge-vids ${vids || '2-4094'}`,
    ...mtu,
    ...(native ? [] : ['', `auto vmbr0.${mgmt}`, `iface vmbr0.${mgmt} inet static`, ...address]),
  ].join('\n');
  return {
    host: [
      { title: 'Keep a copy', text: 'Do this on the console of the host. A mistake here cuts the network.', code: 'cp /etc/network/interfaces /root/interfaces.backup' },
      { title: 'Content of /etc/network/interfaces', code },
      { title: 'Apply it', code: 'ifreload -a' },
      ...(guests.length
        ? [{ title: 'Connect a new machine', text: `The VLAN is set on the network card of the machine, here ${vlanName(guests[0])}. On an existing machine this replaces card 0 and its MAC address.`, code: `qm set <vmid> --net0 virtio,bridge=vmbr0,tag=${guests[0].id}` }]
        : []),
    ],
    check: lines([bond && 'cat /proc/net/bonding/bond0', 'bridge vlan show', gateway && `ping -c 4 ${gateway}`, jumbo && 'ping -M do -s 8972 <other host>']),
    notes: [
      `Give the cluster traffic of Proxmox (Corosync) its own network card if you can. It reacts badly to delay on a busy link.${lacp ? ' If it also uses this group, both sides need the fast LACP timer, which is set below.' : ''}`,
    ],
  };
}

function esxi({ nics, mgmt, ip, len, gateway, guests, native, jumbo }: Input): HostPart {
  const vs = 'esxcli network vswitch standard';
  const network = [
    ...nics.slice(1).map((n) => `${vs} uplink add --uplink-name=${n} --vswitch-name=vSwitch0`),
    `${vs} policy failover set --vswitch-name=vSwitch0 --active-uplinks=${nics.join(',')} --load-balancing=portid`,
    ...(jumbo ? [`${vs} set --vswitch-name=vSwitch0 --mtu=9000`] : []),
  ];
  const groups = guests.flatMap((g) => [`${vs} portgroup add --portgroup-name="${vlanName(g).replace(/["$`\\]/g, '')}" --vswitch-name=vSwitch0`, `${vs} portgroup set --portgroup-name="${vlanName(g).replace(/["$`\\]/g, '')}" --vlan-id=${g.id}`]);
  return {
    host: [
      { title: 'Network cards', text: `Run this in the ESXi shell. ${nics[0]} is already part of vSwitch0 after the installation.`, code: network.join('\n') },
      ...(groups.length ? [{ title: 'One port group per VLAN', code: groups.join('\n') }] : []),
      {
        title: 'Management address',
        text: 'Do this last and on the console, because the connection drops.',
        code: lines([
          `${vs} portgroup set --portgroup-name="Management Network" --vlan-id=${native ? 0 : mgmt}`,
          `esxcli network ip interface ipv4 set --interface-name=vmk0 --type=static --ipv4=${ip} --netmask=${formatMaskV4(len)}`,
          gateway && `esxcli network ip route ipv4 add --network=default --gateway=${gateway}`,
        ]),
      },
    ],
    check: lines(['esxcli network nic list', `${vs} list`, `${vs} portgroup list`, gateway && `vmkping ${gateway}`, jumbo && 'vmkping -d -s 8972 <other host>']),
    notes: [
      'A standard switch cannot use LACP. That needs the distributed switch of vCenter. This setup spreads the machines over the cards and survives a failed cable.',
      ...(jumbo ? ['Storage and vMotion interfaces (vmk) need the larger frame size as well: esxcli network ip interface set --interface-name=vmk1 --mtu=9000'] : []),
    ],
  };
}

function hyperv({ nics, mgmt, ip, len, gateway, guests, native, jumbo }: Input): HostPart {
  const code = lines([
    `New-VMSwitch -Name "vSwitch" -NetAdapterName ${nics.map((n) => `"${n}"`).join(',')} -EnableEmbeddedTeaming $true -AllowManagementOS $false`,
    'Add-VMNetworkAdapter -ManagementOS -Name "Management" -SwitchName "vSwitch"',
    !native && `Set-VMNetworkAdapterVlan -ManagementOS -VMNetworkAdapterName "Management" -Access -VlanId ${mgmt}`,
    `New-NetIPAddress -InterfaceAlias "vEthernet (Management)" -IPAddress ${ip} -PrefixLength ${len}${gateway ? ` -DefaultGateway ${gateway}` : ''}`,
    ...(jumbo ? nics.map((n) => `Set-NetAdapterAdvancedProperty -Name "${n}" -RegistryKeyword "*JumboPacket" -RegistryValue 9014`) : []),
  ]);
  return {
    host: [
      { title: 'Virtual switch and management address', text: 'Run this in PowerShell as administrator on the console. The network drops while the switch is created.', code },
      ...(guests.length
        ? [
            {
              title: 'Connect a machine',
              text: `The VLAN is set on the network adapter of the machine, here ${vlanName(guests[0])}.`,
              code: `Connect-VMNetworkAdapter -VMName "<machine>" -SwitchName "vSwitch"\nSet-VMNetworkAdapterVlan -VMName "<machine>" -Access -VlanId ${guests[0].id}`,
            },
          ]
        : []),
    ],
    check: lines(['Get-VMSwitchTeam -Name "vSwitch"', 'Get-VMNetworkAdapterVlan', gateway && `Test-NetConnection ${gateway}`, jumbo && 'ping -f -l 8972 <other host>']),
    notes: ['Embedded teaming works without LACP. All cards in the team should be the same model with the same speed.'],
  };
}
