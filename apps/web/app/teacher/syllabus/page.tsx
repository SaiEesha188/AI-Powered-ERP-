'use client';

import { AlertTriangle, BookMarked, ChevronRight } from 'lucide-react';
import { ListCard } from '@/components/app/mobile-shell';
import { Badge, EmptyState, Progress, Skeleton } from '@/components/ui/card';
import { useApi } from '@/lib/query';
import type { SectionSyllabus } from '@/lib/types';

interface Teaching {
  sections: { id: string; name: string; className: string; isClassTeacher: boolean; mySubjects: { id: string; name: string }[] }[];
}

/** The teacher's subjects per section with how much of the syllabus is done. */
export default function TeacherSyllabus() {
  const teaching = useApi<Teaching>('/me/teaching');
  if (!teaching.data) return <Skeleton className="h-64 rounded-2xl" />;
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold tracking-tight">Syllabus</h1>
      {teaching.data.sections.length === 0 ? (
        <EmptyState icon={BookMarked} title="Nothing assigned" description="Ask the office to assign your sections and subjects." />
      ) : (
        teaching.data.sections.map((s) => <SectionRow key={s.id} section={s} />)
      )}
    </div>
  );
}

function SectionRow({ section }: { section: Teaching['sections'][number] }) {
  const data = useApi<SectionSyllabus>(`/curriculum/sections/${section.id}`);
  const subjects = (data.data?.subjects ?? []).filter((s) => section.isClassTeacher || section.mySubjects.some((m) => m.id === s.id));
  return (
    <section>
      <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-text-3">
        {section.className} · {section.name}
      </h2>
      {!data.data ? (
        <Skeleton className="h-20 rounded-2xl" />
      ) : (
        <ul className="space-y-2.5">
          {subjects.map((s) => (
            <li key={s.id}>
              <ListCard href={`/teacher/syllabus/${section.id}?subjectId=${s.id}`} className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-[15px] font-semibold">
                    {s.name}
                    {s.coverage.behind > 0 && (
                      <Badge tone="warning">
                        <AlertTriangle className="size-3" /> {s.coverage.behind} behind
                      </Badge>
                    )}
                  </span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <Progress value={s.coverage.percent ?? 0} tone={s.coverage.behind ? 'warning' : 'brand'} />
                    <span className="w-16 shrink-0 text-right text-[12px] tabular-nums text-text-3">
                      {s.coverage.total ? `${s.coverage.completed}/${s.coverage.total} units` : 'No plan'}
                    </span>
                  </span>
                </span>
                <ChevronRight className="size-5 text-text-3" />
              </ListCard>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
