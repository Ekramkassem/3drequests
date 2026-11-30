import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signDownloadToken,
  verifyDownloadToken,
  validateCompletedPayPalCapture,
} from './paymentVerification.ts';

test('signDownloadToken and verifyDownloadToken verify genuine order+slug pairs and reject tampering', () => {
  const secret = 'studio-hmac-test-secret-key-2026';
  const token = signDownloadToken('9AB12345CD678901E', 'chrono-mecha-helm', secret);
  assert.ok(token.length > 20);
  assert.equal(verifyDownloadToken(token, '9AB12345CD678901E', 'chrono-mecha-helm', secret), true);
  assert.equal(verifyDownloadToken(token, '9AB12345CD678901E', 'different-product', secret), false);
  assert.equal(verifyDownloadToken(token, 'FAKEORDER999', 'chrono-mecha-helm', secret), false);
  assert.equal(verifyDownloadToken('tampered-token', '9AB12345CD678901E', 'chrono-mecha-helm', secret), false);
});

test('validateCompletedPayPalCapture accepts strictly COMPLETED orders with positive captured funds', () => {
  const result = validateCompletedPayPalCapture(
    {
      id: '7XY9876543210ABC',
      status: 'COMPLETED',
      payer: {
        email_address: 'buyer@example.com',
        name: { given_name: 'Nadia', surname: 'Kamel' },
      },
      purchase_units: [
        {
          amount: { value: '89.00', currency_code: 'USD' },
          payments: {
            captures: [
              {
                id: 'CAP-REAL-112233',
                status: 'COMPLETED',
                amount: { value: '89.00', currency_code: 'USD' },
              },
            ],
          },
        },
      ],
    },
    89
  );
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.captureId, 'CAP-REAL-112233');
    assert.equal(result.capturedAmount, 89);
    assert.equal(result.payerEmail, 'buyer@example.com');
    assert.equal(result.payerName, 'Nadia Kamel');
  }
});

test('validateCompletedPayPalCapture rejects CREATED, APPROVED, PENDING, or underpaid captures', () => {
  const approvedOnly = validateCompletedPayPalCapture({
    id: 'ORD-1',
    status: 'APPROVED',
    purchase_units: [{ payments: { captures: [] } }],
  });
  assert.equal(approvedOnly.ok, false);

  const pendingCapture = validateCompletedPayPalCapture({
    id: 'ORD-2',
    status: 'COMPLETED',
    purchase_units: [
      {
        payments: {
          captures: [{ id: 'CAP-P', status: 'PENDING', amount: { value: '89.00' } }],
        },
      },
    ],
  });
  assert.equal(pendingCapture.ok, false);

  const underpaid = validateCompletedPayPalCapture(
    {
      id: 'ORD-3',
      status: 'COMPLETED',
      purchase_units: [
        {
          payments: {
            captures: [{ id: 'CAP-U', status: 'COMPLETED', amount: { value: '1.00' } }],
          },
        },
      ],
    },
    89
  );
  assert.equal(underpaid.ok, false);
});
