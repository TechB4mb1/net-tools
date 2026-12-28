/** Decode X.509 certificates and PKCS#10 requests for display. Does not check signatures or trust. */
import { children, colonHex, decodeOid, decodeString, decodeTime, hex, parsePem, readNode, TAG, type Bytes, type Node } from './der';
import { formatIP, parseIP, ParseError } from './ip';

const OIDS: Record<string, string> = {
  '2.5.4.3': 'CN',
  '2.5.4.4': 'SN',
  '2.5.4.5': 'serialNumber',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.9': 'street',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '2.5.4.12': 'title',
  '2.5.4.15': 'businessCategory',
  '2.5.4.17': 'postalCode',
  '2.5.4.42': 'GN',
  '2.5.4.97': 'organizationIdentifier',
  '0.9.2342.19200300.100.1.1': 'UID',
  '0.9.2342.19200300.100.1.25': 'DC',
  '1.2.840.113549.1.9.1': 'emailAddress',
  '1.3.6.1.4.1.311.60.2.1.1': 'jurisdictionL',
  '1.3.6.1.4.1.311.60.2.1.2': 'jurisdictionST',
  '1.3.6.1.4.1.311.60.2.1.3': 'jurisdictionC',
  '1.2.840.113549.1.1.1': 'RSA',
  '1.2.840.113549.1.1.4': 'RSA with MD5',
  '1.2.840.113549.1.1.5': 'RSA with SHA-1',
  '1.2.840.113549.1.1.10': 'RSA-PSS',
  '1.2.840.113549.1.1.11': 'RSA with SHA-256',
  '1.2.840.113549.1.1.12': 'RSA with SHA-384',
  '1.2.840.113549.1.1.13': 'RSA with SHA-512',
  '1.2.840.10045.2.1': 'EC',
  '1.2.840.10045.3.1.7': 'P-256',
  '1.3.132.0.34': 'P-384',
  '1.3.132.0.35': 'P-521',
  '1.3.132.0.10': 'secp256k1',
  '1.2.840.10045.4.1': 'ECDSA with SHA-1',
  '1.2.840.10045.4.3.2': 'ECDSA with SHA-256',
  '1.2.840.10045.4.3.3': 'ECDSA with SHA-384',
  '1.2.840.10045.4.3.4': 'ECDSA with SHA-512',
  '1.3.101.112': 'Ed25519',
  '1.3.101.113': 'Ed448',
  '2.16.840.1.101.3.4.3.17': 'ML-DSA-44',
  '2.16.840.1.101.3.4.3.18': 'ML-DSA-65',
  '2.16.840.1.101.3.4.3.19': 'ML-DSA-87',
  '1.3.6.1.5.5.7.3.1': 'Server authentication',
  '1.3.6.1.5.5.7.3.2': 'Client authentication',
  '1.3.6.1.5.5.7.3.3': 'Code signing',
  '1.3.6.1.5.5.7.3.4': 'E-mail protection',
  '1.3.6.1.5.5.7.3.8': 'Time stamping',
  '1.3.6.1.5.5.7.3.9': 'OCSP signing',
  '1.3.6.1.4.1.311.10.3.4': 'Encrypting File System',
  '1.3.6.1.4.1.311.20.2.2': 'Smart card logon',
  '1.3.6.1.5.2.3.5': 'Kerberos KDC',
  '2.5.29.37.0': 'Any purpose',
  '2.23.140.1.2.1': 'Domain validated',
  '2.23.140.1.2.2': 'Organization validated',
  '2.23.140.1.2.3': 'Individual validated',
  '2.23.140.1.1': 'Extended validation',
  '2.5.29.9': 'Subject directory attributes',
  '2.5.29.14': 'Subject key identifier',
  '2.5.29.15': 'Key usage',
  '2.5.29.17': 'Subject alternative names',
  '2.5.29.18': 'Issuer alternative names',
  '2.5.29.19': 'Basic constraints',
  '2.5.29.30': 'Name constraints',
  '2.5.29.31': 'CRL distribution points',
  '2.5.29.32': 'Certificate policies',
  '2.5.29.33': 'Policy mappings',
  '2.5.29.35': 'Authority key identifier',
  '2.5.29.36': 'Policy constraints',
  '2.5.29.37': 'Extended key usage',
  '1.3.6.1.5.5.7.1.1': 'Authority information access',
  '1.3.6.1.5.5.7.1.24': 'TLS feature (OCSP must-staple)',
  '1.3.6.1.4.1.11129.2.4.2': 'Certificate transparency timestamps',
  '1.3.6.1.4.1.311.20.2': 'Microsoft certificate template name',
  '1.3.6.1.4.1.311.21.7': 'Microsoft certificate template',
  '1.3.6.1.4.1.311.21.10': 'Microsoft application policies',
  '1.3.6.1.4.1.311.25.2': 'Microsoft SID',
};

