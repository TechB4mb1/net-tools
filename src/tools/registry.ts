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
/** Task areas, in menu order. */
export const GROUPS = [
  { title: 'IP addressing', intro: 'Calculate, plan and check address space.' },
  { title: 'Switches & routing', intro: 'Build and check device configuration. ExtremeXOS comes first.' },
  { title: 'Virtualization', intro: 'Size, connect and license hypervisor hosts.' },
  { title: 'Infrastructure planning', intro: 'Availability, backup, power and changes.' },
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
  { path: '/vlsm', title: 'VLSM planner', summary: 'Add segments and carve a block into fitting subnets', words: 'subnet hosts', group: 'IP addressing', component: Vlsm },
  { path: '/summarize', title: 'Route summarizer', summary: 'Aggregate prefixes and ranges into fewest CIDRs', words: 'supernet aggregate', group: 'IP addressing', component: Summarize },
  { path: '/overlap', title: 'Overlap checker', summary: 'Find conflicting prefixes between two lists', words: 'conflict duplicate', group: 'IP addressing', component: Overlap },
  { path: '/config', title: 'Config generator', summary: 'Build VLANs, link aggregation, ports and routes step by step', words: 'exos cisco junos routeros vlan trunk lag lacp snippet', group: 'Switches & routing', component: ConfigGen },
  { path: '/acl', title: 'ACL & wildcard builder', summary: 'EXOS policies, ACLs and prefix lists from prefixes', words: 'access list wildcard mask prefix-list', group: 'Switches & routing', component: Acl },
  { path: '/mac', title: 'MAC address tool', summary: 'Format conversion and OUI vendor lookup', words: 'vendor manufacturer', group: 'Switches & routing', component: Mac },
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
