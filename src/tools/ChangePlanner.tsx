import { useMemo, useState } from 'react';
import { RowList, Step, useRowsOn, type TextState } from '../components/builder';
import { CodeBlock, Field, Notice, Select, Stat, ToolHeader } from '../components/ui';
import { blankCheck, blankStep, clock, renderPlan, TEMPLATES, timeline, type ChangePlan, type CheckRow, type Format, type StepRow } from '../lib/changeplan';
import { tableCodec } from '../lib/rows';
import { storageGet, storageSet } from '../storage';

const checkCodec = tableCodec(blankCheck);
// The duration comes first in the text form, so a step can be long.
const stepCodec = {
  parse: (text: string): StepRow[] => tableCodec({ minutes: '', text: '' }).parse(text),
  format: (rows: StepRow[]) => tableCodec({ minutes: '', text: '' }).format(rows),
};

type Draft = Record<'title' | 'ticket' | 'systems' | 'owner' | 'reason' | 'impact' | 'start' | 'window' | 'before' | 'steps' | 'after' | 'rollback', string>;
const EMPTY: Draft = { title: '', ticket: '', systems: '', owner: '', reason: '', impact: '', start: '', window: '', before: '', steps: '', after: '', rollback: '' };

function fromTemplate(id: string, keep: Draft): Draft {
  const t = TEMPLATES.find((x) => x.id === id)?.plan;
  if (!t) return EMPTY;
  return { ...keep, ...t, before: checkCodec.format(t.before), after: checkCodec.format(t.after), steps: stepCodec.format(t.steps), rollback: stepCodec.format(t.rollback) };
}

function load(): Draft {
  try {
    const saved = JSON.parse(storageGet('change', 'session') ?? 'null') as Partial<Draft> | null;
    if (saved) return { ...EMPTY, ...saved };
  } catch {
    /* start with the template */
  }
  return fromTemplate(TEMPLATES[0].id, EMPTY);
}

/** The draft names systems and people, so it stays in this tab and out of the URL. */
export default function ChangePlanner() {
  const [draft, setDraft] = useState(load);
  // Rows keep their own state. A new number makes them read a freshly loaded template.
  const [version, setVersion] = useState(0);
  const save = (next: Draft) => {
    setDraft(next);
    storageSet('change', JSON.stringify(next), 'session');
  };
  return (
    <Editor
      key={version}
      draft={draft}
      onChange={save}
      onReplace={(next) => {
        save(next);
        setVersion(version + 1);
      }}
    />
  );
}

