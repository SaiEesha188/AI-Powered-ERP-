'use client';

import { CalendarHeart, Plus, Trash2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { confirmAction } from '@/components/ui/confirm';
import { useApp } from '@/components/app/context';
import { PageHeader } from '@/components/app/page';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Skeleton } from '@/components/ui/card';
import { Checkbox, Field, Input } from '@/components/ui/form';
import { Sheet } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cn, formatDate } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { PtmEvent, PtmEventDetail, StaffRow } from '@/lib/types';

/** PTM days come from the calendar; here the office opens slots per teacher and watches bookings. */
export default function PtmPage() {
  const events = useApi<PtmEvent[]>('/ptm/events');
  const [eventId, setEventId] = useState('');
  useEffect(() => {
    if (!eventId && events.data?.[0]) setEventId(events.data[0].id);
  }, [events.data, eventId]);
  return (
    <>
      <PageHeader title="Parent-teacher meetings" description="Open bookable slots for each teacher on a PTM day; families pick a time in their app." />
      {events.isLoading ? (
        <Skeleton className="h-64" />
      ) : !events.data?.length ? (
        <Card>
          <EmptyState icon={CalendarHeart} title="No PTM scheduled" description="Add a calendar event of type “PTM” first; it appears here once approved." />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-4">
          <div className="space-y-2 lg:col-span-1">
            {events.data.map((e) => (
              <button key={e.id} type="button" onClick={() => setEventId(e.id)} className={cn('block w-full rounded-2xl border p-4 text-left transition-colors', e.id === eventId ? 'border-brand bg-brand-soft/50' : 'border-border bg-surface hover:bg-surface-2')}>
                <span className="block text-[15px] font-semibold">{e.title}</span>
                <span className="block text-[12.5px] text-text-3">
                  {formatDate(e.startDate, { weekday: 'short', day: 'numeric', month: 'short' })}
                  {e.endDate !== e.startDate ? ` – ${formatDate(e.endDate, { day: 'numeric', month: 'short' })}` : ''}
                </span>
                <span className="mt-2 flex gap-1.5">
                  <Badge>{e.teachers} teachers</Badge>
                  <Badge tone={e.bookings ? 'success' : 'neutral'}>
                    {e.bookings}/{e.slots} booked
                  </Badge>
                </span>
              </button>
            ))}
          </div>
          <div className="lg:col-span-3">{eventId && <EventDetail eventId={eventId} />}</div>
        </div>
      )}
    </>
  );
}

