'use client';

import { useSyncExternalStore } from 'react';
import { Button } from './button';
import { Dialog } from './overlay';

export interface ConfirmOptions {
  title: string;
  /** What happens, in a sentence: who is affected and whether it can be undone. */
  description?: string;
  /** The button that goes ahead, e.g. "Delete role". */
  confirmLabel?: string;
  /** The button that backs out. */
  cancelLabel?: string;
  /** Red for anything that deletes or removes; the default. */
  danger?: boolean;
}

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/**
 * Asks before anything that deletes, removes or cancels. Resolves true when the person confirms.
 * Usage: onClick={async () => (await confirmAction({ title: 'Delete this role?' })) && remove.mutate(id)}
 */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  pending?.resolve(false);
  return new Promise((resolve) => {
    pending = { ...options, resolve };
    emit();
  });
}

function settle(ok: boolean) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(ok);
}

/** Mounted once in the root layout; renders whichever confirmation is open. */
export function ConfirmHost() {
  const p = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => pending,
    () => null,
  );
  return (
    <Dialog
      onTop
      open={!!p}
      onOpenChange={(open) => !open && settle(false)}
      title={p?.title ?? ''}
      footer={
        <>
          <Button variant="ghost" onClick={() => settle(false)}>
            {p?.cancelLabel ?? 'Cancel'}
          </Button>
          <Button variant={p?.danger === false ? 'primary' : 'danger'} onClick={() => settle(true)}>
            {p?.confirmLabel ?? 'Delete'}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-text-2">{p?.description ?? 'This cannot be undone.'}</p>
    </Dialog>
  );
}
