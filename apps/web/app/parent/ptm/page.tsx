'use client';

import { CalendarHeart, Check } from 'lucide-react';
import { useState } from 'react';
import { confirmAction } from '@/components/ui/confirm';
import { useChild } from '@/components/app/child';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, EmptyState, Skeleton } from '@/components/ui/card';
import { Field, Textarea } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { cn, formatDate } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { ChildPtm } from '@/lib/types';

/** Book a time with each of the child's teachers on PTM day. */
export default function ParentPtm() {
  const { child } = useChild();
  const list = useApi<ChildPtm[]>(`/family/children/${child.id}/ptm`);
  const [pick, setPick] = useState<{ teacher: string; slotId: string; time: string } | null>(null);
  const [note, setNote] = useState('');
  const book = useMutate((v: { slotId: string; note: string }) => api(`/family/children/${child.id}/ptm/slots/${v.slotId}`, { method: 'POST', body: { note: v.note || null } }), { invalidate: ['/family'], success: 'Slot booked; the teacher has been told', onSuccess: () => (setPick(null), setNote('')) });
  const cancel = useMutate((id: string) => api(`/family/children/${child.id}/ptm/bookings/${id}`, { method: 'DELETE' }), { invalidate: ['/family'], success: 'Booking cancelled' });
  if (!list.data) return <Skeleton className="h-64 rounded-2xl" />;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold tracking-tight">Parent-teacher meeting</h1>
      {!list.data.length ? (
        <EmptyState icon={CalendarHeart} title="No PTM coming up" description="When the school schedules one, you can book a time with each teacher here." />
      ) : (
        list.data.map((e) => (
          <section key={e.id} className="space-y-3">
            <div className="rounded-2xl bg-gradient-to-br from-[#1e3a5f] to-[#0f6f68] p-4 text-white">
              <p className="text-[13px] text-white/75">{formatDate(e.startDate, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
              <p className="text-lg font-semibold">{e.title}</p>
              {e.description && <p className="mt-1 text-[13px] text-white/80">{e.description}</p>}
            </div>
            {e.teachers.map((t) => (
              <div key={t.staffId} className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
                <div className="flex items-center gap-3">
                  <Avatar name={t.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{t.name}</span>
                    {t.booking?.slot ? (
                      <span className="block text-[12.5px] text-success">
                        Booked · {t.booking.slot.startTime}–{t.booking.slot.endTime}
                      </span>
                    ) : (
                      <span className="block text-[12.5px] text-text-3">{t.slots.filter((s) => s.free > 0).length ? 'Pick a time' : 'No slots open yet'}</span>
                    )}
                  </span>
                  {t.booking && (
                    <Button variant="ghost" size="sm" onClick={async () => (await confirmAction({ title: `Cancel your meeting with ${t.name}?`, description: 'The slot is freed for other families; you can book another time if one is open.', confirmLabel: 'Cancel booking', cancelLabel: 'Keep booking' })) && cancel.mutate(t.booking!.id)} loading={cancel.isPending}>
                      Cancel
                    </Button>
                  )}
                </div>
                {!t.booking && t.slots.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {t.slots.map((s) => (
                      <button key={s.id} type="button" disabled={s.free <= 0} onClick={() => setPick({ teacher: t.name, slotId: s.id, time: `${s.startTime}–${s.endTime}` })} className={cn('rounded-full border px-3 py-1.5 text-[13px] font-medium tabular-nums', s.free > 0 ? 'border-border bg-surface active:bg-brand-soft' : 'border-transparent bg-surface-2 text-text-3 line-through')}>
                        {s.startTime}
                      </button>
                    ))}
                  </div>
                )}
                {t.booking?.note && <p className="mt-2 text-[12.5px] text-text-3">“{t.booking.note}”</p>}
              </div>
            ))}
            {e.teachers.every((t) => t.booking) && e.teachers.length > 0 && (
              <Badge tone="success">
                <Check className="size-3" /> All teachers booked
              </Badge>
            )}
          </section>
        ))
      )}
      <Dialog
        open={!!pick}
        onOpenChange={() => setPick(null)}
        title={`Book ${pick?.time} with ${pick?.teacher}?`}
        footer={
          <Button onClick={() => pick && book.mutate({ slotId: pick.slotId, note })} loading={book.isPending}>
            Book slot
          </Button>
        }
      >
        <Field label="Anything you want to discuss? (optional)">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Maths homework, reading…" />}</Field>
      </Dialog>
    </div>
  );
}
