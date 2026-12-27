import { describe, expect, it } from 'vitest';
import { bestChannels, channelPlan, dbmToMw, eirp, formatPower, mwToDbm, nonOverlapping, occupancy, parseInUse, recommendedSet } from './wifi';

const numbers = (cs: { number: number }[]) => cs.map((c) => c.number);

describe('channel plans', () => {
  it('lists European 5 GHz channels at every width', () => {
    expect(numbers(channelPlan('eu', '5', 20))).toEqual([36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140]);
    expect(numbers(channelPlan('eu', '5', 40))).toEqual([38, 46, 54, 62, 102, 110, 118, 126, 134]);
    expect(numbers(channelPlan('eu', '5', 80))).toEqual([42, 58, 106, 122]);
    expect(numbers(channelPlan('eu', '5', 160))).toEqual([50, 114]);
  });
  it('lists US 5 GHz channels at every width', () => {
    expect(numbers(channelPlan('us', '5', 20)).slice(-6)).toEqual([144, 149, 153, 157, 161, 165]);
    expect(numbers(channelPlan('us', '5', 40))).toEqual([38, 46, 54, 62, 102, 110, 118, 126, 134, 142, 151, 159]);
    expect(numbers(channelPlan('us', '5', 80))).toEqual([42, 58, 106, 122, 138, 155]);
    expect(numbers(channelPlan('us', '5', 160))).toEqual([50, 114]);
  });
  it('lists 6 GHz channels', () => {
    expect([20, 40, 80, 160].map((w) => channelPlan('eu', '6', w).length)).toEqual([24, 12, 6, 3]);
    expect([20, 40, 80, 160].map((w) => channelPlan('us', '6', w).length)).toEqual([59, 29, 14, 7]);
    expect(numbers(channelPlan('eu', '6', 160))).toEqual([15, 47, 79]);
    expect(numbers(channelPlan('eu', '6', 320))).toEqual([31, 63]);
    expect(numbers(channelPlan('us', '6', 320))).toEqual([31, 63, 95, 127, 159, 191]);
  });
  it('computes frequencies', () => {
    expect(channelPlan('eu', '2.4', 20)[0]).toMatchObject({ number: 1, center: 2412, low: 2402, high: 2422 });
    expect(channelPlan('eu', '5', 80)[0]).toMatchObject({ number: 42, center: 5210, low: 5170, high: 5250, members: [36, 40, 44, 48] });
    expect(channelPlan('eu', '6', 320)[0]).toMatchObject({ center: 6105, low: 5945, high: 6265 });
    expect(channelPlan('eu', '2.4', 40)[0]).toMatchObject({ number: 3, center: 2422, members: [1, 5] });
  });
  it('carries the rules of every 20 MHz part', () => {
    const wide = channelPlan('eu', '5', 160);
    expect(wide[0]).toMatchObject({ dfs: true, indoor: true, maxEirp: 23, longCac: false });
    expect(wide[1]).toMatchObject({ dfs: true, indoor: false, maxEirp: 30, longCac: true });
    expect(numbers(channelPlan('eu', '5', 20).filter((c) => c.longCac))).toEqual([120, 124, 128]);
    expect([20, 40, 80, 160, 320].map((w) => channelPlan('us', '6', w)[0].maxEirp)).toEqual([18, 21, 24, 27, 30]);
  });
  it('finds channels that do not overlap', () => {
    expect(numbers(nonOverlapping(channelPlan('eu', '2.4', 20)))).toEqual([1, 5, 9, 13]);
    expect(numbers(recommendedSet(channelPlan('eu', '2.4', 20)))).toEqual([1, 6, 11]);
    expect(numbers(nonOverlapping(channelPlan('eu', '6', 320)))).toEqual([31]);
    expect(nonOverlapping(channelPlan('eu', '5', 20))).toHaveLength(19);
  });
});

describe('channels in use', () => {
  it('reads primary and center channels', () => {
    expect(parseInUse('36/80', 'eu', '5').number).toBe(42);
    expect(parseInUse('42 / 80', 'eu', '5').number).toBe(42);
    expect(parseInUse('6', 'eu', '2.4').number).toBe(6);
    for (const bad of ['149', '36/60', 'abc', '140/40']) expect(() => parseInUse(bad, 'eu', '5'), bad).toThrow();
  });
  it('prefers free channels, then shared ones over partly overlapped ones', () => {
    const plan = recommendedSet(channelPlan('eu', '2.4', 20));
    const best = (...used: string[]) => numbers(bestChannels(occupancy(plan, used.map((u) => parseInUse(u, 'eu', '2.4')))).map((o) => o.channel));
    expect(best()).toEqual([1, 6, 11]);
    expect(best('1', '6')).toEqual([11]);
    expect(best('1', '3', '11')).toEqual([11]);
  });
  it('spots a wide neighbor on narrow channels', () => {
    const occ = occupancy(channelPlan('eu', '5', 20), [parseInUse('36/80', 'eu', '5')]);
    expect(occ.filter((o) => o.partial).map((o) => o.channel.number)).toEqual([36, 40, 44, 48]);
  });
});

describe('power', () => {
  it('converts between dBm and mW', () => {
    expect(dbmToMw(0)).toBe(1);
    expect(dbmToMw(20)).toBeCloseTo(100);
    expect(mwToDbm(200)).toBeCloseTo(23.01, 2);
    expect(mwToDbm(1000)).toBeCloseTo(30);
  });
  it('formats power with a fitting unit', () => {
    expect(formatPower(100)).toBe('100 mW');
    expect(formatPower(dbmToMw(30))).toBe('1 W');
    expect(formatPower(dbmToMw(36))).toBe('3.981 W');
    expect(formatPower(dbmToMw(-67))).toBe('199.5 pW');
  });
  it('adds up radiated power', () => {
    expect(eirp(17, 5, 2)).toBe(20);
  });
});
