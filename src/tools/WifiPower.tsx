import { useState } from 'react';
import { Card, ErrorText, Field, Row, Select, Stat, ToolHeader } from '../components/ui';
import { useQueryState } from '../hooks';
import { dbmToMw, eirp, formatPower, mwToDbm, POWER_LIMITS, REGIONS, type Region } from '../lib/wifi';

const parse = (s: string): number => {
  const t = s.trim().replace(',', '.').replace('−', '-');
  return t && Number.isFinite(Number(t)) ? Number(t) : NaN;
};
const round = (n: number, digits = 2): string => String(Number(n.toFixed(digits)));

const SIGNAL = [
  ['-30 dBm', 'Right next to the access point'],
  ['-50 dBm', 'Excellent'],
  ['-60 dBm', 'Very good, full speed for most devices'],
  ['-65 dBm', 'Common design target for voice and roaming'],
  ['-70 dBm', 'Fine for web and mail, video gets shaky'],
  ['-80 dBm', 'Unreliable, connection drops likely'],
  ['-90 dBm', 'Close to the noise floor, no usable link'],
];

function Converter() {
  const [dbm, setDbm] = useQueryState('dbm', '20');
  // Text of the mW field while it is being edited; otherwise it follows the dBm value.
  const [mwText, setMwText] = useState<string | null>(null);
  const d = parse(dbm);
  const mw = mwText ?? (Number.isFinite(d) ? String(Number(dbmToMw(d).toPrecision(4))) : '');
  const mwValue = parse(mw);
  const badMw = mwText !== null && !(mwValue > 0);
  const ok = Number.isFinite(d) && !badMw;

  return (
    <Card title="Convert">
      <Row>
        <Field label="dBm" value={badMw ? '' : dbm} onChange={(v) => { setMwText(null); setDbm(v); }} />
        <Field
          label="mW"
          value={mw}
          onChange={(v) => {
            setMwText(v);
            const n = parse(v);
            if (n > 0) setDbm(round(mwToDbm(n), 3));
          }}
        />
      </Row>
      {ok ? (
        <div className="stats">
          <Stat label="Power" value={formatPower(dbmToMw(d))} sub={`${round(d)} dBm`} />
          <Stat label="3 dB more" value={formatPower(dbmToMw(d + 3))} sub="about double" />
          <Stat label="3 dB less" value={formatPower(dbmToMw(d - 3))} sub="about half" />
          <Stat label="10 dB more" value={formatPower(dbmToMw(d + 10))} sub="ten times" />
        </div>
      ) : (
        <ErrorText>{badMw ? 'Enter a power above 0 mW.' : 'Enter a number.'}</ErrorText>
      )}
    </Card>
  );
}

function Eirp() {
  const [tx, setTx] = useQueryState('tx', '17');
  const [gain, setGain] = useQueryState('gain', '4');
  const [loss, setLoss] = useQueryState('loss', '0');
  const [regionRaw, setRegion] = useQueryState('region', 'eu');
  const region: Region = regionRaw === 'us' ? 'us' : 'eu';
  const total = eirp(parse(tx), parse(gain), parse(loss));

  return (
    <Card title="Radiated power (EIRP)">
      <Row>
        <Field label="Transmit power (dBm)" value={tx} onChange={setTx} />
        <Field label="Antenna gain (dBi)" value={gain} onChange={setGain} />
        <Field label="Cable loss (dB)" value={loss} onChange={setLoss} />
        <Select label="Region" value={region as string} onChange={setRegion} options={REGIONS.map((r) => ({ value: r.value as string, label: r.label }))} />
      </Row>
      {Number.isFinite(total) ? (
        <>
          <div className="stats">
            <Stat label="EIRP" value={`${round(total)} dBm`} sub={formatPower(dbmToMw(total))} />
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Band</th>
                  <th className="num">Limit</th>
                  <th>Your setup</th>
                  <th>Conditions</th>
                </tr>
              </thead>
              <tbody>
                {POWER_LIMITS.filter((l) => l.region === region).map((l) => {
                  const over = total - l.dbm;
                  return (
                    <tr key={l.label}>
                      <td>{l.label}</td>
                      <td className="num">{l.dbm} dBm ({formatPower(Math.round(dbmToMw(l.dbm)))})</td>
                      <td>{over > 0.005 ? <span className="badge badge-equal">{round(over)} dB too high</span> : <span className="badge badge-ok">Within limit</span>}</td>
                      <td className="remarks">{l.note ?? '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">Access points often show transmit power per antenna chain. Add 3 dB for two chains and 6 dB for four. Limits are a guide, so check with your regulator.</p>
        </>
      ) : (
        <ErrorText>Enter a number in every field.</ErrorText>
      )}
    </Card>
  );
}

export default function WifiPower() {
  return (
    <>
      <ToolHeader title="Wi-Fi power converter">Converts between dBm and milliwatts, and checks whether an access point with its antenna stays within the legal limit.</ToolHeader>
      <Converter />
      <Eirp />
      <Card title="What a received signal means">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="num">Signal (RSSI)</th>
                <th>Typical experience</th>
              </tr>
            </thead>
            <tbody>
              {SIGNAL.map(([v, t]) => (
                <tr key={v}>
                  <td className="num mono">{v}</td>
                  <td>{t}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">Rules of thumb. The distance to the noise matters just as much: aim for at least 25 dB.</p>
      </Card>
    </>
  );
}
