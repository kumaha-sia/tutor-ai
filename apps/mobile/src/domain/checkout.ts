// Pure checkout-gateway helpers (unit-tested, no RN imports).
// The real checkout is a hosted Midtrans page (QRIS / e-wallet /
// virtual account / card) created by the backend:
//   POST /v1/me/subscription/checkout {planId}
//     -> 201 {orderId, checkoutUrl, amountMinor, status, ...}
//     -> 503 PAYMENT_NOT_CONFIGURED when the operator has not
//        configured the gateway yet (honest state, nothing charged)
//   GET  /v1/me/subscription/orders/{id} -> order with final status
// Premium only ever activates from the server's verified webhook;
// the client just opens checkoutUrl and polls the order status.

/** Order statuses the backend reports (webhook-mapped). */
export type CheckoutOrderStatus =
  | 'pending' | 'paid' | 'failed' | 'expired' | 'cancelled'
  | 'refund_requested' | 'refunded' | 'partially_refunded';

export interface CheckoutOrder {
  orderId: string;
  providerOrderId?: string;
  planId: string;
  amountMinor: number;
  currency: string;
  status: CheckoutOrderStatus | string;
  checkoutUrl: string;
  expiresAt?: string;
  paymentType?: string;
  paidAt?: string;
  createdAt?: string;
}

/**
 * Only ever hand a Midtrans hosted-checkout URL to Linking: the page
 * takes real payment details, so anything but https on the Midtrans
 * app hosts (production or sandbox) coming back from the server must
 * be refused, never opened. Same allowlist the server enforces.
 */
export function isSafeCheckoutUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length === 0) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:'
      && (parsed.hostname === 'app.midtrans.com'
        || parsed.hostname === 'app.sandbox.midtrans.com');
  } catch {
    return false;
  }
}

export type CheckoutOutcome =
  | 'paid' | 'pending' | 'failed' | 'expired' | 'cancelled'
  | 'partially_refunded' | 'refund_requested' | 'unknown';

/** Map a raw order status to what the UI may claim. Unknown statuses
 *  are never presented as success or failure. */
export function checkoutOutcome(status: string | undefined | null): CheckoutOutcome {
  switch ((status ?? '').toLowerCase()) {
    case 'paid': return 'paid';
    case 'pending': return 'pending';
    case 'failed': return 'failed';
    case 'expired': return 'expired';
    case 'cancelled': return 'cancelled';
    // A refunded order is not an active purchase; treat like failed
    // for the "try again" copy, entitlement is the server's call.
    case 'refunded': return 'failed';
    // Partial refund: money partly returned, Premium from this order
    // stays active server-side — say exactly that, not "failed".
    case 'partially_refunded': return 'partially_refunded';
    // Admin asked the gateway for a refund; final status comes from
    // the gateway webhook, so this is a waiting state.
    case 'refund_requested': return 'refund_requested';
    default: return 'unknown';
  }
}

/** True for the backend's honest "gateway not configured" 503. */
export function isPaymentNotConfigured(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  // Code, not bare 503: a waking host also answers 503, but without
  // this envelope code (httpClient maps that to SERVER_WAKING).
  return (e as { code?: unknown }).code === 'PAYMENT_NOT_CONFIGURED';
}
