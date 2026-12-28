import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { effectiveSans, fileStem, generateCsr, KEY_TYPES, normalizeDnsName, opensslCommand, parseSan, validateRequest, type CsrRequest } from './csr';
import { decodeOid, encodeOid, encodeUnsigned, hex, parsePem, readNode } from './der';
import { chainNotes, decodeText, findings, isSelfIssued, lifetimeDays, lifetimeNotes, matchesHost, validity, type Decoded } from './x509';

const request = (over: Partial<CsrRequest> = {}): CsrRequest => ({
  subject: { cn: 'www.example.com', o: "Müller's Netz/Werk + Co", ou: '', l: 'Berlin', st: '', c: 'de' },
  sans: ['example.com', '*.lab.example.com', '10.0.0.5', '2001:db8::1', 'noc@example.com'].map(parseSan),
  keyType: 'ec-p256',
  usage: 'both',
  ...over,
});

describe('DER', () => {
  it('round-trips object identifiers', () => {
    for (const oid of ['2.5.4.3', '1.2.840.113549.1.1.11', '2.23.140.1.2.1', '0.9.2342.19200300.100.1.25']) {
      expect(decodeOid(readNode(encodeOid(oid)).node.body)).toBe(oid);
    }
  });
  it('encodes unsigned integers minimally', () => {
    expect(hex(encodeUnsigned(Uint8Array.of(0, 0, 0x80)))).toBe('02020080');
    expect(hex(encodeUnsigned(Uint8Array.of(0, 0x7f)))).toBe('02017f');
    expect(hex(encodeUnsigned(Uint8Array.of(0, 0)))).toBe('020100');
  });
  it('rejects data that runs past the end', () => {
    expect(() => readNode(Uint8Array.of(0x30, 0x05, 0x01))).toThrow();
    expect(() => readNode(Uint8Array.of(0x30, 0x80, 0, 0))).toThrow();
    expect(() => readNode(Uint8Array.of())).toThrow();
  });
  it('never decodes private keys', () => {
    expect(parsePem('-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----')[0].der.length).toBe(0);
  });
});

describe('CSR input', () => {
  it('classifies alternative names', () => {
    expect(parseSan('Example.COM')).toEqual({ type: 'dns', value: 'example.com' });
    expect(parseSan('münchen.example')).toEqual({ type: 'dns', value: 'xn--mnchen-3ya.example' });
    expect(parseSan('2001:DB8:0::1')).toEqual({ type: 'ip', value: '2001:db8::1' });
    expect(parseSan('noc@Example.com')).toEqual({ type: 'email', value: 'noc@example.com' });
    for (const bad of ['10.0.0.256', 'a b.com', 'https://example.com', '-x.com', 'a.*.com', 'example.com/x']) expect(() => parseSan(bad), bad).toThrow();
  });
  it('accepts wildcards only as the first label', () => {
    expect(normalizeDnsName('*.example.com')).toBe('*.example.com');
    expect(() => normalizeDnsName('*.*.example.com')).toThrow();
  });
  it('repeats a host-like common name as a SAN once', () => {
    expect(effectiveSans('a.example', [parseSan('a.example'), parseSan('b.example')]).map((s) => s.value)).toEqual(['a.example', 'b.example']);
    expect(effectiveSans('Core switch 1', [])).toEqual([]);
  });
  it('validates the subject', () => {
    expect(validateRequest(request())).toEqual([]);
    const s = request().subject;
    expect(validateRequest(request({ subject: { ...s, c: 'Germany' } }))).toHaveLength(1);
    expect(validateRequest(request({ subject: { ...s, cn: 'x'.repeat(65) } }))).toHaveLength(1);
    expect(validateRequest(request({ subject: { ...s, cn: '' }, sans: [] }))).toHaveLength(1);
  });
  it('makes safe file names', () => {
    expect(fileStem('*.example.com')).toBe('wildcard.example.com');
    expect(fileStem('../../etc/x; rm')).toBe('etc-x-rm');
    expect(fileStem('')).toBe('request');
  });
});

