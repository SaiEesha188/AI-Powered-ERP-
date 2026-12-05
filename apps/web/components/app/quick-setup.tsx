'use client';

import { AlertTriangle, Check } from 'lucide-react';
import Link from 'next/link';
import { type FormEvent, useMemo, useState } from 'react';
import { useApp } from '@/components/app/context';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { ClassRow } from '@/lib/types';

type Level = { level: number; label: string };
type Preset = { name: string; code: string; type?: 'scholastic' | 'co_scholastic'; min?: number; max?: number; on: boolean };

const PRE_PRIMARY: Level[] = [
  { level: -2, label: 'Nursery' },
  { level: -1, label: 'LKG' },
  { level: 0, label: 'UKG' },
];

// The usual Indian school subjects and the levels that study them; each class gets only its own.
const PRESETS: Preset[] = [
  { name: 'English', code: 'ENG', on: true },
  { name: 'Hindi', code: 'HIN', on: true },
  { name: 'Mathematics', code: 'MATH', on: true },
  { name: 'EVS', code: 'EVS', max: 5, on: true },
  { name: 'Science', code: 'SCI', min: 6, max: 10, on: true },
  { name: 'Social Science', code: 'SST', min: 6, max: 10, on: true },
  { name: 'Computer Science', code: 'COMP', min: 1, on: true },
  { name: 'Sanskrit', code: 'SKT', min: 6, max: 10, on: false },
  { name: 'General Knowledge', code: 'GK', min: 1, max: 8, on: false },
  { name: 'Physics', code: 'PHY', min: 11, on: false },
  { name: 'Chemistry', code: 'CHEM', min: 11, on: false },
  { name: 'Biology', code: 'BIO', min: 11, on: false },
  { name: 'Economics', code: 'ECO', min: 11, on: false },
  { name: 'Accountancy', code: 'ACC', min: 11, on: false },
  { name: 'Business Studies', code: 'BST', min: 11, on: false },
  { name: 'Art & Craft', code: 'ART', type: 'co_scholastic', on: true },
  { name: 'Physical Education', code: 'PE', type: 'co_scholastic', on: true },
];

const SECTION_NAMES = 'ABCDEFGH'.split('');

function rangeLabel(p: Preset, term: string) {
  if (p.min === undefined && p.max === undefined) return 'All';
  if (p.min === undefined) return `Up to ${term} ${p.max}`;
  if (p.max === undefined) return `${term} ${p.min} up`;
  return `${term} ${p.min}–${p.max}`;
}

/** Turns "Telugu, Kannada" into subjects with short unique codes. */
function extraSubjects(text: string, taken: Set<string>) {
  return text
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .map((name) => {
      const base = name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'SUB';
      let code = base;
      for (let n = 2; taken.has(code); n += 1) code = `${base}${n}`;
      taken.add(code);
      return { name, code, type: 'scholastic' as const };
    });
}