const oidName = (oid: string): string => OIDS[oid] ?? oid;

const KEY_USAGE = ['Digital signature', 'Non-repudiation', 'Key encipherment', 'Data encipherment', 'Key agreement', 'Certificate signing', 'CRL signing', 'Encipher only', 'Decipher only'];

export interface AltName {
  type: string;
  value: string;
}

export interface PublicKeyInfo {
  algorithm: string;
  bits?: number;
  spki: Bytes;
}

export interface Decoded {
  kind: 'certificate' | 'request';
  der: Bytes;
  subject: string;
  commonName?: string;
  /** Raw DER of the names, for matching issuer to subject. */
  subjectRaw: string;
  key: PublicKeyInfo;
  signatureAlgorithm: string;
  altNames: AltName[];
  keyUsage: string[];
  extendedKeyUsage: string[];
  isCa: boolean;
  pathLength?: number;
  subjectKeyId?: string;
  authorityKeyId?: string;
  /** Certificates only. */
  version?: number;
  serial?: string;
  issuer?: string;
  issuerRaw?: string;
  notBefore?: Date;
  notAfter?: Date;
  ocsp: string[];
  caIssuers: string[];
  crls: string[];
  policies: string[];
  otherExtensions: string[];
}

/** Child at `i`, or a readable error instead of a crash on malformed input. */
function at(nodes: Node[], i: number): Node {
  const n = nodes[i];
  if (!n) throw new ParseError('The structure is incomplete');
  return n;
}

function decodeName(node: Node): { text: string; cn?: string } {
  let cn: string | undefined;
  const parts = children(node).map((rdn) =>
    children(rdn)
      .map((attr) => {
        const [oid, value] = children(attr);
        if (!oid || !value) throw new ParseError('A name entry is incomplete');
        const name = oidName(decodeOid(oid.body));
        const text = decodeString(value);
        if (name === 'CN') cn = text;
        return `${name}=${text}`;
      })
      .join(' + '),
  );
  return { text: parts.join(', '), cn };
}

function decodeKey(node: Node): PublicKeyInfo {
  const [alg, bits] = children(node);
  if (!alg || !bits) throw new ParseError('The public key is incomplete');
  const [oid, params] = children(alg);
  const name = oidName(decodeOid(at([oid], 0).body));
  if (name === 'RSA' || name === 'RSA-PSS') {
    const modulus = at(children(readNode(bits.body, 1).node), 0).body;
    let i = 0;
    while (i < modulus.length - 1 && modulus[i] === 0) i++;
    const size = (modulus.length - i) * 8 - Math.clz32(modulus[i]) + 24;
    return { algorithm: name, bits: size, spki: node.raw };
  }
  if (name === 'EC' && params?.tag === TAG.OID) {
    const curve = oidName(decodeOid(params.body));
    const size = { 'P-256': 256, 'P-384': 384, 'P-521': 521, secp256k1: 256 }[curve];
    return { algorithm: `ECDSA ${curve}`, bits: size, spki: node.raw };
  }
  return { algorithm: name, spki: node.raw };
}