describe('decoding a generated request', () => {
  it('returns what was put in', async () => {
    const { csr, privateKey } = await generateCsr(request());
    expect(privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----\n/);
    const d = decodeText(csr + privateKey);
    expect(d.errors).toEqual([]);
    expect(d.privateKey).toBe(true);
    const r = d.items[0];
    expect(r.kind).toBe('request');
    expect(r.subject).toBe("C=DE, L=Berlin, O=Müller's Netz/Werk + Co, CN=www.example.com");
    expect(r.key).toMatchObject({ algorithm: 'ECDSA P-256', bits: 256 });
    expect(r.altNames.map((n) => `${n.type}:${n.value}`)).toEqual([
      'DNS:www.example.com',
      'DNS:example.com',
      'DNS:*.lab.example.com',
      'IP:10.0.0.5',
      'IP:2001:db8::1',
      'E-mail:noc@example.com',
    ]);
    expect(r.keyUsage).toEqual(['Digital signature']);
    expect(r.extendedKeyUsage).toEqual(['Server authentication', 'Client authentication']);
  });
});

describe('unreadable input', () => {
  it('reports an error instead of throwing', () => {
    expect(decodeText('')).toEqual({ items: [], errors: [], privateKey: false });
    expect(decodeText('hello there!').errors).toHaveLength(1);
    expect(decodeText('MAA=').errors).toHaveLength(1);
    expect(decodeText('-----BEGIN CERTIFICATE-----\nMAA=').errors[0]).toMatch(/END line/);
    expect(decodeText('-----BEGIN PKCS7-----\nMAA=\n-----END PKCS7-----').errors[0]).toMatch(/not supported/);
  });
});

const hasOpenssl = spawnSync('openssl', ['version']).status === 0;

// OpenSSL is the independent reference: it must accept our requests, and we must read its certificates.
describe.skipIf(!hasOpenssl)('against OpenSSL', () => {
  let dir = '';
  const run = (...args: string[]) => execFileSync('openssl', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const read = (f: string) => readFileSync(join(dir, f), 'utf8');

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'net-tools-certs-'));
    run('req', '-x509', '-newkey', 'rsa:2048', '-noenc', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '3650', '-subj', '/O=Test/CN=Test Root', '-addext', 'basicConstraints=critical,CA:TRUE,pathlen:1');
    run('req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-384', '-noenc', '-keyout', 'leaf.key', '-out', 'leaf.csr', '-subj', '/CN=leaf.example');
    writeFileSync(
      join(dir, 'ext.cnf'),
      [
        'subjectAltName=DNS:leaf.example,DNS:*.leaf.example,IP:192.0.2.7,IP:2001:db8::7,URI:https://leaf.example/',
        'keyUsage=critical,digitalSignature,keyAgreement',
        'extendedKeyUsage=serverAuth',
        'authorityInfoAccess=OCSP;URI:http://ocsp.example/,caIssuers;URI:http://ca.example/ca.crt',
        'crlDistributionPoints=URI:http://ca.example/ca.crl',
        'certificatePolicies=2.23.140.1.2.1',
        'authorityKeyIdentifier=keyid',
        'subjectKeyIdentifier=hash',
      ].join('\n'),
    );
    run('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-set_serial', '0x1234abcd', '-days', '10', '-out', 'leaf.pem', '-extfile', 'ext.cnf');
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each(KEY_TYPES.map((k) => k.value))(
    'accepts a %s request and its key',
    async (keyType) => {
      const { csr, privateKey } = await generateCsr(request({ keyType }));
      writeFileSync(join(dir, 'gen.csr'), csr);
      writeFileSync(join(dir, 'gen.key'), privateKey);
      const v = spawnSync('openssl', ['req', '-in', 'gen.csr', '-verify', '-noout', '-text'], { cwd: dir, encoding: 'utf8' });
      expect(v.status, v.stderr).toBe(0);
      expect(v.stdout + v.stderr).toMatch(/verify OK/);
      expect(v.stdout).toContain('DNS:www.example.com, DNS:example.com, DNS:*.lab.example.com, IP Address:10.0.0.5');
      expect(v.stdout).toContain('TLS Web Server Authentication, TLS Web Client Authentication');
      expect(run('pkey', '-in', 'gen.key', '-pubout')).toBe(run('req', '-in', 'gen.csr', '-noout', '-pubkey'));
      const d = decodeText(csr).items[0];
      expect(`${d.key.bits}`).toBe({ 'ec-p256': '256', 'ec-p384': '384' }[keyType as string] ?? keyType.slice(4));
    },
    60_000,
  );

  it('offers an OpenSSL command that builds the same request', async () => {
    for (const keyType of ['ec-p256', 'rsa-2048'] as const) {
      execFileSync('bash', ['-c', opensslCommand(request({ keyType }))], { cwd: dir, stdio: 'pipe' });
      const theirs = decodeText(read('www.example.com.csr')).items[0];
      const ours = decodeText((await generateCsr(request({ keyType }))).csr).items[0];
      const pick = ({ subject, altNames, keyUsage, extendedKeyUsage, signatureAlgorithm }: typeof ours) => ({ subject, altNames, keyUsage, extendedKeyUsage, signatureAlgorithm });
      expect(pick(theirs)).toEqual(pick(ours));
    }
  }, 60_000);

  it('reads every field of a certificate', () => {
    const [leaf, ca] = decodeText(read('leaf.pem') + read('ca.pem')).items;
    expect(leaf).toMatchObject({
      kind: 'certificate',
      version: 3,
      serial: '12:34:AB:CD',
      subject: 'CN=leaf.example',
      issuer: 'O=Test, CN=Test Root',
      signatureAlgorithm: 'RSA with SHA-256',
      keyUsage: ['Digital signature', 'Key agreement'],
      extendedKeyUsage: ['Server authentication'],
      ocsp: ['http://ocsp.example/'],
      caIssuers: ['http://ca.example/ca.crt'],
      crls: ['http://ca.example/ca.crl'],
      policies: ['Domain validated'],
      isCa: false,
    });
    expect(leaf.key).toMatchObject({ algorithm: 'ECDSA P-384', bits: 384 });
    expect(leaf.authorityKeyId).toBe(ca.subjectKeyId);
    expect(ca).toMatchObject({ isCa: true, pathLength: 1 });
    expect(ca.key).toMatchObject({ algorithm: 'RSA', bits: 2048 });
    expect(isSelfIssued(ca)).toBe(true);
    expect(isSelfIssued(leaf)).toBe(false);
    expect(findings(leaf)).toEqual([]);
    const end = run('x509', '-in', 'leaf.pem', '-noout', '-enddate').trim().replace('notAfter=', '');
    expect(leaf.notAfter!.getTime()).toBe(Date.parse(end));
  });

  it('checks host names, dates and chain order', () => {
    const [leaf, ca] = decodeText(read('leaf.pem') + read('ca.pem')).items;
    for (const ok of ['leaf.example', 'WWW.leaf.example', '192.0.2.7', '2001:db8:0::7']) expect(matchesHost(leaf, ok), ok).toBe(true);
    for (const no of ['a.b.leaf.example', 'example', '192.0.2.8', 'leaf.example.org']) expect(matchesHost(leaf, no), no).toBe(false);
    const t = (days: number) => validity(leaf, new Date(leaf.notAfter!.getTime() + days * 86_400_000)).state;
    expect([t(-20), t(-5), t(2)]).toEqual(['future', 'expiring', 'expired']);
    expect(chainNotes([leaf, ca])).toEqual([]);
    expect(chainNotes([ca, leaf])).toHaveLength(1);
  });
});

