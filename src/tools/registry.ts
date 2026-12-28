import type { ComponentType } from 'react';
import Acl from './Acl';
import AddressPlan from './AddressPlan';
import Availability from './Availability';
import BackupPlanner from './BackupPlanner';
import ClusterSizing from './ClusterSizing';
import Licensing from './Licensing';
import PowerPlanner from './PowerPlanner';
import StorageCapacity from './StorageCapacity';
import BaseSettings from './BaseSettings';
import MlagPair from './MlagPair';
import TrafficAcl from './TrafficAcl';
import HypervisorCommands from './HypervisorCommands';
import VirtualNetwork from './VirtualNetwork';
import Certificate from './Certificate';
import ChangePlanner from './ChangePlanner';
import Checklist from './Checklist';
import Commands from './Commands';
import ConfigCheck from './ConfigCheck';
import ConfigGen from './ConfigGen';
import Convert from './Convert';
import Csr from './Csr';
import Ipv4Calc from './Ipv4Calc';
import Ipv6Calc from './Ipv6Calc';
import Mac from './Mac';
import Mtu from './Mtu';
import Overlap from './Overlap';
import Ports from './Ports';
import Summarize from './Summarize';
import Throughput from './Throughput';
import Vlsm from './Vlsm';
import WifiChannels from './WifiChannels';
import WifiPower from './WifiPower';

// Tool code is small, so it is bundled eagerly for instant navigation.
// Only the OUI vendor database (MAC tool) is loaded lazily.
/** Task areas, in menu order. */
export const GROUPS = [
  { title: 'IP addressing', intro: 'Calculate, plan and check address space.' },
  { title: 'Switches & routing', intro: 'Build and check device configuration. ExtremeXOS comes first.' },
  { title: 'Virtualization', intro: 'Size, connect and license hypervisor hosts.' },
  { title: 'Infrastructure', intro: 'Availability, backup, power and changes.' },
  { title: 'Links & Wi-Fi', intro: 'Packet sizes, transfer times and radio channels.' },
  { title: 'Certificates', intro: 'Request and read certificates.' },
  { title: 'Troubleshooting', intro: 'Commands and checks for when something is broken.' },
] as const;

export interface ToolDef {
  path: string;
  title: string;
  summary: string;
  group: (typeof GROUPS)[number]['title'];
  /** Extra search words that do not appear in the title or summary. */
  words?: string;
  component: ComponentType;
}

