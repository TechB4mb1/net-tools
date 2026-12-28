import { describe, expect, it } from 'vitest';
import { compactPorts, detectPlatform, diffConfigs, expandPorts, maskSecrets } from './configdiff';
import { lintConfig } from './configlint';

const ids = (text: string, p: 'exos' | 'cisco-ios' = 'exos') => lintConfig(text, p).map((f) => f.id);

describe('platform detection', () => {
  it('recognizes each platform', () => {
    expect(detectPlatform('create vlan USERS tag 10\nconfigure vlan USERS add ports 1 tagged')).toBe('exos');
    expect(detectPlatform('hostname sw1\n!\ninterface Gi1/0/1\n switchport mode access')).toBe('cisco-ios');
    expect(detectPlatform('system {\n    host-name r1;\n}')).toBe('junos');
    expect(detectPlatform('/interface vlan\nadd interface=bridge1 vlan-id=10')).toBe('routeros');
    expect(detectPlatform('hello')).toBeNull();
  });
});

describe('port lists', () => {
  it('expands and compacts', () => {
    expect(expandPorts('1:1-3,2:7')).toEqual(['1:1', '1:2', '1:3', '2:7']);
    expect(expandPorts('5-6')).toEqual(['5', '6']);
    expect(compactPorts(['1:10', '1:2', '1:1', '1:3', '2:1'])).toBe('1:1-3,1:10,2:1');
  });
});

describe('comparison', () => {
  it('ignores order, comments, quotes and the way ports are written', () => {
    const a = '# Module vlan\ncreate vlan "USERS" tag 10\nconfigure vlan USERS add ports 1:1-3 tagged\nenable ssh2';
    const b = 'enable ssh2\ncreate vlan USERS tag 10\nconfigure vlan USERS add ports 1:1,1:2,1:3 tagged';
    expect(diffConfigs(a, b, 'exos')).toEqual([]);
  });
  it('shows only the ports that changed', () => {
    expect(diffConfigs('configure vlan A add ports 1:1-4 tagged', 'configure vlan A add ports 1:1-2,1:5-6 tagged', 'exos')).toEqual([
      { kind: 'removed', path: '', before: 'configure vlan A add ports 1:3-4 tagged' },
      { kind: 'added', path: '', after: 'configure vlan A add ports 1:5-6 tagged' },
    ]);
  });
  it('pairs a changed value', () => {
    expect(diffConfigs('configure snmp sysname sw1', 'configure snmp sysname sw2', 'exos')).toEqual([{ kind: 'changed', path: '', before: 'configure snmp sysname sw1', after: 'configure snmp sysname sw2' }]);
  });
  it('keeps blocks apart', () => {
    const a = 'interface Gi1/0/1\n switchport access vlan 10\n!\ninterface Gi1/0/2\n switchport access vlan 20';
    const b = 'interface Gi1/0/2\n switchport access vlan 20\n!\ninterface Gi1/0/1\n switchport access vlan 30';
    expect(diffConfigs(a, b, 'cisco-ios')).toEqual([{ kind: 'changed', path: 'interface Gi1/0/1', before: 'switchport access vlan 10', after: 'switchport access vlan 30' }]);
    expect(diffConfigs('system {\n host-name a;\n}', 'system {\n host-name b;\n}', 'junos')[0]).toMatchObject({ kind: 'changed', path: 'system' });
    expect(diffConfigs('/ip address\nadd address=10.0.0.1/24 interface=a', '/ip address add address=10.0.0.1/24 interface=a', 'routeros')).toEqual([]);
  });
});

