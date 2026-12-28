import { useCallback, useState } from 'react';
import { DEFAULT_VALUES, fillCommand, type Cmd, type PlaceholderValues, type Task } from '../data/troubleshooting';
import { readHash } from '../hooks';
import { storageGet, storageSet } from '../storage';
import { CopyButton, Field } from './ui';

export type Platform = 'exos' | 'windows' | 'debian';
export type Os = 'all' | Platform;

const PLATFORMS: { id: Platform; label: string }[] = [
  { id: 'exos', label: 'ExtremeXOS' },
  { id: 'windows', label: 'Windows' },
  { id: 'debian', label: 'Debian' },
];

/** Does the task have commands for the chosen platform? */
export const hasCommands = (task: Task, os: Os): boolean => (os === 'all' ? PLATFORMS.some((p) => task[p.id]?.length) : !!task[os]?.length);

/**
 * Like useQueryState, but also remembered in localStorage so the values carry
 * over between the command reference and the checklist.
 */
function useSharedValue(key: string, defaultValue: string): [string, (v: string) => void] {
  const [value, setValue] = useState(() => readHash().params.get(key) ?? storageGet(`ts:${key}`) ?? defaultValue);
  const update = useCallback(
    (v: string) => {
      setValue(v);
      storageSet(`ts:${key}`, v);
      const { path, params } = readHash();
      if (v === defaultValue) params.delete(key);
      else params.set(key, v);
      const qs = params.toString();
      window.history.replaceState(null, '', `#${path}${qs ? `?${qs}` : ''}`);
    },
    [key, defaultValue],
  );
  return [value, update];
}

export function useTroubleshootingInputs() {
  const [os, setOs] = useSharedValue('os', 'all');
  const [host, setHost] = useSharedValue('host', DEFAULT_VALUES.host);
  const [port, setPort] = useSharedValue('port', DEFAULT_VALUES.port);
  const [gateway, setGateway] = useSharedValue('gw', DEFAULT_VALUES.gateway);
  const [iface, setIface] = useSharedValue('iface', DEFAULT_VALUES.iface);
  const [adapter, setAdapter] = useSharedValue('adapter', DEFAULT_VALUES.adapter);
  const [swport, setSwport] = useSharedValue('swport', DEFAULT_VALUES.swport);
  const [vlan, setVlan] = useSharedValue('vlan', DEFAULT_VALUES.vlan);
  const values: PlaceholderValues = { host, port, gateway, iface, adapter, swport, vlan };
  const setters: Record<keyof PlaceholderValues, (v: string) => void> = {
    host: setHost,
    port: setPort,
    gateway: setGateway,
    iface: setIface,
    adapter: setAdapter,
    swport: setSwport,
    vlan: setVlan,
  };
  const safeOs: Os = PLATFORMS.find((p) => p.id === os)?.id ?? 'all';
  return { os: safeOs, setOs: (v: Os) => setOs(v), values, setters };
}

export function OsToggle({ os, onChange }: { os: Os; onChange: (os: Os) => void }) {
  const options: { id: Os; label: string }[] = [{ id: 'all', label: 'All' }, ...PLATFORMS];
  return (
    <div className="field">
      <span className="field-label" id="os-label">
        System
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby="os-label">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={os === o.id} className={os === o.id ? 'on' : undefined} onClick={() => onChange(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PlaceholderFields({
  os,
  values,
  setters,
}: {
  os: Os;
  values: PlaceholderValues;
  setters: Record<keyof PlaceholderValues, (v: string) => void>;
}) {
  return (
    <div className="placeholder-grid">
      <Field label="Target host" value={values.host} onChange={setters.host} placeholder={DEFAULT_VALUES.host} />
      <Field label="Port" value={values.port} onChange={setters.port} placeholder={DEFAULT_VALUES.port} />
      <Field label="Gateway" value={values.gateway} onChange={setters.gateway} placeholder={DEFAULT_VALUES.gateway} />
      {(os === 'all' || os === 'exos') && (
        <>
          <Field label="Switch port" value={values.swport} onChange={setters.swport} placeholder={DEFAULT_VALUES.swport} />
          <Field label="VLAN name" value={values.vlan} onChange={setters.vlan} placeholder={DEFAULT_VALUES.vlan} />
        </>
      )}
      {(os === 'all' || os === 'debian') && <Field label="Debian interface" value={values.iface} onChange={setters.iface} placeholder={DEFAULT_VALUES.iface} />}
      {(os === 'all' || os === 'windows') && <Field label="Windows adapter" value={values.adapter} onChange={setters.adapter} placeholder={DEFAULT_VALUES.adapter} />}
    </div>
  );
}

export interface CommandColumn {
  id: string;
  label: string;
  cmds: Cmd[];
}

function CommandLine({ c, platform, fill }: { c: Cmd; platform: string; fill: (text: string) => string }) {
  const text = fill(c.cmd);
  const root = platform === 'debian' && /(^|\s|&&\s*)sudo\s/.test(c.cmd);
  return (
    <li className="cmd">
      <div className="cmd-line">
        <code className="cmd-text">{text}</code>
        <CopyButton text={text} />
      </div>
      {(c.ps || c.admin || root || c.pkg || c.note) && (
        <div className="cmd-meta">
          {c.ps && <span className="tag tag-ps">PowerShell</span>}
          {(c.admin || root) && <span className="tag tag-admin">{platform === 'windows' ? 'Run as admin' : 'root'}</span>}
          {c.pkg && (
            <span className="tag tag-pkg" title={`sudo apt install ${c.pkg}`}>
              apt install {c.pkg}
            </span>
          )}
          {c.note && <span className="cmd-note">{fill(c.note)}</span>}
        </div>
      )}
    </li>
  );
}

/** Commands of one task, side by side per platform. Platforms without commands are left out. */
export function CommandColumns({ title, columns, fill, showLabels }: { title?: string; columns: CommandColumn[]; fill: (text: string) => string; showLabels: boolean }) {
  const shown = columns.filter((c) => c.cmds.length);
  return (
    <div className="task">
      {title && <h3>{title}</h3>}
      <div className="task-cols">
        {shown.map((p) => (
          <div key={p.id} className="task-col">
            {showLabels && <div className={`os-label os-${p.id}`}>{p.label}</div>}
            <ul className="cmd-list">
              {p.cmds.map((c, i) => (
                <CommandLine key={i} c={c} platform={p.id} fill={fill} />
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TaskCommands({ task, os, values }: { task: Task; os: Os; values: PlaceholderValues }) {
  const columns = PLATFORMS.filter((p) => os === 'all' || p.id === os).map((p) => ({ ...p, cmds: task[p.id] ?? [] }));
  return <CommandColumns title={task.title} columns={columns} fill={(t) => fillCommand(t, values)} showLabels={os === 'all'} />;
}
