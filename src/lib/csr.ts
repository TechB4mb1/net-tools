/** Key pair and PKCS#10 certificate signing request generation with the browser's Web Crypto API. */
import { concat, encodeOid, encodeUnsigned, TAG, tlv, toPem, utf8, type Bytes } from './der';
import { bitsOf, formatIP, parseIP, ParseError } from './ip';

export interface CsrSubject {
  cn: string;
  o: string;
  ou: string;
  l: string;
  st: string;
  c: string;
}

export type San = { type: 'dns' | 'ip' | 'email'; value: string };

export const KEY_TYPES = [
  { value: 'ec-p256', label: 'ECDSA P-256 (fast, modern)', openssl: 'ec -pkeyopt ec_paramgen_curve:P-256' },
  { value: 'ec-p384', label: 'ECDSA P-384', openssl: 'ec -pkeyopt ec_paramgen_curve:P-384' },
  { value: 'rsa-2048', label: 'RSA 2048 (widest support)', openssl: 'rsa:2048' },
  { value: 'rsa-3072', label: 'RSA 3072', openssl: 'rsa:3072' },
  { value: 'rsa-4096', label: 'RSA 4096 (slow)', openssl: 'rsa:4096' },
] as const;

export type KeyType = (typeof KEY_TYPES)[number]['value'];

export const USAGES = [
  { value: 'server', label: 'Server (HTTPS, RADIUS, VPN gateway)', eku: ['serverAuth'] },
  { value: 'client', label: 'Client (802.1X, mutual TLS)', eku: ['clientAuth'] },
  { value: 'both', label: 'Server and client', eku: ['serverAuth', 'clientAuth'] },
] as const;

export type Usage = (typeof USAGES)[number]['value'];

export interface CsrRequest {
  subject: CsrSubject;
  sans: San[];
  keyType: KeyType;
  usage: Usage;
}

const SUBJECT_FIELDS: { key: keyof CsrSubject; name: string; oid: string; max: number }[] = [
  { key: 'c', name: 'C', oid: '2.5.4.6', max: 2 },
  { key: 'st', name: 'ST', oid: '2.5.4.8', max: 128 },
  { key: 'l', name: 'L', oid: '2.5.4.7', max: 128 },
  { key: 'o', name: 'O', oid: '2.5.4.10', max: 64 },
  { key: 'ou', name: 'OU', oid: '2.5.4.11', max: 64 },
  { key: 'cn', name: 'CN', oid: '2.5.4.3', max: 64 },
];

const EKU_OID = { serverAuth: '1.3.6.1.5.5.7.3.1', clientAuth: '1.3.6.1.5.5.7.3.2' };

/** Normalize a DNS name: lower case, international names to punycode, wildcard only as the first label. */
export function normalizeDnsName(input: string): string {
  const wildcard = input.startsWith('*.');
  const rest = wildcard ? input.slice(2) : input;
  let host = '';
  if (!/[\s/:@?#\\%]/.test(rest)) {
    try {
      host = new URL(`http://${rest}`).hostname;
    } catch {
      /* reported below */
    }
  }
  const labels = host.split('.');
  const ok = host.length > 0 && host.length <= 253 && labels.every((l) => /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) && !/^\d+$/.test(labels[labels.length - 1]);
  if (!ok) throw new ParseError(`"${input}" is not a valid DNS name`);
  return (wildcard ? '*.' : '') + host;
}

/** Classify an entry as an IP address, an e-mail address or a DNS name. */
export function parseSan(input: string): San {
  const t = input.trim();
  if (/^[\d.]+$/.test(t) || t.includes(':')) return { type: 'ip', value: formatIP(parseIP(t)) };
  const at = t.lastIndexOf('@');
  if (at >= 0) {
    if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(t.slice(0, at))) throw new ParseError(`"${t}" is not a valid e-mail address`);
    return { type: 'email', value: `${t.slice(0, at)}@${normalizeDnsName(t.slice(at + 1))}` };
  }
  return { type: 'dns', value: normalizeDnsName(t) };
}

