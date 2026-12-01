'use client';

import { CalendarHeart } from 'lucide-react';
import { Section } from '@/components/app/page';
import { Avatar, EmptyState, Skeleton } from '@/components/ui/card';
import { cn, formatDate } from '@/lib/cn';
import { useApi } from '@/lib/query';
import type { MyPtm } from '@/lib/types';

/** The teacher's PTM schedule: who is coming at what time, with the family's note. */
export default function TeacherPtm() {
  const list = useApi<MyPtm[]>('/me/ptm', { refetchInterval: 60_000 });
  if (!list.data) return <Skeleton className="h-64 rounded-2xl" />;
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold tracking-tight">Parent meetings</h1>
      {!list.data.length ? (
        <EmptyState icon={CalendarHeart} title="No PTM slots" description="The office opens slots for you on PTM days; bookings appear here." />
      ) : (
        list.data.map((e) => {
          const booked = e.slots.filter((s) => s.bookings.length);
          return (
            <Section key={e.eventId} title={`${e.title} · ${formatDate(e.date, { weekday: 'short', day: 'numeric', month: 'short' })}`}>
              <p className="mb-2 text-[13px] text-text-3">
                {booked.length} of {e.slots.length} slots booked
              </p>
              <ol className="space-y-2">
                {e.slots.map((s) => (
                  <li key={s.id} className={cn('flex gap-3 rounded-2xl border p-3', s.bookings.length ? 'border-border bg-surface shadow-soft' : 'border-dashed border-border opacity-70')}>
                    <span className="w-12 shrink-0 text-[12px] tabular-nums text-text-3">
                      <span className="block font-semibold text-text">{s.startTime}</span>
                      {s.endTime}
                    </span>
                    <span className="min-w-0 flex-1">
                      {s.bookings.length ? (
                        s.bookings.map((b) => (
                          <span key={b.id} className="flex items-start gap-2">
                            <Avatar name={b.studentName} size={28} />
                            <span className="min-w-0">
                              <span className="block text-[14.5px] font-medium">{b.studentName}</span>
                              <span className="block text-[12.5px] text-text-3">
                                {b.className ? `${b.className} · ${b.sectionName}` : ''}
                                {b.note ? ` · “${b.note}”` : ''}
                              </span>
                            </span>
                          </span>
                        ))
                      ) : (
                        <span className="text-[14px] text-text-3">Free</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            </Section>
          );
        })
      )}
    </div>
  );
}
