import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileBox,
  HardDrive,
  Mail,
  ShieldAlert,
  Volume2,
} from 'lucide-react';
import { auth } from '../../firebase.ts';
import type {
  PageType,
  ProductFileAsset,
  ProductOrderReceipt,
  StudioProduct3D,
} from '../../types.ts';
import {
  formatFileSize,
  resolveDownloadFiles,
  resolveFileAssetDownloadLinks,
} from '../../utils/productDeliveryMath.ts';
import {
  fetchStudioProductBySlug,
  loadStoredOrderReceipt,
  recordProductFileDownload,
  recordProductOrderReceipt,
} from '../../utils/productDeliveryStore.ts';
import { exportProceduralPresetToGlbBlob } from '../product/procedural3DModels.ts';
import { soundFX } from '../../utils/soundFX.ts';

interface ProductDownloadPageProps {
  productSlug: string;
  orderId?: string | null;
  downloadToken?: string | null;
  ppCapture?: boolean;
  onNavigate: (page: PageType) => void;
  onOpenProduct: (slug: string) => void;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  rotation: number;
  vRot: number;
  alpha: number;
}

const CONFETTI_COLORS = ['#fe1e34', '#22d3ee', '#34d399', '#fbbf24', '#f4f4f5'];

const CelebrationBurstCanvas: React.FC<{ reducedMotion: boolean }> = ({ reducedMotion }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();

    const originX = canvas.width * 0.5;
    const originY = Math.min(260, canvas.height * 0.34);
    const particles: ConfettiParticle[] = Array.from({ length: 78 }, (_, idx) => {
      const angle = (Math.PI * 2 * idx) / 78 + (Math.random() - 0.5) * 0.25;
      const speed = 2.8 + Math.random() * 6.4;
      return {
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 2.6,
        size: 4 + Math.random() * 5,
        color: CONFETTI_COLORS[idx % CONFETTI_COLORS.length],
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 0.22,
        alpha: 1,
      };
    });

    let rafId = 0;
    let frames = 0;

    const step = () => {
      frames += 1;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      let alive = false;
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.14;
        p.vx *= 0.985;
        p.rotation += p.vRot;
        p.alpha = Math.max(0, p.alpha - 0.0085);
        if (p.alpha > 0.01) {
          alive = true;
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * 0.5, -p.size * 0.35, p.size, p.size * 0.7);
          ctx.restore();
        }
      }

      if (alive && frames < 190) {
        rafId = window.requestAnimationFrame(step);
      } else {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-20 w-full h-full"
    />
  );
};

function getFileDirectProxyHref(
  product: StudioProduct3D,
  file: ProductFileAsset,
  receipt?: ProductOrderReceipt | null
): string | null {
  const links = resolveFileAssetDownloadLinks(file);
  const authParams = receipt
    ? `&order=${encodeURIComponent(receipt.orderId)}&slug=${encodeURIComponent(
        product.slug
      )}${receipt.downloadToken ? `&dt=${encodeURIComponent(receipt.downloadToken)}` : ''}`
    : '';
  if (file.driveFileId) {
    const safeName = encodeURIComponent(file.fileName || `${product.slug}.${file.format}`);
    return `/api/products/drive-proxy/${encodeURIComponent(
      file.driveFileId
    )}?download=1&filename=${safeName}${authParams}`;
  }
  if (file.modelUrl) {
    if (file.modelUrl.startsWith('https://res.cloudinary.com/')) {
      const safeName = encodeURIComponent(file.fileName || `${product.slug}.${file.format}`);
      return `/api/products/cloud-raw?src=${encodeURIComponent(
        file.modelUrl
      )}&filename=${safeName}&download=1${authParams}`;
    }
    return file.modelUrl.includes('?')
      ? `${file.modelUrl}&download=1${authParams}`
      : `${file.modelUrl}?download=1${authParams}`;
  }
  return links.directUrl;
}