/** The common name is repeated as a SAN when it is a name or address, because clients ignore the CN. */
export function effectiveSans(cn: string, sans: San[]): San[] {
  let fromCn: San[] = [];
  try {
    if (cn.includes('.')) fromCn = [parseSan(cn)];
  } catch {
    /* a free-text CN such as "Core switch 1" */
  }
  const seen = new Set<string>();
  return [...fromCn, ...sans].filter((s) => {
    const k = `${s.type}:${s.value}`;
    return !seen.has(k) && !!seen.add(k);
  });
}

export function validateRequest(r: CsrRequest): string[] {
  const errors: string[] = [];
  for (const f of SUBJECT_FIELDS) {
    const v = r.subject[f.key].trim();
    if (/[\u0000-\u001f\u007f]/.test(v)) errors.push(`${f.name} contains control characters`);
    if (f.key === 'c' ? v && !/^[A-Za-z]{2}$/.test(v) : [...v].length > f.max) {
      errors.push(f.key === 'c' ? 'Country must be a two-letter code, e.g. DE' : `${f.name} can have at most ${f.max} characters`);
    }
  }
  if (!r.subject.cn.trim() && !r.sans.length) errors.push('Enter a common name or at least one alternative name');
  return errors;
}

const subjectValue = (s: CsrSubject, key: keyof CsrSubject): string => (key === 'c' ? s.c.trim().toUpperCase() : s[key].trim());

function encodeSubject(s: CsrSubject): Bytes {
  const rdns = SUBJECT_FIELDS.filter((f) => s[f.key].trim()).map((f) =>
    tlv(TAG.SET, tlv(TAG.SEQUENCE, encodeOid(f.oid), tlv(f.key === 'c' ? TAG.PRINTABLE : TAG.UTF8, utf8(subjectValue(s, f.key))))),
  );
  return tlv(TAG.SEQUENCE, ...rdns);
}

function encodeSan(s: San): Bytes {
  if (s.type === 'email') return tlv(0x81, utf8(s.value));
  if (s.type === 'dns') return tlv(0x82, utf8(s.value));
  const ip = parseIP(s.value);
  const n = bitsOf(ip.version) / 8;
  return tlv(0x87, Uint8Array.from({ length: n }, (_, i) => Number((ip.value >> BigInt(8 * (n - 1 - i))) & 0xffn)));
}

function encodeExtensions(r: CsrRequest): Bytes {
  const ext = (oid: string, critical: boolean, value: Bytes) =>
    tlv(TAG.SEQUENCE, encodeOid(oid), ...(critical ? [tlv(TAG.BOOLEAN, Uint8Array.of(0xff))] : []), tlv(TAG.OCTET_STRING, value));
  // digitalSignature, plus keyEncipherment for RSA key exchange.
  const keyUsage = r.keyType.startsWith('rsa') ? Uint8Array.of(5, 0xa0) : Uint8Array.of(7, 0x80);
  const eku = USAGES.find((u) => u.value === r.usage)!.eku;
  const sans = effectiveSans(r.subject.cn.trim(), r.sans);
  const list = [
    ext('2.5.29.15', true, tlv(TAG.BIT_STRING, keyUsage)),
    ext('2.5.29.37', false, tlv(TAG.SEQUENCE, ...eku.map((e) => encodeOid(EKU_OID[e])))),
  ];
  if (sans.length) list.push(ext('2.5.29.17', false, tlv(TAG.SEQUENCE, ...sans.map(encodeSan))));
  return tlv(TAG.SEQUENCE, ...list);
}

/** Web Crypto returns ECDSA signatures as r||s; X.509 needs a DER sequence. */
export function ecdsaToDer(sig: Uint8Array): Bytes {
  const half = sig.length / 2;
  return tlv(TAG.SEQUENCE, encodeUnsigned(sig.subarray(0, half)), encodeUnsigned(sig.subarray(half)));
}

