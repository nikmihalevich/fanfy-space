import { paymentResult, type TestPayment } from '@fanfy/api-contracts/admin';
import { authoringRequest } from '@/shared/api';
export async function payment(
  csrf: string,
  body: TestPayment,
  signal?: AbortSignal,
) {
  return (
    await authoringRequest('test-payment/', paymentResult, {
      method: 'POST',
      csrf,
      body,
      signal,
    })
  ).order;
}
