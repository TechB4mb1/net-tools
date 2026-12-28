/** A change plan for a maintenance window: what happens when, how to check it and how to undo it. */
import { num } from './rows';

export interface StepRow {
  text: string;
  minutes: string;
}
export interface CheckRow {
  text: string;
}

export const blankStep: StepRow = { text: '', minutes: '' };
export const blankCheck: CheckRow = { text: '' };

export interface ChangePlan {
  title: string;
  ticket: string;
  systems: string;
  owner: string;
  reason: string;
  impact: string;
  /** "2026-12-31T22:00" */
  start: string;
  window: string;
  before: CheckRow[];
  steps: StepRow[];
  after: CheckRow[];
  rollback: StepRow[];
}

export interface Timed {
  text: string;
  minutes: number;
  /** Minutes after the start. */
  at: number;
}

export interface Timeline {
  steps: Timed[];
  rollback: Timed[];
  work: number;
  back: number;
  window: number;
  /** Latest minute to start the rollback and still finish inside the window. */
  decide: number;
  problems: string[];
}

const filled = <T extends { text: string }>(rows: T[]) => rows.filter((r) => r.text.trim());
const minutesOf = (s: string) => num(s) || 0;

function timed(rows: StepRow[]): Timed[] {
  let at = 0;
  return filled(rows).map((r) => {
    const t = { text: r.text.trim(), minutes: minutesOf(r.minutes), at };
    at += t.minutes;
    return t;
  });
}

const sum = (list: Timed[]) => list.reduce((n, s) => n + s.minutes, 0);

export function timeline(p: ChangePlan): Timeline {
  const steps = timed(p.steps);
  const rollback = timed(p.rollback);
  const work = sum(steps);
  const back = sum(rollback);
  const window = minutesOf(p.window);
  const decide = window - back;
  const problems: string[] = [];
  if (!steps.length) problems.push('Add at least one step.');
  if (!rollback.length) problems.push('Describe how to go back. Without that, a failed change has no way out.');
  if (!filled(p.after).length) problems.push('Add at least one check for after the change, so you know that it worked.');
  if (!filled(p.before).length) problems.push('Add checks for before the change. Otherwise you cannot tell a new fault from an old one.');
  if (window && steps.length) {
    if (work > window) problems.push(`The steps take ${work} minutes, longer than the window of ${window}.`);
    else if (back && work > decide) problems.push(`If the last step fails, the rollback ends ${work + back - window} minutes after the window. Shorten the work or ask for a longer window.`);
  }
  const open = [...filled(p.steps), ...filled(p.rollback)].filter((r) => Number.isNaN(num(r.minutes))).length;
  if (open) problems.push(`${open} ${open === 1 ? 'step has' : 'steps have'} no duration and ${open === 1 ? 'counts' : 'count'} as 0 minutes.`);
  return { steps, rollback, work, back, window, decide, problems };
}

/** Clock time `minutes` after the start, or "+15 min" without a start time. */
export function clock(start: string, minutes: number): string {
  const m = start.match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/);
  if (!m) return `+${minutes} min`;
  // UTC avoids shifts: the plan uses the local time the user typed.
  const base = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const d = new Date(base + minutes * 60_000);
  const day = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(+m[1], +m[2] - 1, +m[3])) / 86_400_000);
  return `${d.toISOString().slice(11, 16)}${day ? ` (+${day} day${day > 1 ? 's' : ''})` : ''}`;
}

export type Format = 'markdown' | 'text';

export function renderPlan(p: ChangePlan, format: Format): string {
  const t = timeline(p);
  const md = format === 'markdown';
  const out: string[] = [];
  const h = (s: string) => out.push('', md ? `## ${s}` : s.toUpperCase());
  const at = (n: number) => clock(p.start, n);
  out.push(md ? `# ${p.title.trim() || 'Change plan'}` : p.title.trim() || 'Change plan', '');
  const fact = (k: string, v: string) => v.trim() && out.push(md ? `- **${k}:** ${v.trim()}` : `${k}: ${v.trim()}`);
  fact('Ticket', p.ticket);
  fact('Systems', p.systems);
  fact('Responsible', p.owner);
  fact('Reason', p.reason);
  fact('Impact', p.impact);
  if (p.start) fact('Window', `${p.start.replace('T', ' ')}${t.window ? ` to ${at(t.window)} (${t.window} minutes)` : ''}`);
  else if (t.window) fact('Window', `${t.window} minutes`);

  const checks = (rows: CheckRow[]) => filled(rows).forEach((r) => out.push(`${md ? '- [ ]' : '[ ]'} ${r.text.trim()}`));
  const steps = (list: Timed[], times: boolean) =>
    list.forEach((s, i) => {
      const [first, ...more] = s.text.split('\n');
      out.push(`${i + 1}. ${times ? `${at(s.at)}  ` : ''}${first}${s.minutes ? ` (${s.minutes} min)` : ''}`, ...more.map((l) => `   ${l}`));
    });
  if (filled(p.before).length) {
    h('Before the change');
    checks(p.before);
  }
  if (t.steps.length) {
    h('Steps');
    steps(t.steps, true);
  }
  if (filled(p.after).length) {
    h('Checks after the change');
    checks(p.after);
  }
  if (t.rollback.length) {
    h('Rollback');
    if (t.window && t.decide >= 0) out.push(`Go or no-go: start the rollback at ${at(t.decide)} at the latest. It takes ${t.back} minutes.`, '');
    steps(t.rollback, false);
  }
  const text = out.join('\n').trim();
  // Markdown would treat a placeholder such as <server> as an HTML tag and hide it.
  return md ? text.replace(/</g, '\\<') : text;
}

