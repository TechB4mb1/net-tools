import { RowList, Step, StepBadge, useTable } from '../components/builder';
import { CodeBlock, Field, Notice, Select, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import type { RowNote } from '../lib/configrows';
import { formatPrefix } from '../lib/prefix';
import { allowed, blankRule, blankZone, INTERNET, parseRule, parseZone, PROTOCOLS, trafficLists, zoneOverlap, type RuleRow, type ZoneRow } from '../lib/traffic';

const ZONES = `USERS | 10 | 10.0.10.0/24
SERVERS | 20 | 10.0.20.0/24
CAMERAS | 30 | 10.0.30.0/24
ADMIN | 99 | 10.0.99.0/24`;
const RULES = `USERS | SERVERS | tcp | 80,443
USERS | SERVERS | tcp+udp | 53
SERVERS | CAMERAS | tcp | 554
ADMIN | SERVERS | any
ADMIN | CAMERAS | any`;

const SERVICES: [string, string, string][] = [
  ['Web', 'tcp', '80,443'],
  ['DNS', 'tcp+udp', '53'],
  ['Windows files', 'tcp', '445'],
  ['Remote Desktop', 'tcp', '3389'],
  ['SSH', 'tcp', '22'],
  ['Printing', 'tcp', '631,9100'],
  ['Ping', 'icmp', ''],
];

export default function TrafficAcl() {
  const zones = useTable<ZoneRow>('zones', ZONES, blankZone);
  const rules = useTable<RuleRow>('rules', RULES, blankRule);
  const [platformRaw, setPlatform] = useQueryState('platform', 'exos');
  const platform = platformRaw === 'cisco-ios' ? 'cisco-ios' : 'exos';
  const [restRaw, setRest] = useQueryState('rest', 'zones');
  const rest = restRaw === 'all' ? 'all' : 'zones';

  const zoneChecks = zones.rows.map(parseZone);
  const good = zoneChecks.flatMap((z) => (z.value ? [z.value] : []));
  const ruleChecks = rules.rows.map((r) => parseRule(r, good));
  const valid = ruleChecks.flatMap((r) => (r.value ? [r.value] : []));
  const lists = trafficLists(platform, good, valid, { rest });

  const zoneNotes = zoneChecks.map((z): RowNote[] => {
    if (!z.value) return [{ tone: z.todo ? 'todo' : 'error', text: z.error! }];
    const at = good.indexOf(z.value);
    if (good.slice(0, at).some((o) => o.name.toLowerCase() === z.value!.name.toLowerCase())) return [{ tone: 'warn', text: 'This name is used twice.' }];
    const clash = zoneOverlap(good, at);
    return [clash ? { tone: 'warn', text: clash } : { tone: 'ok', text: z.value.networks.map(formatPrefix).join(', ') }];
  });
  const ruleNotes = ruleChecks.map((r): RowNote[] => {
    if (!r.value) return [{ tone: r.todo ? 'todo' : 'error', text: r.error! }];
    if (r.value.to === INTERNET && rest === 'zones') return [{ tone: 'ok', text: 'Not needed: everything outside your zones is allowed already.' }];
    return [{ tone: 'ok', text: `${r.value.from} may start connections to ${r.value.to}. Answers are allowed too.` }];
  });
  const names = good.map((z) => z.name);
  const options = (current: string, extra: string[]) => {
    const list = [...new Set([...names, ...extra])];
    return [{ value: '', label: 'Choose…' }, ...list.map((n) => ({ value: n, label: n })), ...(current && !list.includes(current) ? [{ value: current, label: `${current} (not in step 1)` }] : [])];
  };

  return (
    <>
      <ToolHeader title="Traffic rules">
        Describe which VLAN may talk to which, and get one access list per VLAN. The entries for the answers, for DHCP and for IPv6 are added for you.
      </ToolHeader>
      <Step n={1} title="Your zones" badge={<StepBadge notes={zoneNotes} noun="zone" />}>
        <p className="step-why">One zone is one VLAN that this switch routes. Use the name the VLAN has on the switch.</p>
        <RowList list={zones} blank={blankZone} noun="zone" notes={zoneNotes} textLabel="One zone per line: VLAN name | VLAN ID | subnets" textHint={'"USERS | 10 | 10.0.10.0/24 2001:db8:10::/64".'}>
          {(row, update, focus) => (
            <>
              <Field label="VLAN name" value={row.name} onChange={(name) => update({ name: name.replace(/\s/g, '_') })} placeholder="USERS" autoFocus={focus} />
              <Field label={platform === 'exos' ? 'VLAN ID (optional)' : 'VLAN ID'} value={row.vlan} onChange={(vlan) => update({ vlan: vlan.replace(/\D/g, '') })} placeholder="10" width="8rem" />
              <Field label="Subnets" value={row.networks} onChange={(networks) => update({ networks })} placeholder="10.0.10.0/24" />
            </>
          )}
        </RowList>
      </Step>

      <Step n={2} title="Who may start a connection" badge={<StepBadge notes={ruleNotes} noun="rule" />}>
        <p className="step-why">Write only the direction in which the connection starts. A user opens a page on the server, so the rule goes from users to servers.</p>
        <RowList
          list={rules}
          blank={blankRule}
          noun="rule"
          notes={ruleNotes}
          textLabel="One rule per line: from | to | tcp, udp, tcp+udp, icmp or any | ports"
          textHint={'"USERS | SERVERS | tcp | 80,443".'}
        >
          {(row, update, focus) => (
            <>
              <Select label="From" value={row.from} onChange={(from) => update({ from })} options={options(row.from, [])} />
              <Select label="To" value={row.to} onChange={(to) => update({ to })} options={options(row.to, [INTERNET])} />
              <Select label="Protocol" value={PROTOCOLS.some((p) => p.value === row.protocol) ? row.protocol : 'tcp'} onChange={(protocol) => update({ protocol })} options={PROTOCOLS} />
              {!['icmp', 'any'].includes(row.protocol) && (
                <div className="build-vlans">
                  <Field label="Ports" value={row.ports} onChange={(ports) => update({ ports })} placeholder="80,443" autoFocus={focus} />
                </div>
              )}
              {!row.ports && row.protocol !== 'any' && row.protocol !== 'icmp' && (
                <div className="topic-chips">
                  {SERVICES.map(([label, protocol, ports]) => (
                    <button key={label} type="button" className="chip" onClick={() => update({ protocol, ports })}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </RowList>
      </Step>

      <Step n={3} title="Everything else">
        <div className="row">
          <Select
            label="Traffic without a rule"
            value={rest as string}
            onChange={setRest}
            options={[
              { value: 'zones', label: 'Block between the zones, allow the internet' },
              { value: 'all', label: 'Block everything' },
            ]}
          />
          <Select
            label="Platform"
            value={platform as string}
            onChange={setPlatform}
            options={[
              { value: 'exos', label: 'ExtremeXOS / Switch Engine' },
              { value: 'cisco-ios', label: 'Cisco IOS / IOS-XE' },
            ]}
          />
        </div>
        {names.length > 1 && (
          <div className="table-wrap">
            <table>
              <caption className="table-caption">Rows start the connection, columns receive it.</caption>
              <thead>
                <tr>
                  <th>From</th>
                  {[...names, INTERNET].map((n) => (
                    <th key={n}>{n}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {names.map((from) => (
                  <tr key={from}>
                    <th scope="row">{from}</th>
                    {[...names, INTERNET].map((to) => {
                      const list = allowed(from, to, valid, { rest });
                      return (
                        <td key={to} className={from === to ? 'cell-self' : list.length ? 'cell-yes' : 'cell-no'}>
                          {list.length ? list.join('; ') : 'blocked'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Step>

      <Step n={4} title="Access lists">
        <Notice tone="warn">
          A switch does not remember connections.{' '}
          {platform === 'exos'
            ? 'The entries for answers match on the source port only, so a device that uses this source port on purpose can reach the other zone.'
            : 'For UDP, the entries for answers match on the source port only, so a device that uses this source port on purpose can reach the other zone.'}{' '}
          Use this to limit traffic inside your network, and a firewall where an attack is likely.
        </Notice>
        {lists.map((l, i) => (
          <details key={l.name} className="more list-block" open={i === 0}>
            <summary>
              {l.zone}: {l.entries} entries
            </summary>
            <p className="hint">{platform === 'exos' ? `Content of the policy file ${l.name}.pol` : 'Access list'}</p>
            <CodeBlock code={l.code} />
            <p className="hint">{platform === 'exos' ? 'Create it with the first command and paste the content, then check and apply it' : 'Apply it'}</p>
            <CodeBlock code={l.apply} />
          </details>
        ))}
        {!lists.length && <p className="muted">Add a zone first.</p>}
        <ul>
          <li>Apply the list for your own VLAN last, and keep a console connection ready.</li>
          {platform === 'exos' ? (
            <li>
              EXOS allows one policy per VLAN and direction. Remove it with <code>unconfigure access-list &lt;policy&gt; vlan &lt;vlan&gt; ingress</code>, and see it with <code>show access-list</code>.
            </li>
          ) : (
            <li>
              Remove a list with <code>no ip access-group &lt;name&gt; in</code> on the interface.
            </li>
          )}
          <li>Devices inside one zone still reach each other, because the lists allow it.</li>
          <li>Services that open extra ports, such as FTP or Windows RPC, need their port range as well.</li>
        </ul>
      </Step>
    </>
  );
}
