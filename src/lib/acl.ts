/** Generate ACL / prefix-list / address-list lines from prefixes. */
import { exosName } from './exos';
import { formatIP } from './ip';
import { formatMaskV4, formatPrefix, formatWildcardV4, type Prefix } from './prefix';

export type AclStyle = 'exos-acl' | 'exos-route-policy' | 'cisco-standard' | 'cisco-extended' | 'cisco-prefix-list' | 'juniper-prefix-list' | 'mikrotik-address-list';

export const ACL_STYLES: { id: AclStyle; label: string }[] = [
  { id: 'exos-acl', label: 'ExtremeXOS ACL policy' },
  { id: 'exos-route-policy', label: 'ExtremeXOS routing policy (prefix list)' },
  { id: 'cisco-standard', label: 'Cisco IOS standard ACL' },
  { id: 'cisco-extended', label: 'Cisco IOS extended ACL' },
  { id: 'cisco-prefix-list', label: 'Cisco IOS prefix-list' },
  { id: 'juniper-prefix-list', label: 'Junos prefix-list' },
  { id: 'mikrotik-address-list', label: 'MikroTik address-list' },
];

export interface AclOptions {
  style: AclStyle;
  name: string;
  action: 'permit' | 'deny';
  /** Extended and EXOS ACLs: match the prefixes as source or destination. */
  match: 'source' | 'destination';
  /** Sequence numbering for prefix-lists and named ACLs (0 = omit). */
  seqStart: number;
  seqStep: number;
  /** EXOS ACLs: close a permit list with a deny, because EXOS forwards what no entry matches. */
  denyRest?: boolean;
}

/** Cisco address/wildcard operand: "any", "host x" or "x wildcard". */
export function ciscoV4Operand(p: Prefix): string {
  if (p.len === 0) return 'any';
  const addr = formatIP({ version: 4, value: p.network });
  if (p.len === 32) return `host ${addr}`;
  return `${addr} ${formatWildcardV4(p.len)}`;
}

export function ciscoV6Operand(p: Prefix): string {
  if (p.len === 0) return 'any';
  if (p.len === 128) return `host ${formatIP({ version: 6, value: p.network })}`;
  return formatPrefix(p);
}

const sanitizeName = (name: string, fallback: string) => name.trim().replace(/\s+/g, '_') || fallback;

export interface ExosPolicy {
  name: string;
  /** Content of the .pol file. */
  code: string;
  /** Commands that create, check and apply it. */
  apply: string;
}

export const exosEntry = (name: string, conditions: string[], action: string, match: 'all' | 'any' = 'all'): string =>
  [`entry ${name} {`, `    if match ${match} {`, ...conditions.map((c) => `        ${c};`), '    } then {', `        ${action};`, '    }', '}'].join('\n');

/** EXOS keeps ACLs and route filters in policy files, which are then applied by name. */
export function exosPolicies(prefixes: Prefix[], opts: AclOptions): ExosPolicy[] {
  const v4 = prefixes.filter((p) => p.version === 4);
  const v6 = prefixes.filter((p) => p.version === 6);
  const name = exosName(/^\d+$/.test(opts.name.trim()) ? `acl-${opts.name.trim()}` : opts.name, 'NET-TOOLS').slice(0, 29);

  if (opts.style === 'exos-route-policy') {
    // BGP does not accept IPv4 and IPv6 routes in the same policy file.
    return [v4, v6].flatMap((list, i): ExosPolicy[] => {
      if (!list.length) return [];
      const file = i && v4.length ? `${name}-V6` : name;
      const code = exosEntry(`${opts.action}-routes`, list.map((p) => `nlri ${formatPrefix(p)} exact`), opts.action, 'any');
      const family = i ? 'address-family ipv6-unicast ' : '';
      return [{ name: file, code, apply: [`edit policy ${file}`, `check policy ${file}`, `configure bgp neighbor <neighbor> ${family}route-policy in ${file}`].join('\n') }];
    });
  }

  if (!prefixes.length) return [];
  const field = `${opts.match}-address`;
  const start = opts.seqStart > 0 ? opts.seqStart : 1;
  const step = opts.seqStart > 0 ? Math.max(1, opts.seqStep) : 1;
  const entry = (p: Prefix, i: number) => exosEntry(`${opts.action}-${start + i * step}`, [`${field} ${formatPrefix(p)}`], opts.action);
  const close = opts.action === 'permit' && opts.denyRest;
  // All IPv4 entries come before all IPv6 entries: alternating them uses more ACL hardware slices.
  // The closing denies match IP only. An entry without conditions would also drop ARP.
  const entries = v4.map(entry);
  if (close && v4.length) entries.push(exosEntry('deny-rest', [`${field} 0.0.0.0/0`], 'deny'));
  entries.push(...v6.map((p, i) => entry(p, v4.length + i)));
  if (close && v6.length) {
    // Without ICMPv6 there is no neighbor discovery, and IPv6 stops working altogether.
    entries.push(exosEntry('permit-icmpv6', [`${field} ::/0`, 'protocol 58'], 'permit'), exosEntry('deny-rest-v6', [`${field} ::/0`], 'deny'));
  }
  return [{ name, code: entries.join('\n'), apply: [`edit policy ${name}`, `check policy ${name} access-list`, `configure access-list ${name} vlan <vlan> ingress`].join('\n') }];
}

