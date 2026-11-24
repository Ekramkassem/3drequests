import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  DEFAULT_REQUEST_RECIPIENT_EMAIL,
  encodeUtf8Base64Url,
  formatClientRequestEmail,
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
  const PORT = 3000;

  app.use(express.json({ limit: '512kb' }));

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

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`3D Requests Studio server running on http://localhost:${PORT}`);
  });
}

startServer();