function ipFromBytes(b: Uint8Array): string {
  if (b.length !== 4 && b.length !== 16) return hex(b);
  return formatIP({ version: b.length === 4 ? 4 : 6, value: b.reduce((n, x) => (n << 8n) | BigInt(x), 0n) });
}

function decodeGeneralName(n: Node): AltName {
  const text = () => new TextDecoder().decode(n.body);
  switch (n.tag) {
    case 0x81:
      return { type: 'E-mail', value: text() };
    case 0x82:
      return { type: 'DNS', value: text() };
    case 0x86:
      return { type: 'URI', value: text() };
    case 0x87:
      return { type: 'IP', value: ipFromBytes(n.body) };
    case 0xa4:
      return { type: 'Directory', value: decodeName(readNode(n.body).node).text };
    case 0x88:
      return { type: 'OID', value: decodeOid(n.body) };
    case 0xa0: {
      const [oid, wrapped] = children(n);
      const id = decodeOid(at([oid], 0).body);
      const inner = wrapped?.body.length ? readNode(wrapped.body).node : undefined;
      return { type: id === '1.3.6.1.4.1.311.20.2.3' ? 'UPN' : `Other (${id})`, value: inner ? decodeString(inner) : '' };
    }
    default:
      return { type: 'Other', value: hex(n.body) };
  }
}

function readExtensions(list: Node, out: Decoded) {
  for (const ext of children(list)) {
    const parts = children(ext);
    const oid = decodeOid(at(parts, 0).body);
    const value = readNode(at(parts, parts.length - 1).body).node;
    switch (oid) {
      case '2.5.29.17':
        out.altNames = children(value).map(decodeGeneralName);
        break;
      case '2.5.29.15':
        out.keyUsage = KEY_USAGE.filter((_, i) => (value.body[1 + (i >> 3)] ?? 0) & (0x80 >> (i & 7)));
        break;
      case '2.5.29.37':
        out.extendedKeyUsage = children(value).map((n) => oidName(decodeOid(n.body)));
        break;
      case '2.5.29.19': {
        const c = children(value);
        out.isCa = c[0]?.tag === TAG.BOOLEAN && c[0].body[0] !== 0;
        const len = c.find((n) => n.tag === TAG.INTEGER);
        if (len) out.pathLength = Number(`0x${hex(len.body)}`);
        break;
      }
      case '2.5.29.14':
        out.subjectKeyId = colonHex(value.body);
        break;
      case '2.5.29.35': {
        const id = children(value).find((n) => n.tag === 0x80);
        if (id) out.authorityKeyId = colonHex(id.body);
        break;
      }
      case '1.3.6.1.5.5.7.1.1':
        for (const d of children(value)) {
          const [method, loc] = children(d);
          if (loc?.tag !== 0x86) continue;
          const id = decodeOid(method.body);
          const uri = decodeGeneralName(loc).value;
          if (id === '1.3.6.1.5.5.7.48.1') out.ocsp.push(uri);
          else if (id === '1.3.6.1.5.5.7.48.2') out.caIssuers.push(uri);
        }
        break;
      case '2.5.29.31':
        for (const dp of children(value)) {
          const name = children(dp).find((n) => n.tag === 0xa0);
          const full = name && children(name).find((n) => n.tag === 0xa0);
          if (full) out.crls.push(...children(full).map((n) => decodeGeneralName(n).value));
        }
        break;
      case '2.5.29.32':
        out.policies = children(value).map((p) => oidName(decodeOid(at(children(p), 0).body)));
        break;
      default:
        out.otherExtensions.push(oidName(oid));
    }
  }
}

const emptyLists = () => ({
  altNames: [],
  keyUsage: [],
  extendedKeyUsage: [],
  ocsp: [],
  caIssuers: [],
  crls: [],
  policies: [],
  otherExtensions: [],
  isCa: false,
});

function outer(der: Bytes): { body: Node[]; algorithm: string } {
  const top = readNode(der).node;
  if (top.tag !== TAG.SEQUENCE) throw new ParseError('This is not a certificate or request');
  const parts = children(top);
  if (parts.length !== 3 || parts[0].tag !== TAG.SEQUENCE || parts[1].tag !== TAG.SEQUENCE) throw new ParseError('This is not a certificate or request');
  return { body: children(parts[0]), algorithm: oidName(decodeOid(at(children(parts[1]), 0).body)) };
}

