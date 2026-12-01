'use client';

import { AlertTriangle, ArrowDown, ArrowUp, BookMarked, Plus, Save, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '@/components/app/context';
import { PageHeader } from '@/components/app/page';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardBody, CardHeader, EmptyState, Progress, Skeleton, StatCard } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/form';
import { Tabs } from '@/components/ui/overlay';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatDate, percent } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { ClassRow, CurriculumOverview, SyllabusPlan } from '@/lib/types';

export default function CurriculumPage() {
  const [tab, setTab] = useState('coverage');
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted) setTab(wanted);
  }, []);
  return (
    <>
      <PageHeader title="Curriculum" description="What each class should cover this year, and how far every section has got." />
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: 'coverage', label: 'Coverage' },
          { value: 'plan', label: 'Syllabus plans' },
        ]}
      />
      <div className="mt-4">{tab === 'coverage' ? <Coverage /> : <Plans />}</div>
    </>
  );
}

function Coverage() {
  const { term } = useApp();
  const o = useApi<CurriculumOverview>('/curriculum/overview');
  if (!o.data) return <Skeleton className="h-96" />;
  const byClass = new Map<string, CurriculumOverview['rows']>();
  for (const r of o.data.rows) byClass.set(r.className, [...(byClass.get(r.className) ?? []), r]);
  return (
    <>
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Subjects planned" value={`${o.data.totals.planned}/${o.data.totals.combinations}`} icon={BookMarked} tone="brand" hint={`${term.section.toLowerCase()} × subject`} />
        <StatCard label="Average coverage" value={percent(o.data.totals.averagePercent)} icon={BookMarked} tone="success" />
        <StatCard label="Behind schedule" value={o.data.totals.behind} icon={AlertTriangle} tone={o.data.totals.behind ? 'warning' : 'accent'} hint="units past their target date" />
      </div>
      {!o.data.rows.length ? (
        <Card>
          <EmptyState icon={BookMarked} title={`No ${term.section.toLowerCase()}s this year`} />
        </Card>
      ) : (
        <div className="space-y-4">
          {[...byClass.entries()].map(([className, rows]) => (
            <Card key={className}>
              <CardHeader title={className} />
              <Table>
                <thead>
                  <tr>
                    <Th>{term.section}</Th>
                    <Th>Subject</Th>
                    <Th className="w-64">Coverage</Th>
                    <Th className="text-right">Units</Th>
                    <Th>Status</Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <Tr key={`${r.sectionId}-${r.subjectId}`}>
                      <Td className="font-medium">{r.sectionName}</Td>
                      <Td>{r.subjectName}</Td>
                      <Td>
                        {r.total ? (
                          <span className="flex items-center gap-3">
                            <Progress value={r.percent ?? 0} tone={r.behind ? 'warning' : (r.percent ?? 0) >= 100 ? 'success' : 'brand'} />
                            <span className="w-10 text-right text-[12.5px] tabular-nums text-text-2">{percent(r.percent)}</span>
                          </span>
                        ) : (
                          <span className="text-[12.5px] text-text-3">No plan yet</span>
                        )}
                      </Td>
                      <Td className="text-right tabular-nums text-text-2">{r.total ? `${r.completed} done · ${r.inProgress} teaching · ${r.total} total` : '—'}</Td>
                      <Td>
                        {r.behind > 0 ? (
                          <Badge tone="warning">
                            <AlertTriangle className="size-3" /> {r.behind} behind
                          </Badge>
                        ) : r.total && r.completed === r.total ? (
                          <Badge tone="success">Complete</Badge>
                        ) : r.total ? (
                          <Badge tone="info">On track</Badge>
                        ) : null}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

type UnitRow = { id?: string; name: string; topics: string; plannedPeriods: string; targetDate: string };

function Plans() {
  const { can, term } = useApp();
  const classes = useApi<ClassRow[]>('/classes');
  const [classId, setClassId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  useEffect(() => {
    if (!classId && classes.data?.[0]) {
      setClassId(classes.data[0].id);
      setSubjectId(classes.data[0].subjects[0]?.id ?? '');
    }
  }, [classes.data, classId]);
  const cls = classes.data?.find((c) => c.id === classId);
  const plan = useApi<SyllabusPlan>(classId && subjectId ? `/curriculum/classes/${classId}/subjects/${subjectId}` : null);
  const [rows, setRows] = useState<UnitRow[]>([]);
  useEffect(() => {
    if (plan.data) setRows(plan.data.units.map((u) => ({ id: u.id, name: u.name, topics: u.topics.join(', '), plannedPeriods: u.plannedPeriods ? String(u.plannedPeriods) : '', targetDate: u.targetDate ?? '' })));
  }, [plan.data]);
  const save = useMutate((body: object) => api(`/curriculum/classes/${classId}/subjects/${subjectId}`, { method: 'PUT', body }), { invalidate: ['/curriculum'], success: 'Syllabus saved' });
  const editable = can('academics.manage') || can('curriculum.manage');
  const update = (i: number, patch: Partial<UnitRow>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: number) =>
    setRows((r) => {
      const next = [...r];
      const [row] = next.splice(i, 1);
      next.splice(i + d, 0, row!);
      return next;
    });

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          value={classId}
          onChange={(e) => {
            setClassId(e.target.value);
            setSubjectId(classes.data?.find((c) => c.id === e.target.value)?.subjects[0]?.id ?? '');
          }}
          className="w-44"
          aria-label={term.class}
        >
          {(classes.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="w-52" aria-label="Subject">
          {(cls?.subjects ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        {editable && (
          <Button className="ml-auto" onClick={() => save.mutate({ units: rows.map((r) => ({ id: r.id, name: r.name, topics: r.topics.split(',').map((t) => t.trim()).filter(Boolean), plannedPeriods: r.plannedPeriods ? Number(r.plannedPeriods) : null, targetDate: r.targetDate || null })) })} loading={save.isPending} disabled={rows.some((r) => r.name.trim().length < 2)}>
            <Save className="size-4" /> Save plan
          </Button>
        )}
      </div>
      {!plan.data ? (
        <Skeleton className="h-64" />
      ) : (
        <Card>
          <CardHeader title={`${plan.data.class.name} · ${plan.data.subject.name}`} description={`${rows.length} unit${rows.length === 1 ? '' : 's'} · progress per ${term.section.toLowerCase()} on the right`} />
          <CardBody className="pt-3">
            {rows.length === 0 && <p className="mb-3 text-sm text-text-3">No units yet. Add chapters or units in teaching order with a target date for each.</p>}
            <div className="space-y-3">
              {rows.map((r, i) => {
                const unit = plan.data!.units.find((u) => u.id === r.id);
                return (
                  <div key={r.id ?? `new-${i}`} className="rounded-xl border border-border p-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-2 w-6 shrink-0 text-center text-[12px] font-semibold text-text-3">{i + 1}</span>
                      <div className="grid flex-1 gap-2 sm:grid-cols-[1fr_7rem_9rem]">
                        <Input value={r.name} onChange={(e) => update(i, { name: e.target.value })} disabled={!editable} placeholder="Unit or chapter" aria-label="Unit name" className="font-medium" />
                        <Input inputMode="numeric" value={r.plannedPeriods} onChange={(e) => update(i, { plannedPeriods: e.target.value })} disabled={!editable} placeholder="Periods" aria-label="Planned periods" />
                        <Input type="date" value={r.targetDate} onChange={(e) => update(i, { targetDate: e.target.value })} disabled={!editable} aria-label="Target date" />
                        <Input value={r.topics} onChange={(e) => update(i, { topics: e.target.value })} disabled={!editable} placeholder="Topics, comma separated" aria-label="Topics" className="sm:col-span-3" />
                      </div>
                      {editable && (
                        <span className="flex shrink-0 flex-col">
                          <Button variant="ghost" size="icon" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                            <ArrowUp className="size-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label="Move down">
                            <ArrowDown className="size-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label="Remove">
                            <X className="size-4" />
                          </Button>
                        </span>
                      )}
                    </div>
                    {unit && unit.sections.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 pl-8">
                        {unit.sections.map((s) => (
                          <Badge key={s.sectionId} tone={s.status === 'completed' ? 'success' : s.status === 'in_progress' ? 'info' : 'neutral'}>
                            {s.sectionName}: {s.status === 'completed' ? `done ${s.completedOn ? formatDate(s.completedOn, { day: 'numeric', month: 'short' }) : ''}` : s.status === 'in_progress' ? 'teaching' : 'not started'}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {editable && (
              <div className="mt-4">
                <Button variant="outline" size="sm" onClick={() => setRows((r) => [...r, { name: '', topics: '', plannedPeriods: '', targetDate: '' }])}>
                  <Plus className="size-4" /> Unit
                </Button>
              </div>
            )}
          </CardBody>
        </Card>
      )}
    </>
  );
}
