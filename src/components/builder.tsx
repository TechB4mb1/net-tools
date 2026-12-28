/** Building blocks for pages where the input is a list of rows that can grow. */
import { useEffect, useState, type ReactNode } from 'react';
import { useQueryState } from '../hooks';
import type { RowNote } from '../lib/configrows';
import { tableCodec } from '../lib/rows';
import { TextArea } from './ui';

export interface Rows<T> {
  text: string;
  rows: T[];
  setText: (text: string) => void;
  setRows: (rows: T[]) => void;
}

export type TextState = [text: string, setText: (text: string) => void];

/** Rows and their text form. Typing in a field never reformats the other rows. */
export function useRowsOn<T>([text, setTextState]: TextState, parse: (text: string) => T[], format: (rows: T[]) => string): Rows<T> {
  const [rows, setRowsState] = useState(() => parse(text));
  return {
    text,
    rows,
    setText: (t) => {
      setTextState(t);
      setRowsState(parse(t));
    },
    setRows: (next) => {
      setRowsState(next);
      setTextState(format(next));
    },
  };
}

/** Rows whose text form is kept in the URL. */
export const useRows = <T,>(key: string, initial: string, parse: (text: string) => T[], format: (rows: T[]) => string): Rows<T> =>
  useRowsOn(useQueryState(key, initial), parse, format);

/** Rows of plain text fields, stored as "a | b | c" lines in the URL. */
export function useTable<T extends { [K in keyof T]: string }>(key: string, initial: string, blank: T): Rows<T> {
  const codec = tableCodec(blank);
  return useRows(key, initial, codec.parse, codec.format);
}

export function Step({ n, title, badge, children }: { n: number; title: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="step-head">
        <span className="step-num" aria-hidden>
          {n}
        </span>
        <h2>{title}</h2>
        {badge}
      </div>
      {children}
    </section>
  );
}

export function StepBadge({ notes, noun }: { notes: RowNote[][]; noun: string }) {
  if (!notes.length) return <span className="tag">none</span>;
  const open = notes.filter((n) => n.some((x) => x.tone !== 'ok')).length;
  return open ? <span className="badge">{open} to check</span> : <span className="badge badge-ok">{`${notes.length} ${noun}${notes.length === 1 ? '' : 's'}`}</span>;
}

interface RowListProps<T> {
  list: Rows<T>;
  blank: T;
  noun: string;
  notes?: RowNote[][];
  /** Extra buttons next to "Add". */
  extra?: ReactNode;
  textLabel: string;
  textHint: ReactNode;
  children: (row: T, update: (patch: Partial<T>) => void, focus: boolean) => ReactNode;
}

export function RowList<T>({ list, blank, noun, notes, extra, textLabel, textHint, children }: RowListProps<T>) {
  const { rows, setRows } = list;
  // Focus the first field of a row that was just added, once.
  const [added, setAdded] = useState(-1);
  useEffect(() => setAdded(-1), [added]);
  const add = () => {
    setAdded(rows.length);
    setRows([...rows, blank]);
  };
  return (
    <>
      {rows.map((row, i) => (
        <div
          key={i}
          className="layer build-row"
          role="group"
          aria-label={`${noun} ${i + 1}`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.target instanceof HTMLInputElement) add();
          }}
        >
          <div className="build-fields">
            {children(row, (patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r))), i === added)}
            <button type="button" className="icon build-remove" onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove ${noun} ${i + 1}`} title={`Remove ${noun}`}>
              ✕
            </button>
          </div>
          {notes?.[i]?.map((n, j) => (
            <p key={j} className={`build-note note-${n.tone}`}>
              {n.text}
            </p>
          ))}
        </div>
      ))}
      <div className="actions build-actions">
        <button type="button" className="primary" onClick={add}>
          + Add {noun}
        </button>
        {extra}
        {rows.length > 0 && (
          <button type="button" className="link" onClick={() => setRows([])}>
            Clear all
          </button>
        )}
      </div>
      <details className="more">
        <summary>Edit as text</summary>
        <TextArea label={textLabel} value={list.text} onChange={list.setText} rows={6} hint={textHint} />
      </details>
    </>
  );
}
