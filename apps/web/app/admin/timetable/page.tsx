'use client';

import { CalendarClock, ChevronLeft, ChevronRight, Coffee, Plus, Save, Trash2, UserRoundX, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { confirmAction } from '@/components/ui/confirm';
import { useApp } from '@/components/app/context';
import { PageHeader } from '@/components/app/page';
import { SectionSelect, useSections } from '@/components/app/pickers';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui/card';
import { Checkbox, Field, Input, Select } from '@/components/ui/form';
import { Dialog, Tabs } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { addDays, cn, formatDate, todayLocal } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { ClassRow, CoverSheet, PeriodSlot, SectionTimetable, StaffRow, TimetableEntry } from '@/lib/types';

export const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_LONG = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function TimetablePage() {
  const { can } = useApp();
  const [tab, setTab] = useState('grid');
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted) setTab(wanted);
  }, []);
  return (
    <>
      <PageHeader title="Timetable" description="The bell schedule, each section’s week, and who covers for absent teachers." />
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: 'grid', label: 'Timetables' },
          { value: 'slots', label: 'Bell schedule' },
          ...(can('staff_attendance.view') ? [{ value: 'cover', label: 'Cover for absentees' }] : []),
        ]}
      />
      <div className="mt-4">
        {tab === 'grid' && <SectionGrid />}
        {tab === 'slots' && <BellSchedule />}
        {tab === 'cover' && <Cover />}
      </div>
    </>
  );
}

type Cell = { subjectId: string; staffId: string | null; room: string | null };

