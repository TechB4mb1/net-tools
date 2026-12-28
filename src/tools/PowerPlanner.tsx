import { RowList, useTable } from '../components/builder';
import { Meter, NumField, useNum } from '../components/number';
import { Card, Checkbox, Field, Notice, Select, Stat, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import type { RowNote } from '../lib/configrows';
import { blankLoad, blankPoe, parseLoad, parsePoe, planPoe, planRack, POE_CLASSES, type LoadRow, type PoeRow } from '../lib/power';
import { fmt } from '../lib/rows';

const DEVICES = `Access point | 24 | 4
IP phone | 40 | 2
Camera | 16 | 3`;
const LOADS = `Server | 3 | 450
Storage | 1 | 600
Switch | 2 | 150
Firewall | 2 | 60`;
const CLASSES = [...POE_CLASSES.map((c) => ({ value: c.id, label: `Class ${c.id}: ${c.pse} W, ${c.standard}` })), { value: '', label: 'Other, enter the watts' }];

export default function PowerPlanner() {
  const [view, setView] = useQueryState('view', 'poe');
  return (
    <>
      <ToolHeader title="Power planner">PoE budget for your switches, and load, UPS runtime and heat for a rack.</ToolHeader>
      <div className="segmented view-switch" role="radiogroup" aria-label="What to plan">
        {[
          ['poe', 'PoE devices'],
          ['rack', 'Rack and UPS'],
        ].map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={view === id} className={view === id ? 'on' : undefined} onClick={() => setView(id)}>
            {label}
          </button>
        ))}
      </div>
      {view === 'rack' ? <Rack /> : <Poe />}
    </>
  );
}

