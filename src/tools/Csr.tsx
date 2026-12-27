import { useMemo, useState } from 'react';
import { Card, CodeBlock, ErrorText, Field, LineErrors, Notice, Select, TextArea, ToolHeader } from '../components/ui';
import { effectiveSans, fileStem, generateCsr, KEY_TYPES, opensslCommand, parseSan, USAGES, validateRequest, type CsrRequest, type CsrResult, type CsrSubject, type KeyType, type Usage } from '../lib/csr';
import { parseList } from '../lib/prefix';

const EMPTY: CsrSubject = { cn: '', o: '', ou: '', l: '', st: '', c: '' };

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-pem-file' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Nothing here goes into the URL, unlike in the other tools: the page handles private keys.
export default function Csr() {
  const [subject, setSubject] = useState<CsrSubject>(EMPTY);
  const [sanText, setSanText] = useState('');
  const [keyType, setKeyType] = useState<KeyType>('ec-p256');
  const [usage, setUsage] = useState<Usage>('server');
  const [result, setResult] = useState<(CsrResult & { stem: string }) | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  const { entries, request, errors, started, sans } = useMemo(() => {
    const entries = parseList(sanText.replace(/[ \t]+/g, ','), parseSan);
    const request: CsrRequest = { subject, sans: entries.flatMap((e) => (e.value ? [e.value] : [])), keyType, usage };
    const started = Object.values(subject).some((v) => v.trim()) || !!sanText.trim();
    return { entries, request, errors: validateRequest(request), started, sans: effectiveSans(subject.cn.trim(), request.sans) };
  }, [subject, sanText, keyType, usage]);

  const ready = !errors.length && !entries.some((e) => e.error);
  const supported = typeof crypto !== 'undefined' && !!crypto.subtle;
  /** Any change makes the shown result out of date, so drop it. */
  const edit = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setResult(null);
    setFailure('');
  };
  const field = (key: keyof CsrSubject) => ({ value: subject[key], onChange: edit((v: string) => setSubject({ ...subject, [key]: v })), mono: false });

  const generate = async () => {
    setBusy(true);
    setFailure('');
    setShowKey(false);
    try {
      setResult({ ...(await generateCsr(request)), stem: fileStem(subject.cn.trim() || request.sans[0]?.value || '') });
    } catch (e) {
      setFailure((e as Error).message || 'The browser could not create the key.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ToolHeader title="CSR generator">
        Creates a private key and a certificate signing request to hand to your certificate authority. The key is made in your browser and never sent anywhere.
      </ToolHeader>

      <Card title="Request">
        <fieldset className="plain-fieldset" disabled={busy}>
          <Field label="Common name" {...field('cn')} mono placeholder="www.example.com" width="28rem" hint="Usually the main host name. It is added to the alternative names for you." />
          <TextArea
            label="Alternative names (host names, IP or e-mail addresses)"
            value={sanText}
            onChange={edit(setSanText)}
            rows={4}
            placeholder={'example.com\n*.lab.example.com\n10.0.0.5'}
            hint="One per line or separated by commas. These are what clients check."
          />
          <LineErrors errors={entries} />
          <div className="split">
            <Select label="Key" value={keyType} onChange={edit(setKeyType)} options={KEY_TYPES.map((k) => ({ value: k.value, label: k.label }))} />
            <Select label="Used for" value={usage} onChange={edit(setUsage)} options={USAGES.map((u) => ({ value: u.value, label: u.label }))} />
          </div>
          <details className="more">
            <summary>Organization details (optional)</summary>
            <div className="split">
              <Field label="Organization (O)" {...field('o')} />
              <Field label="Department (OU)" {...field('ou')} hint="Public authorities no longer accept this." />
              <Field label="City (L)" {...field('l')} />
              <Field label="State (ST)" {...field('st')} />
              <Field label="Country code (C)" {...field('c')} placeholder="DE" />
            </div>
          </details>
        </fieldset>
        {started && errors.map((e) => <ErrorText key={e}>{e}</ErrorText>)}
        {ready && sans.length === 0 && <Notice tone="warn">This request has no alternative names. That is fine for some client certificates, but browsers will reject it for a website.</Notice>}
        {!supported && <ErrorText>Your browser only allows key generation on HTTPS pages or localhost. Open this page over HTTPS, or use the OpenSSL command below.</ErrorText>}
        <div className="actions">
          <button type="button" className="primary" onClick={generate} disabled={!ready || busy || !supported}>
            {busy ? 'Generating…' : 'Generate key and CSR'}
          </button>
        </div>
        {failure && <ErrorText>{failure}</ErrorText>}
      </Card>

      {result && (
        <>
          <Notice tone="warn">Save the private key now. It exists only on this page and is gone when you change the request, leave or reload. It is not password-protected, so store it safely and never send it to the certificate authority.</Notice>
          <Card
            title="Private key (keep secret)"
            actions={
              <>
                <button type="button" onClick={() => download(`${result.stem}.key`, result.privateKey)}>
                  Download {result.stem}.key
                </button>
                <button type="button" onClick={() => setShowKey((s) => !s)} aria-expanded={showKey}>
                  {showKey ? 'Hide' : 'Show'}
                </button>
              </>
            }
          >
            {showKey ? <CodeBlock code={result.privateKey} /> : <p className="muted">Hidden. PKCS#8 in PEM format, as used by nginx, Apache, HAProxy and most appliances.</p>}
          </Card>
          <Card
            title="Signing request (send this)"
            actions={
              <button type="button" onClick={() => download(`${result.stem}.csr`, result.csr)}>
                Download {result.stem}.csr
              </button>
            }
          >
            <CodeBlock code={result.csr} />
          </Card>
        </>
      )}

      <Card title="Same request with OpenSSL">
        <p className="muted">Better for production: run this on the server itself, and the key never has to be copied. For bash with OpenSSL 1.1.1 or newer.</p>
        <CodeBlock code={ready ? opensslCommand(request) : ''} empty="Fill in the request to see the command." />
      </Card>
    </>
  );
}
