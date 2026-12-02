'use client';

import { BellRing, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { dismissPush, enablePush, pushDismissed, pushSupported } from '@/lib/push';
import { useApi } from '@/lib/query';

/** One-time card in the mobile apps: turn on notifications for notices, homework and alerts. */
export function PushPrompt({ what }: { what: string }) {
  const key = useApi<{ enabled: boolean; publicKey: string | null }>('/push/public-key', { noInstitute: true });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setShow(pushSupported() && Notification.permission === 'default' && !pushDismissed());
  }, []);
  if (!show || !key.data?.enabled || !key.data.publicKey) return null;
  async function enable() {
    setBusy(true);
    try {
      await enablePush(key.data!.publicKey!);
      toast.success('Notifications are on');
      setShow(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mb-4 flex items-start gap-3 rounded-2xl border border-brand/30 bg-brand-soft/60 p-3.5">
      <BellRing className="mt-0.5 size-5 shrink-0 text-brand" />
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold">Get notified on this phone</span>
        <span className="block text-[12.5px] text-text-2">{what}</span>
        <span className="mt-2 flex gap-2">
          <Button size="sm" onClick={enable} loading={busy}>
            Turn on
          </Button>
          <Button size="sm" variant="ghost" onClick={() => (dismissPush(), setShow(false))}>
            Not now
          </Button>
        </span>
      </span>
      <button type="button" onClick={() => (dismissPush(), setShow(false))} aria-label="Dismiss" className="text-text-3">
        <X className="size-4" />
      </button>
    </div>
  );
}
