import { useEffect, useMemo, useState } from 'react';
import { Card, ErrorText, Field, KeyValue, Notice, TextArea, ToolHeader, type KVRow } from '../components/ui';
import { colonHex, toPem, type Bytes } from '../lib/der';
import { chainNotes, decodeText, findings, isSelfIssued, lifetimeDays, lifetimeNotes, matchesHost, validity, type Decoded } from '../lib/x509';

const formatDate = (d: Date): string => `${d.toISOString().slice(0, 19).replace('T', ' ')} UTC`;

function useDigest(algorithm: 'SHA-1' | 'SHA-256', data: Bytes): string {
  const [value, setValue] = useState('');
  useEffect(() => {
    let current = true;
    setValue('');
    // Web Crypto is missing on plain HTTP pages; the row is then left out.
    crypto.subtle?.digest(algorithm, data).then((d) => current && setValue(colonHex(new Uint8Array(d))));
    return () => {
      current = false;
    };
  }, [algorithm, data]);
  return value;
}

const lines = (items: string[]) => (
  <>
    {items.map((v, i) => (
      <div key={i}>{v}</div>
    ))}
  </>
);
const listRow = (label: string, items: string[]): KVRow | false => items.length > 0 && [label, lines(items), items.join('\n')];

function Item({ c, title, host }: { c: Decoded; title: string; host: string }) {
  const sha256 = useDigest('SHA-256', c.der);
  const sha1 = useDigest('SHA-1', c.der);
  const keyHash = useDigest('SHA-256', c.key.spki);
  const cert = c.kind === 'certificate';
  const v = cert ? validity(c, new Date()) : null;
  const tone = v && { valid: 'badge-ok', expiring: '', expired: 'badge-equal', future: '' }[v.state];
  const match = host.trim() && !c.isCa ? matchesHost(c, host) : null;

  return (
    <Card title={title} actions={v && <span className={`badge ${tone}`}>{v.text}</span>}>
      {match !== null && (
        <Notice tone={match ? 'info' : 'warn'}>
          {match ? 'Covers' : 'Does not cover'} <span className="mono">{host.trim()}</span>.
        </Notice>
      )}
      {findings(c).map((f) => (
        <Notice key={f} tone="warn">
          {f}
        </Notice>
      ))}
      {lifetimeNotes(c, new Date()).map((n) => (
        <Notice key={n.text} tone={n.tone}>
          {n.text}
        </Notice>
      ))}
      <KeyValue
        rows={[
          ['Subject', c.subject || '(empty)'],
          cert && ['Issuer', isSelfIssued(c) ? `${c.issuer} (self-issued)` : c.issuer!, c.issuer],
          listRow('Alternative names', c.altNames.map((n) => `${n.type}: ${n.value}`)),
          cert && ['Valid from', formatDate(c.notBefore!)],
          cert && ['Valid until', formatDate(c.notAfter!)],
          cert && ['Lifetime', `${lifetimeDays(c)} days`],
          ['Public key', c.key.algorithm + (c.key.algorithm.startsWith('RSA') ? ` ${c.key.bits} bits` : '')],
          ['Signature', c.signatureAlgorithm],
          cert && ['Type', c.isCa ? `Certificate authority${c.pathLength !== undefined ? `, at most ${c.pathLength} level${c.pathLength === 1 ? '' : 's'} of sub-CAs` : ''}` : 'End entity'],
          listRow('Key usage', c.keyUsage),
          listRow('Extended key usage', c.extendedKeyUsage),
          listRow('Policies', c.policies),
          cert && ['Serial number', c.serial!],
          !!sha256 && cert && ['SHA-256 fingerprint', sha256],
          !!sha1 && cert && ['SHA-1 fingerprint', sha1],
          !!keyHash && ['Public key SHA-256', keyHash],
          !!c.subjectKeyId && ['Subject key ID', c.subjectKeyId],
          !!c.authorityKeyId && ['Authority key ID', c.authorityKeyId],
          listRow('OCSP', c.ocsp),
          listRow('Issuer certificate', c.caIssuers),
          listRow('Revocation list', c.crls),
          listRow('Other extensions', c.otherExtensions),
          cert && ['Version', String(c.version)],
        ]}
      />
    </Card>
  );
}

// The input stays out of the URL: certificates can reveal internal names.
export default function Certificate() {
  const [text, setText] = useState('');
  const [host, setHost] = useState('');
  const [fileError, setFileError] = useState('');
  const r = useMemo(() => decodeText(text), [text]);
  const chain = chainNotes(r.items);

  const open = async (file: File | undefined) => {
    if (!file) return;
    setFileError('');
    if (file.size > 1_000_000) {
      setFileError('This file is too large to be a certificate.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    // Binary DER starts with a SEQUENCE tag; anything else is treated as text.
    setText(bytes[0] === 0x30 && bytes[1] >= 0x80 ? toPem(/\.(csr|p10|req)$/i.test(file.name) ? 'CERTIFICATE REQUEST' : 'CERTIFICATE', bytes) : new TextDecoder().decode(bytes));
  };

  return (
    <>
      <ToolHeader title="Certificate decoder">Shows what is inside a certificate, a whole chain or a signing request. Everything is read in your browser.</ToolHeader>
      <Card>
        <TextArea
          label="Certificate, chain or CSR (PEM)"
          value={text}
          onChange={(v) => {
            setText(v);
            setFileError('');
          }}
          rows={8}
          placeholder={'-----BEGIN CERTIFICATE-----\n…\n-----END CERTIFICATE-----'}
          hint={
            <>
              To get one from a server: <code>openssl s_client -connect host:443 -servername host -showcerts &lt;/dev/null</code>
            </>
          }
        />
        <div className="row">
          <div className="field">
            <label htmlFor="cert-file">Or open a file (.pem, .crt, .cer, .der, .csr)</label>
            <input id="cert-file" type="file" accept=".pem,.crt,.cer,.der,.csr,.p10,.req,.txt" onChange={(e) => { void open(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
          <Field label="Check a host name or IP (optional)" value={host} onChange={setHost} placeholder="www.example.com" />
        </div>
        {fileError && <ErrorText>{fileError}</ErrorText>}
        {r.privateKey && <Notice tone="warn">Your text contains a private key. It was ignored and stays in this page, but avoid pasting private keys into websites.</Notice>}
        {r.errors.map((e) => (
          <ErrorText key={e}>{e}</ErrorText>
        ))}
      </Card>
      {chain.map((n) => (
        <Notice key={n} tone="warn">
          {n}
        </Notice>
      ))}
      {r.items.map((c, i) => (
        <Item key={i} c={c} host={host} title={`${r.items.length > 1 ? `${i + 1}. ` : ''}${c.commonName ?? (c.altNames[0]?.value || c.subject || 'Unnamed')}${c.kind === 'request' ? ' (signing request)' : ''}`} />
      ))}
      {r.items.length > 0 && <p className="hint">This reads the contents only. It does not check signatures, revocation or whether a device trusts the issuer.</p>}
    </>
  );
}
