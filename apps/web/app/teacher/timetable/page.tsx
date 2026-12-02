'use client';

import { CalendarClock, CheckCircle2, ClipboardCheck, Coffee, UserRoundCheck } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, EmptyState, Skeleton } from '@/components/ui/card';
import { addDays, cn, formatDate, todayLocal } from '@/lib/cn';
import { useApi } from '@/lib/query';
import type { MyTimetable } from '@/lib/types';

const DAY_SHORT = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function weekday(date: string) {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

/** The teacher's day as a timeline: own periods, periods they cover, and periods covered for them. */
export default function TeacherTimetable() {
  const today = todayLocal();
  const [date, setDate] = useState(today);
  const tt = useApi<MyTimetable>(`/me/timetable?date=${date}`);
  const marked = useApi<{ sectionId: string; periodNo: number }[]>(date === today ? `/attendance/periods?date=${date}` : null);
  if (!tt.data) return <Skeleton className="h-96 rounded-2xl" />;
  const day = weekday(date);
  const own = tt.data.entries.filter((e) => e.dayOfWeek === day);
  const week = Array.from({ length: 7 }, (_, i) => addDays(date, i - ((day - 1) % 7)));
  const now = date === today ? new Date().toTimeString().slice(0, 5) : null;
  const periods = tt.data.slots.map((slot) => {
    const mine = own.find((e) => e.slotId === slot.id);
    const covering = tt.data!.covering.find((c) => c.slotId === slot.id);
    const coveredBy = mine ? tt.data!.coveredBy.find((c) => c.entryId === mine.id) : undefined;
    return { slot, mine, covering, coveredBy, current: now !== null && now >= slot.startTime && now < slot.endTime };
  });
  const count = periods.filter((p) => (p.mine && !p.coveredBy) || p.covering).length;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Timetable</h1>
        <p className="text-[13.5px] text-text-3">{count ? `${count} period${count > 1 ? 's' : ''} ${date === today ? 'today' : 'that day'}` : 'No periods'}</p>
      </div>
      <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1">
        {week
          .filter((d) => tt.data!.days.includes(weekday(d)))
          .map((d) => (
            <button key={d} type="button" onClick={() => setDate(d)} className={cn('flex w-14 shrink-0 flex-col items-center rounded-2xl py-2 text-[12px] font-medium', d === date ? 'bg-brand text-white' : 'bg-surface text-text-2 ring-1 ring-border', d === today && d !== date && 'text-brand')}>
              {DAY_SHORT[weekday(d)]}
              <span className="text-lg font-semibold leading-tight tabular-nums">{formatDate(d, { day: 'numeric' })}</span>
            </button>
          ))}
      </div>
      {!tt.data.slots.length ? (
        <EmptyState icon={CalendarClock} title="No timetable yet" description="The office has not set up the bell schedule." />
      ) : !tt.data.days.includes(day) ? (
        <EmptyState icon={Coffee} title="Weekly off" />
      ) : (
        <ol className="space-y-2">
          {periods.map(({ slot, mine, covering, coveredBy, current }) => (
            <li key={slot.id} className={cn('flex gap-3 rounded-2xl border p-3', current ? 'border-brand bg-brand-soft/40' : 'border-border bg-surface', slot.isBreak && 'bg-surface-2/60', !slot.isBreak && !mine && !covering && 'opacity-70')}>
              <span className="w-12 shrink-0 text-[12px] tabular-nums text-text-3">
                <span className="block font-semibold text-text">{slot.startTime}</span>
                {slot.endTime}
              </span>
              <span className="min-w-0 flex-1">
                {slot.isBreak ? (
                  <span className="flex items-center gap-2 text-[14px] text-text-3">
                    <Coffee className="size-4" /> {slot.label}
                  </span>
                ) : covering ? (
                  <>
                    <span className="flex items-center gap-2 text-[15px] font-semibold">
                      {covering.className} · {covering.sectionName}
                      <Badge tone="accent">
                        <UserRoundCheck className="size-3" /> Covering
                      </Badge>
                    </span>
                    <span className="block text-[13px] text-text-2">
                      {covering.subjectName} · for {covering.absentName}
                    </span>
                    {covering.note && <span className="block text-[12px] text-text-3">{covering.note}</span>}
                  </>
                ) : mine ? (
                  <>
                    <span className={cn('flex items-center gap-2 text-[15px] font-semibold', coveredBy && 'line-through text-text-3')}>
                      {mine.className} · {mine.sectionName}
                      {coveredBy && <Badge tone="info">Covered by {coveredBy.substituteName}</Badge>}
                    </span>
                    <span className="block text-[13px] text-text-2">
                      {mine.subjectName}
                      {mine.room ? ` · Room ${mine.room}` : ''}
                    </span>
                    {date === today && !coveredBy && (
                      marked.data?.some((m) => m.sectionId === mine.sectionId && m.periodNo === slot.seq) ? (
                        <span className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-success">
                          <CheckCircle2 className="size-3.5" /> Attendance taken
                        </span>
                      ) : (
                        <Link href={`/teacher/attendance/${mine.sectionId}?period=${slot.seq}`} className="mt-1 inline-flex items-center gap-1 text-[12px] font-medium text-brand">
                          <ClipboardCheck className="size-3.5" /> Take period attendance
                        </Link>
                      )
                    )}
                  </>
                ) : (
                  <span className="text-[14px] text-text-3">{slot.label} · free</span>
                )}
              </span>
              {current && <span className="self-center rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-white">Now</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
