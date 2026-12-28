/** ExtremeXOS (Switch Engine) naming rules shared by the generators. */

/**
 * Names EXOS refuses or already uses: the "Reserved Keywords" table of the user guide, which
 * Extreme calls not exhaustive, plus built-in names and CLI options. Case does not matter.
 */
const RESERVED = new Set(
  `aaa access-list account accounts acl all auto-peering auto-provision avb bandwidth banner bfd bgp bootprelay bootrom brm bvlan cdp cfgmgr cfm
  checkpoint-data clear clear-flow cli clipaging configuration configure cos-index counters cp cpu-monitoring create cvlan dcbx debug default delete
  devmgr dhcp dhcp-client dhcp-server dhcpv6 diagnostics diffserv disable dns dns-client dos-protect dot1ag dot1p dot1q ds dwdm eaps edp egress elrp
  elrp-client elsm ems enable epm erps esrp ethernet evpn exit exsh-var fabric failsafe-account fdb firmware flow-redirect force_synchronize forwarding
  from get gptp hal hclag icmp identity-management idletimeout idmgr igmp image ingress inline-power ip ip-fix ip-mtu ip-security ipagent iparp ipconfig
  ipforwarding ipmc ipmcforwarding ipmroute iproute ipstats ipv4 ipv6 irdp isid isis jumbo-frame jumbo-frame-size kernel l2pt l2stats l2vpn lacp ldap
  learning led license license-info licenses licmgr lldp load log logout mac mac-binding mac-lockdown-timeout mac-locking macsec management mcast mcm
  mcmgr memory memorycard meter mgmt mirror mirroring mlag mld modify mpls mrp msdp msgsrv msrp mstp mv mvr mvrp neighbor-discovery netlogin nettools
  network-clock node nodealias ntp online orchestration ospf ospfv3 ospvdebug otm packet performance pim poe policy ports power primary printk
  private-vlan process protocol put pwmib q qosprofile qosscheduler quit radius radius-accounting refresh rip ripng rmon router-discovery rtmgr run
  safe-default-script save screen script secondary security session set sflow sharing show slot slot-poll-interval slpp snmp snmpmaster snmpv3
  sntp-client source ssh2 sshd2 ssl stacking stacking-support stm stp stpd svlan switch sys-health-check sys-recovery-level syslog system tacacs tech
  tech-support telnet telnetd tftpd throw thttpd time traffic trusted-servers tunnel twamp udp udp-echo-server udp-profile unconfigure update upload upm
  usleep validate var version vid virtual-network virtual-router vlan vm vm-tracking vman vpex vpls vr vrrp vsm watchdog web wred wredprofile xml-mode
  xml-notification xml-test xmlc xmld xx_force_synchronize xx_synchronize xx_synchronize2`.split(/\s+/),
);

/** Letters, digits, "_" and "-", starting with a letter, at most 32 characters. */
export function exosName(name: string, fallback: string): string {
  let n = name
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!n) return fallback;
  if (!/^[A-Za-z]/.test(n)) n = `N_${n}`;
  n = n.slice(0, 32);
  return RESERVED.has(n.toLowerCase()) ? `${n.slice(0, 28)}_1` : n;
}

/** VLAN names by ID, unique and accepted by EXOS. VLAN 1 is the built-in "Default". */
export function exosVlanNames(vlans: { id: number; name: string }[]): Map<number, string> {
  const out = new Map<number, string>();
  const used = new Set<string>();
  for (const v of vlans) {
    if (out.has(v.id)) continue;
    let name = `VLAN_${String(v.id).padStart(4, '0')}`;
    if (v.id === 1) name = 'Default';
    else if (v.name) {
      const plain = exosName(v.name, name);
      const changed = RESERVED.has(v.name.toLowerCase()) || used.has(plain.toLowerCase());
      name = changed ? `${v.name.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 27)}_${v.id}` : plain;
      if (!/^[A-Za-z]/.test(name)) name = `N_${name}`;
    }
    used.add(name.toLowerCase());
    out.set(v.id, name);
  }
  return out;
}

/** Port descriptions may not contain spaces, quotes or <>:;?& and must start with a letter or digit. */
export const exosDescription = (s: string): string =>
  s
    .trim()
    .replace(/\s+/g, '_')
    .replace(/["'<>:;?&]/g, '-')
    .replace(/^[^A-Za-z0-9]+/, '')
    .slice(0, 255);

/** "1", "1:1", "1:1-12" or a comma-separated mix, as EXOS port lists are written. */
export const isExosPortList = (s: string): boolean => /^\d+(:\d+)?(-\d+(:\d+)?)?(,\d+(:\d+)?(-\d+(:\d+)?)?)*$/.test(s);
