import { describe, expect, it } from 'vitest';
import { clock, renderPlan, TEMPLATES, timeline, type ChangePlan } from './changeplan';

const plan = (over: Partial<ChangePlan> = {}): ChangePlan => ({
  title: 'T', ticket: 'CHG1', systems: '', owner: '', reason: '', impact: '', start: '2026-12-31T23:00', window: '90',
  before: [{ text: 'b' }], steps: [{ text: 'one\ncommand', minutes: '30' }, { text: 'two', minutes: '15' }], after: [{ text: 'a' }], rollback: [{ text: 'r', minutes: '20' }], ...over,
});

describe('change plan', () => {
  it('finds the latest moment to turn back', () => {
    expect(timeline(plan())).toMatchObject({ work: 45, back: 20, decide: 70, problems: [] });
  });
  it('warns when the rollback does not fit', () => {
    expect(timeline(plan({ window: '60' })).problems[0]).toContain('5 minutes after the window');
    expect(timeline(plan({ window: '40' })).problems[0]).toContain('longer than the window');
    expect(timeline(plan({ rollback: [], after: [], before: [] })).problems).toHaveLength(3);
    expect(timeline(plan({ steps: [{ text: 'x', minutes: '' }] })).problems[0]).toContain('1 step has no duration');
  });
  it('counts past midnight', () => {
    expect(clock('2026-12-31T23:00', 75)).toBe('00:15 (+1 day)');
    expect(clock('', 75)).toBe('+75 min');
  });
  it('writes a ticket text', () => {
    const md = renderPlan(plan(), 'markdown');
    expect(md).toContain('- **Ticket:** CHG1');
    expect(md).toContain('1. 23:00  one (30 min)\n   command');
    expect(md).toContain('start the rollback at 00:10 (+1 day) at the latest');
    expect(renderPlan(plan(), 'text')).not.toMatch(/[#*]/);
  });
  it('has templates that fit their window', () => {
    for (const t of TEMPLATES) expect(timeline({ ...plan(), ...t.plan }).problems, t.id).toEqual([]);
  });
});
