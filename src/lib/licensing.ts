/**
 * How many licenses a virtualization cluster needs. Counts only: prices are up to the user.
 *
 * VMware by Broadcom: per physical core, at least 16 per processor. VCF includes 1 TiB of raw
 * vSAN capacity per core, VVF 0.25 TiB.
 * Windows Server 2025: per physical core, at least 8 per processor and 16 per server. Standard
 * covers two virtual machines per full set, Datacenter any number. Or per virtual machine with
 * at least 8 cores each and 16 per customer, which needs a subscription or Software Assurance.
 */

export interface Hosts {
  hosts: number;
  sockets: number;
  coresPerSocket: number;
}

export type VmwareEdition = 'vcf' | 'vvf' | 'other';
export const VSAN_PER_CORE: Record<VmwareEdition, number> = { vcf: 1, vvf: 0.25, other: 0 };

export interface VmwareResult {
  physical: number;
  /** Cores to license, with the minimum per processor and per order. */
  cores: number;
  /** Paid but not present. */
  unused: number;
  vsanIncluded: number;
  vsanExtra: number;
}

export function vmwareCores(h: Hosts, edition: VmwareEdition, orderMinimum: number, vsanTiB: number): VmwareResult {
  const physical = h.hosts * h.sockets * h.coresPerSocket;
  const cores = Math.max(h.hosts * h.sockets * Math.max(16, h.coresPerSocket), orderMinimum);
  const vsanIncluded = Math.ceil(cores * VSAN_PER_CORE[edition]);
  return { physical, cores, unused: cores - physical, vsanIncluded, vsanExtra: Math.max(0, Math.ceil(vsanTiB) - vsanIncluded) };
}

export interface WindowsResult {
  /** Core licenses for one host, one set. */
  perHost: number;
  /** Sets of Standard licenses per host. */
  sets: number;
  standard: number;
  datacenter: number;
  /** Per virtual machine. Needs a subscription or Software Assurance. */
  perVm: number;
}

/** `vmsPerHost`: the most Windows machines one host may ever run, including after a failover. */
export function windowsCores(h: Hosts, vmsPerHost: number, vms: number, vcpuPerVm: number): WindowsResult {
  const perHost = Math.max(16, h.sockets * Math.max(8, h.coresPerSocket));
  const sets = Math.max(1, Math.ceil(vmsPerHost / 2));
  return {
    perHost,
    sets,
    standard: h.hosts * perHost * sets,
    datacenter: h.hosts * perHost,
    perVm: vms ? Math.max(16, vms * Math.max(8, vcpuPerVm)) : 0,
  };
}

/** Number of machines per host from which Datacenter costs less, given both prices per core. */
export function breakEven(standard: number, datacenter: number): number | null {
  if (!(standard > 0) || !(datacenter > 0)) return null;
  return Math.floor(datacenter / standard) * 2 + 1;
}