export interface CsrResult {
  csr: string;
  privateKey: string;
}

export async function generateCsr(r: CsrRequest): Promise<CsrResult> {
  const errors = validateRequest(r);
  if (errors.length) throw new ParseError(errors[0]);
  const rsa = r.keyType.startsWith('rsa');
  const hash = r.keyType === 'ec-p384' ? 'SHA-384' : 'SHA-256';
  const keyAlg = rsa
    ? { name: 'RSASSA-PKCS1-v1_5', modulusLength: Number(r.keyType.slice(4)), publicExponent: Uint8Array.of(1, 0, 1), hash }
    : { name: 'ECDSA', namedCurve: r.keyType === 'ec-p384' ? 'P-384' : 'P-256' };
  const pair = await crypto.subtle.generateKey(keyAlg, true, ['sign', 'verify']);
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));

  const attributes = tlv(0xa0, tlv(TAG.SEQUENCE, encodeOid('1.2.840.113549.1.9.14'), tlv(TAG.SET, encodeExtensions(r))));
  const info = tlv(TAG.SEQUENCE, tlv(TAG.INTEGER, Uint8Array.of(0)), encodeSubject(r.subject), spki, attributes);
  const raw = new Uint8Array(await crypto.subtle.sign(rsa ? 'RSASSA-PKCS1-v1_5' : { name: 'ECDSA', hash }, pair.privateKey, info));
  const algorithm = rsa
    ? tlv(TAG.SEQUENCE, encodeOid('1.2.840.113549.1.1.11'), Uint8Array.of(5, 0))
    : tlv(TAG.SEQUENCE, encodeOid(hash === 'SHA-384' ? '1.2.840.10045.4.3.3' : '1.2.840.10045.4.3.2'));
  const signature = tlv(TAG.BIT_STRING, concat(Uint8Array.of(0), rsa ? raw : ecdsaToDer(raw)));
  return { csr: toPem('CERTIFICATE REQUEST', tlv(TAG.SEQUENCE, info, algorithm, signature)), privateKey: toPem('PRIVATE KEY', pkcs8) };
}

const shellQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/** File name stem taken from the common name, safe on every system. */
export const fileStem = (name: string): string =>
  name
    .replace(/^\*\./, 'wildcard.')
    .replace(/[^A-Za-z0-9.-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 80) || 'request';

/** The same request as an OpenSSL command, for creating the key directly on the server (bash). */
export function opensslCommand(r: CsrRequest): string {
  const stem = fileStem(r.subject.cn.trim() || r.sans[0]?.value || '');
  const subj = SUBJECT_FIELDS.filter((f) => r.subject[f.key].trim())
    .map((f) => `/${f.name}=${subjectValue(r.subject, f.key).replace(/([\\/+])/g, '\\$1')}`)
    .join('');
  const sans = effectiveSans(r.subject.cn.trim(), r.sans).map((s) => `${s.type === 'dns' ? 'DNS' : s.type === 'ip' ? 'IP' : 'email'}:${s.value}`);
  const usage = r.keyType.startsWith('rsa') ? 'digitalSignature,keyEncipherment' : 'digitalSignature';
  const eku = USAGES.find((u) => u.value === r.usage)!.eku.join(',');
  return [
    `openssl req -new -newkey ${KEY_TYPES.find((k) => k.value === r.keyType)!.openssl} -nodes`,
    `-keyout ${stem}.key -out ${stem}.csr -utf8`,
    `-subj ${shellQuote(subj || '/')}`,
    `-addext ${shellQuote(`keyUsage=critical,${usage}`)}`,
    `-addext ${shellQuote(`extendedKeyUsage=${eku}`)}`,
    ...(sans.length ? [`-addext ${shellQuote(`subjectAltName=${sans.join(',')}`)}`] : []),
  ].join(' \\\n  ');
}
