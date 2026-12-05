'use client';

import { formatDate, formatMoney } from '@/lib/cn';
import type { Receipt } from '@/lib/types';

export const METHOD_LABEL = { cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', bank_transfer: 'Bank transfer', online: 'Online' };

/** A fee receipt laid out for the screen and for printing (window.print). */
export function ReceiptView({ receipt }: { receipt: Receipt }) {
  const r = receipt;
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-surface print:border-0">
      <div className="border-b border-dashed border-border bg-surface-2/60 px-5 py-4">
        <p className="text-[12px] uppercase tracking-wider text-text-3">{r.instituteName}</p>
        <div className="mt-1 flex items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Fee receipt</h2>
          <span className="font-mono text-[13px] font-semibold">{r.receiptNo}</span>
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 px-5 py-4 text-sm">
        <Row label="Received from" value={r.method === 'online' && r.receivedBy ? `${r.receivedBy} (parent)` : `Parent of ${r.studentName}`} />
        <Row label="Student" value={`${r.studentName} · Adm. ${r.admissionNo}`} />
        <Row label="Class" value={r.className ? `${r.className} · ${r.sectionName}` : '—'} />
        <Row label="Academic year" value={r.yearName} />
        <Row label="Towards" value={`${r.invoiceTitle} (${r.invoiceNumber})`} />
        <Row label="Date" value={formatDate(r.paidOn)} />
        <Row label="Mode" value={`${METHOD_LABEL[r.method]}${r.reference ? ` · ${r.reference}` : ''}`} />
        <Row label="Received by" value={r.method === 'online' ? 'Online payment gateway' : (r.receivedBy ?? '—')} />
      </dl>
      <div className="mx-5 mb-4 rounded-xl bg-brand-soft/60 p-4">
        <p className="text-[11.5px] font-semibold uppercase tracking-wide text-brand">Amount received</p>
        <p className="text-2xl font-semibold tabular-nums text-brand">{formatMoney(r.amount)}</p>
        <p className="mt-1 text-[12.5px] text-text-2">
          Invoice total {formatMoney(r.invoiceTotal)} · paid so far {formatMoney(r.invoicePaid)} · balance {formatMoney(r.balance)}
        </p>
      </div>
      {r.note && <p className="px-5 pb-4 text-[12.5px] text-text-3">{r.note}</p>}
      <p className="border-t border-border px-5 py-3 text-[11.5px] text-text-3">Computer-generated receipt; no signature needed.</p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[11.5px] font-medium uppercase tracking-wide text-text-3">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
