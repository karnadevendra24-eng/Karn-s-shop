import { AlertCircle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { formatOrderStatusLabel } from '../shared/pricing';

export function OrderStatusText({ status }: { status: string }) {
  const label = formatOrderStatusLabel(status);
  if (status === 'PAID' || status === 'APPROVED' || status === 'PUBLISHED' || status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (status === 'PENDING_VERIFICATION' || status === 'AWAITING_PAYMENT' || status === 'REFUND_PENDING') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  if (status === 'REJECTED' || status === 'CANCELLED' || status === 'REFUNDED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400">
        <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A19E95]">
      <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