/** A new school's classes, their sections this year and their subjects, in one step. */
export function QuickSetupDialog({ existing, onClose }: { existing: ClassRow[]; onClose: () => void }) {
  const { term } = useApp();
  const years = useApi<{ id: string; isCurrent: boolean }[]>('/academic-years');
  const levels: Level[] = useMemo(() => [...PRE_PRIMARY, ...Array.from({ length: 12 }, (_, i) => ({ level: i + 1, label: `${term.class} ${i + 1}` }))], [term.class]);
  const have = new Set(existing.map((c) => c.name.toLowerCase()));
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(Array.from({ length: 10 }, (_, i) => i + 1)));
  const [sectionCount, setSectionCount] = useState('2');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(PRESETS.filter((p) => p.on).map((p) => p.code)));
  const [extra, setExtra] = useState('');

  const noYear = years.data && !years.data.some((y) => y.isCurrent);
  const toggle = <T,>(set: Set<T>, value: T) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const plan = useMemo(() => {
    const presets = PRESETS.filter((p) => picked.has(p.code));
    const extras = extraSubjects(extra, new Set(PRESETS.map((p) => p.code)));
    const classes = levels
      .filter((l) => chosen.has(l.level))
      .map((l) => ({
        name: l.label,
        level: l.level,
        subjectCodes: [...presets.filter((p) => (p.min === undefined || l.level >= p.min) && (p.max === undefined || l.level <= p.max)).map((p) => p.code), ...extras.map((e) => e.code)],
      }));
    const used = new Set(classes.flatMap((c) => c.subjectCodes));
    const subjects = [...presets.map(({ name, code, type }) => ({ name, code, type: type ?? 'scholastic' })), ...extras].filter((s) => used.has(s.code));
    const sections = SECTION_NAMES.slice(0, Number(sectionCount));
    return { classes, subjects, sections };
  }, [chosen, picked, extra, sectionCount, levels]);

  const run = useMutate((body: object) => api<{ subjects: number; classes: number; sections: number }>('/classes/quick-setup', { method: 'POST', body }), {
    invalidate: ['/classes', '/subjects', '/sections'],
    success: (r) => `Added ${r.classes} ${term.class.toLowerCase()}${r.classes === 1 ? '' : 'es'}, ${r.sections} ${term.section.toLowerCase()}${r.sections === 1 ? '' : 's'} and ${r.subjects} subject${r.subjects === 1 ? '' : 's'}`,
    onSuccess: onClose,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run.mutate(plan);
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Quick setup"
      description={`Create your ${term.class.toLowerCase()}es, their ${term.section.toLowerCase()}s for this year and their subjects in one go. Anything you already have is kept.`}
      className="max-w-2xl"
      footer={
        <>
          <span className="mr-auto self-center text-[12.5px] text-text-3">
            {plan.classes.length} {term.class.toLowerCase()}
            {plan.classes.length === 1 ? '' : 'es'} × {plan.sections.length} {term.section.toLowerCase()}
            {plan.sections.length === 1 ? '' : 's'}, {plan.subjects.length} subjects
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="quick-setup" loading={run.isPending} disabled={!plan.classes.length || Boolean(noYear && plan.sections.length)}>
            Set up
          </Button>
        </>
      }
    >
      <form id="quick-setup" onSubmit={submit} className="space-y-6">
        {noYear && plan.sections.length > 0 && (
          <p className="flex items-start gap-2 rounded-xl bg-warning-soft px-3.5 py-2.5 text-[13px] text-warning">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>
              {term.section}s belong to an academic year.{' '}
              <Link href="/admin/years" className="font-semibold underline">
                Set the current year
              </Link>{' '}
              first, or choose no {term.section.toLowerCase()}s for now.
            </span>
          </p>
        )}

        <fieldset>
          <legend className="mb-2 flex w-full items-center justify-between text-sm font-medium">
            {term.class}es
            <span className="flex gap-3 text-[12.5px] font-medium">
              <button type="button" className="text-brand hover:underline" onClick={() => setChosen(new Set(levels.map((l) => l.level)))}>
                All
              </button>
              <button type="button" className="text-brand hover:underline" onClick={() => setChosen(new Set(Array.from({ length: 10 }, (_, i) => i + 1)))}>
                1–10
              </button>
              <button type="button" className="text-text-3 hover:underline" onClick={() => setChosen(new Set())}>
                Clear
              </button>
            </span>
          </legend>
          <div className="flex flex-wrap gap-2">
            {levels.map((l) => {
              const on = chosen.has(l.level);
              return (
                <button
                  key={l.level}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setChosen(toggle(chosen, l.level))}
                  className={cn('inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[13px] font-medium transition-colors', on ? 'border-brand bg-brand text-on-brand' : 'border-border bg-surface text-text-2 hover:bg-surface-2')}
                  title={have.has(l.label.toLowerCase()) ? 'Already added; only missing sections and subjects are filled in' : undefined}
                >
                  {on && <Check className="size-3.5" />}
                  {l.label}
                  {have.has(l.label.toLowerCase()) && <span className={cn('text-[11px]', on ? 'text-on-brand/70' : 'text-text-3')}>· added</span>}
                </button>
              );
            })}
          </div>
        </fieldset>

        <Field label={`${term.section}s in each ${term.class.toLowerCase()}`} hint={plan.sections.length ? `Named ${plan.sections.join(', ')}. Add or rename later on each ${term.class.toLowerCase()}.` : `Add ${term.section.toLowerCase()}s later on each ${term.class.toLowerCase()}.`}>
          {(id) => (
            <Select id={id} value={sectionCount} onChange={(e) => setSectionCount(e.target.value)} className="max-w-40">
              <option value="0">None for now</option>
              {SECTION_NAMES.map((_, i) => (
                <option key={i} value={String(i + 1)}>
                  {i + 1}
                </option>
              ))}
            </Select>
          )}
        </Field>

        <fieldset>
          <legend className="mb-1 text-sm font-medium">Subjects</legend>
          <p className="mb-2.5 text-[12.5px] text-text-3">Each {term.class.toLowerCase()} gets only the subjects for its level. You can change any {term.class.toLowerCase()}’s subjects afterwards.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {PRESETS.map((p) => {
              const on = picked.has(p.code);
              return (
                <label key={p.code} className={cn('flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2 text-[13.5px]', on ? 'border-brand/40 bg-brand-soft/40' : 'border-border hover:bg-surface-2')}>
                  <span className="flex items-center gap-2.5">
                    <input type="checkbox" className="size-4 accent-[var(--brand)]" checked={on} onChange={() => setPicked(toggle(picked, p.code))} />
                    <span className="font-medium">{p.name}</span>
                  </span>
                  <span className="text-[12px] text-text-3">{rangeLabel(p, term.class)}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <Field label="Other subjects" hint={`Separate with commas, for example a regional language. Added to every ${term.class.toLowerCase()} you chose.`}>
          {(id) => <Input id={id} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Telugu, Kannada" />}
        </Field>
      </form>
    </Dialog>
  );
}
