import { describe, expect, it } from 'vitest';
import { VENDORS, type Vendor } from './configgen';
import { applySteps, blankPort, blankRoute, blankVlan, checkConfig, explainCode, portRows, portText, routeRows, routeText, toggleVlan, vlanRows, vlanText } from './configrows';

const VLANS = '10 USERS 10.0.10.1/24\n99 ADMIN 10.0.99.1/24 2001:db8:99::1/64';
const PORTS = '1:1 access 10 Desk 101\n1:48 trunk 10,99 native 99 Uplink to core';
const ROUTES = '0.0.0.0/0 10.0.99.254';

const check = (vlans: string, ports = '', routes = '', vendor: Vendor = 'exos') =>
  checkConfig(vendor, { vlans: vlanRows(vlans), ports: portRows(ports), routes: routeRows(routes), bridge: 'bridge1' });

describe('config rows', () => {
  it('split lines into fields and back without changes', () => {
    expect(vlanRows(VLANS)[1]).toEqual({ id: '99', name: 'ADMIN', v4: '10.0.99.1/24', v6: '2001:db8:99::1/64' });
    expect(portRows(PORTS)[1]).toEqual({ iface: '1:48', mode: 'trunk', vlans: '10,99', native: '99', description: 'Uplink to core' });
    expect([vlanText(vlanRows(VLANS)), portText(portRows(PORTS)), routeText(routeRows(ROUTES))]).toEqual([VLANS, PORTS, ROUTES]);
  });
  it('keep unfinished rows and drop blank ones', () => {
    const vlans = [{ ...blankVlan, name: 'USERS' }, blankVlan, { ...blankVlan, id: '20', v4: '10.0.20.1' }];
    expect(vlanText(vlans)).toBe('? USERS\n20 10.0.20.1');
    expect(vlanRows(vlanText(vlans))).toEqual([vlans[0], vlans[2]]);
    const ports = [{ ...blankPort, description: 'Desk #5' }, blankPort, { ...blankPort, mode: 'trunk' as const, native: '5' }];
    expect(portRows(portText(ports))).toEqual([ports[0], ports[2]]);
    const routes = [{ ...blankRoute, nextHop: '10.0.0.1' }, blankRoute];
    expect(routeRows(routeText(routes))).toEqual([routes[0]]);
  });
  it('tidy up what people type', () => {
    expect(vlanText([{ id: ' 10 ', name: 'Guest Wi-Fi', v4: '10.0.0.1/24, 10.0.1.1/24', v6: '' }])).toBe('10 Guest_Wi-Fi 10.0.0.1/24 10.0.1.1/24');
    expect(portText([{ ...blankPort, iface: '1:1, 1:2', mode: 'trunk', vlans: '10, 20', description: 'Native speakers' }])).toBe('1:1,1:2 trunk 10,20 Native speakers');
    expect(portRows('1 trunk 10,20 Native speakers')[0]).toMatchObject({ native: '', description: 'Native speakers' });
  });
  it('ignore comments', () => {
    expect(vlanRows('# list\n10 USERS # desks')).toEqual([{ ...blankVlan, id: '10', name: 'USERS' }]);
    expect(portRows('# list\n1 access 10 Desk #5')[0].description).toBe('Desk #5');
  });
  it('toggle VLANs in a list', () => {
    expect(toggleVlan('', 10)).toBe('10');
    expect(toggleVlan('10,20-22', 21)).toBe('10,20,22');
    expect(toggleVlan('20', 10)).toBe('10,20');
    expect(toggleVlan('10,x', 20)).toBe('10,x');
  });
});

