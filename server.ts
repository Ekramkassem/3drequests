import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  DEFAULT_REQUEST_RECIPIENT_EMAIL,
  encodeUtf8Base64Url,
  formatClientRequestEmail,
  sanitizeImageAttachmentDataUrl,
} from './src/utils/gmailService.ts';
import type { ClientRequestRecord } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BOOTSTRAP_ADMIN_EMAIL = 'yosiffathy2020@gmail.com';
const GMAIL_RELAY_FILE = path.join(__dirname, '.studio-gmail-relay.json');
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

function resolveGmailSmtpConfig() {
  const localEnv = readLocalEnvOverrides();
  const user = (process.env.GMAIL_SMTP_USER || localEnv.GMAIL_SMTP_USER || '').trim();
  // Google displays 16-char App Passwords with spaces (e.g. "abcd efgh ijkl mnop") — strip whitespace safely
  const appPassword = (
    process.env.GMAIL_SMTP_APP_PASSWORD ||
    localEnv.GMAIL_SMTP_APP_PASSWORD ||
    ''
  ).replace(/\s+/g, '');
  const envRecipient = (
    process.env.REQUEST_RECIPIENT_EMAIL ||
    localEnv.REQUEST_RECIPIENT_EMAIL ||
    ''
  ).trim();
  const recipientEmail =
    envRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(envRecipient)
      ? envRecipient
      : relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;
  const configured = Boolean(
    user && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) && appPassword.length >= 12
  );
  return { user, appPassword, recipientEmail, configured };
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

