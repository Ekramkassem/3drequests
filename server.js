// server.ts
import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import crypto2 from "crypto";
import { fileURLToPath } from "url";
import nodemailer from "nodemailer";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "gen-lang-client-0696204962",
  appId: "1:833925805499:web:3a61a94356a99191a1409e",
  apiKey: "AIzaSyBbcWtqcF5AIrlhCrDUKPajzd1YikqozQA",
  authDomain: "gen-lang-client-0696204962.firebaseapp.com",
  storageBucket: "gen-lang-client-0696204962.firebasestorage.app",
  messagingSenderId: "833925805499",
  measurementId: "",
  oAuthClientId: "833925805499-cq5abt9a485eoakhigu0qf6f2fu3brv7.apps.googleusercontent.com",
  recaptchaSiteKey: "",
  firestoreDatabaseId: "ai-studio-3drequests-7d53d256-959e-480a-80bb-0ef3726d620d"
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
function formatClientConfirmationEmail(req, studioContactEmail = "info@3drequests.com") {
  const to = sanitizeEmailHeader(req.email || "");
  const replyTo = sanitizeEmailHeader(studioContactEmail);
  const safeClientName = escapeHtml(req.name || "Valued Client");
  const safeRef = escapeHtml(req.referenceCode || "REQ-000000");
  const safeSector = escapeHtml(req.sectorLabel || req.projectType || "Custom 3D Design");
  const safeProjectType = escapeHtml(req.projectType || req.sectorLabel || "3D Modeling");
  const safeBudget = escapeHtml(req.budgetRange || "Custom Quote");
  const safeTimeline = escapeHtml(req.desiredTimeline || "Standard Sprint");
  const safeStudioEmail = escapeHtml(studioContactEmail);
  const safeBriefSnippet = escapeHtml((req.projectDescription || "").slice(0, 600)).replace(
    /\n/g,
    "<br />"
  );
  const subject = `[3D Requests \xB7 ${req.referenceCode}] We Received Your Design Request (${sanitizeEmailHeader(
    req.sectorLabel || req.projectType || "3D Project"
  )})`;
  const textBody = [
    `Hello ${req.name || "there"},`,
    ``,
    `Thank you for reaching out to 3D Requests Studio! We have received your project request and logged it under reference code ${req.referenceCode}.`,
    ``,
    `REQUEST SUMMARY`,
    `---------------`,
    `Reference Code:  ${req.referenceCode}`,
    `Service / Sector: ${req.sectorLabel || req.projectType}`,
    `Budget Range:    ${req.budgetRange || "Custom"}`,
    `Timeline:        ${req.desiredTimeline || "Standard"}`,
    req.requiresNda ? `NDA Protection:  Mutual NDA requested` : null,
    ``,
    `What happens next?`,
    `Our senior 3D engineering team is reviewing your brief and reference specifications. You will receive a direct response from ${studioContactEmail} with scope confirmation, milestone dates, and next steps.`,
    ``,
    `Best regards,`,
    `3D Requests Studio`,
    `${studioContactEmail} \xB7 https://3drequests.com`
  ].filter((line) => line !== null).join("\n");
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
    htmlBody
  };
}
function formatBuyerInvoiceEmail(receipt, downloadVaultUrl, studioContactEmail = "info@3drequests.com") {
  const to = sanitizeEmailHeader(receipt.buyerEmail || "");
  const replyTo = sanitizeEmailHeader(studioContactEmail);
  const safeBuyerName = escapeHtml(receipt.buyerName || "Valued Client");
  const safeProductName = escapeHtml(receipt.productName || "3D Studio Asset");
  const safeOrderId = escapeHtml(receipt.orderId);
  const safeCaptureId = escapeHtml(receipt.captureId || receipt.orderId);
  const safeMethod = escapeHtml(receipt.paymentMethod || "PayPal Official Checkout");
  const safePaidDate = escapeHtml(new Date(receipt.paidAtMs || Date.now()).toUTCString());
  const safeStudioEmail = escapeHtml(studioContactEmail);
  let safeDownloadHref = "https://3drequests.com";
  try {
    const parsed = new URL(downloadVaultUrl);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      safeDownloadHref = parsed.toString();
    }
  } catch {
    safeDownloadHref = "https://3drequests.com";
  }
  const escapedHref = escapeHtml(safeDownloadHref);
  const subtotalStr = `$${(Number(receipt.subtotalUsd) || 0).toFixed(2)}`;
  const taxStr = `$${(Number(receipt.taxAmountUsd) || 0).toFixed(2)}`;
  const totalStr = `$${(Number(receipt.totalUsd) || 0).toFixed(2)} USD`;
  const subject = `[3D Requests \xB7 Invoice] ${sanitizeEmailHeader(
    receipt.productName
  )} (${sanitizeEmailHeader(receipt.orderId)})`;
  const textBody = [
    `3D REQUESTS STUDIO \u2014 OFFICIAL PAYMENT INVOICE & 3D DOWNLOAD VAULT`,
    `===================================================================`,
    `Thank you, ${receipt.buyerName || "Valued Client"}! Your PayPal payment has been verified.`,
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
    `3D Requests Studio \xB7 https://3drequests.com`
  ].join("\n");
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
    htmlBody
  };
}

