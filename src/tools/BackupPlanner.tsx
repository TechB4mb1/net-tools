import { NumField, useNum } from '../components/number';
import { Card, Checkbox, Notice, Stat, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { formatHours, planBackup } from '../lib/backup';
import { fmt } from '../lib/rows';

const tb = (n: number) => `${fmt(n, n < 10 ? 2 : 1)} TB`;

export default function BackupPlanner() {
  const source = useNum('data', 20, { min: 0.001 });
  const change = useNum('change', 5, { max: 100 });
  const reduction = useNum('reduction', 40, { max: 95 });
  const growth = useNum('growth', 30, { max: 1000 });
  const daily = useNum('daily', 14, { max: 1000, whole: true });
  const weekly = useNum('weekly', 4, { max: 520, whole: true });
  const monthly = useNum('monthly', 12, { max: 240, whole: true });
  const yearly = useNum('yearly', 0, { max: 50, whole: true });
  const [cloning, setCloning] = useQueryState('cloning', '1');
  const headroom = useNum('free', 20, { max: 200 });
  const speed = useNum('speed', 400, { min: 1 });
  const restore = useNum('restore', 300, { min: 1 });
  const window = useNum('window', 8, { min: 0.1 });
  const rto = useNum('rto', 24, { min: 0.1 });
  const link = useNum('link', 200);

  const r = planBackup({
    source: source.value, change: change.value, reduction: reduction.value, growth: growth.value,
    daily: daily.value, weekly: weekly.value, monthly: monthly.value, yearly: yearly.value,
    cloning: cloning === '1', headroom: headroom.value, backupSpeed: speed.value, restoreSpeed: restore.value, link: link.value,
  });
  const none = !daily.value && !weekly.value && !monthly.value && !yearly.value;

  return (
    <>
      <ToolHeader title="Backup planner">
        How much backup storage you need, whether the backup fits into the night and how long a complete restore takes.
      </ToolHeader>
      <div className="split">
        <Card title="1. Data">
          <div className="row">
            <NumField label="Data to protect, TB" state={source} />
            <NumField label="Growth until replacement, %" state={growth} />
          </div>
          <div className="row">
            <NumField label="Change per day, %" state={change} hint="2 to 5 is common for servers, 1 to 3 for files" />
            <NumField label="Saved by compression, %" state={reduction} hint="30 to 50 is common, near 0 for video or encrypted data" />
          </div>
        </Card>
        <Card title="2. Restore points to keep">
          <div className="row">
            <NumField label="Daily" state={daily} />
            <NumField label="Weekly" state={weekly} />
          </div>
          <div className="row">
            <NumField label="Monthly" state={monthly} />
            <NumField label="Yearly" state={yearly} />
          </div>
          <Checkbox label="Full backups share unchanged blocks (XFS or ReFS block cloning, deduplication)" checked={cloning === '1'} onChange={(v) => setCloning(v ? '1' : '0')} />
        </Card>
      </div>
      <Card title="3. Speed and targets">
        <div className="row">
          <NumField label="Backup speed, MB/s" state={speed} hint="The slowest of source, network and target" />
          <NumField label="Restore speed, MB/s" state={restore} hint="Measure it with a test restore" />
          <NumField label="Backup window, hours" state={window} />
        </div>
        <div className="row">
          <NumField label="Everything back within, hours" state={rto} hint="Your recovery time objective (RTO)" />
          <NumField label="Line to the second site, Mbit/s" state={link} hint="0 if there is none" />
          <NumField label="Free working space, %" state={headroom} />
        </div>
      </Card>
      {none ? (
        <Notice tone="warn">Keep at least one restore point.</Notice>
      ) : (
        <>
          <Card title="Storage">
            <div className="stats">
              <Stat label="Backup storage" value={tb(r.repository)} sub="usable space, for each copy" />
              <Stat label="One full backup" value={tb(r.full)} />
              <Stat label="One daily backup" value={tb(r.increment)} />
            </div>
            <div className="table-wrap"><table>
              <thead>
                <tr>
                  <th>What is kept</th>
                  <th>Points</th>
                  <th>Space</th>
                </tr>
              </thead>
              <tbody>
                {r.parts.map((p) => (
                  <tr key={p.label}>
                    <td>{p.label}</td>
                    <td>{p.points}</td>
                    <td className="mono">{p.tb > 0 ? tb(p.tb) : 'covered by a shorter period'}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {cloning === '1' && <p className="hint">This is the upper limit, because changes are treated as random. Most systems change the same blocks again and again, so the older full backups take less in practice.</p>}
          </Card>
          <Card title="Time">
            <div className="stats">
              <Stat label="Daily backup" value={formatHours(r.incrementTime)} sub={r.incrementTime <= window.value ? 'fits the window' : 'longer than the window'} />
              <Stat label="Full backup" value={formatHours(r.fullTime)} sub={r.fullTime <= window.value ? 'fits the window' : 'longer than the window'} />
              <Stat label="Complete restore" value={formatHours(r.restoreTime)} sub={r.restoreTime <= rto.value ? 'within your target' : 'misses your target'} />
              {link.value > 0 && <Stat label="Copy to the second site" value={formatHours(r.dailyCopy)} sub={`daily, first copy ${formatHours(r.firstCopy)}`} />}
            </div>
            {r.incrementTime > window.value && <Notice tone="warn">The daily backup does not fit the window. Make it faster, or start it earlier.</Notice>}
            {r.restoreTime > rto.value && (
              <Notice tone="warn">
                Restoring everything takes longer than your target. Decide which systems come first, start machines directly from the backup, or keep a replica that can take over.
              </Notice>
            )}
            {link.value > 0 && r.dailyCopy > 24 && <Notice tone="warn">The daily copy needs more than a day, so the second site falls behind.</Notice>}
            {link.value > 0 && r.firstCopy > 24 * 7 && <Notice>The first copy takes more than a week. Carry it there on a disk instead.</Notice>}
          </Card>
          <Card title="Before you rely on it">
            <ul>
              <li>Three copies on two kinds of storage, one of them at another site.</li>
              <li>One copy that nobody can change or delete, not even an administrator: immutable storage or offline media.</li>
              <li>Backup servers outside the domain, with their own accounts.</li>
              <li>Regular test restores. Only they show the real restore speed.</li>
            </ul>
          </Card>
        </>
      )}
    </>
  );
}
