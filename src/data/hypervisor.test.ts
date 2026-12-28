import { describe, expect, it } from 'vitest';
import { fillHv, HV_DEFAULTS, HV_TOPICS, HYPERVISOR_IDS, MIGRATION } from './hypervisor';

const cmds = [...HV_TOPICS.flatMap((t) => t.tasks.flatMap((k) => HYPERVISOR_IDS.flatMap(({ id }) => (k[id] ?? []).map((c) => ({ id, c }))))), ...MIGRATION.flatMap((m) => (m.cmds ?? []).map((c) => ({ id: 'proxmox', c })))];

describe('hypervisor commands', () => {
  it('uses only known placeholders', () => {
    for (const { c } of cmds) expect(fillHv(`${c.cmd} ${c.note ?? ''}`, HV_DEFAULTS), c.cmd).not.toMatch(/\{\w+\}/);
  });
  it('marks PowerShell only for Hyper-V and packages only for Proxmox', () => {
    for (const { id, c } of cmds) {
      if (c.ps || c.admin) expect(id, c.cmd).toBe('hyperv');
      if (c.pkg) expect(id, c.cmd).toBe('proxmox');
    }
  });
  it('contains plain hyphens, so commands can be pasted', () => {
    for (const { c } of cmds) expect(c.cmd).not.toMatch(/[–—“”]/);
  });
  it('fills empty fields with the default', () => {
    expect(fillHv('qm start {id}', { ...HV_DEFAULTS, id: ' ' })).toBe('qm start 100');
  });
});
