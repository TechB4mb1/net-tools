import { useMemo } from 'react';
import { Step } from '../components/builder';
import { Checkbox, CodeBlock, ErrorText, Field, Notice, Select, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { buildHostNet, HYPERVISORS, NIC_EXAMPLE, type CodePart, type Hypervisor, type SwitchSetup } from '../lib/virtnet';

const VLANS = `10 USERS
20 SERVERS
99 ADMIN`;

const Parts = ({ list }: { list: CodePart[] }) => (
  <>
    {list.map((p) => (
      <section key={p.title} className="base-part">
        <h3>{p.title}</h3>
        {p.text && <p>{p.text}</p>}
        <CodeBlock code={p.code} />
      </section>
    ))}
  </>
);

export default function VirtualNetwork() {
  const [hvRaw, setHv] = useQueryState('on', 'proxmox');
  const hypervisor = HYPERVISORS.find((h) => h.value === hvRaw)?.value ?? 'proxmox';
  const [host, setHost] = useQueryState('host', 'hv-01');
  const [nics, setNics] = useQueryState('nics', NIC_EXAMPLE[hypervisor]);
  const [lacp, setLacp] = useQueryState('lacp', '1');
  const [setupRaw, setSetup] = useQueryState('setup', 'one');
  const setup: SwitchSetup = setupRaw === 'mlag' || setupRaw === 'two' ? setupRaw : 'one';
  const [portsA, setPortsA] = useQueryState('a', '1:1,2:1');
  const [portsB, setPortsB] = useQueryState('b', '');
  const [mlagId, setMlagId] = useQueryState('mlag', '');
  const [mgmtVlan, setMgmtVlan] = useQueryState('mgmt', '99');
  const [native, setNative] = useQueryState('native', '0');
  const [address, setAddress] = useQueryState('address', '10.0.99.21/24');
  const [gateway, setGateway] = useQueryState('gw', '10.0.99.1');
  const [vlans, setVlans] = useQueryState('vlans', VLANS);
  const [jumbo, setJumbo] = useQueryState('jumbo', '0');

  const result = useMemo(() => {
    try {
      return { ok: buildHostNet({ hypervisor, host, nics, lacp: lacp === '1', setup, portsA, portsB, mlagId, mgmtVlan, mgmtNative: native === '1', address, gateway, vlans, jumbo: jumbo === '1' }) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [hypervisor, host, nics, lacp, setup, portsA, portsB, mlagId, mgmtVlan, native, address, gateway, vlans, jumbo]);

  const choose = (next: Hypervisor) => {
    setHv(next);
    // Swap the example names along, but never touch the user's own.
    if (nics === NIC_EXAMPLE[hypervisor]) setNics(NIC_EXAMPLE[next]);
  };
  const chooseSetup = (next: string) => {
    setSetup(next);
    if (next === 'two') setLacp('0');
    if (next !== 'one' && portsA === '1:1,2:1' && !portsB) {
      setPortsA('1:1');
      setPortsB('1:1');
    } else if (next === 'one' && portsA === '1:1' && portsB === '1:1') {
      setPortsA('1:1,2:1');
      setPortsB('');
    }
  };

  return (
    <>
      <ToolHeader title="Virtual network">
        The network of a virtualization host and the switch ports it is plugged into, built from the same input. Most problems here come from two sides that do not match.
      </ToolHeader>
      <Step n={1} title="The host">
        <div className="row">
          <Select label="System" value={hypervisor} onChange={choose} options={HYPERVISORS} />
          <Field label="Name" value={host} onChange={setHost} />
          <Field label="Network cards" value={nics} onChange={setNics} placeholder={NIC_EXAMPLE[hypervisor]} hint="Separated by commas" />
        </div>
        <div className="row">
          <Field label="Address of the host" value={address} onChange={setAddress} placeholder="10.0.99.21/24" />
          <Field label="Gateway" value={gateway} onChange={setGateway} placeholder="10.0.99.1" />
          <Field label="Management VLAN" value={mgmtVlan} onChange={(v) => setMgmtVlan(v.replace(/\D/g, ''))} placeholder="99" />
        </div>
        <Checkbox label="The management VLAN is untagged on the switch. Easier for the installation, because the host needs no VLAN setting" checked={native === '1'} onChange={(v) => setNative(v ? '1' : '0')} />
      </Step>
      <Step n={2} title="The switches (ExtremeXOS)">
        <div className="row">
          <Select
            label="Connected to"
            value={setup as string}
            onChange={chooseSetup}
            options={[
              { value: 'one', label: 'One switch or one stack' },
              { value: 'mlag', label: 'Two switches as an MLAG pair' },
              { value: 'two', label: 'Two separate switches' },
            ]}
          />
          <Field label={setup === 'one' ? 'Switch ports' : 'Port on the first switch'} value={portsA} onChange={setPortsA} placeholder="1:1,2:1" />
          {setup !== 'one' && <Field label="Port on the second switch" value={portsB} onChange={setPortsB} placeholder="1:1" />}
          {setup === 'mlag' && hypervisor === 'proxmox' && lacp === '1' && <Field label="MLAG ID" value={mlagId} onChange={(v) => setMlagId(v.replace(/\D/g, ''))} placeholder="1" />}
        </div>
        {hypervisor === 'proxmox' ? (
          <Checkbox label="Use LACP, so that both links carry traffic" checked={lacp === '1'} onChange={(v) => setLacp(v ? '1' : '0')} />
        ) : (
          <p className="hint">{hypervisor === 'esxi' ? 'The standard switch of ESXi' : 'Embedded teaming'} does not support LACP, so the switch ports stay single ports.</p>
        )}
      </Step>
      <Step n={3} title="VLANs for the machines">
        <TextArea label="One VLAN per line: ID and name" value={vlans} onChange={setVlans} rows={4} />
        <Checkbox label="Large frames (MTU 9000), for storage networks" checked={jumbo === '1'} onChange={(v) => setJumbo(v ? '1' : '0')} />
      </Step>
      {result.error && <ErrorText>{result.error}</ErrorText>}
      {result.ok && (
        <>
          {result.ok.notes.map((n) => (
              <Notice key={n} tone={/but you entered|not in the subnet|takes the host offline/.test(n) ? 'warn' : 'info'}>
                {n}
              </Notice>
            ))}
          <Step n={4} title="On the switch">
            <Parts list={result.ok.switches} />
            <p className="hint">If a VLAN exists already, leave out its first line. The VLANs also have to be on the uplinks of the switch.</p>
          </Step>
          <Step n={5} title="On the host">
            <Parts list={result.ok.host} />
          </Step>
          <Step n={6} title="Check both sides">
            <div className="split">
              <div>
                <h3>Host</h3>
                <CodeBlock code={result.ok.check} />
              </div>
              <div>
                <h3>Switch</h3>
                <CodeBlock code={`show ports ${portsA.replace(/\s/g, '')} no-refresh\nshow vlan ports ${portsA.replace(/\s/g, '')} detail${hypervisor === 'proxmox' && lacp === '1' ? '\nshow sharing\nshow lacp' : ''}`} />
              </div>
            </div>
            <p>Then unplug one cable and watch a ping to a machine. It may lose a packet or two, not more.</p>
          </Step>
        </>
      )}
    </>
  );
}
