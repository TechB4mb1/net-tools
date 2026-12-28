import { describe, expect, it } from 'vitest';
import { buildHostNet, type HostNet } from './virtnet';

const base: HostNet = {
  hypervisor: 'proxmox', host: 'pve 1', nics: 'eno1, eno2', lacp: true, setup: 'one', portsA: '1:1,2:1', portsB: '', mlagId: '',
  mgmtVlan: '99', mgmtNative: false, address: '10.0.99.21/24', gateway: '10.0.99.1', vlans: '10 USERS\n20 SERVERS\n99 ADMIN', jumbo: false,
};
const run = (over: Partial<HostNet> = {}) => buildHostNet({ ...base, ...over });
const hostCode = (over: Partial<HostNet> = {}) => run(over).host.map((p) => p.code).join('\n');

describe('virtual network', () => {
  it('matches LACP on Proxmox with a group on the switch', () => {
    const code = hostCode();
    expect(code).toContain('bond-mode 802.3ad\n    bond-lacp-rate fast');
    expect(code).toContain('auto vmbr0.99\niface vmbr0.99 inet static\n    address 10.0.99.21/24');
    expect(code).toContain('bridge-vids 10 20 99');
    expect(run().switches[0].code.split('\n')).toEqual([
      'create vlan USERS tag 10', 'create vlan SERVERS tag 20', 'create vlan ADMIN tag 99',
      'configure vlan Default delete ports 1:1,2:1',
      'enable sharing 1:1 grouping 1:1,2:1 algorithm address-based L3_L4 lacp', 'configure sharing 1:1 lacp timeout short',
      'configure vlan USERS add ports 1:1 tagged', 'configure vlan SERVERS add ports 1:1 tagged', 'configure vlan ADMIN add ports 1:1 tagged',
      'configure ports 1:1 description-string pve_1',
    ]);
  });
  it('never groups ports for hosts without LACP', () => {
    for (const over of [{ lacp: false }, { hypervisor: 'esxi', nics: 'vmnic0,vmnic1' }, { hypervisor: 'hyperv', nics: 'NIC1,NIC2' }] as Partial<HostNet>[]) {
      const { code } = run(over).switches[0];
      expect(code).not.toContain('sharing');
      expect(code).toContain('configure vlan USERS add ports 1:1,2:1 tagged');
    }
    expect(hostCode({ lacp: false })).toContain('active-backup');
    expect(hostCode({ lacp: false })).not.toContain('lacp-rate');
    expect(() => run({ setup: 'two', portsA: '1', portsB: '1' })).toThrow('LACP needs');
  });
  it('handles an untagged management network', () => {
    const over = { mgmtNative: true };
    expect(hostCode(over)).toContain('iface vmbr0 inet static\n    address 10.0.99.21/24');
    expect(hostCode(over)).toContain('bridge-vids 10 20\n');
    expect(run(over).switches[0].code).toContain('configure vlan ADMIN add ports 1:1 untagged');
    expect(hostCode({ ...over, hypervisor: 'esxi' })).toContain('"Management Network" --vlan-id=0');
    expect(hostCode({ ...over, hypervisor: 'hyperv' })).not.toContain('-VlanId 99');
  });
  it('builds both sides of an MLAG pair', () => {
    const { switches } = run({ setup: 'mlag', portsA: '5', portsB: '6', mlagId: '7' });
    expect(switches.map((s) => s.code.split('\n').at(-1))).toEqual(['enable mlag port 5 peer <peer> id 7', 'enable mlag port 6 peer <peer> id 7']);
    expect(switches[1].code).toContain('enable sharing 6 grouping 6 ');
  });
  it('sets the same VLANs on every hypervisor', () => {
    const esxi = hostCode({ hypervisor: 'esxi', nics: 'vmnic0,vmnic1' });
    expect(esxi).toContain('portgroup set --portgroup-name="USERS" --vlan-id=10');
    expect(esxi).toContain('--uplink-name=vmnic1');
    expect(esxi).not.toContain('--uplink-name=vmnic0');
    expect(hostCode({ hypervisor: 'hyperv', nics: 'NIC 1,NIC 2' })).toContain('-NetAdapterName "NIC 1","NIC 2" -EnableEmbeddedTeaming $true');
  });
  it('points out mistakes', () => {
    expect(run({ nics: 'eno1' }).notes.join()).toMatch(/one network card.*2 switch ports/);
    expect(run({ gateway: '10.0.1.1' }).notes[0]).toContain('gateway');
    expect(() => run({ mgmtVlan: '' })).toThrow('Management VLAN');
    expect(() => run({ nics: 'a"; rm', hypervisor: 'hyperv' })).toThrow('not allowed');
    expect(() => run({ portsA: 'Gi1/0/1' })).toThrow('Switch ports');
  });
});
