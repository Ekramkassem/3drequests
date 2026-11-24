import React, { useEffect, useState } from 'react';
import { Mail, Send, Shield, X, CheckCircle2, AlertCircle, Layers } from 'lucide-react';
import type { ClientRequestRecord } from '../types.ts';
import {
  DEFAULT_REQUEST_RECIPIENT_EMAIL,
  formatClientRequestEmail,
} from '../utils/gmailService.ts';

interface GmailConfirmSendModalProps {
  isOpen: boolean;
  request?: ClientRequestRecord | null;
  requests?: ClientRequestRecord[];
  connectedGmailEmail: string | null;
  isSending: boolean;
  errorMessage?: string | null;
  onConfirmSend: (recipientEmail: string) => Promise<void> | void;
  onClose: () => void;
}

/**
 * Mandatory human-in-the-loop confirmation modal before executing
 * Gmail API users/me/messages/send (single or batch dispatch).
 * Renders structured previews strictly via React JSX bindings (no dangerouslySetInnerHTML).
 */
export const GmailConfirmSendModal: React.FC<GmailConfirmSendModalProps> = ({
  isOpen,
  request = null,
  requests,
  connectedGmailEmail,
  isSending,
  errorMessage,
  onConfirmSend,
  onClose,
}) => {
  const targetList: ClientRequestRecord[] =
    requests && requests.length > 0 ? requests : request ? [request] : [];
  const isBatch = targetList.length > 1;
  const primaryRequest = targetList[0] || null;

  const [recipientEmail, setRecipientEmail] = useState<string>(
    DEFAULT_REQUEST_RECIPIENT_EMAIL
  );
  const [localValidationError, setLocalValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (primaryRequest) {
      setRecipientEmail(primaryRequest.emailedTo || DEFAULT_REQUEST_RECIPIENT_EMAIL);
      setLocalValidationError(null);
    }
  }, [primaryRequest]);

  if (!isOpen || !primaryRequest) return null;

  const formatted = formatClientRequestEmail(primaryRequest, recipientEmail);
  const effectiveSource =
    primaryRequest.source === 'request-modal'
      ? '5-Step Design Configurator'
      : 'Contact Briefing Form';

  const handleConfirm = async () => {
    const trimmed = recipientEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setLocalValidationError('Enter a valid destination email address.');
      return;
    }
    setLocalValidationError(null);
    await onConfirmSend(trimmed);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmail-confirm-title"
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/85 backdrop-blur-xl overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-[16px] bg-[#100f12] border border-[#2d2b2e] shadow-[0_24px_80px_rgba(0,0,0,0.92)] overflow-hidden text-[#fcfcfc]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#151417] border-b border-[#262427] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[8px] bg-[#fe1e34]/15 border border-[#fe1e34]/40 flex items-center justify-center text-[#fe1e34]">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#fe1e34]">
                {isBatch
                  ? `BATCH GMAIL DISPATCH (${targetList.length} BRIEFS)`
                  : 'GMAIL DISPATCH CONFIRMATION'}
              </div>
              <h3 id="gmail-confirm-title" className="font-display text-lg font-bold text-[#fcfcfc]">
                {isBatch
                  ? `Confirm & Send ${targetList.length} Client Briefs via Gmail`
                  : 'Confirm & Send Formatted Brief via Gmail'}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSending}
            aria-label="Cancel Gmail send"
            className="p-2 rounded-[8px] border border-[#262525] text-[#9e9b9b] hover:text-[#fcfcfc] hover:border-[#fe1e34] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Envelope Controls */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-[8px] bg-[#0a0a0c] border border-[#242224]">
              <span className="block text-[10px] font-mono uppercase tracking-wider text-[#7e7b7b] mb-1">
                Sending From (Connected Gmail)
              </span>
              <span className="font-mono text-[#fcfcfc] font-medium break-all">
                {connectedGmailEmail || 'Authenticated Google Account'}
              </span>
            </div>

            <div className="p-3 rounded-[8px] bg-[#0a0a0c] border border-[#242224]">
              <label
                htmlFor="gmail-recipient-input"
                className="block text-[10px] font-mono uppercase tracking-wider text-[#7e7b7b] mb-1"
              >
                Send To Recipient Email *
              </label>
              <input
                id="gmail-recipient-input"
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                disabled={isSending}
                className="w-full bg-transparent text-xs font-mono text-[#fcfcfc] focus:outline-none border-b border-[#2d2b2e] focus:border-[#fe1e34] pb-0.5"
              />
            </div>
          </div>

          {isBatch ? (
            /* Batch Affected Items Summary List */
            <div className="rounded-[12px] border border-[#282628] bg-[#09090b] overflow-hidden">
              <div className="px-4 py-3 bg-[#151417] border-b border-[#262426] flex items-center justify-between text-xs font-mono">
                <span className="inline-flex items-center gap-2 text-[#fcfcfc] font-semibold">
                  <Layers className="w-3.5 h-3.5 text-[#fe1e34]" />
                  <span>{targetList.length} Briefs Queued for Immediate Gmail Delivery</span>
                </span>
                <span className="text-[10px] text-[#fe1e34] uppercase">To: {recipientEmail}</span>
              </div>
              <div className="divide-y divide-[#1d1c1f] max-h-60 overflow-y-auto">
                {targetList.map((item) => (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#fcfcfc] truncate">
                        {item.name} · <span className="text-[#fe1e34]">{item.sectorLabel}</span>
                      </div>
                      <div className="text-[11px] font-mono text-[#9e9b9b] truncate">
                        {item.email} · {item.budgetRange}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-[#d4d2d2] shrink-0">
                      {item.referenceCode}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="p-3 rounded-[8px] bg-[#0a0a0c] border border-[#242224] text-xs">
                <span className="block text-[10px] font-mono uppercase tracking-wider text-[#7e7b7b] mb-1">
                  Subject &amp; Reply-To
                </span>
                <div className="font-semibold text-[#fcfcfc]">{formatted.subject}</div>
                <div className="text-[11px] font-mono text-[#a3a0a0] mt-0.5">
                  Reply-To: {primaryRequest.email} ({primaryRequest.name})
                </div>
              </div>

              {/* Structured JSX Brief Preview (Zero dangerouslySetInnerHTML) */}
              <div className="rounded-[12px] border border-[#282628] bg-[#09090b] overflow-hidden">
                <div className="px-4 py-3 bg-gradient-to-r from-[#1a1012] to-[#111013] border-b border-[#262426] flex items-center justify-between">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#fe1e34] font-bold">
                      3D REQUESTS STUDIO · {primaryRequest.referenceCode}
                    </div>
                    <div className="font-display text-base font-bold text-[#fcfcfc] mt-0.5">
                      New Client Brief: {primaryRequest.sectorLabel || primaryRequest.projectType}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#18171a] border border-[#2b292d] text-[#b5b2b2]">
                    {effectiveSource}
                  </span>
                </div>

                <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs border-b border-[#1d1c1f]">
                  <div>
                    <span className="block text-[10px] font-mono uppercase text-[#767474]">Client</span>
                    <span className="font-semibold text-[#fcfcfc]">{primaryRequest.name}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-mono uppercase text-[#767474]">Chosen Sector</span>
                    <span className="font-semibold text-[#fcfcfc]">
                      {primaryRequest.sectorLabel || primaryRequest.projectType}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-mono uppercase text-[#767474]">Estimated Budget</span>
                    <span className="font-bold text-[#fe1e34]">{primaryRequest.budgetRange || 'Custom'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-mono uppercase text-[#767474]">Timeline</span>
                    <span className="text-[#d4d2d2]">{primaryRequest.desiredTimeline || 'Standard'}</span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-mono uppercase text-[#767474]">Scope Tier</span>
                    <span className="text-[#d4d2d2]">
                      {primaryRequest.executionTier || 'Standard Studio Brief'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] font-mono uppercase text-[#767474]">NDA</span>
                    <span className="inline-flex items-center gap-1 text-[#d4d2d2]">
                      <Shield className="w-3 h-3 text-[#fe1e34]" />
                      <span>{primaryRequest.requiresNda ? 'Required' : 'Standard'}</span>
                    </span>
                  </div>
                </div>

                {(primaryRequest.addons?.length ||
                  primaryRequest.company ||
                  primaryRequest.preferredChannel ||
                  primaryRequest.fileAttachmentName) && (
                  <div className="px-4 py-2.5 border-b border-[#1d1c1f] text-[11px] font-mono text-[#a9a6a6] flex flex-wrap gap-x-4 gap-y-1">
                    {primaryRequest.company && <span>Brand: {primaryRequest.company}</span>}
                    {primaryRequest.preferredChannel && (
                      <span>Channel: {primaryRequest.preferredChannel}</span>
                    )}
                    {primaryRequest.fileAttachmentName && (
                      <span>Attachment: {primaryRequest.fileAttachmentName}</span>
                    )}
                    {primaryRequest.addons && primaryRequest.addons.length > 0 && (
                      <span>Power-Ups: {primaryRequest.addons.join(', ')}</span>
                    )}
                  </div>
                )}

                <div className="p-4">
                  <div className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#fe1e34] mb-1.5">
                    Project Narrative &amp; Requirements
                  </div>
                  <p className="text-xs text-[#e7e4ee] leading-relaxed whitespace-pre-wrap">
                    {primaryRequest.projectDescription}
                  </p>
                </div>
              </div>
            </>
          )}

          {(localValidationError || errorMessage) && (
            <div className="p-3 rounded-[8px] bg-red-950/40 border border-[#fe1e34]/50 text-xs font-mono text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-[#fe1e34] shrink-0 mt-0.5" />
              <span>{localValidationError || errorMessage}</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-[#151417] border-t border-[#262427] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#8e8d8d]">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>Sends directly via Gmail API upon confirmation</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSending}
              className="px-4 py-2.5 rounded-[8px] bg-[#1c1b1e] hover:bg-[#272529] border border-[#2f2d32] text-xs font-mono text-[#d4d2d2] transition-colors disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleConfirm}
              disabled={isSending}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[8px] bg-[#fe1e34] hover:bg-[#df172b] text-white text-xs font-mono font-semibold uppercase tracking-wider transition-colors disabled:opacity-50 shadow-[0_0_20px_rgba(254,30,52,0.3)]"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isSending
                  ? 'Sending via Gmail...'
                  : isBatch
                  ? `Confirm & Send ${targetList.length} via Gmail`
                  : 'Confirm & Send via Gmail'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
