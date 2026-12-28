import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CodeBlock, Field, Notice, Select, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { undeclaredVlans, VENDORS, type Vendor } from '../lib/configgen';
import {
  applySteps,
  blankPort,
  blankRoute,
  blankVlan,
  checkConfig,
  explainCode,
  PORT_EXAMPLE,
  portRows,
  portText,
  routeRows,
  routeText,
  toggleVlan,
  vlanRows,
  vlansIn,
  vlanText,
  type PortRow,
  type RouteRow,
  type RowNote,
  type VlanRow,
} from '../lib/configrows';

const VLANS = `10 USERS 10.0.10.1/24
20 VOICE 10.0.20.1/24
99 ADMIN 10.0.99.1/24 2001:db8:99::1/64`;

const examplePorts = (a: string, b: string, uplink: string) => `${a} access 10 Desk 101
${b} access 20 Phone 101
${uplink} trunk 10,20,99 native 99 Uplink to core`;

/** The example uses each platform's own port names. */
const PORTS: Record<Vendor, string> = {
  exos: examplePorts('1:1', '1:2', '1:48'),
  'cisco-ios': examplePorts('Gi1/0/1', 'Gi1/0/2', 'Gi1/0/48'),
  junos: examplePorts('ge-0/0/0', 'ge-0/0/1', 'ge-0/0/47'),
  routeros: examplePorts('ether1', 'ether2', 'sfp-sfpplus1'),
};

const ROUTES = `0.0.0.0/0 10.0.99.254
::/0 2001:db8:99::fe`;

const PORT_HINT: Record<Vendor, string> = {
  exos: 'Ports are written 1 on a single switch and 1:1 on a stack. One row can cover several, such as 1:1-12 or 1:1,1:5.',
  'cisco-ios': 'Ports are written like Gi1/0/1. Use one row per port.',
  junos: 'Ports are written like ge-0/0/0. Use one row per port.',
  routeros: 'Ports are written like ether1. Use one row per port.',
};

interface Rows<T> {
  text: string;
  rows: T[];
  setText: (text: string) => void;
  setRows: (rows: T[]) => void;
}

/** Rows and their text form, which is also what the URL holds. Typing in a field never reformats the other rows. */
function useRows<T>(key: string, initial: string, parse: (text: string) => T[], format: (rows: T[]) => string): Rows<T> {
  const [text, setTextState] = useQueryState(key, initial);
  const [rows, setRowsState] = useState(() => parse(text));
  return {
    text,
    rows,
    setText: (t) => {
      setTextState(t);
      setRowsState(parse(t));
    },
    setRows: (next) => {
      setRowsState(next);
      setTextState(format(next));
    },
  };
}

function Step({ n, title, badge, children }: { n: number; title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="step-head">
        <span className="step-num" aria-hidden>
          {n}
        </span>
        <h2>{title}</h2>
        {badge}
      </div>
      {children}
    </section>
  );
}

function StepBadge({ notes, noun }: { notes: RowNote[][]; noun: string }) {
  if (!notes.length) return <span className="tag">none</span>;
  const open = notes.filter((n) => n.some((x) => x.tone !== 'ok')).length;
  return open ? <span className="badge">{open} to check</span> : <span className="badge badge-ok">{`${notes.length} ${noun}${notes.length === 1 ? '' : 's'}`}</span>;
}

interface RowListProps<T> {
  list: Rows<T>;
  blank: T;
  noun: string;
  notes: RowNote[][];
  /** Extra buttons next to "Add". */
  extra?: ReactNode;
  textLabel: string;
  textHint: ReactNode;
  children: (row: T, update: (patch: Partial<T>) => void, focus: boolean) => ReactNode;
}

