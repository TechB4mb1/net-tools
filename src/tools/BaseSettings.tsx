import { useMemo } from 'react';
import { Step } from '../components/builder';
import { NumField, useNum } from '../components/number';
import { Checkbox, CodeBlock, ErrorText, Field, Notice, Select, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { baseSettings, ZONES } from '../lib/baseline';

export default function BaseSettings() {
  const [platformRaw, setPlatform] = useQueryState('platform', 'exos');
  const platform = platformRaw === 'cisco-ios' ? 'cisco-ios' : 'exos';
  const [name, setName] = useQueryState('name', 'SW-01');
  const [location, setLocation] = useQueryState('location', '');
  const [contact, setContact] = useQueryState('contact', '');
  const [zone, setZone] = useQueryState('zone', 'cet');
  const [mgmtVlan, setMgmtVlan] = useQueryState('vlan', 'ADMIN');
  const [mgmtId, setMgmtId] = useQueryState('id', '99');
  const [mgmtAddress, setMgmtAddress] = useQueryState('address', '10.0.99.11/24');
  const [gateway, setGateway] = useQueryState('gw', '10.0.99.1');
  const [admins, setAdmins] = useQueryState('admins', '10.0.99.0/24');
  const [ntp, setNtp] = useQueryState('ntp', '10.0.99.1');
  const [dns, setDns] = useQueryState('dns', '');
  const [domain, setDomain] = useQueryState('domain', '');
  const [syslog, setSyslog] = useQueryState('syslog', '10.0.99.20');
  const [radius, setRadius] = useQueryState('radius', '');
  const [snmpUser, setSnmpUser] = useQueryState('snmp', 'monitoring');
  const [loop, setLoop] = useQueryState('loop', '1');
  const [loopVlans, setLoopVlans] = useQueryState('loopvlans', 'USERS');
  const idle = useNum('idle', 10, { min: 1, max: 240, whole: true });
  const [banner, setBanner] = useQueryState('banner', 'Access for authorized users only. Activity is logged.');

  const result = useMemo(() => {
    try {
      return {
        sections: baseSettings({
          platform, name, location, contact, zone, mgmtVlan, mgmtId, mgmtAddress, gateway, admins, ntp, dns, domain, syslog, radius, snmpUser, loop: loop === '1', loopVlans, idle: idle.value, banner,
        }),
      };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [platform, name, location, contact, zone, mgmtVlan, mgmtId, mgmtAddress, gateway, admins, ntp, dns, domain, syslog, radius, snmpUser, loop, loopVlans, idle.value, banner]);

  return (
    <>
      <ToolHeader title="Base settings">What every new switch should get before it goes into the network: name, time, management access, logging, monitoring and loop protection.</ToolHeader>
      <Step n={1} title="Device">
        <div className="row">
          <Select
            label="Platform"
            value={platform as string}
            onChange={setPlatform}
            options={[
              { value: 'exos', label: 'ExtremeXOS / Switch Engine' },
              { value: 'cisco-ios', label: 'Cisco IOS / IOS-XE' },
            ]}
          />
          <Field label="Name" value={name} onChange={setName} />
          <Select label="Time zone" value={zone} onChange={setZone} options={ZONES.map((z) => ({ value: z.value, label: z.label }))} />
        </div>
        <div className="row">
          <Field label="Location (optional)" value={location} onChange={setLocation} placeholder="Building A, room 12" mono={false} />
          <Field label="Contact (optional)" value={contact} onChange={setContact} placeholder="Network team" mono={false} />
        </div>
      </Step>
      <Step n={2} title="Management access">
        <div className="row">
          <Field label="VLAN name" value={mgmtVlan} onChange={setMgmtVlan} />
          <Field label="VLAN ID" value={mgmtId} onChange={(v) => setMgmtId(v.replace(/\D/g, ''))} />
          <Field label="Address of the switch" value={mgmtAddress} onChange={setMgmtAddress} placeholder="10.0.99.11/24" />
          <Field label="Gateway" value={gateway} onChange={setGateway} placeholder="10.0.99.1" />
        </div>
        <div className="row">
          <Field label="Networks that may log in" value={admins} onChange={setAdmins} hint="Empty: from everywhere" />
          <NumField label="Log out after, minutes" state={idle} />
        </div>
      </Step>
      <Step n={3} title="Servers">
        <div className="row">
          <Field label="Time (NTP)" value={ntp} onChange={setNtp} placeholder="10.0.99.1" />
          <Field label="Log (syslog)" value={syslog} onChange={setSyslog} />
          <Field label="DNS (optional)" value={dns} onChange={setDns} />
        </div>
        <div className="row">
          <Field label="Login (RADIUS, optional)" value={radius} onChange={setRadius} />
          <Field label="Domain (optional)" value={domain} onChange={setDomain} placeholder="example.com" />
          <Field label="SNMPv3 user" value={snmpUser} onChange={setSnmpUser} hint="Empty: no monitoring" />
        </div>
        <p className="hint">Do not enter passwords here. The commands contain placeholders that you replace on the switch.</p>
      </Step>
      <Step n={4} title="Protection">
        <Checkbox label="Loop protection" checked={loop === '1'} onChange={(v) => setLoop(v ? '1' : '0')} />
        {loop === '1' && platform === 'exos' && <Field label="VLANs to watch" value={loopVlans} onChange={setLoopVlans} hint="The VLANs with user ports, by name" />}
        <TextArea label="Text before the login" value={banner} onChange={setBanner} rows={2} />
      </Step>
      <Step n={5} title="Commands">
        {result.error && <ErrorText>{result.error}</ErrorText>}
        {result.sections?.map((s) => (
          <section key={s.title} className="base-part">
            <h3>{s.title}</h3>
            <p>{s.why}</p>
            {s.file && (
              <>
                <p className="hint">
                  First create the policy with <code>edit policy {s.file.name}</code> and this content. Addresses that are not listed cannot log in.
                </p>
                <CodeBlock code={s.file.code} />
              </>
            )}
            <CodeBlock code={s.code} />
          </section>
        ))}
        <Notice>
          Replace everything in &lt;angle brackets&gt;. Enter the commands over the console, test a second login, then save with <code>{platform === 'exos' ? 'save configuration' : 'copy running-config startup-config'}</code>.
        </Notice>
        {platform === 'exos' && (
          <p className="hint">
            The commands use VR-Default, because the management VLAN is a normal VLAN. If you use the separate management port instead, replace it with VR-Mgmt and leave out the management VLAN.
          </p>
        )}
      </Step>
    </>
  );
}
