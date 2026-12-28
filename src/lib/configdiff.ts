/** Compare two device configurations by meaning rather than by line position. */

export type Platform = 'exos' | 'cisco-ios' | 'junos' | 'routeros';

export function detectPlatform(text: string): Platform | null {
  const count = (re: RegExp) => text.match(re)?.length ?? 0;
  const score: [Platform, number][] = [
    ['exos', count(/^\s*(create vlan|configure (vlan|ports|snmp|iproute|sharing|stpd|mlag)|enable (sharing|ipforwarding|mlag|ssh2)|# Module )/gim)],
    ['cisco-ios', count(/^(interface \S+|vlan \d+|hostname |ip route |router |line (con|vty)|!)/gim)],
    ['junos', count(/^\s*(set (system|interfaces|vlans|protocols|routing-options|security|policy-options) |[\w-]+ [^\n]*\{$|\})/gim)],
    ['routeros', count(/^\/[a-z]|^(add|set) .*=/gim)],
  ];
  const best = score.reduce((a, b) => (b[1] > a[1] ? b : a));
  return best[1] ? best[0] : null;
}

/** One setting. `path` is the block it belongs to, such as "interface Gi1/0/1". */
export interface Setting {
  path: string;
  text: string;
  /** EXOS port membership, split per port so that "1:1-3" equals "1:1,1:2,1:3". */
  member?: { template: string; port: string };
}

const PORTS = '\u0001';

/** "1:1-3,1:7" → each port. Ranges across slots are kept as they are. */
export function expandPorts(list: string): string[] {
  return list.split(',').flatMap((part) => {
    const m = part.match(/^(?:(\d+):)?(\d+)-(?:(\d+):)?(\d+)$/);
    if (!m || (m[3] && m[3] !== m[1])) return [part];
    const [from, to] = [Number(m[2]), Number(m[4])];
    if (from > to || to - from > 1000) return [part];
    return Array.from({ length: to - from + 1 }, (_, i) => `${m[1] ? `${m[1]}:` : ''}${from + i}`);
  });
}

export function compactPorts(ports: string[]): string {
  const key = (p: string) => p.split(':').map((n) => n.padStart(6, '0')).join(':');
  const sorted = [...new Set(ports)].sort((a, b) => key(a).localeCompare(key(b)));
  const out: string[] = [];
  for (let i = 0; i < sorted.length; ) {
    const [slot, first] = split(sorted[i]);
    let j = i;
    while (j + 1 < sorted.length && split(sorted[j + 1])[0] === slot && split(sorted[j + 1])[1] === split(sorted[j])[1] + 1) j++;
    out.push(j > i ? `${sorted[i]}-${split(sorted[j])[1]}` : sorted[i]);
    if (Number.isNaN(first)) j = i;
    i = j + 1;
  }
  return out.join(',');
}
const split = (p: string): [string, number] => {
  const m = p.match(/^(?:(\d+):)?(\d+)$/);
  return m ? [m[1] ?? '', Number(m[2])] : [p, NaN];
};

function exosSettings(text: string): Setting[] {
  const out: Setting[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/\s+/g, ' ');
    if (!line || line.startsWith('#')) continue;
    // Quotes around a single word mean nothing to the switch.
    const t = line.replace(/"([^"\s]*)"/g, '$1');
    const m = t.match(/^(conf(?:ig(?:ure)?)? (?:vlan )?\S+ (?:add|delete) ports?) (\S+)(.*)$/i);
    if (m && /^[\d:,-]+$/.test(m[2])) {
      const template = `${m[1]} ${PORTS}${m[3]}`;
      for (const port of expandPorts(m[2])) out.push({ path: '', text: template.replace(PORTS, port), member: { template, port } });
    } else {
      out.push({ path: '', text: t });
    }
  }
  return out;
}

function indentedSettings(text: string): Setting[] {
  const out: Setting[] = [];
  const stack: { indent: number; text: string }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '');
    const t = line.trim().replace(/\s+/g, ' ');
    if (!t || t.startsWith('!') || /^(Building configuration|Current configuration|end$)/.test(t)) continue;
    const indent = line.length - line.trimStart().length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    out.push({ path: stack.map((s) => s.text).join(' › '), text: t });
    stack.push({ indent, text: t });
  }
  return out;
}