function SectionGrid() {
  const { can, term } = useApp();
  const sections = useSections();
  const [sectionId, setSectionId] = useState('');
  useEffect(() => {
    if (!sectionId && sections.data?.[0]) setSectionId(sections.data[0].id);
  }, [sections.data, sectionId]);
  const tt = useApi<SectionTimetable>(sectionId ? `/timetable/sections/${sectionId}` : null);
  const classes = useApi<ClassRow[]>('/classes');
  const staff = useApi<StaffRow[]>('/staff');
  const [cells, setCells] = useState<Record<string, Cell>>({});
  const [editing, setEditing] = useState<{ day: number; slot: PeriodSlot } | null>(null);
  useEffect(() => {
    if (tt.data) setCells(Object.fromEntries(tt.data.entries.map((e) => [`${e.dayOfWeek}:${e.slotId}`, { subjectId: e.subjectId, staffId: e.staffId, room: e.room }])));
  }, [tt.data]);
  const save = useMutate((body: object) => api(`/timetable/sections/${sectionId}`, { method: 'PUT', body }), { invalidate: ['/timetable', '/me/timetable'], success: 'Timetable saved' });
  const dirty = useMemo(() => {
    if (!tt.data) return false;
    const before = Object.fromEntries(tt.data.entries.map((e) => [`${e.dayOfWeek}:${e.slotId}`, `${e.subjectId}|${e.staffId}|${e.room}`]));
    const after = Object.fromEntries(Object.entries(cells).map(([k, c]) => [k, `${c.subjectId}|${c.staffId}|${c.room}`]));
    return JSON.stringify(before) !== JSON.stringify(after);
  }, [cells, tt.data]);
  const cls = classes.data?.find((c) => c.id === tt.data?.section.classId);
  const subjectName = (id: string) => cls?.subjects.find((s) => s.id === id)?.name ?? '?';
  const staffName = (id: string | null) => staff.data?.find((s) => s.id === id)?.name ?? null;
  const section = sections.data?.find((s) => s.id === sectionId);

  function submit() {
    save.mutate({ entries: Object.entries(cells).map(([k, c]) => ({ dayOfWeek: Number(k.split(':')[0]), slotId: k.split(':')[1], subjectId: c.subjectId, staffId: c.staffId, room: c.room })) });
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SectionSelect value={sectionId} onChange={setSectionId} className="w-56" />
        {tt.data && (
          <span className="text-[13px] text-text-3">
            {Object.keys(cells).length} periods filled of {tt.data.days.length * tt.data.slots.filter((s) => !s.isBreak).length}
          </span>
        )}
        {can('academics.manage') && (
          <Button className="ml-auto" onClick={submit} disabled={!dirty} loading={save.isPending}>
            <Save className="size-4" /> Save timetable
          </Button>
        )}
      </div>
      {!tt.data ? (
        <Skeleton className="h-96" />
      ) : !tt.data.slots.length ? (
        <Card>
          <EmptyState icon={CalendarClock} title="No bell schedule yet" description="Set up the periods under “Bell schedule” first." />
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 z-10 border-b border-r border-border bg-surface-2 px-3 py-2 text-left text-[11.5px] font-semibold uppercase tracking-wide text-text-3">Period</th>
                {tt.data.days.map((d) => (
                  <th key={d} className="border-b border-border bg-surface-2 px-2 py-2 text-[11.5px] font-semibold uppercase tracking-wide text-text-3">
                    {DAY_LONG[d]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tt.data.slots.map((slot) => (
                <tr key={slot.id}>
                  <td className={cn('sticky left-0 z-10 border-b border-r border-border bg-surface px-3 py-2 align-top', slot.isBreak && 'bg-surface-2/60')}>
                    <span className="block font-medium">{slot.label}</span>
                    <span className="block text-[12px] tabular-nums text-text-3">
                      {slot.startTime}–{slot.endTime}
                    </span>
                  </td>
                  {tt.data!.days.map((d) => {
                    const key = `${d}:${slot.id}`;
                    const cell = cells[key];
                    if (slot.isBreak) {
                      return (
                        <td key={d} className="border-b border-border bg-surface-2/60 px-2 py-2 text-center text-[12px] text-text-3">
                          <Coffee className="mx-auto size-4" aria-label="Break" />
                        </td>
                      );
                    }
                    return (
                      <td key={d} className="border-b border-border p-1 align-top">
                        <button
                          type="button"
                          disabled={!can('academics.manage')}
                          onClick={() => setEditing({ day: d, slot })}
                          className={cn('block h-full min-h-14 w-full rounded-lg px-2 py-1.5 text-left transition-colors', cell ? 'bg-brand-soft/70 hover:bg-brand-soft' : 'hover:bg-surface-2 disabled:hover:bg-transparent')}
                        >
                          {cell ? (
                            <>
                              <span className="block truncate text-[13px] font-semibold text-brand">{subjectName(cell.subjectId)}</span>
                              <span className="block truncate text-[12px] text-text-2">{staffName(cell.staffId) ?? <span className="text-warning">No teacher</span>}</span>
                              {cell.room && <span className="block text-[11px] text-text-3">Room {cell.room}</span>}
                            </>
                          ) : (
                            <span className="text-[12px] text-text-3">{can('academics.manage') ? '+ Add' : '—'}</span>
                          )}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {editing && cls && section && (
        <CellDialog
          day={editing.day}
          slot={editing.slot}
          cls={cls}
          section={section}
          staff={staff.data ?? []}
          value={cells[`${editing.day}:${editing.slot.id}`] ?? null}
          onClose={() => setEditing(null)}
          onChange={(c) =>
            setCells((all) => {
              const next = { ...all };
              const key = `${editing.day}:${editing.slot.id}`;
              if (c) next[key] = c;
              else delete next[key];
              return next;
            })
          }
        />
      )}
      {dirty && <p className="mt-3 text-[12.5px] text-text-3">Unsaved changes. Teacher clashes with other {term.section.toLowerCase()}s are checked when you save.</p>}
    </>
  );
}

function CellDialog({ day, slot, cls, section, staff, value, onClose, onChange }: { day: number; slot: PeriodSlot; cls: ClassRow; section: { assignments: { staffId: string; subjectId: string }[] }; staff: StaffRow[]; value: Cell | null; onClose: () => void; onChange: (c: Cell | null) => void }) {
  const [form, setForm] = useState<Cell>(value ?? { subjectId: cls.subjects[0]?.id ?? '', staffId: null, room: null });
  const assigned = section.assignments.filter((a) => a.subjectId === form.subjectId).map((a) => a.staffId);
  const teachers = [...staff.filter((s) => s.status === 'active')].sort((a, b) => Number(assigned.includes(b.id)) - Number(assigned.includes(a.id)) || a.name.localeCompare(b.name));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${DAY_LONG[day]} · ${slot.label}`}
      description={`${slot.startTime}–${slot.endTime}`}
      footer={
        <>
          {value && (
            <Button variant="ghost" onClick={() => (onChange(null), onClose())}>
              <Trash2 className="size-4" /> Clear
            </Button>
          )}
          <Button onClick={() => (onChange(form), onClose())} disabled={!form.subjectId}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Subject">
          {(id) => (
            <Select id={id} value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value, staffId: null })}>
              {cls.subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Teacher" hint={assigned.length ? 'Teachers assigned to this subject are listed first' : undefined}>
          {(id) => (
            <Select id={id} value={form.staffId ?? ''} onChange={(e) => setForm({ ...form, staffId: e.target.value || null })}>
              <option value="">Not decided yet</option>
              {teachers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {assigned.includes(s.id) ? ' · assigned' : ''}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Room (optional)">{(id) => <Input id={id} value={form.room ?? ''} onChange={(e) => setForm({ ...form, room: e.target.value || null })} placeholder="12, Lab 2…" />}</Field>
      </div>
    </Dialog>
  );
}

function BellSchedule() {
  const { can } = useApp();
  const slots = useApi<PeriodSlot[]>('/timetable/slots');
  const [rows, setRows] = useState<{ label: string; startTime: string; endTime: string; isBreak: boolean }[]>([]);
  useEffect(() => {
    if (slots.data) setRows(slots.data.map((s) => ({ label: s.label, startTime: s.startTime, endTime: s.endTime, isBreak: s.isBreak })));
  }, [slots.data]);
  const save = useMutate((body: object) => api('/timetable/slots', { method: 'PUT', body }), { invalidate: ['/timetable', '/me/timetable'], success: 'Bell schedule saved' });
  const update = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const add = (length: number) => {
    const last = rows.at(-1);
    const start = last ? last.endTime : '08:00';
    const [h, m] = start.split(':').map(Number) as [number, number];
    const end = new Date(Date.UTC(2000, 0, 1, h, m + length)).toISOString().slice(11, 16);
    setRows((r) => [...r, { label: `Period ${r.filter((x) => !x.isBreak).length + 1}`, startTime: start, endTime: end, isBreak: false }]);
  };
  const editable = can('academics.manage');
  if (!slots.data) return <Skeleton className="h-64" />;
  return (
    <Card className="max-w-2xl">
      <CardHeader title="Bell schedule" description="Periods and breaks in order. Removing a period removes its timetable entries." />
      <CardBody className="pt-3">
        {rows.length === 0 && <p className="mb-3 text-sm text-text-3">No periods yet. Add the first one below.</p>}
        <div className="space-y-2">
          {rows.map((r, i) => (
            <div key={i} className={cn('grid grid-cols-[1fr_6.5rem_6.5rem_auto_auto] items-center gap-2 rounded-xl p-1.5', r.isBreak && 'bg-surface-2/70')}>
              <Input value={r.label} onChange={(e) => update(i, { label: e.target.value })} disabled={!editable} aria-label="Label" className="h-9" />
              <Input type="time" value={r.startTime} onChange={(e) => update(i, { startTime: e.target.value })} disabled={!editable} aria-label="Start" className="h-9" />
              <Input type="time" value={r.endTime} onChange={(e) => update(i, { endTime: e.target.value })} disabled={!editable} aria-label="End" className="h-9" />
              <Checkbox label="Break" checked={r.isBreak} onChange={(e) => update(i, { isBreak: e.target.checked, label: e.target.checked && /^Period/.test(r.label) ? 'Break' : r.label })} disabled={!editable} />
              <Button variant="ghost" size="icon" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} disabled={!editable} aria-label="Remove">
                <X className="size-4" />
              </Button>
            </div>
          ))}
        </div>
        {editable && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => add(40)}>
              <Plus className="size-4" /> 40-min period
            </Button>
            <Button variant="outline" size="sm" onClick={() => (add(20), setRows((r) => r.map((x, i) => (i === r.length - 1 ? { ...x, isBreak: true, label: 'Break' } : x))))}>
              <Coffee className="size-4" /> 20-min break
            </Button>
            <Button className="ml-auto" size="sm" onClick={() => save.mutate({ slots: rows })} loading={save.isPending} disabled={!rows.length || rows.some((r) => !r.label || !r.startTime || !r.endTime)}>
              <Save className="size-4" /> Save
            </Button>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

function Cover() {
  const { can } = useApp();
  const [date, setDate] = useState(todayLocal());
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('date');
    if (wanted) setDate(wanted);
  }, []);
  const cover = useApi<CoverSheet>(`/timetable/cover?date=${date}`, { refetchInterval: 60_000 });
  const assign = useMutate((body: object) => api('/timetable/substitutions', { method: 'POST', body }), { invalidate: ['/timetable', '/me/timetable'], success: 'Substitute assigned and messaged' });
  const unassign = useMutate((id: string) => api(`/timetable/substitutions/${id}`, { method: 'DELETE' }), { invalidate: ['/timetable', '/me/timetable'], success: 'Substitution removed' });
  const canAssign = can('leave.approve');
  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <div className="flex items-center rounded-[10px] border border-border bg-surface shadow-soft">
          <Button variant="ghost" size="icon" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
            <ChevronLeft className="size-4" />
          </Button>
          <Input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 w-40 border-0 shadow-none focus:ring-0" aria-label="Date" />
          <Button variant="ghost" size="icon" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <span className="text-[13px] text-text-3">{formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </div>
      {!cover.data ? (
        <Skeleton className="h-64" />
      ) : !cover.data.working ? (
        <Card>
          <EmptyState icon={CalendarClock} title="Not a working day" />
        </Card>
      ) : !cover.data.absent.length ? (
        <Card>
          <EmptyState icon={UserRoundX} title="Nobody is absent" description="Teachers on approved leave or marked absent in staff attendance show up here with their periods." />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {cover.data.absent.map((a) => (
            <Card key={a.staffId}>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <Avatar name={a.name} size={28} /> {a.name}
                  </span>
                }
                description={a.periods.length ? `${a.periods.filter((p) => p.substitution).length} of ${a.periods.length} period${a.periods.length === 1 ? '' : 's'} covered` : 'No periods today'}
                action={<Badge tone={a.status === 'leave' ? 'info' : a.status === 'half_day' ? 'warning' : 'danger'}>{a.status === 'half_day' ? 'Half day' : a.status === 'leave' ? 'On leave' : 'Absent'}</Badge>}
              />
              {a.periods.length > 0 && (
                <CardBody className="space-y-3 pt-3">
                  {a.periods.map((p) => (
                    <div key={p.entryId} className="rounded-xl border border-border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span>
                          <span className="font-medium">
                            {p.slotLabel} · {p.sectionName}
                          </span>
                          <span className="block text-[12.5px] text-text-3">
                            {p.startTime} · {p.subjectName}
                          </span>
                        </span>
                        {p.substitution ? (
                          <span className="flex items-center gap-2">
                            <Badge tone="success">{p.substitution.name}</Badge>
                            {canAssign && (
                              <Button variant="ghost" size="icon" onClick={async () => (await confirmAction({ title: `Remove ${p.substitution!.name} as cover?`, description: `${p.slotLabel} · ${p.sectionName} will need cover again.`, confirmLabel: 'Remove cover' })) && unassign.mutate(p.substitution!.id)} aria-label="Remove substitution">
                                <X className="size-4" />
                              </Button>
                            )}
                          </span>
                        ) : (
                          <Badge tone="warning">Needs cover</Badge>
                        )}
                      </div>
                      {!p.substitution && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {p.suggestions.length === 0 && <span className="text-[12.5px] text-text-3">Nobody is free in this period.</span>}
                          {p.suggestions.map((s) => (
                            <button
                              key={s.staffId}
                              type="button"
                              disabled={!canAssign || assign.isPending}
                              onClick={() => assign.mutate({ date, timetableEntryId: p.entryId, substituteStaffId: s.staffId })}
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 text-[12.5px] font-medium hover:bg-brand-soft hover:text-brand disabled:opacity-60"
                            >
                              {s.name} <span className="text-text-3">· {s.periodsToday} today</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </CardBody>
              )}
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