describe('secrets', () => {
  it.each([
    'configure radius mgmt-access primary shared-secret encrypted "#$abc"',
    'configure snmp add community readonly abc',
    'configure account admin encrypted $5$abc',
    'configure snmpv3 add user noc authentication sha abc privacy aes 128 abc',
    'enable secret 9 $9$abc',
    'username bob privilege 15 secret 5 $1$abc',
    'snmp-server community abc RO',
    'tacacs-server key 7 abc',
    'add name=wg1 private-key="abc="',
  ])('hides them in %s', (line) => {
    expect(maskSecrets(line)).not.toContain('abc');
    expect(maskSecrets(line)).toContain('•••');
  });
  it('leaves other lines alone', () => {
    for (const l of ['configure vlan USERS ipaddress 10.0.0.1/24', 'configure ntp server add 10.0.0.1', 'service password-encryption']) expect(maskSecrets(l)).toBe(l);
  });
});

const GOOD = `configure snmp sysname sw1
enable ssh2
disable telnet
configure ssh2 access-profile MGMT
enable radius mgmt-access
configure ntp server add 10.0.0.1
enable ntp
configure syslog add 10.0.0.2 local7
enable syslog
enable elrp-client`;

describe('EXOS checks', () => {
  it('finds nothing in a clean configuration', () => expect(ids(GOOD)).toEqual([]));
  it('knows the defaults', () => {
    expect(ids('configure snmp sysname sw1')).toEqual(expect.arrayContaining(['telnet', 'ssh', 'ntp', 'syslog', 'loop', 'aaa']));
    expect(ids('configure snmp sysname sw1')).not.toContain('snmp-v2');
  });
  it('finds default communities and half-finished settings', () => {
    expect(ids(`${GOOD}\nenable snmp access\nconfigure snmp add community readonly public`)).toEqual(['snmp-default', 'snmp-v2']);
    expect(ids(GOOD.replace('enable ntp\n', '').replace('enable syslog\n', ''))).toEqual(['ntp-off', 'syslog-off']);
    expect(ids(`${GOOD}\nenable web http`)).toEqual(['http']);
    expect(ids(`${GOOD}\nenable web https`)).toEqual([]);
  });
  it('checks that the inter-switch link carries all MLAG VLANs', () => {
    const mlag = `${GOOD}
configure vlan isc add ports 1:49 tagged
configure vlan isc ipaddress 10.255.255.1/30
create mlag peer sw2
configure mlag peer sw2 ipaddress 10.255.255.2
configure vlan USERS add ports 1:1 tagged
configure vlan VOICE add ports 1:1,1:49 tagged
enable mlag port 1:1 peer sw2 id 1`;
    const [f] = lintConfig(mlag, 'exos');
    expect(f).toMatchObject({ id: 'mlag-vlans-sw2', severity: 'risk', fix: 'configure vlan USERS add ports 1:49 tagged' });
    expect(ids(`${mlag}\nconfigure vlan USERS add ports 1:49 tagged`)).toEqual([]);
  });
  it('finds static groups and overlapping subnets', () => {
    expect(ids(`${GOOD}\nenable sharing 1:1 grouping 1:1-2 algorithm address-based L3_L4`)).toEqual(['static-lag']);
    expect(ids(`${GOOD}\nenable sharing 1:1 grouping 1:1-2 algorithm address-based L3_L4 lacp`)).toEqual([]);
    expect(ids(`${GOOD}\nconfigure vlan A ipaddress 10.0.0.1 255.255.255.0\nconfigure vlan B ipaddress 10.0.0.129/25`)).toEqual(['overlap-B-A']);
  });
});

describe('Cisco checks', () => {
  const good = 'aaa new-model\nntp server 10.0.0.1\nlogging host 10.0.0.2\nline vty 0 15\n access-class 10 in\n transport input ssh';
  it('passes and fails', () => {
    expect(ids(good, 'cisco-ios')).toEqual([]);
    expect(ids(good.replace('input ssh', 'input telnet ssh'), 'cisco-ios')).toEqual(['telnet']);
    expect(ids(`${good}\nsnmp-server community public RO\nip http server\nenable password x`, 'cisco-ios')).toEqual(['http', 'snmp-default', 'enable-password', 'snmp-v2']);
  });
});