describe('certificate lifetime', () => {
  const cert = (from: string, to: string, over: Partial<Decoded> = {}) =>
    ({ kind: 'certificate', isCa: false, subjectRaw: 'a', issuerRaw: 'b', extendedKeyUsage: ['Server authentication'], notBefore: new Date(`${from}T00:00:00Z`), notAfter: new Date(`${to}T23:59:59Z`), ...over }) as Decoded;
  const now = new Date('2026-12-28T00:00:00Z');

  it('counts started days', () => {
    expect(lifetimeDays(cert('2026-03-01', '2026-03-10'))).toBe(10);
  });
  it('compares with the limit on the issue date', () => {
    expect(lifetimeNotes(cert('2026-06-01', '2027-06-01'), now)[0]).toMatchObject({ tone: 'warn', text: expect.stringContaining('at most 200 days') });
    expect(lifetimeNotes(cert('2026-03-01', '2027-03-01'), now)[0].text).toContain('replacement can be valid for at most 200 days');
  });
  it('names the limit that applies at renewal', () => {
    expect(lifetimeNotes(cert('2026-10-01', '2027-04-01'), now)).toEqual([{ tone: 'info', text: expect.stringContaining('at most 100 days') }]);
    expect(lifetimeNotes(cert('2026-11-01', '2027-01-20'), now)).toEqual([]);
  });
  it('leaves CA, self-issued and client certificates alone', () => {
    for (const over of [{ isCa: true }, { issuerRaw: 'a' }, { extendedKeyUsage: ['Client authentication'] }]) expect(lifetimeNotes(cert('2026-06-01', '2036-06-01', over), now)).toEqual([]);
  });
});
