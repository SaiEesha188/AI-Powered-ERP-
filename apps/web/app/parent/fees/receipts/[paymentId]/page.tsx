'use client';

import { ArrowLeft, FileDown, Printer } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { useChild } from '@/components/app/child';
import { ReceiptView } from '@/components/app/receipt';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/card';
import { download } from '@/lib/api';
import { useApi } from '@/lib/query';
import type { Receipt } from '@/lib/types';

export default function ParentReceipt({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = use(params);
  const { child } = useChild();
  // The child this document belongs to, fixed when the page opens: switching child goes back to the
  // list rather than asking for this document under a sibling.
  const [owner] = useState(child.id);
  const receipt = useApi<Receipt>(`/family/children/${owner}/fees/receipts/${paymentId}`);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link href="/parent/fees" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-text-3">
          <ArrowLeft className="size-4" /> Fees
        </Link>
        <span className="flex gap-1">
          <Button variant="ghost" size="sm" onClick={() => download(`/family/children/${owner}/fees/receipts/${paymentId}/pdf`, `${receipt.data?.receiptNo ?? 'receipt'}.pdf`).catch((e) => toast.error(e.message))}>
            <FileDown className="size-4" /> PDF
          </Button>
          <Button variant="ghost" size="sm" onClick={() => window.print()}>
            <Printer className="size-4" /> Print
          </Button>
        </span>
      </div>
      {receipt.data ? <ReceiptView receipt={receipt.data} /> : <Skeleton className="h-96 rounded-2xl" />}
    </div>
  );
}