async function sendViaPermanentGmailSmtp(
  record: ClientRequestRecord,
  targetEmail: string
): Promise<{ messageId: string }> {
  const smtp = resolveGmailSmtpConfig();
  if (!smtp.configured) {
    throw new Error('Permanent Gmail SMTP credentials are not configured on the server.');
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: smtp.user,
      pass: smtp.appPassword,
    },
  });

  const formatted = formatClientRequestEmail(record, targetEmail);
  const inlineAttachment = buildSmtpInlineAttachment(record);

  const info = await transporter.sendMail({
    from: `"3D Requests Studio" <${smtp.user}>`,
    to: targetEmail,
    replyTo: formatted.replyTo || undefined,
    subject: formatted.subject,
    text: formatted.textBody,
    html: formatted.htmlBody,
    attachments: inlineAttachment ? [inlineAttachment] : undefined,
  });

  return { messageId: String(info.messageId || 'smtp-sent') };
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
    const smtp = resolveGmailSmtpConfig();
    res.json({
      ok: true,
      env: process.env.NODE_ENV || 'development',
      paypalMode: mode,
      paypalConfigured: Boolean(clientId && clientSecret),
      gmailRelayActive: Boolean(smtp.configured || relayState.accessToken),
      gmailRelayPermanent: smtp.configured,
    });
  });

  // 1. Public/Admin status check (never exposes credentials or tokens)
  app.get('/api/gmail-relay/status', (_req, res) => {
    const smtp = resolveGmailSmtpConfig();
    const isPermanent = smtp.configured;
    res.json({
      active: Boolean(isPermanent || relayState.accessToken),
      permanent: isPermanent,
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

  // 3c. Admin-only: Verify permanent Gmail SMTP connection and send a test email
  app.post('/api/gmail-relay/test', async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }

    const smtp = resolveGmailSmtpConfig();
    if (!smtp.configured) {
      res.status(400).json({
        ok: false,
        error:
          'Permanent Gmail SMTP is not configured yet. Set GMAIL_SMTP_USER and GMAIL_SMTP_APP_PASSWORD in your environment secrets.',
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
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: {
          user: smtp.user,
          pass: smtp.appPassword,
        },
      });
      await transporter.verify();
      const info = await transporter.sendMail({
        from: `"3D Requests Studio" <${smtp.user}>`,
        to: targetEmail,
        subject: '[3D Requests Studio] Permanent 24/7 Gmail Relay Verified',
        text: `Your permanent 24/7 Gmail SMTP relay is active.\n\nSender: ${smtp.user}\nTarget Inbox: ${targetEmail}\nVerified At: ${new Date().toUTCString()}\n\nAll future client form submissions will be delivered automatically without requiring you to stay signed in.`,
      });
      relayState.lastSentAtMs = Date.now();
      relayState.lastMessageId = String(info.messageId || 'smtp-test');
      relayState.lastError = null;
      persistRelayState();
      res.json({
        ok: true,
        messageId: String(info.messageId || 'smtp-test'),
        emailedTo: targetEmail,
        sender: smtp.user,
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'SMTP verification failed.';
      relayState.lastError = errMsg;
      persistRelayState();
      res.status(500).json({ ok: false, error: errMsg });
    }
  });

  // 3d. Admin-only: Send any existing CRM request via permanent server Gmail SMTP relay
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

    const smtp = resolveGmailSmtpConfig();
    const cleanRecipient = typeof recipientEmail === 'string' ? recipientEmail.trim() : '';
    const targetEmail =
      cleanRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRecipient)
        ? cleanRecipient
        : smtp.recipientEmail;

    const record = buildSanitizedClientRequestRecord(rawRecord, targetEmail);

    if (smtp.configured) {
      try {
        const sent = await sendViaPermanentGmailSmtp(record, targetEmail);
        relayState.lastSentAtMs = Date.now();
        relayState.lastMessageId = sent.messageId;
        relayState.lastError = null;
        persistRelayState();
        res.json({ ok: true, messageId: sent.messageId, emailedTo: targetEmail, mode: 'permanent-smtp' });
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Permanent Gmail SMTP dispatch failed.';
        relayState.lastError = errMsg;
        persistRelayState();
        res.status(500).json({ ok: false, error: errMsg });
        return;
      }
    }

    res.status(400).json({
      ok: false,
      error: 'Permanent Gmail SMTP is not configured on the server.',
    });
  });

  // 4. Automatic background dispatch when any visitor submits a request (24/7 — no admin login required)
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

    const smtp = resolveGmailSmtpConfig();
    // Always lock delivery strictly to the studio owner's configured target email (never visitor-controlled)
    const targetEmail = smtp.recipientEmail;
    const record = buildSanitizedClientRequestRecord(body, targetEmail);

    // Priority 1: Permanent 24/7 Gmail SMTP (Google App Password — never expires, works while logged out)
    if (smtp.configured) {
      try {
        const sent = await sendViaPermanentGmailSmtp(record, targetEmail);
        relayState.lastSentAtMs = Date.now();
        relayState.lastMessageId = sent.messageId;
        relayState.lastError = null;
        persistRelayState();

        res.json({
          ok: true,
          sent: true,
          mode: 'permanent-smtp',
          messageId: sent.messageId,
          emailedTo: targetEmail,
        });
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Permanent Gmail SMTP send failed.';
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
  const PAYPAL_BF60_PRICE_USD = 100;
  const PAYPAL_SECRET_99_PRICE_USD = 0.5;
  const PAYPAL_PROMO_CODE = 'BF60';
  const PAYPAL_SECRET_99_CODES = new Set(['TEST99']);
  const PAYPAL_DEFAULT_CLIENT_ID =
    'BAAd-nziQ99AhvqdT4IgV0IzAMUmoSCyb_J_PnzQfcj3avcX6BEa3ek2l3L_0MQWR_wzM_n2GSEmf6Bmtw';
  const PAYPAL_LIVE_API_BASE = 'https://api-m.paypal.com';
  const PAYPAL_SANDBOX_API_BASE = 'https://api-m.sandbox.paypal.com';

  function resolvePayPalPromoPricing(rawPromo: unknown): {
    promoApplied: string | null;
    discountPercent: number;
    finalAmount: number;
    discountAmount: number;
  } {
    const normalized = typeof rawPromo === 'string' ? rawPromo.trim().toUpperCase() : '';
    if (normalized === PAYPAL_PROMO_CODE) {
      return {
        promoApplied: PAYPAL_PROMO_CODE,
        discountPercent: 60,
        finalAmount: PAYPAL_BF60_PRICE_USD,
        discountAmount: Number((PAYPAL_BASE_PRICE_USD - PAYPAL_BF60_PRICE_USD).toFixed(2)),
      };
    }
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
    const clientId =
      process.env.PAYPAL_CLIENT_ID?.trim() ||
      process.env.VITE_PAYPAL_CLIENT_ID?.trim() ||
      localEnv.PAYPAL_CLIENT_ID ||
      PAYPAL_DEFAULT_CLIENT_ID;
    const clientSecret =
      process.env.PAYPAL_CLIENT_SECRET?.trim() || localEnv.PAYPAL_CLIENT_SECRET || '';
    const mode = (
      process.env.PAYPAL_MODE?.trim() ||
      localEnv.PAYPAL_MODE ||
      'live'
    ).toLowerCase();
    return { clientId, clientSecret, mode };
  }

  async function getPayPalAuth(): Promise<{ accessToken: string; apiBase: string } | null> {
    const { clientId, clientSecret, mode } = resolvePayPalConfig();
    if (!clientId || !clientSecret) return null;

    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const candidateBases =
      mode === 'sandbox'
        ? [PAYPAL_SANDBOX_API_BASE]
        : [PAYPAL_LIVE_API_BASE];

    for (const apiBase of candidateBases) {
      try {
        const tokenRes = await fetch(`${apiBase}/v1/oauth2/token`, {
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
          return { accessToken: data.access_token, apiBase };
        }
      } catch {
        // Try next candidate environment base URL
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
      clientId,
      clientIdConfigured: Boolean(clientId),
      serverSecretConfigured: Boolean(clientSecret),
      promoCode: PAYPAL_PROMO_CODE,
      originalPriceUsd: PAYPAL_BASE_PRICE_USD,
      discountedPriceUsd: PAYPAL_BF60_PRICE_USD,
      discountPercent: 60,
    });
  });

  // Create PayPal Guest Checkout Order (validates redeemable code BF60 or secret 99% code on server)
  app.post('/api/paypal/create-order', async (req, res) => {
    const { promoCode, characterIdea, deliverableStyle, buyerEmail, buyerName } = (req.body ||
      {}) as {
      promoCode?: string;
      characterIdea?: string;
      deliverableStyle?: string;
      buyerEmail?: string;
      buyerName?: string;
    };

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

    if (!orderId || typeof orderId !== 'string') {
      res.status(400).json({ ok: false, error: 'Missing PayPal orderId.' });
      return;
    }

    const { promoApplied, discountPercent, finalAmount, discountAmount } =
      resolvePayPalPromoPricing(promoCode);

    const paypalAuth = await getPayPalAuth();
    if (paypalAuth && !orderId.startsWith('PP-ORD-')) {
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
    app.use(
      express.static(distPath, {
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
      res.sendFile(path.join(distPath, 'index.html'), (err) => {
        if (err) next(err);
      });
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`3D Requests Studio server running on port ${PORT}`);
  });
}

startServer();
