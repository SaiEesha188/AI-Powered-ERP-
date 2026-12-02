'use client';

import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { useApi } from '@/lib/query';

/** "Suggest" for report-card remarks: fetches three drafts and lets the teacher pick one to edit. */
export function RemarkSuggestions({ cardId, onPick, compact }: { cardId: string; onPick: (text: string) => void; compact?: boolean }) {
  const status = useApi<{ enabled: boolean }>('/ai/status');
  const [options, setOptions] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  if (!status.data?.enabled) return null;
  async function suggest() {
    setBusy(true);
    try {
      const r = await api<{ options: string[] }>(`/ai/remarks/${cardId}`, { method: 'POST' });
      setOptions(r.options);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={cn('space-y-2', compact ? 'mt-2' : 'mt-3')}>
      {options === null ? (
        <Button variant="outline" size="sm" onClick={suggest} loading={busy}>
          <Sparkles className="size-4" /> Suggest remarks
        </Button>
      ) : (
        <>
          <p className="text-[12px] text-text-3">Tap one to use it, then edit as you like.</p>
          <ul className="space-y-1.5">
            {options.map((o) => (
              <li key={o}>
                <button type="button" onClick={() => (onPick(o), setOptions(null))} className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-left text-[13px] hover:bg-brand-soft/60">
                  {o}
                </button>
              </li>
            ))}
          </ul>
          <Button variant="ghost" size="sm" onClick={suggest} loading={busy}>
            <Sparkles className="size-4" /> Try again
          </Button>
        </>
      )}
    </div>
  );
}
