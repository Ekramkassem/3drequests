const ALLOWED_DRIVE_HOSTS = new Set([
  'drive.usercontent.google.com',
  'drive.google.com',
  'docs.google.com',
]);

function decodeBasicHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function isAllowedDriveHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && ALLOWED_DRIVE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Extracts and strictly validates the Google Drive virus-scan / large-file confirmation
 * download URL from an HTML interstitial response. Never follows arbitrary external hosts.
 */
export function extractDriveConfirmDownloadUrl(html: string, fileId: string): string | null {
  if (!html || typeof html !== 'string') return null;

  // 1. Parse <form ... action="..."> plus hidden inputs (Drive's modern download-form interstitial)
  const formMatch = html.match(/<form[^>]*\bid=["']download-form["'][^>]*>[\s\S]*?<\/form>/i)
    || html.match(/<form[^>]*action=["']([^"']*drive\.(?:usercontent\.)?google\.com[^"']*)["'][^>]*>[\s\S]*?<\/form>/i);

  if (formMatch) {
    const formHtml = formMatch[0];
    const actionMatch = formHtml.match(/\baction=["']([^"']+)["']/i);
    if (actionMatch?.[1]) {
      const actionRaw = decodeBasicHtmlEntities(actionMatch[1].trim());
      if (isAllowedDriveHttpsUrl(actionRaw)) {
        const target = new URL(actionRaw);
        const inputRegex = /<input\b[^>]*>/gi;
        let inputTag: RegExpExecArray | null;
        while ((inputTag = inputRegex.exec(formHtml)) !== null) {
          const tag = inputTag[0];
          const nameMatch = tag.match(/\bname=["']([^"']+)["']/i);
          const valMatch = tag.match(/\bvalue=["']([^"']*)["']/i);
          if (nameMatch?.[1]) {
            const key = nameMatch[1].trim();
            const val = valMatch ? decodeBasicHtmlEntities(valMatch[1]) : '';
            if (val && /^[a-zA-Z0-9_.-]{1,40}$/.test(key)) {
              target.searchParams.set(key, val);
            }
          }
        }
        if (!target.searchParams.get('id')) {
          target.searchParams.set('id', fileId);
        }
        if (!target.searchParams.get('export')) {
          target.searchParams.set('export', 'download');
        }
        if (isAllowedDriveHttpsUrl(target.toString())) {
          return target.toString();
        }
      }
    }
  }

  // 2. Fallback: look for href/json confirm & uuid tokens scoped strictly to Google Drive host
  const directJsonMatch = html.match(/"downloadUrl"\s*:\s*"(https:\/\/[^"]+)"/i);
  if (directJsonMatch?.[1]) {
    const unescaped = directJsonMatch[1].replace(/\\u003d/gi, '=').replace(/\\u0026/gi, '&').replace(/\\\//g, '/');
    if (isAllowedDriveHttpsUrl(unescaped)) {
      return unescaped;
    }
  }

  const confirmMatch = html.match(/[?&]confirm=([a-zA-Z0-9_-]{1,64})/i);
  const uuidMatch = html.match(/[?&]uuid=([a-zA-Z0-9_-]{4,128})/i);
  if (confirmMatch?.[1] || uuidMatch?.[1]) {
    const target = new URL('https://drive.usercontent.google.com/download');
    target.searchParams.set('id', fileId);
    target.searchParams.set('export', 'download');
    target.searchParams.set('confirm', confirmMatch?.[1] || 't');
    if (uuidMatch?.[1]) {
      target.searchParams.set('uuid', uuidMatch[1]);
    }
    return target.toString();
  }

  return null;
}

/**
 * Normalizes a caller-supplied origin URL to a strict origin (protocol + host + optional port)
 * so PayPal return_url / cancel_url cannot be redirected to arbitrary external phishing paths.
 */
export function sanitizeSafeReturnOrigin(
  rawOrigin: string | undefined | null,
  fallbackOrigin = 'https://3drequests.com'
): string {
  const tryParse = (candidate: string | undefined | null): string | null => {
    if (!candidate || typeof candidate !== 'string') return null;
    try {
      const u = new URL(candidate.trim());
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      return u.origin;
    } catch {
      return null;
    }
  };

  return tryParse(rawOrigin) || tryParse(fallbackOrigin) || 'https://3drequests.com';
}

export interface PayPalOrderLink {
  href?: string;
  rel?: string;
  method?: string;
}

export function extractPayPalApprovalUrl(links: unknown): string | null {
  if (!Array.isArray(links)) return null;
  const preferredOrder = ['payer-action', 'approve'];
  for (const relName of preferredOrder) {
    const match = (links as PayPalOrderLink[]).find(
      (l) => typeof l?.rel === 'string' && l.rel.toLowerCase() === relName && typeof l.href === 'string'
    );
    if (match?.href) {
      try {
        const u = new URL(match.href);
        if (
          u.protocol === 'https:' &&
          (u.hostname.toLowerCase() === 'paypal.com' || u.hostname.toLowerCase().endsWith('.paypal.com'))
        ) {
          return u.toString();
        }
      } catch {
        // Skip invalid href
      }
    }
  }
  return null;
}
