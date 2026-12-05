'use client';

import { AlertTriangle, Ban, Download, FileDown, IndianRupee, MessageSquareWarning, Plus, Printer, ReceiptText, Save, Send, Users, Wallet, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { confirmAction } from '@/components/ui/confirm';
import { useApp } from '@/components/app/context';
import { PageHeader } from '@/components/app/page';
import { SearchInput, SectionSelect } from '@/components/app/pickers';
import { METHOD_LABEL, ReceiptView } from '@/components/app/receipt';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Skeleton, StatCard } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Dialog, Sheet, Tabs } from '@/components/ui/overlay';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { api, download } from '@/lib/api';
import { cn, formatDate, formatMoney, todayLocal } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { ClassRow, Defaulter, FeeHead, FeeStructure, FeesSummary, InvoiceDetail, InvoiceRow, PaymentMethod, Receipt } from '@/lib/types';

const INVOICE_STATUS = {
  open: { label: 'Due', tone: 'warning' as const },
  overdue: { label: 'Overdue', tone: 'danger' as const },
  paid: { label: 'Paid', tone: 'success' as const },
  cancelled: { label: 'Cancelled', tone: 'neutral' as const },
};
const statusOf = (i: { status: string; overdue: boolean }) => (i.status === 'open' && i.overdue ? INVOICE_STATUS.overdue : INVOICE_STATUS[i.status as keyof typeof INVOICE_STATUS]);

export default function FeesPage() {
  const [tab, setTab] = useState('overview');
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('tab');
    if (wanted) setTab(wanted);
  }, []);
  return (
    <>
      <PageHeader title="Fees" description="Fee structures per class, invoices per instalment, counter collections with receipts, and who still owes." />
      <Tabs
        value={tab}
        onValueChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          { value: 'invoices', label: 'Invoices' },
          { value: 'defaulters', label: 'Dues' },
          { value: 'structures', label: 'Structures' },
        ]}
      />
      <div className="mt-4">
        {tab === 'overview' && <Overview />}
        {tab === 'invoices' && <Invoices />}
        {tab === 'defaulters' && <Defaulters />}
        {tab === 'structures' && <Structures />}
      </div>
    </>
  );
}

