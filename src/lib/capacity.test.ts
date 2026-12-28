import { describe, expect, it } from 'vitest';
import { chainDown, formatMinutes, formatPercent, fromMtbf, groupDown, MINUTES_PER_YEAR, parsePart } from './availability';
import { importVms, parseVm, sizeCluster, vmNote, type ClusterInput, type Vm } from './cluster';
import { capacity, LAYOUTS, toTiB, type StorageInput } from './storage';

describe('availability', () => {
  it('multiplies a chain and a redundant group', () => {
    expect(groupDown(0.01, 1, 1)).toBeCloseTo(0.01, 12);
    expect(groupDown(0.01, 2, 1)).toBeCloseTo(0.0001, 12);
    expect(groupDown(0.01, 3, 2)).toBeCloseTo(3 * 0.0001 * 0.99 + 0.000001, 12);
    expect(chainDown([{ down: 0.01 }, { down: 0.01 }])).toBeCloseTo(0.0199, 12);
  });
  it('shows the usual downtime per year', () => {
    expect(formatMinutes(0.001 * MINUTES_PER_YEAR)).toBe('8.77 hours');
    expect(formatMinutes(0.0001 * MINUTES_PER_YEAR)).toBe('52.6 minutes');
    expect(formatMinutes(0.00001 * MINUTES_PER_YEAR)).toBe('5.26 minutes');
    expect(formatPercent(0.0001)).toBe('99.99 %');
    expect(formatPercent(0.00015)).toBe('99.985 %');
    expect(formatPercent(1e-8)).toBe('99.999999 %');
    expect(fromMtbf(999, 1)).toBeCloseTo(99.9, 10);
  });
  it('checks its input', () => {
    const row = { name: '', availability: '99,9', count: '2', needed: '1' };
    expect(parsePart(row, 0).part?.down).toBeCloseTo(1e-6, 12);
    for (const over of [{ availability: '101' }, { count: '0' }, { needed: '3' }, { count: '1.5' }]) expect(parsePart({ ...row, ...over }, 0).error).toBeTruthy();
    expect(parsePart({ ...row, availability: '' }, 0).todo).toBe(true);
  });
});

describe('storage', () => {
  const base: StorageInput = { kind: 'raid', layout: 'raid6', size: 10, drives: 8, groups: 1, spares: 1, reserve: 0, rebuild: 100 };
  it('calculates RAID and ZFS', () => {
    expect(capacity(base)).toMatchObject({ raw: 90, net: 60, usable: 60, survives: 2, drives: 9, error: undefined });
    expect(capacity(base).rebuildHours).toBeCloseTo(27.8, 1);
    expect(capacity({ ...base, layout: 'raid10' }).net).toBe(40);
    expect(capacity({ ...base, layout: 'raid10', drives: 5 }).error).toContain('even');
    expect(capacity({ ...base, layout: 'raid5', drives: 2 }).error).toContain('at least 3');
    expect(capacity({ ...base, kind: 'zfs', layout: 'mirror', drives: 2, groups: 4, reserve: 20 }).usable).toBeCloseTo(32);
  });
  it('leaves repair space in Ceph', () => {
    const ceph: StorageInput = { ...base, kind: 'ceph', layout: 'r3', drives: 4, groups: 3, spares: 0, size: 4 };
    // Three hosts with four disks each: 0.9 * 3/4, the published 0.67.
    expect(capacity(ceph).fill).toBeCloseTo(0.675);
    expect(capacity({ ...ceph, groups: 5 }).fill).toBeCloseTo(0.72);
    expect(capacity({ ...ceph, groups: 5 }).net).toBeCloseTo(80 / 3);
    expect(capacity({ ...ceph, layout: 'ec42' }).error).toContain('at least 6 hosts');
  });
  it('never promises more than the raw space', () => {
    for (const [kind, list] of Object.entries(LAYOUTS)) for (const l of list) expect(l.share(l.min), `${kind} ${l.id}`).toBeLessThanOrEqual(1);
    expect(toTiB(1)).toBeCloseTo(0.909, 3);
  });
});

