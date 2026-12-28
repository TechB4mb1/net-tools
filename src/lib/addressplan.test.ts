import { describe, expect, it } from 'vitest';
import { gatewayOf, parseUsed, planAddresses, usedLines, vlanLines } from './addressplan';
import { formatPrefix, formatRange } from './prefix';

const opts = { p2p31: false, with6: true };
const row = (name: string, size: string, vlan = '') => ({ name, size, vlan });

describe('address plan', () => {
  it('reads used entries with names', () => {
    const show = (s: string) => {
      const u = parseUsed(s);
      return [formatRange(u.range), u.name];
    };
    expect(show('10.0.0.0/24 USERS floor-2')).toEqual(['10.0.0.0 - 10.0.0.255', 'USERS floor-2']);
    expect(show('10.0.0.10 - 10.0.0.20 printers')).toEqual(['10.0.0.10 - 10.0.0.20', 'printers']);
    expect(show('10.0.0.0 255.255.255.0 a-b')).toEqual(['10.0.0.0 - 10.0.0.255', 'a-b']);
    expect(show('2001:db8::/64')).toEqual(['2001:db8:: - 2001:db8::ffff:ffff:ffff:ffff', '']);
  });
  it('fills gaps first and keeps large blocks whole', () => {
    const r = planAddresses('10.0.0.0/22', '10.0.0.0/25\n10.0.0.128/26', [row('small', '50'), row('big', '/23')], opts);
    expect(r.placements.map((p) => formatPrefix(p.prefix!))).toEqual(['10.0.0.192/26', '10.0.2.0/23']);
    expect(r.use[0].free.map(formatPrefix)).toEqual(['10.0.1.0/24']);
    expect(r.use[0]).toMatchObject({ used: 192n, planned: 576n, total: 1024n });
  });
  it('never places a subnet on used space', () => {
    const r = planAddresses('10.0.0.0/24', '10.0.0.5', Array.from({ length: 20 }, (_, i) => row(`n${i}`, '10')), opts);
    const placed = r.placements.filter((p) => p.prefix);
    expect(placed).toHaveLength(15);
    expect(placed.map((p) => formatPrefix(p.prefix!))).not.toContain('10.0.0.0/28');
    expect(new Set(placed.map((p) => formatPrefix(p.prefix!))).size).toBe(15);
    expect(r.placements.at(-1)!.error).toBe('No free /28 left.');
  });
  it('adds a /64 for each segment', () => {
    const r = planAddresses('10.0.0.0/16, 2001:db8::/48', '2001:db8::/64 core', [row('A', '/24', '10'), row('B', '/24')], opts);
    expect(vlanLines(r.placements, 'first')).toBe('10 A 10.0.0.1/24 2001:db8:0:1::1/64\n? B 10.0.1.1/24 2001:db8:0:2::1/64');
    expect(usedLines(r.placements).split('\n')[0]).toBe('10.0.0.0/24 A VLAN 10');
  });
  it('warns about overlapping and outside entries', () => {
    const r = planAddresses('10.0.0.0/16', '10.0.0.0/24 a\n10.0.0.0/24 b\n10.0.0.5 host\n192.168.0.0/24', [], opts);
    expect(r.warnings).toEqual(['10.0.0.0/24 (b) overlaps 10.0.0.0/24 (a).', '192.168.0.0/24 is outside your blocks.']);
  });
  it('explains wrong sizes', () => {
    const r = planAddresses('10.0.0.0/16', '', [row('A', ''), row('B', '/64'), row('C', 'x')], opts);
    expect(r.placements.map((p) => p.error)).toEqual([expect.stringContaining('number of hosts'), 'None of your blocks is IPv6.', expect.stringContaining('number of hosts')]);
  });
  it('picks gateways', () => {
    const p = parseUsed('10.0.0.0/24').range;
    expect(gatewayOf({ version: 4, network: p.start, len: 24 }, 'last')).toBe('10.0.0.254/24');
    expect(gatewayOf({ version: 4, network: p.start, len: 31 }, 'first')).toBe('10.0.0.0/31');
  });
});
