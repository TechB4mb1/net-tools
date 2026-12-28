import { useQueryState } from '../hooks';
import { num } from '../lib/rows';
import { Field } from './ui';

export interface NumState {
  raw: string;
  set: (v: string) => void;
  /** The entered number, or the default while the input is empty or wrong. */
  value: number;
  error?: string;
}

/** A number kept in the URL, checked against its limits. */
export function useNum(key: string, initial: number, { min = 0, max = 1e9, whole = false }: { min?: number; max?: number; whole?: boolean } = {}): NumState {
  const [raw, set] = useQueryState(key, String(initial));
  const n = num(raw);
  const ok = !Number.isNaN(n) && n >= min && n <= max && (!whole || Number.isInteger(n));
  const range = max < 1e9 ? `from ${min} to ${max}` : `of at least ${min}`;
  return { raw, set, value: ok ? n : initial, error: ok ? undefined : `Enter a ${whole ? 'whole ' : ''}number ${range}. Using ${initial} for now.` };
}

export function NumField({ label, state, hint }: { label: string; state: NumState; hint?: string }) {
  return <Field label={label} value={state.raw} onChange={state.set} hint={state.error ? <span className="error-text">{state.error}</span> : hint} />;
}

/** Share of a limit as a bar. */
export function Meter({ label, value, text }: { label: string; value: number; text: string }) {
  const tone = value > 1 ? 'over' : value > 0.8 ? 'high' : 'ok';
  return (
    <div className="meter">
      <div className="meter-head">
        <span>{label}</span>
        <span className="mono">{text}</span>
      </div>
      <div className="meter-track">
        <div className={`meter-fill meter-${tone}`} style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
      </div>
    </div>
  );
}
