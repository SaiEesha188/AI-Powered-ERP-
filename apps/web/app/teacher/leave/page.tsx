'use client';

import { CalendarOff, Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { confirmAction } from '@/components/ui/confirm';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Progress, Skeleton } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Sheet } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { formatDate, todayLocal } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { LeaveBalance, LeaveRequest, LeaveStatus } from '@/lib/types';

const STATUS: Record<LeaveStatus, { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }> = {
  pending: { label: 'Waiting for approval', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  cancelled: { label: 'Withdrawn', tone: 'neutral' },
};

export default function TeacherLeave() {
  const mine = useApi<{ balances: LeaveBalance[]; requests: LeaveRequest[] }>('/me/leave');
  const [open, setOpen] = useState(false);
  const cancel = useMutate((id: string) => api(`/me/leave/${id}`, { method: 'DELETE' }), { invalidate: ['/me/leave'], success: 'Application withdrawn' });
  if (!mine.data) return <Skeleton className="h-96 rounded-2xl" />;
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Leave</h1>
        <Button onClick={() => setOpen(true)}>
          <Plus className="size-4" /> Apply
        </Button>
      </div>
      <ul className="grid grid-cols-3 gap-2">
        {mine.data.balances.map((b) => (
          <li key={b.leaveTypeId} className="rounded-2xl border border-border bg-surface p-3">
            <span className="block text-[11.5px] font-semibold uppercase tracking-wide text-text-3">{b.code}</span>
            <span className="block text-2xl font-semibold tabular-nums">{b.remaining}</span>
            <span className="block text-[11.5px] text-text-3">of {b.daysPerYear} left</span>
            <div className="mt-2">
              <Progress value={b.daysPerYear ? ((b.used + b.pending) / b.daysPerYear) * 100 : 0} tone={b.remaining <= 2 ? 'warning' : 'brand'} />
            </div>
          </li>
        ))}
      </ul>
      {mine.data.requests.length === 0 ? (
        <EmptyState icon={CalendarOff} title="No applications yet" description="Apply here; the principal approves on their phone and you get a WhatsApp message." />
      ) : (
        <ul className="space-y-2.5">
          {mine.data.requests.map((r) => (
            <li key={r.id} className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold">
                  {formatDate(r.startDate, { day: 'numeric', month: 'short' })}
                  {r.endDate !== r.startDate && ` – ${formatDate(r.endDate, { day: 'numeric', month: 'short' })}`}
                </span>
                <Badge tone={STATUS[r.status].tone} dot>
                  {STATUS[r.status].label}
                </Badge>
              </div>
              <p className="mt-0.5 text-[13px] text-text-2">
                {r.leaveType} · {r.days} day{r.days === 1 ? '' : 's'} · {r.reason}
              </p>
              {r.decisionNote && <p className="mt-1 rounded-xl bg-surface-2 px-3 py-2 text-[13px] text-text-2">“{r.decisionNote}”</p>}
              {r.status === 'pending' && (
                <div className="mt-2 flex justify-end">
                  <Button variant="ghost" size="sm" onClick={async () => (await confirmAction({ title: 'Withdraw this leave application?', description: 'The office stops seeing it. Apply again if you still need the leave.', confirmLabel: 'Withdraw', cancelLabel: 'Keep it' })) && cancel.mutate(r.id)} loading={cancel.isPending}>
                    Withdraw
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && <ApplySheet balances={mine.data.balances} onClose={() => setOpen(false)} />}
    </div>
  );
}

function ApplySheet({ balances, onClose }: { balances: LeaveBalance[]; onClose: () => void }) {
  const today = todayLocal();
  const [form, setForm] = useState({ leaveTypeId: balances[0]?.leaveTypeId ?? '', startDate: today, endDate: today, reason: '' });
  const apply = useMutate((body: object) => api('/me/leave', { method: 'POST', body }), { invalidate: ['/me/leave'], success: 'Applied; the principal has been asked', onSuccess: onClose });
  const balance = balances.find((b) => b.leaveTypeId === form.leaveTypeId);
  function submit(e: FormEvent) {
    e.preventDefault();
    apply.mutate(form);
  }
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="Apply for leave"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="leave-form" loading={apply.isPending} disabled={form.reason.trim().length < 3 || !form.leaveTypeId}>
            Apply
          </Button>
        </>
      }
    >
      <form id="leave-form" onSubmit={submit} className="space-y-4">
        <Field label="Type" hint={balance ? `${balance.remaining} day${balance.remaining === 1 ? '' : 's'} left` : undefined}>
          {(id) => (
            <Select id={id} value={form.leaveTypeId} onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}>
              {balances.map((b) => (
                <option key={b.leaveTypeId} value={b.leaveTypeId}>
                  {b.name} ({b.remaining} left)
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From">{(id) => <Input id={id} type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value, endDate: e.target.value > form.endDate ? e.target.value : form.endDate })} required />}</Field>
          <Field label="To">{(id) => <Input id={id} type="date" value={form.endDate} min={form.startDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} required />}</Field>
        </div>
        <Field label="Reason">{(id) => <Textarea id={id} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Family function, medical…" required />}</Field>
        <p className="text-[12.5px] text-text-3">Weekly offs and holidays in the range are not counted.</p>
      </form>
    </Sheet>
  );
}
