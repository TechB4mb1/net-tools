import { useMemo, useState } from 'react';
import { Card, Checkbox, CopyButton, ErrorText, Field, Notice, Stat, TextArea, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { formatIPv4 } from '../lib/ip';
import { formatBig, formatMaskV4, formatPrefix, parseCIDR, prefixLast } from '../lib/prefix';
import { allocateVlsm, formatSegments, lengthForHosts, parseSegments, usableHosts, type SegmentRow, type VlsmRequest } from '../lib/vlsm';

const EXAMPLE = `Engineering: 100
Sales: 50
Management: 10
WAN link: 2`;

export default function Vlsm() {
  const [base, setBase] = useQueryState('base', '192.168.0.0/24');
  const [reqText, setReqText] = useQueryState('req', EXAMPLE);
  const [p2p, setP2p] = useQueryState('p2p', '0');
  // Row to focus after it was added; -1 when nothing was added yet.
  const [added, setAdded] = useState(-1);

  const rows = useMemo(() => parseSegments(reqText), [reqText]);
  const setRows = (next: SegmentRow[]) => setReqText(formatSegments(next));
  const update = (i: number, patch: Partial<SegmentRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const add = () => {
    setAdded(rows.length);
    setRows([...rows, { name: '', hosts: '' }]);
  };
  const remove = (i: number) => {
    setAdded(-1);
    setRows(rows.filter((_, j) => j !== i));
  };

  const result = useMemo(() => {
    const opts = { p2p31: p2p === '1' };
    let baseError: string | undefined;
    let prefix;
    try {
      const c = parseCIDR(base);
      if (c.ip.version !== 4) baseError = 'VLSM planning here is for IPv4. For IPv6, allocate /64s per LAN.';
      else prefix = c.prefix;
    } catch (e) {
      baseError = (e as Error).message;
    }
    const requests: VlsmRequest[] = [];
    // Row index of each request, and what to show next to each row.
    const rowOf: number[] = [];
    const status: { text: string; tone?: 'error' | 'muted' }[] = rows.map((r, i) => {
      if (!r.hosts) return { text: 'Enter a host count', tone: 'muted' };
      try {
        const len = lengthForHosts(Number(r.hosts), opts);
        requests.push({ name: r.name.trim() || `Segment ${i + 1}`, hosts: Number(r.hosts) });
        rowOf.push(i);
        return { text: `/${len} · ${formatBig(usableHosts(len))} usable`, tone: 'muted' };
      } catch (e) {
        return { text: (e as Error).message, tone: 'error' };
      }
    });
    const alloc = prefix && requests.length ? allocateVlsm(prefix, requests, opts) : undefined;
    if (alloc) {
      const placed = new Map(alloc.allocations.map((a) => [a.order, a]));
      rowOf.forEach((row, order) => {
        const a = placed.get(order);
        status[row] = a ? { text: `${formatPrefix(a.prefix)} · ${formatBig(a.usable)} usable` } : { text: 'Does not fit in the block', tone: 'error' };
      });
    }
    return { baseError, prefix, status, alloc };
  }, [base, rows, p2p]);

  const { alloc, prefix } = result;
  const sorted = alloc ? [...alloc.allocations].sort((a, b) => (a.prefix.network < b.prefix.network ? -1 : 1)) : [];
  const csv = sorted
    .map((a) => {
      const last = prefixLast(a.prefix);
      const small = a.prefix.len >= 31;
      return [
        a.name,
        a.hosts,
        formatPrefix(a.prefix),
        formatMaskV4(a.prefix.len),
        formatIPv4(small ? a.prefix.network : a.prefix.network + 1n),
        formatIPv4(small ? last : last - 1n),
        small ? '' : formatIPv4(last),
      ].join(',');
    })
    .join('\n');

  return (
    <>
      <ToolHeader title="VLSM planner">
        Give a block, then add a segment for each subnet you need. They are placed largest first, so every block stays aligned and the waste stays low.
      </ToolHeader>

      <Card>
        <div className="row">
          <Field label="Address block" value={base} onChange={setBase} placeholder="10.0.0.0/22" width="18rem" />
        </div>
        {result.baseError && <ErrorText>{result.baseError}</ErrorText>}
        <div className="segments" role="group" aria-label="Segments">
          <div className="segment segment-head" aria-hidden>
            <span>Segment</span>
            <span>Hosts</span>
            <span>Subnet</span>
          </div>
          {rows.map((r, i) => {
            const st = result.status[i];
            return (
              <div className="segment" key={i}>
                <input
                  value={r.name}
                  onChange={(e) => update(i, { name: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && add()}
                  placeholder={`Segment ${i + 1}`}
                  aria-label={`Name of segment ${i + 1}`}
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus={i === added}
                />
                <input
                  className="mono"
                  inputMode="numeric"
                  value={r.hosts}
                  onChange={(e) => update(i, { hosts: e.target.value.replace(/\D/g, '') })}
                  onKeyDown={(e) => e.key === 'Enter' && add()}
                  placeholder="50"
                  aria-label={`Hosts in segment ${i + 1}`}
                  autoComplete="off"
                />
                <span className={`segment-status mono ${st.tone ? `is-${st.tone}` : ''}`}>{st.text}</span>
                <button type="button" className="icon" onClick={() => remove(i)} aria-label={`Remove segment ${i + 1}`} title="Remove segment">
                  ✕
                </button>
              </div>
            );
          })}
          <div className="actions">
            <button type="button" className="primary" onClick={add}>
              + Add segment
            </button>
            {rows.length > 0 && (
              <button type="button" className="link" onClick={() => setRows([])}>
                Clear all
              </button>
            )}
          </div>
        </div>
        <details className="more">
          <summary>Edit as text</summary>
          <TextArea
            label="One segment per line: name and host count"
            value={reqText}
            onChange={setReqText}
            rows={6}
            hint={'Paste a list from a spreadsheet or ticket. "Sales 50", "Floor 2 users: 120" and "30" all work.'}
          />
        </details>
        <Checkbox
          label={
            <>
              Use <span className="mono">/31</span> for subnets needing 2 hosts or fewer (point-to-point links, RFC 3021)
            </>
          }
          checked={p2p === '1'}
          onChange={(v) => setP2p(v ? '1' : '0')}
        />
      </Card>

      {alloc && prefix && (
        <>
          <div className="stats">
            <Stat label="Block" value={formatPrefix(prefix)} sub={`${formatBig(alloc.total)} addresses`} />
            <Stat
              label="Allocated"
              value={`${formatBig(alloc.used)} (${((Number(alloc.used) / Number(alloc.total)) * 100).toFixed(1)}%)`}
              sub={`${alloc.allocations.length} subnet${alloc.allocations.length === 1 ? '' : 's'}`}
            />
            <Stat label="Free" value={formatBig(alloc.total - alloc.used)} sub={`${alloc.free.length} block${alloc.free.length === 1 ? '' : 's'}`} />
          </div>
          <div className="usage-bar" aria-hidden>
            {sorted.map((a, i) => (
              <span
                key={i}
                className="usage-seg"
                style={{ flexGrow: Number(1n << BigInt(32 - a.prefix.len)) }}
                title={`${a.name}: ${formatPrefix(a.prefix)}`}
              />
            ))}
            <span className="usage-free" style={{ flexGrow: Number(alloc.total - alloc.used) }} />
          </div>

          {alloc.unplaced.length > 0 && (
            <Notice tone="warn">
              Did not fit: {alloc.unplaced.map((u) => `${u.name} (${u.hosts} hosts)`).join(', ')}. Use a larger block.
            </Notice>
          )}

          <Card title="Allocation" actions={<CopyButton label="Copy CSV" text={'name,hosts,subnet,mask,first,last,broadcast\n' + csv} />}>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th className="num">Needed</th>
                    <th>Subnet</th>
                    <th>Mask</th>
                    <th>Host range</th>
                    <th>Broadcast</th>
                    <th className="num">Usable</th>
                    <th className="num">Spare</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((a, i) => {
                    const last = prefixLast(a.prefix);
                    const small = a.prefix.len >= 31;
                    return (
                      <tr key={i}>
                        <td>{a.name}</td>
                        <td className="num">{a.hosts}</td>
                        <td className="mono">{formatPrefix(a.prefix)}</td>
                        <td className="mono">{formatMaskV4(a.prefix.len)}</td>
                        <td className="mono">
                          {formatIPv4(small ? a.prefix.network : a.prefix.network + 1n)} – {formatIPv4(small ? last : last - 1n)}
                        </td>
                        <td className="mono">{small ? '—' : formatIPv4(last)}</td>
                        <td className="num">{formatBig(a.usable)}</td>
                        <td className="num muted">{formatBig(a.spare)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="Free space" actions={alloc.free.length > 0 && <CopyButton label="Copy" text={alloc.free.map(formatPrefix).join('\n')} />}>
            {alloc.free.length ? (
              <ul className="chip-list mono">
                {alloc.free.map((f, i) => (
                  <li key={i}>{formatPrefix(f)}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">The block is fully allocated.</p>
            )}
          </Card>
        </>
      )}
    </>
  );
}