export const ProductDownloadPage: React.FC<ProductDownloadPageProps> = ({
  productSlug,
  orderId,
  downloadToken,
  ppCapture = false,
  onNavigate,
  onOpenProduct,
}) => {
  const [shouldReduceMotion] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const [product, setProduct] = useState<StudioProduct3D | null>(null);
  const [receipt, setReceipt] = useState<ProductOrderReceipt | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [captureError, setCaptureError] = useState<string>('');
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [isDownloadingAll, setIsDownloadingAll] = useState<boolean>(false);
  const [downloadedFileIds, setDownloadedFileIds] = useState<Record<string, boolean>>({});
  const [downloadStatus, setDownloadStatus] = useState<string>('');
  const chimePlayedRef = useRef<boolean>(false);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setCaptureError('');
    setReceipt(null);

    (async () => {
      const loaded = await fetchStudioProductBySlug(productSlug);
      if (!active) return;
      setProduct(loaded);

      if (!loaded) {
        setIsLoading(false);
        return;
      }

      const stored = loadStoredOrderReceipt(productSlug, orderId);
      const effectiveOrderId =
        (orderId && orderId.trim()) ||
        (stored && stored.orderId) ||
        '';
      const effectiveToken =
        (downloadToken && downloadToken.trim()) ||
        (stored && stored.orderId === effectiveOrderId ? stored.downloadToken || '' : '');

      // 1. Returning from PayPal Hosted Checkout Link (?pp_capture=1&token=ORDER_ID)
      if (ppCapture && effectiveOrderId) {
        let pendingMeta: {
          subtotalUsd?: number;
          taxAmountUsd?: number;
          totalUsd?: number;
          buyerName?: string;
          buyerEmail?: string;
        } = {};
        try {
          const rawPending =
            sessionStorage.getItem(`studio_pending_paypal_order_v1:${effectiveOrderId}`) ||
            sessionStorage.getItem(`studio_pending_paypal_order_v1:latest:${productSlug}`);
          if (rawPending) pendingMeta = JSON.parse(rawPending);
        } catch {
          // Ignore storage read error
        }

        try {
          const capRes = await fetch('/api/paypal/capture-product-order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orderId: effectiveOrderId,
              productId: loaded.id,
              productSlug: loaded.slug,
              productName: loaded.name,
              payerName: pendingMeta.buyerName || '',
              payerEmail: pendingMeta.buyerEmail || '',
              paymentMethod: 'PayPal Direct Checkout Link',
              subtotalUsd: pendingMeta.subtotalUsd ?? loaded.priceUsd,
              taxAmountUsd: pendingMeta.taxAmountUsd ?? loaded.taxAmountUsd,
              totalUsd: pendingMeta.totalUsd ?? loaded.totalUsd,
              originUrl: window.location.origin,
            }),
          });
          const capData = (await capRes.json().catch(() => null)) as {
            ok?: boolean;
            verified?: boolean;
            verifiedViaPayPal?: boolean;
            orderId?: string;
            captureId?: string;
            payerEmail?: string;
            payerName?: string;
            totalUsd?: number;
            downloadToken?: string;
            invoiceEmailSent?: boolean;
            paidAtMs?: number;
            error?: string;
          } | null;

          if (!active) return;
          if (!capRes.ok || !capData?.ok || !capData?.verified) {
            throw new Error(
              capData?.error || 'Could not verify your PayPal payment.'
            );
          }

          const verifiedReceipt: ProductOrderReceipt = {
            orderId: capData.orderId || effectiveOrderId,
            captureId: capData.captureId || effectiveOrderId,
            productId: loaded.id,
            productSlug: loaded.slug,
            productName: loaded.name,
            thumbnailUrl: loaded.thumbnailUrl,
            subtotalUsd: pendingMeta.subtotalUsd ?? loaded.priceUsd,
            taxAmountUsd: pendingMeta.taxAmountUsd ?? loaded.taxAmountUsd,
            totalUsd: capData.totalUsd ?? loaded.totalUsd,
            currency: 'USD',
            buyerName: pendingMeta.buyerName || capData.payerName || 'Verified Buyer',
            buyerEmail: capData.payerEmail || pendingMeta.buyerEmail || 'client@3drequests.com',
            paymentMethod: 'PayPal Direct Checkout Link',
            paidAtMs: capData.paidAtMs || Date.now(),
            downloadToken: capData.downloadToken,
            verifiedViaPayPal: Boolean(capData.verifiedViaPayPal),
            invoiceEmailSent: Boolean(capData.invoiceEmailSent),
          };
          await recordProductOrderReceipt(verifiedReceipt);
          if (!active) return;
          setReceipt(verifiedReceipt);
          setIsLoading(false);

          // Normalize URL cleanly to permanent verified order receipt hash
          try {
            const cleanHash = `#download/${encodeURIComponent(loaded.slug)}?order=${encodeURIComponent(
              verifiedReceipt.orderId
            )}${
              verifiedReceipt.downloadToken
                ? `&dt=${encodeURIComponent(verifiedReceipt.downloadToken)}`
                : ''
            }`;
            window.history.replaceState(null, '', `${window.location.pathname}${cleanHash}`);
          } catch {
            // Non-fatal
          }
          return;
        } catch (err) {
          if (!active) return;
          setCaptureError(
            err instanceof Error ? err.message : 'PayPal payment verification is incomplete.'
          );
          setIsLoading(false);
          return;
        }
      }

      // 2. Always verify order authenticity against the backend PayPal / HMAC gate (never trust unverified URLs or raw localStorage alone)
      if (!effectiveOrderId) {
        setCaptureError(
          'A confirmed PayPal payment is required before unlocking the 3D download vault.'
        );
        setIsLoading(false);
        return;
      }

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (effectiveOrderId.startsWith('PREVIEW-') && auth.currentUser) {
          const idToken = await auth.currentUser.getIdToken().catch(() => '');
          if (idToken) headers.Authorization = `Bearer ${idToken}`;
        }

        const verifyRes = await fetch('/api/paypal/verify-product-order', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            productSlug: loaded.slug,
            orderId: effectiveOrderId,
            downloadToken: effectiveToken,
          }),
        });
        const verifyData = (await verifyRes.json().catch(() => null)) as {
          ok?: boolean;
          verified?: boolean;
          kind?: string;
          downloadToken?: string;
          receipt?: ProductOrderReceipt;
          error?: string;
        } | null;

        if (!active) return;
        if (!verifyRes.ok || !verifyData?.ok || !verifyData?.verified) {
          throw new Error(
            verifyData?.error ||
              'Payment could not be verified with PayPal. Complete checkout to access files.'
          );
        }

        const serverReceipt = verifyData.receipt;
        const finalToken = verifyData.downloadToken || effectiveToken || serverReceipt?.downloadToken;
        const mergedReceipt: ProductOrderReceipt = {
          orderId: serverReceipt?.orderId || stored?.orderId || effectiveOrderId,
          captureId: serverReceipt?.captureId || stored?.captureId || effectiveOrderId,
          productId: loaded.id,
          productSlug: loaded.slug,
          productName: loaded.name,
          thumbnailUrl: loaded.thumbnailUrl,
          subtotalUsd: stored?.subtotalUsd ?? serverReceipt?.subtotalUsd ?? loaded.priceUsd,
          taxAmountUsd: stored?.taxAmountUsd ?? serverReceipt?.taxAmountUsd ?? loaded.taxAmountUsd,
          totalUsd: stored?.totalUsd ?? serverReceipt?.totalUsd ?? loaded.totalUsd,
          currency: 'USD',
          buyerName: stored?.buyerName || serverReceipt?.buyerName || 'Verified Buyer',
          buyerEmail: stored?.buyerEmail || serverReceipt?.buyerEmail || '',
          paymentMethod:
            stored?.paymentMethod || serverReceipt?.paymentMethod || 'PayPal Official Checkout',
          paidAtMs: stored?.paidAtMs || serverReceipt?.paidAtMs || Date.now(),
          downloadToken: finalToken,
          verifiedViaPayPal:
            verifyData.kind === 'paypal-live' || Boolean(stored?.verifiedViaPayPal),
          invoiceEmailSent: Boolean(stored?.invoiceEmailSent ?? serverReceipt?.invoiceEmailSent),
        };

        setReceipt(mergedReceipt);
        setIsLoading(false);
      } catch (err) {
        if (!active) return;
        setCaptureError(
          err instanceof Error
            ? err.message
            : 'Verified PayPal payment could not be confirmed for this order.'
        );
        setIsLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [productSlug, orderId, downloadToken, ppCapture]);

  useEffect(() => {
    if (!isLoading && !captureError && product && receipt && !chimePlayedRef.current) {
      chimePlayedRef.current = true;
      soundFX.playPaymentCelebration();
    }
  }, [isLoading, captureError, product, receipt]);

  const files = useMemo(() => (product ? resolveDownloadFiles(product) : []), [product]);
  const primaryFile = files[0] || null;
  const primaryLinks = useMemo(
    () => (primaryFile ? resolveFileAssetDownloadLinks(primaryFile) : { directUrl: null, driveUrl: null }),
    [primaryFile]
  );

  const trackDownload = (file: ProductFileAsset) => {
    if (!product || !receipt) return;
    setDownloadedFileIds((prev) => ({ ...prev, [file.id]: true }));
    recordProductFileDownload({
      orderId: receipt.orderId,
      productId: product.id,
      productSlug: product.slug,
      buyerName: receipt.buyerName,
      buyerEmail: receipt.buyerEmail,
      fileName: file.fileName || `${product.slug}.${file.format}`,
    }).catch(() => {});
  };

  const handleDownloadFile = async (file: ProductFileAsset, silent = false) => {
    if (!product || !receipt) return;
    if (!silent) soundFX.playSelect();

    trackDownload(file);
    const directHref = getFileDirectProxyHref(product, file, receipt);
    const targetFileName = file.fileName || `${product.slug}-${file.id}.${file.format}`;

    if (directHref) {
      setDownloadStatus(`Downloading ${targetFileName}...`);
      const a = document.createElement('a');
      a.href = directHref;
      a.download = targetFileName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      if (!silent) {
        window.setTimeout(() => setDownloadStatus(`Download started for ${targetFileName}`), 450);
      }
      return;
    }

    // Starter showcase product without external Drive link: export genuine .glb right from Three.js
    setDownloadingFileId(file.id);
    setDownloadStatus(`Packaging ${targetFileName}...`);
    try {
      const blob = await exportProceduralPresetToGlbBlob(
        file.proceduralPreset || product.proceduralPreset
      );
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = targetFileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
      setDownloadStatus(`Downloaded ${targetFileName}`);
    } catch {
      setDownloadStatus('Could not package 3D file. Please try again.');
    } finally {
      setDownloadingFileId(null);
    }
  };

  const handleDownloadAllFiles = async () => {
    if (!files.length) return;
    soundFX.playSelect();
    setIsDownloadingAll(true);
    for (let i = 0; i < files.length; i += 1) {
      setDownloadStatus(`Downloading file ${i + 1} of ${files.length}...`);
      await handleDownloadFile(files[i], true);
      if (i < files.length - 1) {
        await new Promise((r) => window.setTimeout(r, 320));
      }
    }
    setIsDownloadingAll(false);
    setDownloadStatus(`All ${files.length} files queued for download!`);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#08080a] pt-24 flex flex-col items-center justify-center gap-3 px-6">
        <div className="w-9 h-9 rounded-full border-2 border-white/15 border-t-emerald-400 animate-spin" />
        <p className="text-xs font-mono text-[#9e9b9b]">
          {ppCapture ? 'Confirming your PayPal payment...' : 'Preparing your 3D download vault...'}
        </p>
      </div>
    );
  }

  if (captureError && product) {
    return (
      <div
        data-testid="payment-required-gate"
        className="min-h-screen bg-[#08080a] pt-28 pb-20 px-6 flex items-center justify-center"
      >
        <div className="max-w-md w-full rounded-[18px] bg-[#111115] border border-white/12 p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#fe1e34]/15 border border-[#fe1e34]/40 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6 text-[#fe1e34]" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#fcfcfc]">
            Payment Verification Required
          </h1>
          <p className="text-sm text-[#c7c4d4]">{captureError}</p>
          <button
            type="button"
            onClick={() => onOpenProduct(product.slug)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[10px] bg-[#fe1e34] hover:bg-[#e1192d] text-white text-sm font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Product Checkout</span>
          </button>
        </div>
      </div>
    );
  }

  if (!product || !receipt) {
    return (
      <div className="min-h-screen bg-[#08080a] pt-28 pb-20 px-6 flex items-center justify-center">
        <div className="max-w-md w-full rounded-[18px] bg-[#111115] border border-white/12 p-7 text-center space-y-4">
          <h1 className="font-display text-2xl font-bold text-[#fcfcfc]">
            Download Link Unavailable
          </h1>
          <p className="text-sm text-[#9e9b9b]">
            We could not find a matching product for <span className="font-mono">{productSlug}</span>.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[10px] bg-[#fe1e34] text-white text-sm font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </button>
        </div>
      </div>
    );
  }

  const totalSizeBytes = files.reduce((acc, f) => acc + (f.fileSizeBytes || 0), 0);

  return (
    <div
      data-testid="product-download-page"
      className="relative min-h-screen bg-[#08080a] text-[#fcfcfc] pt-28 pb-20 px-4 sm:px-6 flex items-center justify-center overflow-hidden"
    >
      <CelebrationBurstCanvas reducedMotion={shouldReduceMotion} />

      <motion.div
        initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 26, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-2xl rounded-[22px] bg-[#101016] border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.65)] p-6 sm:p-9 space-y-7"
      >
        {/* Celebratory Payment Verified Header */}
        <div className="flex flex-col items-center text-center space-y-4">
          <motion.div
            initial={shouldReduceMotion ? { scale: 1 } : { scale: 0.4, rotate: -18 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.08 }}
            className="w-20 h-20 rounded-full bg-emerald-500/15 border border-emerald-400/50 flex items-center justify-center shadow-[0_0_45px_rgba(16,185,129,0.28)]"
          >
            <CheckCircle2 className="w-10 h-10 text-emerald-400" />
          </motion.div>

          <div className="space-y-1.5">
            <p className="text-xs font-mono uppercase tracking-[0.22em] text-emerald-400">
              Payment Confirmed · Instant Release
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#fcfcfc]">
              Thank You! Your 3D Model Is Ready
            </h1>
            <p className="text-sm text-[#b2afc0] max-w-lg mx-auto">
              {files.length === 0
                ? 'Your payment has been verified, but no downloadable delivery files are assigned to this product yet.'
                : files.length > 1
                  ? `Your payment has been verified and all ${files.length} production 3D files are unlocked for immediate download.`
                  : 'Your payment has been verified and your production 3D file is unlocked for immediate download.'}
            </p>
            {receipt.invoiceEmailSent && receipt.buyerEmail && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[8px] bg-emerald-500/10 border border-emerald-400/30 text-xs font-mono text-emerald-300 mt-1">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span>Invoice &amp; download link emailed to {receipt.buyerEmail}</span>
              </div>
            )}
          </div>
        </div>

        {/* Product & Order Receipt Summary */}
        <div className="rounded-[16px] bg-[#16161e] border border-white/10 p-5 space-y-4">
          <div className="flex items-center gap-4">
            {product.thumbnailUrl ? (
              <img
                src={product.thumbnailUrl}
                alt={product.name}
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-[12px] object-cover border border-white/15 shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-[12px] bg-[#1f1f2a] border border-white/12 flex items-center justify-center shrink-0">
                <FileBox className="w-7 h-7 text-[#fe1e34]" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg font-bold text-[#fcfcfc] truncate">
                {product.name}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9b98a6] mt-0.5 font-mono">
                {files.length > 1 ? (
                  <>
                    <span className="text-[#22d3ee]">{files.length} Files Included</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {Array.from(new Set(files.map((f) => `.${f.format.toUpperCase()}`))).join(' + ')}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatFileSize(totalSizeBytes)}</span>
                  </>
                ) : primaryFile ? (
                  <>
                    <span>{primaryFile.fileName || `${product.slug}.${primaryFile.format}`}</span>
                    <span aria-hidden="true">·</span>
                    <span>{primaryFile.format.toUpperCase()}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatFileSize(primaryFile.fileSizeBytes)}</span>
                  </>
                ) : (
                  <span className="text-amber-300">No delivery files assigned yet</span>
                )}
              </div>
            </div>
          </div>

          <div className="h-px bg-white/10" />

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <dt className="text-[#8e8b9b] font-mono">Order ID</dt>
              <dd className="font-mono text-[#fcfcfc] truncate mt-0.5">{receipt.orderId}</dd>
            </div>
            <div>
              <dt className="text-[#8e8b9b] font-mono">Subtotal</dt>
              <dd className="font-mono tabular-nums text-[#fcfcfc] mt-0.5">
                ${receipt.subtotalUsd.toFixed(2)}
              </dd>
            </div>
            <div>
              <dt className="text-[#8e8b9b] font-mono">Tax</dt>
              <dd className="font-mono tabular-nums text-[#fcfcfc] mt-0.5">
                ${receipt.taxAmountUsd.toFixed(2)}
              </dd>
            </div>
            <div>
              <dt className="text-[#8e8b9b] font-mono">Total Paid</dt>
              <dd className="font-mono font-bold tabular-nums text-emerald-400 mt-0.5">
                ${receipt.totalUsd.toFixed(2)} USD
              </dd>
            </div>
          </dl>
        </div>

        {/* Download Actions: Multi-File Vault OR Single-File Actions */}
        <div className="space-y-3">
          {files.length > 1 ? (
            <div data-testid="multi-file-download-list" className="space-y-3">
              <button
                type="button"
                disabled={isDownloadingAll || downloadingFileId !== null}
                onClick={handleDownloadAllFiles}
                className="w-full h-12 px-5 rounded-[12px] bg-[#fe1e34] hover:bg-[#e3182c] text-white font-semibold text-sm inline-flex items-center justify-center gap-2.5 shadow-[0_12px_32px_rgba(254,30,52,0.3)] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>
                  {isDownloadingAll
                    ? 'Downloading All Files...'
                    : `Download All Files (${files.length})`}
                </span>
              </button>

              <div className="space-y-2">
                {files.map((file, idx) => {
                  const links = resolveFileAssetDownloadLinks(file);
                  const isBusy = downloadingFileId === file.id;
                  const isDone = Boolean(downloadedFileIds[file.id]);
                  return (
                    <div
                      key={file.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[12px] bg-[#16161e] border border-white/10 px-4 py-3"
                    >
                      <div className="min-w-0 flex items-center gap-3">
                        <span className="w-7 h-7 rounded-[8px] bg-[#22222d] border border-white/10 flex items-center justify-center text-[11px] font-mono text-[#c9c7d4] shrink-0">
                          0{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#fcfcfc] truncate">
                            {file.label}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#9b98a6] mt-0.5">
                            <span className="uppercase text-[#22d3ee]">.{file.format}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{file.fileName}</span>
                            {file.fileSizeBytes > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">{formatFileSize(file.fileSizeBytes)}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={isBusy || isDownloadingAll}
                          onClick={() => handleDownloadFile(file)}
                          className={`h-9 px-3.5 rounded-[9px] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                            isDone
                              ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                              : 'bg-white/10 hover:bg-[#fe1e34] text-white border border-white/12'
                          }`}
                        >
                          {isDone ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Download className="w-3.5 h-3.5" />
                          )}
                          <span>{isBusy ? 'Preparing...' : isDone ? 'Downloaded' : 'Download'}</span>
                        </button>

                        {links.driveUrl && (
                          <a
                            href={links.driveUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              soundFX.playSelect();
                              trackDownload(file);
                            }}
                            className="h-9 px-3 rounded-[9px] bg-[#1c1c26] hover:bg-[#262635] border border-white/14 text-xs font-mono text-[#22d3ee] inline-flex items-center gap-1.5 transition-colors"
                          >
                            <HardDrive className="w-3.5 h-3.5" />
                            <span>Drive</span>
                            <ExternalLink className="w-3 h-3 opacity-75" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : primaryFile ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={downloadingFileId === primaryFile.id}
                onClick={() => handleDownloadFile(primaryFile)}
                className="h-12 px-5 rounded-[12px] bg-[#fe1e34] hover:bg-[#e3182c] text-white font-semibold text-sm inline-flex items-center justify-center gap-2.5 shadow-[0_12px_32px_rgba(254,30,52,0.3)] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>
                  {downloadingFileId === primaryFile.id
                    ? 'Preparing 3D File...'
                    : 'Download 3D Model Directly'}
                </span>
              </button>

              {primaryLinks.driveUrl ? (
                <a
                  href={primaryLinks.driveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    soundFX.playSelect();
                    trackDownload(primaryFile);
                  }}
                  className="h-12 px-5 rounded-[12px] bg-[#181822] hover:bg-[#222230] border border-white/18 hover:border-[#22d3ee]/70 text-[#fcfcfc] font-semibold text-sm inline-flex items-center justify-center gap-2.5 transition-colors"
                >
                  <HardDrive className="w-4 h-4 text-[#22d3ee] shrink-0" />
                  <span>Open in Google Drive</span>
                  <ExternalLink className="w-3.5 h-3.5 opacity-75 shrink-0" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playSelect();
                    onOpenProduct(product.slug);
                  }}
                  className="h-12 px-5 rounded-[12px] bg-[#181822] hover:bg-[#222230] border border-white/18 text-[#fcfcfc] font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4 shrink-0" />
                  <span>Back to 3D Inspector</span>
                </button>
              )}
            </div>
          ) : (
            <div className="rounded-[12px] bg-amber-500/10 border border-amber-400/35 p-4 text-center text-xs text-amber-200 leading-relaxed">
              No downloadable delivery files are assigned to this product yet. Please contact studio support with your Order ID (<span className="font-mono">{receipt.orderId}</span>).
            </div>
          )}

          {downloadStatus && (
            <p className="text-center text-xs font-mono text-emerald-300">{downloadStatus}</p>
          )}
        </div>

        {/* Footer Utility Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10 text-xs text-[#9b98a6]">
          <button
            type="button"
            onClick={() => soundFX.playPaymentCelebration()}
            className="inline-flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5 text-[#22d3ee]" />
            <span>Replay Celebration Chime</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenProduct(product.slug)}
            className="inline-flex items-center gap-1.5 hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to 3D Product Page</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};
