/** How many hypervisor hosts a set of virtual machines needs, with reserve for host failures. */
import { num } from './rows';

export interface VmRow {
  name: string;
  count: string;
  vcpu: string;
  ram: string;
  disk: string;
}

export const blankVm: VmRow = { name: '', count: '1', vcpu: '', ram: '', disk: '' };

export interface HostSpec {
  sockets: number;
  coresPerSocket: number;
  /** GiB */
  ram: number;
  /** Memory for the hypervisor and storage services, GiB per host. */
  ramReserve: number;
  /** Cores for the same, per host. */
  coreReserve: number;
}

export interface ClusterInput {
  host: HostSpec;
  /** Virtual CPUs per physical core. */
  ratio: number;
  /** Hosts that may fail or be in maintenance at the same time. */
  failures: number;
  /** Percent. */
  growth: number;
  /** An existing number of hosts to check, or 0 to work it out. */
  hosts: number;
  /** The storage runs on the hosts too (vSAN, Ceph), or votes are needed: at least three. */
  minHosts: number;
}

export interface Load {
  vms: number;
  vcpu: number;
  ram: number;
  disk: number;
}

export interface ClusterResult {
  load: Load;
  byCpu: number;
  byRam: number;
  /** Including the reserve for failures. */
  needed: number;
  hosts: number;
  limit: 'CPU' | 'memory' | 'minimum';
  /** Share of the capacity in use, 0 to 1, with all hosts and after the planned failures. */
  normal: { cpu: number; ram: number };
  failed: { cpu: number; ram: number };
  /** Real number of vCPUs per core. */
  ratio: { normal: number; failed: number };
  /** Hosts that can fail before the memory is not enough. */
  spare: number;
  problems: string[];
}

export interface Vm {
  row: number;
  name: string;
  count: number;
  vcpu: number;
  ram: number;
  disk: number;
}

export function parseVm(r: VmRow, row: number): { vm?: Vm; error?: string; todo?: boolean } {
  const [count, vcpu, ram, disk] = [num(r.count || '1'), num(r.vcpu), num(r.ram), r.disk.trim() ? num(r.disk) : 0];
  if (!r.vcpu.trim() || !r.ram.trim()) return { error: 'Enter vCPUs and memory of one machine.', todo: true };
  if ([count, vcpu, ram, disk].some(Number.isNaN) || !Number.isInteger(count) || !vcpu || !ram) return { error: 'Use numbers above zero.' };
  return { vm: { row, name: r.name.trim() || `Row ${row + 1}`, count, vcpu, ram, disk } };
}

/** Machines that do not fit into one NUMA node, or not on a host at all. */
export function vmNote(vm: Vm, h: HostSpec): { tone: 'warn' | 'error'; text: string } | null {
  const cores = h.sockets * h.coresPerSocket;
  if (vm.ram > h.ram - h.ramReserve) return { tone: 'error', text: `One machine needs ${vm.ram} GiB, more than a host has.` };
  if (vm.vcpu > cores) return { tone: 'error', text: `One machine has ${vm.vcpu} vCPUs, more than the ${cores} cores of a host.` };
  if (vm.vcpu > h.coresPerSocket || vm.ram > h.ram / h.sockets)
    return { tone: 'warn', text: `Larger than one processor with its memory (${h.coresPerSocket} cores, ${Math.floor(h.ram / h.sockets)} GiB). It spans NUMA nodes, which slows down memory access. Make it smaller if you can.` };
  return null;
}

export function sizeCluster(vms: Vm[], i: ClusterInput): ClusterResult {
  const g = 1 + i.growth / 100;
  const sum = (f: (v: Vm) => number) => vms.reduce((n, v) => n + v.count * f(v), 0);
  const load: Load = { vms: sum(() => 1), vcpu: sum((v) => v.vcpu) * g, ram: sum((v) => v.ram) * g, disk: sum((v) => v.disk) * g };
  const cores = i.host.sockets * i.host.coresPerSocket - i.host.coreReserve;
  const ram = i.host.ram - i.host.ramReserve;
  const problems: string[] = [];
  if (cores <= 0 || ram <= 0) problems.push('The reserve is as large as the host.');
  const byCpu = cores > 0 ? Math.ceil(load.vcpu / (cores * i.ratio) - 1e-9) : 0;
  const byRam = ram > 0 ? Math.ceil(load.ram / ram - 1e-9) : 0;
  const work = Math.max(byCpu, byRam, 1);
  const needed = Math.max(work + i.failures, i.minHosts);
  const hosts = i.hosts || needed;
  const use = (n: number) => ({ cpu: n > 0 ? load.vcpu / (n * cores * i.ratio) : Infinity, ram: n > 0 ? load.ram / (n * ram) : Infinity });
  const left = hosts - i.failures;
  // Memory cannot be shared like CPU time, so it decides how many hosts may fail.
  const spare = Math.max(0, hosts - Math.max(byRam, 1));
  const failed = use(left);
  if (left < 1) problems.push('No host is left after the planned failures.');
  else {
    if (failed.ram > 1) problems.push(`After ${i.failures} failed ${i.failures === 1 ? 'host' : 'hosts'} the memory is not enough. Some machines will not start.`);
    if (failed.cpu > 1) problems.push(`After ${i.failures} failed ${i.failures === 1 ? 'host' : 'hosts'} there are more vCPUs per core than you allow. Machines run, but slower.`);
  }
  if (hosts < i.minHosts) problems.push(`You need at least ${i.minHosts} hosts, so that a majority remains when one fails.`);
  // Splitting the load evenly is optimistic: a large machine needs one host with enough room.
  const biggest = vms.reduce((n, v) => Math.max(n, v.ram), 0);
  if (left >= 1 && failed.ram <= 1 && biggest > ram * left - load.ram && biggest > ram * 0.25)
    problems.push(`After a failure little memory is free in total, and the largest machine needs ${biggest} GiB on one host. It may not find a place.`);
  return {
    load,
    byCpu,
    byRam,
    needed,
    hosts,
    limit: needed === i.minHosts && work + i.failures < i.minHosts ? 'minimum' : byRam >= byCpu ? 'memory' : 'CPU',
    normal: use(hosts),
    failed,
    ratio: { normal: load.vcpu / (hosts * cores), failed: left > 0 ? load.vcpu / (left * cores) : Infinity },
    spare,
    problems,
  };
}

