import { describe, expect, it } from 'vitest';
import { baseSettings, type BaseInput } from './baseline';
import { buildPair, parseLink, parseVlans, type PairSettings } from './mlag';
import { allowed, INTERNET, parsePorts, parseRule, parseZone, trafficLists, zoneOverlap, type Rule, type Zone } from './traffic';

describe('traffic rules', () => {
  const zones: Zone[] = [
    ['USERS', '10', '10.0.10.0/24, 2001:db8:10::/64'],
    ['SERVERS', '20', '10.0.20.0/24 2001:db8:20::/64'],
    ['CAMERAS', '30', '10.0.30.0/24'],
  ].map(([name, vlan, networks]) => parseZone({ name, vlan, networks }).value!);
  const rule = (from: string, to: string, protocol: string, ports = ''): Rule => parseRule({ from, to, protocol, ports }, zones).value!;
  const rules = [rule('USERS', 'SERVERS', 'tcp', '443, 8000-8010')];
  const list = (rest: 'zones' | 'all', r = rules, platform: 'exos' | 'cisco-ios' = 'exos') => trafficLists(platform, zones, r, { rest });
  const entry = (code: string, name: string) => code.split(/^(?=entry )/m).find((e) => e.startsWith(`entry ${name} `))?.replace(/\s+/g, ' ').trim();

  it('allows the service and its answers', () => {
    const [users, servers] = list('zones');
    expect(entry(users.code, 'to-SERVERS')).toBe('entry to-SERVERS { if match all { source-address 10.0.10.0/24; destination-address 10.0.20.0/24; protocol tcp; destination-port 443; } then { permit; } }');
    expect(users.code).toContain('destination-port 8000 - 8010;');
    expect(entry(servers.code, 'answer-USERS')).toContain('source-address 10.0.20.0/24; destination-address 10.0.10.0/24; protocol tcp; source-port 443;');
    expect(users.apply).toContain('configure access-list FROM-USERS vlan USERS ingress');
  });
  it('blocks the other zones after the exceptions', () => {
    const { code } = list('zones')[0];
    expect(code.indexOf('entry to-SERVERS ')).toBeLessThan(code.indexOf('entry no-SERVERS '));
    expect(code).not.toContain('entry rest');
    expect(list('zones')[2].code).toContain('entry no-USERS');
  });
  it('denies the rest by address, so ARP still works', () => {
    const { code } = list('all')[0];
    expect(entry(code, 'rest')).toBe('entry rest { if match all { source-address 0.0.0.0/0; } then { deny; } }');
    expect(entry(code, 'v6-icmp')).toContain('protocol 58');
    for (const e of code.split(/^(?=entry )/m)) expect(e).toMatch(/(source|destination)-address/);
  });
  it('keeps both families apart and names unique', () => {
    const { code } = list('all', [...rules, rule('USERS', INTERNET, 'any')])[0];
    const names = [...code.matchAll(/^entry (\S+)/gm)].map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
    expect(code.lastIndexOf('0.0.0.0/0')).toBeLessThan(code.indexOf('::/0'));
    expect(code.indexOf('entry no-SERVERS')).toBeLessThan(code.indexOf('entry to-Internet'));
  });
  it('writes Cisco lists that only accept answers', () => {
    const [users, servers] = list('zones', rules, 'cisco-ios');
    expect(users.code).toContain(' permit tcp 10.0.10.0 0.0.0.255 10.0.20.0 0.0.0.255 range 8000 8010');
    expect(users.code).toContain(' permit ip any any');
    expect(servers.code).toContain(' permit tcp 10.0.20.0 0.0.0.255 eq 443 10.0.10.0 0.0.0.255 established');
    expect(users.apply).toBe('interface Vlan10\n ip access-group FROM-USERS in\n ipv6 traffic-filter FROM-USERS-V6 in');
  });
  it('explains wrong rows and shows the matrix', () => {
    expect(parseRule({ from: 'USERS', to: 'x', protocol: 'tcp', ports: '1' }, zones).error).toContain('no zone');
    expect(parseRule({ from: 'USERS', to: 'SERVERS', protocol: 'tcp', ports: '' }, zones).todo).toBe(true);
    expect(() => parsePorts('70000')).toThrow();
    expect(parseZone({ name: 'internet', vlan: '', networks: '10.0.0.0/8' }).error).toBeTruthy();
    expect(allowed('USERS', 'SERVERS', rules, { rest: 'zones' })).toEqual(['tcp 443,8000-8010']);
    expect(allowed('USERS', INTERNET, rules, { rest: 'all' })).toEqual([]);
    expect(zoneOverlap([...zones, parseZone({ name: 'X', vlan: '', networks: '10.0.10.128/25' }).value!], 3)).toContain('USERS');
  });
});