const checks = (...list: string[]) => list.map((text) => ({ text }));
const steps = (...list: [string, number][]) => list.map(([text, m]) => ({ text, minutes: String(m) }));

/** Starting points. Commands follow ExtremeXOS syntax. */
export const TEMPLATES: { id: string; label: string; plan: Omit<ChangePlan, 'ticket' | 'owner' | 'start'> }[] = [
  {
    id: 'exos-upgrade',
    label: 'Upgrade an ExtremeXOS switch',
    plan: {
      title: 'Software upgrade of switch SW-01',
      systems: 'SW-01 (ExtremeXOS)',
      reason: 'Security fixes in the new release',
      impact: 'Everything connected to this switch is offline during the restart',
      window: '90',
      before: checks(
        'Release notes read: upgrade path, known issues, supported model',
        'Console access or a person on site is available',
        'Configuration saved off the switch: upload configuration <server> SW-01.xsf',
        'State noted: show switch, show ports no-refresh, show vlan, show fdb stats, show log severity warning',
        'Both image partitions checked with show switch',
      ),
      steps: steps(
        ['Announce the start and put the switch in maintenance in the monitoring', 5],
        ['Save the configuration: save configuration', 2],
        ['Load the image into the inactive partition: download image <server> <file>', 15],
        ['Check the selected image: show switch', 3],
        ['Restart: reboot', 15],
      ),
      after: checks('New version is active: show version', 'All links are back: show ports no-refresh', 'Neighbors are back: show lldp neighbors', 'No new errors: show log severity warning', 'Test from a client: address, gateway, one application'),
      rollback: steps(['Select the old partition: use image partition <primary | secondary>', 3], ['Restart: reboot', 15], ['Repeat the checks', 10]),
    },
  },
  {
    id: 'vlan',
    label: 'Add a VLAN on the network',
    plan: {
      title: 'New VLAN 30 GUEST',
      systems: 'SW-01, SW-02, firewall',
      reason: 'Separate network for guests',
      impact: 'None expected. A mistake on the uplink could interrupt all VLANs on it',
      window: '60',
      before: checks('VLAN ID and subnet are free', 'Configuration saved: save configuration', 'All uplinks known: show lldp neighbors', 'Firewall rules and DHCP scope prepared'),
      steps: steps(
        ['Create the interface and the rules on the firewall', 15],
        ['Create the VLAN on every switch: create vlan GUEST tag 30', 5],
        ['Add the uplinks: configure vlan GUEST add ports <uplinks> tagged', 5],
        ['Add the access ports: configure vlan GUEST add ports <ports> untagged', 5],
      ),
      after: checks('Clients get an address from the right subnet', 'Clients reach the internet but no internal network', 'Other VLANs still work', 'Configuration saved: save configuration'),
      rollback: steps(['Remove the VLAN from every switch: delete vlan GUEST', 5], ['Remove the interface and rules from the firewall', 5]),
    },
  },
  {
    id: 'host-patch',
    label: 'Patch a hypervisor host',
    plan: {
      title: 'Patch virtualization host HV-01',
      systems: 'HV-01 in cluster PROD',
      reason: 'Security updates',
      impact: 'None for the virtual machines. The cluster has less reserve during the work',
      window: '120',
      before: checks('The other hosts can carry the load of this one (CPU and memory)', 'Cluster is healthy, no storage resync is running', 'Backups of last night succeeded', 'Remote console (iDRAC, iLO, XCC) works', 'No virtual machine is tied to this host by a local disk or device'),
      steps: steps(['Put the host in maintenance mode and move all virtual machines', 25], ['Install the updates', 20], ['Restart the host', 15], ['Leave maintenance mode', 5]),
      after: checks('Host is connected, version is right', 'All storage paths and network links are up', 'A test machine can move to the host and back', 'Storage is in sync again before the next host'),
      rollback: steps(['Start the previous version (ESXi: Shift+R at boot, Proxmox: older kernel in the boot menu)', 20], ['If that fails, leave the host in maintenance and open a support case', 10]),
    },
  },
  {
    id: 'switch-replace',
    label: 'Replace a switch',
    plan: {
      title: 'Replace switch SW-03',
      systems: 'SW-03',
      reason: 'End of support',
      impact: 'Everything connected to this switch is offline during the work',
      window: '120',
      before: checks('New switch has the same software and is configured', 'Port list and photos of the cabling exist', 'Transceivers fit the new switch', 'Configuration of the old switch saved: save configuration as-script SW-03.xsf', 'Power budget for PoE is enough'),
      steps: steps(['Label all cables', 15], ['Remove the old switch', 10], ['Mount the new switch and connect the uplink first', 15], ['Check management access and uplink', 5], ['Connect the other cables', 20]),
      after: checks('All expected ports have link: show ports no-refresh', 'PoE devices have started: show inline-power info ports all', 'Clients in every VLAN get an address', 'Monitoring and backup know the new switch'),
      rollback: steps(['Mount the old switch again with the photos', 30], ['Repeat the checks', 5]),
    },
  },
];
