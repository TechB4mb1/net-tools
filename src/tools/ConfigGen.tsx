import { useMemo } from 'react';
import { RowList, Step, StepBadge, useRows, useTable } from '../components/builder';
import { CodeBlock, Field, Notice, Select, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { undeclaredVlans, VENDORS, type Vendor } from '../lib/configgen';
import {
  applySteps,
  blankLag,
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
  type LagRow,
  type PortRow,
  type RouteRow,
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

const LAG_EXAMPLE: Record<Vendor, string> = { exos: '1:49,1:50', 'cisco-ios': 'Te1/1/1,Te1/1/2', junos: 'xe-0/2/0,xe-0/2/1', routeros: 'sfp-sfpplus1,sfp-sfpplus2' };

const PORT_HINT: Record<Vendor, string> = {
  exos: 'Ports are written 1 on a single switch and 1:1 on a stack. One row can cover several, such as 1:1-12 or 1:1,1:5.',
  'cisco-ios': 'Ports are written like Gi1/0/1. Use one row per port.',
  junos: 'Ports are written like ge-0/0/0. Use one row per port.',
  routeros: 'Ports are written like ether1. Use one row per port.',
};

export default function ConfigGen() {
  const [vendorRaw, setVendorRaw] = useQueryState('vendor', 'exos');
  const vendor = VENDORS.find((v) => v.id === vendorRaw)?.id ?? 'exos';
  const vlans = useRows<VlanRow>('vlans', VLANS, vlanRows, vlanText);
  const lags = useTable<LagRow>('lags', '', blankLag);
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
    lags.setText('');
    ports.setText(p);
    routes.setText(r);
  };

  const r = useMemo(
    () => checkConfig(vendor, { vlans: vlans.rows, lags: lags.rows, ports: ports.rows, routes: routes.rows, bridge }),
    [vendor, vlans.rows, lags.rows, ports.rows, routes.rows, bridge],
  );
  const undeclared = undeclaredVlans(r.spec);
  const skipped = [...r.vlans, ...r.lags, ...r.ports, ...r.routes].filter((n) => n.some((x) => x.tone === 'todo' || x.tone === 'error')).length;
  const isEmpty = !vlans.rows.length && !lags.rows.length && !ports.rows.length && !routes.rows.length;
  const isExample = vlans.text === VLANS && !lags.text && ports.text === PORTS[vendor] && routes.text === ROUTES;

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
        Fill in the steps from top to bottom. Each row tells you what it does and what is missing, and the configuration in step 6 follows along.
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

      <Step n={3} title="Join links to other switches or servers (optional)" badge={<StepBadge notes={r.lags} noun="group" />}>
        <p className="step-why">
          Two or more cables to the same device can act as one link, with more bandwidth and a spare if one fails. This is called link aggregation. Skip this step for single cables. The other end
          needs the same grouping.
        </p>
        <RowList
          list={lags}
          blank={blankLag}
          noun="group"
          notes={r.lags}
          textLabel={vendor === 'exos' ? 'One group per line: ports | lacp or static' : 'One group per line: ports | lacp or static | number'}
          textHint={null}
        >
          {(row, update, focus) => (
            <>
              <Field label="Ports" value={row.members} onChange={(members) => update({ members })} placeholder={LAG_EXAMPLE[vendor]} autoFocus={focus} />
              <Select
                label="Protocol"
                value={row.mode === 'static' ? 'static' : 'lacp'}
                onChange={(mode) => update({ mode })}
                options={[
                  { value: 'lacp', label: 'LACP (recommended)' },
                  { value: 'static', label: 'Static, no protocol' },
                ]}
              />
              {vendor !== 'exos' && <Field label="Number" value={row.id} onChange={(id) => update({ id: id.replace(/\D/g, '') })} placeholder={String(lags.rows.indexOf(row) + 1)} width="6rem" />}
            </>
          )}
        </RowList>
      </Step>

      <Step n={4} title="Assign the ports" badge={<StepBadge notes={r.ports} noun="port" />}>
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

      <Step n={5} title="Add static routes" badge={<StepBadge notes={r.routes} noun="route" />}>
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

      <Step n={6} title="Review the configuration">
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
        <Step n={7} title="Put it on the device">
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