describe('MLAG pair', () => {
  const s: PairSettings = { nameA: 'core-1', nameB: 'core-2', iscPortsA: '1:47-48', iscPortsB: '1:47-48', iscVlan: 4000, iscNet: '10.255.255.0/30', lacpMac: '02:00:00:00:00:01' };
  const vlans = parseVlans('10 USERS\n20 VOICE');
  const link = parseLink({ name: 'Access 1', portsA: '1:1', portsB: '1:2', vlans: '10,20', native: '' }).link!;
  it('mirrors both sides', () => {
    const { a, b, problems } = buildPair(s, vlans, [link]);
    expect(problems).toEqual([]);
    expect(a).toContain('configure vlan isc ipaddress 10.255.255.1/30');
    expect(a).toContain('configure mlag peer core-2 ipaddress 10.255.255.2');
    expect(b).toContain('configure vlan isc ipaddress 10.255.255.2/30');
    expect(a).toContain('enable mlag port 1:1 peer core-2 id 1');
    expect(b).toContain('enable mlag port 1:2 peer core-1 id 1');
    for (const side of [a, b]) {
      for (const v of ['USERS', 'VOICE']) expect(side).toContain(`configure vlan ${v} add ports 1:47 tagged`);
      expect(side.indexOf('Default delete ports')).toBeLessThan(side.indexOf('enable sharing'));
      expect(side).toContain('lacp-mac 02:00:00:00:00:01');
      expect(side).not.toContain('ipforwarding');
    }
    expect(a).toContain('enable sharing 1:1 grouping 1:1 algorithm address-based L3_L4 lacp');
  });
  it('finds mistakes', () => {
    expect(() => buildPair({ ...s, iscVlan: 10 }, vlans, [link])).toThrow('VLAN 10');
    expect(() => buildPair({ ...s, lacpMac: '01:00:00:00:00:01' }, vlans, [])).toThrow('multicast');
    expect(() => buildPair({ ...s, iscNet: '10.0.0.0/31' }, vlans, [])).toThrow();
    expect(buildPair({ ...s, iscPortsA: '1:1' }, vlans, [link]).problems).toHaveLength(2);
    expect(parseLink({ name: '', portsA: 'x', portsB: '1', vlans: '1', native: '' }).error).toContain('First switch');
    expect(parseLink({ name: '', portsA: '1', portsB: '1', vlans: '10,99', native: '99' }).link).toMatchObject({ vlans: [10], native: 99 });
  });
});

describe('base settings', () => {
  const i: BaseInput = {
    platform: 'exos', name: 'SW 01', location: 'Room 1', contact: '', zone: 'cet', mgmtVlan: 'ADMIN', mgmtId: '99', mgmtAddress: '10.0.99.11/24', gateway: '10.0.99.1',
    admins: '10.0.50.0/24', ntp: '10.0.99.5', dns: '10.0.99.6', domain: 'example.com', syslog: '10.0.99.7', radius: '10.0.99.8', snmpUser: 'monitoring', loop: true, loopVlans: 'USERS', idle: 10, banner: 'Authorized users only',
  };
  const all = (over: Partial<BaseInput> = {}) => baseSettings({ ...i, ...over }).map((s) => s.code).join('\n');
  it('writes EXOS commands and creates the VLAN before it is used', () => {
    const code = all();
    expect(code.indexOf('create vlan ADMIN tag 99')).toBeLessThan(code.indexOf('enable ntp vlan ADMIN'));
    for (const c of ['configure snmp sysname SW_01', 'disable telnet', 'enable ssh2', 'configure syslog add 10.0.99.7 vr VR-Default local7', 'disable snmp access snmp-v1v2c', 'configure ssh2 access-profile SSH-ADMINS', 'client-ip 10.0.99.11']) expect(code).toContain(c);
    expect(baseSettings(i).find((s) => s.file)?.file?.code).toContain('source-address 10.0.50.0/24;');
  });
  it('writes Cisco commands', () => {
    const code = all({ platform: 'cisco-ios' });
    for (const c of ['hostname SW-01', ' ip address 10.0.99.11 255.255.255.0', ' permit 10.0.50.0 0.0.0.255', ' transport input ssh', 'aaa new-model', 'banner login ^\nAuthorized users only\n^']) expect(code).toContain(c);
    expect(all({ platform: 'cisco-ios', radius: '' })).toContain(' login local');
  });
  it('never contains a real password and leaves out empty parts', () => {
    expect(all()).toMatch(/shared-secret <secret>/);
    const titles = baseSettings({ ...i, radius: '', syslog: '', snmpUser: '', banner: '', loop: false }).map((s) => s.title);
    expect(titles).toEqual(['Management network', 'Name and time', 'Secure access']);
  });
  it('names the field that is wrong', () => {
    expect(() => all({ dns: 'x' })).toThrow('DNS servers: "x"');
    expect(() => all({ mgmtAddress: '10.0.0.1' })).toThrow('subnet length');
  });
});
