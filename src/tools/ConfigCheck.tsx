import { useMemo, useState } from 'react';
import { Card, Checkbox, CodeBlock, Notice, Select, TextArea, ToolHeader } from '../components/ui';
import { detectPlatform, diffConfigs, maskSecrets, type Change, type Platform } from '../lib/configdiff';
import { LINTED, lintConfig, type Finding, type Severity } from '../lib/configlint';

const PLATFORMS: { value: Platform; label: string }[] = [
  { value: 'exos', label: 'ExtremeXOS / Switch Engine' },
  { value: 'cisco-ios', label: 'Cisco IOS / IOS-XE' },
  { value: 'junos', label: 'Juniper Junos' },
  { value: 'routeros', label: 'MikroTik RouterOS' },
];

const EXAMPLE_OLD = `# Module vlan configuration.
configure vlan Default delete ports 1:1-48
create vlan "USERS" tag 10
create vlan "VOICE" tag 20
configure vlan USERS add ports 1:1-24 untagged
configure vlan USERS add ports 1:48 tagged
configure vlan VOICE add ports 1:1-24,1:48 tagged
configure vlan USERS ipaddress 10.0.10.1 255.255.255.0
# Module snmpMaster configuration.
configure snmp sysname sw-floor1
enable snmp access snmp-v1v2c
configure snmp add community readonly public
enable ssh2
configure ntp server add 10.0.99.10
enable ntp`;

const EXAMPLE_NEW = `# Module vlan configuration.
configure vlan Default delete ports 1:1-48
create vlan "VOICE" tag 20
create vlan "USERS" tag 10
create vlan "CAMERAS" tag 40
configure vlan USERS add ports 1:1-20 untagged
configure vlan USERS add ports 1:48 tagged
configure vlan CAMERAS add ports 1:21-24 untagged
configure vlan CAMERAS add ports 1:48 tagged
configure vlan VOICE add ports 1:1-20,1:48 tagged
configure vlan USERS ipaddress 10.0.10.254 255.255.255.0
# Module snmpMaster configuration.
configure snmp sysname sw-floor1
disable telnet
enable ssh2
configure ntp server add 10.0.99.10
enable ntp`;

const SEVERITY: Record<Severity, { label: string; badge: string }> = {
  risk: { label: 'Risk', badge: 'badge badge-equal' },
  warn: { label: 'Check', badge: 'badge' },
  info: { label: 'Tip', badge: 'tag' },
};

function Findings({ list }: { list: Finding[] }) {
  return (
    <ul className="findings">
      {list.map((f) => (
        <li key={f.id}>
          <div className="finding-head">
            <span className={SEVERITY[f.severity].badge}>{SEVERITY[f.severity].label}</span>
            <strong>{f.title}</strong>
          </div>
          <p>{f.detail}</p>
          {f.fix && <CodeBlock code={f.fix} />}
        </li>
      ))}
    </ul>
  );
}

function ChangeLine({ c, show }: { c: Change; show: (s: string) => string }) {
  const before = c.before && show(c.before);
  const after = c.after && show(c.after);
  return (
    <li className="diff-item">
      {c.path && <div className="diff-path mono">{show(c.path)}</div>}
      {before && <div className="diff-line diff-old mono">− {before}</div>}
      {after && <div className="diff-line diff-new mono">+ {after}</div>}
      {before && before === after && <p className="hint">Only the hidden password or key is different.</p>}
    </li>
  );
}

