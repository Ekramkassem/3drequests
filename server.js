// server.ts
import express from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "gen-lang-client-0696204962",
  appId: "1:833925805499:web:3a61a94356a99191a1409e",
  apiKey: "AIzaSyBbcWtqcF5AIrlhCrDUKPajzd1YikqozQA",
  authDomain: "gen-lang-client-0696204962.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-3drequests-7d53d256-959e-480a-80bb-0ef3726d620d",
  storageBucket: "gen-lang-client-0696204962.firebasestorage.app",
  messagingSenderId: "833925805499",
  measurementId: "",
  oAuthClientId: "833925805499-cq5abt9a485eoakhigu0qf6f2fu3brv7.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/utils/gmailService.ts
var DEFAULT_REQUEST_RECIPIENT_EMAIL = "yosiffathy2012@gmail.com";
var CLIENT_REQUEST_LIMITS = {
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
  DESC_MAX: 4e3,
  FILE_NAME_MAX: 240,
  FILE_DATA_URL_MAX: 26e4,
  NAME_MAX: 120,
  EMAIL_MAX: 160,
  COMPANY_MAX: 160,
  CHANNEL_MAX: 180,
  GMAIL_ID_MAX: 128,
  EMAIL_ERROR_MAX: 400
};
var VALID_IMAGE_DATA_URL_REGEX = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
function sanitizeImageAttachmentDataUrl(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > CLIENT_REQUEST_LIMITS.FILE_DATA_URL_MAX) return "";
  return VALID_IMAGE_DATA_URL_REGEX.test(trimmed) ? trimmed : "";
}
function escapeHtml(raw) {
  return raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function sanitizeEmailHeader(raw) {
  return raw.replace(/[\r\n]+/g, " ").trim();
}
function encodeUtf8Base64Url(input) {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  const chunkSize = 32768;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function encodeRfc2047Subject(subject) {
  const clean = sanitizeEmailHeader(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}
function parseDataUrlForMimeAttachment(dataUrl, rawName, referenceCode) {
  const safeUrl = sanitizeImageAttachmentDataUrl(dataUrl);
  if (!safeUrl) return null;
  const match = safeUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mimeType = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  const base64Payload = match[2];
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const baseLabel = (rawName || `reference-${referenceCode}`).split(" (")[0].replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.(png|jpe?g|webp|gif)$/i, "").slice(0, 72) || `reference-${referenceCode}`;
  const cleanFilename = `${baseLabel}.${ext}`;
  const chunks = [];
  for (let i = 0; i < base64Payload.length; i += 76) {
    chunks.push(base64Payload.slice(i, i + 76));
  }
  return {
    mimeType,
    base64Payload,
    wrappedBase64: chunks.join("\r\n"),
    cleanFilename,
    contentId: `refimg_${referenceCode.replace(/[^a-zA-Z0-9]/g, "")}@3drequests.studio`
  };
}
function formatClientRequestEmail(req, recipientEmail = DEFAULT_REQUEST_RECIPIENT_EMAIL) {
  const to = sanitizeEmailHeader(recipientEmail || req.emailedTo || DEFAULT_REQUEST_RECIPIENT_EMAIL);
  const replyTo = sanitizeEmailHeader(req.email || "");
  const sector = sanitizeEmailHeader(req.sectorLabel || req.projectType || "Custom 3D");
  const clientName = sanitizeEmailHeader(req.name || "Client");
  const sourceLabel = req.source === "request-modal" ? "5-Step Design Configurator" : "Contact Briefing Form";
  const subject = `[3D Requests \xB7 ${req.referenceCode}] ${sector} Brief from ${clientName}`;
  const addonsList = req.addons && req.addons.length > 0 ? req.addons.join(", ") : "Core Sprint Only";
  const submittedAt = new Date(req.createdAtMs || Date.now()).toUTCString();
  const parsedImageAttachment = parseDataUrlForMimeAttachment(
    req.fileAttachmentDataUrl,
    req.fileAttachmentName,
    req.referenceCode
  );
  const textLines = [
    `3D REQUESTS STUDIO \u2014 NEW CLIENT REQUEST (${req.referenceCode})`,
    `============================================================`,
    `Source:            ${sourceLabel}`,
    `Portfolio Sector:  ${req.sectorLabel} (${req.sectorId})`,
    `Project Type:      ${req.projectType}`,
    req.executionTier ? `Scope Tier:        ${req.executionTier}` : null,
    `Power-Up Add-Ons:  ${addonsList}`,
    `Estimated Budget:  ${req.budgetRange || "Not specified"}`,
    `Desired Timeline:  ${req.desiredTimeline || "Not specified"}`,
    `Mutual NDA:        ${req.requiresNda ? "Requested prior to file inspection" : "Not requested"}`,
    req.fileAttachmentName ? `Attachment:        ${req.fileAttachmentName}${parsedImageAttachment ? ` [Attached as ${parsedImageAttachment.cleanFilename} & saved to Firestore DB]` : ""}` : null,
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
    `Dispatched via 3D Requests Studio Gmail Integration`
  ].filter((line) => line !== null).join("\n");
  const safeRef = escapeHtml(req.referenceCode);
  const safeSource = escapeHtml(sourceLabel);
  const safeSector = escapeHtml(req.sectorLabel || req.projectType);
  const safeProjectType = escapeHtml(req.projectType);
  const safeTier = escapeHtml(req.executionTier || "Standard Studio Brief");
  const safeAddons = req.addons && req.addons.length > 0 ? req.addons.map(
    (a) => `<span style="display:inline-block;margin:2px 6px 2px 0;padding:4px 10px;border-radius:6px;background:#1d1b1d;border:1px solid #322e30;color:#fcfcfc;font-size:12px;">${escapeHtml(a)}</span>`
  ).join("") : '<span style="color:#8e8d8d;">Core sprint deliverables</span>';
  const safeBudget = escapeHtml(req.budgetRange || "Custom / Flexible");
  const safeTimeline = escapeHtml(req.desiredTimeline || "Standard");
  const safeName = escapeHtml(req.name);
  const safeEmail = escapeHtml(req.email);
  const safeCompany = escapeHtml(req.company || "Independent / Not specified");
  const safeChannel = escapeHtml(req.preferredChannel || "Direct Email");
  const safeFile = escapeHtml(req.fileAttachmentName || "None attached");
  const safeNarrative = escapeHtml(req.projectDescription).replace(/\n/g, "<br />");
  const safeNda = req.requiresNda ? "Mutual NDA Requested" : "Standard Confidentiality";
  const safeTimestamp = escapeHtml(submittedAt);
  const inlineImageHtml = parsedImageAttachment ? `<div style="margin-top:20px;padding:16px;background:#0b0b0d;border:1px solid #242224;border-radius:10px;">
         <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.4px;color:#22d3ee;font-weight:700;margin-bottom:10px;">
           Uploaded Reference Image (${escapeHtml(parsedImageAttachment.cleanFilename)})
         </div>
         <img src="cid:${parsedImageAttachment.contentId}" alt="${escapeHtml(parsedImageAttachment.cleanFilename)}" style="max-width:100%;height:auto;border-radius:8px;border:1px solid #282628;display:block;" />
       </div>` : "";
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
  const altBoundary = `=_3dr_alt_${req.referenceCode.replace(/[^a-zA-Z0-9]/g, "")}_${Date.now()}`;
  let rawMime;
  if (parsedImageAttachment) {
    const mixedBoundary = `=_3dr_mix_${req.referenceCode.replace(/[^a-zA-Z0-9]/g, "")}_${Date.now()}`;
    rawMime = [
      `To: ${to}`,
      replyTo ? `Reply-To: ${replyTo}` : null,
      `Subject: ${encodeRfc2047Subject(subject)}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
      "",
      `--${mixedBoundary}`,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      "",
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      textLines,
      "",
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      htmlBody,
      "",
      `--${altBoundary}--`,
      "",
      `--${mixedBoundary}`,
      `Content-Type: ${parsedImageAttachment.mimeType}; name="${parsedImageAttachment.cleanFilename}"`,
      "Content-Transfer-Encoding: base64",
      `Content-ID: <${parsedImageAttachment.contentId}>`,
      `Content-Disposition: attachment; filename="${parsedImageAttachment.cleanFilename}"`,
      "",
      parsedImageAttachment.wrappedBase64,
      "",
      `--${mixedBoundary}--`
    ].filter((line) => line !== null).join("\r\n");
  } else {
    rawMime = [
      `To: ${to}`,
      replyTo ? `Reply-To: ${replyTo}` : null,
      `Subject: ${encodeRfc2047Subject(subject)}`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      "",
      `--${altBoundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      textLines,
      "",
      `--${altBoundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: 8bit",
      "",
      htmlBody,
      "",
      `--${altBoundary}--`
    ].filter((line) => line !== null).join("\r\n");
  }
  const mailtoHref = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(textLines)}`;
  return {
    to,
    replyTo,
    subject,
    textBody: textLines,
    htmlBody,
    rawMime,
    mailtoHref
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var BOOTSTRAP_ADMIN_EMAIL = "yosiffathy2020@gmail.com";
var GMAIL_RELAY_FILE = path.join(__dirname, ".studio-gmail-relay.json");
var adminApp = getApps().length ? getApp() : initializeApp({
  projectId: firebase_applet_config_default.projectId
});
var adminAuth = getAuth(adminApp);
function loadRelayState() {
  try {
    if (fs.existsSync(GMAIL_RELAY_FILE)) {
      const raw = fs.readFileSync(GMAIL_RELAY_FILE, "utf-8");
      const parsed = JSON.parse(raw);
      return {
        accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : null,
        connectedEmail: typeof parsed.connectedEmail === "string" ? parsed.connectedEmail : null,
        recipientEmail: typeof parsed.recipientEmail === "string" && parsed.recipientEmail.includes("@") ? parsed.recipientEmail : DEFAULT_REQUEST_RECIPIENT_EMAIL,
        updatedAtMs: typeof parsed.updatedAtMs === "number" ? parsed.updatedAtMs : null,
        lastSentAtMs: typeof parsed.lastSentAtMs === "number" ? parsed.lastSentAtMs : null,
        lastMessageId: typeof parsed.lastMessageId === "string" ? parsed.lastMessageId : null,
        lastError: typeof parsed.lastError === "string" ? parsed.lastError : null
      };
    }
  } catch {
  }
  return {
    accessToken: null,
    connectedEmail: null,
    recipientEmail: DEFAULT_REQUEST_RECIPIENT_EMAIL,
    updatedAtMs: null,
    lastSentAtMs: null,
    lastMessageId: null,
    lastError: null
  };
}
var relayState = loadRelayState();
function persistRelayState() {
  try {
    fs.writeFileSync(GMAIL_RELAY_FILE, JSON.stringify(relayState, null, 2), {
      mode: 384
    });
  } catch {
  }
}
async function verifyStudioAdminBearer(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { ok: false, error: "Missing Authorization Bearer ID token." };
  }
  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    return { ok: false, error: "Empty Firebase ID token." };
  }
  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.email_verified) {
      return { ok: false, error: "Verified Google email required." };
    }
    if (decoded.email?.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) {
      return { ok: false, error: "Only the Studio Admin can configure the Gmail relay." };
    }
    return { ok: true, email: decoded.email };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid Firebase ID token."
    };
  }
}
async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  const PORT = Number(process.env.PORT) || 3e3;
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", (_req, res) => {
    const { clientId, clientSecret, mode } = resolvePayPalConfig();
    res.json({
      ok: true,
      env: process.env.NODE_ENV || "development",
      paypalMode: mode,
      paypalConfigured: Boolean(clientId && clientSecret),
      gmailRelayActive: Boolean(relayState.accessToken)
    });
  });
  app.get("/api/gmail-relay/status", (_req, res) => {
    res.json({
      active: Boolean(relayState.accessToken),
      connectedEmail: relayState.connectedEmail,
      recipientEmail: relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL,
      updatedAtMs: relayState.updatedAtMs,
      lastSentAtMs: relayState.lastSentAtMs,
      lastMessageId: relayState.lastMessageId,
      lastError: relayState.lastError
    });
  });
  app.post("/api/gmail-relay/connect", async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }
    const { accessToken, connectedEmail, recipientEmail } = req.body;
    if (!accessToken || typeof accessToken !== "string" || accessToken.length < 16) {
      res.status(400).json({ ok: false, error: "Valid Gmail OAuth accessToken is required." });
      return;
    }
    let verifiedGmailAddress = typeof connectedEmail === "string" && connectedEmail.includes("@") ? connectedEmail.trim() : authCheck.email || BOOTSTRAP_ADMIN_EMAIL;
    try {
      const profileRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
        headers: { Authorization: `Bearer ${accessToken}` }
      });
      if (profileRes.ok) {
        const profileData = await profileRes.json();
        if (profileData.emailAddress) {
          verifiedGmailAddress = profileData.emailAddress;
        }
      }
    } catch {
    }
    relayState = {
      ...relayState,
      accessToken,
      connectedEmail: verifiedGmailAddress,
      recipientEmail: typeof recipientEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail.trim()) ? recipientEmail.trim() : relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL,
      updatedAtMs: Date.now(),
      lastError: null
    };
    persistRelayState();
    res.json({
      ok: true,
      active: true,
      connectedEmail: relayState.connectedEmail,
      recipientEmail: relayState.recipientEmail,
      updatedAtMs: relayState.updatedAtMs
    });
  });
  app.post("/api/gmail-relay/disconnect", async (req, res) => {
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
      lastError: null
    };
    persistRelayState();
    res.json({ ok: true, active: false });
  });
  app.post("/api/client-requests/auto-send", async (req, res) => {
    const body = req.body;
    if (!body || typeof body.name !== "string" || body.name.trim().length < 2 || typeof body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) || typeof body.projectDescription !== "string" || body.projectDescription.trim().length < 15) {
      res.status(400).json({ ok: false, sent: false, error: "Invalid client request payload." });
      return;
    }
    if (!relayState.accessToken) {
      res.json({
        ok: true,
        sent: false,
        reason: "relay_not_connected"
      });
      return;
    }
    const targetEmail = relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;
    const record = {
      id: String(body.id || `req-${Date.now()}`).slice(0, 96),
      referenceCode: String(body.referenceCode || "REQ-000000").slice(0, 32),
      source: body.source === "request-modal" ? "request-modal" : "contact-form",
      sectorId: String(body.sectorId || "product").slice(0, 64),
      sectorLabel: String(body.sectorLabel || "Product Design").slice(0, 80),
      projectType: String(body.projectType || "Product Design").slice(0, 120),
      executionTier: body.executionTier ? String(body.executionTier).slice(0, 80) : void 0,
      addons: Array.isArray(body.addons) ? body.addons.map((a) => String(a).slice(0, 120)).slice(0, 20) : [],
      budgetRange: String(body.budgetRange || "").slice(0, 120),
      desiredTimeline: String(body.desiredTimeline || "").slice(0, 120),
      projectDescription: String(body.projectDescription || "").slice(0, 4e3),
      fileAttachmentName: body.fileAttachmentName ? String(body.fileAttachmentName).slice(0, 240) : void 0,
      fileAttachmentDataUrl: sanitizeImageAttachmentDataUrl(body.fileAttachmentDataUrl) || void 0,
      requiresNda: Boolean(body.requiresNda),
      name: String(body.name || "").slice(0, 120),
      email: String(body.email || "").slice(0, 160),
      company: body.company ? String(body.company).slice(0, 160) : void 0,
      preferredChannel: body.preferredChannel ? String(body.preferredChannel).slice(0, 180) : void 0,
      status: "new",
      emailStatus: "pending",
      emailedTo: targetEmail,
      createdAtMs: typeof body.createdAtMs === "number" ? body.createdAtMs : Date.now()
    };
    try {
      const formatted = formatClientRequestEmail(record, targetEmail);
      const gmailRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${relayState.accessToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          raw: encodeUtf8Base64Url(formatted.rawMime)
        })
      });
      if (!gmailRes.ok) {
        const errJson = await gmailRes.json().catch(() => null);
        const errMsg = errJson?.error?.message || `Gmail API returned HTTP ${gmailRes.status}.`;
        relayState.lastError = errMsg;
        if (gmailRes.status === 401) {
          relayState.accessToken = null;
        }
        persistRelayState();
        res.json({
          ok: false,
          sent: false,
          error: errMsg
        });
        return;
      }
      const sentData = await gmailRes.json();
      relayState.lastSentAtMs = Date.now();
      relayState.lastMessageId = sentData.id || "sent";
      relayState.lastError = null;
      persistRelayState();
      res.json({
        ok: true,
        sent: true,
        messageId: sentData.id || "sent",
        emailedTo: targetEmail
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Background Gmail send failed.";
      relayState.lastError = errMsg;
      persistRelayState();
      res.json({
        ok: false,
        sent: false,
        error: errMsg
      });
    }
  });
  const ENV_LOCAL_FILE = path.join(__dirname, ".env.local");
  function readLocalEnvOverrides() {
    const out = {};
    try {
      if (fs.existsSync(ENV_LOCAL_FILE)) {
        const lines = fs.readFileSync(ENV_LOCAL_FILE, "utf-8").split(/\r?\n/);
        for (const raw of lines) {
          const line = raw.trim();
          if (!line || line.startsWith("#")) continue;
          const eqIdx = line.indexOf("=");
          if (eqIdx > 0) {
            const key = line.slice(0, eqIdx).trim();
            const val = line.slice(eqIdx + 1).trim();
            if (key && val) out[key] = val;
          }
        }
      }
    } catch {
    }
    return out;
  }
  const PAYPAL_BASE_PRICE_USD = 250;
  const PAYPAL_BF60_PRICE_USD = 100;
  const PAYPAL_SECRET_99_PRICE_USD = 0.5;
  const PAYPAL_PROMO_CODE = "BF60";
  const PAYPAL_SECRET_99_CODES = /* @__PURE__ */ new Set(["TEST99"]);
  const PAYPAL_DEFAULT_CLIENT_ID = "BAAd-nziQ99AhvqdT4IgV0IzAMUmoSCyb_J_PnzQfcj3avcX6BEa3ek2l3L_0MQWR_wzM_n2GSEmf6Bmtw";
  const PAYPAL_LIVE_API_BASE = "https://api-m.paypal.com";
  const PAYPAL_SANDBOX_API_BASE = "https://api-m.sandbox.paypal.com";
  function resolvePayPalPromoPricing(rawPromo) {
    const normalized = typeof rawPromo === "string" ? rawPromo.trim().toUpperCase() : "";
    if (normalized === PAYPAL_PROMO_CODE) {
      return {
        promoApplied: PAYPAL_PROMO_CODE,
        discountPercent: 60,
        finalAmount: PAYPAL_BF60_PRICE_USD,
        discountAmount: Number((PAYPAL_BASE_PRICE_USD - PAYPAL_BF60_PRICE_USD).toFixed(2))
      };
    }
    if (PAYPAL_SECRET_99_CODES.has(normalized)) {
      return {
        promoApplied: normalized,
        discountPercent: 99,
        finalAmount: PAYPAL_SECRET_99_PRICE_USD,
        discountAmount: Number((PAYPAL_BASE_PRICE_USD - PAYPAL_SECRET_99_PRICE_USD).toFixed(2))
      };
    }
    return {
      promoApplied: null,
      discountPercent: 0,
      finalAmount: PAYPAL_BASE_PRICE_USD,
      discountAmount: 0
    };
  }
  function resolvePayPalConfig() {
    const localEnv = readLocalEnvOverrides();
    const clientId = process.env.PAYPAL_CLIENT_ID?.trim() || process.env.VITE_PAYPAL_CLIENT_ID?.trim() || localEnv.PAYPAL_CLIENT_ID || PAYPAL_DEFAULT_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim() || localEnv.PAYPAL_CLIENT_SECRET || "";
    const mode = (process.env.PAYPAL_MODE?.trim() || localEnv.PAYPAL_MODE || "live").toLowerCase();
    return { clientId, clientSecret, mode };
  }
  async function getPayPalAuth() {
    const { clientId, clientSecret, mode } = resolvePayPalConfig();
    if (!clientId || !clientSecret) return null;
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    const candidateBases = mode === "sandbox" ? [PAYPAL_SANDBOX_API_BASE] : [PAYPAL_LIVE_API_BASE];
    for (const apiBase of candidateBases) {
      try {
        const tokenRes = await fetch(`${apiBase}/v1/oauth2/token`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${auth}`,
            "Content-Type": "application/x-www-form-urlencoded"
          },
          body: "grant_type=client_credentials"
        });
        if (!tokenRes.ok) continue;
        const data = await tokenRes.json();
        if (data.access_token) {
          return { accessToken: data.access_token, apiBase };
        }
      } catch {
      }
    }
    return null;
  }
  app.get("/api/paypal/config", (_req, res) => {
    const { clientId, clientSecret } = resolvePayPalConfig();
    res.json({
      ok: true,
      mode: "live",
      clientId,
      clientIdConfigured: Boolean(clientId),
      serverSecretConfigured: Boolean(clientSecret),
      promoCode: PAYPAL_PROMO_CODE,
      originalPriceUsd: PAYPAL_BASE_PRICE_USD,
      discountedPriceUsd: PAYPAL_BF60_PRICE_USD,
      discountPercent: 60
    });
  });
  app.post("/api/paypal/create-order", async (req, res) => {
    const { promoCode, characterIdea, deliverableStyle, buyerEmail, buyerName } = req.body || {};
    const { promoApplied, discountPercent, finalAmount, discountAmount } = resolvePayPalPromoPricing(promoCode);
    const paypalAuth = await getPayPalAuth();
    if (paypalAuth) {
      try {
        const orderRes = await fetch(`${paypalAuth.apiBase}/v2/checkout/orders`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${paypalAuth.accessToken}`,
            "Content-Type": "application/json",
            Prefer: "return=representation"
          },
          body: JSON.stringify({
            intent: "CAPTURE",
            purchase_units: [
              {
                reference_id: `BF-CHAR-${Date.now()}`,
                description: `3D Character Design & Sculpting (${deliverableStyle || "Custom 3D Character"})${promoApplied ? ` [Code ${promoApplied} - ${discountPercent}% OFF]` : ""}`.slice(0, 120),
                amount: {
                  currency_code: "USD",
                  value: finalAmount.toFixed(2)
                }
              }
            ],
            application_context: {
              brand_name: "3D Requests Studio",
              user_action: "PAY_NOW",
              shipping_preference: "NO_SHIPPING"
            }
          })
        });
        const orderData = await orderRes.json().catch(() => null);
        if (!orderRes.ok || !orderData?.id) {
          const detailMsg = orderData?.details?.[0]?.description || orderData?.message || `PayPal create-order failed (HTTP ${orderRes.status}).`;
          res.status(orderRes.status || 500).json({
            ok: false,
            error: detailMsg
          });
          return;
        }
        res.json({
          ok: true,
          orderId: orderData.id,
          status: orderData.status || "CREATED",
          mode: "live",
          originalAmount: PAYPAL_BASE_PRICE_USD,
          discountAmount,
          discountPercent,
          amount: finalAmount,
          currency: "USD",
          promoApplied,
          buyerName: typeof buyerName === "string" ? buyerName.slice(0, 120) : "",
          buyerEmail: typeof buyerEmail === "string" ? buyerEmail.slice(0, 160) : "",
          summary: typeof characterIdea === "string" ? characterIdea.slice(0, 200) : ""
        });
        return;
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : "Network error while creating PayPal order."
        });
        return;
      }
    }
    res.status(500).json({
      ok: false,
      error: "Unable to authenticate with PayPal Live API. Please verify PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET."
    });
  });
  app.post("/api/paypal/capture-order", async (req, res) => {
    const { orderId, promoCode, payerEmail, paymentMethod } = req.body || {};
    if (!orderId || typeof orderId !== "string") {
      res.status(400).json({ ok: false, error: "Missing PayPal orderId." });
      return;
    }
    const { promoApplied, discountPercent, finalAmount, discountAmount } = resolvePayPalPromoPricing(promoCode);
    const paypalAuth = await getPayPalAuth();
    if (paypalAuth && !orderId.startsWith("PP-ORD-")) {
      try {
        const capRes = await fetch(
          `${paypalAuth.apiBase}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${paypalAuth.accessToken}`,
              "Content-Type": "application/json",
              Prefer: "return=representation"
            },
            body: "{}"
          }
        );
        const capData = await capRes.json().catch(() => null);
        if (!capRes.ok) {
          const issueCode = capData?.details?.[0]?.issue || "";
          const rawDesc = capData?.details?.[0]?.description || capData?.message || `PayPal payment capture failed (HTTP ${capRes.status}).`;
          res.status(capRes.status || 422).json({
            ok: false,
            issue: issueCode,
            error: rawDesc
          });
          return;
        }
        const realCaptureId = capData?.purchase_units?.[0]?.payments?.captures?.[0]?.id || capData?.id || `CAP-${Date.now()}`;
        res.json({
          ok: true,
          orderId,
          captureId: realCaptureId,
          status: capData?.status || "COMPLETED",
          payerEmail: capData?.payer?.email_address || (typeof payerEmail === "string" ? payerEmail.slice(0, 160) : ""),
          paymentMethod: paymentMethod || "PayPal Official Checkout",
          amount: finalAmount,
          originalAmount: PAYPAL_BASE_PRICE_USD,
          discountAmount,
          discountPercent,
          currency: "USD",
          promoApplied,
          paidAtMs: Date.now()
        });
        return;
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : "Network error while capturing PayPal order."
        });
        return;
      }
    }
    res.status(500).json({
      ok: false,
      error: "Unable to authenticate with PayPal Live API to capture this order."
    });
  });
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = fs.existsSync(path.join(__dirname, "dist")) ? path.join(__dirname, "dist") : path.join(process.cwd(), "dist");
    app.use(
      express.static(distPath, {
        maxAge: "7d",
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-cache");
          }
        }
      })
    );
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) {
        res.status(404).json({ ok: false, error: "API route not found." });
        return;
      }
      res.sendFile(path.join(distPath, "index.html"), (err) => {
        if (err) next(err);
      });
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`3D Requests Studio server running on port ${PORT}`);
  });
}
startServer();
