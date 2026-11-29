export interface ModelLoadProgressSnapshot {
  percent: number;
  stage: string;
  detail: string;
  loadedBytes: number;
  totalBytes: number;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Computes a bounded 0..85% download progress percentage from streamed bytes.
 * When Content-Length is missing, uses a smooth asymptotic curve so progress
 * remains responsive instead of appearing stuck at 0%.
 */
export function computeDownloadPercent(loadedBytes: number, totalBytes: number): number {
  const safeLoaded = Math.max(0, Number(loadedBytes) || 0);
  const safeTotal = Math.max(0, Number(totalBytes) || 0);

  if (safeTotal > 0) {
    const ratio = Math.min(1, safeLoaded / safeTotal);
    return Math.min(85, Math.max(6, Math.round(6 + ratio * 79)));
  }

  if (safeLoaded <= 0) return 6;
  // Asymptotic curve approaching 80% around ~16 MB when total size is unknown
  const pseudoRatio = 1 - Math.exp(-safeLoaded / (6 * 1024 * 1024));
  return Math.min(82, Math.max(8, Math.round(8 + pseudoRatio * 74)));
}

export function formatDownloadProgressDetail(loadedBytes: number, totalBytes: number): string {
  const safeLoaded = Math.max(0, Number(loadedBytes) || 0);
  const safeTotal = Math.max(0, Number(totalBytes) || 0);
  if (safeTotal > 0) {
    const remaining = Math.max(0, safeTotal - safeLoaded);
    if (remaining === 0) {
      return `${formatBytesCompact(safeTotal)} downloaded`;
    }
    return `${formatBytesCompact(safeLoaded)} / ${formatBytesCompact(safeTotal)} · ${formatBytesCompact(remaining)} left`;
  }
  if (safeLoaded > 0) {
    return `${formatBytesCompact(safeLoaded)} downloaded`;
  }
  return 'Connecting to 3D asset stream...';
}

export interface StreamFetchOptions {
  signal?: AbortSignal;
  retries?: number;
  timeoutMs?: number;
  onProgress?: (snap: ModelLoadProgressSnapshot) => void;
}

/**
 * Downloads a 3D asset ArrayBuffer via ReadableStream with live byte progress
 * and automatic retries for transient network or gateway errors.
 */
export async function fetchArrayBufferWithProgress(
  url: string,
  options: StreamFetchOptions = {}
): Promise<ArrayBuffer> {
  const maxRetries = options.retries ?? 2;
  const timeoutMs = options.timeoutMs ?? 45000;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (options.signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const attemptController = new AbortController();
    const onParentAbort = () => attemptController.abort();
    options.signal?.addEventListener('abort', onParentAbort, { once: true });

    const timeoutHandle = globalThis.setTimeout(() => {
      attemptController.abort();
    }, timeoutMs);

    try {
      options.onProgress?.({
        percent: 5,
        stage: attempt > 0 ? `Reconnecting (attempt ${attempt + 1})...` : 'Connecting to 3D asset...',
        detail: 'Preparing secure stream',
        loadedBytes: 0,
        totalBytes: 0,
      });

      const response = await fetch(url, {
        signal: attemptController.signal,
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while streaming 3D model`);
      }

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        throw new Error('Upstream returned HTML instead of a binary 3D model');
      }

      const contentLenHeader = response.headers.get('content-length');
      const totalBytes = contentLenHeader ? parseInt(contentLenHeader, 10) || 0 : 0;

      if (!response.body || typeof response.body.getReader !== 'function') {
        const buffer = await response.arrayBuffer();
        options.onProgress?.({
          percent: 85,
          stage: 'Downloaded 3D file',
          detail: formatDownloadProgressDetail(buffer.byteLength, buffer.byteLength),
          loadedBytes: buffer.byteLength,
          totalBytes: buffer.byteLength,
        });
        return buffer;
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let loadedBytes = 0;
      let lastReportMs = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          loadedBytes += value.byteLength;

          const now = Date.now();
          if (now - lastReportMs >= 55) {
            lastReportMs = now;
            const pct = computeDownloadPercent(loadedBytes, totalBytes);
            options.onProgress?.({
              percent: pct,
              stage: 'Downloading 3D model...',
              detail: formatDownloadProgressDetail(loadedBytes, totalBytes),
              loadedBytes,
              totalBytes,
            });
          }
        }
      }

      const combined = new Uint8Array(loadedBytes);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }

      options.onProgress?.({
        percent: 86,
        stage: 'Parsing 3D geometry & colors...',
        detail: formatDownloadProgressDetail(loadedBytes, totalBytes || loadedBytes),
        loadedBytes,
        totalBytes: totalBytes || loadedBytes,
      });

      return combined.buffer;
    } catch (err) {
      if (options.signal?.aborted) {
        throw err;
      }
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < maxRetries) {
        await new Promise((r) => globalThis.setTimeout(r, 450 * (attempt + 1)));
      }
    } finally {
      globalThis.clearTimeout(timeoutHandle);
      options.signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError || new Error('Failed to load 3D model');
}