/* ---------- Import ---------- */

export interface Imported {
  rows: VmRow[];
  read: number;
  /** Powered off machines and templates. */
  skipped: number;
}

function cells(line: string, separator: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') current += line[++i];
      else quoted = !quoted;
    } else if (c === separator && !quoted) {
      out.push(current);
      current = '';
    } else current += c;
  }
  out.push(current);
  return out.map((x) => x.trim());
}

/** "16,384", "16.384", "16384.0" */
function amount(s: string): number {
  let t = s.replace(/[\s']/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, '');
  return Number(t.replace(',', '.'));
}

/**
 * Read an exported machine list, such as the vInfo sheet of RVTools saved as CSV.
 * Machines with the same CPU and memory become one row, and names are dropped on purpose:
 * the rows end up in the address of the page.
 */
export function importVms(text: string): Imported {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('The list needs a header line and at least one machine.');
  const separator = ['\t', ';', ','].reduce((a, b) => (lines[0].split(b).length > lines[0].split(a).length ? b : a));
  const head = cells(lines[0], separator).map((h) => h.toLowerCase());
  const find = (...names: RegExp[]) => names.map((re) => head.findIndex((h) => re.test(h))).find((i) => i >= 0) ?? -1;
  const cpu = find(/^cpus?$/, /^v?cpus?( count)?$/, /^(num ?cpu|cores|processors|processorcount)$/);
  const ram = find(/^memory$/, /^memory[ _(]*(size)?[ _(]*(mb|mib|gb|gib)?\)?$/, /^(ram|maxmem|memorymb|memorygb|memorystartup)\b/);
  const disk = find(/^in use mi?b$/, /^used space/, /^provisioned mi?b$/, /^provisioned/, /^(disk|storage|maxdisk)\b/);
  const power = find(/^power ?state$/, /^(state|status)$/);
  const template = find(/^template$/);
  if (cpu < 0 || ram < 0) throw new Error('No columns for CPU and memory found. Name them "CPUs" and "Memory", as RVTools does.');

  const data = lines.slice(1).map((l) => cells(l, separator));
  const unit = (i: number, typical: number): number => {
    if (/gi?b/.test(head[i])) return 1;
    if (/mi?b/.test(head[i])) return 1 / 1024;
    // Without a unit in the header, large values are MiB (RVTools) or bytes.
    const max = Math.max(...data.map((r) => amount(r[i] ?? '')).filter(Number.isFinite));
    return max > 1e8 ? 1 / 2 ** 30 : max > typical ? 1 / 1024 : 1;
  };
  const ramUnit = unit(ram, 511);
  const diskUnit = disk >= 0 ? unit(disk, 20000) : 0;
  const groups = new Map<string, { count: number; vcpu: number; ram: number; disk: number }>();
  let skipped = 0;
  let read = 0;
  for (const r of data) {
    const [c, m] = [amount(r[cpu] ?? ''), amount(r[ram] ?? '') * ramUnit];
    if (!(c > 0) || !(m > 0)) continue;
    if ((power >= 0 && /off|stopped|suspended|saved/i.test(r[power] ?? '')) || (template >= 0 && /^true$/i.test(r[template] ?? ''))) {
      skipped++;
      continue;
    }
    read++;
    const gib = Math.round(m * 10) / 10;
    const g = groups.get(`${c}/${gib}`) ?? { count: 0, vcpu: c, ram: gib, disk: 0 };
    g.count++;
    g.disk += disk >= 0 ? (amount(r[disk] ?? '') || 0) * diskUnit : 0;
    groups.set(`${c}/${gib}`, g);
  }
  if (!read) throw new Error('No running machines found in the list.');
  const rows = [...groups.values()]
    .sort((a, b) => b.vcpu * b.count - a.vcpu * a.count)
    .map((g) => ({ name: `${g.vcpu} vCPU, ${g.ram} GiB`, count: String(g.count), vcpu: String(g.vcpu), ram: String(g.ram), disk: g.disk ? String(Math.ceil(g.disk / g.count)) : '' }));
  return { rows, read, skipped };
}
