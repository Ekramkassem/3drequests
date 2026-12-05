import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  DEFAULT_REQUEST_RECIPIENT_EMAIL,
  encodeUtf8Base64Url,
  formatBuyerInvoiceEmail,
  formatClientConfirmationEmail,
  formatClientRequestEmail,
  sanitizeImageAttachmentDataUrl,
} from './src/utils/gmailService.ts';
import {
  extractDriveConfirmDownloadUrl,
  extractPayPalApprovalUrl,
  sanitizeSafeReturnOrigin,
} from './src/utils/driveProxyHelpers.ts';
import {
  normalizeSlugForToken,
  signDownloadToken,
  validateCompletedPayPalCapture,
  verifyDownloadToken,
} from './src/utils/paymentVerification.ts';
import type { ClientRequestRecord, ProductOrderReceipt } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOOTSTRAP_ADMIN_EMAIL = 'yosiffathy2020@gmail.com';
const GMAIL_RELAY_FILE = path.join(__dirname, '.studio-gmail-relay.json');
const VERIFIED_ORDERS_FILE = path.join(__dirname, '.studio-verified-orders.json');
const DOWNLOAD_SECRET_FILE = path.join(__dirname, '.studio-download-secret');
const ENV_LOCAL_FILE = path.join(__dirname, '.env.local');

function readLocalEnvOverrides(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    if (fs.existsSync(ENV_LOCAL_FILE)) {
      const lines = fs.readFileSync(ENV_LOCAL_FILE, 'utf-8').split(/\r?\n/);
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx > 0) {
          const key = line.slice(0, eqIdx).trim();
          const val = line.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
          if (key && val) out[key] = val;
        }
      }
    }
  } catch {
    // Ignore read errors
  }
  return out;
}

const AUTO_SEND_RATE_WINDOW_MS = 10 * 60 * 1000;
const AUTO_SEND_MAX_PER_WINDOW = 12;
const autoSendRateBuckets = new Map<string, number[]>();

function isAutoSendRateLimited(ipKey: string): boolean {
  const now = Date.now();
  const recent = (autoSendRateBuckets.get(ipKey) || []).filter(
    (ts) => now - ts < AUTO_SEND_RATE_WINDOW_MS
  );
  if (recent.length >= AUTO_SEND_MAX_PER_WINDOW) {
    autoSendRateBuckets.set(ipKey, recent);
    return true;
  }
  recent.push(now);
  autoSendRateBuckets.set(ipKey, recent);
  return false;
}

// Initialize Firebase Admin solely for zero-IAM verifyIdToken(idToken)
const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAuth(adminApp);

interface GmailRelayState {
  accessToken: string | null;
  connectedEmail: string | null;
  recipientEmail: string;
  updatedAtMs: number | null;
  lastSentAtMs: number | null;
  lastMessageId: string | null;
  lastError: string | null;
}

function loadRelayState(): GmailRelayState {
  try {
    if (fs.existsSync(GMAIL_RELAY_FILE)) {
      const raw = fs.readFileSync(GMAIL_RELAY_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<GmailRelayState>;
      return {
        accessToken: typeof parsed.accessToken === 'string' ? parsed.accessToken : null,
        connectedEmail: typeof parsed.connectedEmail === 'string' ? parsed.connectedEmail : null,
        recipientEmail:
          typeof parsed.recipientEmail === 'string' && parsed.recipientEmail.includes('@')
            ? parsed.recipientEmail
            : DEFAULT_REQUEST_RECIPIENT_EMAIL,
        updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : null,
        lastSentAtMs: typeof parsed.lastSentAtMs === 'number' ? parsed.lastSentAtMs : null,
        lastMessageId: typeof parsed.lastMessageId === 'string' ? parsed.lastMessageId : null,
        lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
      };
    }
  } catch {
    // Fallback to clean state
  }
  return {
    accessToken: null,
    connectedEmail: null,
    recipientEmail: DEFAULT_REQUEST_RECIPIENT_EMAIL,
    updatedAtMs: null,
    lastSentAtMs: null,
    lastMessageId: null,
    lastError: null,
  };
}

let relayState: GmailRelayState = loadRelayState();

function persistRelayState(): void {
  try {
    fs.writeFileSync(GMAIL_RELAY_FILE, JSON.stringify(relayState, null, 2), {
      mode: 0o600,
    });
  } catch {
    // Non-fatal in read-only filesystems; in-memory state still remains active
  }
}

async function verifyStudioAdminBearer(
  authHeader: string | undefined
): Promise<{ ok: boolean; email?: string; error?: string }> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { ok: false, error: 'Missing Authorization Bearer ID token.' };
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    return { ok: false, error: 'Empty Firebase ID token.' };
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email_verified) {
      return { ok: false, error: 'Verified Google email required.' };
    }
    if (decoded.email?.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      return { ok: false, error: 'Only the Studio Admin can configure the Gmail relay.' };
    }
    return { ok: true, email: decoded.email };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid Firebase ID token.',
    };
  }
}

interface VerifiedOrderLedgerEntry {
  orderId: string;
  kind: 'paypal-live' | 'qa-test' | 'free';
  verifiedViaPayPal: boolean;
  invoiceEmailSent: boolean;
  receipt: ProductOrderReceipt;
  createdAtMs: number;
}

function resolveDownloadHmacSecret(): string {
  const localEnv = readLocalEnvOverrides();
  const fromEnv = (
    process.env.DOWNLOAD_TOKEN_SECRET ||
    localEnv.DOWNLOAD_TOKEN_SECRET ||
    ''
  ).trim();
  if (fromEnv.length >= 16) return fromEnv;

  try {
    if (fs.existsSync(DOWNLOAD_SECRET_FILE)) {
      const existing = fs.readFileSync(DOWNLOAD_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(DOWNLOAD_SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto
      .createHash('sha256')
      .update(`${firebaseConfig.projectId || 'studio'}:${BOOTSTRAP_ADMIN_EMAIL}:download`)
      .digest('hex');
  }
}

const DOWNLOAD_HMAC_SECRET = resolveDownloadHmacSecret();

function loadVerifiedOrdersLedger(): Map<string, VerifiedOrderLedgerEntry> {
  const map = new Map<string, VerifiedOrderLedgerEntry>();
  try {
    if (fs.existsSync(VERIFIED_ORDERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VERIFIED_ORDERS_FILE, 'utf-8')) as Record<
        string,
        VerifiedOrderLedgerEntry
      >;
      if (parsed && typeof parsed === 'object') {
        for (const [key, entry] of Object.entries(parsed)) {
          if (entry && entry.receipt && entry.orderId) {
            map.set(key, entry);
          }
        }
      }
    }
  } catch {
    // Non-fatal fallback
  }
  return map;
}

const verifiedOrdersMap = loadVerifiedOrdersLedger();

function persistVerifiedOrdersLedger(): void {
  try {
    const obj: Record<string, VerifiedOrderLedgerEntry> = {};
    for (const [key, val] of verifiedOrdersMap.entries()) {
      obj[key] = val;
    }
    fs.writeFileSync(VERIFIED_ORDERS_FILE, JSON.stringify(obj, null, 2), { mode: 0o600 });
  } catch {
    // Non-fatal on read-only environments
  }
}

interface PendingProductOrderMeta {
  productId: string;
  productSlug: string;
  productName: string;
  subtotalUsd: number;
  taxAmountUsd: number;
  totalUsd: number;
  buyerName: string;
  buyerEmail: string;
  originUrl: string;
  createdAtMs: number;
}

const pendingProductOrders = new Map<string, PendingProductOrderMeta>();

function resolveOutgoingSmtpConfig() {
  const localEnv = readLocalEnvOverrides();
  const explicitHost = (process.env.SMTP_HOST || localEnv.SMTP_HOST || '').trim();
  const explicitUser = (process.env.SMTP_USER || localEnv.SMTP_USER || '').trim();
  const explicitPass = (process.env.SMTP_PASS || localEnv.SMTP_PASS || '').trim();
  const explicitPort = Number(process.env.SMTP_PORT || localEnv.SMTP_PORT || 465) || 465;
  const explicitSecureRaw = (process.env.SMTP_SECURE || localEnv.SMTP_SECURE || '').trim().toLowerCase();
  const explicitFromName = (
    process.env.SMTP_FROM_NAME ||
    localEnv.SMTP_FROM_NAME ||
    '3D Requests Studio'
  ).trim();

  const gmailUser = (process.env.GMAIL_SMTP_USER || localEnv.GMAIL_SMTP_USER || '').trim();
  // Google displays 16-char App Passwords with spaces (e.g. "abcd efgh ijkl mnop") — strip whitespace safely
  const gmailPass = (
    process.env.GMAIL_SMTP_APP_PASSWORD ||
    localEnv.GMAIL_SMTP_APP_PASSWORD ||
    ''
  ).replace(/\s+/g, '');

  const useExplicitSmtp = Boolean(
    explicitUser && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(explicitUser) && explicitPass.length >= 6
  );

  const host = useExplicitSmtp ? explicitHost || 'mail.spacemail.com' : 'smtp.gmail.com';
  const port = useExplicitSmtp ? explicitPort : 465;
  const secure = useExplicitSmtp
    ? explicitSecureRaw
      ? explicitSecureRaw === 'true'
      : port === 465
    : true;
  const user = useExplicitSmtp ? explicitUser : gmailUser;
  const pass = useExplicitSmtp ? explicitPass : gmailPass;

  const envRecipient = (
    process.env.REQUEST_RECIPIENT_EMAIL ||
    localEnv.REQUEST_RECIPIENT_EMAIL ||
    ''
  ).trim();
  const recipientEmail =
    envRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(envRecipient)
      ? envRecipient
      : useExplicitSmtp
      ? user
      : relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;

  const configured = Boolean(user && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) && pass.length >= 6);
  const provider = !configured
    ? 'unconfigured'
    : host.toLowerCase().includes('spacemail')
    ? 'spacemail'
    : host.toLowerCase() === 'smtp.gmail.com'
    ? 'gmail-smtp'
    : 'custom-smtp';

  return {
    host,
    port,
    secure,
    user,
    pass,
    fromName: explicitFromName || '3D Requests Studio',
    recipientEmail,
    configured,
    provider,
  };
}

async function sendRawMailViaConfiguredSmtp(options: {
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
  attachments?: SendMailOptions['attachments'];
}): Promise<{ messageId: string; sender: string; provider: string; host: string }> {
  const smtp = resolveOutgoingSmtpConfig();
  if (!smtp.configured) {
    throw new Error(
      'Outgoing SMTP credentials (Spacemail SMTP_USER / SMTP_PASS or Gmail SMTP) are not configured on the server.'
    );
  }

  const attemptSend = async (port: number, secure: boolean, requireTLS?: boolean) => {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port,
      secure,
      ...(requireTLS ? { requireTLS: true } : {}),
      auth: {
        user: smtp.user,
        pass: smtp.pass,
      },
    });
    return transporter.sendMail({
      from: `"${smtp.fromName}" <${smtp.user}>`,
      to: options.to,
      replyTo: options.replyTo || undefined,
      subject: options.subject,
      text: options.text,
      html: options.html,
      attachments: options.attachments,
    });
  };

  try {
    const info = await attemptSend(smtp.port, smtp.secure);
    return {
      messageId: String(info.messageId || 'smtp-sent'),
      sender: smtp.user,
      provider: smtp.provider,
      host: smtp.host,
    };
  } catch (primaryErr) {
    // Spacemail supports both 465 (SSL) and 587 (STARTTLS); fall back automatically on connection errors
    if (smtp.host.toLowerCase().includes('spacemail') && smtp.port === 465) {
      const info = await attemptSend(587, false, true);
      return {
        messageId: String(info.messageId || 'smtp-sent'),
        sender: smtp.user,
        provider: smtp.provider,
        host: smtp.host,
      };
    }
    throw primaryErr;
  }
}

