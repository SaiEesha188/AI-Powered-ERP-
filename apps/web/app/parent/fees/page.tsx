'use client';

import { ChevronRight, CreditCard, IndianRupee, ReceiptText } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { useChild } from '@/components/app/child';
import { ListCard } from '@/components/app/mobile-shell';
import { Section } from '@/components/app/page';
import { METHOD_LABEL } from '@/components/app/receipt';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Skeleton } from '@/components/ui/card';
import { api } from '@/lib/api';
import { cn, formatDate, formatMoney } from '@/lib/cn';
import { useApi, useInvalidate } from '@/lib/query';
import type { ChildFees, OnlineOrder } from '@/lib/types';

export default function ParentFees() {
  const { child } = useChild();
  const fees = useApi<ChildFees>(`/family/children/${child.id}/fees`);
  if (!fees.data) return <Skeleton className="h-72 rounded-2xl" />;
  const f = fees.data;
  const open = f.invoices.filter((i) => i.status === 'open' && i.balance > 0);
  const settled = f.invoices.filter((i) => i.status === 'paid');
  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold tracking-tight">Fees</h1>
      <div className={cn('rounded-3xl p-5 text-white shadow-card', f.overdue > 0 ? 'bg-gradient-to-br from-[#8a3b1f] to-[#c2410c]' : f.outstanding > 0 ? 'bg-gradient-to-br from-[#1e3a5f] to-[#2b5080]' : 'bg-gradient-to-br from-[#14532d] to-[#15803d]')}>
        <p className="text-[13px] text-white/75">{f.overdue > 0 ? 'Overdue' : f.outstanding > 0 ? 'Due' : 'All paid'}</p>
        <p className="mt-1 text-3xl font-semibold tabular-nums">{formatMoney(f.overdue > 0 ? f.overdue : f.outstanding)}</p>
        <p className="mt-2 text-[13px] text-white/80">
          {f.outstanding === 0 ? 'Nothing pending for this year. Thank you!' : f.nextDue ? `${f.nextDue.title} · due ${formatDate(f.nextDue.dueDate, { day: 'numeric', month: 'short' })}` : ''}
        </p>
        {f.outstanding > 0 && <p className="mt-3 rounded-xl bg-white/12 px-3 py-2 text-[12.5px] text-white/90">Pay online below, or at the school office by cash, UPI or cheque; the receipt arrives here and on WhatsApp.</p>}
      </div>

      {open.length > 0 && (
        <Section title="To pay">
          <ul className="space-y-2.5">
            {open.map((i) => (
              <li key={i.id} className="rounded-2xl border border-border bg-surface p-4 shadow-soft">
                <div className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{i.title}</span>
                    <span className="block text-[12.5px] text-text-3">
                      {i.number} · due {formatDate(i.dueDate, { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[17px] font-semibold tabular-nums">{formatMoney(i.balance)}</span>
                    {i.overdue ? <Badge tone="danger">Overdue</Badge> : <Badge tone="warning">Due</Badge>}
                  </span>
                </div>
                {(i.concession > 0 || i.paid > 0) && (
                  <p className="mt-2 text-[12px] text-text-3">
                    {formatMoney(i.gross)} fee{i.concession > 0 ? ` − ${formatMoney(i.concession)} concession` : ''}
                    {i.paid > 0 ? ` − ${formatMoney(i.paid)} paid` : ''}
                  </p>
                )}
                <PayOnline childId={child.id} invoiceId={i.id} amount={i.balance} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Receipts">
        {f.payments.length === 0 ? (
          <EmptyState icon={ReceiptText} title="No payments yet" />
        ) : (
          <ul className="space-y-2.5">
            {f.payments.map((p) => (
              <li key={p.id}>
                <ListCard href={`/parent/fees/receipts/${p.id}?child=${child.id}`} className="flex items-center gap-3">
                  <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-success-soft text-success">
                    <IndianRupee className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium">{formatMoney(p.amount)} · {p.invoiceTitle}</span>
                    <span className="block text-[12.5px] text-text-3">
                      {p.receiptNo} · {METHOD_LABEL[p.method]} · {formatDate(p.paidOn, { day: 'numeric', month: 'short' })}
                    </span>
                  </span>
                  <ChevronRight className="size-5 text-text-3" />
                </ListCard>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {settled.length > 0 && (
        <Section title="Paid in full">
          <ul className="divide-y divide-border rounded-2xl border border-border bg-surface">
            {settled.map((i) => (
              <li key={i.id} className="flex items-center justify-between px-4 py-3 text-[13.5px]">
                <span className="text-text-2">{i.title}</span>
                <span className="tabular-nums">{formatMoney(i.total)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <p className="px-1 text-[12px] text-text-3">
        Questions about a fee? <Link href="/parent/notices" className="font-medium text-brand">Message the office</Link>.
      </p>
    </div>
  );
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadCheckout() {
  return new Promise<void>((resolve, reject) => {
    if (window.Razorpay) return resolve();
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load the payment page'));
    document.body.appendChild(script);
  });
}

/** Opens an order, sends the family through the gateway, then confirms it and shows the receipt. */
function PayOnline({ childId, invoiceId, amount }: { childId: string; invoiceId: string; amount: number }) {
  const router = useRouter();
  const invalidate = useInvalidate();
  const [busy, setBusy] = useState(false);
  async function pay() {
    setBusy(true);
    try {
      const order = await api<OnlineOrder>(`/family/children/${childId}/fees/invoices/${invoiceId}/pay-online`, { method: 'POST', body: {} });
      const confirm = async (providerPaymentId: string, signature: string) => {
        const r = await api<{ paymentId: string; receiptNo: string }>(`/family/children/${childId}/fees/orders/${order.orderId}/confirm`, { method: 'POST', body: { providerPaymentId, signature } });
        await invalidate(['/family']);
        toast.success(`Paid · receipt ${r.receiptNo}`);
        router.push(`/parent/fees/receipts/${r.paymentId}?child=${childId}`);
      };
      if (order.provider === 'console') {
        await confirm(`pay_console_${Date.now()}`, 'console');
        return;
      }
      await loadCheckout();
      new window.Razorpay!({
        key: order.keyId,
        amount: Math.round(order.amount * 100),
        currency: order.currency,
        name: order.instituteName,
        description: order.description,
        order_id: order.providerOrderId,
        handler: (res: { razorpay_payment_id: string; razorpay_signature: string }) => void confirm(res.razorpay_payment_id, res.razorpay_signature).catch((e) => toast.error((e as Error).message)),
        theme: { color: '#1e3a5f' },
        modal: { ondismiss: () => setBusy(false) },
      }).open();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button className="mt-3 w-full" size="lg" onClick={pay} loading={busy}>
      <CreditCard className="size-4" /> Pay {formatMoney(amount)} online
    </Button>
  );
}