describe('cluster', () => {
  const vm = (over: Partial<Vm>): Vm => ({ row: 0, name: 'a', count: 1, vcpu: 4, ram: 16, disk: 100, ...over });
  const input: ClusterInput = { host: { sockets: 2, coresPerSocket: 16, ram: 512, ramReserve: 32, coreReserve: 0 }, ratio: 4, failures: 1, growth: 0, hosts: 0, minHosts: 3 };
  it('finds the limiting resource', () => {
    // 100 VMs: 1600 GiB / 480 = 4 hosts, 400 vCPU / 128 = 4 hosts.
    expect(sizeCluster([vm({ count: 100 })], input)).toMatchObject({ byCpu: 4, byRam: 4, needed: 5, limit: 'memory', problems: [] });
    expect(sizeCluster([vm({ count: 100, vcpu: 8 })], input)).toMatchObject({ byCpu: 7, needed: 8, limit: 'CPU' });
    expect(sizeCluster([vm({})], input)).toMatchObject({ needed: 3, limit: 'minimum' });
  });
  it('checks an existing cluster', () => {
    const r = sizeCluster([vm({ count: 100 })], { ...input, hosts: 4 });
    expect(r.spare).toBe(0);
    expect(r.problems[0]).toContain('memory is not enough');
    expect(sizeCluster([vm({ count: 100 })], { ...input, hosts: 6 })).toMatchObject({ spare: 2, problems: [] });
    expect(sizeCluster([vm({})], { ...input, hosts: 2 }).problems.join()).toContain('at least 3 hosts');
  });
  it('finds machines that span NUMA nodes', () => {
    expect(vmNote(vm({ vcpu: 16, ram: 256 }), input.host)).toBeNull();
    expect(vmNote(vm({ vcpu: 20 }), input.host)?.tone).toBe('warn');
    expect(vmNote(vm({ ram: 500 }), input.host)?.tone).toBe('error');
  });
  it('checks rows', () => {
    expect(parseVm({ name: '', count: '', vcpu: '2', ram: '8', disk: '' }, 0).vm).toMatchObject({ count: 1, disk: 0 });
    expect(parseVm({ name: '', count: '1,5', vcpu: '2', ram: '8', disk: '' }, 0).error).toBeTruthy();
  });
});

describe('machine list import', () => {
  it('reads an RVTools export and drops names', () => {
    const csv = 'VM,Powerstate,Template,CPUs,Memory,In Use MiB\n"srv, one",poweredOn,False,4,"16,384","102,400"\nsrv2,poweredOn,False,4,16384,51200\nold,poweredOff,False,2,4096,1024\ntpl,poweredOn,True,2,4096,1024\nsmall,poweredOn,False,2,4096,10240';
    const r = importVms(csv);
    expect(r).toMatchObject({ read: 3, skipped: 2 });
    expect(r.rows).toEqual([
      { name: '4 vCPU, 16 GiB', count: '2', vcpu: '4', ram: '16', disk: '75' },
      { name: '2 vCPU, 4 GiB', count: '1', vcpu: '2', ram: '4', disk: '10' },
    ]);
    expect(JSON.stringify(r)).not.toContain('srv');
  });
  it('reads other separators and units', () => {
    expect(importVms('Name;vCPU;Memory GB\na;2;8\nb;4;16,5').rows.map((r) => r.ram)).toEqual(['16.5', '8']);
    expect(importVms('name\tcpus\tmaxmem\na\t2\t8589934592').rows[0].ram).toBe('8');
  });
  it('explains what is missing', () => {
    expect(() => importVms('a,b\n1,2')).toThrow('No columns');
    expect(() => importVms('CPUs')).toThrow('header');
  });
});