export const TOOLS: ToolDef[] = [
  { path: '/ipv4', title: 'IPv4 calculator', summary: 'Network, broadcast, host range, masks and subnetting', words: 'subnet cidr netmask', group: 'IP addressing', component: Ipv4Calc },
  { path: '/ipv6', title: 'IPv6 calculator', summary: 'Compress and expand, prefix ranges, reverse zones, EUI-64', words: 'slaac ptr', group: 'IP addressing', component: Ipv6Calc },
  { path: '/convert', title: 'Format converter', summary: 'Dotted, integer, hex, binary and IPv6-embedded forms', words: 'nat64 6to4', group: 'IP addressing', component: Convert },
  { path: '/addresses', title: 'Address plan', summary: 'Find free space around what is in use and place new subnets', words: 'ipam vlan subnet free gateway', group: 'IP addressing', component: AddressPlan },
  { path: '/vlsm', title: 'VLSM planner', summary: 'Add segments and carve a block into fitting subnets', words: 'subnet hosts', group: 'IP addressing', component: Vlsm },
  { path: '/summarize', title: 'Route summarizer', summary: 'Aggregate prefixes and ranges into fewest CIDRs', words: 'supernet aggregate', group: 'IP addressing', component: Summarize },
  { path: '/overlap', title: 'Overlap checker', summary: 'Find conflicting prefixes between two lists', words: 'conflict duplicate', group: 'IP addressing', component: Overlap },
  { path: '/config', title: 'Config generator', summary: 'Build VLANs, link aggregation, ports and routes step by step', words: 'exos cisco junos routeros vlan trunk lag lacp snippet', group: 'Switches & routing', component: ConfigGen },
  { path: '/config-check', title: 'Config compare & check', summary: 'Real differences between two configurations, and risky settings', words: 'diff exos cisco audit security telnet snmp', group: 'Switches & routing', component: ConfigCheck },
  { path: '/base-settings', title: 'Base settings', summary: 'Name, time, access, logging and loop protection for a new switch', words: 'exos cisco hardening ntp snmp syslog ssh radius baseline', group: 'Switches & routing', component: BaseSettings },
  { path: '/mlag', title: 'MLAG pair', summary: 'Matching configuration for two EXOS switches that act as one', words: 'exos lacp lag isc redundancy core stack', group: 'Switches & routing', component: MlagPair },
  { path: '/traffic', title: 'Traffic rules', summary: 'Who may talk to whom, as one access list per VLAN', words: 'acl firewall segmentation exos cisco matrix zone', group: 'Switches & routing', component: TrafficAcl },
  { path: '/acl', title: 'ACL & wildcard builder', summary: 'EXOS policies, ACLs and prefix lists from prefixes', words: 'access list wildcard mask prefix-list', group: 'Switches & routing', component: Acl },
  { path: '/mac', title: 'MAC address tool', summary: 'Format conversion and OUI vendor lookup', words: 'vendor manufacturer', group: 'Switches & routing', component: Mac },
  { path: '/change', title: 'Change plan', summary: 'Steps, checks and rollback for a maintenance window', words: 'maintenance ticket upgrade downtime', group: 'Infrastructure', component: ChangePlanner },
  { path: '/cluster', title: 'Cluster sizing', summary: 'Hosts needed for your virtual machines, with one host down', words: 'vm vcpu ram numa vmware proxmox hyper-v rvtools overcommit', group: 'Virtualization', component: ClusterSizing },
  { path: '/storage', title: 'Storage capacity', summary: 'Usable space for RAID, ZFS, Ceph and vSAN', words: 'raid zfs ceph vsan disk drive rebuild tib', group: 'Virtualization', component: StorageCapacity },
  { path: '/virtual-network', title: 'Virtual network', summary: 'Network of a hypervisor host with the matching EXOS switch ports', words: 'vswitch vmbr bond lacp portgroup set teaming proxmox esxi hyper-v vlan trunk', group: 'Virtualization', component: VirtualNetwork },
  { path: '/hypervisor-commands', title: 'Hypervisor commands', summary: 'Proxmox, ESXi and Hyper-V side by side, and moving from VMware', words: 'qm esxcli vim-cmd powershell snapshot migrate cli vmware', group: 'Virtualization', component: HypervisorCommands },
  { path: '/licensing', title: 'License counter', summary: 'Core licenses for VMware and Windows Server', words: 'broadcom vcf vvf datacenter standard cost', group: 'Virtualization', component: Licensing },
  { path: '/availability', title: 'Availability calculator', summary: 'Expected downtime of a chain of components', words: 'sla uptime nines mtbf redundancy', group: 'Infrastructure', component: Availability },
  { path: '/backup', title: 'Backup planner', summary: 'Backup storage, backup window and restore time', words: 'veeam rto rpo gfs retention repository restore', group: 'Infrastructure', component: BackupPlanner },
  { path: '/power', title: 'Power planner', summary: 'PoE budget, rack load, UPS runtime and heat', words: 'poe ups watt btu rack battery', group: 'Infrastructure', component: PowerPlanner },
  { path: '/mtu', title: 'MTU & MSS calculator', summary: 'Tunnel overhead for GRE, IPsec, VXLAN, WireGuard and more', words: 'jumbo fragmentation', group: 'Links & Wi-Fi', component: Mtu },
  { path: '/throughput', title: 'Bandwidth & TCP', summary: 'Transfer time, BDP, window and loss limits', words: 'speed latency copy', group: 'Links & Wi-Fi', component: Throughput },
  { path: '/wifi-channels', title: 'Wi-Fi channel planner', summary: 'Channels, overlap and limits for 2.4, 5 and 6 GHz', words: 'wlan dfs radar', group: 'Links & Wi-Fi', component: WifiChannels },
  { path: '/wifi-power', title: 'Wi-Fi power converter', summary: 'dBm to mW, radiated power and legal limits', words: 'wlan eirp antenna', group: 'Links & Wi-Fi', component: WifiPower },
  { path: '/csr', title: 'CSR generator', summary: 'Private key and signing request, made in your browser', words: 'tls ssl certificate request', group: 'Certificates', component: Csr },
  { path: '/certificate', title: 'Certificate decoder', summary: 'Names, expiry, key and chain of a certificate or CSR', words: 'tls ssl x509 pem', group: 'Certificates', component: Certificate },
  { path: '/checklist', title: 'Connectivity checklist', summary: 'Step-by-step checks from the link up to the application', group: 'Troubleshooting', component: Checklist },
  { path: '/commands', title: 'Troubleshooting commands', summary: 'ExtremeXOS, Windows and Debian network commands, side by side', words: 'ping traceroute dns arp cli', group: 'Troubleshooting', component: Commands },
  { path: '/ports', title: 'Port reference', summary: 'Searchable well-known ports and IP protocol numbers', words: 'tcp udp service', group: 'Troubleshooting', component: Ports },
];

/** Tools that contain every word, those with a match in the title first. */
export function searchTools(query: string): ToolDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const inTitle = (t: ToolDef) => words.every((w) => t.title.toLowerCase().includes(w));
  const found = TOOLS.filter((t) => words.every((w) => `${t.title} ${t.summary} ${t.group} ${t.words ?? ''}`.toLowerCase().includes(w)));
  return [...found.filter(inTitle), ...found.filter((t) => !inTitle(t))];
}