function junosSettings(text: string): Setting[] {
  const out: Setting[] = [];
  const stack: string[] = [];
  for (const raw of text.split('\n')) {
    const t = raw.trim().replace(/\s+/g, ' ');
    if (!t || t.startsWith('#') || t.startsWith('/*')) continue;
    if (t.endsWith('{')) stack.push(t.slice(0, -1).trim());
    else if (t.startsWith('}')) stack.pop();
    else out.push({ path: stack.join(' › '), text: t.replace(/;(\s*##.*)?$/, '') });
  }
  return out;
}

function routerosSettings(text: string): Setting[] {
  const out: Setting[] = [];
  let path = '';
  // A backslash at the end of a line continues it.
  for (const raw of text.replace(/\\\r?\n\s*/g, '').split('\n')) {
    const t = raw.trim().replace(/\s+/g, ' ');
    if (!t || t.startsWith('#')) continue;
    const m = t.match(/^(\/[a-z0-9 -]+?)(?: ((?:add|set|remove|enable|disable)\b.*))?$/i);
    if (m && !m[2]) path = m[1];
    else if (m) out.push({ path: m[1], text: m[2] });
    else out.push({ path, text: t });
  }
  return out;
}

export function settings(text: string, platform: Platform): Setting[] {
  const clean = text.replace(/\r/g, '');
  return platform === 'exos' ? exosSettings(clean) : platform === 'cisco-ios' ? indentedSettings(clean) : platform === 'junos' ? junosSettings(clean) : routerosSettings(clean);
}

export interface Change {
  kind: 'added' | 'removed' | 'changed';
  path: string;
  before?: string;
  after?: string;
}

/** Share of the leading words that two lines have in common. */
function similarity(a: string, b: string): number {
  const x = a.split(' ');
  const y = b.split(' ');
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i / Math.max(x.length, y.length);
}

function group(list: Setting[]): { path: string; text: string }[] {
  const out: { path: string; text: string }[] = [];
  const members = new Map<string, string[]>();
  for (const s of list) {
    if (!s.member) {
      out.push({ path: s.path, text: s.text });
      continue;
    }
    const seen = members.get(s.member.template);
    if (seen) seen.push(s.member.port);
    else {
      members.set(s.member.template, [s.member.port]);
      out.push({ path: s.path, text: s.member.template });
    }
  }
  return out.map((x) => (members.has(x.text) ? { ...x, text: x.text.replace(PORTS, compactPorts(members.get(x.text)!)) } : x));
}

/** Settings that were added, removed or changed. Moving a line without changing it is not a difference. */
export function diffConfigs(before: string, after: string, platform: Platform): Change[] {
  const key = (s: Setting) => `${s.path}\n${s.text}`;
  const a = settings(before, platform);
  const b = settings(after, platform);
  const count = new Map<string, number>();
  a.forEach((s) => count.set(key(s), (count.get(key(s)) ?? 0) + 1));
  const added = b.filter((s) => {
    const n = count.get(key(s)) ?? 0;
    if (n) count.set(key(s), n - 1);
    return !n;
  });
  const removed = a.filter((s) => {
    const n = count.get(key(s)) ?? 0;
    if (n) count.set(key(s), n - 1);
    return n > 0;
  });

  const olds = group(removed);
  const changes: Change[] = [];
  for (const n of group(added)) {
    let best = -1;
    let score = 0.49;
    olds.forEach((o, i) => {
      const s = o.path === n.path && !/ (add|delete) ports? /.test(o.text) ? similarity(o.text, n.text) : 0;
      if (s > score) [best, score] = [i, s];
    });
    if (best >= 0) {
      changes.push({ kind: 'changed', path: n.path, before: olds[best].text, after: n.text });
      olds.splice(best, 1);
    } else {
      changes.push({ kind: 'added', path: n.path, after: n.text });
    }
  }
  return [...olds.map((o): Change => ({ kind: 'removed', path: o.path, before: o.text })), ...changes];
}

/** Replace passwords, keys and community names, so a comparison can be shown or shared. */
export function maskSecrets(line: string): string {
  const dots = '•••';
  return line
    .replace(/\b(encrypted|shared-secret|localized-key|hex|privacy|password|secret|authentication (?:md5|sha\d*)|(?:snmp-server )?community(?: (?:readonly|readwrite))?|key-string|psk|pre-shared-key|md5 key|key [0-9])((?: (?:[05789]|encrypted|hex|localized-key|aes(?: \d+)?|des|ascii-text|hexadecimal))*) ("[^"]*"|\S+)/gi, (all, word: string, middle: string, value: string) =>
      /^(all|sec-level|sec-model|user|group|recovery|min-length|max-age)$/i.test(value) ? all : `${word}${middle} ${dots}`,
    )
    .replace(/\b(password|secret|private-key|preshared-key|wpa2?-pre-shared-key|passphrase)=("[^"]*"|\S+)/gi, `$1=${dots}`)
    .replace(/^(configure account \S+ (?:encrypted )?)(\S+)$/i, `$1${dots}`)
    .replace(/^(create account (?:admin|user|lawful-intercept) \S+ (?:encrypted )?)(\S+)$/i, `$1${dots}`);
}