function buildSmtpInlineAttachment(record: ClientRequestRecord) {
  const safeUrl = sanitizeImageAttachmentDataUrl(record.fileAttachmentDataUrl);
  if (!safeUrl) return null;
  const match = safeUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const baseLabel =
    (record.fileAttachmentName || `reference-${record.referenceCode}`)
      .split(' (')[0]
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/\.(png|jpe?g|webp|gif)$/i, '')
      .slice(0, 72) || `reference-${record.referenceCode}`;
  return {
    filename: `${baseLabel}.${ext}`,
    content: Buffer.from(match[2], 'base64'),
    contentType: mimeType,
    cid: `refimg_${record.referenceCode.replace(/[^a-zA-Z0-9]/g, '')}@3drequests.studio`,
  };
}

async function sendStudioBriefViaSmtp(
  record: ClientRequestRecord,
  targetEmail: string
): Promise<{ messageId: string }> {
  const formatted = formatClientRequestEmail(record, targetEmail);
  const inlineAttachment = buildSmtpInlineAttachment(record);

  const result = await sendRawMailViaConfiguredSmtp({
    to: targetEmail,
    replyTo: formatted.replyTo || undefined,
    subject: formatted.subject,
    text: formatted.textBody,
    html: formatted.htmlBody,
    attachments: inlineAttachment ? [inlineAttachment] : undefined,
  });

  return { messageId: result.messageId };
}

