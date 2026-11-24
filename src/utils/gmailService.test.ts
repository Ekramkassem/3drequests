import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REQUEST_RECIPIENT_EMAIL,
  encodeUtf8Base64Url,
  escapeHtml,
  formatClientRequestEmail,
  sanitizeClientRequestForFirestore,
  sanitizeEmailHeader,
} from './gmailService.ts';
import type { ClientRequestRecord } from '../types.ts';

test('escapeHtml & sanitizeEmailHeader prevent XSS and CRLF header injection', () => {
  assert.equal(
    escapeHtml('<script>alert("xss")</script>'),
    '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
  );
  assert.equal(
    sanitizeEmailHeader("Alex\r\nBcc: evil@attacker.com"),
    'Alex Bcc: evil@attacker.com'
  );
});

test('formatClientRequestEmail produces clean multipart MIME targeted to yosiffathy2012@gmail.com', () => {
  const sample: ClientRequestRecord = {
    id: 'req-482190-1732294000',
    referenceCode: 'REQ-482190',
    source: 'contact-form',
    sectorId: 'industrial',
    sectorLabel: 'Industrial CAD',
    projectType: 'Industrial CAD',
    executionTier: 'Studio Benchmark',
    addons: ['Native SolidWorks / Parametric STEP Master'],
    budgetRange: '$12,000 – $25,000',
    desiredTimeline: 'Standard Sprint (2–3 Weeks)',
    projectDescription: 'Need a 6-axis robotic wrist enclosure <script>ignored</script> with STEP CAD.',
    fileAttachmentName: 'wrist_assembly_v2.step',
    requiresNda: true,
    name: 'Elena Rostova',
    email: 'elena@apexlabs.io',
    company: 'Apex Hardware Labs',
    preferredChannel: 'WhatsApp +41 79 000 0000',
    status: 'new',
    emailStatus: 'pending',
    emailedTo: DEFAULT_REQUEST_RECIPIENT_EMAIL,
    createdAtMs: Date.UTC(2026, 10, 22, 17, 0, 0),
  };

  const formatted = formatClientRequestEmail(sample);
  assert.equal(formatted.to, 'yosiffathy2012@gmail.com');
  assert.equal(formatted.replyTo, 'elena@apexlabs.io');
  assert.ok(formatted.subject.includes('Industrial CAD'));
  assert.ok(formatted.subject.includes('REQ-482190'));
  assert.ok(formatted.htmlBody.includes('&lt;script&gt;ignored&lt;/script&gt;'));
  assert.ok(!formatted.htmlBody.includes('<script>ignored</script>'));
  assert.ok(formatted.rawMime.includes('multipart/alternative'));
  assert.ok(formatted.mailtoHref.startsWith('mailto:yosiffathy2012%40gmail.com'));

  const b64url = encodeUtf8Base64Url(formatted.rawMime);
  assert.ok(!b64url.includes('+'));
  assert.ok(!b64url.includes('/'));
  assert.ok(!b64url.includes('='));
});

test('sanitizeClientRequestForFirestore bounds fields and forces safe initial statuses', () => {
  const sanitized = sanitizeClientRequestForFirestore({
    id: 'req-123-456',
    referenceCode: 'REQ-123',
    source: 'request-modal',
    sectorId: 'product',
    sectorLabel: 'Product Design',
    projectType: 'Product Design',
    executionTier: 'Maker Sprint',
    addons: Array(30).fill('Addon').map((x, i) => `${x} ${i}`),
    budgetRange: '$300 – $600',
    desiredTimeline: 'Rush Sprint',
    projectDescription: 'A'.repeat(5000),
    fileAttachmentName: 'model.stl',
    requiresNda: true,
    name: 'Yousef',
    email: 'client@example.com',
    company: 'Studio X',
    preferredChannel: 'Discord',
    emailedTo: DEFAULT_REQUEST_RECIPIENT_EMAIL,
  });

  assert.equal(sanitized.status, 'new');
  assert.equal(sanitized.emailStatus, 'pending');
  assert.equal(sanitized.addons.length, 20);
  assert.equal(sanitized.projectDescription.length, 4000);
});