export function decodeCertificate(der: Bytes): Decoded {
  const { body, algorithm } = outer(der);
  const hasVersion = body[0]?.tag === 0xa0;
  const f = hasVersion ? body.slice(1) : body;
  const [notBefore, notAfter] = children(at(f, 3));
  const subject = decodeName(at(f, 4));
  const out: Decoded = {
    ...emptyLists(),
    kind: 'certificate',
    der,
    version: hasVersion ? readNode(body[0].body).node.body[0] + 1 : 1,
    serial: colonHex(at(f, 0).body),
    signatureAlgorithm: algorithm,
    issuer: decodeName(at(f, 2)).text,
    issuerRaw: hex(f[2].raw),
    notBefore: decodeTime(at([notBefore], 0)),
    notAfter: decodeTime(at([notAfter], 0)),
    subject: subject.text,
    commonName: subject.cn,
    subjectRaw: hex(f[4].raw),
    key: decodeKey(at(f, 5)),
  };
  const ext = f.slice(6).find((n) => n.tag === 0xa3);
  if (ext) readExtensions(readNode(ext.body).node, out);
  return out;
}

export function decodeRequest(der: Bytes): Decoded {
  const { body, algorithm } = outer(der);
  const subject = decodeName(at(body, 1));
  const out: Decoded = {
    ...emptyLists(),
    kind: 'request',
    der,
    signatureAlgorithm: algorithm,
    subject: subject.text,
    commonName: subject.cn,
    subjectRaw: hex(body[1].raw),
    key: decodeKey(at(body, 2)),
  };
  for (const attr of body[3]?.tag === 0xa0 ? children(body[3]) : []) {
    const [oid, set] = children(attr);
    if (set && decodeOid(oid.body) === '1.2.840.113549.1.9.14') readExtensions(readNode(set.body).node, out);
  }
  return out;
}

export interface DecodedInput {
  items: Decoded[];
  errors: string[];
  /** The input held a private key, which was ignored. */
  privateKey: boolean;
}

export function decodeText(text: string): DecodedInput {
  const out: DecodedInput = { items: [], errors: [], privateKey: false };
  let blocks;
  try {
    blocks = parsePem(text);
  } catch (e) {
    return { ...out, errors: [(e as Error).message] };
  }
  blocks.forEach((b, i) => {
    const where = blocks.length > 1 ? `Block ${i + 1}: ` : '';
    try {
      if (b.label.includes('PRIVATE KEY')) out.privateKey = true;
      else if (/^(NEW )?CERTIFICATE REQUEST$/.test(b.label)) out.items.push(decodeRequest(b.der));
      else if (/^((X509|TRUSTED) )?CERTIFICATE$/.test(b.label)) out.items.push(decodeCertificate(b.der));
      else out.errors.push(`${where}"${b.label}" is not supported. Paste certificates or signing requests.`);
    } catch (e) {
      out.errors.push(where + (e instanceof ParseError ? e.message : 'The data could not be read'));
    }
  });
  return out;
}

/** Does the certificate cover this host name or address? Follows RFC 6125: SANs only, wildcard for one label. */
export function matchesHost(c: Decoded, host: string): boolean {
  const h = host.trim().toLowerCase().replace(/\.$/, '');
  try {
    const ip = formatIP(parseIP(h));
    return c.altNames.some((n) => n.type === 'IP' && n.value === ip);
  } catch {
    /* a name, not an address */
  }
  return c.altNames.some((n) => {
    if (n.type !== 'DNS') return false;
    const v = n.value.toLowerCase();
    if (!v.startsWith('*.')) return v === h;
    const dot = h.indexOf('.');
    return dot > 0 && h.slice(dot) === v.slice(1);
  });
}

