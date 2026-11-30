import type { ClientRequestRecord, ProductOrderReceipt } from '../types.ts';

export const DEFAULT_REQUEST_RECIPIENT_EMAIL = 'yosiffathy2012@gmail.com';

export const GMAIL_SCOPES: string[] = [
  'https://mail.google.com/',
  'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
  'https://www.googleapis.com/auth/gmail.addons.current.message.action',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.insert',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.metadata',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.settings.sharing',
];

export const CLIENT_REQUEST_LIMITS = {
  ID_MAX: 96,
  REF_MAX: 32,
  SECTOR_ID_MAX: 64,
  SECTOR_LABEL_MAX: 80,
  PROJECT_TYPE_MAX: 120,
  EXECUTION_TIER_MAX: 80,
  ADDONS_MAX_ITEMS: 20,
  ADDON_MAX_LEN: 120,
  BUDGET_MAX: 120,
  TIMELINE_MAX: 120,
  DESC_MAX: 4000,
  FILE_NAME_MAX: 240,
  FILE_DATA_URL_MAX: 260000,
  NAME_MAX: 120,
  EMAIL_MAX: 160,
  COMPANY_MAX: 160,
  CHANNEL_MAX: 180,
  GMAIL_ID_MAX: 128,
  EMAIL_ERROR_MAX: 400,
} as const;

const VALID_IMAGE_DATA_URL_REGEX =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function sanitizeImageAttachmentDataUrl(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > CLIENT_REQUEST_LIMITS.FILE_DATA_URL_MAX) return '';
  return VALID_IMAGE_DATA_URL_REGEX.test(trimmed) ? trimmed : '';
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeEmailHeader(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').trim();
}