function RowList<T>({ list, blank, noun, notes, extra, textLabel, textHint, children }: RowListProps<T>) {
  const { rows, setRows } = list;
  // Focus the first field of a row that was just added, once.
  const [added, setAdded] = useState(-1);
  useEffect(() => setAdded(-1), [added]);
  const add = () => {
    setAdded(rows.length);
    setRows([...rows, blank]);
  };
  return (
    <>
      {rows.map((row, i) => (
        <div
          key={i}
          className="layer build-row"
          role="group"
          aria-label={`${noun} ${i + 1}`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) add();
          }}
        >
          <div className="build-fields">
            {children(row, (patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))), i === added)}
            <button type="button" className="icon build-remove" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove ${noun} ${i + 1}`} title={`Remove ${noun}`}>
              ✕
            </button>
          </div>
          {notes[i]?.map((n, j) => (
            <p key={j} className={`build-note note-${n.tone}`}>
              {n.text}
            </p>
          ))}
        </div>
      ))}
      <div className="actions build-actions">
        <button type="button" className="primary" onClick={add}>
          + Add {noun}
        </button>
        {extra}
        {rows.length > 0 && (
          <button type="button" className="link" onClick={() => setRows([])}>
            Clear all
          </button>
        )}
      </div>
      <details className="more">
        <summary>Edit as text</summary>
        <TextArea label={textLabel} value={list.text} onChange={list.setText} rows={6} hint={textHint} />
      </details>
    </>
  );
}

export default function ConfigGen() {
  const [vendorRaw, setVendorRaw] = useQueryState('vendor', 'exos');
  const vendor = VENDORS.find((v) => v.id === vendorRaw)?.id ?? 'exos';
  const vlans = useRows<VlanRow>('vlans', VLANS, vlanRows, vlanText);
  const ports = useRows<PortRow>('ports', PORTS[vendor], portRows, portText);
  const routes = useRows<RouteRow>('routes', ROUTES, routeRows, routeText);
  const [bridge, setBridge] = useQueryState('bridge', 'bridge1');

  const setVendor = (next: Vendor) => {
    setVendorRaw(next);
    // Swap the example ports along, but never touch the user's own input.
    if (ports.text === PORTS[vendor]) ports.setText(PORTS[next]);
  };
  const fill = (v: string, p: string, r: string) => {
    vlans.setText(v);
    ports.setText(p);
    routes.setText(r);
  };

  const r = useMemo(
    () => checkConfig(vendor, { vlans: vlans.rows, ports: ports.rows, routes: routes.rows, bridge }),
    [vendor, vlans.rows, ports.rows, routes.rows, bridge],
  );
  const undeclared = undeclaredVlans(r.spec);
  const skipped = [...r.vlans, ...r.ports, ...r.routes].filter((n) => n.some((x) => x.tone === 'todo' || x.tone === 'error')).length;
  const isEmpty = !vlans.rows.length && !ports.rows.length && !routes.rows.length;
  const isExample = vlans.text === VLANS && ports.text === PORTS[vendor] && routes.text === ROUTES;

  const known = [...new Map(r.spec.vlans.map((v) => [v.id, v])).values()].sort((a, b) => a.id - b.id);
  const options = (current: string, none: string) => [
    { value: '', label: none },
    ...known.map((v) => ({ value: String(v.id), label: v.name ? `${v.id} ${v.name}` : String(v.id) })),
    ...(current && !known.some((v) => String(v.id) === current) ? [{ value: current, label: `${current} (not in step 2)` }] : []),
  ];

  const steps = applySteps(vendor, r.spec);

  return (
    <>
      <ToolHeader title="Config snippet generator">
        Fill in the steps from top to bottom. Each row tells you what it does and what is missing, and the configuration in step 5 follows along.
      </ToolHeader>

      <Step n={1} title="Choose the device">
        <p className="step-why">Commands and port names depend on the platform.</p>
        <div className="row">
          <Select label="Platform" value={vendor} onChange={setVendor} options={VENDORS.map((v) => ({ value: v.id, label: v.label }))} />
          {vendor === 'routeros' && <Field label="Bridge" value={bridge} onChange={setBridge} width="12rem" />}
        </div>
        {isEmpty ? (
          <p className="build-start">
            Nothing filled in yet.{' '}
            <button type="button" className="link" onClick={() => fill(VLANS, PORTS[vendor], ROUTES)}>
              Load the example
            </button>
          </p>
        ) : (
          <p className="build-start">
            {isExample ? 'The fields below hold an example: users, phones and an uplink. Change it, or ' : 'Want to begin again? '}
            <button type="button" className="link" onClick={() => fill('', '', '')}>
              {isExample ? 'start empty' : 'Start empty'}
            </button>
          </p>
        )}
      </Step>

      <Step n={2} title="Define the VLANs" badge={<StepBadge notes={r.vlans} noun="VLAN" />}>
        <p className="step-why">
          A VLAN is a separate network on the same switch. Give each one an ID and a short name. Fill in a gateway only if <strong>this device</strong> routes for the VLAN. If a router or
          firewall does that, leave it empty.
        </p>
        <RowList
          list={vlans}
          blank={blankVlan}
          noun="VLAN"
          notes={r.vlans}
          textLabel="One VLAN per line: ID, name, gateway addresses"
          textHint={'"10 USERS 10.0.10.1/24" or just "30 GUEST".'}
        >
          {(row, update, focus) => (
            <>
              <Field label="ID" value={row.id} onChange={(id) => update({ id: id.replace(/\D/g, '') })} placeholder="10" width="5rem" autoFocus={focus} />
              <Field label="Name" value={row.name} onChange={(name) => update({ name: name.replace(/[\s/:]/g, '_') })} placeholder="USERS" />
              <Field label="IPv4 gateway (optional)" value={row.v4} onChange={(v4) => update({ v4 })} placeholder="10.0.10.1/24" />
              <Field label="IPv6 gateway (optional)" value={row.v6} onChange={(v6) => update({ v6 })} placeholder="2001:db8:10::1/64" />
            </>
          )}
        </RowList>
      </Step>

      <Step n={3} title="Assign the ports" badge={<StepBadge notes={r.ports} noun="port" />}>
        <ul className="look-for">
          <li>
            <strong>Access</strong> is for one end device, such as a PC, printer or camera. The port is in one VLAN.
          </li>
          <li>
            <strong>Trunk</strong> is for another switch, a router, a firewall or a Wi-Fi access point. The port carries several VLANs, each tagged with its ID. Both ends need the same settings.
          </li>
          <li>{PORT_HINT[vendor]}</li>
        </ul>
        <RowList
          list={ports}
          blank={blankPort}
          noun="port"
          notes={r.ports}
          textLabel="One port per line: port, access or trunk, VLANs, description"
          textHint={`"${PORT_EXAMPLE[vendor]} access 10 Desk 101" or "${PORT_EXAMPLE[vendor]} trunk 10,20 native 99 Uplink".`}
        >
          {(row, update, focus) => (
            <>
              <Field label="Port" value={row.iface} onChange={(iface) => update({ iface })} placeholder={PORT_EXAMPLE[vendor]} autoFocus={focus} />
              <Select
                label="Type"
                value={row.mode}
                onChange={(mode) => update(mode === 'access' ? { mode, native: '', vlans: String(vlansIn(row.vlans)[0] ?? '') } : { mode })}
                options={[
                  { value: 'access', label: 'Access' },
                  { value: 'trunk', label: 'Trunk' },
                ]}
              />
              {row.mode === 'access' ? (
                <Select label="VLAN" value={row.vlans} onChange={(v) => update({ vlans: v })} options={options(row.vlans, 'Choose…')} />
              ) : (
                <>
                  <div className="build-vlans">
                    <Field label="VLANs on the trunk" value={row.vlans} onChange={(v) => update({ vlans: v })} placeholder="10,20" />
                    {known.length > 0 && (
                      <div className="topic-chips">
                        {known.map((v) => {
                          const on = vlansIn(row.vlans).includes(v.id);
                          return (
                            <button key={v.id} type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => update({ vlans: toggleVlan(row.vlans, v.id) })}>
                              {v.name || `VLAN ${v.id}`}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <Select label="Untagged (native) VLAN" value={row.native} onChange={(native) => update({ native })} options={options(row.native, 'None')} />
                </>
              )}
              <Field label="Description (optional)" value={row.description} onChange={(description) => update({ description })} placeholder="Desk 101" mono={false} />
            </>
          )}
        </RowList>
        {undeclared.length > 0 && (
          <Notice>
            {undeclared.length === 1 ? 'VLAN' : 'VLANs'} {undeclared.join(', ')} {undeclared.length === 1 ? 'is' : 'are'} used here but not in step 2, so{' '}
            {undeclared.length === 1 ? 'it is' : 'they are'} created without a name.{' '}
            {undeclared.length <= 20 && (
              <button type="button" className="link" onClick={() => vlans.setRows([...vlans.rows, ...undeclared.map((id) => ({ ...blankVlan, id: String(id) }))])}>
                Add to step 2
              </button>
            )}
          </Notice>
        )}
      </Step>

      <Step n={4} title="Add static routes" badge={<StepBadge notes={r.routes} noun="route" />}>
        <p className="step-why">
          Only needed if this device routes. The device already knows the subnets from step 2. For everything else, a default route points to the next router or firewall. On a switch without
          gateways, one default route lets you manage it from other networks.
        </p>
        <RowList
          list={routes}
          blank={blankRoute}
          noun="route"
          notes={r.routes}
          extra={
            !routes.rows.some((x) => x.prefix.trim() === '0.0.0.0/0') && (
              <button type="button" onClick={() => routes.setRows([...routes.rows, { ...blankRoute, prefix: '0.0.0.0/0' }])}>
                + Default route
              </button>
            )
          }
          textLabel="One route per line: destination and next hop"
          textHint={'"0.0.0.0/0 10.0.99.254" is a default route.'}
        >
          {(row, update, focus) => (
            <>
              <Field label="Destination" value={row.prefix} onChange={(prefix) => update({ prefix })} placeholder="172.16.0.0/12" autoFocus={focus} />
              <Field label="Next hop" value={row.nextHop} onChange={(nextHop) => update({ nextHop })} placeholder="10.0.99.254" />
            </>
          )}
        </RowList>
      </Step>

      <Step n={5} title="Review the configuration">
        {skipped > 0 && (
          <Notice tone="warn">
            {skipped} {skipped === 1 ? 'row is' : 'rows are'} unfinished or invalid and not included.
          </Notice>
        )}
        <CodeBlock code={r.code} empty="Add a VLAN, port or route to see its configuration." />
        {r.code && (
          <details className="more build-explain">
            <summary>What do these commands do?</summary>
            <dl className="build-meanings">
              {explainCode(vendor, r.code).map((x) => (
                <div key={x.command}>
                  <dt>
                    <code>{x.command}</code>
                  </dt>
                  <dd>{x.text}</dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </Step>

      {r.code && (
        <Step n={6} title="Put it on the device">
          <ol className="build-apply">
            {steps.map((s) => (
              <li key={s.title}>
                <strong>{s.title}.</strong> {s.text}
                {s.code && <CodeBlock code={s.code} />}
              </li>
            ))}
          </ol>
        </Step>
      )}
    </>
  );
}