function Poe() {
  const devices = useTable<PoeRow>('dev', DEVICES, blankPoe);
  const budget = useNum('budget', 740, { min: 1 });
  const ports = useNum('ports', 48, { min: 1, max: 1000, whole: true });
  const reserve = useNum('reserve', 20, { max: 90 });
  const parsed = devices.rows.map(parsePoe);
  const plan = planPoe(parsed, budget.value, ports.value, reserve.value);
  const notes = parsed.map((p): RowNote[] => (p.error ? [{ tone: p.todo ? 'todo' : 'error', text: p.error }] : [{ tone: 'ok', text: `Together ${fmt(p.count * p.watts)} W at the switch.` }]));
  return (
    <>
      <Card title="Devices">
        <RowList list={devices} blank={blankPoe} noun="device" notes={notes} textLabel="One kind per line: name | count | class | watts" textHint={'"Camera | 16 | 3" by class, or "Camera | 16 |  | 9.5" with measured watts.'}>
          {(row, update, focus) => (
            <>
              <Field label="Device" value={row.name} onChange={(name) => update({ name })} placeholder="Access point" autoFocus={focus} mono={false} />
              <Field label="Count" value={row.count} onChange={(count) => update({ count })} placeholder="1" width="6rem" />
              <Select label="PoE class" value={row.cls} onChange={(cls) => update({ cls })} options={CLASSES} />
              <Field label="Watts (optional)" value={row.watts} onChange={(watts) => update({ watts })} placeholder={String(POE_CLASSES.find((c) => c.id === row.cls)?.pse ?? '')} width="8rem" />
            </>
          )}
        </RowList>
      </Card>
      <Card title="One switch">
        <div className="row">
          <NumField label="PoE budget, W" state={budget} hint="From the data sheet, for the power supplies installed" />
          <NumField label="PoE ports" state={ports} />
          <NumField label="Keep free, %" state={reserve} />
        </div>
      </Card>
      {plan.devices > 0 && (
        <Card title="Result">
          <div className="stats">
            <Stat label="Switches needed" value={plan.switches} sub={plan.byPower > plan.byPorts ? 'power decides' : 'ports decide'} />
            <Stat label="PoE power" value={`${fmt(plan.watts)} W`} sub={`${plan.devices} devices`} />
          </div>
          <Meter label="Average use of the budget" value={plan.use} text={`${fmt(plan.use * 100, 0)} %`} />
          <p className="hint">
            The class is the most a device may take, so this is the safe side. Many devices take far less: check with <code>show inline-power info ports all</code> on ExtremeXOS. If two power supplies share the load, use the budget with only one of them for a design that survives a failed supply.
          </p>
        </Card>
      )}
      <Card title="PoE classes">
        <div className="table-wrap"><table>
          <thead>
            <tr>
              <th>Class</th>
              <th>Switch provides</th>
              <th>Device gets</th>
              <th>Standard</th>
            </tr>
          </thead>
          <tbody>
            {POE_CLASSES.map((c) => (
              <tr key={c.id}>
                <td>{c.id}</td>
                <td>{c.pse} W</td>
                <td>{c.pd} W</td>
                <td>{c.standard}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </Card>
    </>
  );
}

function Rack() {
  const loads = useTable<LoadRow>('load', LOADS, blankLoad);
  const [phase, setPhase] = useQueryState('phase', '1');
  const [dual, setDual] = useQueryState('dual', '1');
  const volts = useNum('volts', 230, { min: 50, max: 1000 });
  const breaker = useNum('breaker', 16, { min: 1, max: 1000 });
  const pf = useNum('pf', 0.95, { min: 0.5, max: 1 });
  const upsVa = useNum('va', 3000);
  const upsW = useNum('w', 2700);
  const wh = useNum('wh', 1000);
  const eff = useNum('eff', 90, { min: 10, max: 100 });
  const price = useNum('price', 0.25);
  const parsed = loads.rows.map(parseLoad);
  const notes = parsed.map((p): RowNote[] => (p.error ? [{ tone: p.todo ? 'todo' : 'error', text: p.error }] : [{ tone: 'ok', text: `Together ${fmt(p.count * p.watts)} W.` }]));
  const r = planRack(parsed, {
    volts: volts.value, breaker: breaker.value, dual: dual === '1', phases: phase === '3' ? 3 : 1, powerFactor: pf.value,
    upsVa: upsVa.value, upsW: upsW.value, batteryWh: wh.value, upsEfficiency: eff.value, price: price.value,
  });
  return (
    <>
      <Card title="Devices">
        <RowList list={loads} blank={blankLoad} noun="device" notes={notes} textLabel="One kind per line: name | count | watts" textHint={'"Server | 3 | 450".'}>
          {(row, update, focus) => (
            <>
              <Field label="Device" value={row.name} onChange={(name) => update({ name })} placeholder="Server" autoFocus={focus} mono={false} />
              <Field label="Count" value={row.count} onChange={(count) => update({ count })} placeholder="1" width="6rem" />
              <Field label="Watts each" value={row.watts} onChange={(watts) => update({ watts })} placeholder="450" />
            </>
          )}
        </RowList>
        <p className="hint">Use measured values if you have them. The number on a power supply is its limit, often two to three times what the device takes. Do not count both supplies of one device.</p>
      </Card>
      <Card title="Power feed">
        <div className="row">
          <Select
            label="Connection"
            value={phase === '3' ? '3' : '1'}
            onChange={(p) => {
              setPhase(p);
              volts.set(p === '3' ? '400' : '230');
            }}
            options={[
              { value: '1', label: 'One phase' },
              { value: '3', label: 'Three phases, evenly loaded' },
            ]}
          />
          <NumField label="Voltage" state={volts} hint={phase === '3' ? 'Between two phases' : undefined} />
          <NumField label="Breaker, A" state={breaker} />
          <NumField label="Power factor" state={pf} hint="0.9 to 1 for server supplies" />
        </div>
        <Checkbox label="Two feeds, so each one has to carry everything alone" checked={dual === '1'} onChange={(v) => setDual(v ? '1' : '0')} />
      </Card>
      <Card title="UPS">
        <div className="row">
          <NumField label="Rating, VA" state={upsVa} hint="0 if there is no UPS" />
          <NumField label="Rating, W" state={upsW} />
          <NumField label="Battery energy, Wh" state={wh} hint="Battery volts × amp-hours" />
          <NumField label="Efficiency, %" state={eff} />
          <NumField label="Price per kWh" state={price} />
        </div>
      </Card>
      {r.watts > 0 && (
        <Card title="Result">
          <div className="stats">
            <Stat label="Load" value={`${fmt(r.watts, 0)} W`} sub={`${fmt(r.va, 0)} VA`} />
            <Stat label="Current" value={`${fmt(r.amps)} A`} sub={`at most ${fmt(r.limit)} A on this breaker`} />
            {upsVa.value > 0 && <Stat label="UPS runtime" value={r.minutes ? `about ${fmt(r.minutes, 0)} min` : 'overloaded'} sub="new batteries" />}
            <Stat label="Heat to cool" value={`${fmt(r.heat, 2)} kW`} sub={`${fmt(r.btu, 0)} BTU/h`} />
            <Stat label="Per year" value={`${fmt(r.kwhYear, 0)} kWh`} sub={price.value ? `costs ${fmt(r.costYear, 0)}, without cooling` : undefined} />
          </div>
          <Meter label={dual === '1' ? 'One feed carrying everything' : 'Feed'} value={r.feedUse} text={`${fmt(r.feedUse * 100, 0)} % of the breaker`} />
          {upsVa.value > 0 && <Meter label="UPS" value={r.upsUse} text={`${fmt(r.upsUse * 100, 0)} %`} />}
          {r.problems.map((p) => (
            <Notice key={p} tone="warn">
              {p}
            </Notice>
          ))}
          {upsVa.value > 0 && <p className="hint">Batteries give less energy at high load and with age, so the real runtime is shorter, often by a third or more. Use the runtime table of the manufacturer for the final choice, and test it once a year.</p>}
        </Card>
      )}
    </>
  );
}