/** Generate configuration lines. IPv4 and IPv6 prefixes are emitted in separate blocks. */
export function generateAcl(prefixes: Prefix[], opts: AclOptions): string {
  const v4 = prefixes.filter((p) => p.version === 4);
  const v6 = prefixes.filter((p) => p.version === 6);
  const name = sanitizeName(opts.name, 'NET-TOOLS');
  const numbered = /^\d+$/.test(name);
  const seq = (i: number) => (opts.seqStart > 0 ? `${opts.seqStart + i * Math.max(1, opts.seqStep)} ` : '');
  const out: string[] = [];

  switch (opts.style) {
    case 'exos-acl':
    case 'exos-route-policy':
      return exosPolicies(prefixes, opts)
        .map((p) => p.code)
        .join('\n\n');
    case 'cisco-standard':
    case 'cisco-extended': {
      const extended = opts.style === 'cisco-extended';
      const line = (p: Prefix) => {
        if (!extended) return `${opts.action} ${ciscoV4Operand(p)}`;
        const x = ciscoV4Operand(p);
        return opts.match === 'source' ? `${opts.action} ip ${x} any` : `${opts.action} ip any ${x}`;
      };
      if (v4.length) {
        if (numbered) {
          v4.forEach((p) => out.push(`access-list ${name} ${line(p)}`));
        } else {
          out.push(`ip access-list ${extended ? 'extended' : 'standard'} ${name}`);
          v4.forEach((p, i) => out.push(` ${seq(i)}${line(p)}`));
        }
      }
      if (v6.length) {
        if (out.length) out.push('!');
        // IPv6 access lists are always named and extended-style.
        out.push(`ipv6 access-list ${numbered ? `${name}-V6` : name}`);
        v6.forEach((p, i) => {
          const x = ciscoV6Operand(p);
          const body = opts.match === 'source' || !extended ? `ipv6 ${x} any` : `ipv6 any ${x}`;
          out.push(` ${opts.seqStart > 0 ? `sequence ${opts.seqStart + i * Math.max(1, opts.seqStep)} ` : ''}${opts.action} ${body}`);
        });
      }
      break;
    }
    case 'cisco-prefix-list':
      v4.forEach((p, i) => out.push(`ip prefix-list ${name} ${seq(i) ? 'seq ' + seq(i) : ''}${opts.action} ${formatPrefix(p)}`));
      v6.forEach((p, i) => out.push(`ipv6 prefix-list ${name} ${seq(i) ? 'seq ' + seq(i) : ''}${opts.action} ${formatPrefix(p)}`));
      break;
    case 'juniper-prefix-list':
      [...v4, ...v6].forEach((p) => out.push(`set policy-options prefix-list ${name} ${formatPrefix(p)}`));
      break;
    case 'mikrotik-address-list':
      if (v4.length) {
        out.push('/ip firewall address-list');
        v4.forEach((p) => out.push(`add list=${name} address=${formatPrefix(p)}`));
      }
      if (v6.length) {
        out.push('/ipv6 firewall address-list');
        v6.forEach((p) => out.push(`add list=${name} address=${formatPrefix(p)}`));
      }
      break;
  }
  return out.join('\n');
}

export interface MaskRow {
  len: number;
  mask: string;
  wildcard: string;
}

export const maskTable = (): MaskRow[] =>
  Array.from({ length: 33 }, (_, len) => ({ len, mask: formatMaskV4(len), wildcard: formatWildcardV4(len) }));
