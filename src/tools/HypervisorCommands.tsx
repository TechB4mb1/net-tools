import { useMemo } from 'react';
import { CommandColumns } from '../components/commands';
import { Card, Field, Notice, ToolHeader } from '../components/ui';
import { fillHv, HV_DEFAULTS, HV_TOPICS, HYPERVISOR_IDS, MIGRATION, type HvTask } from '../data/hypervisor';
import { useQueryState } from '../hooks';

export default function HypervisorCommands() {
  const [platformRaw, setPlatform] = useQueryState('on', 'all');
  const platform = HYPERVISOR_IDS.some((p) => p.id === platformRaw) ? platformRaw : 'all';
  const [query, setQuery] = useQueryState('q', '');
  const [id, setId] = useQueryState('id', HV_DEFAULTS.id);
  const [vm, setVm] = useQueryState('vm', HV_DEFAULTS.vm);
  const [node, setNode] = useQueryState('node', HV_DEFAULTS.node);
  const [host, setHost] = useQueryState('host', HV_DEFAULTS.host);
  const fill = (t: string) => fillHv(t, { id, vm, node, host });
  const shown = HYPERVISOR_IDS.filter((p) => platform === 'all' || p.id === platform);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const topics = useMemo(() => {
    const has = (topic: string, t: HvTask) =>
      shown.some((p) => t[p.id]?.length) && matches([topic, t.title, ...shown.flatMap((p) => (t[p.id] ?? []).flatMap((c) => [c.cmd, c.note ?? '']))].join(' '));
    return HV_TOPICS.map((t) => ({ ...t, tasks: t.tasks.filter((k) => has(t.title, k)) })).filter((t) => t.tasks.length);
  }, [platform, query]);
  const migration = platform !== 'hyperv' && matches(`move from vmware to proxmox migration ${MIGRATION.map((m) => `${m.title} ${m.text} ${(m.cmds ?? []).map((c) => c.cmd).join(' ')}`).join(' ')}`);
  const jump = (to: string) => document.getElementById(`topic-${to}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <>
      <ToolHeader title="Hypervisor commands">Everyday commands for Proxmox VE, VMware ESXi and Hyper-V side by side, and the steps to move a machine from VMware to Proxmox.</ToolHeader>
      <Card>
        <div className="row">
          <div className="field">
            <span className="field-label" id="hv-label">
              System
            </span>
            <div className="segmented" role="radiogroup" aria-labelledby="hv-label">
              {[{ id: 'all', label: 'All' }, ...HYPERVISOR_IDS].map((o) => (
                <button key={o.id} type="button" role="radio" aria-checked={platform === o.id} className={platform === o.id ? 'on' : undefined} onClick={() => setPlatform(o.id)}>
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <Field label="Search" value={query} onChange={setQuery} placeholder="snapshot, vlan, migrate…" mono={false} />
        </div>
        <div className="placeholder-grid">
          {platform !== 'hyperv' && <Field label="Machine number" value={id} onChange={setId} placeholder={HV_DEFAULTS.id} />}
          {(platform === 'all' || platform === 'hyperv') && <Field label="Machine name" value={vm} onChange={setVm} placeholder={HV_DEFAULTS.vm} />}
          {platform !== 'esxi' && <Field label="Other host" value={node} onChange={setNode} placeholder={HV_DEFAULTS.node} />}
          <Field label="Address to test" value={host} onChange={setHost} placeholder={HV_DEFAULTS.host} />
        </div>
        {!query && (
          <div className="topic-chips">
            {topics.map((t) => (
              <button key={t.id} type="button" className="chip" onClick={() => jump(t.id)}>
                {t.title}
              </button>
            ))}
            {migration && (
              <button type="button" className="chip" onClick={() => jump('migration')}>
                From VMware to Proxmox
              </button>
            )}
          </div>
        )}
        <p className="hint">ESXi and Proxmox commands run in the shell of the host as root, Hyper-V commands in PowerShell. Some differ between versions, so check the help of the command before you change something.</p>
      </Card>

      {!topics.length && !migration && <p className="muted">No commands match “{query}”.</p>}
      {topics.map((t) => (
        <section key={t.id} id={`topic-${t.id}`} className="card topic">
          <div className="card-head">
            <h2>{t.title}</h2>
          </div>
          {t.id === 'snapshots' && <Notice>A snapshot is not a backup. It needs the original disk, grows with every change and slows the machine down.</Notice>}
          {t.tasks.map((k) => (
            <CommandColumns key={k.title} title={k.title} columns={shown.map((p) => ({ ...p, cmds: k[p.id] ?? [] }))} fill={fill} showLabels={platform === 'all'} />
          ))}
        </section>
      ))}
      {migration && (
        <section id="topic-migration" className="card topic">
          <div className="card-head">
            <h2>From VMware to Proxmox</h2>
          </div>
          <ol className="build-apply">
            {MIGRATION.map((m) => (
              <li key={m.title}>
                <strong>{m.title}.</strong> {m.text}
                {m.cmds && <CommandColumns columns={[{ id: 'proxmox', label: 'Proxmox VE', cmds: m.cmds }]} fill={fill} showLabels={false} />}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}