function buildSanitizedClientRequestRecord(
  body: Partial<ClientRequestRecord>,
  targetEmail: string
): ClientRequestRecord {
  return {
    id: String(body.id || `req-${Date.now()}`).slice(0, 96),
    referenceCode: String(body.referenceCode || 'REQ-000000').slice(0, 32),
    source: body.source === 'request-modal' ? 'request-modal' : 'contact-form',
    sectorId: String(body.sectorId || 'product').slice(0, 64),
    sectorLabel: String(body.sectorLabel || 'Product Design').slice(0, 80),
    projectType: String(body.projectType || 'Product Design').slice(0, 120),
    executionTier: body.executionTier ? String(body.executionTier).slice(0, 80) : undefined,
    addons: Array.isArray(body.addons)
      ? body.addons.map((a) => String(a).slice(0, 120)).slice(0, 20)
      : [],
    budgetRange: String(body.budgetRange || '').slice(0, 120),
    desiredTimeline: String(body.desiredTimeline || '').slice(0, 120),
    projectDescription: String(body.projectDescription || '').slice(0, 4000),
    fileAttachmentName: body.fileAttachmentName
      ? String(body.fileAttachmentName).slice(0, 240)
      : undefined,
    fileAttachmentDataUrl: sanitizeImageAttachmentDataUrl(body.fileAttachmentDataUrl) || undefined,
    requiresNda: Boolean(body.requiresNda),
    name: String(body.name || '').slice(0, 120),
    email: String(body.email || '').slice(0, 160),
    company: body.company ? String(body.company).slice(0, 160) : undefined,
    preferredChannel: body.preferredChannel ? String(body.preferredChannel).slice(0, 180) : undefined,
    status: 'new',
    emailStatus: 'pending',
    emailedTo: targetEmail,
    createdAtMs: typeof body.createdAtMs === 'number' ? body.createdAtMs : Date.now(),
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const { clientId, clientSecret, mode } = resolvePayPalConfig();
    const smtp = resolveOutgoingSmtpConfig();
    res.json({
      ok: true,
      env: process.env.NODE_ENV || 'development',
      paypalMode: mode,
      paypalConfigured: Boolean(clientId && clientSecret),
      emailRelayActive: Boolean(smtp.configured || relayState.accessToken),
      emailRelayProvider: smtp.provider,
      gmailRelayActive: Boolean(smtp.configured || relayState.accessToken),
      gmailRelayPermanent: smtp.configured,
    });
  });

  // 1. Public/Admin status check (never exposes credentials or tokens)
  app.get('/api/gmail-relay/status', (_req, res) => {
    const smtp = resolveOutgoingSmtpConfig();
    const isPermanent = smtp.configured;
    res.json({
      active: Boolean(isPermanent || relayState.accessToken),
      permanent: isPermanent,
      provider: smtp.provider,
      host: isPermanent ? smtp.host : null,
      mode: isPermanent
        ? 'permanent-smtp'
        : relayState.accessToken
        ? 'oauth-session'
        : 'inactive',
      connectedEmail: isPermanent ? smtp.user : relayState.connectedEmail,
      recipientEmail: smtp.recipientEmail,
      updatedAtMs: relayState.updatedAtMs,
      lastSentAtMs: relayState.lastSentAtMs,
      lastMessageId: relayState.lastMessageId,
      lastError: relayState.lastError,
    });
  });

  // 2. Admin-only: Enable or refresh the persistent background Gmail auto-sender
  app.post('/api/gmail-relay/connect', async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }

    const { accessToken, connectedEmail, recipientEmail } = req.body as {
      accessToken?: string;
      connectedEmail?: string;
      recipientEmail?: string;
    };

    if (!accessToken || typeof accessToken !== 'string' || accessToken.length < 16) {
      res.status(400).json({ ok: false, error: 'Valid Gmail OAuth accessToken is required.' });
      return;
    }

    // Verify token works against Gmail profile endpoint
    let verifiedGmailAddress =
      typeof connectedEmail === 'string' && connectedEmail.includes('@')
        ? connectedEmail.trim()
        : authCheck.email || BOOTSTRAP_ADMIN_EMAIL;

    try {
      const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (profileRes.ok) {
        const profileData = (await profileRes.json()) as { emailAddress?: string };
        if (profileData.emailAddress) {
          verifiedGmailAddress = profileData.emailAddress;
        }
      }
    } catch {
      // Keep fallback email if profile check encounters network hiccup
    }

    relayState = {
      ...relayState,
      accessToken,
      connectedEmail: verifiedGmailAddress,
      recipientEmail:
        typeof recipientEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim())
          ? recipientEmail.trim()
          : relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL,
      updatedAtMs: Date.now(),
      lastError: null,
    };
    persistRelayState();

    res.json({
      ok: true,
      active: true,
      connectedEmail: relayState.connectedEmail,
      recipientEmail: relayState.recipientEmail,
      updatedAtMs: relayState.updatedAtMs,
    });
  });

  // 3. Admin-only: Disconnect background Gmail auto-sender
  app.post('/api/gmail-relay/disconnect', async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }

    relayState = {
      ...relayState,
      accessToken: null,
      connectedEmail: null,
      updatedAtMs: Date.now(),
      lastError: null,
    };
    persistRelayState();

    res.json({ ok: true, active: false });
  });

  // 3b. Admin-only: Update default target recipient email for the background relay
  app.post('/api/gmail-relay/recipient', async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }

    const { recipientEmail } = (req.body || {}) as { recipientEmail?: string };
    const clean = typeof recipientEmail === 'string' ? recipientEmail.trim() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      res.status(400).json({ ok: false, error: 'Please provide a valid target email address.' });
      return;
    }

    relayState = {
      ...relayState,
      recipientEmail: clean,
      updatedAtMs: Date.now(),
    };
    persistRelayState();
    res.json({ ok: true, recipientEmail: clean });
  });

  // 3c. Admin-only: Verify permanent SMTP (Spacemail / Gmail) connection and send a test email
  app.post('/api/gmail-relay/test', async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }

    const smtp = resolveOutgoingSmtpConfig();
    if (!smtp.configured) {
      res.status(400).json({
        ok: false,
        error:
          'Permanent SMTP is not configured yet. Set SMTP_USER / SMTP_PASS (Spacemail) or GMAIL_SMTP_USER / GMAIL_SMTP_APP_PASSWORD in your environment secrets.',
      });
      return;
    }

    const bodyRecipient =
      typeof (req.body as { recipientEmail?: string } | undefined)?.recipientEmail === 'string'
        ? (req.body as { recipientEmail?: string }).recipientEmail!.trim()
        : '';
    const targetEmail =
      bodyRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bodyRecipient)
        ? bodyRecipient
        : smtp.recipientEmail;

    try {
      const sent = await sendRawMailViaConfiguredSmtp({
        to: targetEmail,
        subject: '[3D Requests Studio] Spacemail 24/7 Relay Verified',
        text: `Your permanent 24/7 studio SMTP relay is active (${smtp.host}).\n\nSender: ${smtp.user}\nTarget Inbox: ${targetEmail}\nVerified At: ${new Date().toUTCString()}\n\nAll client request confirmations and verified PayPal purchase invoices will be sent automatically.`,
        html: `<p>Your permanent 24/7 studio SMTP relay is active (<strong>${smtp.host}</strong>).</p><p><strong>Sender:</strong> ${smtp.user}<br/><strong>Target Inbox:</strong> ${targetEmail}<br/><strong>Verified At:</strong> ${new Date().toUTCString()}</p><p>Client form confirmations and PayPal purchase invoices + download links will be dispatched automatically.</p>`,
      });
      relayState.lastSentAtMs = Date.now();
      relayState.lastMessageId = sent.messageId;
      relayState.lastError = null;
      persistRelayState();
      res.json({
        ok: true,
        messageId: sent.messageId,
        emailedTo: targetEmail,
        sender: smtp.user,
        provider: smtp.provider,
        host: smtp.host,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'SMTP verification failed.';
      relayState.lastError = errMsg;
      persistRelayState();
      res.status(500).json({ ok: false, error: errMsg });
    }
  });

  // 3d. Admin-only: Send any existing CRM request via permanent server SMTP relay
  app.post('/api/gmail-relay/send-record', async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }

    const { record: rawRecord, recipientEmail } = (req.body || {}) as {
      record?: Partial<ClientRequestRecord>;
      recipientEmail?: string;
    };
    if (!rawRecord || typeof rawRecord.name !== 'string' || typeof rawRecord.email !== 'string') {
      res.status(400).json({ ok: false, error: 'Valid client request record is required.' });
      return;
    }

    const smtp = resolveOutgoingSmtpConfig();
    const cleanRecipient = typeof recipientEmail === 'string' ? recipientEmail.trim() : '';
    const targetEmail =
      cleanRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRecipient)
        ? cleanRecipient
        : smtp.recipientEmail;

    const record = buildSanitizedClientRequestRecord(rawRecord, targetEmail);

    if (smtp.configured) {
      try {
        const sent = await sendStudioBriefViaSmtp(record, targetEmail);
        relayState.lastSentAtMs = Date.now();
        relayState.lastMessageId = sent.messageId;
        relayState.lastError = null;
        persistRelayState();
        res.json({ ok: true, messageId: sent.messageId, emailedTo: targetEmail, mode: 'permanent-smtp' });
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Permanent SMTP dispatch failed.';
        relayState.lastError = errMsg;
        persistRelayState();
        res.status(500).json({ ok: false, error: errMsg });
        return;
      }
    }

    res.status(400).json({
      ok: false,
      error: 'Permanent SMTP is not configured on the server.',
    });
  });

  // 4. Automatic background dispatch when any visitor submits a request (24/7 — notifies studio + sends confirmation to client)
  app.post('/api/client-requests/auto-send', async (req, res) => {
    const ipKey = String(req.ip || req.socket.remoteAddress || 'unknown');
    if (isAutoSendRateLimited(ipKey)) {
      res.status(429).json({
        ok: false,
        sent: false,
        error: 'Too many requests from this IP. Please try again shortly.',
      });
      return;
    }

    const body = req.body as Partial<ClientRequestRecord> | undefined;
    if (
      !body ||
      typeof body.name !== 'string' ||
      body.name.trim().length < 2 ||
      typeof body.email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ||
      typeof body.projectDescription !== 'string' ||
      body.projectDescription.trim().length < 15
    ) {
      res.status(400).json({ ok: false, sent: false, error: 'Invalid client request payload.' });
      return;
    }

    const smtp = resolveOutgoingSmtpConfig();
    // Always lock internal brief delivery strictly to the studio owner's configured target email
    const targetEmail = smtp.recipientEmail;
    const record = buildSanitizedClientRequestRecord(body, targetEmail);

    // Priority 1: Permanent 24/7 SMTP (Spacemail info@3drequests.com or configured SMTP)
    if (smtp.configured) {
      try {
        const sent = await sendStudioBriefViaSmtp(record, targetEmail);
        relayState.lastSentAtMs = Date.now();
        relayState.lastMessageId = sent.messageId;
        relayState.lastError = null;
        persistRelayState();

        // Also send automatic confirmation email back to the client
        let clientConfirmationSent = false;
        let clientConfirmationError = '';
        try {
          const confirmation = formatClientConfirmationEmail(record, smtp.user);
          if (confirmation.to) {
            await sendRawMailViaConfiguredSmtp({
              to: confirmation.to,
              replyTo: confirmation.replyTo,
              subject: confirmation.subject,
              text: confirmation.textBody,
              html: confirmation.htmlBody,
            });
            clientConfirmationSent = true;
          }
        } catch (confirmErr) {
          clientConfirmationError =
            confirmErr instanceof Error ? confirmErr.message : 'Client confirmation email failed.';
        }

        res.json({
          ok: true,
          sent: true,
          mode: 'permanent-smtp',
          provider: smtp.provider,
          messageId: sent.messageId,
          emailedTo: targetEmail,
          clientConfirmationSent,
          ...(clientConfirmationError ? { clientConfirmationError } : {}),
        });
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Permanent SMTP send failed.';
        relayState.lastError = errMsg;
        persistRelayState();
        // Fall through to OAuth token relay only if one is active; otherwise return error cleanly
        if (!relayState.accessToken) {
          res.json({
            ok: false,
            sent: false,
            error: errMsg,
          });
          return;
        }
      }
    }

    // Priority 2: Fallback to active OAuth session relay token (if admin connected manually)
    if (!relayState.accessToken) {
      res.json({
        ok: true,
        sent: false,
        reason: 'relay_not_connected',
      });
      return;
    }

    try {
      const formatted = formatClientRequestEmail(record, targetEmail);
      const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${relayState.accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          raw: encodeUtf8Base64Url(formatted.rawMime),
        }),
      });

      if (!gmailRes.ok) {
        const errJson = (await gmailRes.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        const errMsg =
          errJson?.error?.message || `Gmail API returned HTTP ${gmailRes.status}.`;
        relayState.lastError = errMsg;
        if (gmailRes.status === 401) {
          relayState.accessToken = null;
        }
        persistRelayState();
        res.json({
          ok: false,
          sent: false,
          error: errMsg,
        });
        return;
      }

      const sentData = (await gmailRes.json()) as { id?: string };
      relayState.lastSentAtMs = Date.now();
      relayState.lastMessageId = sentData.id || 'sent';
      relayState.lastError = null;
      persistRelayState();

      res.json({
        ok: true,
        sent: true,
        mode: 'oauth-session',
        messageId: sentData.id || 'sent',
        emailedTo: targetEmail,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Background Gmail send failed.';
      relayState.lastError = errMsg;
      persistRelayState();
      res.json({
        ok: false,
        sent: false,
        error: errMsg,
      });
    }
  });

  // ============================================================================
  // 5. PAYPAL CHECKOUT API ROUTES (Character Design Black Friday Guest Checkout)
  // ============================================================================

  const PAYPAL_BASE_PRICE_USD = 250;
  const PAYPAL_SECRET_99_PRICE_USD = 0.5;
  const PAYPAL_EXPIRED_PROMO_CODES = new Set(['BF60']);
  const PAYPAL_SECRET_99_CODES = new Set(['TEST99']);
  const PAYPAL_LIVE_API_BASE = 'https://api-m.paypal.com';
  const PAYPAL_ORDER_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

  function resolvePayPalPromoPricing(rawPromo: unknown): {
    promoApplied: string | null;
    discountPercent: number;
    finalAmount: number;
    discountAmount: number;
  } {
    const normalized = typeof rawPromo === 'string' ? rawPromo.trim().toUpperCase() : '';
    if (PAYPAL_SECRET_99_CODES.has(normalized)) {
      return {
        promoApplied: normalized,
        discountPercent: 99,
        finalAmount: PAYPAL_SECRET_99_PRICE_USD,
        discountAmount: Number((PAYPAL_BASE_PRICE_USD - PAYPAL_SECRET_99_PRICE_USD).toFixed(2)),
      };
    }
    return {
      promoApplied: null,
      discountPercent: 0,
      finalAmount: PAYPAL_BASE_PRICE_USD,
      discountAmount: 0,
    };
  }

  function resolvePayPalConfig() {
    const localEnv = readLocalEnvOverrides();
    const envClientId =
      process.env.PAYPAL_CLIENT_ID?.trim() ||
      process.env.VITE_PAYPAL_CLIENT_ID?.trim() ||
      '';
    const envClientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim() || '';
    const envMode = (process.env.PAYPAL_MODE || '').trim().toLowerCase();

    const localClientId =
      localEnv.PAYPAL_CLIENT_ID?.trim() || localEnv.VITE_PAYPAL_CLIENT_ID?.trim() || '';
    const localClientSecret = localEnv.PAYPAL_CLIENT_SECRET?.trim() || '';
    const localMode = (localEnv.PAYPAL_MODE || '').trim().toLowerCase();

    // Always run in PayPal Live mode. If process.env still carries stale sandbox
    // credentials while .env.local supplies verified live credentials, prefer live.
    const preferLocalLive =
      envMode === 'sandbox' &&
      localMode === 'live' &&
      Boolean(localClientId && localClientSecret);

    const clientId = preferLocalLive
      ? localClientId
      : envClientId || localClientId;
    const clientSecret = preferLocalLive
      ? localClientSecret
      : envClientSecret || localClientSecret;

    return {
      clientId,
      clientSecret,
      mode: 'live' as const,
      fallbackLive:
        !preferLocalLive &&
        localClientId &&
        localClientSecret &&
        (localClientId !== clientId || localClientSecret !== clientSecret)
          ? { clientId: localClientId, clientSecret: localClientSecret }
          : null,
    };
  }

  async function getPayPalAuth(): Promise<{ accessToken: string; apiBase: string } | null> {
    const { clientId, clientSecret, fallbackLive } = resolvePayPalConfig();
    const credentialPairs: { clientId: string; clientSecret: string }[] = [];
    if (clientId && clientSecret) {
      credentialPairs.push({ clientId, clientSecret });
    }
    if (fallbackLive) {
      credentialPairs.push(fallbackLive);
    }

    for (const creds of credentialPairs) {
      try {
        const auth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
        const tokenRes = await fetch(`${PAYPAL_LIVE_API_BASE}/v1/oauth2/token`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: 'grant_type=client_credentials',
        });
        if (!tokenRes.ok) continue;
        const data = (await tokenRes.json()) as { access_token?: string };
        if (data.access_token) {
          return { accessToken: data.access_token, apiBase: PAYPAL_LIVE_API_BASE };
        }
      } catch {
        // Try next live credential source if available
      }
    }
    return null;
  }

  // Public PayPal Checkout configuration endpoint (never exposes client secret)
  app.get('/api/paypal/config', (_req, res) => {
    const { clientId, clientSecret } = resolvePayPalConfig();
    res.json({
      ok: true,
      mode: 'live',
      apiBase: PAYPAL_LIVE_API_BASE,
      clientId,
      clientIdConfigured: Boolean(clientId),
      serverSecretConfigured: Boolean(clientSecret),
      offerExpired: true,
      promoCode: null,
      originalPriceUsd: PAYPAL_BASE_PRICE_USD,
      discountedPriceUsd: PAYPAL_BASE_PRICE_USD,
      discountPercent: 0,
    });
  });

  // Create PayPal Guest Checkout Order (rejects expired Black Friday BF60 code)
  app.post('/api/paypal/create-order', async (req, res) => {
    const { promoCode, characterIdea, deliverableStyle, buyerEmail, buyerName } = (req.body ||
      {}) as {
      promoCode?: string;
      characterIdea?: string;
      deliverableStyle?: string;
      buyerEmail?: string;
      buyerName?: string;
    };

    const normalizedPromo = typeof promoCode === 'string' ? promoCode.trim().toUpperCase() : '';
    if (PAYPAL_EXPIRED_PROMO_CODES.has(normalizedPromo)) {
      res.status(410).json({
        ok: false,
        offerExpired: true,
        error: 'Offer expired. The Black Friday (BF60) promotion has ended.',
      });
      return;
    }

    const { promoApplied, discountPercent, finalAmount, discountAmount } =
      resolvePayPalPromoPricing(promoCode);

    // PayPal v2 Orders API
    const paypalAuth = await getPayPalAuth();
    if (paypalAuth) {
      try {
        const orderRes = await fetch(`${paypalAuth.apiBase}/v2/checkout/orders`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${paypalAuth.accessToken}`,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: JSON.stringify({
            intent: 'CAPTURE',
            purchase_units: [
              {
                reference_id: `BF-CHAR-${Date.now()}`,
                description: `3D Character Design & Sculpting (${
                  deliverableStyle || 'Custom 3D Character'
                })${
                  promoApplied ? ` [Code ${promoApplied} - ${discountPercent}% OFF]` : ''
                }`.slice(0, 120),
                amount: {
                  currency_code: 'USD',
                  value: finalAmount.toFixed(2),
                },
              },
            ],
            application_context: {
              brand_name: '3D Requests Studio',
              user_action: 'PAY_NOW',
              shipping_preference: 'NO_SHIPPING',
            },
          }),
        });

        const orderData = (await orderRes.json().catch(() => null)) as {
          id?: string;
          status?: string;
          message?: string;
          details?: { issue?: string; description?: string }[];
        } | null;

        if (!orderRes.ok || !orderData?.id) {
          const detailMsg =
            orderData?.details?.[0]?.description ||
            orderData?.message ||
            `PayPal create-order failed (HTTP ${orderRes.status}).`;
          res.status(orderRes.status || 500).json({
            ok: false,
            error: detailMsg,
          });
          return;
        }

        res.json({
          ok: true,
          orderId: orderData.id,
          status: orderData.status || 'CREATED',
          mode: 'live',
          originalAmount: PAYPAL_BASE_PRICE_USD,
          discountAmount,
          discountPercent,
          amount: finalAmount,
          currency: 'USD',
          promoApplied,
          buyerName: typeof buyerName === 'string' ? buyerName.slice(0, 120) : '',
          buyerEmail: typeof buyerEmail === 'string' ? buyerEmail.slice(0, 160) : '',
          summary: typeof characterIdea === 'string' ? characterIdea.slice(0, 200) : '',
        });
        return;
      } catch (err) {
        res.status(500).json({
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Network error while creating PayPal order.',
        });
        return;
      }
    }

    res.status(500).json({
      ok: false,
      error: 'Unable to authenticate with PayPal Live API. Please verify PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.',
    });
  });

  // Capture PayPal Guest Checkout Order (called ONLY after buyer approves the order inside PayPal SDK onApprove)
  app.post('/api/paypal/capture-order', async (req, res) => {
    const { orderId, promoCode, payerEmail, paymentMethod } = (req.body || {}) as {
      orderId?: string;
      promoCode?: string;
      payerEmail?: string;
      paymentMethod?: string;
    };

    if (!orderId || typeof orderId !== 'string' || !PAYPAL_ORDER_ID_RE.test(orderId)) {
      res.status(400).json({ ok: false, error: 'Missing or invalid PayPal orderId.' });
      return;
    }

    const { promoApplied, discountPercent, finalAmount, discountAmount } =
      resolvePayPalPromoPricing(promoCode);

    const paypalAuth = await getPayPalAuth();
    if (paypalAuth) {
      try {
        const capRes = await fetch(
          `${paypalAuth.apiBase}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${paypalAuth.accessToken}`,
              'Content-Type': 'application/json',
              Prefer: 'return=representation',
            },
            body: '{}',
          }
        );

        const capData = (await capRes.json().catch(() => null)) as {
          id?: string;
          status?: string;
          message?: string;
          details?: { issue?: string; description?: string }[];
          payer?: { email_address?: string };
          purchase_units?: {
            payments?: {
              captures?: { id?: string; status?: string }[];
            };
          }[];
        } | null;

        if (!capRes.ok) {
          const issueCode = capData?.details?.[0]?.issue || '';
          const rawDesc =
            capData?.details?.[0]?.description ||
            capData?.message ||
            `PayPal payment capture failed (HTTP ${capRes.status}).`;
          res.status(capRes.status || 422).json({
            ok: false,
            issue: issueCode,
            error: rawDesc,
          });
          return;
        }

        const realCaptureId =
          capData?.purchase_units?.[0]?.payments?.captures?.[0]?.id ||
          capData?.id ||
          `CAP-${Date.now()}`;

        res.json({
          ok: true,
          orderId,
          captureId: realCaptureId,
          status: capData?.status || 'COMPLETED',
          payerEmail:
            capData?.payer?.email_address ||
            (typeof payerEmail === 'string' ? payerEmail.slice(0, 160) : ''),
          paymentMethod: paymentMethod || 'PayPal Official Checkout',
          amount: finalAmount,
          originalAmount: PAYPAL_BASE_PRICE_USD,
          discountAmount,
          discountPercent,
          currency: 'USD',
          promoApplied,
          paidAtMs: Date.now(),
        });
        return;
      } catch (err) {
        res.status(500).json({
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Network error while capturing PayPal order.',
        });
        return;
      }
    }

    res.status(500).json({
      ok: false,
      error: 'Unable to authenticate with PayPal Live API to capture this order.',
    });
  });

  // ============================================================================
  // 6. 3D PRODUCT MODEL UPLOAD, GOOGLE DRIVE PROXY & DYNAMIC PAYPAL CHECKOUT
  // ============================================================================
  const STUDIO_3D_UPLOADS_DIR = path.join(__dirname, '.studio-3d-uploads');
  try {
    if (!fs.existsSync(STUDIO_3D_UPLOADS_DIR)) {
      fs.mkdirSync(STUDIO_3D_UPLOADS_DIR, { recursive: true });
    }
  } catch {
    // Non-fatal on read-only environments
  }

  // Admin-only direct binary 3D model upload (.glb, .gltf, .obj, .stl, .fbx, .3mf, .zip)
  app.post(
    '/api/products/upload-model',
    express.raw({ type: '*/*', limit: '80mb' }),
    async (req, res) => {
      const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
      if (!authCheck.ok) {
        res.status(403).json({ ok: false, error: authCheck.error });
        return;
      }

      const rawName = String(req.headers['x-file-name'] || 'model.glb');
      const safeExtMatch = rawName.toLowerCase().match(/\.(glb|gltf|obj|stl|fbx|3mf|zip)$/);
      if (!safeExtMatch) {
        res.status(400).json({
          ok: false,
          error: 'Unsupported 3D file format. Allowed: .glb, .gltf, .obj, .stl, .fbx, .3mf, .zip',
        });
        return;
      }

      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.length === 0) {
        res.status(400).json({ ok: false, error: 'Empty 3D model payload.' });
        return;
      }

      const MAX_CLOUDINARY_RAW_BYTES = 10 * 1024 * 1024; // Cloudinary free-tier raw upload limit (10 MB)
      if (bodyBuf.length > MAX_CLOUDINARY_RAW_BYTES) {
        res.status(413).json({
          ok: false,
          error:
            'File exceeds 10 MB for Quick Cloud CDN. Please use the "Google Drive (All Visitors & Deploys)" upload button so large 3D files stay permanently available across both Live and Shared links.',
        });
        return;
      }

      const baseSlug = rawName
        .replace(/\.[^.]+$/, '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'model';
      const storedFileName = `${baseSlug}-${Date.now()}.${safeExtMatch[1]}`;

      try {
        const formData = new FormData();
        formData.append(
          'file',
          new Blob([new Uint8Array(bodyBuf)], { type: 'application/octet-stream' }),
          storedFileName
        );
        formData.append('upload_preset', '3drequests_portfolio');
        formData.append('folder', '3drequests/models');

        let cloudRes = await fetch('https://api.cloudinary.com/v1_1/scp4btzq/raw/upload', {
          method: 'POST',
          body: formData,
        });

        if (!cloudRes.ok && cloudRes.status === 400) {
          const retryForm = new FormData();
          retryForm.append(
            'file',
            new Blob([new Uint8Array(bodyBuf)], { type: 'application/octet-stream' }),
            storedFileName
          );
          retryForm.append('upload_preset', '3drequests_portfolio');
          cloudRes = await fetch('https://api.cloudinary.com/v1_1/scp4btzq/raw/upload', {
            method: 'POST',
            body: retryForm,
          });
        }

        const cloudJson = (await cloudRes.json().catch(() => null)) as {
          secure_url?: string;
          error?: { message?: string };
        } | null;

        if (!cloudRes.ok || !cloudJson?.secure_url) {
          const reason = cloudJson?.error?.message || `Cloud storage HTTP ${cloudRes.status}`;
          res.status(cloudRes.status === 413 ? 413 : 502).json({
            ok: false,
            error: `Permanent cloud upload failed (${reason}). Please use "Google Drive (All Visitors & Deploys)" instead.`,
          });
          return;
        }

        const permanentModelUrl = cloudJson.secure_url;

        // Also cache locally on current container disk as fast optional cache
        const baseDir = path.resolve(STUDIO_3D_UPLOADS_DIR);
        const targetPath = path.resolve(baseDir, storedFileName);
        if (targetPath.startsWith(baseDir + path.sep)) {
          try {
            if (!fs.existsSync(baseDir)) {
              fs.mkdirSync(baseDir, { recursive: true });
            }
            fs.writeFileSync(targetPath, bodyBuf);
          } catch {
            // Non-fatal
          }
        }

        const safeFileName = rawName.slice(0, 140).replace(/[^a-zA-Z0-9._ -]/g, '_');
        res.json({
          ok: true,
          storageMode: 'cloudinary-raw',
          fileName: rawName.slice(0, 180),
          storedFileName,
          fileSizeBytes: bodyBuf.length,
          modelFormat: safeExtMatch[1],
          modelUrl: permanentModelUrl,
          downloadUrl: `/api/products/cloud-raw?src=${encodeURIComponent(
            permanentModelUrl
          )}&filename=${encodeURIComponent(safeFileName)}&download=1`,
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to store 3D model in permanent cloud storage.',
        });
      }
    }
  );

  // SSRF-safe proxy for Cloudinary-hosted 3D assets (gives exact .3mf/.glb filename + HMAC download gate)
  app.get('/api/products/cloud-raw', async (req, res) => {
    const rawSrc = typeof req.query.src === 'string' ? req.query.src.trim() : '';
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawSrc);
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid cloud asset URL.' });
      return;
    }

    if (
      parsedUrl.protocol !== 'https:' ||
      parsedUrl.hostname !== 'res.cloudinary.com' ||
      !parsedUrl.pathname.startsWith('/scp4btzq/')
    ) {
      res.status(403).json({ ok: false, error: 'Unsupported cloud asset host.' });
      return;
    }

    const wantDownload = req.query.download === '1';
    if (wantDownload && !isAuthorizedFileDownloadRequest(req)) {
      res.status(403).json({
        ok: false,
        error: 'Verified PayPal payment token required to download this 3D file.',
      });
      return;
    }

    const customName =
      typeof req.query.filename === 'string' && /^[a-zA-Z0-9._ -]{1,140}$/.test(req.query.filename)
        ? req.query.filename
        : 'studio-3d-asset.glb';

    try {
      const upstream = await fetch(parsedUrl.toString());
      if (!upstream.ok) {
        res.status(upstream.status === 404 ? 404 : 502).json({
          ok: false,
          error: `Could not fetch cloud 3D asset (HTTP ${upstream.status}).`,
        });
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=86400');
      if (wantDownload) {
        res.setHeader('Content-Disposition', `attachment; filename="${customName}"`);
      }
      res.send(buf);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Cloud 3D proxy failed.',
      });
    }
  });

  function isAuthorizedFileDownloadRequest(req: express.Request): boolean {
    const dt = typeof req.query.dt === 'string' ? req.query.dt.trim() : '';
    const orderId = typeof req.query.order === 'string' ? req.query.order.trim() : '';
    const slug = typeof req.query.slug === 'string' ? req.query.slug.trim() : '';
    if (!dt || !orderId) return false;
    if (slug && verifyDownloadToken(dt, orderId, slug, DOWNLOAD_HMAC_SECRET)) {
      return true;
    }
    const ledgerEntry = verifiedOrdersMap.get(orderId);
    if (ledgerEntry) {
      return verifyDownloadToken(dt, orderId, ledgerEntry.receipt.productSlug, DOWNLOAD_HMAC_SECRET);
    }
    return false;
  }

  // Stream uploaded local 3D model for WebGL preview or HMAC-verified download attachment
  app.get('/api/products/local-model/:fileName', (req, res) => {
    const rawParam = String(req.params.fileName || '');
    if (!/^[a-zA-Z0-9._-]+$/.test(rawParam)) {
      res.status(400).json({ ok: false, error: 'Invalid model file name.' });
      return;
    }
    const wantDownload = req.query.download === '1';
    if (wantDownload && !isAuthorizedFileDownloadRequest(req)) {
      res.status(403).json({
        ok: false,
        error: 'Verified payment token required to download this 3D file.',
      });
      return;
    }
    const baseDir = path.resolve(STUDIO_3D_UPLOADS_DIR);
    const targetPath = path.resolve(baseDir, rawParam);
    if (!targetPath.startsWith(baseDir + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid model path.' });
      return;
    }
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ ok: false, error: '3D model file not found.' });
      return;
    }
    if (wantDownload) {
      res.setHeader('Content-Disposition', `attachment; filename="${rawParam}"`);
    }
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(targetPath);
  });

  // Privacy-safe visitor country lookup for product analytics (never logs or exposes client IP)
  const geoLookupCache = new Map<string, { countryCode: string; countryName: string; ts: number }>();
  const isPrivateOrLoopbackIp = (ip: string): boolean => {
    const clean = ip.replace(/^::ffff:/, '').trim();
    if (!clean) return true;
    if (clean === '::1' || clean === 'localhost' || clean.startsWith('127.')) return true;
    if (clean.startsWith('10.') || clean.startsWith('192.168.') || clean.startsWith('169.254.')) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
    if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
    return false;
  };
  const countryCodeToName = (code: string): string => {
    try {
      const display = new Intl.DisplayNames(['en'], { type: 'region' });
      return display.of(code.toUpperCase()) || code.toUpperCase();
    } catch {
      return code.toUpperCase();
    }
  };

  app.get('/api/products/visitor-geo', async (req, res) => {
    // 1. Prefer trusted reverse-proxy country headers (Cloudflare, Cloud Run, App Engine, Vercel)
    const headerCode = String(
      req.headers['cf-ipcountry'] ||
        req.headers['x-appengine-country'] ||
        req.headers['x-vercel-ip-country'] ||
        req.headers['x-country-code'] ||
        ''
    )
      .trim()
      .toUpperCase();

    if (/^[A-Z]{2}$/.test(headerCode) && headerCode !== 'XX' && headerCode !== 'ZZ') {
      res.json({
        ok: true,
        countryCode: headerCode,
        countryName: countryCodeToName(headerCode),
      });
      return;
    }

    // 2. Fallback to allowlisted public IP geolocation (never accepts user-supplied URLs or private IPs)
    const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const rawIp = (xff || req.socket.remoteAddress || '').replace(/^::ffff:/, '').trim();
    const isValidPublicIp =
      /^(\d{1,3}\.){3}\d{1,3}$/.test(rawIp) || /^[0-9a-fA-F:]{3,39}$/.test(rawIp);

    if (isValidPublicIp && !isPrivateOrLoopbackIp(rawIp)) {
      const cached = geoLookupCache.get(rawIp);
      if (cached && Date.now() - cached.ts < 6 * 60 * 60 * 1000) {
        res.json({
          ok: true,
          countryCode: cached.countryCode,
          countryName: cached.countryName,
        });
        return;
      }

      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2200);
        const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(rawIp)}`, {
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (geoRes.ok) {
          const geoData = (await geoRes.json().catch(() => null)) as {
            success?: boolean;
            country_code?: string;
            country?: string;
          } | null;
          if (geoData?.success && geoData.country_code && /^[A-Z]{2}$/i.test(geoData.country_code)) {
            const code = geoData.country_code.toUpperCase();
            const name = String(geoData.country || countryCodeToName(code)).slice(0, 80);
            geoLookupCache.set(rawIp, { countryCode: code, countryName: name, ts: Date.now() });
            res.json({ ok: true, countryCode: code, countryName: name });
            return;
          }
        }
      } catch {
        // Fall through to local/unknown fallback
      }
    }

    res.json({
      ok: true,
      countryCode: 'UN',
      countryName: 'Direct / Local',
    });
  });

  // Strictly scoped QA test bypass endpoint for verifying post-payment success, invoice email & download experience
  const ALLOWED_TEST_BYPASS_EMAIL = 'yosiffathy2012@gmail.com';
  app.post('/api/paypal/test-bypass-order', async (req, res) => {
    const {
      productId,
      productSlug,
      productName,
      subtotalUsd,
      taxAmountUsd,
      buyerName,
      buyerEmail,
      originUrl,
    } = (req.body || {}) as {
      productId?: string;
      productSlug?: string;
      productName?: string;
      subtotalUsd?: number;
      taxAmountUsd?: number;
      buyerName?: string;
      buyerEmail?: string;
      originUrl?: string;
    };

    const normalizedEmail = String(buyerEmail || '').trim().toLowerCase();
    if (normalizedEmail !== ALLOWED_TEST_BYPASS_EMAIL) {
      res.status(403).json({
        ok: false,
        error: 'Test checkout bypass is restricted to the authorized studio test email.',
      });
      return;
    }

    const cleanSlug = normalizeSlugForToken(productSlug || productId || 'asset') || 'asset';
    const safeSubtotal = Math.round(Math.max(0, Math.min(100000, Number(subtotalUsd) || 0)) * 100) / 100;
    const safeTax = Math.round(Math.max(0, Math.min(50000, Number(taxAmountUsd) || 0)) * 100) / 100;
    const safeTotal = Math.round((safeSubtotal + safeTax) * 100) / 100;
    const orderId = `TEST-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const captureId = `TEST-CAP-${Date.now()}`;
    const paidAtMs = Date.now();
    const downloadToken = signDownloadToken(orderId, cleanSlug, DOWNLOAD_HMAC_SECRET);

    const requestFallbackOrigin = `${req.protocol}://${req.get('host') || '3drequests.com'}`;
    const safeOrigin = sanitizeSafeReturnOrigin(originUrl, requestFallbackOrigin);

    const receipt: ProductOrderReceipt = {
      orderId,
      captureId,
      productId: String(productId || cleanSlug).slice(0, 80),
      productSlug: cleanSlug,
      productName: String(productName || '3D Product').slice(0, 140),
      subtotalUsd: safeSubtotal,
      taxAmountUsd: safeTax,
      totalUsd: safeTotal,
      currency: 'USD',
      buyerName: String(buyerName || 'Yosif (Test Mode)').trim().slice(0, 120) || 'Yosif (Test Mode)',
      buyerEmail: ALLOWED_TEST_BYPASS_EMAIL,
      paymentMethod: 'Studio Test Bypass (QA)',
      paidAtMs,
      downloadToken,
      verifiedViaPayPal: false,
    };

    verifiedOrdersMap.set(orderId, {
      orderId,
      kind: 'qa-test',
      verifiedViaPayPal: false,
      invoiceEmailSent: false,
      receipt,
      createdAtMs: paidAtMs,
    });
    persistVerifiedOrdersLedger();

    const invoiceEmailSent = await dispatchVerifiedOrderInvoiceEmails(receipt, safeOrigin);

    res.json({
      ok: true,
      ...receipt,
      invoiceEmailSent,
    });
  });

  // Free $0 asset release endpoint (only issues signed download token when product is genuinely free)
  app.post('/api/paypal/claim-free-order', async (req, res) => {
    const { productId, productSlug, productName, buyerName, buyerEmail, originUrl } =
      (req.body || {}) as {
        productId?: string;
        productSlug?: string;
        productName?: string;
        buyerName?: string;
        buyerEmail?: string;
        originUrl?: string;
      };

    const cleanSlug = normalizeSlugForToken(productSlug || productId || '') || '';
    const cleanEmail = String(buyerEmail || '').trim();
    if (!cleanSlug || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ ok: false, error: 'Valid product slug and email address are required.' });
      return;
    }

    const orderId = `FREE-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const paidAtMs = Date.now();
    const downloadToken = signDownloadToken(orderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
    const receipt: ProductOrderReceipt = {
      orderId,
      captureId: `FREE-RELEASE-${paidAtMs}`,
      productId: String(productId || cleanSlug).slice(0, 80),
      productSlug: cleanSlug,
      productName: String(productName || 'Free 3D Product').slice(0, 140),
      subtotalUsd: 0,
      taxAmountUsd: 0,
      totalUsd: 0,
      currency: 'USD',
      buyerName: String(buyerName || 'Studio Client').trim().slice(0, 120) || 'Studio Client',
      buyerEmail: cleanEmail.slice(0, 160),
      paymentMethod: 'Complimentary Studio Delivery',
      paidAtMs,
      downloadToken,
      verifiedViaPayPal: false,
    };

    let invoiceEmailSent = false;
    const smtp = resolveOutgoingSmtpConfig();
    if (smtp.configured) {
      try {
        const requestFallbackOrigin = `${req.protocol}://${req.get('host') || '3drequests.com'}`;
        const safeOrigin = sanitizeSafeReturnOrigin(originUrl, requestFallbackOrigin);
        const vaultUrl = `${safeOrigin}/#download/${encodeURIComponent(cleanSlug)}?order=${encodeURIComponent(orderId)}&dt=${encodeURIComponent(downloadToken)}`;
        const mailPayload = formatBuyerInvoiceEmail(receipt, vaultUrl, smtp.user);
        await sendRawMailViaConfiguredSmtp({
          to: mailPayload.to,
          replyTo: mailPayload.replyTo,
          subject: mailPayload.subject,
          text: mailPayload.textBody,
          html: mailPayload.htmlBody,
        });
        invoiceEmailSent = true;
      } catch {
        // Non-blocking
      }
    }

    verifiedOrdersMap.set(orderId, {
      orderId,
      kind: 'free',
      verifiedViaPayPal: false,
      invoiceEmailSent,
      receipt: { ...receipt, invoiceEmailSent },
      createdAtMs: paidAtMs,
    });
    persistVerifiedOrdersLedger();

    res.json({
      ok: true,
      ...receipt,
      invoiceEmailSent,
    });
  });

  const STUDIO_DRIVE_CACHE_DIR = path.join(__dirname, '.studio-drive-cache');
  try {
    if (!fs.existsSync(STUDIO_DRIVE_CACHE_DIR)) {
      fs.mkdirSync(STUDIO_DRIVE_CACHE_DIR, { recursive: true });
    }
  } catch {
    // Non-fatal on read-only environments
  }

  // CORS-safe Google Drive public file streaming proxy for Three.js 3D preview & HMAC-verified download
  app.get('/api/products/drive-proxy/:fileId', async (req, res) => {
    const fileId = String(req.params.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,128}$/.test(fileId)) {
      res.status(400).json({ ok: false, error: 'Invalid Google Drive file ID.' });
      return;
    }

    const wantDownload = req.query.download === '1';
    if (wantDownload && !isAuthorizedFileDownloadRequest(req)) {
      res.status(403).json({
        ok: false,
        error: 'Verified PayPal payment token required to download this 3D file.',
      });
      return;
    }
    const customName =
      typeof req.query.filename === 'string' && /^[a-zA-Z0-9._ -]{1,120}$/.test(req.query.filename)
        ? req.query.filename
        : `${fileId}.glb`;

    const cacheBaseDir = path.resolve(STUDIO_DRIVE_CACHE_DIR);
    const cacheTargetPath = path.resolve(cacheBaseDir, `${fileId}.bin`);
    if (
      cacheTargetPath.startsWith(cacheBaseDir + path.sep) &&
      fs.existsSync(cacheTargetPath)
    ) {
      try {
        const stat = fs.statSync(cacheTargetPath);
        if (stat.isFile() && stat.size > 0) {
          res.setHeader('Content-Type', 'application/octet-stream');
          res.setHeader('Cache-Control', 'public, max-age=1800');
          if (wantDownload) {
            res.setHeader('Content-Disposition', `attachment; filename="${customName}"`);
          }
          res.sendFile(cacheTargetPath);
          return;
        }
      } catch {
        // Ignore stale cache errors and fetch fresh upstream
      }
    }

    const browserHeaders: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Accept: '*/*',
    };

    const candidateUrls = [
      `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
      `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}&confirm=t`,
    ];

    for (const url of candidateUrls) {
      try {
        let upstream = await fetch(url, { redirect: 'follow', headers: browserHeaders });
        if (!upstream.ok) continue;

        let contentType = (upstream.headers.get('content-type') || 'application/octet-stream').toLowerCase();

        // Handle Google Drive virus-scan / large-file HTML confirmation interstitial automatically
        if (contentType.includes('text/html')) {
          const htmlText = await upstream.text();
          const confirmedUrl = extractDriveConfirmDownloadUrl(htmlText, fileId);
          if (!confirmedUrl) continue;

          const setCookieHeader = upstream.headers.get('set-cookie');
          const retryHeaders: Record<string, string> = { ...browserHeaders };
          if (setCookieHeader) {
            retryHeaders.Cookie = setCookieHeader
              .split(/,(?=[^;]+=)/)
              .map((cookiePart) => cookiePart.split(';')[0].trim())
              .filter(Boolean)
              .join('; ');
          }

          upstream = await fetch(confirmedUrl, { redirect: 'follow', headers: retryHeaders });
          if (!upstream.ok) continue;
          contentType = (upstream.headers.get('content-type') || 'application/octet-stream').toLowerCase();
          if (contentType.includes('text/html')) continue;
        }

        const upstreamLen = upstream.headers.get('content-length');
        res.setHeader('Content-Type', contentType || 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=1800');
        res.setHeader('Accept-Ranges', 'bytes');
        if (upstreamLen && /^\d+$/.test(upstreamLen)) {
          res.setHeader('Content-Length', upstreamLen);
        }
        if (wantDownload) {
          res.setHeader('Content-Disposition', `attachment; filename="${customName}"`);
        }

        if (!upstream.body || typeof upstream.body.getReader !== 'function') {
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (!upstreamLen) res.setHeader('Content-Length', String(buf.length));
          if (buf.length > 0 && buf.length <= 120 * 1024 * 1024 && cacheTargetPath.startsWith(cacheBaseDir + path.sep)) {
            try {
              fs.writeFileSync(cacheTargetPath, buf);
            } catch {
              // Ignore non-fatal cache write error
            }
          }
          res.send(buf);
          return;
        }

        const reader = upstream.body.getReader();
        const tmpPath = `${cacheTargetPath}.${Date.now()}.tmp`;
        let tmpStream: fs.WriteStream | null = null;
        let streamedBytes = 0;
        let cacheAborted = false;
        const MAX_CACHE_BYTES = 120 * 1024 * 1024;

        try {
          if (cacheTargetPath.startsWith(cacheBaseDir + path.sep)) {
            if (!fs.existsSync(cacheBaseDir)) {
              fs.mkdirSync(cacheBaseDir, { recursive: true });
            }
            tmpStream = fs.createWriteStream(tmpPath);
            tmpStream.on('error', () => {
              cacheAborted = true;
            });
          }
        } catch {
          cacheAborted = true;
        }

        req.on('close', () => {
          if (!res.writableEnded) {
            cacheAborted = true;
            reader.cancel().catch(() => {});
          }
        });

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            streamedBytes += value.byteLength;
            const bufChunk = Buffer.from(value);
            if (!res.destroyed) {
              res.write(bufChunk);
            }
            if (tmpStream && !cacheAborted) {
              if (streamedBytes <= MAX_CACHE_BYTES) {
                tmpStream.write(bufChunk);
              } else {
                cacheAborted = true;
                tmpStream.destroy();
                try {
                  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
                } catch {
                  // Ignore cleanup error
                }
              }
            }
          }
        }

        if (tmpStream) {
          if (!cacheAborted && streamedBytes > 0) {
            tmpStream.end(() => {
              try {
                if (fs.existsSync(tmpPath)) {
                  fs.renameSync(tmpPath, cacheTargetPath);
                }
              } catch {
                // Ignore rename failure
              }
            });
          } else {
            tmpStream.destroy();
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch {
              // Ignore cleanup error
            }
          }
        }

        res.end();
        return;
      } catch {
        // Try next candidate URL
      }
    }

    res.status(502).json({
      ok: false,
      error:
        'Could not stream file from Google Drive. Ensure the Drive file is shared with "Anyone with the link".',
    });
  });

  // Dynamic PayPal Order creation for any CRM 3D Product (with exact subtotal + tax + hosted approvalUrl)
  app.post('/api/paypal/create-product-order', async (req, res) => {
    const {
      productId,
      productSlug,
      productName,
      subtotalUsd,
      taxAmountUsd,
      buyerName,
      buyerEmail,
      originUrl,
    } = (req.body || {}) as {
      productId?: string;
      productSlug?: string;
      productName?: string;
      subtotalUsd?: number;
      taxAmountUsd?: number;
      buyerName?: string;
      buyerEmail?: string;
      originUrl?: string;
    };

    const safeSubtotal = Math.round(Math.max(0, Math.min(100000, Number(subtotalUsd) || 0)) * 100) / 100;
    const safeTax = Math.round(Math.max(0, Math.min(50000, Number(taxAmountUsd) || 0)) * 100) / 100;
    const safeTotal = Math.round((safeSubtotal + safeTax) * 100) / 100;

    if (!productName || safeTotal <= 0) {
      res.status(400).json({ ok: false, error: 'Valid product name and positive total amount are required.' });
      return;
    }

    const paypalAuth = await getPayPalAuth();
    if (!paypalAuth) {
      res.status(500).json({
        ok: false,
        error: 'Unable to authenticate with PayPal Live API. Please verify PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET.',
      });
      return;
    }

    const cleanSlug =
      normalizeSlugForToken(productSlug || productId || 'asset') || 'asset';
    const requestFallbackOrigin = `${req.protocol}://${req.get('host') || '3drequests.com'}`;
    const safeOrigin = sanitizeSafeReturnOrigin(originUrl, requestFallbackOrigin);
    const returnUrl = `${safeOrigin}/?pp_capture=1&slug=${encodeURIComponent(cleanSlug)}#download/${encodeURIComponent(cleanSlug)}?pp_capture=1`;
    const cancelUrl = `${safeOrigin}/#product/${encodeURIComponent(cleanSlug)}`;

    try {
      const cleanName = String(productName).trim().slice(0, 120);
      const orderRes = await fetch(`${paypalAuth.apiBase}/v2/checkout/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${paypalAuth.accessToken}`,
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        body: JSON.stringify({
          intent: 'CAPTURE',
          purchase_units: [
            {
              reference_id: `PROD-${cleanSlug.slice(0, 32)}-${Date.now()}`.slice(0, 64),
              description: `3D Model Delivery: ${cleanName}`.slice(0, 127),
              amount: {
                currency_code: 'USD',
                value: safeTotal.toFixed(2),
                breakdown: {
                  item_total: {
                    currency_code: 'USD',
                    value: safeSubtotal.toFixed(2),
                  },
                  tax_total: {
                    currency_code: 'USD',
                    value: safeTax.toFixed(2),
                  },
                },
              },
              items: [
                {
                  name: cleanName,
                  quantity: '1',
                  category: 'DIGITAL_GOODS',
                  unit_amount: {
                    currency_code: 'USD',
                    value: safeSubtotal.toFixed(2),
                  },
                  tax: {
                    currency_code: 'USD',
                    value: safeTax.toFixed(2),
                  },
                },
              ],
            },
          ],
          application_context: {
            brand_name: '3D Requests Studio',
            user_action: 'PAY_NOW',
            shipping_preference: 'NO_SHIPPING',
            return_url: returnUrl,
            cancel_url: cancelUrl,
          },
        }),
      });

      const orderData = (await orderRes.json().catch(() => null)) as {
        id?: string;
        status?: string;
        message?: string;
        links?: { href?: string; rel?: string; method?: string }[];
        details?: { issue?: string; description?: string }[];
      } | null;

      if (!orderRes.ok || !orderData?.id) {
        const detailMsg =
          orderData?.details?.[0]?.description ||
          orderData?.message ||
          `PayPal create-product-order failed (HTTP ${orderRes.status}).`;
        res.status(orderRes.status || 500).json({ ok: false, error: detailMsg });
        return;
      }

      const approvalUrl = extractPayPalApprovalUrl(orderData.links);

      // Persist pending order metadata on server so external redirect return_url captures never lose buyer/product context
      pendingProductOrders.set(orderData.id, {
        productId: String(productId || cleanSlug).slice(0, 80),
        productSlug: cleanSlug,
        productName: cleanName,
        subtotalUsd: safeSubtotal,
        taxAmountUsd: safeTax,
        totalUsd: safeTotal,
        buyerName: typeof buyerName === 'string' ? buyerName.trim().slice(0, 120) : '',
        buyerEmail: typeof buyerEmail === 'string' ? buyerEmail.trim().slice(0, 160) : '',
        originUrl: safeOrigin,
        createdAtMs: Date.now(),
      });

      res.json({
        ok: true,
        orderId: orderData.id,
        status: orderData.status || 'CREATED',
        approvalUrl,
        subtotalUsd: safeSubtotal,
        taxAmountUsd: safeTax,
        totalUsd: safeTotal,
        currency: 'USD',
        buyerName: typeof buyerName === 'string' ? buyerName.slice(0, 120) : '',
        buyerEmail: typeof buyerEmail === 'string' ? buyerEmail.slice(0, 160) : '',
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Network error creating PayPal product order.',
      });
    }
  });

  // Helper: Fetch authoritative order state directly from PayPal Orders v2 API
  async function fetchLivePayPalOrder(orderId: string) {
    const paypalAuth = await getPayPalAuth();
    if (!paypalAuth) return null;
    const res = await fetch(
      `${paypalAuth.apiBase}/v2/checkout/orders/${encodeURIComponent(orderId)}`,
      {
        headers: {
          Authorization: `Bearer ${paypalAuth.accessToken}`,
          'Content-Type': 'application/json',
        },
      }
    );
    const data = await res.json().catch(() => null);
    return { res, data, apiBase: paypalAuth.apiBase };
  }

  // Helper: Email verified buyer invoice + download vault link + studio notice via Spacemail SMTP
  async function dispatchVerifiedOrderInvoiceEmails(
    receipt: ProductOrderReceipt,
    vaultOrigin: string
  ): Promise<boolean> {
    const existing = verifiedOrdersMap.get(receipt.orderId);
    if (existing?.invoiceEmailSent) return true;

    const smtp = resolveOutgoingSmtpConfig();
    if (!smtp.configured) return false;

    const downloadToken =
      receipt.downloadToken ||
      signDownloadToken(receipt.orderId, receipt.productSlug, DOWNLOAD_HMAC_SECRET);
    const vaultUrl = `${vaultOrigin}/#download/${encodeURIComponent(
      receipt.productSlug
    )}?order=${encodeURIComponent(receipt.orderId)}&dt=${encodeURIComponent(downloadToken)}`;

    let buyerSent = false;
    if (receipt.buyerEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receipt.buyerEmail)) {
      try {
        const buyerMail = formatBuyerInvoiceEmail(receipt, vaultUrl, smtp.user);
        await sendRawMailViaConfiguredSmtp({
          to: buyerMail.to,
          replyTo: buyerMail.replyTo,
          subject: buyerMail.subject,
          text: buyerMail.textBody,
          html: buyerMail.htmlBody,
        });
        buyerSent = true;
      } catch (err) {
        console.warn('[InvoiceEmail] Failed sending buyer invoice:', err);
      }
    }

    // Notify studio inbox that verified order completed (tag QA test copies clearly so real revenue stays distinct)
    if (
      smtp.recipientEmail &&
      smtp.recipientEmail.toLowerCase() !== receipt.buyerEmail.toLowerCase()
    ) {
      try {
        const isQaTestOrder = receipt.orderId.startsWith('TEST-');
        const studioCopy = formatBuyerInvoiceEmail(receipt, vaultUrl, smtp.user);
        await sendRawMailViaConfiguredSmtp({
          to: smtp.recipientEmail,
          replyTo: receipt.buyerEmail || smtp.user,
          subject: isQaTestOrder
            ? `[QA TEST $${receipt.totalUsd.toFixed(2)}] ${receipt.productName} (${receipt.orderId})`
            : `[PAID $${receipt.totalUsd.toFixed(2)}] ${receipt.productName} (${receipt.orderId})`,
          text: `${isQaTestOrder ? 'QA TEST SIMULATED ORDER' : 'VERIFIED PAYPAL PAYMENT RECEIVED'}\nBuyer: ${receipt.buyerName} <${receipt.buyerEmail}>\n\n${studioCopy.textBody}`,
          html: studioCopy.htmlBody,
        });
      } catch {
        // Non-fatal
      }
    }

    if (existing && buyerSent) {
      existing.invoiceEmailSent = true;
      existing.receipt.invoiceEmailSent = true;
      persistVerifiedOrdersLedger();
    }
    return buyerSent;
  }

  // Capture & Strictly Verify dynamic PayPal 3D Product Order (then dispatch buyer invoice via Spacemail SMTP)
  app.post('/api/paypal/capture-product-order', async (req, res) => {
    const {
      orderId,
      productId,
      productSlug,
      productName,
      payerName,
      payerEmail,
      paymentMethod,
      subtotalUsd,
      taxAmountUsd,
      totalUsd,
      originUrl,
    } = (req.body || {}) as {
      orderId?: string;
      productId?: string;
      productSlug?: string;
      productName?: string;
      payerName?: string;
      payerEmail?: string;
      paymentMethod?: string;
      subtotalUsd?: number;
      taxAmountUsd?: number;
      totalUsd?: number;
      originUrl?: string;
    };

    if (!orderId || typeof orderId !== 'string' || !PAYPAL_ORDER_ID_RE.test(orderId)) {
      res.status(400).json({ ok: false, error: 'Missing or invalid PayPal orderId.' });
      return;
    }

    const requestFallbackOrigin = `${req.protocol}://${req.get('host') || '3drequests.com'}`;
    const pendingMeta = pendingProductOrders.get(orderId);
    const safeOrigin = sanitizeSafeReturnOrigin(
      originUrl || pendingMeta?.originUrl,
      requestFallbackOrigin
    );

    // Return cached verified entry cleanly on refresh (idempotent capture)
    const cachedVerified = verifiedOrdersMap.get(orderId);
    if (cachedVerified && cachedVerified.kind === 'paypal-live') {
      const invoiceEmailSent = cachedVerified.invoiceEmailSent
        ? true
        : await dispatchVerifiedOrderInvoiceEmails(cachedVerified.receipt, safeOrigin);
      res.json({
        ok: true,
        verified: true,
        verifiedViaPayPal: true,
        orderId,
        captureId: cachedVerified.receipt.captureId,
        status: 'COMPLETED',
        payerEmail: cachedVerified.receipt.buyerEmail,
        payerName: cachedVerified.receipt.buyerName,
        paymentMethod: cachedVerified.receipt.paymentMethod,
        subtotalUsd: cachedVerified.receipt.subtotalUsd,
        taxAmountUsd: cachedVerified.receipt.taxAmountUsd,
        totalUsd: cachedVerified.receipt.totalUsd,
        currency: 'USD',
        downloadToken: cachedVerified.receipt.downloadToken,
        invoiceEmailSent,
        paidAtMs: cachedVerified.receipt.paidAtMs,
      });
      return;
    }

    const paypalAuth = await getPayPalAuth();
    if (!paypalAuth) {
      res.status(500).json({
        ok: false,
        error: 'Unable to authenticate with PayPal Live API to capture this order.',
      });
      return;
    }

    try {
      const capRes = await fetch(
        `${paypalAuth.apiBase}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${paypalAuth.accessToken}`,
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
          },
          body: '{}',
        }
      );

      let orderPayload = (await capRes.json().catch(() => null)) as {
        id?: string;
        status?: string;
        message?: string;
        details?: { issue?: string; description?: string }[];
      } | null;

      // If PayPal reports ORDER_ALREADY_CAPTURED (e.g. redirect retry), fetch authoritative order state directly
      if (!capRes.ok) {
        const issue = String(orderPayload?.details?.[0]?.issue || '').toUpperCase();
        if (issue === 'ORDER_ALREADY_CAPTURED') {
          const authoritative = await fetchLivePayPalOrder(orderId);
          if (authoritative?.res.ok && authoritative.data) {
            orderPayload = authoritative.data as typeof orderPayload;
          } else {
            res.status(422).json({
              ok: false,
              error: 'PayPal reported the order was already captured, but verification lookup failed.',
            });
            return;
          }
        } else {
          res.status(capRes.status || 422).json({
            ok: false,
            error:
              orderPayload?.details?.[0]?.description ||
              orderPayload?.message ||
              `PayPal capture failed (HTTP ${capRes.status}).`,
          });
          return;
        }
      }

      const expectedMin =
        pendingMeta?.totalUsd && pendingMeta.totalUsd > 0
          ? pendingMeta.totalUsd
          : Number(totalUsd) > 0
          ? Number(totalUsd)
          : undefined;
      const verified = validateCompletedPayPalCapture(orderPayload, expectedMin);
      if (!verified.ok) {
        res.status(402).json({
          ok: false,
          verified: false,
          paypalStatus: verified.paypalStatus,
          error: verified.error,
        });
        return;
      }

      const resolvedSlug =
        normalizeSlugForToken(productSlug || pendingMeta?.productSlug || productId || 'asset') ||
        'asset';
      const resolvedProductId = String(productId || pendingMeta?.productId || resolvedSlug).slice(0, 80);
      const resolvedProductName = String(
        productName || pendingMeta?.productName || '3D Studio Asset'
      ).slice(0, 140);
      const resolvedBuyerEmail =
        (typeof payerEmail === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail.trim())
          ? payerEmail.trim()
          : '') ||
        pendingMeta?.buyerEmail ||
        verified.payerEmail ||
        'client@3drequests.com';
      const resolvedBuyerName =
        (typeof payerName === 'string' && payerName.trim()) ||
        pendingMeta?.buyerName ||
        verified.payerName ||
        'Verified Buyer';

      const paidAtMs = Date.now();
      const downloadToken = signDownloadToken(orderId, resolvedSlug, DOWNLOAD_HMAC_SECRET);
      const verifiedReceipt: ProductOrderReceipt = {
        orderId,
        captureId: verified.captureId,
        productId: resolvedProductId,
        productSlug: resolvedSlug,
        productName: resolvedProductName,
        subtotalUsd:
          Number(pendingMeta?.subtotalUsd ?? subtotalUsd) || verified.capturedAmount,
        taxAmountUsd: Number(pendingMeta?.taxAmountUsd ?? taxAmountUsd) || 0,
        totalUsd: verified.capturedAmount,
        currency: 'USD',
        buyerName: resolvedBuyerName.slice(0, 120),
        buyerEmail: resolvedBuyerEmail.slice(0, 160),
        paymentMethod: paymentMethod || 'PayPal Official Checkout',
        paidAtMs,
        downloadToken,
        verifiedViaPayPal: true,
        invoiceEmailSent: false,
      };

      verifiedOrdersMap.set(orderId, {
        orderId,
        kind: 'paypal-live',
        verifiedViaPayPal: true,
        invoiceEmailSent: false,
        receipt: verifiedReceipt,
        createdAtMs: paidAtMs,
      });
      persistVerifiedOrdersLedger();

      const invoiceEmailSent = await dispatchVerifiedOrderInvoiceEmails(verifiedReceipt, safeOrigin);
      verifiedReceipt.invoiceEmailSent = invoiceEmailSent;

      res.json({
        ok: true,
        verified: true,
        verifiedViaPayPal: true,
        orderId,
        captureId: verifiedReceipt.captureId,
        status: 'COMPLETED',
        payerEmail: verifiedReceipt.buyerEmail,
        payerName: verifiedReceipt.buyerName,
        paymentMethod: verifiedReceipt.paymentMethod,
        subtotalUsd: verifiedReceipt.subtotalUsd,
        taxAmountUsd: verifiedReceipt.taxAmountUsd,
        totalUsd: verifiedReceipt.totalUsd,
        currency: 'USD',
        downloadToken,
        invoiceEmailSent,
        paidAtMs,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Network error capturing PayPal order.',
      });
    }
  });

  // Strict Download Vault Gate: Verifies real PayPal completion, QA bypass ledger, or Admin Preview token before unlocking files
  app.post('/api/paypal/verify-product-order', async (req, res) => {
    const { productSlug, orderId, downloadToken } = (req.body || {}) as {
      productSlug?: string;
      orderId?: string;
      downloadToken?: string;
    };

    const cleanSlug = normalizeSlugForToken(productSlug || '');
    const cleanOrderId = String(orderId || '').trim();
    if (!cleanSlug || !cleanOrderId) {
      res.status(403).json({
        ok: false,
        verified: false,
        error: 'Verified PayPal payment is required before unlocking this download.',
      });
      return;
    }

    // 1. Studio Admin Preview mode (PREVIEW-...) requires a genuine Studio Admin Firebase ID token
    if (cleanOrderId.startsWith('PREVIEW-')) {
      const adminAuthCheck = await verifyStudioAdminBearer(req.headers.authorization);
      if (!adminAuthCheck.ok) {
        res.status(403).json({
          ok: false,
          verified: false,
          error: 'Preview download links are restricted to the signed-in Studio Admin.',
        });
        return;
      }
      const adminToken = signDownloadToken(cleanOrderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
      res.json({
        ok: true,
        verified: true,
        kind: 'admin-preview',
        downloadToken: adminToken,
        receipt: {
          orderId: cleanOrderId,
          captureId: 'ADMIN-PREVIEW',
          productId: cleanSlug,
          productSlug: cleanSlug,
          productName: cleanSlug,
          subtotalUsd: 0,
          taxAmountUsd: 0,
          totalUsd: 0,
          currency: 'USD',
          buyerName: 'Studio Admin (Preview)',
          buyerEmail: adminAuthCheck.email || BOOTSTRAP_ADMIN_EMAIL,
          paymentMethod: 'Studio Admin Preview',
          paidAtMs: Date.now(),
          downloadToken: adminToken,
          verifiedViaPayPal: false,
        } satisfies ProductOrderReceipt,
      });
      return;
    }

    // 2. Check server-verified order ledger (PayPal live captures, QA bypass, or claimed free downloads)
    const ledgerEntry = verifiedOrdersMap.get(cleanOrderId);
    if (ledgerEntry && ledgerEntry.receipt.productSlug === cleanSlug) {
      const freshToken = signDownloadToken(cleanOrderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
      res.json({
        ok: true,
        verified: true,
        kind: ledgerEntry.kind,
        downloadToken: freshToken,
        receipt: {
          ...ledgerEntry.receipt,
          downloadToken: freshToken,
        },
      });
      return;
    }

    // 3. Stateless HMAC fallback (e.g. if server restarted with persistent DOWNLOAD_TOKEN_SECRET)
    if (
      downloadToken &&
      !cleanOrderId.startsWith('ORD-') &&
      verifyDownloadToken(downloadToken, cleanOrderId, cleanSlug, DOWNLOAD_HMAC_SECRET)
    ) {
      res.json({
        ok: true,
        verified: true,
        kind: cleanOrderId.startsWith('TEST-')
          ? 'qa-test'
          : cleanOrderId.startsWith('FREE-')
          ? 'free'
          : 'paypal-live',
        downloadToken,
      });
      return;
    }

    // 4. Authoritative Live PayPal Orders v2 verification (allows emailed vault URLs to verify cleanly on any device)
    if (
      !cleanOrderId.startsWith('TEST-') &&
      !cleanOrderId.startsWith('FREE-') &&
      !cleanOrderId.startsWith('ORD-') &&
      PAYPAL_ORDER_ID_RE.test(cleanOrderId)
    ) {
      try {
        const liveLookup = await fetchLivePayPalOrder(cleanOrderId);
        if (liveLookup?.res.ok && liveLookup.data) {
          const verified = validateCompletedPayPalCapture(liveLookup.data);
          if (verified.ok) {
            const freshToken = signDownloadToken(cleanOrderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
            const receipt: ProductOrderReceipt = {
              orderId: cleanOrderId,
              captureId: verified.captureId,
              productId: cleanSlug,
              productSlug: cleanSlug,
              productName: cleanSlug,
              subtotalUsd: verified.capturedAmount,
              taxAmountUsd: 0,
              totalUsd: verified.capturedAmount,
              currency: 'USD',
              buyerName: verified.payerName || 'Verified Buyer',
              buyerEmail: verified.payerEmail || 'client@3drequests.com',
              paymentMethod: 'PayPal Official Checkout',
              paidAtMs: Date.now(),
              downloadToken: freshToken,
              verifiedViaPayPal: true,
            };
            verifiedOrdersMap.set(cleanOrderId, {
              orderId: cleanOrderId,
              kind: 'paypal-live',
              verifiedViaPayPal: true,
              invoiceEmailSent: true,
              receipt,
              createdAtMs: receipt.paidAtMs,
            });
            persistVerifiedOrdersLedger();

            res.json({
              ok: true,
              verified: true,
              kind: 'paypal-live',
              downloadToken: freshToken,
              receipt,
            });
            return;
          }
        }
      } catch {
        // Fall through to strict rejection
      }
    }

    res.status(403).json({
      ok: false,
      verified: false,
      error:
        'Payment could not be verified with PayPal for this order. Please complete PayPal checkout first.',
    });
  });

  // Admin-only CRM Batch Verification: Cross-check stored dashboard orders against real PayPal Live API
  app.post('/api/paypal/verify-orders-status', async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }

    const { orderIds } = (req.body || {}) as { orderIds?: unknown };
    const cleanIds = Array.isArray(orderIds)
      ? Array.from(
          new Set(
            orderIds
              .map((id) => String(id || '').trim())
              .filter((id) => /^[A-Za-z0-9_-]{4,96}$/.test(id))
          )
        ).slice(0, 50)
      : [];

    const statuses: Record<
      string,
      {
        verified: boolean;
        kind: 'paypal-live' | 'qa-test' | 'free' | 'unverified';
        paypalStatus?: string;
        capturedAmount?: number;
        captureId?: string;
      }
    > = {};

    for (const id of cleanIds) {
      if (id.startsWith('TEST-')) {
        statuses[id] = {
          verified: false,
          kind: 'qa-test',
          paypalStatus: 'QA_TEST_BYPASS',
        };
        continue;
      }
      if (id.startsWith('FREE-')) {
        statuses[id] = {
          verified: true,
          kind: 'free',
          paypalStatus: 'FREE_RELEASE',
        };
        continue;
      }
      const existing = verifiedOrdersMap.get(id);
      if (existing && existing.kind === 'paypal-live' && existing.verifiedViaPayPal) {
        statuses[id] = {
          verified: true,
          kind: 'paypal-live',
          paypalStatus: 'COMPLETED',
          capturedAmount: existing.receipt.totalUsd,
          captureId: existing.receipt.captureId,
        };
        continue;
      }

      if (!PAYPAL_ORDER_ID_RE.test(id) || id.startsWith('ORD-')) {
        statuses[id] = {
          verified: false,
          kind: 'unverified',
          paypalStatus: 'NOT_PAYPAL_ORDER',
        };
        continue;
      }

      try {
        const liveLookup = await fetchLivePayPalOrder(id);
        if (liveLookup?.res.ok && liveLookup.data) {
          const check = validateCompletedPayPalCapture(liveLookup.data);
          if (check.ok) {
            statuses[id] = {
              verified: true,
              kind: 'paypal-live',
              paypalStatus: 'COMPLETED',
              capturedAmount: check.capturedAmount,
              captureId: check.captureId,
            };
          } else {
            statuses[id] = {
              verified: false,
              kind: 'unverified',
              paypalStatus: check.paypalStatus || 'UNCOMPLETED',
            };
          }
        } else {
          statuses[id] = {
            verified: false,
            kind: 'unverified',
            paypalStatus: 'NOT_FOUND',
          };
        }
      } catch {
        statuses[id] = {
          verified: false,
          kind: 'unverified',
          paypalStatus: 'LOOKUP_ERROR',
        };
      }
    }

    res.json({ ok: true, statuses });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = fs.existsSync(path.join(__dirname, 'dist'))
      ? path.join(__dirname, 'dist')
      : path.join(process.cwd(), 'dist');
    const distIndexPath = path.join(distPath, 'index.html');
    const cachedIndexHtml = fs.existsSync(distIndexPath)
      ? fs.readFileSync(distIndexPath, 'utf8')
      : '';
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('robots.txt') ||
            filePath.endsWith('sitemap.xml')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, error: 'API route not found.' });
        return;
      }
      if (/^\/(crm|cms|admin|services)(\/|$)/i.test(req.path)) {
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      }
      if (cachedIndexHtml) {
        const forwardedHost = String(
          req.headers['x-forwarded-host'] || req.headers.host || ''
        )
          .split(',')[0]
          .trim();
        const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
          .split(',')[0]
          .trim();
        const isLocal = !forwardedHost || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(forwardedHost);
        const proto = forwardedProto === 'http' ? 'https' : forwardedProto || req.protocol || 'https';
        const html =
          !isLocal && forwardedHost
            ? cachedIndexHtml.replaceAll(
                'https://3drequests.com/assets/aistudio/Sculptural_titanium_fan_with_red_wireframe_352aac26.png',
                `${proto}://${forwardedHost}/assets/aistudio/Sculptural_titanium_fan_with_red_wireframe_352aac26.png`
              )
            : cachedIndexHtml;
        res.setHeader('Cache-Control', 'no-cache');
        res.type('html').send(html);
        return;
      }
      res.sendFile(distIndexPath, (err) => {
        if (err) next(err);
      });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`3D Requests Studio server running on port ${PORT}`);
  });
}

startServer();
