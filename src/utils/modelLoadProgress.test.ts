import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDownloadPercent,
  fetchArrayBufferWithProgress,
  formatBytesCompact,
  formatDownloadProgressDetail,
} from './modelLoadProgress.ts';

test('computeDownloadPercent computes accurate bounded progress with and without totalBytes', () => {
  assert.equal(computeDownloadPercent(0, 1000), 6);
  assert.equal(computeDownloadPercent(500, 1000), 46);
  assert.equal(computeDownloadPercent(1000, 1000), 85);
  assert.equal(computeDownloadPercent(2000, 1000), 85);

  const p1 = computeDownloadPercent(512 * 1024, 0);
  const p2 = computeDownloadPercent(6 * 1024 * 1024, 0);
  assert.ok(p1 >= 8 && p1 < p2 && p2 <= 82);
});

test('formatBytesCompact and formatDownloadProgressDetail show clear remaining bytes', () => {
  assert.equal(formatBytesCompact(512), '512 B');
  assert.equal(formatBytesCompact(2048), '2.0 KB');
  assert.equal(formatBytesCompact(5 * 1024 * 1024), '5.00 MB');

  const detail = formatDownloadProgressDetail(4 * 1024 * 1024, 10 * 1024 * 1024);
  assert.match(detail, /4\.00 MB \/ 10\.00 MB · 6\.00 MB left/);
});

test('fetchArrayBufferWithProgress retries transient errors and reports stream progress', async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = (async () => {
    calls += 1;
    if (calls === 1) {
      return new Response('temporary error', { status: 502 });
    }
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6]);
    return new Response(payload, {
      status: 200,
      headers: {
        'content-type': 'model/gltf-binary',
        'content-length': String(payload.byteLength),
      },
    });
  }) as typeof fetch;

  try {
    const events: number[] = [];
    const buf = await fetchArrayBufferWithProgress('https://example.com/model.glb', {
      retries: 1,
      onProgress: (snap) => events.push(snap.percent),
    });
    assert.equal(calls, 2);
    assert.equal(buf.byteLength, 6);
    assert.ok(events.some((p) => p >= 85));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchArrayBufferWithProgress rejects HTML interstitial responses', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    return new Response('<html>virus scan</html>', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    await assert.rejects(
      () => fetchArrayBufferWithProgress('https://example.com/file', { retries: 0 }),
      /HTML/i
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
