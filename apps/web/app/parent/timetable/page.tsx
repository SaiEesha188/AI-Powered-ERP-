'use client';

import { CalendarClock, Coffee } from 'lucide-react';
import { useState } from 'react';
import { useChild } from '@/components/app/child';
import { EmptyState, Skeleton } from '@/components/ui/card';
import { cn, todayLocal } from '@/lib/cn';
import { useApi } from '@/lib/query';
import type { PeriodSlot, TimetableEntry } from '@/lib/types';

const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_LONG = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default function ParentTimetable() {
  const { child } = useChild();
  const tt = useApi<{ days: number[]; slots: PeriodSlot[]; entries: TimetableEntry[] }>(`/family/children/${child.id}/timetable`);
  const todayDay = (() => {
    const d = new Date(`${todayLocal()}T00:00:00Z`).getUTCDay();
    return d === 0 ? 7 : d;
  })();
  const [day, setDay] = useState(todayDay);
  if (!tt.data) return <Skeleton className="h-96 rounded-2xl" />;
  const active = tt.data.days.includes(day) ? day : (tt.data.days[0] ?? 1);
  const entries = tt.data.entries.filter((e) => e.dayOfWeek === active);
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold tracking-tight">Timetable</h1>
      {!tt.data.slots.length || !tt.data.entries.length ? (
        <EmptyState icon={CalendarClock} title="Timetable not published yet" description="It appears here once the school sets it up." />
      ) : (
        <>
          <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
            {tt.data.days.map((d) => (
              <button key={d} type="button" onClick={() => setDay(d)} className={cn('shrink-0 rounded-full px-4 py-2 text-[13px] font-medium', d === active ? 'bg-brand text-white' : 'bg-surface text-text-2 ring-1 ring-border', d === todayDay && d !== active && 'text-brand')}>
                {DAY_SHORT[d]}
              </button>
            ))}
          </div>
          <p className="text-[13px] text-text-3">{DAY_LONG[active]}</p>
          <ol className="space-y-2">
            {tt.data.slots.map((slot) => {
              const e = entries.find((x) => x.slotId === slot.id);
              return (
                <li key={slot.id} className={cn('flex gap-3 rounded-2xl border border-border bg-surface p-3', slot.isBreak && 'bg-surface-2/60')}>
                  <span className="w-12 shrink-0 text-[12px] tabular-nums text-text-3">
                    <span className="block font-semibold text-text">{slot.startTime}</span>
                    {slot.endTime}
                  </span>
                  <span className="min-w-0 flex-1">
                    {slot.isBreak ? (
                      <span className="flex items-center gap-2 text-[14px] text-text-3">
                        <Coffee className="size-4" /> {slot.label}
                      </span>
                    ) : e ? (
                      <>
                        <span className="block text-[15px] font-semibold">{e.subjectName}</span>
                        <span className="block text-[13px] text-text-2">
                          {e.staffName ?? 'Teacher to be announced'}
                          {e.room ? ` · Room ${e.room}` : ''}
                        </span>
                      </>
                    ) : (
                      <span className="text-[14px] text-text-3">{slot.label}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}