// The input stays out of the URL and the browser storage: configurations contain passwords.
export default function ConfigCheck() {
  const [before, setBefore] = useState('');
  const [after, setAfter] = useState('');
  const [chosen, setChosen] = useState<Platform | 'auto'>('auto');
  const [mask, setMask] = useState(true);

  const platform = chosen === 'auto' ? (detectPlatform(after || before) ?? 'exos') : chosen;
  const current = after.trim() ? after : before;
  const both = !!before.trim() && !!after.trim();
  const changes = useMemo(() => (both ? diffConfigs(before, after, platform) : []), [both, before, after, platform]);
  const findings = useMemo(() => lintConfig(current, platform), [current, platform]);
  const old = useMemo(() => (both ? lintConfig(before, platform) : []), [both, before, platform]);
  const isNew = (f: Finding) => both && !old.some((o) => o.id === f.id);
  const solved = old.filter((o) => !findings.some((f) => f.id === o.id));
  const show = (s: string) => (mask ? maskSecrets(s) : s);
  const label = PLATFORMS.find((p) => p.value === platform)!.label;
  const plain = changes
    .flatMap((c) => [c.path && `  ${c.path}`, c.before && `- ${c.before}`, c.after && `+ ${c.after}`])
    .filter((l): l is string => !!l)
    .map(show)
    .join('\n');

  return (
    <>
      <ToolHeader title="Config compare & check">
        Paste the output of <code>show configuration</code> from before and after a change to see what is really different. One configuration is enough to check it for risky and forgotten settings.
      </ToolHeader>
      <Card>
        <div className="split">
          <TextArea label="Before (optional)" value={before} onChange={setBefore} rows={10} placeholder="Paste the old configuration" />
          <TextArea label="After, or the configuration to check" value={after} onChange={setAfter} rows={10} placeholder="Paste the configuration" />
        </div>
        <div className="row">
          <Select label="Platform" value={chosen} onChange={setChosen} options={[{ value: 'auto', label: current.trim() ? `Detected: ${label}` : 'Detect' }, ...PLATFORMS]} />
          <div className="field field-check">
            <Checkbox label="Hide passwords, keys and community names in the result" checked={mask} onChange={setMask} />
          </div>
        </div>
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              setBefore(EXAMPLE_OLD);
              setAfter(EXAMPLE_NEW);
            }}
          >
            Load an example
          </button>
          {(before || after) && (
            <button
              type="button"
              className="link"
              onClick={() => {
                setBefore('');
                setAfter('');
              }}
            >
              Clear
            </button>
          )}
        </div>
        <p className="hint">Your text stays in this page. It is not put in the address, stored or sent.</p>
      </Card>

      {both && (
        <Card title={changes.length ? `${changes.length} ${changes.length === 1 ? 'difference' : 'differences'}` : 'No differences'} actions={changes.length > 0 && <span className="muted">− before, + after</span>}>
          {changes.length ? (
            <>
              <ul className="diff">
                {changes.map((c, i) => (
                  <ChangeLine key={i} c={c} show={show} />
                ))}
              </ul>
              <details className="more">
                <summary>As text, to copy</summary>
                <CodeBlock code={plain} />
              </details>
            </>
          ) : (
            <p>Both configurations have the same settings.</p>
          )}
          <p className="hint">
            The order of lines, comments and spacing is ignored{platform === 'exos' ? ', and so is the way port lists are written' : ''}. That also hides a new order of ACL entries, where order matters.
          </p>
        </Card>
      )}

      {solved.length > 0 && (
        <Notice>
          Solved by this change: {solved.map((f) => f.title).join('; ')}.
        </Notice>
      )}

      {current.trim() &&
        (LINTED.includes(platform) ? (
          <>
            {both && findings.some(isNew) && (
              <Card title="New since the change">
                <Findings list={findings.filter(isNew)} />
              </Card>
            )}
            <Card title={both ? 'Was already there' : findings.length ? `${findings.length} ${findings.length === 1 ? 'point' : 'points'} to look at` : 'Nothing to point out'}>
              {findings.some((f) => !isNew(f)) ? <Findings list={findings.filter((f) => !isNew(f))} /> : <p>None of the checks found anything here.</p>}
              <p className="hint">
                {platform === 'exos' && 'EXOS leaves default values out of the output, so a missing line counts as its default. '}
                Paste the full configuration, or settings from the missing part show up as forgotten. This checks common points only and does not replace a security review.
              </p>
            </Card>
          </>
        ) : (
          <Notice>The checks for risky settings exist for ExtremeXOS and Cisco IOS. For {label}, only the comparison works.</Notice>
        ))}
    </>
  );
}
