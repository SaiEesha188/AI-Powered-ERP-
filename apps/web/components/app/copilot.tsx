'use client';

import { Send, Sparkles, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useApi } from '@/lib/query';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  tools?: string[];
  error?: boolean;
}

const TOOL_LABEL: Record<string, string> = {
  attendance_summary: 'attendance',
  attendance_at_risk: 'attendance watch',
  fee_summary: 'fees',
  fee_defaulters: 'fee dues',
  staff_attendance: 'staff register',
  leave_requests: 'leave',
  cover_sheet: 'cover sheet',
  syllabus_coverage: 'syllabus',
  office_checklist: 'checklist',
  search_students: 'students',
  exams: 'exams',
};

const STARTERS = ['Who is absent today and are their periods covered?', 'How much fee is overdue and from whom?', 'Which sections are behind on the syllabus?', 'What is left on today’s checklist?'];

/** The office copilot: a floating assistant that answers questions from the school's live data. */
export function Copilot() {
  const status = useApi<{ enabled: boolean; model: string | null }>('/ai/status');
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), [turns, busy]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  if (!status.data?.enabled) return null;

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    const history = turns.filter((t) => !t.error).slice(-10).map((t) => ({ role: t.role, content: t.content }));
    setTurns((t) => [...t, { role: 'user', content: q }]);
    setQuestion('');
    setBusy(true);
    try {
      const r = await api<{ answer: string; tools: string[] }>('/ai/ask', { method: 'POST', body: { question: q, history } });
      setTurns((t) => [...t, { role: 'assistant', content: r.answer, tools: r.tools }]);
    } catch (e) {
      setTurns((t) => [...t, { role: 'assistant', content: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void ask(question);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn('fixed bottom-5 right-5 z-40 inline-flex h-12 items-center gap-2 rounded-full bg-brand px-4 text-[14px] font-semibold text-white shadow-pop transition-transform hover:scale-[1.03] active:scale-95', open && 'hidden')}
        aria-label="Ask the assistant"
        title="Ask (Ctrl+/)"
      >
        <Sparkles className="size-5" /> Ask
      </button>
      {open && (
        <div className="fixed bottom-5 right-5 z-40 flex h-[min(640px,calc(100dvh-2.5rem))] w-[min(420px,calc(100vw-2.5rem))] flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-pop" role="dialog" aria-label="Assistant">
          <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <span className="inline-flex size-8 items-center justify-center rounded-xl bg-brand-soft text-brand">
              <Sparkles className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">Office assistant</span>
              <span className="block truncate text-[11.5px] text-text-3">Answers from today’s attendance, fees, staff and syllabus data</span>
            </span>
            {turns.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setTurns([])}>
                Clear
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close">
              <X className="size-4" />
            </Button>
          </div>
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {turns.length === 0 && (
              <div className="space-y-2">
                <p className="text-[13px] text-text-3">Try asking:</p>
                {STARTERS.map((s) => (
                  <button key={s} type="button" onClick={() => void ask(s)} className="block w-full rounded-xl border border-border px-3 py-2 text-left text-[13px] hover:bg-surface-2">
                    {s}
                  </button>
                ))}
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i} className={cn('max-w-[92%] rounded-2xl px-3.5 py-2.5 text-[13.5px] leading-relaxed', t.role === 'user' ? 'ml-auto bg-brand text-white' : t.error ? 'bg-danger-soft text-danger' : 'bg-surface-2 text-text')}>
                <p className="whitespace-pre-wrap">{t.content}</p>
                {t.tools && t.tools.length > 0 && (
                  <p className="mt-1.5 flex flex-wrap gap-1">
                    {t.tools.map((name) => (
                      <Badge key={name}>checked {TOOL_LABEL[name] ?? name}</Badge>
                    ))}
                  </p>
                )}
              </div>
            ))}
            {busy && (
              <div className="w-fit rounded-2xl bg-surface-2 px-3.5 py-2.5 text-[13px] text-text-3">
                <span className="inline-block animate-pulse">Looking it up…</span>
              </div>
            )}
            <div ref={endRef} />
          </div>
          <form onSubmit={submit} className="flex items-center gap-2 border-t border-border p-3">
            <Input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about attendance, fees, staff…" autoFocus className="flex-1" aria-label="Question" />
            <Button type="submit" size="icon" disabled={!question.trim() || busy} aria-label="Send">
              <Send className="size-4" />
            </Button>
          </form>
          <p className="px-4 pb-2 text-[11px] text-text-3">Answers come from the school’s own data; figures are read, never changed. Double-check before acting on money or marks.</p>
        </div>
      )}
    </>
  );
}