function Editor({ draft, onChange, onReplace }: { draft: Draft; onChange: (d: Draft) => void; onReplace: (d: Draft) => void }) {
  const [format, setFormat] = useState<Format>('markdown');
  const [template, setTemplate] = useState(TEMPLATES[0].id);
  const field = (key: keyof Draft): TextState => [draft[key], (v) => onChange({ ...draft, [key]: v })];
  const before = useRowsOn<CheckRow>(field('before'), checkCodec.parse, checkCodec.format);
  const steps = useRowsOn<StepRow>(field('steps'), stepCodec.parse, stepCodec.format);
  const after = useRowsOn<CheckRow>(field('after'), checkCodec.parse, checkCodec.format);
  const rollback = useRowsOn<StepRow>(field('rollback'), stepCodec.parse, stepCodec.format);

  const plan: ChangePlan = useMemo(
    () => ({ ...draft, before: before.rows, steps: steps.rows, after: after.rows, rollback: rollback.rows }),
    [draft, before.rows, steps.rows, after.rows, rollback.rows],
  );
  const t = timeline(plan);
  const code = renderPlan(plan, format);
  const input = (key: keyof Draft, label: string, placeholder: string) => <Field label={label} value={draft[key]} onChange={field(key)[1]} placeholder={placeholder} mono={false} />;

  const checks = (list: typeof before, label: string) => (
    <RowList list={list} blank={blankCheck} noun="check" textLabel="One check per line" textHint={null}>
      {(row, update, focus) => <Field label={label} value={row.text} onChange={(text) => update({ text })} autoFocus={focus} mono={false} />}
    </RowList>
  );
  const actions = (list: typeof steps, timed: boolean) => {
    let at = 0;
    const times = list.rows.map((r) => {
      const now = at;
      at += t.steps.length && r.text.trim() ? Number(r.minutes.replace(',', '.')) || 0 : 0;
      return now;
    });
    return (
      <RowList
        list={list}
        blank={blankStep}
        noun="step"
        notes={timed ? list.rows.map((r, i) => (r.text.trim() ? [{ tone: 'ok' as const, text: draft.start ? `Starts at ${clock(draft.start, times[i])}` : `Starts after ${times[i]} minutes` }] : [{ tone: 'todo' as const, text: 'Describe the step.' }])) : undefined}
        textLabel="One step per line: minutes | what to do"
        textHint={'"15 | Load the image".'}
      >
        {(row, update, focus) => (
          <>
            <div className="field build-wide">
              <Field label="What to do" value={row.text} onChange={(text) => update({ text })} autoFocus={focus} mono={false} />
            </div>
            <Field label="Minutes" value={row.minutes} onChange={(minutes) => update({ minutes })} placeholder="10" width="6rem" />
          </>
        )}
      </RowList>
    );
  };

  return (
    <>
      <ToolHeader title="Change plan">
        Plan a maintenance window with steps, checks and a way back, then copy the result into your ticket. The page works out when each step starts and when you have to turn back.
      </ToolHeader>

      <Step n={1} title="Describe the change">
        <div className="row">
          <Select label="Template" value={template} onChange={setTemplate} options={TEMPLATES.map((x) => ({ value: x.id, label: x.label }))} />
          <div className="field field-check">
            <div className="actions">
              <button type="button" onClick={() => onReplace(fromTemplate(template, draft))}>
                Load template
              </button>
              <button type="button" className="link" onClick={() => onReplace(EMPTY)}>
                Start empty
              </button>
            </div>
          </div>
        </div>
        <div className="row">
          {input('title', 'Title', 'What changes, in one line')}
          {input('ticket', 'Ticket (optional)', 'CHG-1234')}
        </div>
        <div className="row">
          {input('systems', 'Systems', 'SW-01, SW-02')}
          {input('owner', 'Responsible (optional)', 'Name or team')}
        </div>
        <div className="row">
          {input('reason', 'Reason', 'Why this is needed')}
          {input('impact', 'Impact on users', 'What does not work, and for how long')}
        </div>
        <div className="row">
          <div className="field">
            <label htmlFor="change-start">Start (optional)</label>
            <input id="change-start" type="datetime-local" value={draft.start} onChange={(e) => field('start')[1](e.target.value)} />
          </div>
          <Field label="Window in minutes" value={draft.window} onChange={field('window')[1]} placeholder="90" />
        </div>
      </Step>

      <Step n={2} title="Check before you start">
        <p className="step-why">Everything that has to be true or noted down before the first step. If one of these fails, you do not start.</p>
        {checks(before, 'Check')}
      </Step>
      <Step n={3} title="Steps">{actions(steps, true)}</Step>
      <Step n={4} title="Check afterwards">
        <p className="step-why">How you know that it worked. Include one test from the point of view of a user.</p>
        {checks(after, 'Check')}
      </Step>
      <Step n={5} title="Rollback">
        <p className="step-why">How to get back to the state before the change, and how long that takes.</p>
        {actions(rollback, false)}
      </Step>

      <Step n={6} title="Copy the plan">
        <div className="stats">
          <Stat label="Work" value={`${t.work} min`} sub={t.window ? `of ${t.window} min` : undefined} />
          <Stat label="Rollback" value={`${t.back} min`} />
          {t.window > 0 && t.back > 0 && t.decide >= 0 && <Stat label="Turn back at the latest" value={clock(draft.start, t.decide)} sub={t.decide >= t.work ? `${t.decide - t.work} min after the last step` : 'before the last step ends'} />}
        </div>
        {t.problems.map((p) => (
          <Notice key={p} tone="warn">
            {p}
          </Notice>
        ))}
        <div className="segmented" role="radiogroup" aria-label="Format">
          {(['markdown', 'text'] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={format === f} className={format === f ? 'on' : undefined} onClick={() => setFormat(f)}>
              {f === 'markdown' ? 'Markdown' : 'Plain text'}
            </button>
          ))}
        </div>
        <div className="plan-text">
          <CodeBlock code={code} />
        </div>
        <p className="hint">The draft stays in this browser tab until you close it. It is not put in the address.</p>
      </Step>
    </>
  );
}