export function encodeUtf8Base64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function encodeRfc2047Subject(subject: string): string {
  const clean = sanitizeEmailHeader(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function buildClientRequestId(refCode: string, timestampMs = Date.now()): string {
  const safeRef = refCode.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const id = `${safeRef}-${timestampMs}`.slice(0, CLIENT_REQUEST_LIMITS.ID_MAX);
  return /^[a-zA-Z0-9_-]+$/.test(id) ? id : `req-${timestampMs}`;
}

export function sanitizeClientRequestForFirestore(
  record: Omit<ClientRequestRecord, 'status' | 'emailStatus' | 'createdAtMs'>,
  recipientEmail = DEFAULT_REQUEST_RECIPIENT_EMAIL
) {
  const addons = Array.isArray(record.addons)
    ? record.addons
        .map((a) => clampString(a, CLIENT_REQUEST_LIMITS.ADDON_MAX_LEN))
        .filter(Boolean)
        .slice(0, CLIENT_REQUEST_LIMITS.ADDONS_MAX_ITEMS)
    : [];

  const cleanDataUrl = sanitizeImageAttachmentDataUrl(record.fileAttachmentDataUrl);

  return {
    id: record.id.slice(0, CLIENT_REQUEST_LIMITS.ID_MAX),
    referenceCode: clampString(record.referenceCode, CLIENT_REQUEST_LIMITS.REF_MAX) || 'REQ-000000',
    source:
      record.source === 'request-modal'
        ? ('request-modal' as const)
        : ('contact-form' as const),
    sectorId: clampString(record.sectorId, CLIENT_REQUEST_LIMITS.SECTOR_ID_MAX) || 'product',
    sectorLabel: clampString(record.sectorLabel, CLIENT_REQUEST_LIMITS.SECTOR_LABEL_MAX) || 'Product Design',
    projectType: clampString(record.projectType, CLIENT_REQUEST_LIMITS.PROJECT_TYPE_MAX) || 'Product Design',
    executionTier: clampString(record.executionTier, CLIENT_REQUEST_LIMITS.EXECUTION_TIER_MAX),
    addons,
    budgetRange: clampString(record.budgetRange, CLIENT_REQUEST_LIMITS.BUDGET_MAX),
    desiredTimeline: clampString(record.desiredTimeline, CLIENT_REQUEST_LIMITS.TIMELINE_MAX),
    projectDescription: clampString(record.projectDescription, CLIENT_REQUEST_LIMITS.DESC_MAX),
    fileAttachmentName: clampString(record.fileAttachmentName, CLIENT_REQUEST_LIMITS.FILE_NAME_MAX),
    fileAttachmentDataUrl: cleanDataUrl,
    requiresNda: Boolean(record.requiresNda),
    name: clampString(record.name, CLIENT_REQUEST_LIMITS.NAME_MAX),
    email: clampString(record.email, CLIENT_REQUEST_LIMITS.EMAIL_MAX),
    company: clampString(record.company, CLIENT_REQUEST_LIMITS.COMPANY_MAX),
    preferredChannel: clampString(record.preferredChannel, CLIENT_REQUEST_LIMITS.CHANNEL_MAX),
    status: 'new' as const,
    emailStatus: 'pending' as const,
    emailedTo: clampString(recipientEmail, CLIENT_REQUEST_LIMITS.EMAIL_MAX) || DEFAULT_REQUEST_RECIPIENT_EMAIL,
  };
}

export interface FormattedClientRequestEmail {
  to: string;
  replyTo: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  rawMime: string;
  mailtoHref: string;
}

function parseDataUrlForMimeAttachment(
  dataUrl: string | undefined,
  rawName: string | undefined,
  referenceCode: string
): {
  mimeType: string;
  base64Payload: string;
  wrappedBase64: string;
  cleanFilename: string;
  contentId: string;
} | null {
  const safeUrl = sanitizeImageAttachmentDataUrl(dataUrl);
  if (!safeUrl) return null;

  const match = safeUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;

  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const base64Payload = match[2];
  const ext =
    mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';

  // Extract clean filename before " (120 KB · Image Reference)"
  const baseLabel = (rawName || `reference-${referenceCode}`)
    .split(' (')[0]
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.(png|jpe?g|webp|gif)$/i, '')
    .slice(0, 72) || `reference-${referenceCode}`;
  const cleanFilename = `${baseLabel}.${ext}`;

  // Wrap base64 at 76 characters per RFC 2045
  const chunks: string[] = [];
  for (let i = 0; i < base64Payload.length; i += 76) {
    chunks.push(base64Payload.slice(i, i + 76));
  }

  return {
    mimeType,
    base64Payload,
    wrappedBase64: chunks.join('\r\n'),
    cleanFilename,
    contentId: `refimg_${referenceCode.replace(/[^a-zA-Z0-9]/g, '')}@3drequests.studio`,
  };
}

export function formatClientRequestEmail(
  req: ClientRequestRecord,
  recipientEmail: string = DEFAULT_REQUEST_RECIPIENT_EMAIL
): FormattedClientRequestEmail {
  const to = sanitizeEmailHeader(recipientEmail || req.emailedTo || DEFAULT_REQUEST_RECIPIENT_EMAIL);
  const replyTo = sanitizeEmailHeader(req.email || '');
  const sector = sanitizeEmailHeader(req.sectorLabel || req.projectType || 'Custom 3D');
  const clientName = sanitizeEmailHeader(req.name || 'Client');
  const sourceLabel =
    req.source === 'request-modal' ? '5-Step Design Configurator' : 'Contact Briefing Form';

  const subject = `[3D Requests · ${req.referenceCode}] ${sector} Brief from ${clientName}`;

  const addonsList = req.addons && req.addons.length > 0 ? req.addons.join(', ') : 'Core Sprint Only';
  const submittedAt = new Date(req.createdAtMs || Date.now()).toUTCString();
  const parsedImageAttachment = parseDataUrlForMimeAttachment(
    req.fileAttachmentDataUrl,
    req.fileAttachmentName,
    req.referenceCode
  );

  const textLines = [
    `3D REQUESTS STUDIO — NEW CLIENT REQUEST (${req.referenceCode})`,
    `============================================================`,
    `Source:            ${sourceLabel}`,
    `Portfolio Sector:  ${req.sectorLabel} (${req.sectorId})`,
    `Project Type:      ${req.projectType}`,
    req.executionTier ? `Scope Tier:        ${req.executionTier}` : null,
    `Power-Up Add-Ons:  ${addonsList}`,
    `Estimated Budget:  ${req.budgetRange || 'Not specified'}`,
    `Desired Timeline:  ${req.desiredTimeline || 'Not specified'}`,
    `Mutual NDA:        ${req.requiresNda ? 'Requested prior to file inspection' : 'Not requested'}`,
    req.fileAttachmentName
      ? `Attachment:        ${req.fileAttachmentName}${
          parsedImageAttachment ? ` [Attached as ${parsedImageAttachment.cleanFilename} & saved to Firestore DB]` : ''
        }`
      : null,
    ``,
    `CLIENT CONTACT DETAILS`,
    `----------------------`,
    `Name:              ${req.name}`,
    `Email:             ${req.email}`,
    req.company ? `Studio / Brand:    ${req.company}` : null,
    req.preferredChannel ? `Preferred Channel: ${req.preferredChannel}` : null,
    `Submitted At:      ${submittedAt}`,
    ``,
    `PROJECT NARRATIVE & REQUIREMENTS`,
    `--------------------------------`,
    req.projectDescription,
    ``,
    `--`,
    `Dispatched via 3D Requests Studio Gmail Integration`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const safeRef = escapeHtml(req.referenceCode);
  const safeSource = escapeHtml(sourceLabel);
  const safeSector = escapeHtml(req.sectorLabel || req.projectType);
  const safeProjectType = escapeHtml(req.projectType);
  const safeTier = escapeHtml(req.executionTier || 'Standard Studio Brief');
  const safeAddons =
    req.addons && req.addons.length > 0
      ? req.addons
          .map(
            (a) =>
              `<span style="display:inline-block;margin:2px 6px 2px 0;padding:4px 10px;border-radius:6px;background:#1d1b1d;border:1px solid #322e30;color:#fcfcfc;font-size:12px;">${escapeHtml(a)}</span>`
          )
          .join('')
      : '<span style="color:#8e8d8d;">Core sprint deliverables</span>';
  const safeBudget = escapeHtml(req.budgetRange || 'Custom / Flexible');
  const safeTimeline = escapeHtml(req.desiredTimeline || 'Standard');
  const safeName = escapeHtml(req.name);
  const safeEmail = escapeHtml(req.email);
  const safeCompany = escapeHtml(req.company || 'Independent / Not specified');
  const safeChannel = escapeHtml(req.preferredChannel || 'Direct Email');
  const safeFile = escapeHtml(req.fileAttachmentName || 'None attached');
  const safeNarrative = escapeHtml(req.projectDescription).replace(/\n/g, '<br />');
  const safeNda = req.requiresNda ? 'Mutual NDA Requested' : 'Standard Confidentiality';
  const safeTimestamp = escapeHtml(submittedAt);

  const inlineImageHtml = parsedImageAttachment
    ? `<div style="margin-top:20px;padding:16px;background:#0b0b0d;border:1px solid #242224;border-radius:10px;">
         <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#22d3ee;font-weight:700;margin-bottom:10px;">
           Uploaded Reference Image (${escapeHtml(parsedImageAttachment.cleanFilename)})
         </div>
         <img src="cid:${parsedImageAttachment.contentId}" alt="${escapeHtml(parsedImageAttachment.cleanFilename)}" style="max-width:100%;height:auto;border-radius:8px;border:1px solid #282628;display:block;" />
       </div>`
    : '';

  const htmlBody = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#08080a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#fcfcfc;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;margin:0 auto;background-color:#111013;border:1px solid #282628;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:linear-gradient(135deg,#1b1012 0%,#100f12 65%);border-bottom:1px solid #282628;">
          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#fe1e34;font-weight:700;margin-bottom:8px;">
            3D REQUESTS STUDIO &middot; ${safeRef}
          </div>
          <h1 style="margin:0;font-size:24px;line-height:1.25;font-weight:800;color:#fcfcfc;">
            New Client Brief: ${safeSector}
          </h1>
          <p style="margin:8px 0 0;font-size:13px;color:#b5b2b2;">
            Submitted via ${safeSource} &middot; ${safeTimestamp}
          </p>
        </td>
      </tr>

      <tr>
        <td style="padding:24px 32px;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;background:#0b0b0d;border:1px solid #242224;border-radius:12px;">
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;width:36%;">Client</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;font-weight:700;color:#fcfcfc;">${safeName}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Reply Email</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;"><a href="mailto:${safeEmail}" style="color:#fe1e34;text-decoration:none;font-weight:600;">${safeEmail}</a></td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Chosen Sector</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;color:#fcfcfc;font-weight:600;">${safeSector} <span style="color:#737373;font-size:12px;">(${safeProjectType})</span></td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Studio / Brand</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;color:#d4d2d2;">${safeCompany}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Estimated Budget</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;font-weight:700;color:#fe1e34;">${safeBudget}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Target Timeline</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;color:#fcfcfc;">${safeTimeline}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Scope Tier</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;color:#d4d2d2;">${safeTier}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Preferred Channel</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;color:#d4d2d2;">${safeChannel}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Attachment</td>
              <td style="padding:12px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;color:#d4d2d2;">${safeFile}</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">NDA Protection</td>
              <td style="padding:12px 16px;font-size:13px;color:#d4d2d2;">${safeNda}</td>
            </tr>
          </table>

          <div style="margin-top:20px;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#8e8d8d;margin-bottom:8px;">Equipped Power-Ups</div>
            <div>${safeAddons}</div>
          </div>

          <div style="margin-top:20px;padding:18px 20px;background:#0b0b0d;border:1px solid #242224;border-left:3px solid #fe1e34;border-radius:10px;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#fe1e34;font-weight:700;margin-bottom:8px;">Project Narrative &amp; Requirements</div>
            <div style="font-size:14px;line-height:1.65;color:#e7e4ee;">${safeNarrative}</div>
          </div>

          ${inlineImageHtml}

          <div style="margin-top:24px;text-align:left;">
            <a href="mailto:${safeEmail}?subject=${encodeURIComponent(`Re: ${subject}`)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#fe1e34;color:#ffffff;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;text-decoration:none;">
              Reply to ${safeName}
            </a>
          </div>
        </td>
      </tr>

      <tr>
        <td style="padding:16px 32px;background:#0a0a0c;border-top:1px solid #201e20;font-size:11px;color:#6f6c6c;">
          3D Requests Studio &middot; Automated Client Brief Dispatch &middot; Delivered via Gmail API
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const altBoundary = `=_3dr_alt_${req.referenceCode.replace(/[^a-zA-Z0-9]/g, '')}_${Date.now()}`;
  let rawMime: string;

  if (parsedImageAttachment) {
    const mixedBoundary = `=_3dr_mix_${req.referenceCode.replace(/[^a-zA-Z0-9]/g, '')}_${Date.now()}`;
    rawMime = [
      `To: ${to}`,
      replyTo ? `Reply-To: ${replyTo}` : null,
      `Subject: ${encodeRfc2047Subject(subject)}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
      '',
      `--${mixedBoundary}`,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      textLines,
      '',
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      htmlBody,
      '',
      `--${altBoundary}--`,
      '',
      `--${mixedBoundary}`,
      `Content-Type: ${parsedImageAttachment.mimeType}; name="${parsedImageAttachment.cleanFilename}"`,
      'Content-Transfer-Encoding: base64',
      `Content-ID: <${parsedImageAttachment.contentId}>`,
      `Content-Disposition: attachment; filename="${parsedImageAttachment.cleanFilename}"`,
      '',
      parsedImageAttachment.wrappedBase64,
      '',
      `--${mixedBoundary}--`,
    ]
      .filter((line): line is string => line !== null)
      .join('\r\n');
  } else {
    rawMime = [
      `To: ${to}`,
      replyTo ? `Reply-To: ${replyTo}` : null,
      `Subject: ${encodeRfc2047Subject(subject)}`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      textLines,
      '',
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: 8bit',
      '',
      htmlBody,
      '',
      `--${altBoundary}--`,
    ]
      .filter((line): line is string => line !== null)
      .join('\r\n');
  }

  const mailtoHref = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(textLines)}`;

  return {
    to,
    replyTo,
    subject,
    textBody: textLines,
    htmlBody,
    rawMime,
    mailtoHref,
  };
}

export async function fetchConnectedGmailProfile(
  accessToken: string
): Promise<{ emailAddress: string; messagesTotal?: number }> {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gmail profile check failed (${res.status}): ${errText.slice(0, 180)}`);
  }

  return res.json();
}

export async function sendGmailMessage(
  accessToken: string,
  payload: FormattedClientRequestEmail
): Promise<{ id: string; threadId?: string }> {
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      raw: encodeUtf8Base64Url(payload.rawMime),
    }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message =
      body?.error?.message || `Gmail send failed with HTTP ${res.status}.`;
    throw new Error(message);
  }

  return res.json();
}

export interface FormattedTransactionalEmail {
  to: string;
  replyTo: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}

export function formatClientConfirmationEmail(
  req: ClientRequestRecord,
  studioContactEmail = 'info@3drequests.com'
): FormattedTransactionalEmail {
  const to = sanitizeEmailHeader(req.email || '');
  const replyTo = sanitizeEmailHeader(studioContactEmail);
  const safeClientName = escapeHtml(req.name || 'Valued Client');
  const safeRef = escapeHtml(req.referenceCode || 'REQ-000000');
  const safeSector = escapeHtml(req.sectorLabel || req.projectType || 'Custom 3D Design');
  const safeProjectType = escapeHtml(req.projectType || req.sectorLabel || '3D Modeling');
  const safeBudget = escapeHtml(req.budgetRange || 'Custom Quote');
  const safeTimeline = escapeHtml(req.desiredTimeline || 'Standard Sprint');
  const safeStudioEmail = escapeHtml(studioContactEmail);
  const safeBriefSnippet = escapeHtml((req.projectDescription || '').slice(0, 600)).replace(
    /\n/g,
    '<br />'
  );

  const subject = `[3D Requests · ${req.referenceCode}] We Received Your Design Request (${sanitizeEmailHeader(
    req.sectorLabel || req.projectType || '3D Project'
  )})`;

  const textBody = [
    `Hello ${req.name || 'there'},`,
    ``,
    `Thank you for reaching out to 3D Requests Studio! We have received your project request and logged it under reference code ${req.referenceCode}.`,
    ``,
    `REQUEST SUMMARY`,
    `---------------`,
    `Reference Code:  ${req.referenceCode}`,
    `Service / Sector: ${req.sectorLabel || req.projectType}`,
    `Budget Range:    ${req.budgetRange || 'Custom'}`,
    `Timeline:        ${req.desiredTimeline || 'Standard'}`,
    req.requiresNda ? `NDA Protection:  Mutual NDA requested` : null,
    ``,
    `What happens next?`,
    `Our senior 3D engineering team is reviewing your brief and reference specifications. You will receive a direct response from ${studioContactEmail} with scope confirmation, milestone dates, and next steps.`,
    ``,
    `Best regards,`,
    `3D Requests Studio`,
    `${studioContactEmail} · https://3drequests.com`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  const htmlBody = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#08080a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#fcfcfc;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:620px;margin:0 auto;background-color:#111013;border:1px solid #282628;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:linear-gradient(135deg,#1b1012 0%,#100f12 70%);border-bottom:1px solid #282628;">
          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#fe1e34;font-weight:700;margin-bottom:8px;">
            3D REQUESTS STUDIO &middot; CONFIRMATION ${safeRef}
          </div>
          <h1 style="margin:0;font-size:24px;line-height:1.25;font-weight:800;color:#fcfcfc;">
            Your 3D Design Request Is Confirmed
          </h1>
          <p style="margin:10px 0 0;font-size:14px;line-height:1.6;color:#d4d2d8;">
            Hi ${safeClientName}, thank you for contacting us. Our studio engineers have received your brief and assigned tracking reference <strong style="color:#ffffff;">${safeRef}</strong>.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 32px;">
          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;background:#0b0b0d;border:1px solid #242224;border-radius:12px;">
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;width:36%;">Reference</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;font-weight:700;color:#22d3ee;">${safeRef}</td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Discipline</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;font-weight:600;color:#fcfcfc;">${safeSector} <span style="color:#7c798a;font-size:12px;">(${safeProjectType})</span></td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Budget Range</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;color:#fcfcfc;">${safeBudget}</td>
            </tr>
            <tr>
              <td style="padding:11px 16px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Target Timeline</td>
              <td style="padding:11px 16px;font-size:14px;color:#fcfcfc;">${safeTimeline}</td>
            </tr>
          </table>

          <div style="margin-top:18px;padding:16px 18px;background:#0b0b0d;border:1px solid #242224;border-left:3px solid #fe1e34;border-radius:10px;">
            <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.3px;color:#fe1e34;font-weight:700;margin-bottom:6px;">Summary Received</div>
            <div style="font-size:13px;line-height:1.6;color:#d4d2d8;">${safeBriefSnippet}</div>
          </div>

          <p style="margin:20px 0 0;font-size:13px;line-height:1.6;color:#b5b2c2;">
            We will review your specifications and respond directly from <a href="mailto:${safeStudioEmail}" style="color:#22d3ee;text-decoration:none;">${safeStudioEmail}</a>. You can reply directly to this email anytime with additional CAD files or reference imagery.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 32px;background:#0a0a0c;border-top:1px solid #201e20;font-size:11px;color:#7c798a;">
          3D Requests Studio &middot; ${safeStudioEmail} &middot; https://3drequests.com
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    to,
    replyTo,
    subject,
    textBody,
    htmlBody,
  };
}

export function formatBuyerInvoiceEmail(
  receipt: ProductOrderReceipt,
  downloadVaultUrl: string,
  studioContactEmail = 'info@3drequests.com'
): FormattedTransactionalEmail {
  const to = sanitizeEmailHeader(receipt.buyerEmail || '');
  const replyTo = sanitizeEmailHeader(studioContactEmail);
  const safeBuyerName = escapeHtml(receipt.buyerName || 'Valued Client');
  const safeProductName = escapeHtml(receipt.productName || '3D Studio Asset');
  const safeOrderId = escapeHtml(receipt.orderId);
  const safeCaptureId = escapeHtml(receipt.captureId || receipt.orderId);
  const safeMethod = escapeHtml(receipt.paymentMethod || 'PayPal Official Checkout');
  const safePaidDate = escapeHtml(new Date(receipt.paidAtMs || Date.now()).toUTCString());
  const safeStudioEmail = escapeHtml(studioContactEmail);

  let safeDownloadHref = 'https://3drequests.com';
  try {
    const parsed = new URL(downloadVaultUrl);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      safeDownloadHref = parsed.toString();
    }
  } catch {
    safeDownloadHref = 'https://3drequests.com';
  }
  const escapedHref = escapeHtml(safeDownloadHref);

  const subtotalStr = `$${(Number(receipt.subtotalUsd) || 0).toFixed(2)}`;
  const taxStr = `$${(Number(receipt.taxAmountUsd) || 0).toFixed(2)}`;
  const totalStr = `$${(Number(receipt.totalUsd) || 0).toFixed(2)} USD`;

  const subject = `[3D Requests · Invoice] ${sanitizeEmailHeader(
    receipt.productName
  )} (${sanitizeEmailHeader(receipt.orderId)})`;

  const textBody = [
    `3D REQUESTS STUDIO — OFFICIAL PAYMENT INVOICE & 3D DOWNLOAD VAULT`,
    `===================================================================`,
    `Thank you, ${receipt.buyerName || 'Valued Client'}! Your PayPal payment has been verified.`,
    ``,
    `INVOICE DETAILS`,
    `---------------`,
    `Product:          ${receipt.productName}`,
    `Order ID:         ${receipt.orderId}`,
    `PayPal Capture:   ${receipt.captureId}`,
    `Payment Method:   ${receipt.paymentMethod}`,
    `Date (UTC):       ${new Date(receipt.paidAtMs || Date.now()).toUTCString()}`,
    `Subtotal:         ${subtotalStr}`,
    `Tax / Fees:       ${taxStr}`,
    `Total Paid:       ${totalStr}`,
    ``,
    `INSTANT 3D DOWNLOAD VAULT LINK`,
    `------------------------------`,
    `${safeDownloadHref}`,
    ``,
    `Need help? Reply directly to ${studioContactEmail}.`,
    `3D Requests Studio · https://3drequests.com`,
  ].join('\n');

  const htmlBody = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#08080a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#fcfcfc;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:620px;margin:0 auto;background-color:#111013;border:1px solid #282628;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px;background:linear-gradient(135deg,#0f1d18 0%,#100f13 75%);border-bottom:1px solid #282628;">
          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#34d399;font-weight:700;margin-bottom:8px;">
            PAYMENT VERIFIED &middot; OFFICIAL INVOICE
          </div>
          <h1 style="margin:0;font-size:24px;line-height:1.25;font-weight:800;color:#fcfcfc;">
            Your 3D Model Is Unlocked
          </h1>
          <p style="margin:10px 0 0;font-size:14px;line-height:1.6;color:#d4d2d8;">
            Thank you, ${safeBuyerName}. PayPal confirmed your payment for <strong style="color:#ffffff;">${safeProductName}</strong>. Use the verified link below anytime to download your 3D files.
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:24px 32px;">
          <div style="margin-bottom:22px;text-align:center;">
            <a href="${escapedHref}" style="display:inline-block;padding:14px 28px;border-radius:10px;background:#fe1e34;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;">
              Open 3D Download Vault &rarr;
            </a>
          </div>

          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;background:#0b0b0d;border:1px solid #242224;border-radius:12px;">
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;width:38%;">Product</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:14px;font-weight:700;color:#fcfcfc;">${safeProductName}</td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Order ID</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;font-family:monospace;color:#22d3ee;">${safeOrderId}</td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">PayPal Capture ID</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;font-family:monospace;color:#d4d2d8;">${safeCaptureId}</td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Payment Method</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;color:#d4d2d8;">${safeMethod}</td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Paid At (UTC)</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:12px;color:#b5b2c2;">${safePaidDate}</td>
            </tr>
            <tr>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Subtotal &amp; Tax</td>
              <td style="padding:11px 16px;border-bottom:1px solid #1e1c1e;font-size:13px;color:#d4d2d8;">${subtotalStr} + ${taxStr} tax</td>
            </tr>
            <tr>
              <td style="padding:12px 16px;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#8e8d8d;">Total Paid</td>
              <td style="padding:12px 16px;font-size:16px;font-weight:800;color:#34d399;">${totalStr}</td>
            </tr>
          </table>

          <p style="margin:18px 0 0;font-size:12px;line-height:1.6;color:#9b98a6;word-break:break-all;">
            Direct Vault URL: <a href="${escapedHref}" style="color:#22d3ee;text-decoration:none;">${escapedHref}</a>
          </p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 32px;background:#0a0a0c;border-top:1px solid #201e20;font-size:11px;color:#7c798a;">
          3D Requests Studio &middot; Support: ${safeStudioEmail} &middot; https://3drequests.com
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    to,
    replyTo,
    subject,
    textBody,
    htmlBody,
  };
}

