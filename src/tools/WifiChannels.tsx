import { useMemo } from 'react';
import { Card, Field, LineErrors, Notice, Row, Select, Stat, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { parseList } from '../lib/prefix';
import { BANDS, bestChannels, channelPlan, nonOverlapping, occupancy, parseInUse, recommendedSet, REGIONS, type Band, type Channel, type Occupancy, type Region } from '../lib/wifi';

const state = (o: Occupancy): 'free' | 'shared' | 'overlap' => (o.partial ? 'overlap' : o.same ? 'shared' : 'free');
const STATE_LABEL = { free: 'Free', shared: 'Shared', overlap: 'Overlapped' };

/** Blocks drawn at their real position and width. Overlapping channels go to separate rows. */
function Spectrum({ items, best }: { items: Occupancy[]; best: Set<number> }) {
  const min = Math.min(...items.map((i) => i.channel.low));
  const max = Math.max(...items.map((i) => i.channel.high));
  const rows: Occupancy[][] = [];
  for (const item of items) {
    const row = rows.find((r) => r[r.length - 1].channel.high <= item.channel.low);
    if (row) row.push(item);
    else rows.push([item]);
  }
  // Keep every block wide enough for a three-digit label; narrow screens scroll.
  const minWidth = ((max - min) / items[0].channel.width) * 32;
  return (
    <div className="spectrum-scroll" tabIndex={0} role="img" aria-label={`Channel layout from ${min} to ${max} MHz. The table below lists the same channels.`}>
      <div style={{ minWidth }}>
        {rows.map((row, i) => (
          <div className="spectrum-row" key={i}>
            {row.map((o) => (
              <span
                key={o.channel.number}
                className={`spectrum-ch is-${state(o)} ${o.channel.dfs ? 'is-dfs' : ''} ${best.has(o.channel.number) ? 'is-best' : ''}`}
                style={{ left: `${((o.channel.low - min) / (max - min)) * 100}%`, width: `${(o.channel.width / (max - min)) * 100}%` }}
                title={`Channel ${o.channel.number}: ${o.channel.low}-${o.channel.high} MHz, ${STATE_LABEL[state(o)].toLowerCase()}`}
              >
                <span>{o.channel.number}</span>
              </span>
            ))}
          </div>
        ))}
        <div className="spectrum-axis mono">
          <span>{min} MHz</span>
          <span>{max} MHz</span>
        </div>
      </div>
    </div>
  );
}

function advice(region: Region, band: Band, width: number): { text: string; tone: 'info' | 'warn' } {
  if (band === '2.4') {
    if (width === 40) return { text: '40 MHz fills most of the 2.4 GHz band and disturbs every neighbor. Use 20 MHz here and wider channels in 5 or 6 GHz.', tone: 'warn' };
    return {
      text: `Use 1, 6 and 11. Two access points on the same channel take turns; on partly overlapping channels, such as 1 and 3, they disturb each other.${region === 'eu' ? ' In Europe 1, 5, 9 and 13 also fit, but only if every network nearby follows that plan.' : ''}`,
      tone: 'info',
    };
  }
  if (band === '5') {
    if (width >= 160) return { text: '160 MHz leaves only two channels, both with radar detection. It suits a single access point, not a network of several.', tone: 'warn' };
    if (width === 80) return { text: '80 MHz is fine for a few access points. For offices with many, 40 or 20 MHz gives more channels to reuse.', tone: 'info' };
    return { text: 'Good choice for networks with many access points, because there are enough channels to keep neighbors apart.', tone: 'info' };
  }
  if (width === 320) return { text: `320 MHz needs Wi-Fi 7, and ${region === 'eu' ? 'only one such channel fits in Europe' : 'only three fit without overlap'}.`, tone: 'warn' };
  return { text: 'Only Wi-Fi 6E and 7 devices can use this band, and WPA3 is mandatory. 80 MHz is a common starting point.', tone: 'info' };
}

const remark = (c: Channel): string => {
  const text = [c.dfs && (c.longCac ? 'radar detection (DFS), 10 minute wait at start' : 'radar detection (DFS)'), c.indoor && 'indoor only'].filter(Boolean).join(', ');
  return text ? text[0].toUpperCase() + text.slice(1) : '—';
};

const LEFT_OUT: Record<Region, Record<Band, string>> = {
  eu: { '2.4': '', '5': 'Channels 149 and up are left out because Europe allows only 25 mW there. ', '6': 'Limits are for low power indoor use. ' },
  us: { '2.4': '', '5': 'Channels 169 to 177 are left out because few devices support them. ', '6': 'Limits are for low power indoor use. ' },
};

export default function WifiChannels() {
  const [regionRaw, setRegion] = useQueryState('region', 'eu');
  const [bandRaw, setBand] = useQueryState('band', '5');
  const [widthRaw, setWidth] = useQueryState('width', '40');
  const [used, setUsed] = useQueryState('used', '');

  const region: Region = regionRaw === 'us' ? 'us' : 'eu';
  const bandDef = BANDS.find((b) => b.value === bandRaw) ?? BANDS[1];
  const band = bandDef.value;
  const widths: readonly number[] = bandDef.widths;
  const width = widths.includes(Number(widthRaw)) ? Number(widthRaw) : 20;

  const r = useMemo(() => {
    const entries = parseList(used, (s) => parseInUse(s, region, band));
    const plan = channelPlan(region, band, width);
    const inUse = entries.flatMap((e) => (e.value ? [e.value] : []));
    const occ = occupancy(plan, inUse);
    const candidates = new Set(recommendedSet(plan).map((c) => c.number));
    const best = bestChannels(occ.filter((o) => candidates.has(o.channel.number)));
    return { entries, plan, inUse, occ, best, separate: nonOverlapping(plan) };
  }, [region, band, width, used]);

  const tip = advice(region, band, width);
  const noDfs = r.separate.filter((c) => !c.dfs).length;
  const bestState = r.best[0] ? state(r.best[0]) : 'free';

  return (
    <>
      <ToolHeader title="Wi-Fi channel planner">Shows which channels exist at each width, which ones overlap, and which are the least disturbed by networks you already see.</ToolHeader>

      <Card>
        <Row>
          <Select label="Region" value={region} onChange={setRegion} options={REGIONS.map((x) => ({ value: x.value as string, label: x.label }))} />
          <Select label="Band" value={band as string} onChange={setBand} options={BANDS.map((b) => ({ value: b.value as string, label: b.label }))} />
          <Select label="Channel width" value={width} onChange={(w) => setWidth(String(w))} options={widths.map((w) => ({ value: w, label: `${w} MHz` }))} />
        </Row>
        <Field
          label="Channels already in use nearby (optional)"
          value={used}
          onChange={setUsed}
          placeholder={band === '2.4' ? '1, 6, 6' : band === '5' ? '36/80, 100, 108/40' : '5, 37/80'}
          hint="Separate with commas. Add the width after a slash if it is not 20 MHz, and repeat a channel once per network."
        />
        <LineErrors errors={r.entries} />
        <Notice tone={tip.tone}>{tip.text}</Notice>
      </Card>

      <div className="stats">
        <Stat label="Channels without overlap" value={r.separate.length} sub={band === '5' ? `${noDfs} without radar detection` : `at ${width} MHz`} />
        <Stat
          label={r.inUse.length ? 'Best choice now' : 'Suggested channels'}
          value={r.best.length > 8 ? `${r.best.length} channels` : r.best.map((o) => o.channel.number).join(', ')}
          sub={!r.inUse.length ? 'Give each access point a different one' : bestState === 'free' ? 'Free of the listed networks' : bestState === 'shared' ? 'Shared with a neighbor, no partial overlap' : 'Every channel is disturbed; these the least'}
        />
      </div>

      <Card title="Spectrum">
        <Spectrum items={r.occ} best={new Set(r.best.map((o) => o.channel.number))} />
        <ul className="legend">
          <li><span className="swatch is-best" /> {r.inUse.length ? 'Best choice' : 'Suggested'}</li>
          <li><span className="swatch is-free" /> Free</li>
          <li><span className="swatch is-shared" /> Shared</li>
          <li><span className="swatch is-overlap" /> Overlapped</li>
          {band === '5' && <li><span className="swatch is-free is-dfs" /> Radar detection (dashed)</li>}
        </ul>
      </Card>

      <Card title="Channels">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="num">Channel</th>
                {width > 20 && <th>Made of</th>}
                <th className="num">Center</th>
                <th>Range (MHz)</th>
                <th className="num">Max EIRP</th>
                {r.inUse.length > 0 && <th>Now</th>}
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              {r.occ.map((o) => (
                <tr key={o.channel.number}>
                  <td className="num mono"><strong>{o.channel.number}</strong></td>
                  {width > 20 && <td className="mono">{o.channel.members.length > 4 ? `${o.channel.members[0]}–${o.channel.members[o.channel.members.length - 1]}` : o.channel.members.join(', ')}</td>}
                  <td className="num mono">{o.channel.center}</td>
                  <td className="mono">{o.channel.low}–{o.channel.high}</td>
                  <td className="num">{o.channel.maxEirp} dBm</td>
                  {r.inUse.length > 0 && <td>{STATE_LABEL[state(o)]}{o.same + o.partial > 1 ? ` (${o.same + o.partial})` : ''}</td>}
                  <td className="remarks">{remark(o.channel)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          {LEFT_OUT[region][band]}
          {band === '5' && 'Power limits assume DFS and TPC where required. '}
          Rules change and differ by country, so check with your regulator before setting power by hand.
        </p>
      </Card>
    </>
  );
}
