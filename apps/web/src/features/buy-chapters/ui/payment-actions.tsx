import type { TestPayment } from '@fanfy/api-contracts/admin';
import { useCopy } from '@/shared/lib/i18n';
import { Button } from '@/shared/ui/button';
import { paymentCopy } from '../config/payment-copy';
export function PaymentActions({
  id,
  total,
  busy,
  send,
  check,
}: {
  id: string;
  total: string;
  busy: boolean;
  send: (input: Extract<TestPayment, { action: 'settle' }>) => void;
  check: () => void;
}) {
  const t = useCopy(paymentCopy);
  return (
    <div className="grid gap-3">
      <h3 className="font-medium">{t('result')}</h3>
      <Button
        disabled={busy}
        onClick={() => send({ action: 'settle', id, status: 'paid' })}
      >
        {t('success')} · {total}
      </Button>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          send({
            action: 'settle',
            id,
            status: 'declined',
          })
        }
      >
        {t('decline')}
      </Button>
      <Button
        variant="outline"
        disabled={busy}
        onClick={() =>
          send({
            action: 'settle',
            id,
            status: 'cancelled',
          })
        }
      >
        {t('cancel')}
      </Button>
      <Button variant="ghost" disabled={busy} onClick={check}>
        {t('check')}
      </Button>
    </div>
  );
}
