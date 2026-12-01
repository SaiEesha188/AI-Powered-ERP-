'use client';

import { AlertTriangle, ArrowLeft, Check } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, use } from 'react';
import { Badge, EmptyState, Progress, Skeleton } from '@/components/ui/card';
import { api } from '@/lib/api';
import { cn, formatDate, todayLocal } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { SectionSyllabus, SyllabusStatus } from '@/lib/types';

const STEPS: { value: SyllabusStatus; label: string; active: string }[] = [
  { value: 'not_started', label: 'Not started', active: 'bg-surface-2 text-text' },
  { value: 'in_progress', label: 'Teaching', active: 'bg-info text-white' },
  { value: 'completed', label: 'Done', active: 'bg-success text-white' },
];

function UnitChecklist({ sectionId }: { sectionId: string }) {
  const subjectId = useSearchParams().get('subjectId') ?? '';
  const data = useApi<SectionSyllabus>(`/curriculum/sections/${sectionId}`);
  const set = useMutate((v: { unitId: string; status: SyllabusStatus }) => api(`/curriculum/sections/${sectionId}/units/${v.unitId}`, { method: 'PUT', body: { status: v.status } }), { invalidate: ['/curriculum'] });
  const today = todayLocal();
  if (!data.data) return <Skeleton className="h-96 rounded-2xl" />;
  const subject = data.data.subjects.find((s) => s.id === subjectId);
  return (
    <div className="space-y-4">
      <Link href="/teacher/syllabus" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-text-3">
        <ArrowLeft className="size-4" /> Syllabus
      </Link>
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{subject?.name ?? 'Syllabus'}</h1>
        <p className="text-[13.5px] text-text-3">
          {data.data.section.className} · {data.data.section.name}
          {subject ? ` · ${subject.coverage.completed} of ${subject.coverage.total} units done` : ''}
        </p>
      </div>
      {subject && subject.coverage.total > 0 && <Progress value={subject.coverage.percent ?? 0} tone={subject.coverage.behind ? 'warning' : 'brand'} />}
      {!subject?.units.length ? (
        <EmptyState icon={Check} title="No syllabus plan yet" description="Plans are written on the office portal under Curriculum; ask your HOD or add it there." />
      ) : (
        <ol className="space-y-2.5">
          {subject.units.map((u, i) => {
            const behind = u.status !== 'completed' && u.targetDate !== null && u.targetDate < today;
            return (
              <li key={u.id} className={cn('rounded-2xl border bg-surface p-4 shadow-soft', behind ? 'border-warning/50' : 'border-border', u.status === 'completed' && 'opacity-80')}>
                <div className="flex items-start gap-3">
                  <span className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold', u.status === 'completed' ? 'bg-success text-white' : u.status === 'in_progress' ? 'bg-info-soft text-info' : 'bg-surface-2 text-text-3')}>{u.status === 'completed' ? <Check className="size-4" /> : i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{u.name}</span>
                    {u.topics.length > 0 && <span className="block text-[13px] text-text-2">{u.topics.join(' · ')}</span>}
                    <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px] text-text-3">
                      {u.plannedPeriods && <span>{u.plannedPeriods} periods</span>}
                      {u.targetDate && <span>· target {formatDate(u.targetDate, { day: 'numeric', month: 'short' })}</span>}
                      {u.completedOn && <span>· done {formatDate(u.completedOn, { day: 'numeric', month: 'short' })}</span>}
                      {behind && (
                        <Badge tone="warning">
                          <AlertTriangle className="size-3" /> Behind
                        </Badge>
                      )}
                    </span>
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-surface-2/70 p-1" role="radiogroup" aria-label={`${u.name} status`}>
                  {STEPS.map((s) => (
                    <button key={s.value} type="button" role="radio" aria-checked={u.status === s.value} disabled={set.isPending} onClick={() => u.status !== s.value && set.mutate({ unitId: u.id, status: s.value })} className={cn('h-10 rounded-lg text-[13px] font-semibold transition-colors', u.status === s.value ? s.active : 'text-text-3')}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ sectionId: string }> }) {
  const { sectionId } = use(params);
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-2xl" />}>
      <UnitChecklist sectionId={sectionId} />
    </Suspense>
  );
}