// src/utils/driveProxyHelpers.ts
var ALLOWED_DRIVE_HOSTS = /* @__PURE__ */ new Set([
  "drive.usercontent.google.com",
  "drive.google.com",
  "docs.google.com"
]);
function decodeBasicHtmlEntities(value) {
  return value.replace(/&amp;/gi, "&").replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");
}
function isAllowedDriveHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" && ALLOWED_DRIVE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}
function extractDriveConfirmDownloadUrl(html, fileId) {
  if (!html || typeof html !== "string") return null;
  const formMatch = html.match(/<form[^>]*\bid=["']download-form["'][^>]*>[\s\S]*?<\/form>/i) || html.match(/<form[^>]*action=["']([^"']*drive\.(?:usercontent\.)?google\.com[^"']*)["'][^>]*>[\s\S]*?<\/form>/i);
  if (formMatch) {
    const formHtml = formMatch[0];
    const actionMatch = formHtml.match(/\baction=["']([^"']+)["']/i);
    if (actionMatch?.[1]) {
      const actionRaw = decodeBasicHtmlEntities(actionMatch[1].trim());
      if (isAllowedDriveHttpsUrl(actionRaw)) {
        const target = new URL(actionRaw);
        const inputRegex = /<input\b[^>]*>/gi;
        let inputTag;
        while ((inputTag = inputRegex.exec(formHtml)) !== null) {
          const tag = inputTag[0];
          const nameMatch = tag.match(/\bname=["']([^"']+)["']/i);
          const valMatch = tag.match(/\bvalue=["']([^"']*)["']/i);
          if (nameMatch?.[1]) {
            const key = nameMatch[1].trim();
            const val = valMatch ? decodeBasicHtmlEntities(valMatch[1]) : "";
            if (val && /^[a-zA-Z0-9_.-]{1,40}$/.test(key)) {
              target.searchParams.set(key, val);
            }
          }
        }
        if (!target.searchParams.get("id")) {
          target.searchParams.set("id", fileId);
        }
        if (!target.searchParams.get("export")) {
          target.searchParams.set("export", "download");
        }
        if (isAllowedDriveHttpsUrl(target.toString())) {
          return target.toString();
        }
      }
    }
  }
  const directJsonMatch = html.match(/"downloadUrl"\s*:\s*"(https:\/\/[^"]+)"/i);
  if (directJsonMatch?.[1]) {
    const unescaped = directJsonMatch[1].replace(/\\u003d/gi, "=").replace(/\\u0026/gi, "&").replace(/\\\//g, "/");
    if (isAllowedDriveHttpsUrl(unescaped)) {
      return unescaped;
    }
  }
  const confirmMatch = html.match(/[?&]confirm=([a-zA-Z0-9_-]{1,64})/i);
  const uuidMatch = html.match(/[?&]uuid=([a-zA-Z0-9_-]{4,128})/i);
  if (confirmMatch?.[1] || uuidMatch?.[1]) {
    const target = new URL("https://drive.usercontent.google.com/download");
    target.searchParams.set("id", fileId);
    target.searchParams.set("export", "download");
    target.searchParams.set("confirm", confirmMatch?.[1] || "t");
    if (uuidMatch?.[1]) {
      target.searchParams.set("uuid", uuidMatch[1]);
    }
    return target.toString();
  }
  return null;
}
function sanitizeSafeReturnOrigin(rawOrigin, fallbackOrigin = "https://3drequests.com") {
  const tryParse = (candidate) => {
    if (!candidate || typeof candidate !== "string") return null;
    try {
      const u = new URL(candidate.trim());
      if (u.protocol !== "https:" && u.protocol !== "http:") return null;
      return u.origin;
    } catch {
      return null;
    }
  };
  return tryParse(rawOrigin) || tryParse(fallbackOrigin) || "https://3drequests.com";
}
function extractPayPalApprovalUrl(links) {
  if (!Array.isArray(links)) return null;
  const preferredOrder = ["payer-action", "approve"];
  for (const relName of preferredOrder) {
    const match = links.find(
      (l) => typeof l?.rel === "string" && l.rel.toLowerCase() === relName && typeof l.href === "string"
    );
    if (match?.href) {
      try {
        const u = new URL(match.href);
        if (u.protocol === "https:" && (u.hostname.toLowerCase() === "paypal.com" || u.hostname.toLowerCase().endsWith(".paypal.com"))) {
          return u.toString();
        }
      } catch {
      }
    }
  }
  return null;
}

// src/utils/paymentVerification.ts
import crypto from "crypto";
function normalizeSlugForToken(rawSlug) {
  return String(rawSlug || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 80);
}
function signDownloadToken(orderId, productSlug, secret) {
  const cleanOrder = String(orderId || "").trim();
  const cleanSlug = normalizeSlugForToken(productSlug);
  if (!cleanOrder || !cleanSlug || !secret) return "";
  return crypto.createHmac("sha256", secret).update(`${cleanOrder}:${cleanSlug}`).digest("base64url");
}
function verifyDownloadToken(token, orderId, productSlug, secret) {
  if (!token || !orderId || !productSlug || !secret) return false;
  const expected = signDownloadToken(orderId, productSlug, secret);
  if (!expected) return false;
  const a = Buffer.from(token.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
function validateCompletedPayPalCapture(orderPayload, expectedMinAmountUsd) {
  if (!orderPayload || typeof orderPayload !== "object") {
    return { ok: false, error: "Empty or invalid response from PayPal Orders API." };
  }
  const data = orderPayload;
  const orderStatus = String(data.status || "").toUpperCase();
  if (orderStatus !== "COMPLETED") {
    return {
      ok: false,
      paypalStatus: orderStatus || "UNKNOWN",
      error: `PayPal has not completed this payment yet (order status: ${orderStatus || "UNKNOWN"}).`
    };
  }
  const unit = data.purchase_units?.[0];
  const captures = unit?.payments?.captures || [];
  const completedCapture = captures.find(
    (c) => String(c?.status || "").toUpperCase() === "COMPLETED"
  );
  if (!completedCapture) {
    const firstCaptureStatus = String(captures[0]?.status || "").toUpperCase();
    return {
      ok: false,
      paypalStatus: firstCaptureStatus || orderStatus,
      error: `PayPal funds capture is not finalized (capture status: ${firstCaptureStatus || "MISSING"}).`
    };
  }
  const rawValue = completedCapture.amount?.value ?? unit?.amount?.value;
  const capturedAmount = Number(rawValue);
  if (!Number.isFinite(capturedAmount) || capturedAmount <= 0) {
    return {
      ok: false,
      paypalStatus: "INVALID_AMOUNT",
      error: "PayPal capture amount must be greater than $0.00 USD."
    };
  }
  if (typeof expectedMinAmountUsd === "number" && Number.isFinite(expectedMinAmountUsd) && expectedMinAmountUsd > 0 && capturedAmount + 0.02 < expectedMinAmountUsd) {
    return {
      ok: false,
      paypalStatus: "AMOUNT_MISMATCH",
      error: `Captured PayPal amount ($${capturedAmount.toFixed(2)}) is below the required total ($${expectedMinAmountUsd.toFixed(2)}).`
    };
  }
  const currency = String(
    completedCapture.amount?.currency_code || unit?.amount?.currency_code || "USD"
  ).toUpperCase();
  const given = data.payer?.name?.given_name || "";
  const surname = data.payer?.name?.surname || "";
  const payerName = `${given} ${surname}`.trim();
  return {
    ok: true,
    orderId: String(data.id || ""),
    captureId: String(completedCapture.id || data.id || ""),
    capturedAmount: Math.round(capturedAmount * 100) / 100,
    currency,
    payerEmail: typeof data.payer?.email_address === "string" ? data.payer.email_address.trim() : "",
    payerName,
    status: "COMPLETED"
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var BOOTSTRAP_ADMIN_EMAIL = "yosiffathy2020@gmail.com";
var GMAIL_RELAY_FILE = path.join(__dirname, ".studio-gmail-relay.json");
var VERIFIED_ORDERS_FILE = path.join(__dirname, ".studio-verified-orders.json");
var DOWNLOAD_SECRET_FILE = path.join(__dirname, ".studio-download-secret");
var ENV_LOCAL_FILE = path.join(__dirname, ".env.local");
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
          const val = line.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, "");
          if (key && val) out[key] = val;
        }
      }
    }
  } catch {
  }
  return out;
}
var AUTO_SEND_RATE_WINDOW_MS = 10 * 60 * 1e3;
var AUTO_SEND_MAX_PER_WINDOW = 12;
var autoSendRateBuckets = /* @__PURE__ */ new Map();
function isAutoSendRateLimited(ipKey) {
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
function resolveDownloadHmacSecret() {
  const localEnv = readLocalEnvOverrides();
  const fromEnv = (process.env.DOWNLOAD_TOKEN_SECRET || localEnv.DOWNLOAD_TOKEN_SECRET || "").trim();
  if (fromEnv.length >= 16) return fromEnv;
  try {
    if (fs.existsSync(DOWNLOAD_SECRET_FILE)) {
      const existing = fs.readFileSync(DOWNLOAD_SECRET_FILE, "utf-8").trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto2.randomBytes(32).toString("hex");
    fs.writeFileSync(DOWNLOAD_SECRET_FILE, generated, { mode: 384 });
    return generated;
  } catch {
    return crypto2.createHash("sha256").update(`${firebase_applet_config_default.projectId || "studio"}:${BOOTSTRAP_ADMIN_EMAIL}:download`).digest("hex");
  }
}
var DOWNLOAD_HMAC_SECRET = resolveDownloadHmacSecret();
function loadVerifiedOrdersLedger() {
  const map = /* @__PURE__ */ new Map();
  try {
    if (fs.existsSync(VERIFIED_ORDERS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(VERIFIED_ORDERS_FILE, "utf-8"));
      if (parsed && typeof parsed === "object") {
        for (const [key, entry] of Object.entries(parsed)) {
          if (entry && entry.receipt && entry.orderId) {
            map.set(key, entry);
          }
        }
      }
    }
  } catch {
  }
  return map;
}
var verifiedOrdersMap = loadVerifiedOrdersLedger();
function persistVerifiedOrdersLedger() {
  try {
    const obj = {};
    for (const [key, val] of verifiedOrdersMap.entries()) {
      obj[key] = val;
    }
    fs.writeFileSync(VERIFIED_ORDERS_FILE, JSON.stringify(obj, null, 2), { mode: 384 });
  } catch {
  }
}
var pendingProductOrders = /* @__PURE__ */ new Map();
function resolveOutgoingSmtpConfig() {
  const localEnv = readLocalEnvOverrides();
  const explicitHost = (process.env.SMTP_HOST || localEnv.SMTP_HOST || "").trim();
  const explicitUser = (process.env.SMTP_USER || localEnv.SMTP_USER || "").trim();
  const explicitPass = (process.env.SMTP_PASS || localEnv.SMTP_PASS || "").trim();
  const explicitPort = Number(process.env.SMTP_PORT || localEnv.SMTP_PORT || 465) || 465;
  const explicitSecureRaw = (process.env.SMTP_SECURE || localEnv.SMTP_SECURE || "").trim().toLowerCase();
  const explicitFromName = (process.env.SMTP_FROM_NAME || localEnv.SMTP_FROM_NAME || "3D Requests Studio").trim();
  const gmailUser = (process.env.GMAIL_SMTP_USER || localEnv.GMAIL_SMTP_USER || "").trim();
  const gmailPass = (process.env.GMAIL_SMTP_APP_PASSWORD || localEnv.GMAIL_SMTP_APP_PASSWORD || "").replace(/\s+/g, "");
  const useExplicitSmtp = Boolean(
    explicitUser && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(explicitUser) && explicitPass.length >= 6
  );
  const host = useExplicitSmtp ? explicitHost || "mail.spacemail.com" : "smtp.gmail.com";
  const port = useExplicitSmtp ? explicitPort : 465;
  const secure = useExplicitSmtp ? explicitSecureRaw ? explicitSecureRaw === "true" : port === 465 : true;
  const user = useExplicitSmtp ? explicitUser : gmailUser;
  const pass = useExplicitSmtp ? explicitPass : gmailPass;
  const envRecipient = (process.env.REQUEST_RECIPIENT_EMAIL || localEnv.REQUEST_RECIPIENT_EMAIL || "").trim();
  const recipientEmail = envRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(envRecipient) ? envRecipient : useExplicitSmtp ? user : relayState.recipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;
  const configured = Boolean(user && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) && pass.length >= 6);
  const provider = !configured ? "unconfigured" : host.toLowerCase().includes("spacemail") ? "spacemail" : host.toLowerCase() === "smtp.gmail.com" ? "gmail-smtp" : "custom-smtp";
  return {
    host,
    port,
    secure,
    user,
    pass,
    fromName: explicitFromName || "3D Requests Studio",
    recipientEmail,
    configured,
    provider
  };
}
async function sendRawMailViaConfiguredSmtp(options) {
  const smtp = resolveOutgoingSmtpConfig();
  if (!smtp.configured) {
    throw new Error(
      "Outgoing SMTP credentials (Spacemail SMTP_USER / SMTP_PASS or Gmail SMTP) are not configured on the server."
    );
  }
  const attemptSend = async (port, secure, requireTLS) => {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port,
      secure,
      ...requireTLS ? { requireTLS: true } : {},
      auth: {
        user: smtp.user,
        pass: smtp.pass
      }
    });
    return transporter.sendMail({
      from: `"${smtp.fromName}" <${smtp.user}>`,
      to: options.to,
      replyTo: options.replyTo || void 0,
      subject: options.subject,
      text: options.text,
      html: options.html,
      attachments: options.attachments
    });
  };
  try {
    const info = await attemptSend(smtp.port, smtp.secure);
    return {
      messageId: String(info.messageId || "smtp-sent"),
      sender: smtp.user,
      provider: smtp.provider,
      host: smtp.host
    };
  } catch (primaryErr) {
    if (smtp.host.toLowerCase().includes("spacemail") && smtp.port === 465) {
      const info = await attemptSend(587, false, true);
      return {
        messageId: String(info.messageId || "smtp-sent"),
        sender: smtp.user,
        provider: smtp.provider,
        host: smtp.host
      };
    }
    throw primaryErr;
  }
}
function buildSmtpInlineAttachment(record) {
  const safeUrl = sanitizeImageAttachmentDataUrl(record.fileAttachmentDataUrl);
  if (!safeUrl) return null;
  const match = safeUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const mimeType = match[1] === "image/jpg" ? "image/jpeg" : match[1];
  const ext = mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : "jpg";
  const baseLabel = (record.fileAttachmentName || `reference-${record.referenceCode}`).split(" (")[0].replace(/[^a-zA-Z0-9._-]/g, "_").replace(/\.(png|jpe?g|webp|gif)$/i, "").slice(0, 72) || `reference-${record.referenceCode}`;
  return {
    filename: `${baseLabel}.${ext}`,
    content: Buffer.from(match[2], "base64"),
    contentType: mimeType,
    cid: `refimg_${record.referenceCode.replace(/[^a-zA-Z0-9]/g, "")}@3drequests.studio`
  };
}
async function sendStudioBriefViaSmtp(record, targetEmail) {
  const formatted = formatClientRequestEmail(record, targetEmail);
  const inlineAttachment = buildSmtpInlineAttachment(record);
  const result = await sendRawMailViaConfiguredSmtp({
    to: targetEmail,
    replyTo: formatted.replyTo || void 0,
    subject: formatted.subject,
    text: formatted.textBody,
    html: formatted.htmlBody,
    attachments: inlineAttachment ? [inlineAttachment] : void 0
  });
  return { messageId: result.messageId };
}
function buildSanitizedClientRequestRecord(body, targetEmail) {
  return {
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
}
async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  const PORT = Number(process.env.PORT) || 3e3;
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", (_req, res) => {
    const { clientId, clientSecret, mode } = resolvePayPalConfig();
    const smtp = resolveOutgoingSmtpConfig();
    res.json({
      ok: true,
      env: process.env.NODE_ENV || "development",
      paypalMode: mode,
      paypalConfigured: Boolean(clientId && clientSecret),
      emailRelayActive: Boolean(smtp.configured || relayState.accessToken),
      emailRelayProvider: smtp.provider,
      gmailRelayActive: Boolean(smtp.configured || relayState.accessToken),
      gmailRelayPermanent: smtp.configured
    });
  });
  app.get("/api/gmail-relay/status", (_req, res) => {
    const smtp = resolveOutgoingSmtpConfig();
    const isPermanent = smtp.configured;
    res.json({
      active: Boolean(isPermanent || relayState.accessToken),
      permanent: isPermanent,
      provider: smtp.provider,
      host: isPermanent ? smtp.host : null,
      mode: isPermanent ? "permanent-smtp" : relayState.accessToken ? "oauth-session" : "inactive",
      connectedEmail: isPermanent ? smtp.user : relayState.connectedEmail,
      recipientEmail: smtp.recipientEmail,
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
  app.post("/api/gmail-relay/recipient", async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }
    const { recipientEmail } = req.body || {};
    const clean = typeof recipientEmail === "string" ? recipientEmail.trim() : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      res.status(400).json({ ok: false, error: "Please provide a valid target email address." });
      return;
    }
    relayState = {
      ...relayState,
      recipientEmail: clean,
      updatedAtMs: Date.now()
    };
    persistRelayState();
    res.json({ ok: true, recipientEmail: clean });
  });
  app.post("/api/gmail-relay/test", async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }
    const smtp = resolveOutgoingSmtpConfig();
    if (!smtp.configured) {
      res.status(400).json({
        ok: false,
        error: "Permanent SMTP is not configured yet. Set SMTP_USER / SMTP_PASS (Spacemail) or GMAIL_SMTP_USER / GMAIL_SMTP_APP_PASSWORD in your environment secrets."
      });
      return;
    }
    const bodyRecipient = typeof req.body?.recipientEmail === "string" ? req.body.recipientEmail.trim() : "";
    const targetEmail = bodyRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bodyRecipient) ? bodyRecipient : smtp.recipientEmail;
    try {
      const sent = await sendRawMailViaConfiguredSmtp({
        to: targetEmail,
        subject: "[3D Requests Studio] Spacemail 24/7 Relay Verified",
        text: `Your permanent 24/7 studio SMTP relay is active (${smtp.host}).

Sender: ${smtp.user}
Target Inbox: ${targetEmail}
Verified At: ${(/* @__PURE__ */ new Date()).toUTCString()}

All client request confirmations and verified PayPal purchase invoices will be sent automatically.`,
        html: `<p>Your permanent 24/7 studio SMTP relay is active (<strong>${smtp.host}</strong>).</p><p><strong>Sender:</strong> ${smtp.user}<br/><strong>Target Inbox:</strong> ${targetEmail}<br/><strong>Verified At:</strong> ${(/* @__PURE__ */ new Date()).toUTCString()}</p><p>Client form confirmations and PayPal purchase invoices + download links will be dispatched automatically.</p>`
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
        host: smtp.host
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "SMTP verification failed.";
      relayState.lastError = errMsg;
      persistRelayState();
      res.status(500).json({ ok: false, error: errMsg });
    }
  });
  app.post("/api/gmail-relay/send-record", async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }
    const { record: rawRecord, recipientEmail } = req.body || {};
    if (!rawRecord || typeof rawRecord.name !== "string" || typeof rawRecord.email !== "string") {
      res.status(400).json({ ok: false, error: "Valid client request record is required." });
      return;
    }
    const smtp = resolveOutgoingSmtpConfig();
    const cleanRecipient = typeof recipientEmail === "string" ? recipientEmail.trim() : "";
    const targetEmail = cleanRecipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanRecipient) ? cleanRecipient : smtp.recipientEmail;
    const record = buildSanitizedClientRequestRecord(rawRecord, targetEmail);
    if (smtp.configured) {
      try {
        const sent = await sendStudioBriefViaSmtp(record, targetEmail);
        relayState.lastSentAtMs = Date.now();
        relayState.lastMessageId = sent.messageId;
        relayState.lastError = null;
        persistRelayState();
        res.json({ ok: true, messageId: sent.messageId, emailedTo: targetEmail, mode: "permanent-smtp" });
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : "Permanent SMTP dispatch failed.";
        relayState.lastError = errMsg;
        persistRelayState();
        res.status(500).json({ ok: false, error: errMsg });
        return;
      }
    }
    res.status(400).json({
      ok: false,
      error: "Permanent SMTP is not configured on the server."
    });
  });
  app.post("/api/client-requests/auto-send", async (req, res) => {
    const ipKey = String(req.ip || req.socket.remoteAddress || "unknown");
    if (isAutoSendRateLimited(ipKey)) {
      res.status(429).json({
        ok: false,
        sent: false,
        error: "Too many requests from this IP. Please try again shortly."
      });
      return;
    }
    const body = req.body;
    if (!body || typeof body.name !== "string" || body.name.trim().length < 2 || typeof body.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) || typeof body.projectDescription !== "string" || body.projectDescription.trim().length < 15) {
      res.status(400).json({ ok: false, sent: false, error: "Invalid client request payload." });
      return;
    }
    const smtp = resolveOutgoingSmtpConfig();
    const targetEmail = smtp.recipientEmail;
    const record = buildSanitizedClientRequestRecord(body, targetEmail);
    if (smtp.configured) {
      try {
        const sent = await sendStudioBriefViaSmtp(record, targetEmail);
        relayState.lastSentAtMs = Date.now();
        relayState.lastMessageId = sent.messageId;
        relayState.lastError = null;
        persistRelayState();
        let clientConfirmationSent = false;
        let clientConfirmationError = "";
        try {
          const confirmation = formatClientConfirmationEmail(record, smtp.user);
          if (confirmation.to) {
            await sendRawMailViaConfiguredSmtp({
              to: confirmation.to,
              replyTo: confirmation.replyTo,
              subject: confirmation.subject,
              text: confirmation.textBody,
              html: confirmation.htmlBody
            });
            clientConfirmationSent = true;
          }
        } catch (confirmErr) {
          clientConfirmationError = confirmErr instanceof Error ? confirmErr.message : "Client confirmation email failed.";
        }
        res.json({
          ok: true,
          sent: true,
          mode: "permanent-smtp",
          provider: smtp.provider,
          messageId: sent.messageId,
          emailedTo: targetEmail,
          clientConfirmationSent,
          ...clientConfirmationError ? { clientConfirmationError } : {}
        });
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : "Permanent SMTP send failed.";
        relayState.lastError = errMsg;
        persistRelayState();
        if (!relayState.accessToken) {
          res.json({
            ok: false,
            sent: false,
            error: errMsg
          });
          return;
        }
      }
    }
    if (!relayState.accessToken) {
      res.json({
        ok: true,
        sent: false,
        reason: "relay_not_connected"
      });
      return;
    }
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
        mode: "oauth-session",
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
  const PAYPAL_BASE_PRICE_USD = 250;
  const PAYPAL_SECRET_99_PRICE_USD = 0.5;
  const PAYPAL_EXPIRED_PROMO_CODES = /* @__PURE__ */ new Set(["BF60"]);
  const PAYPAL_SECRET_99_CODES = /* @__PURE__ */ new Set(["TEST99"]);
  const PAYPAL_LIVE_API_BASE = "https://api-m.paypal.com";
  const PAYPAL_ORDER_ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
  function resolvePayPalPromoPricing(rawPromo) {
    const normalized = typeof rawPromo === "string" ? rawPromo.trim().toUpperCase() : "";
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
    const envClientId = process.env.PAYPAL_CLIENT_ID?.trim() || process.env.VITE_PAYPAL_CLIENT_ID?.trim() || "";
    const envClientSecret = process.env.PAYPAL_CLIENT_SECRET?.trim() || "";
    const envMode = (process.env.PAYPAL_MODE || "").trim().toLowerCase();
    const localClientId = localEnv.PAYPAL_CLIENT_ID?.trim() || localEnv.VITE_PAYPAL_CLIENT_ID?.trim() || "";
    const localClientSecret = localEnv.PAYPAL_CLIENT_SECRET?.trim() || "";
    const localMode = (localEnv.PAYPAL_MODE || "").trim().toLowerCase();
    const preferLocalLive = envMode === "sandbox" && localMode === "live" && Boolean(localClientId && localClientSecret);
    const clientId = preferLocalLive ? localClientId : envClientId || localClientId;
    const clientSecret = preferLocalLive ? localClientSecret : envClientSecret || localClientSecret;
    return {
      clientId,
      clientSecret,
      mode: "live",
      fallbackLive: !preferLocalLive && localClientId && localClientSecret && (localClientId !== clientId || localClientSecret !== clientSecret) ? { clientId: localClientId, clientSecret: localClientSecret } : null
    };
  }
  async function getPayPalAuth() {
    const { clientId, clientSecret, fallbackLive } = resolvePayPalConfig();
    const credentialPairs = [];
    if (clientId && clientSecret) {
      credentialPairs.push({ clientId, clientSecret });
    }
    if (fallbackLive) {
      credentialPairs.push(fallbackLive);
    }
    for (const creds of credentialPairs) {
      try {
        const auth = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
        const tokenRes = await fetch(`${PAYPAL_LIVE_API_BASE}/v1/oauth2/token`, {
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
          return { accessToken: data.access_token, apiBase: PAYPAL_LIVE_API_BASE };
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
      apiBase: PAYPAL_LIVE_API_BASE,
      clientId,
      clientIdConfigured: Boolean(clientId),
      serverSecretConfigured: Boolean(clientSecret),
      offerExpired: true,
      promoCode: null,
      originalPriceUsd: PAYPAL_BASE_PRICE_USD,
      discountedPriceUsd: PAYPAL_BASE_PRICE_USD,
      discountPercent: 0
    });
  });
  app.post("/api/paypal/create-order", async (req, res) => {
    const { promoCode, characterIdea, deliverableStyle, buyerEmail, buyerName } = req.body || {};
    const normalizedPromo = typeof promoCode === "string" ? promoCode.trim().toUpperCase() : "";
    if (PAYPAL_EXPIRED_PROMO_CODES.has(normalizedPromo)) {
      res.status(410).json({
        ok: false,
        offerExpired: true,
        error: "Offer expired. The Black Friday (BF60) promotion has ended."
      });
      return;
    }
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
    if (!orderId || typeof orderId !== "string" || !PAYPAL_ORDER_ID_RE.test(orderId)) {
      res.status(400).json({ ok: false, error: "Missing or invalid PayPal orderId." });
      return;
    }
    const { promoApplied, discountPercent, finalAmount, discountAmount } = resolvePayPalPromoPricing(promoCode);
    const paypalAuth = await getPayPalAuth();
    if (paypalAuth) {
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
  const STUDIO_3D_UPLOADS_DIR = path.join(__dirname, ".studio-3d-uploads");
  try {
    if (!fs.existsSync(STUDIO_3D_UPLOADS_DIR)) {
      fs.mkdirSync(STUDIO_3D_UPLOADS_DIR, { recursive: true });
    }
  } catch {
  }
  app.post(
    "/api/products/upload-model",
    express.raw({ type: "*/*", limit: "80mb" }),
    async (req, res) => {
      const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
      if (!authCheck.ok) {
        res.status(403).json({ ok: false, error: authCheck.error });
        return;
      }
      const rawName = String(req.headers["x-file-name"] || "model.glb");
      const safeExtMatch = rawName.toLowerCase().match(/\.(glb|gltf|obj|stl|fbx|3mf|zip)$/);
      if (!safeExtMatch) {
        res.status(400).json({
          ok: false,
          error: "Unsupported 3D file format. Allowed: .glb, .gltf, .obj, .stl, .fbx, .3mf, .zip"
        });
        return;
      }
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.length === 0) {
        res.status(400).json({ ok: false, error: "Empty 3D model payload." });
        return;
      }
      const MAX_CLOUDINARY_RAW_BYTES = 10 * 1024 * 1024;
      if (bodyBuf.length > MAX_CLOUDINARY_RAW_BYTES) {
        res.status(413).json({
          ok: false,
          error: 'File exceeds 10 MB for Quick Cloud CDN. Please use the "Google Drive (All Visitors & Deploys)" upload button so large 3D files stay permanently available across both Live and Shared links.'
        });
        return;
      }
      const baseSlug = rawName.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "model";
      const storedFileName = `${baseSlug}-${Date.now()}.${safeExtMatch[1]}`;
      try {
        const formData = new FormData();
        formData.append(
          "file",
          new Blob([new Uint8Array(bodyBuf)], { type: "application/octet-stream" }),
          storedFileName
        );
        formData.append("upload_preset", "3drequests_portfolio");
        formData.append("folder", "3drequests/models");
        let cloudRes = await fetch("https://api.cloudinary.com/v1_1/scp4btzq/raw/upload", {
          method: "POST",
          body: formData
        });
        if (!cloudRes.ok && cloudRes.status === 400) {
          const retryForm = new FormData();
          retryForm.append(
            "file",
            new Blob([new Uint8Array(bodyBuf)], { type: "application/octet-stream" }),
            storedFileName
          );
          retryForm.append("upload_preset", "3drequests_portfolio");
          cloudRes = await fetch("https://api.cloudinary.com/v1_1/scp4btzq/raw/upload", {
            method: "POST",
            body: retryForm
          });
        }
        const cloudJson = await cloudRes.json().catch(() => null);
        if (!cloudRes.ok || !cloudJson?.secure_url) {
          const reason = cloudJson?.error?.message || `Cloud storage HTTP ${cloudRes.status}`;
          res.status(cloudRes.status === 413 ? 413 : 502).json({
            ok: false,
            error: `Permanent cloud upload failed (${reason}). Please use "Google Drive (All Visitors & Deploys)" instead.`
          });
          return;
        }
        const permanentModelUrl = cloudJson.secure_url;
        const baseDir = path.resolve(STUDIO_3D_UPLOADS_DIR);
        const targetPath = path.resolve(baseDir, storedFileName);
        if (targetPath.startsWith(baseDir + path.sep)) {
          try {
            if (!fs.existsSync(baseDir)) {
              fs.mkdirSync(baseDir, { recursive: true });
            }
            fs.writeFileSync(targetPath, bodyBuf);
          } catch {
          }
        }
        const safeFileName = rawName.slice(0, 140).replace(/[^a-zA-Z0-9._ -]/g, "_");
        res.json({
          ok: true,
          storageMode: "cloudinary-raw",
          fileName: rawName.slice(0, 180),
          storedFileName,
          fileSizeBytes: bodyBuf.length,
          modelFormat: safeExtMatch[1],
          modelUrl: permanentModelUrl,
          downloadUrl: `/api/products/cloud-raw?src=${encodeURIComponent(
            permanentModelUrl
          )}&filename=${encodeURIComponent(safeFileName)}&download=1`
        });
      } catch (err) {
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : "Failed to store 3D model in permanent cloud storage."
        });
      }
    }
  );
  app.get("/api/products/cloud-raw", async (req, res) => {
    const rawSrc = typeof req.query.src === "string" ? req.query.src.trim() : "";
    let parsedUrl;
    try {
      parsedUrl = new URL(rawSrc);
    } catch {
      res.status(400).json({ ok: false, error: "Invalid cloud asset URL." });
      return;
    }
    if (parsedUrl.protocol !== "https:" || parsedUrl.hostname !== "res.cloudinary.com" || !parsedUrl.pathname.startsWith("/scp4btzq/")) {
      res.status(403).json({ ok: false, error: "Unsupported cloud asset host." });
      return;
    }
    const wantDownload = req.query.download === "1";
    if (wantDownload && !isAuthorizedFileDownloadRequest(req)) {
      res.status(403).json({
        ok: false,
        error: "Verified PayPal payment token required to download this 3D file."
      });
      return;
    }
    const customName = typeof req.query.filename === "string" && /^[a-zA-Z0-9._ -]{1,140}$/.test(req.query.filename) ? req.query.filename : "studio-3d-asset.glb";
    try {
      const upstream = await fetch(parsedUrl.toString());
      if (!upstream.ok) {
        res.status(upstream.status === 404 ? 404 : 502).json({
          ok: false,
          error: `Could not fetch cloud 3D asset (HTTP ${upstream.status}).`
        });
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader("Content-Type", "application/octet-stream");
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Cache-Control", "public, max-age=86400");
      if (wantDownload) {
        res.setHeader("Content-Disposition", `attachment; filename="${customName}"`);
      }
      res.send(buf);
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : "Cloud 3D proxy failed."
      });
    }
  });
  function isAuthorizedFileDownloadRequest(req) {
    const dt = typeof req.query.dt === "string" ? req.query.dt.trim() : "";
    const orderId = typeof req.query.order === "string" ? req.query.order.trim() : "";
    const slug = typeof req.query.slug === "string" ? req.query.slug.trim() : "";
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
  app.get("/api/products/local-model/:fileName", (req, res) => {
    const rawParam = String(req.params.fileName || "");
    if (!/^[a-zA-Z0-9._-]+$/.test(rawParam)) {
      res.status(400).json({ ok: false, error: "Invalid model file name." });
      return;
    }
    const wantDownload = req.query.download === "1";
    if (wantDownload && !isAuthorizedFileDownloadRequest(req)) {
      res.status(403).json({
        ok: false,
        error: "Verified payment token required to download this 3D file."
      });
      return;
    }
    const baseDir = path.resolve(STUDIO_3D_UPLOADS_DIR);
    const targetPath = path.resolve(baseDir, rawParam);
    if (!targetPath.startsWith(baseDir + path.sep)) {
      res.status(400).json({ ok: false, error: "Invalid model path." });
      return;
    }
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ ok: false, error: "3D model file not found." });
      return;
    }
    if (wantDownload) {
      res.setHeader("Content-Disposition", `attachment; filename="${rawParam}"`);
    }
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.sendFile(targetPath);
  });
  const geoLookupCache = /* @__PURE__ */ new Map();
  const isPrivateOrLoopbackIp = (ip) => {
    const clean = ip.replace(/^::ffff:/, "").trim();
    if (!clean) return true;
    if (clean === "::1" || clean === "localhost" || clean.startsWith("127.")) return true;
    if (clean.startsWith("10.") || clean.startsWith("192.168.") || clean.startsWith("169.254.")) return true;
    if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
    if (clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("fe80:")) return true;
    return false;
  };
  const countryCodeToName = (code) => {
    try {
      const display = new Intl.DisplayNames(["en"], { type: "region" });
      return display.of(code.toUpperCase()) || code.toUpperCase();
    } catch {
      return code.toUpperCase();
    }
  };
  app.get("/api/products/visitor-geo", async (req, res) => {
    const headerCode = String(
      req.headers["cf-ipcountry"] || req.headers["x-appengine-country"] || req.headers["x-vercel-ip-country"] || req.headers["x-country-code"] || ""
    ).trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(headerCode) && headerCode !== "XX" && headerCode !== "ZZ") {
      res.json({
        ok: true,
        countryCode: headerCode,
        countryName: countryCodeToName(headerCode)
      });
      return;
    }
    const xff = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
    const rawIp = (xff || req.socket.remoteAddress || "").replace(/^::ffff:/, "").trim();
    const isValidPublicIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(rawIp) || /^[0-9a-fA-F:]{3,39}$/.test(rawIp);
    if (isValidPublicIp && !isPrivateOrLoopbackIp(rawIp)) {
      const cached = geoLookupCache.get(rawIp);
      if (cached && Date.now() - cached.ts < 6 * 60 * 60 * 1e3) {
        res.json({
          ok: true,
          countryCode: cached.countryCode,
          countryName: cached.countryName
        });
        return;
      }
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2200);
        const geoRes = await fetch(`https://ipwho.is/${encodeURIComponent(rawIp)}`, {
          signal: controller.signal
        });
        clearTimeout(timer);
        if (geoRes.ok) {
          const geoData = await geoRes.json().catch(() => null);
          if (geoData?.success && geoData.country_code && /^[A-Z]{2}$/i.test(geoData.country_code)) {
            const code = geoData.country_code.toUpperCase();
            const name = String(geoData.country || countryCodeToName(code)).slice(0, 80);
            geoLookupCache.set(rawIp, { countryCode: code, countryName: name, ts: Date.now() });
            res.json({ ok: true, countryCode: code, countryName: name });
            return;
          }
        }
      } catch {
      }
    }
    res.json({
      ok: true,
      countryCode: "UN",
      countryName: "Direct / Local"
    });
  });
  const ALLOWED_TEST_BYPASS_EMAIL = "yosiffathy2012@gmail.com";
  app.post("/api/paypal/test-bypass-order", async (req, res) => {
    const {
      productId,
      productSlug,
      productName,
      subtotalUsd,
      taxAmountUsd,
      buyerName,
      buyerEmail,
      originUrl
    } = req.body || {};
    const normalizedEmail = String(buyerEmail || "").trim().toLowerCase();
    if (normalizedEmail !== ALLOWED_TEST_BYPASS_EMAIL) {
      res.status(403).json({
        ok: false,
        error: "Test checkout bypass is restricted to the authorized studio test email."
      });
      return;
    }
    const cleanSlug = normalizeSlugForToken(productSlug || productId || "asset") || "asset";
    const safeSubtotal = Math.round(Math.max(0, Math.min(1e5, Number(subtotalUsd) || 0)) * 100) / 100;
    const safeTax = Math.round(Math.max(0, Math.min(5e4, Number(taxAmountUsd) || 0)) * 100) / 100;
    const safeTotal = Math.round((safeSubtotal + safeTax) * 100) / 100;
    const orderId = `TEST-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const captureId = `TEST-CAP-${Date.now()}`;
    const paidAtMs = Date.now();
    const downloadToken = signDownloadToken(orderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
    const requestFallbackOrigin = `${req.protocol}://${req.get("host") || "3drequests.com"}`;
    const safeOrigin = sanitizeSafeReturnOrigin(originUrl, requestFallbackOrigin);
    const receipt = {
      orderId,
      captureId,
      productId: String(productId || cleanSlug).slice(0, 80),
      productSlug: cleanSlug,
      productName: String(productName || "3D Product").slice(0, 140),
      subtotalUsd: safeSubtotal,
      taxAmountUsd: safeTax,
      totalUsd: safeTotal,
      currency: "USD",
      buyerName: String(buyerName || "Yosif (Test Mode)").trim().slice(0, 120) || "Yosif (Test Mode)",
      buyerEmail: ALLOWED_TEST_BYPASS_EMAIL,
      paymentMethod: "Studio Test Bypass (QA)",
      paidAtMs,
      downloadToken,
      verifiedViaPayPal: false
    };
    verifiedOrdersMap.set(orderId, {
      orderId,
      kind: "qa-test",
      verifiedViaPayPal: false,
      invoiceEmailSent: false,
      receipt,
      createdAtMs: paidAtMs
    });
    persistVerifiedOrdersLedger();
    const invoiceEmailSent = await dispatchVerifiedOrderInvoiceEmails(receipt, safeOrigin);
    res.json({
      ok: true,
      ...receipt,
      invoiceEmailSent
    });
  });
  app.post("/api/paypal/claim-free-order", async (req, res) => {
    const { productId, productSlug, productName, buyerName, buyerEmail, originUrl } = req.body || {};
    const cleanSlug = normalizeSlugForToken(productSlug || productId || "") || "";
    const cleanEmail = String(buyerEmail || "").trim();
    if (!cleanSlug || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ ok: false, error: "Valid product slug and email address are required." });
      return;
    }
    const orderId = `FREE-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const paidAtMs = Date.now();
    const downloadToken = signDownloadToken(orderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
    const receipt = {
      orderId,
      captureId: `FREE-RELEASE-${paidAtMs}`,
      productId: String(productId || cleanSlug).slice(0, 80),
      productSlug: cleanSlug,
      productName: String(productName || "Free 3D Product").slice(0, 140),
      subtotalUsd: 0,
      taxAmountUsd: 0,
      totalUsd: 0,
      currency: "USD",
      buyerName: String(buyerName || "Studio Client").trim().slice(0, 120) || "Studio Client",
      buyerEmail: cleanEmail.slice(0, 160),
      paymentMethod: "Complimentary Studio Delivery",
      paidAtMs,
      downloadToken,
      verifiedViaPayPal: false
    };
    let invoiceEmailSent = false;
    const smtp = resolveOutgoingSmtpConfig();
    if (smtp.configured) {
      try {
        const requestFallbackOrigin = `${req.protocol}://${req.get("host") || "3drequests.com"}`;
        const safeOrigin = sanitizeSafeReturnOrigin(originUrl, requestFallbackOrigin);
        const vaultUrl = `${safeOrigin}/#download/${encodeURIComponent(cleanSlug)}?order=${encodeURIComponent(orderId)}&dt=${encodeURIComponent(downloadToken)}`;
        const mailPayload = formatBuyerInvoiceEmail(receipt, vaultUrl, smtp.user);
        await sendRawMailViaConfiguredSmtp({
          to: mailPayload.to,
          replyTo: mailPayload.replyTo,
          subject: mailPayload.subject,
          text: mailPayload.textBody,
          html: mailPayload.htmlBody
        });
        invoiceEmailSent = true;
      } catch {
      }
    }
    verifiedOrdersMap.set(orderId, {
      orderId,
      kind: "free",
      verifiedViaPayPal: false,
      invoiceEmailSent,
      receipt: { ...receipt, invoiceEmailSent },
      createdAtMs: paidAtMs
    });
    persistVerifiedOrdersLedger();
    res.json({
      ok: true,
      ...receipt,
      invoiceEmailSent
    });
  });
  const STUDIO_DRIVE_CACHE_DIR = path.join(__dirname, ".studio-drive-cache");
  try {
    if (!fs.existsSync(STUDIO_DRIVE_CACHE_DIR)) {
      fs.mkdirSync(STUDIO_DRIVE_CACHE_DIR, { recursive: true });
    }
  } catch {
  }
  app.get("/api/products/drive-proxy/:fileId", async (req, res) => {
    const fileId = String(req.params.fileId || "").trim();
    if (!/^[a-zA-Z0-9_-]{10,128}$/.test(fileId)) {
      res.status(400).json({ ok: false, error: "Invalid Google Drive file ID." });
      return;
    }
    const wantDownload = req.query.download === "1";
    if (wantDownload && !isAuthorizedFileDownloadRequest(req)) {
      res.status(403).json({
        ok: false,
        error: "Verified PayPal payment token required to download this 3D file."
      });
      return;
    }
    const customName = typeof req.query.filename === "string" && /^[a-zA-Z0-9._ -]{1,120}$/.test(req.query.filename) ? req.query.filename : `${fileId}.glb`;
    const cacheBaseDir = path.resolve(STUDIO_DRIVE_CACHE_DIR);
    const cacheTargetPath = path.resolve(cacheBaseDir, `${fileId}.bin`);
    if (cacheTargetPath.startsWith(cacheBaseDir + path.sep) && fs.existsSync(cacheTargetPath)) {
      try {
        const stat = fs.statSync(cacheTargetPath);
        if (stat.isFile() && stat.size > 0) {
          res.setHeader("Content-Type", "application/octet-stream");
          res.setHeader("Cache-Control", "public, max-age=1800");
          if (wantDownload) {
            res.setHeader("Content-Disposition", `attachment; filename="${customName}"`);
          }
          res.sendFile(cacheTargetPath);
          return;
        }
      } catch {
      }
    }
    const browserHeaders = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      Accept: "*/*"
    };
    const candidateUrls = [
      `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`,
      `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}&confirm=t`
    ];
    for (const url of candidateUrls) {
      try {
        let upstream = await fetch(url, { redirect: "follow", headers: browserHeaders });
        if (!upstream.ok) continue;
        let contentType = (upstream.headers.get("content-type") || "application/octet-stream").toLowerCase();
        if (contentType.includes("text/html")) {
          const htmlText = await upstream.text();
          const confirmedUrl = extractDriveConfirmDownloadUrl(htmlText, fileId);
          if (!confirmedUrl) continue;
          const setCookieHeader = upstream.headers.get("set-cookie");
          const retryHeaders = { ...browserHeaders };
          if (setCookieHeader) {
            retryHeaders.Cookie = setCookieHeader.split(/,(?=[^;]+=)/).map((cookiePart) => cookiePart.split(";")[0].trim()).filter(Boolean).join("; ");
          }
          upstream = await fetch(confirmedUrl, { redirect: "follow", headers: retryHeaders });
          if (!upstream.ok) continue;
          contentType = (upstream.headers.get("content-type") || "application/octet-stream").toLowerCase();
          if (contentType.includes("text/html")) continue;
        }
        const upstreamLen = upstream.headers.get("content-length");
        res.setHeader("Content-Type", contentType || "application/octet-stream");
        res.setHeader("Cache-Control", "public, max-age=1800");
        res.setHeader("Accept-Ranges", "bytes");
        if (upstreamLen && /^\d+$/.test(upstreamLen)) {
          res.setHeader("Content-Length", upstreamLen);
        }
        if (wantDownload) {
          res.setHeader("Content-Disposition", `attachment; filename="${customName}"`);
        }
        if (!upstream.body || typeof upstream.body.getReader !== "function") {
          const buf = Buffer.from(await upstream.arrayBuffer());
          if (!upstreamLen) res.setHeader("Content-Length", String(buf.length));
          if (buf.length > 0 && buf.length <= 120 * 1024 * 1024 && cacheTargetPath.startsWith(cacheBaseDir + path.sep)) {
            try {
              fs.writeFileSync(cacheTargetPath, buf);
            } catch {
            }
          }
          res.send(buf);
          return;
        }
        const reader = upstream.body.getReader();
        const tmpPath = `${cacheTargetPath}.${Date.now()}.tmp`;
        let tmpStream = null;
        let streamedBytes = 0;
        let cacheAborted = false;
        const MAX_CACHE_BYTES = 120 * 1024 * 1024;
        try {
          if (cacheTargetPath.startsWith(cacheBaseDir + path.sep)) {
            if (!fs.existsSync(cacheBaseDir)) {
              fs.mkdirSync(cacheBaseDir, { recursive: true });
            }
            tmpStream = fs.createWriteStream(tmpPath);
            tmpStream.on("error", () => {
              cacheAborted = true;
            });
          }
        } catch {
          cacheAborted = true;
        }
        req.on("close", () => {
          if (!res.writableEnded) {
            cacheAborted = true;
            reader.cancel().catch(() => {
            });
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
              }
            });
          } else {
            tmpStream.destroy();
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch {
            }
          }
        }
        res.end();
        return;
      } catch {
      }
    }
    res.status(502).json({
      ok: false,
      error: 'Could not stream file from Google Drive. Ensure the Drive file is shared with "Anyone with the link".'
    });
  });
  app.post("/api/paypal/create-product-order", async (req, res) => {
    const {
      productId,
      productSlug,
      productName,
      subtotalUsd,
      taxAmountUsd,
      buyerName,
      buyerEmail,
      originUrl
    } = req.body || {};
    const safeSubtotal = Math.round(Math.max(0, Math.min(1e5, Number(subtotalUsd) || 0)) * 100) / 100;
    const safeTax = Math.round(Math.max(0, Math.min(5e4, Number(taxAmountUsd) || 0)) * 100) / 100;
    const safeTotal = Math.round((safeSubtotal + safeTax) * 100) / 100;
    if (!productName || safeTotal <= 0) {
      res.status(400).json({ ok: false, error: "Valid product name and positive total amount are required." });
      return;
    }
    const paypalAuth = await getPayPalAuth();
    if (!paypalAuth) {
      res.status(500).json({
        ok: false,
        error: "Unable to authenticate with PayPal Live API. Please verify PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET."
      });
      return;
    }
    const cleanSlug = normalizeSlugForToken(productSlug || productId || "asset") || "asset";
    const requestFallbackOrigin = `${req.protocol}://${req.get("host") || "3drequests.com"}`;
    const safeOrigin = sanitizeSafeReturnOrigin(originUrl, requestFallbackOrigin);
    const returnUrl = `${safeOrigin}/?pp_capture=1&slug=${encodeURIComponent(cleanSlug)}#download/${encodeURIComponent(cleanSlug)}?pp_capture=1`;
    const cancelUrl = `${safeOrigin}/#product/${encodeURIComponent(cleanSlug)}`;
    try {
      const cleanName = String(productName).trim().slice(0, 120);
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
              reference_id: `PROD-${cleanSlug.slice(0, 32)}-${Date.now()}`.slice(0, 64),
              description: `3D Model Delivery: ${cleanName}`.slice(0, 127),
              amount: {
                currency_code: "USD",
                value: safeTotal.toFixed(2),
                breakdown: {
                  item_total: {
                    currency_code: "USD",
                    value: safeSubtotal.toFixed(2)
                  },
                  tax_total: {
                    currency_code: "USD",
                    value: safeTax.toFixed(2)
                  }
                }
              },
              items: [
                {
                  name: cleanName,
                  quantity: "1",
                  category: "DIGITAL_GOODS",
                  unit_amount: {
                    currency_code: "USD",
                    value: safeSubtotal.toFixed(2)
                  },
                  tax: {
                    currency_code: "USD",
                    value: safeTax.toFixed(2)
                  }
                }
              ]
            }
          ],
          application_context: {
            brand_name: "3D Requests Studio",
            user_action: "PAY_NOW",
            shipping_preference: "NO_SHIPPING",
            return_url: returnUrl,
            cancel_url: cancelUrl
          }
        })
      });
      const orderData = await orderRes.json().catch(() => null);
      if (!orderRes.ok || !orderData?.id) {
        const detailMsg = orderData?.details?.[0]?.description || orderData?.message || `PayPal create-product-order failed (HTTP ${orderRes.status}).`;
        res.status(orderRes.status || 500).json({ ok: false, error: detailMsg });
        return;
      }
      const approvalUrl = extractPayPalApprovalUrl(orderData.links);
      pendingProductOrders.set(orderData.id, {
        productId: String(productId || cleanSlug).slice(0, 80),
        productSlug: cleanSlug,
        productName: cleanName,
        subtotalUsd: safeSubtotal,
        taxAmountUsd: safeTax,
        totalUsd: safeTotal,
        buyerName: typeof buyerName === "string" ? buyerName.trim().slice(0, 120) : "",
        buyerEmail: typeof buyerEmail === "string" ? buyerEmail.trim().slice(0, 160) : "",
        originUrl: safeOrigin,
        createdAtMs: Date.now()
      });
      res.json({
        ok: true,
        orderId: orderData.id,
        status: orderData.status || "CREATED",
        approvalUrl,
        subtotalUsd: safeSubtotal,
        taxAmountUsd: safeTax,
        totalUsd: safeTotal,
        currency: "USD",
        buyerName: typeof buyerName === "string" ? buyerName.slice(0, 120) : "",
        buyerEmail: typeof buyerEmail === "string" ? buyerEmail.slice(0, 160) : ""
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Network error creating PayPal product order."
      });
    }
  });
  async function fetchLivePayPalOrder(orderId) {
    const paypalAuth = await getPayPalAuth();
    if (!paypalAuth) return null;
    const res = await fetch(
      `${paypalAuth.apiBase}/v2/checkout/orders/${encodeURIComponent(orderId)}`,
      {
        headers: {
          Authorization: `Bearer ${paypalAuth.accessToken}`,
          "Content-Type": "application/json"
        }
      }
    );
    const data = await res.json().catch(() => null);
    return { res, data, apiBase: paypalAuth.apiBase };
  }
  async function dispatchVerifiedOrderInvoiceEmails(receipt, vaultOrigin) {
    const existing = verifiedOrdersMap.get(receipt.orderId);
    if (existing?.invoiceEmailSent) return true;
    const smtp = resolveOutgoingSmtpConfig();
    if (!smtp.configured) return false;
    const downloadToken = receipt.downloadToken || signDownloadToken(receipt.orderId, receipt.productSlug, DOWNLOAD_HMAC_SECRET);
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
          html: buyerMail.htmlBody
        });
        buyerSent = true;
      } catch (err) {
        console.warn("[InvoiceEmail] Failed sending buyer invoice:", err);
      }
    }
    if (smtp.recipientEmail && smtp.recipientEmail.toLowerCase() !== receipt.buyerEmail.toLowerCase()) {
      try {
        const isQaTestOrder = receipt.orderId.startsWith("TEST-");
        const studioCopy = formatBuyerInvoiceEmail(receipt, vaultUrl, smtp.user);
        await sendRawMailViaConfiguredSmtp({
          to: smtp.recipientEmail,
          replyTo: receipt.buyerEmail || smtp.user,
          subject: isQaTestOrder ? `[QA TEST $${receipt.totalUsd.toFixed(2)}] ${receipt.productName} (${receipt.orderId})` : `[PAID $${receipt.totalUsd.toFixed(2)}] ${receipt.productName} (${receipt.orderId})`,
          text: `${isQaTestOrder ? "QA TEST SIMULATED ORDER" : "VERIFIED PAYPAL PAYMENT RECEIVED"}
Buyer: ${receipt.buyerName} <${receipt.buyerEmail}>

${studioCopy.textBody}`,
          html: studioCopy.htmlBody
        });
      } catch {
      }
    }
    if (existing && buyerSent) {
      existing.invoiceEmailSent = true;
      existing.receipt.invoiceEmailSent = true;
      persistVerifiedOrdersLedger();
    }
    return buyerSent;
  }
  app.post("/api/paypal/capture-product-order", async (req, res) => {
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
      originUrl
    } = req.body || {};
    if (!orderId || typeof orderId !== "string" || !PAYPAL_ORDER_ID_RE.test(orderId)) {
      res.status(400).json({ ok: false, error: "Missing or invalid PayPal orderId." });
      return;
    }
    const requestFallbackOrigin = `${req.protocol}://${req.get("host") || "3drequests.com"}`;
    const pendingMeta = pendingProductOrders.get(orderId);
    const safeOrigin = sanitizeSafeReturnOrigin(
      originUrl || pendingMeta?.originUrl,
      requestFallbackOrigin
    );
    const cachedVerified = verifiedOrdersMap.get(orderId);
    if (cachedVerified && cachedVerified.kind === "paypal-live") {
      const invoiceEmailSent = cachedVerified.invoiceEmailSent ? true : await dispatchVerifiedOrderInvoiceEmails(cachedVerified.receipt, safeOrigin);
      res.json({
        ok: true,
        verified: true,
        verifiedViaPayPal: true,
        orderId,
        captureId: cachedVerified.receipt.captureId,
        status: "COMPLETED",
        payerEmail: cachedVerified.receipt.buyerEmail,
        payerName: cachedVerified.receipt.buyerName,
        paymentMethod: cachedVerified.receipt.paymentMethod,
        subtotalUsd: cachedVerified.receipt.subtotalUsd,
        taxAmountUsd: cachedVerified.receipt.taxAmountUsd,
        totalUsd: cachedVerified.receipt.totalUsd,
        currency: "USD",
        downloadToken: cachedVerified.receipt.downloadToken,
        invoiceEmailSent,
        paidAtMs: cachedVerified.receipt.paidAtMs
      });
      return;
    }
    const paypalAuth = await getPayPalAuth();
    if (!paypalAuth) {
      res.status(500).json({
        ok: false,
        error: "Unable to authenticate with PayPal Live API to capture this order."
      });
      return;
    }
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
      let orderPayload = await capRes.json().catch(() => null);
      if (!capRes.ok) {
        const issue = String(orderPayload?.details?.[0]?.issue || "").toUpperCase();
        if (issue === "ORDER_ALREADY_CAPTURED") {
          const authoritative = await fetchLivePayPalOrder(orderId);
          if (authoritative?.res.ok && authoritative.data) {
            orderPayload = authoritative.data;
          } else {
            res.status(422).json({
              ok: false,
              error: "PayPal reported the order was already captured, but verification lookup failed."
            });
            return;
          }
        } else {
          res.status(capRes.status || 422).json({
            ok: false,
            error: orderPayload?.details?.[0]?.description || orderPayload?.message || `PayPal capture failed (HTTP ${capRes.status}).`
          });
          return;
        }
      }
      const expectedMin = pendingMeta?.totalUsd && pendingMeta.totalUsd > 0 ? pendingMeta.totalUsd : Number(totalUsd) > 0 ? Number(totalUsd) : void 0;
      const verified = validateCompletedPayPalCapture(orderPayload, expectedMin);
      if (!verified.ok) {
        res.status(402).json({
          ok: false,
          verified: false,
          paypalStatus: verified.paypalStatus,
          error: verified.error
        });
        return;
      }
      const resolvedSlug = normalizeSlugForToken(productSlug || pendingMeta?.productSlug || productId || "asset") || "asset";
      const resolvedProductId = String(productId || pendingMeta?.productId || resolvedSlug).slice(0, 80);
      const resolvedProductName = String(
        productName || pendingMeta?.productName || "3D Studio Asset"
      ).slice(0, 140);
      const resolvedBuyerEmail = (typeof payerEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payerEmail.trim()) ? payerEmail.trim() : "") || pendingMeta?.buyerEmail || verified.payerEmail || "client@3drequests.com";
      const resolvedBuyerName = typeof payerName === "string" && payerName.trim() || pendingMeta?.buyerName || verified.payerName || "Verified Buyer";
      const paidAtMs = Date.now();
      const downloadToken = signDownloadToken(orderId, resolvedSlug, DOWNLOAD_HMAC_SECRET);
      const verifiedReceipt = {
        orderId,
        captureId: verified.captureId,
        productId: resolvedProductId,
        productSlug: resolvedSlug,
        productName: resolvedProductName,
        subtotalUsd: Number(pendingMeta?.subtotalUsd ?? subtotalUsd) || verified.capturedAmount,
        taxAmountUsd: Number(pendingMeta?.taxAmountUsd ?? taxAmountUsd) || 0,
        totalUsd: verified.capturedAmount,
        currency: "USD",
        buyerName: resolvedBuyerName.slice(0, 120),
        buyerEmail: resolvedBuyerEmail.slice(0, 160),
        paymentMethod: paymentMethod || "PayPal Official Checkout",
        paidAtMs,
        downloadToken,
        verifiedViaPayPal: true,
        invoiceEmailSent: false
      };
      verifiedOrdersMap.set(orderId, {
        orderId,
        kind: "paypal-live",
        verifiedViaPayPal: true,
        invoiceEmailSent: false,
        receipt: verifiedReceipt,
        createdAtMs: paidAtMs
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
        status: "COMPLETED",
        payerEmail: verifiedReceipt.buyerEmail,
        payerName: verifiedReceipt.buyerName,
        paymentMethod: verifiedReceipt.paymentMethod,
        subtotalUsd: verifiedReceipt.subtotalUsd,
        taxAmountUsd: verifiedReceipt.taxAmountUsd,
        totalUsd: verifiedReceipt.totalUsd,
        currency: "USD",
        downloadToken,
        invoiceEmailSent,
        paidAtMs
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : "Network error capturing PayPal order."
      });
    }
  });
  app.post("/api/paypal/verify-product-order", async (req, res) => {
    const { productSlug, orderId, downloadToken } = req.body || {};
    const cleanSlug = normalizeSlugForToken(productSlug || "");
    const cleanOrderId = String(orderId || "").trim();
    if (!cleanSlug || !cleanOrderId) {
      res.status(403).json({
        ok: false,
        verified: false,
        error: "Verified PayPal payment is required before unlocking this download."
      });
      return;
    }
    if (cleanOrderId.startsWith("PREVIEW-")) {
      const adminAuthCheck = await verifyStudioAdminBearer(req.headers.authorization);
      if (!adminAuthCheck.ok) {
        res.status(403).json({
          ok: false,
          verified: false,
          error: "Preview download links are restricted to the signed-in Studio Admin."
        });
        return;
      }
      const adminToken = signDownloadToken(cleanOrderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
      res.json({
        ok: true,
        verified: true,
        kind: "admin-preview",
        downloadToken: adminToken,
        receipt: {
          orderId: cleanOrderId,
          captureId: "ADMIN-PREVIEW",
          productId: cleanSlug,
          productSlug: cleanSlug,
          productName: cleanSlug,
          subtotalUsd: 0,
          taxAmountUsd: 0,
          totalUsd: 0,
          currency: "USD",
          buyerName: "Studio Admin (Preview)",
          buyerEmail: adminAuthCheck.email || BOOTSTRAP_ADMIN_EMAIL,
          paymentMethod: "Studio Admin Preview",
          paidAtMs: Date.now(),
          downloadToken: adminToken,
          verifiedViaPayPal: false
        }
      });
      return;
    }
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
          downloadToken: freshToken
        }
      });
      return;
    }
    if (downloadToken && !cleanOrderId.startsWith("ORD-") && verifyDownloadToken(downloadToken, cleanOrderId, cleanSlug, DOWNLOAD_HMAC_SECRET)) {
      res.json({
        ok: true,
        verified: true,
        kind: cleanOrderId.startsWith("TEST-") ? "qa-test" : cleanOrderId.startsWith("FREE-") ? "free" : "paypal-live",
        downloadToken
      });
      return;
    }
    if (!cleanOrderId.startsWith("TEST-") && !cleanOrderId.startsWith("FREE-") && !cleanOrderId.startsWith("ORD-") && PAYPAL_ORDER_ID_RE.test(cleanOrderId)) {
      try {
        const liveLookup = await fetchLivePayPalOrder(cleanOrderId);
        if (liveLookup?.res.ok && liveLookup.data) {
          const verified = validateCompletedPayPalCapture(liveLookup.data);
          if (verified.ok) {
            const freshToken = signDownloadToken(cleanOrderId, cleanSlug, DOWNLOAD_HMAC_SECRET);
            const receipt = {
              orderId: cleanOrderId,
              captureId: verified.captureId,
              productId: cleanSlug,
              productSlug: cleanSlug,
              productName: cleanSlug,
              subtotalUsd: verified.capturedAmount,
              taxAmountUsd: 0,
              totalUsd: verified.capturedAmount,
              currency: "USD",
              buyerName: verified.payerName || "Verified Buyer",
              buyerEmail: verified.payerEmail || "client@3drequests.com",
              paymentMethod: "PayPal Official Checkout",
              paidAtMs: Date.now(),
              downloadToken: freshToken,
              verifiedViaPayPal: true
            };
            verifiedOrdersMap.set(cleanOrderId, {
              orderId: cleanOrderId,
              kind: "paypal-live",
              verifiedViaPayPal: true,
              invoiceEmailSent: true,
              receipt,
              createdAtMs: receipt.paidAtMs
            });
            persistVerifiedOrdersLedger();
            res.json({
              ok: true,
              verified: true,
              kind: "paypal-live",
              downloadToken: freshToken,
              receipt
            });
            return;
          }
        }
      } catch {
      }
    }
    res.status(403).json({
      ok: false,
      verified: false,
      error: "Payment could not be verified with PayPal for this order. Please complete PayPal checkout first."
    });
  });
  app.post("/api/paypal/verify-orders-status", async (req, res) => {
    const authCheck = await verifyStudioAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({ ok: false, error: authCheck.error });
      return;
    }
    const { orderIds } = req.body || {};
    const cleanIds = Array.isArray(orderIds) ? Array.from(
      new Set(
        orderIds.map((id) => String(id || "").trim()).filter((id) => /^[A-Za-z0-9_-]{4,96}$/.test(id))
      )
    ).slice(0, 50) : [];
    const statuses = {};
    for (const id of cleanIds) {
      if (id.startsWith("TEST-")) {
        statuses[id] = {
          verified: false,
          kind: "qa-test",
          paypalStatus: "QA_TEST_BYPASS"
        };
        continue;
      }
      if (id.startsWith("FREE-")) {
        statuses[id] = {
          verified: true,
          kind: "free",
          paypalStatus: "FREE_RELEASE"
        };
        continue;
      }
      const existing = verifiedOrdersMap.get(id);
      if (existing && existing.kind === "paypal-live" && existing.verifiedViaPayPal) {
        statuses[id] = {
          verified: true,
          kind: "paypal-live",
          paypalStatus: "COMPLETED",
          capturedAmount: existing.receipt.totalUsd,
          captureId: existing.receipt.captureId
        };
        continue;
      }
      if (!PAYPAL_ORDER_ID_RE.test(id) || id.startsWith("ORD-")) {
        statuses[id] = {
          verified: false,
          kind: "unverified",
          paypalStatus: "NOT_PAYPAL_ORDER"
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
              kind: "paypal-live",
              paypalStatus: "COMPLETED",
              capturedAmount: check.capturedAmount,
              captureId: check.captureId
            };
          } else {
            statuses[id] = {
              verified: false,
              kind: "unverified",
              paypalStatus: check.paypalStatus || "UNCOMPLETED"
            };
          }
        } else {
          statuses[id] = {
            verified: false,
            kind: "unverified",
            paypalStatus: "NOT_FOUND"
          };
        }
      } catch {
        statuses[id] = {
          verified: false,
          kind: "unverified",
          paypalStatus: "LOOKUP_ERROR"
        };
      }
    }
    res.json({ ok: true, statuses });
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
    const distIndexPath = path.join(distPath, "index.html");
    const cachedIndexHtml = fs.existsSync(distIndexPath) ? fs.readFileSync(distIndexPath, "utf8") : "";
    app.use(
      express.static(distPath, {
        index: false,
        maxAge: "7d",
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html") || filePath.endsWith("robots.txt") || filePath.endsWith("sitemap.xml")) {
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
      if (/^\/(crm|cms|admin|services)(\/|$)/i.test(req.path)) {
        res.setHeader("X-Robots-Tag", "noindex, nofollow");
      }
      if (cachedIndexHtml) {
        const forwardedHost = String(
          req.headers["x-forwarded-host"] || req.headers.host || ""
        ).split(",")[0].trim();
        const forwardedProto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
        const isLocal = !forwardedHost || /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(forwardedHost);
        const proto = forwardedProto === "http" ? "https" : forwardedProto || req.protocol || "https";
        const html = !isLocal && forwardedHost ? cachedIndexHtml.replaceAll(
          "https://3drequests.com/assets/aistudio/Sculptural_titanium_fan_with_red_wireframe_352aac26.png",
          `${proto}://${forwardedHost}/assets/aistudio/Sculptural_titanium_fan_with_red_wireframe_352aac26.png`
        ) : cachedIndexHtml;
        res.setHeader("Cache-Control", "no-cache");
        res.type("html").send(html);
        return;
      }
      res.sendFile(distIndexPath, (err) => {
        if (err) next(err);
      });
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`3D Requests Studio server running on port ${PORT}`);
  });
}
startServer();
