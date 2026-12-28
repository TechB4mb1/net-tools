import { describe, expect, it } from 'vitest';
import { ACL_STYLES, exosPolicies, type AclOptions } from './acl';
import { generateConfig, parsePortLine, parseRouteLine, parseVlanLine, VENDORS } from './configgen';
import { exosDescription, exosName, exosVlanNames, isExosPortList } from './exos';
import { computeStack, defaultLayer, MTU_PLATFORMS, mtuConfig, pingCommands } from './mtu';
import { parseCIDR } from './prefix';

const p = (s: string) => parseCIDR(s).prefix;

describe('EXOS comes first', () => {
  it('in every platform list', () => {
    expect([VENDORS[0].id, ACL_STYLES[0].id, MTU_PLATFORMS[0].value]).toEqual(['exos', 'exos-acl', 'exos']);
  });
});

describe('EXOS names', () => {
  it('follows the naming rules', () => {
    expect(exosName('Web servers (DMZ)', 'X')).toBe('Web_servers_DMZ');
    expect(exosName('2nd floor', 'X')).toBe('N_2nd_floor');
    expect(exosName('x'.repeat(40), 'X')).toHaveLength(32);
    expect(exosName('  ', 'X')).toBe('X');
  });
  it('avoids reserved, built-in and repeated VLAN names', () => {
    const vlans = [
      { id: 1, name: 'whatever' },
      { id: 10, name: 'USERS' },
      { id: 20, name: 'users' },
      { id: 99, name: 'MGMT' },
      { id: 100, name: '' },
    ];
    expect([...exosVlanNames(vlans).values()]).toEqual(['Default', 'USERS', 'users_20', 'MGMT_99', 'VLAN_0100']);
  });
  it('knows the keywords from the user guide', () => {
    for (const w of ['security', 'PoE', 'management', 'mac-lockdown-timeout', 'time']) expect(exosName(w, 'X'), w).toBe(`${w}_1`);
    expect(exosName('vlan2', 'X')).toBe('vlan2');
  });
  it('cleans port descriptions', () => {
    expect(exosDescription('Uplink to "core": 1')).toBe('Uplink_to_-core--_1');
    expect(exosDescription('-- x')).toBe('x');
  });
  it('recognizes port lists', () => {
    for (const ok of ['1', '1:1', '1:1-12', '1:1-1:12', '1,3,5-7', '2:1,2:4']) expect(isExosPortList(ok), ok).toBe(true);
    for (const no of ['Gi1/0/1', 'ge-0/0/1', 'ether1', '1:', '1,']) expect(isExosPortList(no), no).toBe(false);
  });
});

describe('EXOS configuration', () => {
  it('builds VLANs, ports, gateways and routes', () => {
    const spec = {
      vlans: [parseVlanLine('10 USERS 10.0.10.1/24 10.0.11.1/24'), parseVlanLine('99 ADMIN 10.0.99.1/24 2001:db8:99::1/64')],
      ports: [parsePortLine('1:1 access 10 Desk 101'), parsePortLine('1:2-4 access 10'), parsePortLine('1:48 trunk 10,20,99 native 99 Uplink')],
      routes: [parseRouteLine('0.0.0.0/0 10.0.99.254'), parseRouteLine('172.16.0.0/12 10.0.99.253'), parseRouteLine('::/0 fe80::1')],
      bridge: '',
    };
    expect(generateConfig('exos', spec).split('\n')).toEqual([
      'create vlan USERS tag 10',
      'create vlan VLAN_0020 tag 20',
      'create vlan ADMIN tag 99',
      'configure vlan Default delete ports 1:1,1:2-4,1:48',
      'configure vlan USERS add ports 1:1,1:2-4 untagged',
      'configure vlan USERS add ports 1:48 tagged',
      'configure vlan VLAN_0020 add ports 1:48 tagged',
      'configure vlan ADMIN add ports 1:48 untagged',
      'configure ports 1:1 description-string Desk_101',
      'configure ports 1:48 description-string Uplink',
      'configure vlan USERS ipaddress 10.0.10.1/24',
      'configure vlan USERS add secondary-ipaddress 10.0.11.1/24',
      'enable ipforwarding vlan USERS',
      'configure vlan ADMIN ipaddress 10.0.99.1/24',
      'configure vlan ADMIN ipaddress 2001:db8:99::1/64',
      'enable ipforwarding vlan ADMIN',
      'enable ipforwarding ipv6 vlan ADMIN',
      'configure iproute add default 10.0.99.254',
      'configure iproute add 172.16.0.0/12 10.0.99.253',
      'configure iproute add default fe80::1%<vlan>',
    ]);
  });
  it('uses the built-in VLAN 1 and leaves its untagged ports there', () => {
    const out = generateConfig('exos', { vlans: [parseVlanLine('1 LAN 10.0.0.1/24')], ports: [parsePortLine('5 access 1'), parsePortLine('6 trunk 1,7')], routes: [], bridge: '' });
    expect(out).not.toContain('tag 1\n');
    expect(out).toContain('configure vlan Default delete ports 6\n');
    expect(out).toContain('configure vlan Default add ports 5 untagged\nconfigure vlan Default add ports 6 tagged');
  });
});

