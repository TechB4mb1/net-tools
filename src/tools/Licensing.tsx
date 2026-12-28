import { NumField, useNum } from '../components/number';
import { Card, Field, KeyValue, Notice, Select, Stat, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { breakEven, vmwareCores, windowsCores, type VmwareEdition } from '../lib/licensing';
import { fmt, num } from '../lib/rows';

const EDITIONS: { value: VmwareEdition; label: string }[] = [
  { value: 'vvf', label: 'vSphere Foundation (0.25 TiB vSAN per core)' },
  { value: 'vcf', label: 'Cloud Foundation (1 TiB vSAN per core)' },
  { value: 'other', label: 'Other edition, no vSAN included' },
];

export default function Licensing() {
  const hosts = useNum('hosts', 3, { min: 1, max: 1000, whole: true });
  const sockets = useNum('sockets', 2, { min: 1, max: 8, whole: true });
  const cores = useNum('cores', 16, { min: 1, max: 256, whole: true });
  const [editionRaw, setEdition] = useQueryState('edition', 'vvf');
  const edition = EDITIONS.some((e) => e.value === editionRaw) ? (editionRaw as VmwareEdition) : 'vvf';
  const order = useNum('order', 0, { whole: true });
  const vsan = useNum('vsan', 0);
  const vms = useNum('vms', 12, { whole: true });
  const failures = useNum('fail', 1, { max: 100, whole: true });
  const vcpu = useNum('vcpu', 4, { min: 1, max: 1024, whole: true });
  const [std, setStd] = useQueryState('std', '');
  const [dc, setDc] = useQueryState('dc', '');

  const h = { hosts: hosts.value, sockets: sockets.value, coresPerSocket: cores.value };
  const v = vmwareCores(h, edition, order.value, vsan.value);
  // After a failure the remaining hosts share all machines.
  const left = Math.max(1, h.hosts - failures.value);
  const perHost = Math.ceil(vms.value / left);
  const w = windowsCores(h, perHost, vms.value, vcpu.value);
  const from = breakEven(num(std), num(dc));
  const cost = (n: number, price: string) => (num(price) > 0 ? `, costs ${fmt(n * num(price), 0)}` : '');

  return (
    <>
      <ToolHeader title="License counter">How many core licenses a cluster needs for VMware and Windows Server. It counts licenses only. Prices and contracts are between you and your reseller.</ToolHeader>
      <Card title="Cluster">
        <div className="row">
          <NumField label="Hosts" state={hosts} />
          <NumField label="Processors per host" state={sockets} />
          <NumField label="Cores per processor" state={cores} />
        </div>
      </Card>

      <Card title="VMware">
        <div className="row">
          <Select label="Edition" value={edition} onChange={setEdition} options={EDITIONS} />
          <NumField label="vSAN raw capacity, TiB" state={vsan} hint="0 if you do not use vSAN" />
          <NumField label="Smallest order, cores" state={order} hint="Ask your reseller, the rule has changed before" />
        </div>
        <div className="stats">
          <Stat label="Core licenses" value={fmt(v.cores)} sub={v.unused ? `${v.unused} more than your ${v.physical} cores` : 'one per physical core'} />
          {vsan.value > 0 && <Stat label="Extra vSAN capacity" value={v.vsanExtra ? `${fmt(v.vsanExtra)} TiB` : 'none'} sub={`${fmt(v.vsanIncluded)} TiB included`} />}
        </div>
        {cores.value < 16 && <Notice tone="warn">Every processor counts as at least 16 cores. Processors with fewer cores waste licenses.</Notice>}
      </Card>

      <Card title="Windows Server 2025">
        <div className="row">
          <NumField label="Windows machines in the cluster" state={vms} />
          <NumField label="Hosts that may fail" state={failures} />
          <NumField label="vCPUs per machine, average" state={vcpu} />
        </div>
        <div className="row">
          <Field label="Price per Standard core (optional)" value={std} onChange={setStd} />
          <Field label="Price per Datacenter core (optional)" value={dc} onChange={setDc} />
        </div>
        <KeyValue
          rows={[
            ['Most machines on one host', `${perHost}, after ${failures.value} failed ${failures.value === 1 ? 'host' : 'hosts'}`],
            ['Standard, per host', `${fmt(w.standard)} core licenses: ${w.sets} × ${w.perHost} on each host${cost(w.standard, std)}`],
            ['Datacenter, per host', `${fmt(w.datacenter)} core licenses: ${w.perHost} on each host, any number of machines${cost(w.datacenter, dc)}`],
            vms.value > 0 && ['Standard, per machine', `${fmt(w.perVm)} core licenses, only with a subscription or Software Assurance`],
          ]}
        />
        {from !== null && <Notice>With these prices, Datacenter is cheaper from {from} Windows machines per host.</Notice>}
        <p className="hint">
          Standard covers two machines per host for each full set of licenses. Because machines can move, every host needs licenses for the most it may ever run. That is why the reserve for a failed host counts. If your rules keep Windows on some hosts only, enter only those hosts. Users and devices also need access licenses (CALs).
        </p>
      </Card>
      <Notice tone="warn">
        Rules as published by the vendors and resellers in 2026. They change often, and this page does not cover special contracts, editions for small companies or the rules for moving licenses. Let your reseller confirm the numbers before you buy.
      </Notice>
    </>
  );
}
