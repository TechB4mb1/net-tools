import { useMemo } from 'react';
import { RowList, Step, StepBadge, useTable } from '../components/builder';
import { NumField, useNum } from '../components/number';
import { CodeBlock, ErrorText, Field, Notice, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import type { RowNote } from '../lib/configrows';
import { blankMlag, buildPair, parseLink, parseVlans, type MlagRow } from '../lib/mlag';

const VLANS = `10 USERS
20 VOICE
99 ADMIN`;
const LINKS = `Access switch 1 | 1:1 | 1:1 | 10,20,99
Server 1 | 1:2 | 1:2 | 10 | 99`;

export default function MlagPair() {
  const [nameA, setNameA] = useQueryState('a', 'core-1');
  const [nameB, setNameB] = useQueryState('b', 'core-2');
  const [iscA, setIscA] = useQueryState('isca', '1:47,1:48');
  const [iscB, setIscB] = useQueryState('iscb', '1:47,1:48');
  const iscVlan = useNum('iscvlan', 4000, { min: 2, max: 4094, whole: true });
  const [net, setNet] = useQueryState('net', '10.255.255.0/30');
  const [mac, setMac] = useQueryState('mac', '02:00:00:00:00:01');
  const [vlanText, setVlanText] = useQueryState('vlans', VLANS);
  const links = useTable<MlagRow>('links', LINKS, blankMlag);

  const checks = links.rows.map(parseLink);
  const notes = checks.map((c, i): RowNote[] =>
    c.link
      ? [{ tone: 'ok', text: `MLAG ID ${checks.slice(0, i + 1).filter((x) => x.link).length}. The other device joins its two cables with LACP.` }]
      : [{ tone: c.todo ? 'todo' : 'error', text: c.error! }],
  );
  const result = useMemo(() => {
    try {
      const vlans = parseVlans(vlanText);
      return { pair: buildPair({ nameA, nameB, iscPortsA: iscA, iscPortsB: iscB, iscVlan: iscVlan.value, iscNet: net, lacpMac: mac }, vlans, links.rows.map(parseLink).flatMap((c) => (c.link ? [c.link] : []))) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [nameA, nameB, iscA, iscB, iscVlan.value, net, mac, vlanText, links.rows]);

  return (
    <>
      <ToolHeader title="MLAG pair">
        Two ExtremeXOS switches that look like one to servers and access switches. Each device connects to both, so one switch can fail or restart without an outage. This builds the matching configuration for both.
      </ToolHeader>
      <Step n={1} title="The two switches">
        <p className="step-why">
          They are connected directly by a link called ISC. It carries all VLANs and the coordination between the two. Both need the same EXOS version.
        </p>
        <div className="row">
          <Field label="First switch" value={nameA} onChange={setNameA} />
          <Field label="Ports to the second" value={iscA} onChange={setIscA} placeholder="1:47,1:48" />
        </div>
        <div className="row">
          <Field label="Second switch" value={nameB} onChange={setNameB} />
          <Field label="Ports to the first" value={iscB} onChange={setIscB} placeholder="1:47,1:48" />
        </div>
        <details className="more">
          <summary>Internal settings of the link</summary>
          <div className="row">
            <NumField label="VLAN ID" state={iscVlan} hint="Not used anywhere else" />
            <Field label="Network" value={net} onChange={setNet} hint="Only these two switches use it" />
            <Field label="Shared LACP address" value={mac} onChange={setMac} hint="A different one for each pair" />
          </div>
        </details>
      </Step>
      <Step n={2} title="VLANs">
        <TextArea label="One VLAN per line: ID and name" value={vlanText} onChange={setVlanText} rows={4} />
      </Step>
      <Step n={3} title="Devices connected to both switches" badge={<StepBadge notes={notes} noun="device" />}>
        <RowList
          list={links}
          blank={blankMlag}
          noun="device"
          notes={notes}
          textLabel="One device per line: name | port on first | port on second | tagged VLANs | untagged VLAN"
          textHint={'"Server 1 | 1:2 | 1:2 | 10,20 | 99".'}
        >
          {(row, update, focus) => (
            <>
              <Field label="Device" value={row.name} onChange={(name) => update({ name })} placeholder="Server 1" autoFocus={focus} mono={false} />
              <Field label={`Port on ${nameA || 'the first'}`} value={row.portsA} onChange={(portsA) => update({ portsA })} placeholder="1:2" />
              <Field label={`Port on ${nameB || 'the second'}`} value={row.portsB} onChange={(portsB) => update({ portsB })} placeholder="1:2" />
              <Field label="Tagged VLANs" value={row.vlans} onChange={(vlans) => update({ vlans })} placeholder="10,20" />
              <Field label="Untagged VLAN" value={row.native} onChange={(native) => update({ native: native.replace(/\D/g, '') })} placeholder="none" />
            </>
          )}
        </RowList>
      </Step>
      <Step n={4} title="Configuration">
        {result.error && <ErrorText>{result.error}</ErrorText>}
        {result.pair && (
          <>
            {result.pair.problems.map((p) => (
              <Notice key={p} tone="warn">
                {p}
              </Notice>
            ))}
            <div className="split">
              <div>
                <h3>{nameA}</h3>
                <CodeBlock code={result.pair.a} />
              </div>
              <div>
                <h3>{nameB}</h3>
                <CodeBlock code={result.pair.b} />
              </div>
            </div>
          </>
        )}
      </Step>
      <Step n={5} title="Put it into service">
        <ol className="build-apply">
          <li>
            <strong>Connect only the link between the switches.</strong> Configure both sides, then check that the partner is up.
            <CodeBlock code={'show mlag peer\nshow sharing'} />
          </li>
          <li>
            <strong>Connect the devices.</strong> Set up LACP on the device first. Without it, the two cables form a loop.
            <CodeBlock code={'show mlag ports\nshow lacp'} />
          </li>
          <li>
            <strong>Test a failure.</strong> Unplug one cable of a device, then restart one switch, and watch a ping.
          </li>
          <li>
            <strong>Save on both.</strong>
            <CodeBlock code="save configuration" />
          </li>
        </ol>
        <p className="hint">From now on, every new VLAN has to go on both switches and on the link between them. The config check finds a VLAN that is missing there.</p>
      </Step>
    </>
  );
}