export const isSelfIssued = (c: Decoded): boolean => c.kind === 'certificate' && c.subjectRaw === c.issuerRaw;

const DAY = 86_400_000;

export function validity(c: Decoded, now: Date): { state: 'valid' | 'expiring' | 'expired' | 'future'; days: number; text: string } {
  const left = c.notAfter!.getTime() - now.getTime();
  const plural = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
  if (c.notBefore!.getTime() > now.getTime()) {
    const days = Math.ceil((c.notBefore!.getTime() - now.getTime()) / DAY);
    return { state: 'future', days, text: `Not valid yet, starts in ${plural(days)}` };
  }
  if (left < 0) {
    const days = Math.floor(-left / DAY);
    return { state: 'expired', days, text: days ? `Expired ${plural(days)} ago` : 'Expired today' };
  }
  const days = Math.floor(left / DAY);
  const text = days ? `${plural(days)} left` : 'Expires within a day';
  return { state: days < 30 ? 'expiring' : 'valid', days, text };
}

/**
 * Longest lifetime in days of a publicly trusted TLS server certificate, by issue date.
 * CA/Browser Forum Baseline Requirements, ballot SC-081v3.
 */
export const LIFETIME_LIMITS = [
  { from: '2020-09-01', days: 398 },
  { from: '2026-03-15', days: 200 },
  { from: '2027-03-15', days: 100 },
  { from: '2029-03-15', days: 47 },
];

const limitOn = (date: Date) => LIFETIME_LIMITS.filter((l) => date.getTime() >= Date.parse(l.from)).at(-1)?.days;

/** Whole or started days, counting the last second, as the Baseline Requirements do. */
export const lifetimeDays = (c: Decoded): number => Math.ceil((c.notAfter!.getTime() - c.notBefore!.getTime() + 1000) / DAY);

/** For server certificates: is the lifetime too long, and how long may the next one be? */
export function lifetimeNotes(c: Decoded, now: Date): { tone: 'info' | 'warn'; text: string }[] {
  if (c.kind !== 'certificate' || c.isCa || isSelfIssued(c) || !c.extendedKeyUsage.some((u) => /server/i.test(u))) return [];
  const days = lifetimeDays(c);
  const limit = limitOn(c.notBefore!);
  if (limit && days > limit) {
    return [{ tone: 'warn', text: `Valid for ${days} days. Public CAs could issue at most ${limit} days on that date, so browsers accept this only from a private CA you installed yourself.` }];
  }
  // The next certificate is due around the expiry date, when a shorter limit may apply.
  const renewal = c.notAfter!.getTime() > now.getTime() ? c.notAfter! : now;
  const next = limitOn(renewal);
  return next && next < days ? [{ tone: 'info', text: `The replacement can be valid for at most ${next} days if it comes from a public CA. This one has ${days}. Plan for automatic renewal.` }] : [];
}

/** Things worth pointing out to someone checking a certificate. */
export function findings(c: Decoded): string[] {
  const out: string[] = [];
  if (/SHA-1|MD5/.test(c.signatureAlgorithm) && !isSelfIssued(c)) out.push(`Signed with ${c.signatureAlgorithm}, which modern clients reject.`);
  if (c.key.algorithm.startsWith('RSA') && c.key.bits && c.key.bits < 2048) out.push(`The RSA key has only ${c.key.bits} bits. 2048 is the minimum today.`);
  if (!c.isCa && !c.altNames.length) out.push('No subject alternative names. Browsers ignore the common name and will reject it for HTTPS.');
  return out;
}

/** Notes about the order of a pasted chain. Compares names only. */
export function chainNotes(items: Decoded[]): string[] {
  const certs = items.filter((i) => i.kind === 'certificate');
  const out: string[] = [];
  for (let i = 0; i + 1 < certs.length; i++) {
    if (certs[i].issuerRaw !== certs[i + 1].subjectRaw) {
      out.push(`Certificate ${i + 1} was not issued by certificate ${i + 2}. Servers must send the chain in order: server certificate first, then each issuer.`);
    }
  }
  return out;
}
