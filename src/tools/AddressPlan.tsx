import { useMemo } from 'react';
import { RowList, useTable } from '../components/builder';
import { Card, Checkbox, CodeBlock, Field, LineErrors, Notice, Select, Stat, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { blankRequest, gatewayOf, planAddresses, usedLines, vlanLines, type RequestRow } from '../lib/addressplan';
import type { RowNote } from '../lib/configrows';
import { formatCount, formatPrefix, type Prefix } from '../lib/prefix';

const BLOCKS = `10.20.0.0/16
2001:db8:20::/48`;
const USED = `10.20.0.0/24 MGMT
10.20.1.0/24 SERVERS
10.20.2.0/25 PRINTERS
10.20.8.0/22 WIFI
2001:db8:20::/64 MGMT
2001:db8:20:1::/64 SERVERS`;
const REQUESTS = `CAMERAS | 40 | 60
VOICE | 50 | 200
TRANSFER | 900 | /30`;

const percent = (part: bigint, total: bigint) => Number((part * 10000n) / total) / 100;
const share = (n: number) => (n > 0 && n < 0.1 ? '<0.1' : n.toFixed(1).replace(/\.0$/, ''));

export default function AddressPlan() {
  const [blocks, setBlocks] = useQueryState('blocks', BLOCKS);
  const [used, setUsed] = useQueryState('used', USED);
  const requests = useTable<RequestRow>('new', REQUESTS, blankRequest);
  const [p2p, setP2p] = useQueryState('p2p', '0');
  const [with6, setWith6] = useQueryState('v6', '1');
  const [gwRaw, setGw] = useQueryState('gw', 'first');
  const gw = gwRaw === 'last' ? 'last' : 'first';

  const plan = useMemo(() => planAddresses(blocks, used, requests.rows, { p2p31: p2p === '1', with6: with6 === '1' }), [blocks, used, requests.rows, p2p, with6]);
  const placed = plan.placements.filter((p) => p.prefix);
  const has6 = plan.use.some((u) => u.block.version === 6);
  const notes = plan.placements.map((p, i): RowNote[] => {
    if (p.error) return [{ tone: requests.rows[i].size.trim() ? 'error' : 'todo', text: p.error }];
    const list = [formatPrefix(p.prefix!), p.v6 && formatPrefix(p.v6)].filter(Boolean).join(' and ');
    const missing6 = with6 === '1' && has6 && p.prefix!.version === 4 && !p.v6;
    return [
      { tone: 'ok', text: `${list}, gateway ${gatewayOf(p.prefix!, gw).split('/')[0]}${p.usable ? `, room for ${formatCount(p.usable)} hosts` : ''}.` },
      ...(missing6 ? [{ tone: 'warn' as const, text: 'No free /64 left for IPv6.' }] : []),
    ];
  });

  const takeOver = () => {
    setUsed(`${used.trim()}\n${usedLines(plan.placements)}`.trim());
    requests.setRows(requests.rows.filter((_, i) => !plan.placements[i].prefix));
  };
  const link = `#/config?${new URLSearchParams({ vlans: vlanLines(plan.placements, gw), ports: '', routes: '', lags: '' })}`;

  return (
    <>
      <ToolHeader title="Address plan">
        Enter your address blocks and what is already in use. The page finds the free space, places new subnets into it without breaking up large gaps, and hands them to the config generator.
      </ToolHeader>

      <div className="split">
        <Card title="1. Your blocks">
          <TextArea label="One block per line, IPv4 or IPv6" value={blocks} onChange={setBlocks} rows={8} />
          <LineErrors errors={plan.blocks} />
        </Card>
        <Card title="2. Already in use">
          <TextArea label="Subnet, address or range, then a name" value={used} onChange={setUsed} rows={8} />
          <LineErrors errors={plan.used} />
        </Card>
      </div>
      {plan.warnings.length > 0 && (
        <Notice tone="warn">
          {plan.warnings.map((w) => (
            <span key={w} className="line">
              {w}
            </span>
          ))}
        </Notice>
      )}

      <Card title="3. New subnets">
        <div className="row">
          <Select
            label="Gateway address"
            value={gw as string}
            onChange={setGw}
            options={[
              { value: 'first', label: 'First address of the subnet' },
              { value: 'last', label: 'Last address of the subnet' },
            ]}
          />
          <div className="field field-check">
            <Checkbox label="Use /31 for links with 2 hosts" checked={p2p === '1'} onChange={(v) => setP2p(v ? '1' : '0')} />
            {has6 && <Checkbox label="Add an IPv6 /64 to each IPv4 subnet" checked={with6 === '1'} onChange={(v) => setWith6(v ? '1' : '0')} />}
          </div>
        </div>
        <RowList
          list={requests}
          blank={blankRequest}
          noun="subnet"
          notes={notes}
          textLabel="One subnet per line: name | VLAN ID | hosts or length"
          textHint={'"CAMERAS | 40 | 60" for 60 hosts, or "LINK | 900 | /30".'}
        >
          {(row, update, focus) => (
            <>
              <Field label="Name" value={row.name} onChange={(name) => update({ name })} placeholder="CAMERAS" autoFocus={focus} />
              <Field label="VLAN ID (optional)" value={row.vlan} onChange={(vlan) => update({ vlan: vlan.replace(/\D/g, '') })} placeholder="40" />
              <Field label="Hosts or length" value={row.size} onChange={(size) => update({ size })} placeholder="60 or /26" />
            </>
          )}
        </RowList>
        {placed.length > 0 && (
          <div className="actions">
            <a className="button primary" href={link}>
              Create the VLANs in the config generator
            </a>
            <button type="button" onClick={takeOver}>
              Add to the list in use
            </button>
          </div>
        )}
      </Card>

      {plan.use.map((u) => (
        <Card key={formatPrefix(u.block)} title={`Space in ${formatPrefix(u.block)}`}>
          <div className="usage-bar usage-plain" role="img" aria-label={`${share(percent(u.used, u.total))} percent in use, ${share(percent(u.planned, u.total))} percent new`}>
            {u.used > 0n && <div className="usage-seg" style={{ width: `${percent(u.used, u.total)}%` }} />}
            {u.planned > 0n && <div className="usage-seg usage-new" style={{ width: `${percent(u.planned, u.total)}%` }} />}
          </div>
          <div className="stats">
            <Stat label="In use" value={`${share(percent(u.used, u.total))} %`} sub={amount(u.block, u.used)} />
            <Stat label="New" value={`${share(percent(u.planned, u.total))} %`} sub={amount(u.block, u.planned)} />
            <Stat label="Largest free block" value={largest(u.free)} sub={`${share(100 - percent(u.used + u.planned, u.total))} % free`} />
          </div>
          {u.free.length > 0 && (
            <details className="more" open={u.free.length <= 12}>
              <summary>
                {u.free.length} free {u.free.length === 1 ? 'block' : 'blocks'}
              </summary>
              <ul className="chip-list mono">
                {u.free.slice(0, 200).map((f) => (
                  <li key={formatPrefix(f)}>{formatPrefix(f)}</li>
                ))}
              </ul>
            </details>
          )}
        </Card>
      ))}

      {placed.length > 0 && (
        <Card title="New entries as text">
          <CodeBlock code={usedLines(plan.placements)} />
        </Card>
      )}
    </>
  );
}

/** IPv6 space is counted in /64 networks. */
const amount = (block: Prefix, n: bigint) => (block.version === 6 ? `${formatCount(n >> 64n)} /64 networks` : `${formatCount(n)} addresses`);
const largest = (free: Prefix[]) => (free.length ? formatPrefix(free.reduce((a, b) => (b.len < a.len ? b : a))) : 'none');
