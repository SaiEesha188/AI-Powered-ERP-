'use client';

import { ArrowLeft, Printer } from 'lucide-react';
import Link from 'next/link';
import { use } from 'react';
import { useChild } from '@/components/app/child';
import { ReceiptView } from '@/components/app/receipt';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { useApi } from '@/lib/query';
import type { Receipt } from '@/lib/types';

export default function ParentReceipt({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = use(params);
  const { child } = useChild();
  const receipt = useApi<Receipt>(`/family/children/${child.id}/fees/receipts/${paymentId}`);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/parent/fees" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-text-3">
          <ArrowLeft className="size-4" /> Fees
        </Link>
        <Button variant="ghost" size="sm" onClick={() => window.print()}>
          <Printer className="size-4" /> Print / save
        </Button>
      </div>
      {receipt.data ? <ReceiptView receipt={receipt.data} /> : <Skeleton className="h-96 rounded-2xl" />}
    </div>
  );
}
