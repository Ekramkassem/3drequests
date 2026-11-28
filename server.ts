import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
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

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const { clientId, clientSecret, mode } = resolvePayPalConfig();
    res.json({
      ok: true,
      env: process.env.NODE_ENV || 'development',
      paypalMode: mode,
      paypalConfigured: Boolean(clientId && clientSecret),
      gmailRelayActive: Boolean(relayState.accessToken),
    });
  });

  // 1. Public/Admin status check (never exposes the raw access token)
  app.get('/api/gmail-relay/status', (_req, res) => {
    res.json({
      active: Boolean(relayState.accessToken),
      connectedEmail: relayState.connectedEmail,
      recipientEmail: relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL,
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

  // 4. Automatic background dispatch when any visitor submits a request
  app.post('/api/client-requests/auto-send', async (req, res) => {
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

    if (!relayState.accessToken) {
      res.json({
        ok: true,
        sent: false,
        reason: 'relay_not_connected',
      });
      return;
    }

    const targetEmail = relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;
    const record: ClientRequestRecord = {
      id: String(body.id || `req-${Date.now()}`).slice(0, 96),
      referenceCode: String(body.referenceCode || 'REQ-000000').slice(0, 32),
      source: body.source === 'request-modal' ? 'request-modal' : 'contact-form',
      sectorId: String(body.sectorId || 'product').slice(0, 64),
      sectorLabel: String(body.sectorLabel || 'Product Design').slice(0, 80),
      projectType: String(body.projectType || 'Product Design').slice(0, 120),
      executionTier: body.executionTier ? String(body.executionTier).slice(0, 80) : undefined,
      addons: Array.isArray(body.addons) ? body.addons.map((a) => String(a).slice(0, 120)).slice(0, 20) : [],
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
          // Token expired; mark inactive so admin sees it needs re-auth in CRM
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
            const val = line.slice(eqIdx + 1).trim();
            if (key && val) out[key] = val;
          }
        }
      }
    } catch {
      // Ignore read errors
    }
    return out;
  }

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
          if (filePath.endsWith('.html')) {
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
