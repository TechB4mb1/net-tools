/** Minimal ASN.1 DER reader and writer, plus PEM handling. Covers what X.509 and PKCS#10 need. */
import { ParseError } from './ip';

export type Bytes = Uint8Array<ArrayBuffer>;

export const TAG = {
  BOOLEAN: 0x01,
  INTEGER: 0x02,
  BIT_STRING: 0x03,
  OCTET_STRING: 0x04,
  OID: 0x06,
  UTF8: 0x0c,
  PRINTABLE: 0x13,
  TELETEX: 0x14,
  IA5: 0x16,
  UTC_TIME: 0x17,
  GENERALIZED_TIME: 0x18,
  UNIVERSAL: 0x1c,
  BMP: 0x1e,
  SEQUENCE: 0x30,
  SET: 0x31,
} as const;

/* ---------- Writing ---------- */

export function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export function tlv(tag: number, ...content: Uint8Array[]): Bytes {
  const body = concat(...content);
  const len: number[] = [];
  if (body.length < 0x80) len.push(body.length);
  else {
    for (let n = body.length; n > 0; n = Math.floor(n / 256)) len.unshift(n % 256);
    len.unshift(0x80 | len.length);
  }
  return concat(Uint8Array.from([tag, ...len]), body);
}

export function encodeOid(oid: string): Bytes {
  const [a, b, ...rest] = oid.split('.').map(Number);
  const out: number[] = [];
  for (let n of [a * 40 + b, ...rest]) {
    const group = [n % 128];
    while ((n = Math.floor(n / 128)) > 0) group.unshift((n % 128) | 0x80);
    out.push(...group);
  }
  return tlv(TAG.OID, Uint8Array.from(out));
}

export const utf8 = (s: string): Bytes => Uint8Array.from(new TextEncoder().encode(s));

/** Unsigned big-endian bytes to a DER INTEGER. */
export function encodeUnsigned(bytes: Uint8Array): Bytes {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  const b = bytes.subarray(i);
  return b[0] & 0x80 ? tlv(TAG.INTEGER, Uint8Array.of(0), b) : tlv(TAG.INTEGER, b);
}

/* ---------- Reading ---------- */

export interface Node {
  tag: number;
  /** Content bytes. */
  body: Bytes;
  /** The full element including tag and length. */
  raw: Bytes;
}

/** Read one element at `at`. Rejects indefinite lengths and anything running past the end. */
export function readNode(data: Bytes, at = 0): { node: Node; next: number } {
  const bad = () => new ParseError('The data is cut off or not valid DER');
  if (at + 2 > data.length) throw bad();
  const tag = data[at];
  if ((tag & 0x1f) === 0x1f) throw new ParseError('Unsupported ASN.1 tag');
  let len = data[at + 1];
  let start = at + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 4 || start + n > data.length) throw bad();
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + data[start + i];
    start += n;
  }
  const end = start + len;
  if (end > data.length) throw bad();
  return { node: { tag, body: data.subarray(start, end), raw: data.subarray(at, end) }, next: end };
}

export function children(node: Node): Node[] {
  const out: Node[] = [];
  let at = 0;
  while (at < node.body.length) {
    const r = readNode(node.body, at);
    out.push(r.node);
    at = r.next;
  }
  return out;
}

export function decodeOid(body: Uint8Array): string {
  const parts: bigint[] = [];
  let n = 0n;
  for (const b of body) {
    n = (n << 7n) | BigInt(b & 0x7f);
    if (!(b & 0x80)) {
      parts.push(n);
      n = 0n;
    }
  }
  if (!parts.length) throw new ParseError('Empty object identifier');
  const first = parts[0] < 40n ? 0n : parts[0] < 80n ? 1n : 2n;
  return [first, parts[0] - first * 40n, ...parts.slice(1)].join('.');
}

export function decodeString(node: Node): string {
  if (node.tag === TAG.BMP || node.tag === TAG.UNIVERSAL) {
    const width = node.tag === TAG.BMP ? 2 : 4;
    let s = '';
    for (let i = 0; i + width <= node.body.length; i += width) {
      let cp = 0;
      for (let j = 0; j < width; j++) cp = cp * 256 + node.body[i + j];
      s += cp <= 0x10ffff ? String.fromCodePoint(cp) : '\ufffd';
    }
    return s;
  }
  return new TextDecoder(node.tag === TAG.TELETEX ? 'latin1' : 'utf-8').decode(node.body);
}

export function decodeTime(node: Node): Date {
  const s = new TextDecoder().decode(node.body);
  const m =
    node.tag === TAG.UTC_TIME ? s.match(/^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/) : s.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) throw new ParseError(`Unreadable date "${s}"`);
  let year = Number(m[1]);
  if (node.tag === TAG.UTC_TIME) year += year >= 50 ? 1900 : 2000;
  return new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])));
}

export const hex = (b: Uint8Array, sep = ''): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(sep);

export const colonHex = (b: Uint8Array): string => hex(b, ':').toUpperCase();

/* ---------- PEM ---------- */

export interface PemBlock {
  label: string;
  /** Empty for private keys: their content is never decoded here. */
  der: Bytes;
}

export function base64Decode(text: string): Bytes {
  const clean = text.replace(/\s+/g, '');
  if (!clean || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) throw new ParseError('Not valid base64');
  try {
    return Uint8Array.from(atob(clean), (c) => c.charCodeAt(0));
  } catch {
    throw new ParseError('Not valid base64');
  }
}

export function toPem(label: string, der: Uint8Array): string {
  let bin = '';
  for (const b of der) bin += String.fromCharCode(b);
  return `-----BEGIN ${label}-----\n${btoa(bin).replace(/(.{64})(?!$)/g, '$1\n')}\n-----END ${label}-----\n`;
}

/** All PEM blocks in a text. Bare base64 without the BEGIN/END lines is read as one certificate. */
export function parsePem(text: string): PemBlock[] {
  const blocks = [...text.matchAll(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g)].map((m) => ({
    label: m[1],
    der: m[1].includes('PRIVATE KEY') ? new Uint8Array() : base64Decode(m[2]),
  }));
  if (blocks.length) return blocks;
  if (text.includes('-----BEGIN')) throw new ParseError('The END line is missing or does not match the BEGIN line');
  return text.trim() ? [{ label: 'CERTIFICATE', der: base64Decode(text) }] : [];
}
