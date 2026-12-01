'use client';

import { ChevronLeft, ChevronRight, DoorOpen, LogIn, LogOut, UserRoundSearch } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { PageHeader } from '@/components/app/page';
import { Button } from '@/components/ui/button';
import { Avatar, Badge, Card, CardBody, CardHeader, EmptyState, Skeleton, StatCard } from '@/components/ui/card';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { Table, Td, Th, Tr } from '@/components/ui/table';
import { api } from '@/lib/api';
import { addDays, cn, formatDate, formatTime, todayLocal } from '@/lib/cn';
import { useApi, useMutate } from '@/lib/query';
import type { GateEntry, GateKind, StudentRow } from '@/lib/types';

const KIND: Record<GateKind, { label: string; tone: 'brand' | 'warning' | 'info' }> = {
  visitor: { label: 'Visitor', tone: 'brand' },
  early_pickup: { label: 'Early pickup', tone: 'warning' },
  late_arrival: { label: 'Late arrival', tone: 'info' },
};

export default function GatePage() {
  const [date, setDate] = useState(todayLocal());
  const day = useApi<{ date: string; inside: number; entries: GateEntry[] }>(`/gate?date=${date}`, { refetchInterval: 30_000 });
  const out = useMutate((id: string) => api(`/gate/${id}/out`, { method: 'POST' }), { invalidate: ['/gate', '/dashboards'], success: 'Signed out' });
  const entries = day.data?.entries ?? [];
  return (
    <>
      <PageHeader
        title="Gate register"
        description="Visitors, early pickups and late arrivals. Pickups message the family at once."
        actions={
          <div className="flex items-center rounded-[10px] border border-border bg-surface shadow-soft">
            <Button variant="ghost" size="icon" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">
              <ChevronLeft className="size-4" />
            </Button>
            <Input type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 w-40 border-0 shadow-none focus:ring-0" aria-label="Date" />
            <Button variant="ghost" size="icon" onClick={() => setDate(addDays(date, 1))} disabled={date >= todayLocal()} aria-label="Next day">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        }
      />
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <div className="grid grid-cols-3 gap-3">
            <StatCard label="Entries" value={entries.length} icon={DoorOpen} tone="brand" />
            <StatCard label="Inside now" value={day.data?.inside ?? 0} icon={LogIn} tone={day.data?.inside ? 'warning' : 'success'} />
            <StatCard label="Pickups" value={entries.filter((e) => e.kind === 'early_pickup').length} icon={UserRoundSearch} tone="accent" />
          </div>
          <Card>
            {day.isLoading ? (
              <Skeleton className="h-64" />
            ) : !entries.length ? (
              <EmptyState icon={DoorOpen} title="Nobody logged yet" description={date === todayLocal() ? 'Use the form to sign a visitor in.' : undefined} />
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>Who</Th>
                    <Th>Kind</Th>
                    <Th>Purpose</Th>
                    <Th>In</Th>
                    <Th>Out</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <Tr key={e.id} className={cn(!e.outAt && e.kind === 'visitor' && 'bg-warning-soft/30')}>
                      <Td>
                        <span className="flex items-center gap-2">
                          <Avatar name={e.name} size={28} />
                          <span>
                            <span className="block font-medium">
                              {e.name}
                              {e.badgeNo ? <span className="ml-2 rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[11px] text-text-3">{e.badgeNo}</span> : null}
                            </span>
                            <span className="block text-[12px] text-text-3">
                              {e.phone ?? ''}
                              {e.studentName ? `${e.phone ? ' · ' : ''}${e.kind === 'early_pickup' ? 'taking ' : 'for '}${e.studentName}` : ''}
                            </span>
                          </span>
                        </span>
                      </Td>
                      <Td>
                        <Badge tone={KIND[e.kind].tone}>{KIND[e.kind].label}</Badge>
                      </Td>
                      <Td className="max-w-xs text-text-2">
                        {e.purpose ?? e.note ?? '—'}
                        {e.toMeet && <span className="block text-[12px] text-text-3">To meet {e.toMeet}</span>}
                      </Td>
                      <Td className="tabular-nums">{formatTime(e.inAt)}</Td>
                      <Td className="tabular-nums">{e.outAt ? formatTime(e.outAt) : <span className="text-warning">Inside</span>}</Td>
                      <Td className="text-right">
                        {!e.outAt && (
                          <Button size="sm" variant="outline" onClick={() => out.mutate(e.id)} loading={out.isPending}>
                            <LogOut className="size-4" /> Sign out
                          </Button>
                        )}
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
        <CheckInForm />
      </div>
    </>
  );
}

function CheckInForm() {
  const [form, setForm] = useState({ kind: 'visitor' as GateKind, name: '', phone: '', purpose: '', toMeet: '', badgeNo: '', note: '', studentId: '' });
  const [q, setQ] = useState('');
  const students = useApi<StudentRow[]>(form.kind !== 'visitor' && q.trim().length >= 2 ? `/students?q=${encodeURIComponent(q.trim())}` : null);
  const checkIn = useMutate((body: object) => api<GateEntry>('/gate', { method: 'POST', body }), {
    invalidate: ['/gate', '/dashboards'],
    success: (r) => (r.kind === 'early_pickup' ? `${r.studentName} signed out with ${r.name}; the family has been told` : `${r.name} signed in`),
    onSuccess: () => (setForm({ kind: 'visitor', name: '', phone: '', purpose: '', toMeet: '', badgeNo: '', note: '', studentId: '' }), setQ('')),
  });
  const student = students.data?.find((s) => s.id === form.studentId);
  function submit(e: FormEvent) {
    e.preventDefault();
    checkIn.mutate({ kind: form.kind, name: form.name, phone: form.phone || null, purpose: form.purpose || null, toMeet: form.toMeet || null, badgeNo: form.badgeNo || null, note: form.note || null, studentId: form.studentId || null });
  }
  return (
    <Card className="self-start">
      <CardHeader title="Sign in" description="At the gate or the front desk" />
      <CardBody className="pt-3">
        <form onSubmit={submit} className="space-y-3">
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1" role="radiogroup" aria-label="Kind">
            {(Object.keys(KIND) as GateKind[]).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={form.kind === k} onClick={() => setForm({ ...form, kind: k, studentId: '' })} className={cn('h-9 rounded-lg text-[12.5px] font-medium', form.kind === k ? 'bg-surface shadow-soft' : 'text-text-3')}>
                {KIND[k].label}
              </button>
            ))}
          </div>
          {form.kind !== 'visitor' && (
            <Field label="Student" hint={student ? `${student.name} · ${student.className ?? ''} ${student.sectionName ?? ''}` : 'Search by name or admission no.'}>
              {(id) => (
                <>
                  <Input id={id} value={q} onChange={(e) => (setQ(e.target.value), setForm({ ...form, studentId: '' }))} placeholder="Type to search…" />
                  {!form.studentId && (students.data?.length ?? 0) > 0 && (
                    <ul className="mt-1 max-h-40 overflow-y-auto rounded-xl border border-border bg-surface">
                      {students.data!.slice(0, 8).map((s) => (
                        <li key={s.id}>
                          <button type="button" onClick={() => (setForm({ ...form, studentId: s.id }), setQ(s.name))} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2">
                            <Avatar name={s.name} size={24} /> {s.name} <span className="text-text-3">· {s.className ? `${s.className} ${s.sectionName}` : s.admissionNo}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </Field>
          )}
          <Field label={form.kind === 'early_pickup' ? 'Picked up by' : form.kind === 'late_arrival' ? 'Brought by' : 'Visitor name'}>{(id) => <Input id={id} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder={form.kind === 'early_pickup' ? 'Mother, driver…' : 'Full name'} />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone">{(id) => <Input id={id} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91…" />}</Field>
            <Field label="Badge no.">{(id) => <Input id={id} value={form.badgeNo} onChange={(e) => setForm({ ...form, badgeNo: e.target.value })} />}</Field>
          </div>
          {form.kind === 'visitor' && (
            <>
              <Field label="To meet">{(id) => <Input id={id} value={form.toMeet} onChange={(e) => setForm({ ...form, toMeet: e.target.value })} placeholder="Principal, office…" />}</Field>
              <Field label="Purpose">{(id) => <Input id={id} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} />}</Field>
            </>
          )}
          <Field label={form.kind === 'visitor' ? 'Note' : 'Reason'}>{(id) => <Textarea id={id} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className="min-h-14" />}</Field>
          <Button type="submit" className="w-full" loading={checkIn.isPending} disabled={form.name.trim().length < 2 || (form.kind !== 'visitor' && !form.studentId)}>
            <LogIn className="size-4" /> {form.kind === 'early_pickup' ? 'Sign student out' : form.kind === 'late_arrival' ? 'Record arrival' : 'Sign in'}
          </Button>
          <p className="text-[12px] text-text-3">{formatDate(todayLocal(), { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        </form>
      </CardBody>
    </Card>
  );
}
