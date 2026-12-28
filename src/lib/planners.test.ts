import { describe, expect, it } from 'vitest';
import { formatHours, planBackup, type BackupInput } from './backup';
import { breakEven, vmwareCores, windowsCores } from './licensing';
import { blankPoe, parseLoad, parsePoe, planPoe, planRack, type RackInput } from './power';

describe('backup', () => {
  // The example of the Veeam best practice guide: 50 TB, 30 % saved, 5 % change, 60 days.
  const base: BackupInput = { source: 50, change: 5, reduction: 30, growth: 0, daily: 61, weekly: 0, monthly: 0, yearly: 0, cloning: false, headroom: 0, backupSpeed: 500, restoreSpeed: 250, link: 1000 };
  it('sizes a daily chain', () => {
    const r = planBackup(base);
    expect(r.full).toBeCloseTo(35);
    expect(r.data).toBeCloseTo(35 + 105);
  });
  it('sizes long-term fulls with and without block cloning', () => {
    const gfs = { ...base, daily: 14, weekly: 4, monthly: 12, yearly: 1 };
    expect(planBackup(gfs).parts.map((p) => Math.round(p.tb))).toEqual([58, 140, 420, 35]);
    const cloned = planBackup({ ...gfs, cloning: true });
    expect(cloned.data).toBeLessThan(planBackup(gfs).data);
    expect(cloned.parts[1].tb).toBeCloseTo(2 * 35 * (1 - 0.95 ** 7));
    expect(planBackup({ ...base, daily: 0, weekly: 1, cloning: true }).data).toBeGreaterThan(35);
  });
  it('calculates times', () => {
    const r = planBackup(base);
    expect(r.fullTime).toBeCloseTo(27.78, 1);
    expect(r.restoreTime).toBeCloseTo(55.6, 1);
    expect(r.dailyCopy).toBeCloseTo((1.75 * 8e6) / 1000 / 3600, 3);
    expect([formatHours(0.5), formatHours(5.55), formatHours(100)]).toEqual(['30 minutes', '5.5 hours', '4.2 days']);
  });
});

describe('PoE', () => {
  it('uses the class or the measured power', () => {
    expect(parsePoe({ ...blankPoe, count: '10' })).toEqual({ count: 10, watts: 30 });
    expect(parsePoe({ ...blankPoe, watts: '12,5' }).watts).toBe(12.5);
    expect(parsePoe({ ...blankPoe, watts: '120' }).error).toContain('90 W');
  });
  it('fills switches without splitting devices', () => {
    // Three 60 W devices on 100 W: the sum fits two switches, the devices need three.
    expect(planPoe([{ count: 3, watts: 60 }], 100, 48, 0)).toMatchObject({ byPower: 2, switches: 3 });
    expect(planPoe([{ count: 50, watts: 4 }], 740, 48, 0)).toMatchObject({ byPorts: 2, switches: 2 });
    expect(planPoe([{ count: 20, watts: 30 }], 740, 48, 20)).toMatchObject({ watts: 600, switches: 2 });
  });
});

describe('rack', () => {
  const i: RackInput = { volts: 230, breaker: 16, dual: true, phases: 1, powerFactor: 1, upsVa: 3000, upsW: 2700, batteryWh: 1000, upsEfficiency: 90, price: 0.3 };
  it('calculates current, runtime and heat', () => {
    const r = planRack([{ count: 2, watts: 450 }], i);
    expect(r.amps).toBeCloseTo(3.91, 2);
    expect(r.minutes).toBeCloseTo(60);
    expect(r.btu).toBeCloseTo(3070.8);
    expect(r.kwhYear).toBeCloseTo(7889.4);
    expect(r.problems).toEqual([]);
  });
  it('finds overload', () => {
    expect(planRack([{ count: 1, watts: 3200 }], i).problems.join()).toMatch(/80 %.*larger than the UPS/);
    expect(planRack([{ count: 1, watts: 5000 }], i).problems[0]).toContain('more than the 16 A breaker');
    expect(planRack([{ count: 1, watts: 5000 }], { ...i, dual: false, phases: 3, volts: 400, upsVa: 0, upsW: 0 }).problems).toEqual([]);
    expect(parseLoad({ name: '', count: '2', watts: '' }).todo).toBe(true);
  });
});

describe('licenses', () => {
  it('counts VMware cores with the minimum per processor', () => {
    expect(vmwareCores({ hosts: 3, sockets: 2, coresPerSocket: 12 }, 'vvf', 0, 60)).toEqual({ physical: 72, cores: 96, unused: 24, vsanIncluded: 24, vsanExtra: 36 });
    expect(vmwareCores({ hosts: 1, sockets: 1, coresPerSocket: 32 }, 'vcf', 72, 0)).toMatchObject({ cores: 72, vsanIncluded: 72, vsanExtra: 0 });
  });
  it('counts Windows Server cores', () => {
    expect(windowsCores({ hosts: 2, sockets: 2, coresPerSocket: 16 }, 5, 5, 4)).toEqual({ perHost: 32, sets: 3, standard: 192, datacenter: 64, perVm: 40 });
    expect(windowsCores({ hosts: 1, sockets: 1, coresPerSocket: 8 }, 0, 1, 2)).toMatchObject({ perHost: 16, sets: 1, perVm: 16 });
  });
  it('finds the break-even point', () => {
    // Datacenter at 6 times the price: 12 machines cost the same, 13 cost more.
    expect(breakEven(100, 600)).toBe(13);
    expect(breakEven(100, 650)).toBe(13);
    expect(breakEven(0, 1)).toBeNull();
  });
});
