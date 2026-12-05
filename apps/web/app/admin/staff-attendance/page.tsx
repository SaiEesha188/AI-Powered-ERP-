'use client';

import { Check, ChevronLeft, ChevronRight, Download, Plus, Save, UserCheck, UserX, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useApp } from '@/components/app/context';
import { PageHeader } from '@/components/app/page';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Skeleton, StatCard } from '@/components/ui/card';
import { Checkbox, Field, Input, Select, Textarea } from '@/components/ui/form';
import { Dialog, Tabs } from '@/components/ui/overlay';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { api, download } from '@/lib/api';
import { addDays, cn, formatDate, percent, todayLocal } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { LeaveRequest, LeaveStatus, LeaveType, StaffAttendanceDay, StaffAttendanceReport, StaffAttendanceStatus } from '@/lib/types';

const STATUS: { value: StaffAttendanceStatus; label: string; active: string }[] = [
  { value: 'present', label: 'Present', active: 'bg-success text-white' },
  { value: 'half_day', label: 'Half day', active: 'bg-warning text-white' },
  { value: 'absent', label: 'Absent', active: 'bg-danger text-white' },
  { value: 'leave', label: 'Leave', active: 'bg-info text-white' },
];

export const LEAVE_STATUS: Record<LeaveStatus, { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }> = {
  pending: { label: 'Pending', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  cancelled: { label: 'Withdrawn', tone: 'neutral' },
};

export default function StaffAttendancePage() {
  const { can } = useApp();
  const [tab, setTab] = useState('daily');
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted) setTab(wanted);
  }, []);
  return (
    <>
      <PageHeader title="Staff attendance & leave" description="Daily staff register, leave applications, and the monthly summary." />
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: 'daily', label: 'Daily register' },
          { value: 'leave', label: 'Leave requests' },
          { value: 'summary', label: 'Summary' },
          ...(can('institute.settings.manage') ? [{ value: 'types', label: 'Leave types' }] : []),
        ]}
      />
      <div className="mt-4">
        {tab === 'daily' && <Daily />}
        {tab === 'leave' && <LeaveRequests />}
        {tab === 'summary' && <Summary />}
        {tab === 'types' && <LeaveTypes />}
      </div>
    </>
  );
}

