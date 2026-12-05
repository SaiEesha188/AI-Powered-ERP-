'use client';

import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, EmptyState, Skeleton } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { useApi } from '@/lib/query';
import { setSession } from '@/lib/session';
import type { Child } from '@/lib/types';

const KEY = 'erp.parent.child';
const ChildContext = createContext<{ child: Child; children: Child[]; select: (id: string) => void } | null>(null);

export function useChild() {
  const ctx = useContext(ChildContext);
  if (!ctx) throw new Error('useChild outside ChildProvider');
  return ctx;
}

/** USR-05: all siblings under one login; the chosen child is remembered on this phone. */
export function ChildProvider({ children: content }: { children: ReactNode }) {
  const list = useApi<Child[]>('/family/children');
  const router = useRouter();
  const pathname = usePathname();
  // undefined until this phone's saved choice (or the link's ?child=) has been read, so pages never
  // fetch the first child's data for a link that is about a sibling.
  const [selected, setSelected] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // A link for one child (a report card in a WhatsApp message or push, a receipt) carries
    // ?child=<id> so it opens on that child even when a sibling was chosen last.
    const fromLink = new URLSearchParams(window.location.search).get('child');
    try {
      if (fromLink) localStorage.setItem(KEY, fromLink);
      setSelected(fromLink ?? localStorage.getItem(KEY));
    } catch {
      setSelected(fromLink); // storage blocked: the link's child, else the first child
    }
  }, []);

  if (list.isLoading || selected === undefined) return <Skeleton className="m-4 h-40 rounded-2xl" />;
  const kids = list.data ?? [];
  if (!kids.length) {
    return (
      <EmptyState
        className="min-h-dvh justify-center"
        icon={Users}
        title="No children linked yet"
        description="Ask the school office to link your number to your child’s record."
        action={
          <Button variant="outline" onClick={() => (setSession(null), (window.location.href = '/login'))}>
            <LogOut className="size-4" /> Sign out
          </Button>
        }
      />
    );
  }

  const child = kids.find((c) => c.id === selected) ?? kids[0]!;
  const select = (id: string) => {
    setSelected(id);
    try {
      localStorage.setItem(KEY, id);
    } catch {
      // ignore
    }
    // A report card or receipt belongs to one child: switching child goes back to that section's
    // list. Elsewhere, drop a ?child= from the address so a reload keeps the new choice.
    const parts = pathname.split('/').filter(Boolean);
    if (parts.some((p) => /^[0-9a-f]{8}-[0-9a-f]{4}-/.test(p))) router.replace(`/${parts.slice(0, 2).join('/')}`);
    else if (window.location.search.includes('child=')) router.replace(pathname);
  };
  return <ChildContext.Provider value={{ child, children: kids, select }}>{content}</ChildContext.Provider>;
}

export function ChildSwitcher() {
  const { child, children: kids, select } = useChild();
  if (kids.length < 2) return null;
  return (
    <div className="-mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-0.5" role="tablist" aria-label="Choose child">
      {kids.map((k) => {
        const on = k.id === child.id;
        return (
          <button
            key={k.id}
            role="tab"
            aria-selected={on}
            onClick={() => select(k.id)}
            className={cn('flex shrink-0 items-center gap-2 rounded-full border py-1 pl-1 pr-3.5 text-[13.5px] font-medium transition-colors', on ? 'border-brand bg-brand text-on-brand' : 'border-border bg-surface text-text-2')}
          >
            <Avatar name={k.name} size={28} className={on ? 'ring-2 ring-white/40' : ''} />
            {k.name.split(' ')[0]}
          </button>
        );
      })}
    </div>
  );
}
