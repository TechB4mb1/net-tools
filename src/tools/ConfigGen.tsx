import { useMemo } from 'react';
import { Card, CodeBlock, Field, LineErrors, Notice, Select, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { exosVlanNames, isExosPortList } from '../lib/exos';
import { generateConfig, parsePortLine, parseRouteLine, parseVlanLine, undeclaredVlans, VENDORS, type ConfigSpec, type Vendor } from '../lib/configgen';
import type { ListEntry } from '../lib/prefix';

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

/** Line-by-line parsing (no comma splitting: VLAN lists use commas). */
function parseLines<T>(text: string, parse: (s: string) => T): ListEntry<T>[] {
  return text.split('\n').flatMap((raw, i): ListEntry<T>[] => {
    const t = raw.replace(/#.*$/, '').trim();
    if (!t) return [];
    try {
      return [{ line: i + 1, text: t, value: parse(t) }];
    } catch (e) {
      return [{ line: i + 1, text: t, error: (e as Error).message }];
    }
  });
}

export default function ConfigGen() {
  const [vendorRaw, setVendorRaw] = useQueryState('vendor', 'exos');
  const vendor = VENDORS.find((v) => v.id === vendorRaw)?.id ?? 'exos';
  const [vlanText, setVlanText] = useQueryState('vlans', VLANS);
  const [portText, setPortText] = useQueryState('ports', PORTS[vendor]);
  const [routeText, setRouteText] = useQueryState('routes', ROUTES);
  const [bridge, setBridge] = useQueryState('bridge', 'bridge1');

  const setVendor = (next: Vendor) => {
    setVendorRaw(next);
    // Swap the example ports along, but never touch the user's own input.
    if (portText === PORTS[vendor]) setPortText(PORTS[next]);
  };

  const r = useMemo(() => {
    const vlans = parseLines(vlanText, parseVlanLine);
    const ports = parseLines(portText, parsePortLine);
    const routes = parseLines(routeText, parseRouteLine);
    const spec: ConfigSpec = {
      vlans: vlans.flatMap((e) => (e.value ? [e.value] : [])),
      ports: ports.flatMap((e) => (e.value ? [e.value] : [])),
      routes: routes.flatMap((e) => (e.value ? [e.value] : [])),
      bridge,
    };
    const dupes = spec.vlans.map((v) => v.id).filter((id, i, all) => all.indexOf(id) !== i);
    return { vlans, ports, routes, spec, dupes, undeclared: undeclaredVlans(spec), code: generateConfig(vendor, spec) };
  }, [vendor, vlanText, portText, routeText, bridge]);

  const exos = vendor === 'exos';
  const wrongPorts = exos ? r.spec.ports.map((p) => p.iface).filter((p) => !isExosPortList(p)) : [];
  const exosNames = exosVlanNames(r.spec.vlans);
  const renamed = exos ? r.spec.vlans.filter((v) => v.name && exosNames.get(v.id) !== v.name) : [];

  return (
    <>
      <ToolHeader title="Config snippet generator">
        Describe VLANs, ports and static routes once, and get the matching configuration for ExtremeXOS, Cisco IOS, Junos or RouterOS. Review it before you paste
        it into a device.
      </ToolHeader>

      <Card>
        <div className="row">
          <Select label="Platform" value={vendor} onChange={setVendor} options={VENDORS.map((v) => ({ value: v.id, label: v.label }))} />
          {vendor === 'routeros' && <Field label="Bridge" value={bridge} onChange={setBridge} width="12rem" />}
        </div>
      </Card>

      <div className="split three">
        <Card title="VLANs">
          <TextArea label="id [name] [gateway/len …]" value={vlanText} onChange={setVlanText} rows={6} />
          <LineErrors errors={r.vlans} />
        </Card>
        <Card title="Ports">
          <TextArea label="iface access|trunk vlans [native id] [description]" value={portText} onChange={setPortText} rows={6} />
          <LineErrors errors={r.ports} />
        </Card>
        <Card title="Static routes">
          <TextArea label="prefix next-hop" value={routeText} onChange={setRouteText} rows={6} />
          <LineErrors errors={r.routes} />
        </Card>
      </div>

      {r.dupes.length > 0 && <Notice tone="warn">VLAN {[...new Set(r.dupes)].join(', ')} is listed more than once.</Notice>}
      {r.undeclared.length > 0 && (
        <Notice>
          Ports use VLAN {r.undeclared.join(', ')}, which {r.undeclared.length === 1 ? 'is' : 'are'} not in the VLAN list. {r.undeclared.length === 1 ? 'It was' : 'They were'} added
          without a name.
        </Notice>
      )}

      {wrongPorts.length > 0 && (
        <Notice tone="warn">
          {wrongPorts.join(', ')} {wrongPorts.length === 1 ? 'is not an' : 'are not'} EXOS port {wrongPorts.length === 1 ? 'name' : 'names'}. Use 1 on a single switch or 1:1 on a stack. Ranges such as 1:1-12 work too.
        </Notice>
      )}
      {renamed.length > 0 && (
        <Notice>
          EXOS does not accept every VLAN name, so {renamed.map((v) => `${v.name} becomes ${exosNames.get(v.id)}`).join(', ')}.
        </Notice>
      )}

      <Card title="Configuration">
        <CodeBlock code={r.code} empty="Add VLANs, ports or routes to generate configuration." />
      </Card>
    </>
  );
}