function Overview() {
  const s = useApi<FeesSummary>('/fees/summary', { refetchInterval: 60_000 });
  if (!s.data) return <Skeleton className="h-96" />;
  const t = s.data.totals;
  const chart = s.data.byMonth.map((m) => ({ ...m, label: formatDate(`${m.month}-01`, { month: 'short' }) }));
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label={`Collected · ${s.data.year}`} value={formatMoney(t.collected)} icon={Wallet} tone="success" hint={`of ${formatMoney(t.billed)} billed`} />
        <StatCard label="Outstanding" value={formatMoney(t.outstanding)} icon={IndianRupee} tone="brand" hint={`${t.invoices} invoices`} />
        <StatCard label="Overdue" value={formatMoney(t.overdueAmount)} icon={AlertTriangle} tone={t.overdueAmount ? 'danger' : 'accent'} hint={`${t.overdueStudents} students · ${t.overdueInvoices} invoices`} />
        <StatCard label="Collected today" value={formatMoney(t.collectedToday)} icon={ReceiptText} tone="accent" hint={`${t.paymentsToday} receipt${t.paymentsToday === 1 ? '' : 's'}`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Collection by month" description="Receipts recorded at the counter" />
          <CardBody className="h-64 pt-2">
            {chart.length === 0 ? (
              <EmptyState icon={Wallet} title="No payments yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chart} margin={{ left: -6, right: 8, top: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: 'var(--text-3)', fontSize: 12 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: 'var(--text-3)', fontSize: 12 }} tickFormatter={(v: number) => (v >= 100000 ? `${(v / 100000).toFixed(1)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
                  <Tooltip cursor={{ fill: 'var(--surface-2)' }} contentStyle={{ borderRadius: 12, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }} formatter={(v) => [formatMoney(Number(v)), 'Collected']} />
                  <Bar dataKey="amount" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="By class" />
          <Table>
            <thead>
              <tr>
                <Th>Class</Th>
                <Th className="text-right">Collected</Th>
                <Th className="text-right">Overdue</Th>
              </tr>
            </thead>
            <tbody>
              {s.data.byClass.map((c) => (
                <Tr key={c.classId}>
                  <Td>
                    <span className="font-medium">{c.className}</span>
                    <span className="block text-[12px] text-text-3">{c.students} students</span>
                  </Td>
                  <Td className="text-right tabular-nums">
                    {formatMoney(c.collected)}
                    <span className="block text-[12px] text-text-3">of {formatMoney(c.billed)}</span>
                  </Td>
                  <Td className={cn('text-right tabular-nums', c.overdue > 0 && 'font-semibold text-danger')}>{formatMoney(c.overdue)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>
    </div>
  );
}

function Invoices() {
  const { can } = useApp();
  const [status, setStatus] = useState<'open' | 'overdue' | 'paid' | 'cancelled' | ''>('');
  const [sectionId, setSectionId] = useState('');
  const [q, setQ] = useState('');
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (sectionId) params.set('sectionId', sectionId);
  if (q.trim()) params.set('q', q.trim());
  const list = useApi<InvoiceRow[]>(`/fees/invoices?${params}`);
  const [openId, setOpenId] = useState<string | null>(null);
  const [remind, setRemind] = useState(false);
  const reminders = useMutate((body: object) => api<{ students: number; amount: number }>('/fees/reminders', { method: 'POST', body }), { success: (r) => `${r.students} famil${r.students === 1 ? 'y' : 'ies'} reminded about ${formatMoney(r.amount)}`, onSuccess: () => setRemind(false) });
  const rows = list.data ?? [];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, admission no. or invoice" className="w-64" />
        <Select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className="w-36" aria-label="Status">
          <option value="">All</option>
          <option value="open">Due</option>
          <option value="overdue">Overdue</option>
          <option value="paid">Paid</option>
          <option value="cancelled">Cancelled</option>
        </Select>
        <SectionSelect value={sectionId} onChange={setSectionId} allLabel="All sections" className="w-44" />
        {can('fees.manage') && (
          <Button variant="outline" className="ml-auto" onClick={() => setRemind(true)}>
            <MessageSquareWarning className="size-4" /> Remind overdue
          </Button>
        )}
      </div>
      <Card>
        {list.isLoading ? (
          <Skeleton className="h-64" />
        ) : !rows.length ? (
          <EmptyState icon={ReceiptText} title="No invoices" description="Create a fee structure for a class and assign it to its students." />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Invoice</Th>
                <Th>Student</Th>
                <Th>Due</Th>
                <Th className="text-right">Total</Th>
                <Th className="text-right">Balance</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => {
                const s = statusOf(i);
                return (
                  <Tr key={i.id} className="cursor-pointer" onClick={() => setOpenId(i.id)}>
                    <Td>
                      <span className="block font-medium">{i.title}</span>
                      <span className="block font-mono text-[11.5px] text-text-3">{i.number}</span>
                    </Td>
                    <Td>
                      <span className="flex items-center gap-2">
                        <Avatar name={i.studentName} size={28} />
                        <span>
                          <span className="block font-medium">{i.studentName}</span>
                          <span className="block text-[12px] text-text-3">{i.className ? `${i.className} · ${i.sectionName}` : `Adm. ${i.admissionNo}`}</span>
                        </span>
                      </span>
                    </Td>
                    <Td className={cn('whitespace-nowrap', i.overdue && 'text-danger')}>{formatDate(i.dueDate, { day: 'numeric', month: 'short' })}</Td>
                    <Td className="text-right tabular-nums">{formatMoney(i.total)}</Td>
                    <Td className="text-right font-semibold tabular-nums">{i.status === 'cancelled' ? '—' : formatMoney(i.balance)}</Td>
                    <Td>
                      <Badge tone={s.tone} dot>
                        {s.label}
                      </Badge>
                    </Td>
                  </Tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
      {openId && <InvoiceSheet id={openId} onClose={() => setOpenId(null)} />}
      <Dialog
        open={remind}
        onOpenChange={setRemind}
        title="Send fee reminders?"
        description="Every family with an overdue balance gets one WhatsApp message with the amount and a link to their fees page."
        footer={
          <Button onClick={() => reminders.mutate({ overdueOnly: true, sectionId: sectionId || undefined })} loading={reminders.isPending}>
            <Send className="size-4" /> Send reminders
          </Button>
        }
      >
        <p className="text-sm text-text-2">{sectionId ? 'Only the selected section.' : 'All sections.'}</p>
      </Dialog>
    </>
  );
}

function InvoiceSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { can } = useApp();
  const inv = useApi<InvoiceDetail>(`/fees/invoices/${id}`);
  const [form, setForm] = useState({ amount: '', method: 'cash' as PaymentMethod, reference: '', paidOn: todayLocal(), note: '' });
  const [receiptId, setReceiptId] = useState<string | null>(null);
  const pay = useMutate((body: object) => api<InvoiceDetail>(`/fees/invoices/${id}/payments`, { method: 'POST', body }), {
    invalidate: ['/fees'],
    success: (r) => `Receipt ${r.payments[0]?.receiptNo} issued; the family has been told`,
    onSuccess: (r) => (setForm({ amount: '', method: 'cash', reference: '', paidOn: todayLocal(), note: '' }), setReceiptId(r.payments[0]?.id ?? null)),
  });
  const cancel = useMutate(() => api(`/fees/invoices/${id}/cancel`, { method: 'POST' }), { invalidate: ['/fees'], success: 'Invoice cancelled' });
  const i = inv.data;
  useEffect(() => {
    if (i && !form.amount) setForm((f) => ({ ...f, amount: i.balance ? String(i.balance) : '' }));
  }, [i, form.amount]);
  function submit(e: FormEvent) {
    e.preventDefault();
    pay.mutate({ amount: Number(form.amount), method: form.method, reference: form.reference || null, paidOn: form.paidOn, note: form.note || null });
  }
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={i ? `${i.title} · ${i.number}` : 'Invoice'} description={i ? `${i.studentName} · Adm. ${i.admissionNo}` : undefined} width="max-w-2xl">
      {!i ? (
        <Skeleton className="h-64" />
      ) : receiptId ? (
        <ReceiptPane paymentId={receiptId} onBack={() => setReceiptId(null)} />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={statusOf(i).tone} dot>
              {statusOf(i).label}
            </Badge>
            <span className="text-[13px] text-text-3">Due {formatDate(i.dueDate)}</span>
            {can('fees.manage') && i.status === 'open' && i.paid === 0 && (
              <Button variant="ghost" size="sm" className="ml-auto" onClick={async () => (await confirmAction({ title: `Cancel invoice ${i.number}?`, description: `${i.studentName} no longer owes this amount and it leaves the dues list. This cannot be undone.`, confirmLabel: 'Cancel invoice', cancelLabel: 'Keep invoice' })) && cancel.mutate(undefined)} loading={cancel.isPending}>
                <Ban className="size-4" /> Cancel invoice
              </Button>
            )}
          </div>
          <table className="w-full text-sm">
            <tbody className="divide-y divide-border">
              {i.lines.map((l, idx) => (
                <tr key={idx}>
                  <td className="py-2">
                    {l.headName} <span className="text-text-3">· {l.label}</span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(l.amount)}</td>
                  <td className="py-2 text-right tabular-nums text-text-3">{l.concession ? `− ${formatMoney(l.concession)}` : ''}</td>
                  <td className="py-2 text-right font-medium tabular-nums">{formatMoney(l.net)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border font-semibold">
                <td className="pt-2">Total</td>
                <td className="pt-2 text-right tabular-nums">{formatMoney(i.gross)}</td>
                <td className="pt-2 text-right tabular-nums text-text-3">{i.concession ? `− ${formatMoney(i.concession)}` : ''}</td>
                <td className="pt-2 text-right tabular-nums">{formatMoney(i.total)}</td>
              </tr>
              <tr className="text-[13px] text-text-2">
                <td colSpan={3} className="pt-1">
                  Paid {formatMoney(i.paid)}
                </td>
                <td className={cn('pt-1 text-right font-semibold tabular-nums', i.balance > 0 ? 'text-danger' : 'text-success')}>Balance {formatMoney(i.balance)}</td>
              </tr>
            </tfoot>
          </table>

          {i.payments.length > 0 && (
            <div>
              <p className="mb-2 text-[11.5px] font-semibold uppercase tracking-wide text-text-3">Payments</p>
              <ul className="divide-y divide-border rounded-xl border border-border">
                {i.payments.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                    <span className="font-mono text-[12px] text-text-3">{p.receiptNo}</span>
                    <span className="flex-1">
                      {METHOD_LABEL[p.method]}
                      {p.reference ? ` · ${p.reference}` : ''} · {formatDate(p.paidOn, { day: 'numeric', month: 'short' })}
                      {p.receivedBy ? ` · by ${p.receivedBy}` : ''}
                    </span>
                    <span className="font-semibold tabular-nums">{formatMoney(p.amount)}</span>
                    <Button variant="ghost" size="icon" onClick={() => setReceiptId(p.id)} aria-label="View receipt">
                      <Printer className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {can('fees.collect') && i.status === 'open' && i.balance > 0 && (
            <form onSubmit={submit} className="rounded-xl bg-surface-2/70 p-4">
              <p className="mb-3 text-[13px] font-semibold">Record a payment</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Amount (₹)">{(fid) => <Input id={fid} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value.replace(/[^\d.]/g, '') })} required autoFocus />}</Field>
                <Field label="Mode">
                  {(fid) => (
                    <Select id={fid} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as PaymentMethod })}>
                      {Object.entries(METHOD_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Field label="Reference (UPI id, cheque no.)">{(fid) => <Input id={fid} value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />}</Field>
                <Field label="Date">{(fid) => <Input id={fid} type="date" value={form.paidOn} max={todayLocal()} onChange={(e) => setForm({ ...form, paidOn: e.target.value })} />}</Field>
                <Field label="Note" className="sm:col-span-2">{(fid) => <Textarea id={fid} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className="min-h-14" />}</Field>
              </div>
              <div className="mt-3 flex justify-end">
                <Button type="submit" loading={pay.isPending} disabled={!form.amount || Number(form.amount) <= 0 || Number(form.amount) > i.balance}>
                  <ReceiptText className="size-4" /> Issue receipt for {form.amount ? formatMoney(Number(form.amount)) : '…'}
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Sheet>
  );
}

function ReceiptPane({ paymentId, onBack }: { paymentId: string; onBack: () => void }) {
  const r = useApi<Receipt>(`/fees/receipts/${paymentId}`);
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between print:hidden">
        <Button variant="ghost" size="sm" onClick={onBack}>
          Back to invoice
        </Button>
        <span className="flex gap-1">
          <Button variant="outline" size="sm" onClick={() => download(`/fees/receipts/${paymentId}/pdf`, `${r.data?.receiptNo ?? 'receipt'}.pdf`).catch((e) => toast.error(e.message))}>
            <FileDown className="size-4" /> PDF
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" /> Print
          </Button>
        </span>
      </div>
      {r.data ? <ReceiptView receipt={r.data} /> : <Skeleton className="h-80" />}
    </div>
  );
}

function Defaulters() {
  const [sectionId, setSectionId] = useState('');
  const list = useApi<Defaulter[]>(`/fees/defaulters${sectionId ? `?sectionId=${sectionId}` : ''}`);
  const rows = list.data ?? [];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SectionSelect value={sectionId} onChange={setSectionId} allLabel="All sections" className="w-44" />
        <span className="text-[13px] text-text-3">{rows.length} student{rows.length === 1 ? '' : 's'} · {formatMoney(rows.reduce((n, r) => n + r.overdue, 0))} overdue</span>
        <Button variant="outline" className="ml-auto" onClick={() => download(`/fees/defaulters?format=xlsx${sectionId ? `&sectionId=${sectionId}` : ''}`, 'fee-defaulters.xlsx').catch((e) => toast.error(e.message))}>
          <Download className="size-4" /> Excel
        </Button>
      </div>
      <Card>
        {list.isLoading ? (
          <Skeleton className="h-48" />
        ) : !rows.length ? (
          <EmptyState icon={Wallet} title="Nobody is overdue" />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>Student</Th>
                <Th>Class</Th>
                <Th>Guardian</Th>
                <Th>Oldest due</Th>
                <Th className="text-right">Invoices</Th>
                <Th className="text-right">Overdue</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Tr key={r.studentId}>
                  <Td>
                    <span className="flex items-center gap-2 font-medium">
                      <Avatar name={r.name} size={28} /> {r.name}
                    </span>
                  </Td>
                  <Td className="text-text-2">{r.className ? `${r.className} · ${r.sectionName}` : '—'}</Td>
                  <Td className="text-text-2">{r.guardianPhone ?? '—'}</Td>
                  <Td className="text-danger">{formatDate(r.oldestDue, { day: 'numeric', month: 'short' })}</Td>
                  <Td className="text-right tabular-nums">{r.invoices}</Td>
                  <Td className="text-right font-semibold tabular-nums">{formatMoney(r.overdue)}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}

function Structures() {
  const { can, term } = useApp();
  const structures = useApi<FeeStructure[]>('/fees/structures');
  const [editing, setEditing] = useState<FeeStructure | 'new' | null>(null);
  const [assigning, setAssigning] = useState<FeeStructure | null>(null);
  const assign = useMutate((id: string) => api<{ students: number; assigned: number; invoices: number }>(`/fees/structures/${id}/assign`, { method: 'POST' }), { invalidate: ['/fees'], success: (r) => `${r.students} students on this structure; ${r.invoices} new invoice${r.invoices === 1 ? '' : 's'} raised`, onSuccess: () => setAssigning(null) });
  const remove = useMutate((id: string) => api(`/fees/structures/${id}`, { method: 'DELETE' }), { invalidate: ['/fees'], success: 'Structure removed' });
  return (
    <>
      {can('fees.manage') && (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => setEditing('new')}>
            <Plus className="size-4" /> New structure
          </Button>
        </div>
      )}
      {structures.isLoading ? (
        <Skeleton className="h-48" />
      ) : !structures.data?.length ? (
        <Card>
          <EmptyState icon={Wallet} title="No fee structures yet" description={`One per ${term.class.toLowerCase()} for the year: heads, amounts and due dates per instalment.`} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {structures.data.map((s) => (
            <Card key={s.id}>
              <CardHeader title={s.name} description={`${s.className} · ${formatMoney(s.total)} per student · ${s.students} student${s.students === 1 ? '' : 's'} assigned`} />
              <CardBody className="pt-3">
                <ul className="divide-y divide-border">
                  {s.items.map((i) => (
                    <li key={i.id} className="flex items-center justify-between py-1.5 text-sm">
                      <span>
                        {i.headName} <span className="text-text-3">· {i.label}</span>
                        <span className="block text-[12px] text-text-3">Due {formatDate(i.dueDate, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                      </span>
                      <span className="tabular-nums">{formatMoney(i.amount)}</span>
                    </li>
                  ))}
                </ul>
                {can('fees.manage') && (
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    {s.students === 0 && (
                      <Button variant="ghost" size="sm" onClick={async () => (await confirmAction({ title: `Remove the fee structure “${s.name}”?`, description: 'No student has been assigned to it yet, so no invoices are affected.', confirmLabel: 'Remove' })) && remove.mutate(s.id)}>
                        <X className="size-4" /> Remove
                      </Button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => setEditing(s)}>
                      Edit
                    </Button>
                    <Button size="sm" onClick={() => setAssigning(s)}>
                      <Users className="size-4" /> Assign to {term.class.toLowerCase()}
                    </Button>
                  </div>
                )}
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      {can('fees.manage') && <FeeHeads />}
      {editing && (
        <StructureSheet
          structure={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          // A new structure is only useful once its students are invoiced: ask straight away.
          onCreated={(s) => (setEditing(null), setAssigning(s))}
        />
      )}
      <Dialog
        open={!!assigning}
        onOpenChange={() => setAssigning(null)}
        title={`Assign “${assigning?.name}” to every student of ${assigning?.className}?`}
        description="Each student gets one invoice per instalment. Students already assigned are skipped, so this is safe to run again after new admissions."
        footer={
          <>
            <Button variant="ghost" onClick={() => setAssigning(null)}>
              Later
            </Button>
            <Button onClick={() => assigning && assign.mutate(assigning.id)} loading={assign.isPending}>
              Assign and raise invoices
            </Button>
          </>
        }
      >
        <p className="text-sm text-text-2">Concessions can be set per student afterwards from the invoice list.</p>
      </Dialog>
    </>
  );
}

type ItemRow = { id?: string; headId: string; label: string; amount: string; dueDate: string };

function StructureSheet({ structure, onClose, onCreated }: { structure: FeeStructure | null; onClose: () => void; onCreated: (s: FeeStructure) => void }) {
  const { term } = useApp();
  const classes = useApi<ClassRow[]>('/classes');
  const heads = useApi<FeeHead[]>('/fees/heads');
  const [classId, setClassId] = useState(structure?.classId ?? '');
  const [name, setName] = useState(structure?.name ?? '');
  const [items, setItems] = useState<ItemRow[]>(structure ? structure.items.map((i) => ({ id: i.id, headId: i.headId, label: i.label, amount: String(i.amount), dueDate: i.dueDate })) : []);
  useEffect(() => {
    if (!structure && !classId && classes.data?.[0]) {
      setClassId(classes.data[0].id);
      setName(`${classes.data[0].name} fees`);
    }
  }, [classes.data, classId, structure]);
  useEffect(() => {
    if (!structure && items.length === 0 && heads.data?.[0]) setItems([{ headId: heads.data[0].id, label: 'Term 1', amount: '', dueDate: todayLocal() }]);
  }, [heads.data, items.length, structure]);
  const save = useMutate((body: object) => (structure ? api<FeeStructure>(`/fees/structures/${structure.id}`, { method: 'PUT', body }) : api<FeeStructure>('/fees/structures', { method: 'POST', body })), {
    invalidate: ['/fees'],
    success: 'Fee structure saved',
    onSuccess: (s) => (structure ? onClose() : onCreated(s)),
  });
  const update = (i: number, patch: Partial<ItemRow>) => setItems((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const total = items.reduce((n, i) => n + (Number(i.amount) || 0), 0);
  const valid = name.trim().length >= 2 && items.length > 0 && items.every((i) => i.headId && i.label.trim() && i.amount !== '' && Number(i.amount) >= 0 && i.dueDate);
  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={structure ? 'Edit fee structure' : 'New fee structure'}
      description="One line per instalment. Lines already invoiced can change for future students only."
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => save.mutate({ classId, name, items: items.map((i) => ({ id: i.id, headId: i.headId, label: i.label, amount: Number(i.amount), dueDate: i.dueDate })) })} loading={save.isPending} disabled={!valid}>
            <Save className="size-4" /> Save · {formatMoney(total)}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={term.class}>
            {(id) => (
              <Select id={id} value={classId} onChange={(e) => setClassId(e.target.value)} disabled={!!structure}>
                {(classes.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Name">{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        </div>
        <div className="grid grid-cols-[1.3fr_1fr_6rem_8.5rem_auto] gap-2 text-[11px] font-semibold uppercase tracking-wide text-text-3">
          <span>Head</span>
          <span>Instalment</span>
          <span>Amount</span>
          <span>Due</span>
          <span />
        </div>
        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1.3fr_1fr_6rem_8.5rem_auto] items-center gap-2">
              <Select value={it.headId} onChange={(e) => update(i, { headId: e.target.value })} className="h-9" aria-label="Head">
                {(heads.data ?? []).map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </Select>
              <Input value={it.label} onChange={(e) => update(i, { label: e.target.value })} className="h-9" placeholder="Term 1" aria-label="Instalment" />
              <Input inputMode="decimal" value={it.amount} onChange={(e) => update(i, { amount: e.target.value.replace(/[^\d.]/g, '') })} className="h-9 text-right" aria-label="Amount" />
              <Input type="date" value={it.dueDate} onChange={(e) => update(i, { dueDate: e.target.value })} className="h-9" aria-label="Due date" />
              <Button variant="ghost" size="icon" onClick={() => setItems((r) => r.filter((_, j) => j !== i))} aria-label="Remove">
                <X className="size-4" />
              </Button>
            </div>
          ))}
        </div>
        <Button variant="outline" size="sm" onClick={() => setItems((r) => [...r, { headId: heads.data?.[0]?.id ?? '', label: `Term ${r.length + 1}`, amount: r.at(-1)?.amount ?? '', dueDate: r.at(-1)?.dueDate ?? todayLocal() }])}>
          <Plus className="size-4" /> Instalment
        </Button>
      </div>
    </Sheet>
  );
}

function FeeHeads() {
  const heads = useApi<FeeHead[]>('/fees/heads');
  const [rows, setRows] = useState<{ id?: string; name: string; frequency: FeeHead['frequency'] }[]>([]);
  useEffect(() => {
    if (heads.data) setRows(heads.data.map((h) => ({ id: h.id, name: h.name, frequency: h.frequency })));
  }, [heads.data]);
  const save = useMutate((body: object) => api('/fees/heads', { method: 'PUT', body }), { invalidate: ['/fees'], success: 'Fee heads saved' });
  if (!heads.data) return null;
  return (
    <Card className="mt-6 max-w-xl">
      <CardHeader title="Fee heads" description="The kinds of fees you charge" />
      <CardBody className="space-y-2 pt-3">
        {rows.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="grid grid-cols-[1fr_8rem_auto] items-center gap-2">
            <Input value={r.name} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} className="h-9" aria-label="Head" />
            <Select value={r.frequency} onChange={(e) => setRows((x) => x.map((y, j) => (j === i ? { ...y, frequency: e.target.value as FeeHead['frequency'] } : y)))} className="h-9" aria-label="Frequency">
              <option value="term">Per term</option>
              <option value="annual">Annual</option>
              <option value="monthly">Monthly</option>
              <option value="one_time">One time</option>
            </Select>
            <Button variant="ghost" size="icon" onClick={() => setRows((x) => x.filter((_, j) => j !== i))} aria-label="Remove">
              <X className="size-4" />
            </Button>
          </div>
        ))}
        <div className="flex gap-2 pt-1">
          <Button variant="outline" size="sm" onClick={() => setRows((r) => [...r, { name: '', frequency: 'term' }])}>
            <Plus className="size-4" /> Head
          </Button>
          <Button size="sm" className="ml-auto" onClick={() => save.mutate({ heads: rows })} loading={save.isPending} disabled={!rows.length || rows.some((r) => r.name.trim().length < 2)}>
            <Save className="size-4" /> Save
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