function EventDetail({ eventId }: { eventId: string }) {
  const { can } = useApp();
  const detail = useApi<PtmEventDetail>(`/ptm/events/${eventId}`, { refetchInterval: 60_000 });
  const [open, setOpen] = useState(false);
  const clear = useMutate((staffId: string) => api<{ removed: number }>(`/ptm/events/${eventId}/staff/${staffId}/slots`, { method: 'DELETE' }), { invalidate: ['/ptm'], success: (r) => `${r.removed} unbooked slot${r.removed === 1 ? '' : 's'} removed` });
  if (!detail.data) return <Skeleton className="h-64" />;
  const d = detail.data;
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{d.event.title}</h2>
          <p className="text-[13px] text-text-3">{formatDate(d.event.startDate, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </div>
        {can('calendar.manage') && (
          <Button onClick={() => setOpen(true)}>
            <Plus className="size-4" /> Open slots
          </Button>
        )}
      </div>
      {!d.teachers.length ? (
        <Card>
          <EmptyState icon={Users} title="No slots yet" description="Open slots for the teachers who will meet parents." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {d.teachers.map((t) => {
            const booked = t.slots.reduce((n, s) => n + s.bookings.length, 0);
            return (
              <Card key={t.staffId}>
                <CardHeader
                  title={
                    <span className="flex items-center gap-2">
                      <Avatar name={t.staffName} size={28} /> {t.staffName}
                    </span>
                  }
                  description={`${booked} of ${t.slots.length} slots booked`}
                  action={
                    can('calendar.manage') && booked < t.slots.length ? (
                      <Button variant="ghost" size="icon" onClick={async () => (await confirmAction({ title: `Remove ${t.staffName}’s unbooked slots?`, description: 'Slots families have already booked are kept.', confirmLabel: 'Remove slots' })) && clear.mutate(t.staffId)} aria-label="Remove unbooked slots">
                        <Trash2 className="size-4" />
                      </Button>
                    ) : undefined
                  }
                />
                <CardBody className="pt-3">
                  <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {t.slots.map((s) => (
                      <li key={s.id} className={cn('rounded-lg border px-2.5 py-1.5 text-[12.5px]', s.bookings.length ? 'border-success/40 bg-success-soft/60' : 'border-border')}>
                        <span className="block font-semibold tabular-nums">{s.startTime}</span>
                        {s.bookings.length ? (
                          s.bookings.map((b) => (
                            <span key={b.id} className="block truncate text-text-2" title={b.note ?? undefined}>
                              {b.studentName}
                              {b.sectionName ? ` · ${b.sectionName}` : ''}
                            </span>
                          ))
                        ) : (
                          <span className="block text-text-3">Free</span>
                        )}
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
      {open && <SlotsSheet event={d.event} onClose={() => setOpen(false)} />}
    </>
  );
}

function SlotsSheet({ event, onClose }: { event: PtmEventDetail['event']; onClose: () => void }) {
  const staff = useApi<StaffRow[]>('/staff');
  const teachers = (staff.data ?? []).filter((s) => s.status === 'active' && s.roles.some((r) => r === 'teacher' || r === 'class_teacher'));
  // Every teacher starts selected, once, when the staff list arrives; unticking them all stays unticked.
  const [ids, setIds] = useState<string[] | null>(null);
  const chosen = ids ?? teachers.map((t) => t.id);
  const [form, setForm] = useState({ date: event.startDate, from: '09:00', to: '12:00', minutes: '10', capacity: '1' });

  const create = useMutate((body: object) => api<{ created: number }>(`/ptm/events/${event.id}/slots`, { method: 'POST', body }), { invalidate: ['/ptm'], success: (r) => `${r.created} slot${r.created === 1 ? '' : 's'} opened`, onSuccess: onClose });
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title="Open slots"
      description="The window is cut into equal slots for each selected teacher. Existing slots are kept."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => create.mutate({ staffIds: chosen, date: form.date, from: form.from, to: form.to, minutes: Number(form.minutes), capacity: Number(form.capacity) })} loading={create.isPending} disabled={!chosen.length || form.to <= form.from}>
            Open slots
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">{(id) => <Input id={id} type="date" min={event.startDate} max={event.endDate} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />}</Field>
          <Field label="Minutes per slot">{(id) => <Input id={id} inputMode="numeric" value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} />}</Field>
          <Field label="From">{(id) => <Input id={id} type="time" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />}</Field>
          <Field label="To">{(id) => <Input id={id} type="time" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />}</Field>
          <Field label="Families per slot">{(id) => <Input id={id} inputMode="numeric" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} />}</Field>
        </div>
        <fieldset>
          <legend className="mb-2 flex items-center justify-between text-[13px] font-medium text-text-2">
            Teachers
            <button type="button" className="text-[12.5px] font-medium text-brand" onClick={() => setIds(chosen.length === teachers.length ? [] : teachers.map((t) => t.id))}>
              {chosen.length === teachers.length ? 'None' : 'All'}
            </button>
          </legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {teachers.map((t) => (
              <Checkbox key={t.id} label={t.name} description={t.designation} checked={chosen.includes(t.id)} onChange={(e) => setIds(e.target.checked ? [...chosen, t.id] : chosen.filter((x) => x !== t.id))} />
            ))}
          </div>
        </fieldset>
      </div>
    </Sheet>
  );
}
