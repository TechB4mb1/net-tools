import { useState } from 'react';
import { RowList, useTable } from '../components/builder';
import { Meter, NumField, useNum } from '../components/number';
import { Card, Checkbox, ErrorText, Field, Notice, Stat, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { blankVm, importVms, parseVm, sizeCluster, vmNote, type VmRow } from '../lib/cluster';
import type { RowNote } from '../lib/configrows';
import { fmt, tableCodec } from '../lib/rows';

const VMS = `Small server | 30 | 2 | 8 | 80
Application server | 20 | 4 | 16 | 150
Database | 4 | 8 | 64 | 500`;
const codec = tableCodec(blankVm);

export default function ClusterSizing() {
  const vms = useTable<VmRow>('vms', VMS, blankVm);
  const sockets = useNum('sockets', 2, { min: 1, max: 8, whole: true });
  const cores = useNum('cores', 16, { min: 1, max: 256, whole: true });
  const ram = useNum('ram', 512, { min: 1, max: 65536 });
  const ramReserve = useNum('ramres', 32);
  const coreReserve = useNum('coreres', 2);
  const ratio = useNum('ratio', 4, { min: 0.5, max: 20 });
  const failures = useNum('fail', 1, { max: 10, whole: true });
  const growth = useNum('growth', 20, { max: 500 });
  const [hostsRaw, setHosts] = useQueryState('hosts', '');
  const [three, setThree] = useQueryState('three', '1');
  const [list, setList] = useState('');
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const host = { sockets: sockets.value, coresPerSocket: cores.value, ram: ram.value, ramReserve: ramReserve.value, coreReserve: coreReserve.value };
  const parsed = vms.rows.map(parseVm);
  const good = parsed.flatMap((p) => (p.vm ? [p.vm] : []));
  const notes = parsed.map((p): RowNote[] => {
    if (!p.vm) return [{ tone: p.todo ? 'todo' : 'error', text: p.error! }];
    const { vm } = p;
    const n = vmNote(vm, host);
    return [{ tone: 'ok', text: `Together ${fmt(vm.count * vm.vcpu)} vCPUs, ${fmt(vm.count * vm.ram)} GiB memory, ${fmt((vm.count * vm.disk) / 1024)} TiB disk.` }, ...(n ? [n] : [])];
  });
  const existing = /^\d+$/.test(hostsRaw.trim()) ? Math.min(1000, Number(hostsRaw)) : 0;
  const r = sizeCluster(good, { host, ratio: ratio.value, failures: failures.value, growth: growth.value, hosts: existing, minHosts: three === '1' ? 3 : 1 });
  const licensing = `#/licensing?${new URLSearchParams({ hosts: String(r.hosts), sockets: String(host.sockets), cores: String(host.coresPerSocket), vms: String(r.load.vms) })}`;

  const read = () => {
    try {
      const res = importVms(list);
      vms.setText(codec.format(res.rows));
      setList('');
      setMessage({ error: false, text: `Read ${res.read} ${res.read === 1 ? 'machine' : 'machines'} into ${res.rows.length} ${res.rows.length === 1 ? 'row' : 'rows'}${res.skipped ? `, skipped ${res.skipped} that are powered off or templates` : ''}.` });
    } catch (e) {
      setMessage({ error: true, text: (e as Error).message });
    }
  };
  const pct = (n: number) => (Number.isFinite(n) ? `${fmt(n * 100, 0)} %` : 'no host left');

  return (
    <>
      <ToolHeader title="Cluster sizing">
        How many hosts your virtual machines need so that everything keeps running when one fails, or whether the hosts you have are enough.
      </ToolHeader>
      <Card title="1. Virtual machines">
        <RowList list={vms} blank={blankVm} noun="row" notes={notes} textLabel="One size per line: name | count | vCPUs | memory in GiB | disk in GiB" textHint={'"Small server | 30 | 2 | 8 | 80".'}>
          {(row, update, focus) => (
            <>
              <Field label="Kind of machine" value={row.name} onChange={(name) => update({ name })} placeholder="Small server" autoFocus={focus} mono={false} />
              <Field label="Count" value={row.count} onChange={(count) => update({ count })} placeholder="1" />
              <Field label="vCPUs each" value={row.vcpu} onChange={(vcpu) => update({ vcpu })} placeholder="2" />
              <Field label="Memory each, GiB" value={row.ram} onChange={(v) => update({ ram: v })} placeholder="8" />
              <Field label="Disk each, GiB" value={row.disk} onChange={(disk) => update({ disk })} placeholder="80" />
            </>
          )}
        </RowList>
        <details className="more">
          <summary>Read an exported list (RVTools or CSV)</summary>
          <TextArea label="Paste the vInfo sheet with its header line, or any table with CPU and memory columns" value={list} onChange={setList} rows={5} />
          <p className="hint">Machines of the same size become one row. Names are dropped, because the rows are part of the page address. Nothing is sent.</p>
          <div className="actions">
            <button type="button" onClick={read} disabled={!list.trim()}>
              Replace the rows with this list
            </button>
          </div>
        </details>
        {message && (message.error ? <ErrorText>{message.text}</ErrorText> : <Notice>{message.text}</Notice>)}
      </Card>

      <Card title="2. One host">
        <div className="row">
          <NumField label="Processors" state={sockets} />
          <NumField label="Cores per processor" state={cores} />
          <NumField label="Memory, GiB" state={ram} />
        </div>
        <div className="row">
          <NumField label="Cores for the hypervisor" state={coreReserve} hint="More when storage runs on the hosts" />
          <NumField label="Memory for the hypervisor, GiB" state={ramReserve} hint="Ceph needs 4 GiB or more per disk" />
        </div>
      </Card>

      <Card title="3. Reserve">
        <div className="row">
          <NumField label="vCPUs per core" state={ratio} hint="4 for mixed servers, 1 to 2 for databases, 6 or more for desktops" />
          <NumField label="Hosts that may fail" state={failures} />
          <NumField label="Growth, %" state={growth} />
          <Field label="Hosts you have (optional)" value={hostsRaw} onChange={setHosts} placeholder="empty: work it out" />
        </div>
        <Checkbox label="At least three hosts, for a majority after a failure and for shared storage" checked={three === '1'} onChange={(v) => setThree(v ? '1' : '0')} />
      </Card>

      {good.length > 0 && (
        <Card title="Result">
          <div className="stats">
            <Stat label="Hosts needed" value={r.needed} sub={r.limit === 'minimum' ? 'the smallest cluster is enough' : `${r.limit} decides, ${failures.value} as reserve`} />
            <Stat label="Machines" value={fmt(r.load.vms, 0)} sub={`${fmt(r.load.vcpu, 0)} vCPUs with growth`} />
            <Stat label="Memory" value={`${fmt(r.load.ram, 0)} GiB`} sub="with growth" />
            <Stat label="Disk" value={`${fmt(r.load.disk / 1024)} TiB`} sub="usable, with growth" />
          </div>
          <h3>
            Load with {r.hosts} {r.hosts === 1 ? 'host' : 'hosts'}
          </h3>
          <Meter label="Memory, all hosts" value={r.normal.ram} text={pct(r.normal.ram)} />
          <Meter label="CPU, all hosts" value={r.normal.cpu} text={`${pct(r.normal.cpu)}, ${fmt(r.ratio.normal)} vCPUs per core`} />
          {failures.value > 0 && (
            <>
              <Meter label={`Memory after ${failures.value} failed`} value={r.failed.ram} text={pct(r.failed.ram)} />
              <Meter label={`CPU after ${failures.value} failed`} value={r.failed.cpu} text={Number.isFinite(r.failed.cpu) ? `${pct(r.failed.cpu)}, ${fmt(r.ratio.failed)} vCPUs per core` : 'no host left'} />
            </>
          )}
          <p>
            {r.spare > 0 ? `With ${r.hosts} hosts, the memory is enough for ${r.spare} failed ${r.spare === 1 ? 'host' : 'hosts'}.` : 'The memory is not enough for any failed host.'}
          </p>
          {r.problems.map((p) => (
            <Notice key={p} tone="warn">
              {p}
            </Notice>
          ))}
          <div className="actions">
            <a href={licensing}>Count the licenses for this cluster</a>
            <a href="#/storage">Plan the storage</a>
          </div>
          <p className="hint">
            CPU percent is relative to the vCPUs per core you allow, not measured load. Whether a ratio works shows in the waiting time of the machines: CPU Ready in VMware, steal time or pressure in Proxmox.
          </p>
        </Card>
      )}
    </>
  );
}