function Daily() {
  const { can } = useApp();
  const [date, setDate] = useState(todayLocal());
  const day = useApi<StaffAttendanceDay>(`/staff-attendance?date=${date}`);
  const [marks, setMarks] = useState<Record<string, { status: StaffAttendanceStatus | null; checkIn: string; remark: string }>>({});
  useEffect(() => {
    if (day.data) setMarks(Object.fromEntries(day.data.staff.map((s) => [s.staffId, { status: s.status, checkIn: s.checkIn ?? '', remark: s.remark ?? '' }])));
  }, [day.data]);
  const save = useMutate((body: object) => api('/staff-attendance', { method: 'PUT', body }), { invalidate: ['/staff-attendance', '/timetable/cover'], success: 'Staff register saved' });
  const editable = can('staff_attendance.manage') && can('staff_attendance.view');
  const changed = (day.data?.staff ?? []).filter((s) => {
    const m = marks[s.staffId];
    return m && m.status && (m.status !== s.status || m.checkIn !== (s.checkIn ?? '') || m.remark !== (s.remark ?? ''));
  });
  const set = (id: string, patch: Partial<{ status: StaffAttendanceStatus | null; checkIn: string; remark: string }>) => setMarks((m) => ({ ...m, [id]: { ...m[id]!, ...patch } }));
  const t = day.data?.totals;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center rounded-[10px] border border-border bg-surface shadow-soft">
          <Button variant="ghost" size="icon" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
            <ChevronLeft className="size-4" />
          </Button>
          <Input type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 w-40 border-0 shadow-none focus:ring-0" aria-label="Date" />
          <Button variant="ghost" size="icon" onClick={() => setDate(addDays(date, 1))} disabled={date >= todayLocal()} aria-label="Next day">
            <ChevronRight className="size-4" />
          </Button>
        </div>
        <span className="text-[13px] text-text-3">{formatDate(date, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        {editable && day.data && (
          <div className="ml-auto flex gap-2">
            <Button variant="outline" onClick={() => setMarks((m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { ...v, status: v.status ?? 'present' }])))}>
              <UserCheck className="size-4" /> Rest present
            </Button>
            <Button onClick={() => save.mutate({ date, records: changed.map((s) => ({ staffId: s.staffId, status: marks[s.staffId]!.status, checkIn: marks[s.staffId]!.checkIn || null, remark: marks[s.staffId]!.remark || null })) })} disabled={!changed.length} loading={save.isPending}>
              <Save className="size-4" /> Save {changed.length ? `(${changed.length})` : ''}
            </Button>
          </div>
        )}
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        {t ? (
          <>
            <StatCard label="Marked" value={`${t.marked}/${t.staff}`} icon={UserCheck} tone="brand" />
            <StatCard label="Present" value={t.present} icon={UserCheck} tone="success" hint={`${t.halfDay} half day`} />
            <StatCard label="Absent" value={t.absent} icon={UserX} tone="danger" />
            <StatCard label="On leave" value={t.leave} icon={UserX} tone="accent" />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[110px] rounded-[var(--radius-card)]" />)
        )}
      </div>
      <Card>
        {!day.data ? (
          <Skeleton className="h-64" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Staff</Th>
                <Th>Status</Th>
                <Th className="w-32">Check-in</Th>
                <Th>Remark</Th>
              </tr>
            </thead>
            <tbody>
              {day.data.staff.map((s) => {
                const m = marks[s.staffId] ?? { status: s.status, checkIn: '', remark: '' };
                return (
                  <Tr key={s.staffId}>
                    <Td>
                      <span className="flex items-center gap-3">
                        <Avatar name={s.name} size={32} />
                        <span>
                          <span className="block font-medium">{s.name}</span>
                          <span className="block text-[12px] text-text-3">
                            {s.designation}
                            {s.approvedLeave ? ` · ${s.approvedLeave} approved` : ''}
                          </span>
                        </span>
                      </span>
                    </Td>
                    <Td>
                      <div className="inline-flex rounded-lg bg-surface-2 p-0.5" role="radiogroup" aria-label={`${s.name} status`}>
                        {STATUS.map((o) => (
                          <button
                            key={o.value}
                            type="button"
                            role="radio"
                            aria-checked={m.status === o.value}
                            disabled={!editable}
                            onClick={() => set(s.staffId, { status: o.value })}
                            className={cn('rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors disabled:opacity-60', m.status === o.value ? o.active : 'text-text-2 hover:bg-surface')}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </Td>
                    <Td>
                      <Input type="time" value={m.checkIn} onChange={(e) => set(s.staffId, { checkIn: e.target.value })} disabled={!editable || m.status === 'absent' || m.status === 'leave'} className="h-8" aria-label="Check-in" />
                    </Td>
                    <Td>
                      <Input value={m.remark} onChange={(e) => set(s.staffId, { remark: e.target.value })} disabled={!editable} placeholder="—" className="h-8" aria-label="Remark" />
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}

function LeaveRequests() {
  const { can } = useApp();
  const [status, setStatus] = useState<LeaveStatus | ''>('pending');
  const list = useApi<LeaveRequest[]>(`/leave/requests${status ? `?status=${status}` : ''}`);
  const [decide, setDecide] = useState<{ req: LeaveRequest; approve: boolean } | null>(null);
  const [note, setNote] = useState('');
  const router = useRouter();
  const mutate = useMutate((d: { id: string; approve: boolean; note: string }) => api<LeaveRequest>(`/leave/requests/${d.id}/${d.approve ? 'approve' : 'reject'}`, { method: 'POST', body: { note: d.note || undefined } }), {
    invalidate: ['/leave', '/staff-attendance', '/timetable/cover'],
    onSuccess: (r: LeaveRequest) => {
      setDecide(null);
      setNote('');
      if (r.status !== 'approved') return void toast.success(`Leave rejected; ${r.staffName} has been told`);
      // Approved leave that is still ahead usually means periods to cover: offer the way there.
      if (r.endDate < todayLocal()) return void toast.success(`Leave approved; ${r.staffName} has been told`);
      toast.success(`Leave approved; ${r.staffName} has been told`, { duration: 10_000, action: { label: 'Arrange cover', onClick: () => router.push(coverHref(r)) } });
    },
  });
  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <Select value={status} onChange={(e) => setStatus(e.target.value as LeaveStatus | '')} className="w-44" aria-label="Status">
          <option value="">All</option>
          {Object.entries(LEAVE_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </Select>
      </div>
      <Card>
        {list.isLoading ? (
          <Skeleton className="h-48" />
        ) : !list.data?.length ? (
          <EmptyState icon={Check} title={status === 'pending' ? 'Nothing waiting for approval' : 'No leave applications'} />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Staff</Th>
                <Th>Leave</Th>
                <Th>Dates</Th>
                <Th>Reason</Th>
                <Th>Status</Th>
                {can('leave.approve') && <Th />}
              </tr>
            </thead>
            <tbody>
              {list.data.map((r) => (
                <Tr key={r.id}>
                  <Td>
                    <span className="flex items-center gap-2 font-medium">
                      <Avatar name={r.staffName} size={28} /> {r.staffName}
                    </span>
                  </Td>
                  <Td>
                    <Badge>{r.leaveCode}</Badge> <span className="text-text-2">{r.leaveType}</span>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {formatDate(r.startDate, { day: 'numeric', month: 'short' })}
                    {r.endDate !== r.startDate && ` – ${formatDate(r.endDate, { day: 'numeric', month: 'short' })}`}
                    <span className="block text-[12px] text-text-3">
                      {r.days} day{r.days === 1 ? '' : 's'}
                    </span>
                  </Td>
                  <Td className="max-w-xs text-text-2">
                    {r.reason}
                    {r.decisionNote && <span className="block text-[12px] text-text-3">Note: {r.decisionNote}</span>}
                  </Td>
                  <Td>
                    <Badge tone={LEAVE_STATUS[r.status].tone} dot>
                      {LEAVE_STATUS[r.status].label}
                    </Badge>
                  </Td>
                  {can('leave.approve') && (
                    <Td className="text-right">
                      {r.status === 'approved' && r.endDate >= todayLocal() && (
                        <Link href={coverHref(r)} className="text-[13px] font-medium text-brand hover:underline">
                          Arrange cover
                        </Link>
                      )}
                      {r.status === 'pending' && (
                        <span className="inline-flex gap-1">
                          <Button size="sm" variant="outline" onClick={() => setDecide({ req: r, approve: false })}>
                            <X className="size-4" /> Reject
                          </Button>
                          <Button size="sm" onClick={() => setDecide({ req: r, approve: true })}>
                            <Check className="size-4" /> Approve
                          </Button>
                        </span>
                      )}
                    </Td>
                  )}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Dialog
        open={!!decide}
        onOpenChange={() => setDecide(null)}
        title={decide?.approve ? `Approve ${decide.req.staffName}’s leave?` : `Reject ${decide?.req.staffName}’s leave?`}
        description={decide ? `${decide.req.leaveType}, ${formatDate(decide.req.startDate, { day: 'numeric', month: 'short' })}${decide.req.endDate !== decide.req.startDate ? ` – ${formatDate(decide.req.endDate, { day: 'numeric', month: 'short' })}` : ''} (${decide.req.days} day${decide.req.days === 1 ? '' : 's'})` : undefined}
        footer={
          <Button variant={decide?.approve ? 'primary' : 'danger'} onClick={() => decide && mutate.mutate({ id: decide.req.id, approve: decide.approve, note })} loading={mutate.isPending}>
            {decide?.approve ? 'Approve' : 'Reject'}
          </Button>
        }
      >
        <Field label="Note to the teacher (optional)">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder={decide?.approve ? 'Please arrange your periods with the office.' : 'Exams are on those dates.'} />}</Field>
        {decide?.approve && <p className="mt-3 text-[12.5px] text-text-3">Their periods on those days appear under Timetable → Cover for absentees.</p>}
      </Dialog>
    </>
  );
}

function Summary() {
  const today = todayLocal();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const report = useApi<StaffAttendanceReport>(`/staff-attendance/report?from=${from}&to=${to}`);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-40" aria-label="From" />
        <span className="text-text-3">to</span>
        <Input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} className="w-40" aria-label="To" />
        <Button variant="outline" className="ml-auto" onClick={() => download(`/staff-attendance/report?from=${from}&to=${to}&format=xlsx`, `staff-attendance-${from}-to-${to}.xlsx`).catch((e) => toast.error(e.message))}>
          <Download className="size-4" /> Excel
        </Button>
      </div>
      <Card>
        {!report.data ? (
          <Skeleton className="h-64" />
        ) : (
          <>
            <p className="px-4 pt-4 text-[13px] text-text-3">{report.data.workingDays} working days in this range.</p>
            <Table>
              <thead>
                <tr>
                  <Th>Staff</Th>
                  <Th className="text-right">Present</Th>
                  <Th className="text-right">Half day</Th>
                  <Th className="text-right">Absent</Th>
                  <Th className="text-right">Leave</Th>
                  <Th className="text-right">Not marked</Th>
                  <Th className="text-right">Attendance</Th>
                </tr>
              </thead>
              <tbody>
                {report.data.staff.map((s) => (
                  <Tr key={s.staffId}>
                    <Td className="font-medium">{s.name}</Td>
                    <Td className="text-right tabular-nums">{s.present}</Td>
                    <Td className="text-right tabular-nums">{s.halfDay}</Td>
                    <Td className={cn('text-right tabular-nums', s.absent > 0 && 'text-danger')}>{s.absent}</Td>
                    <Td className="text-right tabular-nums">{s.leave}</Td>
                    <Td className="text-right tabular-nums text-text-3">{s.unmarked}</Td>
                    <Td className="text-right font-semibold tabular-nums">{percent(s.percent)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
      </Card>
    </>
  );
}

function LeaveTypes() {
  const types = useApi<LeaveType[]>('/leave/types');
  const [rows, setRows] = useState<{ name: string; code: string; daysPerYear: string; paid: boolean }[]>([]);
  useEffect(() => {
    if (types.data) setRows(types.data.map((t) => ({ name: t.name, code: t.code, daysPerYear: String(t.daysPerYear), paid: t.paid })));
  }, [types.data]);
  const save = useMutate((body: object) => api('/leave/types', { method: 'PUT', body }), { invalidate: ['/leave'], success: 'Leave types saved' });
  const update = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  if (!types.data) return <Skeleton className="h-64" />;
  return (
    <Card className="max-w-2xl">
      <CardHeader title="Leave types" description="Entitlement per academic year. Types with applications cannot be removed." />
      <CardBody className="pt-3">
        <div className="grid grid-cols-[1fr_5rem_6rem_auto_auto] gap-2 text-[11px] font-semibold uppercase tracking-wide text-text-3">
          <span>Name</span>
          <span>Code</span>
          <span>Days/year</span>
          <span>Paid</span>
          <span />
        </div>
        <div className="mt-2 space-y-2">
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_5rem_6rem_auto_auto] items-center gap-2">
              <Input value={r.name} onChange={(e) => update(i, { name: e.target.value })} className="h-9" aria-label="Name" />
              <Input value={r.code} onChange={(e) => update(i, { code: e.target.value.toUpperCase() })} className="h-9" aria-label="Code" />
              <Input inputMode="numeric" value={r.daysPerYear} onChange={(e) => update(i, { daysPerYear: e.target.value })} className="h-9" aria-label="Days per year" />
              <Checkbox label="" checked={r.paid} onChange={(e) => update(i, { paid: e.target.checked })} />
              <Button variant="ghost" size="icon" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label="Remove">
                <X className="size-4" />
              </Button>
            </div>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setRows((r) => [...r, { name: '', code: '', daysPerYear: '0', paid: true }])}>
            <Plus className="size-4" /> Type
          </Button>
          <Button className="ml-auto" size="sm" onClick={() => save.mutate({ types: rows.map((r) => ({ ...r, daysPerYear: Number(r.daysPerYear) })) })} loading={save.isPending} disabled={!rows.length || rows.some((r) => r.name.length < 2 || !r.code)}>
            <Save className="size-4" /> Save
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

/** The cover screen on the first day of the leave that is still ahead. */
function coverHref(r: { startDate: string }) {
  const today = todayLocal();
  return `/admin/timetable?tab=cover&date=${r.startDate > today ? r.startDate : today}`;
}
