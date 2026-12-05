'use client';

import { ArrowUpRight, CalendarRange, Check, GraduationCap, Plus, Search, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmAction } from '@/components/ui/confirm';
import { useApp } from '@/components/app/context';
import { PageHeader } from '@/components/app/page';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/form';
import { Dialog, Sheet } from '@/components/ui/overlay';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { StudentRow } from '@/lib/types';

interface AcademicYear {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  terms: { id: string; name: string; seq: number; startDate: string; endDate: string }[];
}

interface Plan {
  from: { id: string; name: string };
  to: { id: string; name: string; enrolled: number };
  sections: { sectionId: string; className: string; sectionName: string; students: number; graduates: boolean; target: { classId: string; className: string; sectionName: string; exists: boolean } | null }[];
}

export default function YearsPage() {
  const { can, term } = useApp();
  const years = useApi<AcademicYear[]>('/academic-years');
  const [creating, setCreating] = useState(false);
  const [promoteInto, setPromoteInto] = useState<AcademicYear | null>(null);
  const [confirmCurrent, setConfirmCurrent] = useState<AcademicYear | null>(null);
  const makeCurrent = useMutate((id: string) => api(`/academic-years/${id}/make-current`, { method: 'POST' }), { invalidate: ['/'], success: 'Current year changed', onSuccess: () => setConfirmCurrent(null) });
  const manage = can('calendar.manage');
  const current = years.data?.find((y) => y.isCurrent);
  return (
    <>
      <PageHeader
        title="Academic years"
        description="The current year drives every register and report. Set up the next year, then promote students into it at year end."
        actions={
          manage && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New year
            </Button>
          )
        }
      />
      {years.isLoading ? (
        <Skeleton className="h-64" />
      ) : !years.data?.length ? (
        <Card>
          <EmptyState
            icon={CalendarRange}
            title="No academic year yet"
            description="Create this year first: sections, attendance, exams and fees all belong to it."
            action={
              manage && (
                <Button onClick={() => setCreating(true)}>
                  <Plus className="size-4" /> Create this year
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {years.data.map((y) => {
            const upcoming = current ? y.startDate >= current.endDate : false;
            return (
              <Card key={y.id} className={y.isCurrent ? 'border-brand/40' : undefined}>
                <CardHeader
                  title={
                    <span className="flex items-center gap-2">
                      {y.name}
                      {y.isCurrent && (
                        <Badge tone="brand" dot>
                          Current
                        </Badge>
                      )}
                    </span>
                  }
                  description={`${formatDate(y.startDate)} – ${formatDate(y.endDate)}`}
                />
                <CardBody className="pt-3">
                  {y.terms.length ? (
                    <ul className="divide-y divide-border text-sm">
                      {y.terms.map((t) => (
                        <li key={t.id} className="flex items-center justify-between py-1.5">
                          <span className="font-medium">{t.name}</span>
                          <span className="text-text-3">
                            {formatDate(t.startDate, { day: 'numeric', month: 'short' })} – {formatDate(t.endDate, { day: 'numeric', month: 'short' })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[13px] text-text-3">No terms defined.</p>
                  )}
                  {manage && !y.isCurrent && (
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      {upcoming && can('academics.manage') && can('students.manage') && (
                        <Button variant="outline" size="sm" onClick={() => setPromoteInto(y)}>
                          <GraduationCap className="size-4" /> Promote {term.student.toLowerCase()}s into this year
                        </Button>
                      )}
                      <Button size="sm" onClick={() => setConfirmCurrent(y)}>
                        <Check className="size-4" /> Make current
                      </Button>
                    </div>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
      {creating && <NewYearSheet first={!current} onClose={() => setCreating(false)} />}
      {promoteInto && <PromoteSheet year={promoteInto} onClose={() => setPromoteInto(null)} />}
      <Dialog
        open={!!confirmCurrent}
        onOpenChange={() => setConfirmCurrent(null)}
        title={`Make ${confirmCurrent?.name} the current year?`}
        description="Registers, timetables, fees and dashboards switch to this year at once. Promote students first so sections are not empty."
        footer={
          <Button onClick={() => confirmCurrent && makeCurrent.mutate(confirmCurrent.id)} loading={makeCurrent.isPending}>
            Make current
          </Button>
        }
      >
        <p className="text-sm text-text-2">This can be switched back from the other year’s card.</p>
      </Dialog>
    </>
  );
}

/** The current Indian school year (April to March), as a starting suggestion. */
function suggestedYear() {
  const now = new Date();
  const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { name: `${start}–${String(start + 1).slice(2)}`, startDate: `${start}-04-01`, endDate: `${start + 1}-03-31` };
}

function NewYearSheet({ first, onClose }: { first: boolean; onClose: () => void }) {
  const [form, setForm] = useState(first ? suggestedYear() : { name: '', startDate: '', endDate: '' });
  // A school's first year becomes the current one straight away: nothing works without it.
  const create = useMutate(
    async (body: object) => {
      const year = await api<{ id: string }>('/academic-years', { method: 'POST', body });
      if (first) await api(`/academic-years/${year.id}/make-current`, { method: 'POST' });
      return year;
    },
    { invalidate: ['/'], success: first ? 'Academic year created and set as current' : 'Academic year created', onSuccess: onClose },
  );
  function submit(e: FormEvent) {
    e.preventDefault();
    create.mutate(form);
  }
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="New academic year"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="year-form" loading={create.isPending} disabled={!form.name || !form.startDate || !form.endDate}>
            Create
          </Button>
        </>
      }
    >
      <form id="year-form" onSubmit={submit} className="space-y-4">
        <Field label="Name">{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="2027–28" required autoFocus />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts">{(id) => <Input id={id} type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} required />}</Field>
          <Field label="Ends">{(id) => <Input id={id} type="date" value={form.endDate} min={form.startDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required />}</Field>
        </div>
      </form>
    </Sheet>
  );
}

/** Preview of the move, a list of students to hold back, then one click. */
function PromoteSheet({ year, onClose }: { year: AcademicYear; onClose: () => void }) {
  const { term } = useApp();
  const plan = useApi<Plan>(`/academic-years/${year.id}/promotion-plan`);
  const [q, setQ] = useState('');
  const search = useApi<StudentRow[]>(q.trim().length >= 2 ? `/students?q=${encodeURIComponent(q.trim())}&status=active` : null);
  const [detained, setDetained] = useState<StudentRow[]>([]);
  const [done, setDone] = useState<{ promoted: number; detained: number; graduated: number; skipped: number; sectionsCreated: number } | null>(null);
  const promote = useMutate((body: object) => api<NonNullable<typeof done>>(`/academic-years/${year.id}/promote`, { method: 'POST', body }), { invalidate: ['/students', '/sections', '/academic-years'], onSuccess: (r) => setDone(r) });
  const total = plan.data?.sections.reduce((n, s) => n + s.students, 0) ?? 0;
  const router = useRouter();
  const makeCurrent = useMutate((id: string) => api(`/academic-years/${id}/make-current`, { method: 'POST' }), {
    invalidate: ['/'],
    success: `${year.name} is now the current year`,
    onSuccess: () => router.push('/admin/classes'),
  });
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={`Promote into ${year.name}`}
      description={plan.data ? `From ${plan.data.from.name}: ${total} ${term.student.toLowerCase()}s. Sections of the same name are created in the new year where missing.` : undefined}
      width="max-w-2xl"
      footer={
        done ? (
          <>
            <Button variant={year.isCurrent ? 'primary' : 'ghost'} onClick={onClose}>
              {year.isCurrent ? 'Done' : 'Later'}
            </Button>
            {!year.isCurrent && (
              <Button
                onClick={async () =>
                  (await confirmAction({ title: `Make ${year.name} the current year?`, description: 'Registers, timetables, fees and dashboards switch to this year at once. This can be switched back from the other year’s card.', confirmLabel: 'Make current', danger: false })) &&
                  makeCurrent.mutate(year.id)
                }
                loading={makeCurrent.isPending}
              >
                Make {year.name} current
              </Button>
            )}
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={async () => (await confirmAction({ title: `Promote ${total - detained.length} ${term.student.toLowerCase()}${total - detained.length === 1 ? '' : 's'} into ${year.name}?`, description: `${detained.length ? `${detained.length} will repeat their ${term.class.toLowerCase()}. ` : ''}Everyone moves into next year’s ${term.section.toLowerCase()}s in one go, and this year’s registers, marks and fee runs stop listing them, so do this once the year’s teaching is over. This cannot be undone; individual ${term.student.toLowerCase()}s can still be moved afterwards from their page.`, confirmLabel: 'Promote', danger: false })) && promote.mutate({ detainedStudentIds: detained.map((d) => d.id) })} loading={promote.isPending} disabled={!plan.data || total === 0}>
              <ArrowUpRight className="size-4" /> Promote {total - detained.length}, hold back {detained.length}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Promoted', done.promoted],
              ['Repeating', done.detained],
              ['Graduated', done.graduated],
              ['Sections made', done.sectionsCreated],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-surface-2 p-3">
                <p className="text-[11.5px] font-medium uppercase tracking-wide text-text-3">{label}</p>
                <p className="text-2xl font-semibold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          <p className="text-sm text-text-2">
            {done.skipped ? `${done.skipped} already had a place in ${year.name} and were left alone. ` : ''}{year.isCurrent ? `Next, assign class teachers and subject teachers to the new ${term.section.toLowerCase()}s on ${term.class}es & subjects.` : `Next, make ${year.name} the current year; you’ll then go straight to ${term.class}es & subjects to assign class teachers and subject teachers to its ${term.section.toLowerCase()}s.`}
          </p>
        </div>
      ) : !plan.data ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-5">
          {plan.data.to.enrolled > 0 && <p className="rounded-xl bg-warning-soft px-3 py-2 text-[13px] text-warning">{plan.data.to.enrolled} students are already enrolled in {year.name}; they will be skipped.</p>}
          <Table>
            <thead>
              <tr>
                <Th>From</Th>
                <Th className="text-right">{term.student}s</Th>
                <Th>To</Th>
              </tr>
            </thead>
            <tbody>
              {plan.data.sections.map((s) => (
                <Tr key={s.sectionId}>
                  <Td className="font-medium">
                    {s.className} · {s.sectionName}
                  </Td>
                  <Td className="text-right tabular-nums">{s.students}</Td>
                  <Td>
                    {s.graduates ? (
                      <Badge tone="accent">
                        <GraduationCap className="size-3" /> Graduate · alumni
                      </Badge>
                    ) : (
                      <span>
                        {s.target!.className} · {s.target!.sectionName} {!s.target!.exists && <Badge tone="info">new section</Badge>}
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
            </tbody>
          </Table>
          <div>
            <p className="mb-1 text-[13px] font-medium text-text-2">Hold back (repeat the class)</p>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-text-3" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a student to add" className="pl-9" />
            </div>
            {(search.data?.length ?? 0) > 0 && (
              <ul className="mt-1 max-h-40 overflow-y-auto rounded-xl border border-border bg-surface">
                {search.data!.filter((s) => !detained.some((d) => d.id === s.id)).slice(0, 8).map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => (setDetained((d) => [...d, s]), setQ(''))} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2">
                      <Avatar name={s.name} size={24} /> {s.name} <span className="text-text-3">· {s.className ? `${s.className} ${s.sectionName}` : s.admissionNo}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {detained.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5">
                {detained.map((d) => (
                  <li key={d.id} className="inline-flex items-center gap-1 rounded-full bg-warning-soft px-2.5 py-1 text-[12.5px] font-medium text-warning">
                    {d.name}
                    <button type="button" onClick={() => setDetained((x) => x.filter((y) => y.id !== d.id))} aria-label={`Remove ${d.name}`}>
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
