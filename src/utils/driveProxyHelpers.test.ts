import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDriveConfirmDownloadUrl,
  extractPayPalApprovalUrl,
  sanitizeSafeReturnOrigin,
} from './driveProxyHelpers.ts';

test('extractDriveConfirmDownloadUrl parses virus-scan form inputs cleanly', () => {
  const sampleHtml = `
    <html><body>
      <form id="download-form" action="https://drive.usercontent.google.com/download" method="get">
        <input type="hidden" name="id" value="1AbCdEfGhIjKlMnOpQrStUvWxYz">
        <input type="hidden" name="export" value="download">
        <input type="hidden" name="confirm" value="t">
        <input type="hidden" name="uuid" value="a1b2c3d4-e5f6-7890">
      </form>
    </body></html>
  `;
  const resolved = extractDriveConfirmDownloadUrl(sampleHtml, '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.ok(resolved);
  const parsed = new URL(resolved);
  assert.equal(parsed.hostname, 'drive.usercontent.google.com');
  assert.equal(parsed.searchParams.get('id'), '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(parsed.searchParams.get('confirm'), 't');
  assert.equal(parsed.searchParams.get('uuid'), 'a1b2c3d4-e5f6-7890');
});

test('extractDriveConfirmDownloadUrl rejects non-Google action hosts (SSRF defense)', () => {
  const maliciousHtml = `
    <form id="download-form" action="https://evil.example.com/steal" method="get">
      <input type="hidden" name="confirm" value="t">
    </form>
  `;
  const resolved = extractDriveConfirmDownloadUrl(maliciousHtml, '1AbCdEfGhIjKlMnOpQrStUvWxYz');
  assert.equal(resolved, null);
});

test('sanitizeSafeReturnOrigin rejects javascript/data schemes and normalizes origin', () => {
  assert.equal(
    sanitizeSafeReturnOrigin('https://ais-pre-example.europe-west2.run.app/foo?x=1#bar'),
    'https://ais-pre-example.europe-west2.run.app'
  );
  assert.equal(
    sanitizeSafeReturnOrigin('javascript:alert(1)', 'https://3drequests.com'),
    'https://3drequests.com'
  );
});

test('extractPayPalApprovalUrl selects HTTPS paypal.com approve or payer-action URL', () => {
  const url = extractPayPalApprovalUrl([
    { rel: 'self', href: 'https://api-m.paypal.com/v2/checkout/orders/123' },
    { rel: 'approve', href: 'https://www.paypal.com/checkoutnow?token=ORDER123' },
    { rel: 'evil', href: 'https://notpaypal.com/checkoutnow?token=ORDER123' },
  ]);
  assert.equal(url, 'https://www.paypal.com/checkoutnow?token=ORDER123');
  assert.equal(
    extractPayPalApprovalUrl([{ rel: 'approve', href: 'https://phish-paypal-fake.com/pay' }]),
    null
  );
});
