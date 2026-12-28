import { RowList, useTable } from '../components/builder';
import { NumField, useNum } from '../components/number';
import { Card, Field, Notice, Stat, ToolHeader } from '../components/ui';
import { blankPart, chainDown, formatMinutes, formatPercent, fromMtbf, MINUTES_PER_YEAR, parsePart, type PartRow } from '../lib/availability';
import type { RowNote } from '../lib/configrows';

const PARTS = `Internet line | 99.5 | 2 | 1
Firewall | 99.9 | 2 | 1
Core switch | 99.95 | 2 | 1
Access switch | 99.95 | 1 | 1
Virtualization host | 99.9 | 3 | 2
Storage | 99.99 | 1 | 1`;
const LEVELS = [99, 99.5, 99.9, 99.95, 99.99, 99.999];

export default function Availability() {
  const parts = useTable<PartRow>('parts', PARTS, blankPart);
  const target = useNum('target', 99.9, { min: 1, max: 100 });
  const mtbf = useNum('mtbf', 50000, { min: 1 });
  const mttr = useNum('mttr', 24);

  const parsed = parts.rows.map(parsePart);
  const good = parsed.flatMap((p) => (p.part ? [p.part] : []));
  const down = chainDown(good);
  const worst = good.reduce<(typeof good)[number] | undefined>((a, b) => (!a || b.down > a.down ? b : a), undefined);
  const notes = parsed.map((p): RowNote[] => {
    if (!p.part) return [{ tone: p.todo ? 'todo' : 'error', text: p.error! }];
    const { part } = p;
    const share = down > 0 ? part.down / good.reduce((n, x) => n + x.down, 0) : 0;
    return [{ tone: 'ok', text: `${formatPercent(part.down)}, down ${formatMinutes(part.down * MINUTES_PER_YEAR)} a year${share >= 0.005 ? `, ${Math.round(share * 100)} % of the total` : ''}.` }];
  });
  const meets = down <= 1 - target.value / 100 + 1e-12;

  return (
    <>
      <ToolHeader title="Availability calculator">
        List everything a service needs, from the internet line to the storage. The page adds up the expected downtime and shows which part to improve first.
      </ToolHeader>
      <Card title="What the service depends on">
        <RowList list={parts} blank={blankPart} noun="component" notes={notes} textLabel="One component per line: name | availability in % | installed | needed" textHint={'"Firewall | 99.9 | 2 | 1" for a pair where one is enough.'}>
          {(row, update, focus) => (
            <>
              <Field label="Component" value={row.name} onChange={(name) => update({ name })} placeholder="Firewall" autoFocus={focus} mono={false} />
              <Field label="Availability of one, %" value={row.availability} onChange={(availability) => update({ availability })} placeholder="99.9" />
              <Field label="Installed" value={row.count} onChange={(count) => update({ count })} placeholder="1" width="6rem" />
              <Field label="Needed" value={row.needed} onChange={(needed) => update({ needed })} placeholder="1" width="6rem" />
            </>
          )}
        </RowList>
      </Card>

      {good.length > 0 && (
        <Card title="Result">
          <div className="row">
            <NumField label="Target in %" state={target} />
          </div>
          <div className="stats">
            <Stat label="Availability" value={formatPercent(down)} sub={meets ? 'meets the target' : 'below the target'} />
            <Stat label="Downtime per year" value={formatMinutes(down * MINUTES_PER_YEAR)} sub={`${formatMinutes((down * MINUTES_PER_YEAR) / 12)} a month`} />
            <Stat label="Improve first" value={worst!.name} sub={`causes ${formatMinutes(worst!.down * MINUTES_PER_YEAR)} a year`} />
          </div>
          <Notice tone="warn">
            The result assumes that failures are independent. Real pairs also fail together: same power, same software bug, same wrong change. Treat it as the best case, and use it to compare designs.
          </Notice>
        </Card>
      )}

      <div className="split">
        <Card title="From a data sheet">
          <div className="row">
            <NumField label="Time between failures (MTBF), hours" state={mtbf} />
            <NumField label="Time to repair, hours" state={mttr} hint="Including delivery and travel" />
          </div>
          <div className="stats">
            <Stat label="Availability" value={formatPercent(1 - fromMtbf(mtbf.value, mttr.value) / 100)} />
          </div>
        </Card>
        <Card title="What the numbers mean">
          <div className="table-wrap"><table>
            <thead>
              <tr>
                <th>Availability</th>
                <th>Down per year</th>
                <th>Per month</th>
              </tr>
            </thead>
            <tbody>
              {LEVELS.map((l) => (
                <tr key={l}>
                  <td>{l} %</td>
                  <td>{formatMinutes((1 - l / 100) * MINUTES_PER_YEAR)}</td>
                  <td>{formatMinutes(((1 - l / 100) * MINUTES_PER_YEAR) / 12)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>
      </div>
    </>
  );
}
