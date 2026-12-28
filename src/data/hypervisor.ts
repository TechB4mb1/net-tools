/**
 * Everyday commands for VMware ESXi, Proxmox VE and Hyper-V.
 *
 * Placeholders, filled in from the page: {id} number of the machine (ESXi, Proxmox), {vm} its name
 * (Hyper-V), {node} another host of the cluster, {host} an address to test.
 */
import type { Cmd } from './troubleshooting';

export type HypervisorId = 'proxmox' | 'esxi' | 'hyperv';
export const HYPERVISOR_IDS: { id: HypervisorId; label: string }[] = [
  { id: 'proxmox', label: 'Proxmox VE' },
  { id: 'esxi', label: 'VMware ESXi' },
  { id: 'hyperv', label: 'Hyper-V' },
];

export interface HvTask extends Partial<Record<HypervisorId, Cmd[]>> {
  title: string;
}
export interface HvTopic {
  id: string;
  title: string;
  tasks: HvTask[];
}

export const HV_DEFAULTS = { id: '100', vm: 'SRV-01', node: 'HV-02', host: '10.0.99.1' };
export type HvValues = typeof HV_DEFAULTS;

export const fillHv = (text: string, v: HvValues): string => text.replace(/\{(id|vm|node|host)\}/g, (_, k: keyof HvValues) => v[k].trim() || HV_DEFAULTS[k]);