describe('config checks', () => {
  const tones = (notes: { tone: string }[][]) => notes.map((n) => n.map((x) => x.tone).join());

  it('explain a complete configuration', () => {
    const r = check(VLANS, PORTS, ROUTES);
    expect([tones(r.vlans), tones(r.ports), tones(r.routes)]).toEqual([['ok', 'ok'], ['ok', 'ok'], ['ok']]);
    expect(r.ports[1][0].text).toBe('Tagged: USERS (10). Untagged: ADMIN (99).');
    expect(r.routes[0][0].text).toBe('All other IPv4 traffic goes to 10.0.99.254 in ADMIN (99).');
    expect(r.code).toContain('configure vlan USERS add ports 1:48 tagged');
  });
  it('leave unfinished and invalid rows out', () => {
    const r = check('? USERS\n5000 X\n20 10.0.20.1\n30 OK', '1:1 access ?\n1:2 access 10,20', '? 10.0.0.1');
    expect(tones(r.vlans)).toEqual(['todo', 'error', 'error', 'ok']);
    expect(r.vlans[2][0].text).toContain('add the subnet length');
    expect(tones(r.ports)).toEqual(['todo', 'error']);
    expect(tones(r.routes)).toEqual(['todo']);
    expect(r.code).toBe('create vlan OK tag 30');
  });
  it('warn about VLAN mistakes', () => {
    const text = (s: string, i = 0) => check(s).vlans[i].map((n) => n.text).join(' ');
    expect(text('10 A\n10 B', 1)).toContain('more than once');
    expect(text('10 security')).toContain('becomes security_10');
    expect(text('10 A 10.0.10.0/24')).toContain('network address');
    expect(text('10 A 10.0.10.255/24')).toContain('broadcast address');
    expect(text('10 A 10.0.0.1/16\n20 B 10.0.20.1/24')).toContain('overlaps 10.0.20.0/24 in B (20)');
    expect(text('10 A 10.0.0.0/31')).toContain('is the gateway');
  });
  it('warn about port mistakes per platform', () => {
    expect(tones(check('10 A', 'Gi1/0/1 access 10\n1:1 access 10\n1:1 access 10').ports)).toEqual(['warn', 'ok', 'warn']);
    expect(tones(check('10 A', 'Gi1/0/1 access 10\n1:1 access 10', '', 'cisco-ios').ports)).toEqual(['ok', 'warn']);
  });
  it('warn about unreachable next hops', () => {
    const text = (hop: string, vlans = VLANS) => check(vlans, '', hop.includes(':') ? `::/0 ${hop}` : `0.0.0.0/0 ${hop}`).routes[0][0];
    expect(text('192.0.2.1').text).toContain('directly connected');
    expect(text('10.0.99.1').text).toContain('own address');
    expect(text('fe80::1').text).toContain('Replace <vlan>');
    expect(text('2001:db8:99::fe').tone).toBe('ok');
    // Without any gateway there is nothing to compare with: it may be on the device already.
    expect(text('192.0.2.1', '10 USERS').tone).toBe('ok');
  });
});

describe('config guidance', () => {
  it('explains only the commands that occur', () => {
    const commands = (v: string, p = '', r = '') => explainCode('exos', check(v, p, r).code).map((x) => x.command);
    expect(commands('10 A')).toEqual(['create vlan … tag']);
    expect(commands(VLANS, PORTS, ROUTES)).toHaveLength(8);
  });
  it('has explanations and steps for every platform', () => {
    for (const { id } of VENDORS) {
      const { spec, code } = check(VLANS, PORTS, ROUTES, id);
      expect(explainCode(id, code).length, id).toBeGreaterThan(3);
      expect(applySteps(id, spec), id).toHaveLength(4);
    }
  });
  it('checks the ports that were configured', () => {
    const steps = applySteps('exos', check('10 A', '1:1 access 10\n1:5-8 access 10').spec);
    expect(steps[2].code).toBe('show vlan\nshow ports 1:1,1:5-8 no-refresh');
    expect(applySteps('exos', check(VLANS, '', ROUTES).spec)[2].code).toBe('show vlan\nshow iproute\nshow iproute ipv6');
  });
});
