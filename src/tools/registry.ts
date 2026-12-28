import type { ComponentType } from 'react';
import Acl from './Acl';
import Certificate from './Certificate';
import Checklist from './Checklist';
import Commands from './Commands';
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
export interface ToolDef {
  path: string;
  title: string;
  summary: string;
  group: 'Addressing' | 'Planning' | 'Layer 2' | 'Performance' | 'Wi-Fi' | 'Certificates' | 'Troubleshooting' | 'Reference & config';
  component: ComponentType;
}

export const TOOLS: ToolDef[] = [
  { path: '/ipv4', title: 'IPv4 calculator', summary: 'Network, broadcast, host range, masks and subnetting', group: 'Addressing', component: Ipv4Calc },
  { path: '/ipv6', title: 'IPv6 calculator', summary: 'Compress and expand, prefix ranges, reverse zones, EUI-64', group: 'Addressing', component: Ipv6Calc },
  { path: '/convert', title: 'Format converter', summary: 'Dotted, integer, hex, binary and IPv6-embedded forms', group: 'Addressing', component: Convert },
  { path: '/vlsm', title: 'VLSM planner', summary: 'Add segments and carve a block into fitting subnets', group: 'Planning', component: Vlsm },
  { path: '/summarize', title: 'Route summarizer', summary: 'Aggregate prefixes and ranges into fewest CIDRs', group: 'Planning', component: Summarize },
  { path: '/overlap', title: 'Overlap checker', summary: 'Find conflicting prefixes between two lists', group: 'Planning', component: Overlap },
  { path: '/acl', title: 'ACL & wildcard builder', summary: 'EXOS policies, ACLs and prefix lists from prefixes', group: 'Planning', component: Acl },
  { path: '/mac', title: 'MAC address tool', summary: 'Format conversion and OUI vendor lookup', group: 'Layer 2', component: Mac },
  { path: '/mtu', title: 'MTU & MSS calculator', summary: 'Tunnel overhead for GRE, IPsec, VXLAN, WireGuard and more', group: 'Performance', component: Mtu },
  { path: '/throughput', title: 'Bandwidth & TCP', summary: 'Transfer time, BDP, window and loss limits', group: 'Performance', component: Throughput },
  { path: '/wifi-channels', title: 'Wi-Fi channel planner', summary: 'Channels, overlap and limits for 2.4, 5 and 6 GHz', group: 'Wi-Fi', component: WifiChannels },
  { path: '/wifi-power', title: 'Wi-Fi power converter', summary: 'dBm to mW, radiated power and legal limits', group: 'Wi-Fi', component: WifiPower },
  { path: '/csr', title: 'CSR generator', summary: 'Private key and signing request, made in your browser', group: 'Certificates', component: Csr },
  { path: '/certificate', title: 'Certificate decoder', summary: 'Names, expiry, key and chain of a certificate or CSR', group: 'Certificates', component: Certificate },
  { path: '/checklist', title: 'Connectivity checklist', summary: 'Step-by-step checks from the link up to the application', group: 'Troubleshooting', component: Checklist },
  { path: '/commands', title: 'Troubleshooting commands', summary: 'Windows and Debian network commands, side by side', group: 'Troubleshooting', component: Commands },
  { path: '/ports', title: 'Port reference', summary: 'Searchable well-known ports and IP protocol numbers', group: 'Reference & config', component: Ports },
  { path: '/config', title: 'Config generator', summary: 'Build VLAN, port and route configuration step by step for ExtremeXOS, Cisco, Junos, RouterOS', group: 'Reference & config', component: ConfigGen },
];

export const GROUPS = [...new Set(TOOLS.map((t) => t.group))];
