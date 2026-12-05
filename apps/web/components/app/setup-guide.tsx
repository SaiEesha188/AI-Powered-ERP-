'use client';

import { CheckCircle2, ChevronRight, Circle, Rocket } from 'lucide-react';
import Link from 'next/link';
import { useApp } from '@/components/app/context';
import { Card, CardHeader, Progress } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { useApi } from '@/lib/query';

/** First-run checklist for a newly onboarded school; disappears once the basics are in place. */
export function SetupGuide() {
  const { can, term } = useApp();
  const manage = can('calendar.manage') && can('academics.manage') && can('students.manage');
  const years = useApi<{ isCurrent: boolean }[]>(manage ? '/academic-years' : null);
  const hasYear = Boolean(years.data?.some((y) => y.isCurrent));
  const classes = useApi<{ id: string; subjects: unknown[] }[]>(manage ? '/classes' : null);
  const staff = useApi<{ id: string; roles: string[] }[]>(manage ? '/staff' : null);
  const sections = useApi<{ id: string; classTeacherId: string | null; assignments: unknown[] }[]>(manage && hasYear ? '/sections' : null);
  const students = useApi<unknown[]>(manage ? '/students?limit=1' : null);
  const fees = useApi<unknown[]>(manage && hasYear && can('fees.manage') ? '/fees/structures' : null);
  const slots = useApi<unknown[]>(manage ? '/timetable/slots' : null);
  if (!manage || !years.data || !classes.data || !staff.data || !students.data || !slots.data || (hasYear && can('fees.manage') && !fees.data)) return null;

  const teachers = staff.data.filter((s) => s.roles.some((r) => r === 'teacher' || r === 'class_teacher')).length;
  const steps = [
    { label: 'Set the current academic year', hint: 'April to March is filled in for you.', done: hasYear, href: '/admin/years' },
    {
      label: `Add ${term.class.toLowerCase()}es, ${term.section.toLowerCase()}s and subjects`,
      hint: 'Quick setup creates them all in one step.',
      done: classes.data.length > 0 && classes.data.some((c) => c.subjects.length > 0) && Boolean(sections.data?.length),
      href: classes.data.length ? '/admin/classes' : '/admin/classes?quick=1',
    },
    { label: `Add ${term.teacher.toLowerCase()}s and office staff`, hint: 'Each gets a login on their mobile number.', done: teachers > 0, href: '/admin/staff' },
    {
      label: `Assign class teachers and subject ${term.teacher.toLowerCase()}s`,
      hint: `On each ${term.section.toLowerCase()}: who is the class teacher and who teaches what.`,
      done: Boolean(sections.data?.length && sections.data.some((s) => s.assignments.length > 0)),
      href: '/admin/classes',
    },
    { label: `Admit ${term.student.toLowerCase()}s with their parents`, hint: 'Import from Excel, or one at a time. Parents get the app.', done: students.data.length > 0, href: '/admin/students' },
    { label: 'Set the bell schedule and timetables', hint: 'Periods and breaks, then each section’s week.', done: slots.data.length > 0, href: '/admin/timetable?tab=slots' },
    ...(can('fees.manage') ? [{ label: 'Set up fees', hint: `One structure per ${term.class.toLowerCase()}, then raise invoices.`, done: Boolean(fees.data?.length), href: '/admin/fees?tab=structures' }] : []),
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;

  return (
    <Card className="mb-6">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Rocket className="size-4 text-brand" /> Get your school ready
          </span>
        }
        description={`${done} of ${steps.length} done. Teachers and parents can start using the apps once these are in.`}
      />
      <div className="px-5 pb-2">
        <Progress value={(done / steps.length) * 100} tone="accent" />
      </div>
      <ul className="divide-y divide-border">
        {steps.map((s, i) => {
          const next = !s.done && steps.slice(0, i).every((p) => p.done);
          return (
            <li key={s.label}>
              <Link href={s.href} className="flex items-center gap-3 px-5 py-3 text-sm transition-colors hover:bg-surface-2">
                {s.done ? <CheckCircle2 className="size-5 shrink-0 text-success" /> : <Circle className={cn('size-5 shrink-0', next ? 'text-brand' : 'text-text-3')} />}
                <span className="min-w-0 flex-1">
                  <span className={cn('block', s.done ? 'text-text-3 line-through' : next ? 'font-semibold text-text' : 'text-text-2')}>{s.label}</span>
                  {!s.done && <span className="block text-[12.5px] text-text-3">{s.hint}</span>}
                </span>
                {!s.done && <ChevronRight className="size-4 text-text-3" />}
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