export const HV_TOPICS: HvTopic[] = [
  {
    id: 'machines',
    title: 'Virtual machines',
    tasks: [
      {
        title: 'List machines',
        proxmox: [{ cmd: 'qm list', note: 'Machines on this host with their numbers' }, { cmd: 'pct list', note: 'Containers' }, { cmd: 'pvesh get /cluster/resources --type vm', note: 'The whole cluster' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/getallvms', note: 'The first column is the number the other commands need' }, { cmd: 'esxcli vm process list', note: 'Running machines only, with their World ID' }],
        hyperv: [{ cmd: 'Get-VM', ps: true }, { cmd: 'Get-ClusterGroup | Where-Object GroupType -eq VirtualMachine', ps: true, note: 'The whole cluster' }],
      },
      {
        title: 'Show the settings of a machine',
        proxmox: [{ cmd: 'qm config {id}' }, { cmd: 'qm status {id} --verbose', note: 'Also shows the load' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/get.config {id}' }, { cmd: 'vim-cmd vmsvc/power.getstate {id}' }],
        hyperv: [{ cmd: 'Get-VM -Name "{vm}" | Format-List *', ps: true }],
      },
      {
        title: 'Start and shut down',
        proxmox: [{ cmd: 'qm start {id}' }, { cmd: 'qm shutdown {id}', note: 'Asks the system inside to shut down' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/power.on {id}' }, { cmd: 'vim-cmd vmsvc/power.shutdown {id}', note: 'Needs VMware Tools' }],
        hyperv: [{ cmd: 'Start-VM -Name "{vm}"', ps: true }, { cmd: 'Stop-VM -Name "{vm}"', ps: true, note: 'Asks the system inside to shut down' }],
      },
      {
        title: 'Switch off a machine that hangs',
        proxmox: [{ cmd: 'qm stop {id}', note: 'Like pulling the plug. Unsaved data is lost' }, { cmd: 'qm unlock {id}', note: 'Only after a failed backup or migration, when no task is running any more' }],
        esxi: [
          { cmd: 'esxcli vm process kill --type=soft --world-id=<world-id>', note: 'Try soft first, then hard, then force' },
          { cmd: 'vim-cmd vmsvc/power.off {id}', note: 'Like pulling the plug. Unsaved data is lost' },
        ],
        hyperv: [{ cmd: 'Stop-VM -Name "{vm}" -TurnOff', ps: true, note: 'Like pulling the plug. Unsaved data is lost' }],
      },
      {
        title: 'Find the addresses of a machine',
        proxmox: [{ cmd: 'qm guest cmd {id} network-get-interfaces', note: 'Needs the guest agent' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/get.guest {id} | grep -i ipaddress', note: 'Needs VMware Tools' }],
        hyperv: [{ cmd: 'Get-VMNetworkAdapter -VMName "{vm}" | Select-Object Name, SwitchName, MacAddress, IPAddresses', ps: true }],
      },
    ],
  },
  {
    id: 'snapshots',
    title: 'Snapshots',
    tasks: [
      {
        title: 'Create one before a change',
        proxmox: [{ cmd: 'qm snapshot {id} before-change' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/snapshot.create {id} before-change "" 0 0', note: 'The two zeros: without memory, without quiescing' }],
        hyperv: [{ cmd: 'Checkpoint-VM -Name "{vm}" -SnapshotName "before-change"', ps: true }],
      },
      {
        title: 'List snapshots',
        proxmox: [{ cmd: 'qm listsnapshot {id}' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/snapshot.get {id}' }],
        hyperv: [{ cmd: 'Get-VM | Get-VMSnapshot | Sort-Object CreationTime', ps: true, note: 'All machines, the oldest first' }],
      },
      {
        title: 'Go back. Everything since then is lost',
        proxmox: [{ cmd: 'qm rollback {id} before-change' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/snapshot.revert {id} <snapshot-id> 0', note: 'The ID is shown by snapshot.get' }],
        hyperv: [{ cmd: 'Restore-VMSnapshot -VMName "{vm}" -Name "before-change"', ps: true }],
      },
      {
        title: 'Remove it after a few days',
        proxmox: [{ cmd: 'qm delsnapshot {id} before-change' }],
        esxi: [{ cmd: 'vim-cmd vmsvc/snapshot.removeall {id}', note: 'Removes all of them. Large ones take long and slow the machine down' }],
        hyperv: [{ cmd: 'Remove-VMSnapshot -VMName "{vm}" -Name "before-change"', ps: true, note: 'Do not delete .avhdx files by hand' }],
      },
    ],
  },
  {
    id: 'maintenance',
    title: 'Move machines and maintain a host',
    tasks: [
      {
        title: 'Move a running machine',
        proxmox: [{ cmd: 'qm migrate {id} {node} --online' }, { cmd: 'qm migrate {id} {node} --online --with-local-disks', note: 'Without shared storage' }],
        hyperv: [{ cmd: 'Move-ClusterVirtualMachineRole -Name "{vm}" -Node "{node}" -MigrationType Live', ps: true }, { cmd: 'Move-VM -Name "{vm}" -DestinationHost "{node}"', ps: true, note: 'Without a cluster' }],
      },
      {
        title: 'Empty a host for maintenance',
        proxmox: [{ cmd: 'ha-manager crm-command node-maintenance enable {node}', note: 'Moves machines that are managed by HA. Move the others yourself' }],
        esxi: [{ cmd: 'esxcli system maintenanceMode set --enable true', note: 'Move the machines away first in vCenter. The command waits for them' }, { cmd: 'esxcli system maintenanceMode get' }],
        hyperv: [{ cmd: 'Suspend-ClusterNode -Name "{node}" -Drain', ps: true, admin: true }],
      },
      {
        title: 'Return the host to service',
        proxmox: [{ cmd: 'ha-manager crm-command node-maintenance disable {node}' }],
        esxi: [{ cmd: 'esxcli system maintenanceMode set --enable false' }],
        hyperv: [{ cmd: 'Resume-ClusterNode -Name "{node}" -Failback Immediate', ps: true, admin: true }],
      },
      {
        title: 'Pause repairs of the storage for a short restart',
        proxmox: [{ cmd: 'ceph osd set noout', note: 'Before the restart. Ceph then waits instead of copying data' }, { cmd: 'ceph osd unset noout', note: 'After the restart. Do not forget it' }],
        esxi: [{ cmd: 'esxcli system maintenanceMode set --enable true --vsanmode ensureObjectAccessibility', note: 'For hosts with vSAN' }],
        hyperv: [{ cmd: 'Get-StorageJob', ps: true, note: 'With Storage Spaces Direct: wait until no job is running before the next host' }],
      },
    ],
  },
  {
    id: 'host',
    title: 'Host and load',
    tasks: [
      {
        title: 'Version and hardware',
        proxmox: [{ cmd: 'pveversion -v' }, { cmd: 'lscpu', note: 'Processors, cores and NUMA nodes' }],
        esxi: [{ cmd: 'esxcli system version get' }, { cmd: 'esxcli hardware cpu global get' }, { cmd: 'esxcli hardware memory get', note: 'Also shows the number of NUMA nodes' }],
        hyperv: [{ cmd: 'Get-VMHost | Format-List Name, LogicalProcessorCount, MemoryCapacity, VirtualMachineMigrationEnabled', ps: true }, { cmd: 'Get-VMHostNumaNode', ps: true }],
      },
      {
        title: 'Is the processor overbooked?',
        proxmox: [{ cmd: 'cat /proc/pressure/cpu', note: '"some avg60" is the share of time in which something waited for a processor' }, { cmd: 'top', note: '"st" inside a machine is stolen time' }],
        esxi: [{ cmd: 'esxtop', note: 'Press c. %RDY above about 5 per vCPU means that the machine waits noticeably' }],
        hyperv: [{ cmd: "Get-Counter '\\Hyper-V Hypervisor Virtual Processor(*)\\CPU Wait Time Per Dispatch'", ps: true, note: 'Average wait for a processor. Compare it with a quiet time' }],
      },
      {
        title: 'Memory',
        proxmox: [{ cmd: 'free -h' }, { cmd: 'cat /proc/pressure/memory' }],
        esxi: [{ cmd: 'esxtop', note: 'Press m. MCTLSZ and SWCUR above 0 mean that memory is short' }],
        hyperv: [{ cmd: 'Get-VM | Select-Object Name, MemoryAssigned, MemoryDemand, MemoryStatus', ps: true }],
      },
    ],
  },
  {
    id: 'network',
    title: 'Network',
    tasks: [
      {
        title: 'Links and network cards',
        proxmox: [{ cmd: 'ip -br link' }, { cmd: 'cat /proc/net/bonding/bond0', note: 'State of the group. With LACP, all ports show the same Aggregator ID' }],
        esxi: [{ cmd: 'esxcli network nic list' }, { cmd: 'esxcli network nic stats get -n vmnic0', note: 'Errors and dropped packets' }],
        hyperv: [{ cmd: 'Get-NetAdapter', ps: true }, { cmd: 'Get-VMSwitchTeam', ps: true }],
      },
      {
        title: 'Virtual switches and VLANs',
        proxmox: [{ cmd: 'bridge vlan show', note: 'VLANs per port. A running machine appears as tap{id}i0' }, { cmd: 'qm config {id} | grep net' }],
        esxi: [{ cmd: 'esxcli network vswitch standard list' }, { cmd: 'esxcli network vswitch standard portgroup list', note: 'Names and VLAN IDs' }, { cmd: 'esxcli network vswitch dvs vmware list', note: 'Distributed switches' }],
        hyperv: [{ cmd: 'Get-VMSwitch', ps: true }, { cmd: 'Get-VMNetworkAdapterVlan', ps: true }],
      },
      {
        title: 'Test a connection from the host',
        proxmox: [{ cmd: 'ping -c 4 {host}' }, { cmd: 'ping -M do -s 8972 {host}', note: 'Only works if large frames pass everywhere' }],
        esxi: [{ cmd: 'vmkping -I vmk0 {host}', note: 'vmk0 is the interface to test' }, { cmd: 'vmkping -I vmk1 -d -s 8972 {host}', note: 'Only works if large frames pass everywhere' }, { cmd: 'nc -zv {host} 902', note: 'Tests a TCP port' }],
        hyperv: [{ cmd: 'Test-NetConnection {host} -Port 6600', ps: true, note: 'Port 6600 is live migration' }, { cmd: 'ping -f -l 8972 {host}', note: 'Only works if large frames pass everywhere' }],
      },
      {
        title: 'See the packets of a machine',
        proxmox: [{ cmd: 'tcpdump -eni tap{id}i0', pkg: 'tcpdump', note: 'First network card of the machine' }],
        esxi: [{ cmd: 'net-stats -l', note: 'Shows the switch port of each machine' }, { cmd: 'pktcap-uw --switchport <port-id> -o /tmp/capture.pcap', note: 'Stop with Ctrl+C, open the file in Wireshark' }],
        hyperv: [{ cmd: 'pktmon start --capture', admin: true }, { cmd: 'pktmon stop', admin: true }, { cmd: 'pktmon etl2pcap PktMon.etl', note: 'For Wireshark' }],
      },
      {
        title: 'Which switch port is the host connected to?',
        proxmox: [{ cmd: 'lldpctl', pkg: 'lldpd', note: 'The switch needs LLDP' }],
        esxi: [{ cmd: 'vim-cmd hostsvc/net/query_networkhint', note: 'LLDP only with a distributed switch, CDP also with a standard one' }],
        hyperv: [{ cmd: 'Get-NetAdapter | Select-Object Name, MacAddress', ps: true, note: 'Then look for the address on the switch: show fdb <mac>' }],
      },
    ],
  },
  {
    id: 'storage',
    title: 'Storage',
    tasks: [
      {
        title: 'Free space',
        proxmox: [{ cmd: 'pvesm status' }, { cmd: 'zpool list', note: 'With ZFS' }, { cmd: 'ceph df', note: 'With Ceph' }],
        esxi: [{ cmd: 'esxcli storage filesystem list' }],
        hyperv: [{ cmd: 'Get-Volume', ps: true }, { cmd: 'Get-ClusterSharedVolume', ps: true }],
      },
      {
        title: 'Health',
        proxmox: [{ cmd: 'zpool status -x', note: 'Shows only pools with problems' }, { cmd: 'ceph -s' }, { cmd: 'ceph health detail' }, { cmd: 'smartctl -a /dev/<disk>', pkg: 'smartmontools' }],
        esxi: [{ cmd: 'esxcli storage core device list' }, { cmd: 'esxcli vsan health cluster list', note: 'With vSAN' }, { cmd: 'esxcli vsan debug resync summary get', note: 'With vSAN: data that is still being copied' }],
        hyperv: [{ cmd: 'Get-PhysicalDisk | Sort-Object HealthStatus', ps: true }, { cmd: 'Get-VirtualDisk', ps: true, note: 'With Storage Spaces' }],
      },
      {
        title: 'Paths to shared storage',
        proxmox: [{ cmd: 'multipath -ll', pkg: 'multipath-tools' }, { cmd: 'iscsiadm -m session' }],
        esxi: [{ cmd: 'esxcli storage core path list' }, { cmd: 'esxcli storage core adapter rescan --all', note: 'Finds new disks' }, { cmd: 'esxcli storage nfs list' }],
        hyperv: [{ cmd: 'mpclaim -s -d', admin: true }, { cmd: 'Get-IscsiSession', ps: true }],
      },
      {
        title: 'Make a disk larger',
        proxmox: [{ cmd: 'qm disk resize {id} scsi0 +20G', note: 'Then extend the partition inside. A disk cannot shrink' }],
        esxi: [{ cmd: 'vmkfstools -X 120G /vmfs/volumes/<datastore>/<machine>/<disk>.vmdk', note: 'The new total size. The machine has to be off and without snapshots' }],
        hyperv: [{ cmd: 'Resize-VHD -Path "<disk>.vhdx" -SizeBytes 120GB', ps: true, note: 'The new total size. Then extend the partition inside' }],
      },
    ],
  },
  {
    id: 'cluster',
    title: 'Cluster',
    tasks: [
      {
        title: 'State of the cluster',
        proxmox: [{ cmd: 'pvecm status', note: '"Quorate: Yes" has to be there. Otherwise nothing can be changed' }, { cmd: 'ha-manager status' }, { cmd: 'corosync-cfgtool -s', note: 'Links between the hosts' }],
        esxi: [{ cmd: 'esxcli vsan cluster get', note: 'With vSAN. HA and DRS are shown only in vCenter' }],
        hyperv: [{ cmd: 'Get-ClusterNode', ps: true }, { cmd: 'Get-ClusterGroup', ps: true }, { cmd: 'Get-ClusterQuorum', ps: true }],
      },
      {
        title: 'Find the cause of a problem',
        proxmox: [{ cmd: 'journalctl -u corosync -u pve-cluster -u pve-ha-lrm -u pve-ha-crm --since "1 hour ago"' }],
        esxi: [{ cmd: 'tail -n 100 /var/log/fdm.log', note: 'Log of vSphere HA' }],
        hyperv: [{ cmd: 'Get-ClusterLog -TimeSpan 60 -Destination C:\\Temp', ps: true, admin: true, note: 'The last 60 minutes from every host' }, { cmd: 'Test-Cluster', ps: true, admin: true, note: 'Disks that are in use are left out of the storage tests' }],
      },
    ],
  },
  {
    id: 'logs',
    title: 'Logs and services',
    tasks: [
      {
        title: 'Read the logs',
        proxmox: [{ cmd: 'journalctl -p err -b', note: 'Errors since the last start' }, { cmd: 'systemctl --failed' }],
        esxi: [{ cmd: 'tail -f /var/log/vmkernel.log', note: 'Storage, network and drivers' }, { cmd: 'tail -f /var/log/hostd.log', note: 'Management of the host' }],
        hyperv: [{ cmd: 'Get-WinEvent -LogName Microsoft-Windows-Hyper-V-VMMS-Admin -MaxEvents 50', ps: true }, { cmd: 'Get-WinEvent -LogName Microsoft-Windows-Hyper-V-Worker-Admin -MaxEvents 50', ps: true, note: 'Events of the machines' }],
      },
      {
        title: 'Restart the management when it hangs. Machines keep running',
        proxmox: [{ cmd: 'systemctl restart pvedaemon pveproxy pvestatd' }],
        esxi: [{ cmd: '/etc/init.d/hostd restart' }, { cmd: '/etc/init.d/vpxa restart', note: 'Connection to vCenter' }],
        hyperv: [{ cmd: 'Restart-Service vmms', ps: true, admin: true }],
      },
    ],
  },
  {
    id: 'backup',
    title: 'Backup, export and updates',
    tasks: [
      {
        title: 'Back up or export a machine',
        proxmox: [{ cmd: 'vzdump {id} --mode snapshot --compress zstd --storage <storage>' }],
        esxi: [{ cmd: 'ovftool vi://root@{host}/<machine> <folder>', note: 'Runs on your computer. The machine has to be off' }],
        hyperv: [{ cmd: 'Export-VM -Name "{vm}" -Path "D:\\Export"', ps: true }],
      },
      {
        title: 'Restore as a new machine',
        proxmox: [{ cmd: 'qmrestore <backup-file> <new-id> --storage <storage> --unique', note: '--unique gives it a new MAC address' }],
        esxi: [{ cmd: 'ovftool -ds=<datastore> -n=<new-name> <file>.ovf vi://root@{host}' }],
        hyperv: [{ cmd: 'Import-VM -Path "<file>.vmcx" -Copy -GenerateNewId', ps: true }],
      },
      {
        title: 'Save the settings of the host',
        proxmox: [{ cmd: 'tar czf /root/pve-config.tar.gz /etc/pve /etc/network/interfaces /etc/hosts', note: 'Contains secrets. Store it safely, away from the host' }],
        esxi: [{ cmd: 'vim-cmd hostsvc/firmware/sync_config' }, { cmd: 'vim-cmd hostsvc/firmware/backup_config', note: 'Prints a link to the file. Replace * with the name of the host' }],
      },
      {
        title: 'Install updates',
        proxmox: [{ cmd: 'apt update && apt full-upgrade', note: 'Not "apt upgrade". That can leave Proxmox half updated' }],
        esxi: [{ cmd: 'esxcli software sources profile list -d /vmfs/volumes/<datastore>/<depot>.zip' }, { cmd: 'esxcli software profile update -p <profile> -d /vmfs/volumes/<datastore>/<depot>.zip', note: 'In maintenance mode, then restart' }],
        hyperv: [{ cmd: 'Get-HotFix | Sort-Object InstalledOn', ps: true }, { cmd: 'Invoke-CauRun -ClusterName <cluster>', ps: true, admin: true, note: 'Updates the cluster host by host' }],
      },
    ],
  },
];

/** From VMware to Proxmox, in order. */
export const MIGRATION: { title: string; text: string; cmds?: Cmd[] }[] = [
  { title: 'Have a way back', text: 'Make a backup and test a restore. Keep the old machine switched off, not deleted, until the new one has run for some days.' },
  { title: 'Write down the network settings', text: 'The network card gets a new name, so a fixed address inside the machine is lost. Note address, gateway and DNS. On Windows, remove the fixed address before the move, or it complains later that the address is already in use. Keep the MAC address if DHCP or a license depends on it.' },
  { title: 'Prepare the machine while it still runs on VMware', text: 'Uninstall VMware Tools now, it often fails later. Remove all snapshots, because they slow the import down. On Windows, suspend BitLocker and have the recovery key ready: the content of a virtual TPM cannot be moved.' },
  {
    title: 'Import it',
    text: 'Easiest in the web interface: Datacenter, Storage, Add, ESXi. The machines of that host then appear there, with a button to import them. Connect to the ESXi host, not to vCenter, because that is much faster. By hand it works with an exported file:',
    cmds: [{ cmd: 'qm importovf {id} <file>.ovf <storage>', note: 'Creates the machine' }, { cmd: 'qm disk import {id} <disk>.vmdk <storage>', note: 'Only adds a disk to an existing machine' }],
  },
  {
    title: 'Windows: get the drivers in before changing the disk',
    text: 'Start with a SATA disk first. Install the VirtIO drivers from the ISO, add a small second disk of the type SCSI so that Windows loads the driver, then switch the boot disk to SCSI.',
    cmds: [{ cmd: 'qm set {id} --scsihw virtio-scsi-single' }, { cmd: 'qm set {id} --boot order=scsi0' }],
  },
  { title: 'Linux: it usually starts right away', text: 'If it does not find its disk, rebuild the start image in rescue mode. Then correct the name of the network card.', cmds: [{ cmd: 'update-initramfs -u -k all', note: 'Debian and Ubuntu, inside the machine' }] },
  { title: 'Finish', text: 'Install the guest agent inside the machine and turn it on here. Check the address, time, applications and the first backup.', cmds: [{ cmd: 'qm set {id} --agent enabled=1' }, { cmd: 'qm agent {id} ping', note: 'No output means that it works' }] },
];
