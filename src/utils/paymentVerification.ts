import crypto from 'crypto';

export interface ValidatedPayPalCapture {
  ok: true;
  orderId: string;
  captureId: string;
  capturedAmount: number;
  currency: string;
  payerEmail: string;
  payerName: string;
  status: 'COMPLETED';
}

export interface RejectedPayPalCapture {
  ok: false;
  error: string;
  paypalStatus?: string;
}

export function normalizeSlugForToken(rawSlug: string): string {
  return String(rawSlug || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 80);
}

export function signDownloadToken(
  orderId: string,
  productSlug: string,
  secret: string
): string {
  const cleanOrder = String(orderId || '').trim();
  const cleanSlug = normalizeSlugForToken(productSlug);
  if (!cleanOrder || !cleanSlug || !secret) return '';
  return crypto
    .createHmac('sha256', secret)
    .update(`${cleanOrder}:${cleanSlug}`)
    .digest('base64url');
}

export function verifyDownloadToken(
  token: string,
  orderId: string,
  productSlug: string,
  secret: string
): boolean {
  if (!token || !orderId || !productSlug || !secret) return false;
  const expected = signDownloadToken(orderId, productSlug, secret);
  if (!expected) return false;
  const a = Buffer.from(token.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function validateCompletedPayPalCapture(
  orderPayload: unknown,
  expectedMinAmountUsd?: number
): ValidatedPayPalCapture | RejectedPayPalCapture {
  if (!orderPayload || typeof orderPayload !== 'object') {
    return { ok: false, error: 'Empty or invalid response from PayPal Orders API.' };
  }

  const data = orderPayload as {
    id?: string;
    status?: string;
    payer?: {
      email_address?: string;
      name?: { given_name?: string; surname?: string };
    };
    purchase_units?: {
      amount?: { value?: string; currency_code?: string };
      payments?: {
        captures?: {
          id?: string;
          status?: string;
          amount?: { value?: string; currency_code?: string };
        }[];
      };
    }[];
  };

  const orderStatus = String(data.status || '').toUpperCase();
  if (orderStatus !== 'COMPLETED') {
    return {
      ok: false,
      paypalStatus: orderStatus || 'UNKNOWN',
      error: `PayPal has not completed this payment yet (order status: ${orderStatus || 'UNKNOWN'}).`,
    };
  }

  const unit = data.purchase_units?.[0];
  const captures = unit?.payments?.captures || [];
  const completedCapture = captures.find(
    (c) => String(c?.status || '').toUpperCase() === 'COMPLETED'
  );

  if (!completedCapture) {
    const firstCaptureStatus = String(captures[0]?.status || '').toUpperCase();
    return {
      ok: false,
      paypalStatus: firstCaptureStatus || orderStatus,
      error: `PayPal funds capture is not finalized (capture status: ${firstCaptureStatus || 'MISSING'}).`,
    };
  }

  const rawValue = completedCapture.amount?.value ?? unit?.amount?.value;
  const capturedAmount = Number(rawValue);
  if (!Number.isFinite(capturedAmount) || capturedAmount <= 0) {
    return {
      ok: false,
      paypalStatus: 'INVALID_AMOUNT',
      error: 'PayPal capture amount must be greater than $0.00 USD.',
    };
  }

  if (
    typeof expectedMinAmountUsd === 'number' &&
    Number.isFinite(expectedMinAmountUsd) &&
    expectedMinAmountUsd > 0 &&
    capturedAmount + 0.02 < expectedMinAmountUsd
  ) {
    return {
      ok: false,
      paypalStatus: 'AMOUNT_MISMATCH',
      error: `Captured PayPal amount ($${capturedAmount.toFixed(2)}) is below the required total ($${expectedMinAmountUsd.toFixed(2)}).`,
    };
  }

  const currency = String(
    completedCapture.amount?.currency_code || unit?.amount?.currency_code || 'USD'
  ).toUpperCase();

  const given = data.payer?.name?.given_name || '';
  const surname = data.payer?.name?.surname || '';
  const payerName = `${given} ${surname}`.trim();

  return {
    ok: true,
    orderId: String(data.id || ''),
    captureId: String(completedCapture.id || data.id || ''),
    capturedAmount: Math.round(capturedAmount * 100) / 100,
    currency,
    payerEmail: typeof data.payer?.email_address === 'string' ? data.payer.email_address.trim() : '',
    payerName,
    status: 'COMPLETED',
  };
}