describe('EXOS policies', () => {
  const base: AclOptions = { style: 'exos-acl', name: 'SERVERS', action: 'permit', match: 'source', seqStart: 10, seqStep: 10, denyRest: true };
  const entries = (code: string) => [...code.matchAll(/^entry (\S+) \{/gm)].map((m) => m[1]);

  it('writes an ACL that ends in a deny', () => {
    const [acl] = exosPolicies([p('10.0.0.0/8')], base);
    expect(acl.code).toBe(
      [
        'entry permit-10 {',
        '    if match all {',
        '        source-address 10.0.0.0/8;',
        '    } then {',
        '        permit;',
        '    }',
        '}',
        'entry deny-rest {',
        '    if match all {',
        '        source-address 0.0.0.0/0;',
        '    } then {',
        '        deny;',
        '    }',
        '}',
      ].join('\n'),
    );
    expect(acl.apply).toBe('edit policy SERVERS\ncheck policy SERVERS access-list\nconfigure access-list SERVERS vlan <vlan> ingress');
  });
  it('keeps neighbor discovery working for IPv6', () => {
    const [acl] = exosPolicies([p('2001:db8::/32')], { ...base, match: 'destination' });
    expect(entries(acl.code)).toEqual(['permit-10', 'permit-icmpv6', 'deny-rest-v6']);
    expect(acl.code).toContain('destination-address 2001:db8::/32;');
    expect(acl.code).toContain('protocol 58;');
  });
  it('groups mixed lists by address family', () => {
    const [acl] = exosPolicies([p('2001:db8::/32'), p('10.0.0.0/8')], base);
    expect(entries(acl.code)).toEqual(['permit-10', 'deny-rest', 'permit-20', 'permit-icmpv6', 'deny-rest-v6']);
  });
  it('adds no closing deny to deny lists or when switched off', () => {
    expect(entries(exosPolicies([p('10.0.0.0/8')], { ...base, action: 'deny' })[0].code)).toEqual(['deny-10']);
    expect(entries(exosPolicies([p('10.0.0.0/8'), p('10.0.0.1/32')], { ...base, denyRest: false, seqStart: 0 })[0].code)).toEqual(['permit-1', 'permit-2']);
    expect(exosPolicies([], base)).toEqual([]);
  });
  it('turns ACL numbers into valid file names', () => {
    expect(exosPolicies([p('10.0.0.0/8')], { ...base, name: '110' })[0].name).toBe('acl-110');
  });
  it('splits routing policies by address family', () => {
    const [v4, v6] = exosPolicies([p('10.0.0.0/8'), p('192.0.2.0/24'), p('2001:db8::/32')], { ...base, style: 'exos-route-policy' });
    expect(v4.code).toBe(
      ['entry permit-routes {', '    if match any {', '        nlri 10.0.0.0/8 exact;', '        nlri 192.0.2.0/24 exact;', '    } then {', '        permit;', '    }', '}'].join('\n'),
    );
    expect(v6.name).toBe('SERVERS-V6');
    expect(v6.apply).toContain('address-family ipv6-unicast route-policy in SERVERS-V6');
  });
});

describe('EXOS MTU and MSS', () => {
  const run = (link: number, types: Parameters<typeof defaultLayer>[0][]) => {
    const layers = types.map(defaultLayer);
    return mtuConfig('exos', link, computeStack(link, layers).mtu, layers);
  };
  it('sets jumbo frames only when needed, within the limit', () => {
    expect(run(1500, [])).not.toContain('jumbo');
    expect(run(9000, [])).toContain('enable jumbo-frame ports all\nconfigure ip-mtu 9000 vlan <vlan>');
    expect(run(9216, [])).toContain('configure ip-mtu 9194 vlan <vlan>');
  });
  it('clamps the MSS on GRE tunnels only', () => {
    expect(run(1500, ['gre'])).toContain('configure tunnel <tunnel> ip tcp adjust-mss on 1436\nconfigure tunnel <tunnel> ipv6 tcp adjust-mss on 1416');
    expect(run(1500, ['esp'])).not.toContain('configure tunnel');
  });
  it('keeps to the lower MSS limit for IPv6', () => {
    expect(run(9216, ['gre'])).not.toContain('ipv6 tcp adjust-mss on 9132');
    // 9194 - 24 (GRE) leaves 9130 for IPv4 and 9110 for IPv6, both exactly at the limit.
    expect(run(9194, ['gre'])).toContain('ip tcp adjust-mss on 9130\nconfigure tunnel <tunnel> ipv6 tcp adjust-mss on 9110');
    expect(run(9195, ['gre'])).not.toContain('configure tunnel');
  });
  it('has a ping test', () => {
    expect(pingCommands(1500)).toContain('ping start-size 1472 dont-fragment <host>');
  });
});
