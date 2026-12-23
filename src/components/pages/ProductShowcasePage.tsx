import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Box,
  Check,
  ExternalLink,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { PageType, ProductOrderReceipt, StudioProduct3D } from '../../types.ts';
import {
  Interactive3DModelViewer,
  type ViewerLoadState,
} from '../product/Interactive3DModelViewer.tsx';
import { type ModelLoadProgressSnapshot } from '../../utils/modelLoadProgress.ts';
import {
  buildGoogleDriveLinks,
  calculateProductPricing,
  formatFileSize,
  isSecretTestBypassEmail,
  resolveDownloadFiles,
  resolveFileAssetPreviewUrl,
  resolvePreviewFiles,
} from '../../utils/productDeliveryMath.ts';
import {
  fetchStudioProductBySlug,
  recordProductOrderReceipt,
  recordProductPageView,
} from '../../utils/productDeliveryStore.ts';
import { soundFX } from '../../utils/soundFX.ts';

interface ProductShowcasePageProps {
  productSlug: string;
  onNavigate: (page: PageType) => void;
  onPaymentSuccess: (slug: string, orderId: string, downloadToken?: string) => void;
}

interface PayPalButtonsInstance {
  isEligible?: () => boolean;
  render: (container: HTMLElement | string) => Promise<void>;
  close?: () => Promise<void>;
}

interface PayPalWindow extends Window {
  paypal?: {
    FUNDING?: {
      PAYPAL: string;
      CARD: string;
    };
    Buttons: (options: Record<string, unknown>) => PayPalButtonsInstance;
  };
}

type CheckoutStepStage = 'idle' | 'pending' | 'verifying' | 'verified';

function formatUsd(val: number): string {
  return val.toFixed(2);
}

export const ProductShowcasePage: React.FC<ProductShowcasePageProps> = ({
  productSlug,
  onNavigate,
  onPaymentSuccess,
}) => {
  const [product, setProduct] = useState<StudioProduct3D | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [notFound, setNotFound] = useState<boolean>(false);

  // Multi-file version selector & sequenced loading state
  const [activeVersionId, setActiveVersionId] = useState<string>('');
  const [pendingModalVersionId, setPendingModalVersionId] = useState<string | null>(null);
  const [showVersionModal, setShowVersionModal] = useState<boolean>(false);
  const [modelStageReady, setModelStageReady] = useState<boolean>(false);
  const [modelLoadPercent, setModelLoadPercent] = useState<number>(0);

  // Buyer details for delivery receipt
  const [buyerName, setBuyerName] = useState<string>('');
  const [buyerEmail, setBuyerEmail] = useState<string>('');
  const [validationError, setValidationError] = useState<string>('');

  // PayPal SDK & hosted fallback state (strictly loaded ONLY AFTER 3D model is ready)
  const [paypalSdkReady, setPaypalSdkReady] = useState<boolean>(false);
  const [paypalButtonsReady, setPaypalButtonsReady] = useState<boolean>(false);
  const [paypalRetryKey, setPaypalRetryKey] = useState<number>(0);
  const [paypalAutoRetried, setPaypalAutoRetried] = useState<boolean>(false);
  const [paypalSdkError, setPaypalSdkError] = useState<string>('');
  const [checkoutError, setCheckoutError] = useState<string>('');
  const [checkoutStep, setCheckoutStep] = useState<CheckoutStepStage>('idle');
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [isCreatingHostedLink, setIsCreatingHostedLink] = useState<boolean>(false);
  const paypalContainerRef = useRef<HTMLDivElement>(null);
  const cardContainerRef = useRef<HTMLDivElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const latestOrderIdRef = useRef<string>('');
  const trackedSlugRef = useRef<string>('');
  const modalSelectTimerRef = useRef<number | null>(null);
  const stepTimersRef = useRef<number[]>([]);
  const isMountedRef = useRef<boolean>(true);
  const hasReadyModelForProductRef = useRef<boolean>(false);
  const activePaypalInstancesRef = useRef<PayPalButtonsInstance[]>([]);
  const paypalRenderGenRef = useRef<number>(0);

  const waitWithCleanup = (ms: number) =>
    new Promise<void>((resolve) => {
      const id = window.setTimeout(() => {
        stepTimersRef.current = stepTimersRef.current.filter((t) => t !== id);
        resolve();
      }, ms);
      stepTimersRef.current.push(id);
    });

  // Clear pending timers on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (modalSelectTimerRef.current) {
        window.clearTimeout(modalSelectTimerRef.current);
      }
      for (const id of stepTimersRef.current) {
        window.clearTimeout(id);
      }
      stepTimersRef.current = [];
    };
  }, []);

  // Load product from Firestore (or starter showcase catalog)
  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setNotFound(false);
    setShowVersionModal(false);
    setPendingModalVersionId(null);
    setModelStageReady(false);
    setModelLoadPercent(0);
    setPaypalButtonsReady(false);
    setPaypalSdkError('');
    setCheckoutError('');
    setCheckoutStep('idle');
    setIsCapturing(false);
    setPaypalAutoRetried(false);
    hasReadyModelForProductRef.current = false;

    fetchStudioProductBySlug(productSlug).then((loaded) => {
      if (!active) return;
      if (loaded) {
        setProduct(loaded);
        setNotFound(false);
        const resolvedPreviewFiles = resolvePreviewFiles(loaded);
        setActiveVersionId(resolvedPreviewFiles[0]?.id || '');
        if (resolvedPreviewFiles.length > 1) {
          setShowVersionModal(true);
        }
        if (trackedSlugRef.current !== loaded.slug) {
          trackedSlugRef.current = loaded.slug;
          recordProductPageView(loaded.id, loaded.slug).catch(() => {});
        }
      } else {
        setProduct(null);
        setNotFound(true);
      }
      setIsLoading(false);
    });

    return () => {
      active = false;
    };
  }, [productSlug]);

  const modelReadyForCheckout = !isLoading && Boolean(product) && !showVersionModal && modelStageReady;

  // Strictly defer PayPal SDK fetch/injection until AFTER the 3D model is loaded & rendered
  useEffect(() => {
    if (!modelReadyForCheckout) return;

    let mounted = true;
    let startTimer = 0;
    const win = window as PayPalWindow;

    const initSdk = () => {
      if (!mounted) return;
      fetch('/api/paypal/config')
        .then((res) => (res.ok ? res.json() : null))
        .then((cfg: { clientId?: string } | null) => {
          if (!mounted) return;
          const clientId = cfg?.clientId?.trim();
          if (!clientId) {
            setPaypalSdkError('PayPal Live Client ID is not configured yet.');
            return;
          }

          const expectedSrc = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(
            clientId
          )}&currency=USD&intent=capture&enable-funding=card`;

          const existingScript = document.querySelector(
            'script[data-studio-paypal-sdk="true"], script#paypal-official-js-sdk'
          ) as HTMLScriptElement | null;

          if (existingScript) {
            if (existingScript.src === expectedSrc) {
              if (win.paypal?.Buttons) {
                setPaypalSdkReady(true);
                return;
              }
              const handleLoad = () => {
                if (mounted && win.paypal?.Buttons) setPaypalSdkReady(true);
              };
              existingScript.addEventListener('load', handleLoad, { once: true });
              return;
            }
            existingScript.remove();
            delete win.paypal;
            setPaypalSdkReady(false);
          } else if (win.paypal?.Buttons) {
            setPaypalSdkReady(true);
            return;
          }

          const script = document.createElement('script');
          script.src = expectedSrc;
          script.async = true;
          script.dataset.studioPaypalSdk = 'true';
          script.onload = () => {
            if (mounted && win.paypal?.Buttons) {
              setPaypalSdkReady(true);
              setPaypalSdkError('');
            }
          };
          script.onerror = () => {
            if (mounted) {
              setPaypalSdkError(
                'Inline PayPal SDK was blocked or unreachable. Use the Direct PayPal Checkout Link below.'
              );
            }
          };
          document.body.appendChild(script);
        })
        .catch(() => {
          if (mounted) {
            setPaypalSdkError(
              'Could not load PayPal Checkout configuration. Use the Direct PayPal Checkout Link below.'
            );
          }
        });
    };

    // Short 150ms idle yield so WebGL shaders finish painting before Zoid handshake starts
    startTimer = window.setTimeout(initSdk, 150);

    return () => {
      mounted = false;
      window.clearTimeout(startTimer);
    };
  }, [modelReadyForCheckout, paypalRetryKey]);

  const pricing = useMemo(() => {
    if (!product) return null;
    return calculateProductPricing(product.priceUsd, product.taxMode, product.taxValue);
  }, [product]);

  const previewFiles = useMemo(
    () => (product ? resolvePreviewFiles(product) : []),
    [product]
  );
  const downloadFiles = useMemo(
    () => (product ? resolveDownloadFiles(product) : []),
    [product]
  );

  const activeFile = useMemo(() => {
    if (!previewFiles.length) return null;
    return previewFiles.find((f) => f.id === activeVersionId) || previewFiles[0];
  }, [previewFiles, activeVersionId]);

  const previewUrl = useMemo(() => {
    return activeFile ? resolveFileAssetPreviewUrl(activeFile) : null;
  }, [activeFile]);

  const fallbackDriveProxyUrl = useMemo(() => {
    if (activeFile?.driveFileId) {
      return buildGoogleDriveLinks(activeFile.driveFileId).previewProxyUrl;
    }
    if (activeFile?.modelUrl?.startsWith('https://res.cloudinary.com/')) {
      return `/api/products/cloud-raw?src=${encodeURIComponent(activeFile.modelUrl)}`;
    }
    return null;
  }, [activeFile]);

  const isSecretQaEmail = useMemo(() => isSecretTestBypassEmail(buyerEmail), [buyerEmail]);

  // Keep latest buyer & product values accessible to PayPal SDK callbacks without re-mounting buttons
  const checkoutContextRef = useRef({
    product,
    pricing,
    buyerName,
    buyerEmail,
    onPaymentSuccess,
  });
  checkoutContextRef.current = {
    product,
    pricing,
    buyerName,
    buyerEmail,
    onPaymentSuccess,
  };

  // Mount official PayPal JS SDK Buttons sequentially after awaiting prior instance close()
  useEffect(() => {
    const win = window as PayPalWindow;
    const paypalContainer = paypalContainerRef.current;
    const cardContainer = cardContainerRef.current;
    if (
      !modelReadyForCheckout ||
      !paypalSdkReady ||
      !win.paypal?.Buttons ||
      !paypalContainer ||
      !product ||
      !pricing
    ) {
      return;
    }

    if (pricing.totalUsd <= 0) {
      paypalContainer.innerHTML = '';
      if (cardContainer) cardContainer.innerHTML = '';
      return;
    }

    const generation = ++paypalRenderGenRef.current;
    let cancelled = false;
    let watchdogTimer = 0;

    setPaypalButtonsReady(false);
    setPaypalSdkError('');

    const triggerRetryOrFallback = (reason: string) => {
      if (cancelled || generation !== paypalRenderGenRef.current) return;
      if (!paypalAutoRetried) {
        setPaypalAutoRetried(true);
        setPaypalRetryKey((k) => k + 1);
      } else {
        setPaypalSdkError(reason);
      }
    };

    watchdogTimer = window.setTimeout(() => {
      triggerRetryOrFallback(
        'Inline PayPal timed out connecting. Use the Direct PayPal Checkout Link below.'
      );
    }, 10500);

    const sharedCallbacks = {
      onClick: (_data: unknown, actions: { resolve: () => unknown; reject: () => unknown }) => {
        const ctx = checkoutContextRef.current;
        const cleanName = ctx.buyerName.trim();
        const cleanEmail = ctx.buyerEmail.trim();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          setValidationError(
            'Please enter a valid email address so we can deliver your 3D files and receipt.'
          );
          emailInputRef.current?.focus();
          emailInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return actions.reject();
        }
        if (cleanName && cleanName.length < 2) {
          setValidationError('Please enter your full name or leave blank to use your PayPal name.');
          return actions.reject();
        }
        setValidationError('');
        setCheckoutError('');
        setCheckoutStep('pending');
        return actions.resolve();
      },
      createOrder: async () => {
        const ctx = checkoutContextRef.current;
        if (!ctx.product || !ctx.pricing) {
          throw new Error('Product data is unavailable.');
        }
        setCheckoutError('');
        setCheckoutStep('pending');
        const res = await fetch('/api/paypal/create-product-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: ctx.product.id,
            productSlug: ctx.product.slug,
            productName: ctx.product.name,
            subtotalUsd: ctx.pricing.subtotalUsd,
            taxAmountUsd: ctx.pricing.taxAmountUsd,
            buyerName: ctx.buyerName.trim(),
            buyerEmail: ctx.buyerEmail.trim(),
            originUrl: window.location.origin,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          orderId?: string;
          error?: string;
        } | null;

        if (!res.ok || !data?.ok || !data?.orderId) {
          const errMsg = data?.error || 'Could not initialize PayPal order.';
          setCheckoutError(errMsg);
          setCheckoutStep('idle');
          throw new Error(errMsg);
        }

        latestOrderIdRef.current = data.orderId;
        return data.orderId;
      },
      onApprove: async (data: { orderID?: string; paymentSource?: string }) => {
        const ctx = checkoutContextRef.current;
        if (!ctx.product || !ctx.pricing) return;

        const approvedOrderId = data.orderID || latestOrderIdRef.current;
        setIsCapturing(true);
        setCheckoutStep('verifying');
        setCheckoutError('');

        try {
          const capRes = await fetch('/api/paypal/capture-product-order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orderId: approvedOrderId,
              productId: ctx.product.id,
              productSlug: ctx.product.slug,
              productName: ctx.product.name,
              payerName: ctx.buyerName.trim(),
              payerEmail: ctx.buyerEmail.trim(),
              paymentMethod:
                data.paymentSource === 'card'
                  ? 'PayPal Debit / Credit Card'
                  : 'PayPal Official Checkout',
              subtotalUsd: ctx.pricing.subtotalUsd,
              taxAmountUsd: ctx.pricing.taxAmountUsd,
              totalUsd: ctx.pricing.totalUsd,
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

          if (!capRes.ok || !capData?.ok || !capData?.verified) {
            throw new Error(
              capData?.error || 'PayPal did not confirm completed payment for this order.'
            );
          }

          const finalOrderId = capData.orderId || approvedOrderId;
          const receipt: ProductOrderReceipt = {
            orderId: finalOrderId,
            captureId: capData.captureId || finalOrderId,
            productId: ctx.product.id,
            productSlug: ctx.product.slug,
            productName: ctx.product.name,
            thumbnailUrl: ctx.product.thumbnailUrl,
            subtotalUsd: ctx.pricing.subtotalUsd,
            taxAmountUsd: ctx.pricing.taxAmountUsd,
            totalUsd: capData.totalUsd ?? ctx.pricing.totalUsd,
            currency: 'USD',
            buyerName: ctx.buyerName.trim() || capData.payerName || 'Verified Buyer',
            buyerEmail: capData.payerEmail || ctx.buyerEmail.trim() || 'client@3drequests.com',
            paymentMethod:
              data.paymentSource === 'card'
                ? 'PayPal Debit / Credit Card'
                : 'PayPal Official Checkout',
            paidAtMs: capData.paidAtMs || Date.now(),
            downloadToken: capData.downloadToken,
            verifiedViaPayPal: Boolean(capData.verifiedViaPayPal),
            invoiceEmailSent: Boolean(capData.invoiceEmailSent),
          };

          await recordProductOrderReceipt(receipt);
          setCheckoutStep('verified');
          soundFX.playPowerup(true);
          await waitWithCleanup(850);
          if (isMountedRef.current) {
            ctx.onPaymentSuccess(ctx.product.slug, finalOrderId, capData.downloadToken);
          }
        } catch (err) {
          setCheckoutStep('idle');
          setCheckoutError(
            err instanceof Error ? err.message : 'Payment could not be completed. Please retry.'
          );
          setIsCapturing(false);
        }
      },
      onCancel: () => {
        setCheckoutStep('idle');
        setCheckoutError('');
      },
      onError: (err: unknown) => {
        setCheckoutStep('idle');
        const msg = err instanceof Error ? err.message : String(err || '');
        if (/noack|postmessage|init/i.test(msg)) {
          triggerRetryOrFallback(
            'Inline PayPal frame timed out. Use the Direct PayPal Checkout Link below.'
          );
          return;
        }
        setCheckoutError(msg || 'PayPal checkout encountered an error. Please try again.');
      },
    };

    const mountSequentially = async () => {
      // Close any prior Zoid instances cleanly BEFORE wiping DOM containers
      const prevInstances = activePaypalInstancesRef.current;
      activePaypalInstancesRef.current = [];
      if (prevInstances.length > 0) {
        await Promise.allSettled(
          prevInstances.map((inst) => (inst?.close ? inst.close() : Promise.resolve()))
        );
      }
      if (cancelled || generation !== paypalRenderGenRef.current) return;

      paypalContainer.innerHTML = '';
      if (cardContainer) cardContainer.innerHTML = '';

      const newInstances: PayPalButtonsInstance[] = [];
      try {
        const paypalFunding = win.paypal?.FUNDING?.PAYPAL;
        const cardFunding = win.paypal?.FUNDING?.CARD;

        if (!win.paypal?.Buttons) return;

        const primaryBtn = win.paypal.Buttons({
          ...(paypalFunding ? { fundingSource: paypalFunding } : {}),
          style: {
            color: 'black',
            shape: 'rect',
            label: 'pay',
            height: 44,
            tagline: false,
          },
          ...sharedCallbacks,
        });

        if (primaryBtn && (!primaryBtn.isEligible || primaryBtn.isEligible())) {
          newInstances.push(primaryBtn);
          activePaypalInstancesRef.current = [...newInstances];
          await primaryBtn.render(paypalContainer);
        }

        if (cancelled || generation !== paypalRenderGenRef.current) return;

        if (cardFunding && cardContainer && win.paypal?.Buttons) {
          const cardBtn = win.paypal.Buttons({
            fundingSource: cardFunding,
            style: {
              color: 'black',
              shape: 'rect',
              height: 44,
            },
            ...sharedCallbacks,
          });
          if (cardBtn && (!cardBtn.isEligible || cardBtn.isEligible())) {
            newInstances.push(cardBtn);
            activePaypalInstancesRef.current = [...newInstances];
            await cardBtn.render(cardContainer);
          }
        }

        if (!cancelled && generation === paypalRenderGenRef.current) {
          window.clearTimeout(watchdogTimer);
          setPaypalButtonsReady(true);
          setPaypalSdkError('');
        }
      } catch (err) {
        window.clearTimeout(watchdogTimer);
        const msg = err instanceof Error ? err.message : String(err || '');
        if (/noack|postmessage|init/i.test(msg)) {
          triggerRetryOrFallback(
            'Inline PayPal frame did not respond in time. Use the Direct PayPal Checkout Link below.'
          );
        }
      }
    };

    mountSequentially();

    return () => {
      cancelled = true;
      window.clearTimeout(watchdogTimer);
    };
  }, [modelReadyForCheckout, paypalSdkReady, paypalRetryKey, product?.id, pricing?.totalUsd]);

  const handleSelectVersionFromModal = (versionId: string) => {
    soundFX.playSelect();
    setPendingModalVersionId(versionId);
    if (modalSelectTimerRef.current) {
      window.clearTimeout(modalSelectTimerRef.current);
    }
    modalSelectTimerRef.current = window.setTimeout(() => {
      setActiveVersionId(versionId);
      setShowVersionModal(false);
      setPendingModalVersionId(null);
      modalSelectTimerRef.current = null;
    }, 95);
  };

  const handleSelectVersionTab = (versionId: string) => {
    setActiveVersionId(versionId);
    setShowVersionModal(false);
  };

  const handleViewerLoadStateChange = (
    state: ViewerLoadState,
    progress?: ModelLoadProgressSnapshot
  ) => {
    if (progress) {
      setModelLoadPercent(progress.percent);
    }
    if (state === 'ready') {
      hasReadyModelForProductRef.current = true;
      setModelStageReady(true);
    } else if (state === 'loading' && !hasReadyModelForProductRef.current) {
      setModelStageReady(false);
    }
  };

  const handleOpenHostedPayPalLink = async () => {
    if (!product || !pricing || isCreatingHostedLink || isCapturing) return;
    const cleanName = buyerName.trim();
    const cleanEmail = buyerEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setValidationError(
        'Please enter a valid email address so we can deliver your 3D files and receipt.'
      );
      emailInputRef.current?.focus();
      emailInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    if (cleanName && cleanName.length < 2) {
      setValidationError('Please enter your full name or leave blank to use your PayPal name.');
      return;
    }

    setValidationError('');
    setCheckoutError('');
    setCheckoutStep('pending');
    setIsCreatingHostedLink(true);
    soundFX.playSelect();

    try {
      const res = await fetch('/api/paypal/create-product-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          productSlug: product.slug,
          productName: product.name,
          subtotalUsd: pricing.subtotalUsd,
          taxAmountUsd: pricing.taxAmountUsd,
          buyerName: cleanName,
          buyerEmail: cleanEmail,
          originUrl: window.location.origin,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        orderId?: string;
        approvalUrl?: string | null;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data?.orderId || !data?.approvalUrl) {
        throw new Error(data?.error || 'Could not generate a live PayPal checkout link.');
      }

      try {
        const pendingPayload = {
          orderId: data.orderId,
          productId: product.id,
          productSlug: product.slug,
          productName: product.name,
          thumbnailUrl: product.thumbnailUrl,
          subtotalUsd: pricing.subtotalUsd,
          taxAmountUsd: pricing.taxAmountUsd,
          totalUsd: pricing.totalUsd,
          buyerName: cleanName || 'Verified Buyer',
          buyerEmail: cleanEmail,
        };
        sessionStorage.setItem(
          `studio_pending_paypal_order_v1:${data.orderId}`,
          JSON.stringify(pendingPayload)
        );
        sessionStorage.setItem(
          `studio_pending_paypal_order_v1:latest:${product.slug}`,
          JSON.stringify(pendingPayload)
        );
      } catch {
        // Non-fatal if sessionStorage is restricted
      }

      window.location.assign(data.approvalUrl);
    } catch (err) {
      setCheckoutStep('idle');
      setCheckoutError(
        err instanceof Error ? err.message : 'Unable to open live PayPal checkout link.'
      );
      setIsCreatingHostedLink(false);
    }
  };

  const handleSecretTestBypass = async () => {
    if (!product || !pricing || !isSecretTestBypassEmail(buyerEmail) || isCapturing) return;
    setValidationError('');
    setCheckoutError('');
    setIsCapturing(true);
    setCheckoutStep('pending');
    soundFX.playSelect();

    try {
      await waitWithCleanup(450);
      if (!isMountedRef.current) return;
      setCheckoutStep('verifying');

      const [res] = await Promise.all([
        fetch('/api/paypal/test-bypass-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: product.id,
            productSlug: product.slug,
            productName: product.name,
            subtotalUsd: pricing.subtotalUsd,
            taxAmountUsd: pricing.taxAmountUsd,
            totalUsd: pricing.totalUsd,
            buyerName: buyerName.trim() || 'Studio QA Test',
            buyerEmail: buyerEmail.trim(),
            originUrl: window.location.origin,
          }),
        }),
        waitWithCleanup(550),
      ]);
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        orderId?: string;
        captureId?: string;
        buyerEmail?: string;
        totalUsd?: number;
        paidAtMs?: number;
        paymentMethod?: string;
        downloadToken?: string;
        invoiceEmailSent?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok || !data.orderId) {
        throw new Error(data?.error || 'Could not initialize test order.');
      }

      const receipt: ProductOrderReceipt = {
        orderId: data.orderId,
        captureId: data.captureId || data.orderId,
        productId: product.id,
        productSlug: product.slug,
        productName: product.name,
        thumbnailUrl: product.thumbnailUrl,
        subtotalUsd: pricing.subtotalUsd,
        taxAmountUsd: pricing.taxAmountUsd,
        totalUsd: data.totalUsd ?? pricing.totalUsd,
        currency: 'USD',
        buyerName: buyerName.trim() || 'Studio QA Test',
        buyerEmail: data.buyerEmail || buyerEmail.trim(),
        paymentMethod: data.paymentMethod || 'PayPal Official Checkout (QA Test)',
        paidAtMs: data.paidAtMs || Date.now(),
        downloadToken: data.downloadToken,
        verifiedViaPayPal: false,
        invoiceEmailSent: Boolean(data.invoiceEmailSent),
      };

      await recordProductOrderReceipt(receipt);
      setCheckoutStep('verified');
      soundFX.playPowerup(true);
      await waitWithCleanup(900);
      if (isMountedRef.current) {
        onPaymentSuccess(product.slug, receipt.orderId, data.downloadToken);
      }
    } catch (err) {
      setCheckoutStep('idle');
      setCheckoutError(
        err instanceof Error ? err.message : 'Test payment simulation failed.'
      );
      setIsCapturing(false);
    }
  };

  const handleFreeUnlock = async () => {
    if (!product || !pricing || isCapturing) return;
    const cleanEmail = buyerEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setValidationError('Please enter a valid email address so we can deliver your 3D files.');
      emailInputRef.current?.focus();
      return;
    }
    setValidationError('');
    setCheckoutError('');
    setIsCapturing(true);
    setCheckoutStep('verifying');
    soundFX.playSelect();
    try {
      const res = await fetch('/api/paypal/claim-free-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: product.id,
          productSlug: product.slug,
          productName: product.name,
          buyerName: buyerName.trim() || 'Studio Client',
          buyerEmail: cleanEmail,
          originUrl: window.location.origin,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        orderId?: string;
        captureId?: string;
        downloadToken?: string;
        invoiceEmailSent?: boolean;
        paidAtMs?: number;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok || !data.orderId) {
        throw new Error(data?.error || 'Could not claim complimentary download.');
      }

      const receipt: ProductOrderReceipt = {
        orderId: data.orderId,
        captureId: data.captureId || `FREE-RELEASE-${Date.now()}`,
        productId: product.id,
        productSlug: product.slug,
        productName: product.name,
        thumbnailUrl: product.thumbnailUrl,
        subtotalUsd: 0,
        taxAmountUsd: 0,
        totalUsd: 0,
        currency: 'USD',
        buyerName: buyerName.trim() || 'Studio Client',
        buyerEmail: cleanEmail,
        paymentMethod: 'Complimentary Studio Delivery',
        paidAtMs: data.paidAtMs || Date.now(),
        downloadToken: data.downloadToken,
        invoiceEmailSent: Boolean(data.invoiceEmailSent),
      };
      await recordProductOrderReceipt(receipt);
      setCheckoutStep('verified');
      soundFX.playPowerup(true);
      await waitWithCleanup(750);
      if (isMountedRef.current) {
        onPaymentSuccess(product.slug, data.orderId, data.downloadToken);
      }
    } catch (err) {
      setCheckoutStep('idle');
      setCheckoutError(
        err instanceof Error ? err.message : 'Could not unlock free 3D download.'
      );
      setIsCapturing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#08080a] pt-24 flex flex-col items-center justify-center gap-3 px-6">
        <div className="w-9 h-9 rounded-full border-2 border-white/15 border-t-[#fe1e34] animate-spin" />
        <p className="text-xs font-mono text-[#9e9b9b]">Loading 3D Product Showcase...</p>
      </div>
    );
  }

  if (notFound || !product || !pricing) {
    return (
      <div className="min-h-screen bg-[#08080a] pt-28 pb-20 px-6 flex items-center justify-center">
        <div className="max-w-md w-full rounded-[18px] bg-[#111115] border border-white/12 p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-[#fe1e34]/15 border border-[#fe1e34]/40 flex items-center justify-center mx-auto">
            <Box className="w-6 h-6 text-[#fe1e34]" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#fcfcfc]">
            3D Product Link Not Found
          </h1>
          <p className="text-sm text-[#9e9b9b] leading-relaxed">
            The requested product slug <span className="font-mono text-[#fcfcfc]">{productSlug}</span> is not published or has been moved.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[10px] bg-[#fe1e34] hover:bg-[#e1192d] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Studio</span>
          </button>
        </div>
      </div>
    );
  }

  const totalBundleSizeBytes = downloadFiles.reduce(
    (sum, f) => sum + (f.fileSizeBytes || 0),
    0
  );
  const includedFormatsLabel = Array.from(
    new Set(downloadFiles.map((f) => `.${f.format.toUpperCase()}`))
  ).join(', ');
  const primaryDeliveryFile = downloadFiles[0] || null;

  return (
    <div
      data-testid="product-showcase-page"
      className="min-h-[calc(100vh-45px)] bg-[#08080a] text-[#fcfcfc] pt-[74px]"
    >
      {/* Full-Bleed Split Exhibition Stage: Unobstructed 3D Viewport (Left) + Checkout Panel (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_410px] xl:grid-cols-[minmax(0,1fr)_430px] min-h-[calc(100vh-119px)]">
        {/* LEFT: Large Unobstructed Interactive 3D Viewport */}
        <section className="relative h-[500px] sm:h-[560px] lg:h-[calc(100vh-119px)] lg:sticky lg:top-[74px] border-b lg:border-b-0 lg:border-r border-white/10 overflow-hidden">
          <Interactive3DModelViewer
            modelUrl={previewUrl}
            fallbackDriveProxyUrl={fallbackDriveProxyUrl}
            modelFormat={activeFile?.format || product.modelFormat}
            proceduralPreset={activeFile?.proceduralPreset || product.proceduralPreset}
            productName={product.name}
            activeFileLabel={activeFile?.label || product.name}
            versions={previewFiles}
            activeVersionId={activeFile?.id}
            paused={showVersionModal}
            viewerSettings={product.viewerSettings}
            onSelectVersion={handleSelectVersionTab}
            onLoadStateChange={handleViewerLoadStateChange}
          />
        </section>

        {/* RIGHT: Product Details, Tax Breakdown & Official PayPal Checkout */}
        <aside className="bg-[#0e0e12] p-5 flex flex-col justify-center gap-3.5 min-h-[calc(100vh-119px)]">
          <div className="space-y-3.5">
            {/* Clean Unboxed Metadata Header */}
            <div className="flex items-center justify-between gap-3 text-xs text-[#9b98a6]">
              <div className="flex items-center gap-2">
                <span className="font-mono uppercase text-[#fe1e34] font-semibold">
                  {downloadFiles.length > 1
                    ? includedFormatsLabel.replaceAll('.', '')
                    : (primaryDeliveryFile?.format || activeFile?.format || product.modelFormat).toUpperCase()}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatFileSize(
                    downloadFiles.length > 1
                      ? totalBundleSizeBytes
                      : primaryDeliveryFile?.fileSizeBytes ??
                          activeFile?.fileSizeBytes ??
                          product.modelFileSizeBytes
                  )}
                </span>
                {downloadFiles.length > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[#22d3ee]">{downloadFiles.length} Files</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('portfolio')}
                className="inline-flex items-center gap-1 text-xs text-[#b5b2c2] hover:text-white transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Studio</span>
              </button>
            </div>

            {/* Product Thumbnail (when uploaded) + Title & Description */}
            <div className="flex items-start gap-4">
              {product.thumbnailUrl && (
                <div className="w-20 h-20 rounded-[12px] overflow-hidden border border-white/15 bg-[#16161c] shrink-0">
                  <img
                    src={product.thumbnailUrl}
                    alt={product.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <div className="space-y-1.5 min-w-0">
                <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#fcfcfc] leading-tight">
                  {product.name}
                </h1>
                <p className="text-sm text-[#b2afc0] leading-relaxed">
                  {product.description ||
                    'Interactive 3D studio delivery asset with full commercial rights and immediate download access.'}
                </p>
              </div>
            </div>

            {/* Pricing & Tax Breakdown Card */}
            <div className="rounded-[14px] bg-[#15151c] border border-white/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[#c7c4d4]">
                <span>3D Asset Price</span>
                <span className="font-mono tabular-nums text-[#fcfcfc]">
                  ${formatUsd(pricing.subtotalUsd)}
                </span>
              </div>

              <div className="flex items-center justify-between text-xs text-[#c7c4d4]">
                <span>
                  {pricing.taxMode === 'percent'
                    ? `Taxes & Fees (${pricing.effectiveTaxPercent}%)`
                    : 'Taxes & Fees'}
                </span>
                <span className="font-mono tabular-nums text-[#fcfcfc]">
                  ${formatUsd(pricing.taxAmountUsd)}
                </span>
              </div>

              <div className="h-px bg-white/10 my-1" />

              <div className="flex items-baseline justify-between pt-0.5">
                <span className="text-xs font-mono uppercase tracking-wider text-[#9b98a6]">
                  Total Due
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span
                    data-testid="product-total-usd"
                    className="font-display text-3xl font-extrabold tabular-nums text-[#fcfcfc]"
                  >
                    ${formatUsd(pricing.totalUsd)}
                  </span>
                  <span className="text-xs font-mono text-[#9b98a6]">USD</span>
                </div>
              </div>
            </div>

            {/* Buyer Delivery & Receipt Details */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="buyer-name-input"
                  className="block text-xs font-medium text-[#c7c4d4]"
                >
                  Your Name (for license receipt)
                </label>
                <input
                  id="buyer-name-input"
                  type="text"
                  value={buyerName}
                  onChange={(e) => {
                    setBuyerName(e.target.value);
                    if (validationError) setValidationError('');
                  }}
                  placeholder="Alex Morgan"
                  className="w-full h-10 px-3.5 rounded-[10px] bg-[#14141a] border border-white/15 focus:border-[#fe1e34] text-sm text-[#fcfcfc] placeholder:text-[#6e6b7c] focus:outline-none transition-colors"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="buyer-email-input"
                  className="block text-xs font-medium text-[#c7c4d4]"
                >
                  Email Address <span className="text-[#fe1e34]">*</span> (for file delivery)
                </label>
                <input
                  ref={emailInputRef}
                  id="buyer-email-input"
                  type="email"
                  required
                  aria-required="true"
                  value={buyerEmail}
                  onChange={(e) => {
                    setBuyerEmail(e.target.value);
                    if (validationError) setValidationError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && isSecretQaEmail) {
                      e.preventDefault();
                      handleSecretTestBypass();
                    }
                  }}
                  placeholder="you@studio.com"
                  className={`w-full h-10 px-3.5 rounded-[10px] bg-[#14141a] border text-sm text-[#fcfcfc] placeholder:text-[#6e6b7c] focus:outline-none transition-colors ${
                    validationError &&
                    (!buyerEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail.trim()))
                      ? 'border-[#fe1e34]'
                      : 'border-white/15 focus:border-[#fe1e34]'
                  }`}
                />
              </div>
            </div>

            {validationError && (
              <div className="flex items-start gap-2 rounded-[10px] bg-[#fe1e34]/12 border border-[#fe1e34]/45 px-3 py-2 text-xs text-[#ff8a96]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{validationError}</span>
              </div>
            )}

            {checkoutError && (
              <div className="flex items-start gap-2 rounded-[10px] bg-[#fe1e34]/12 border border-[#fe1e34]/45 px-3 py-2 text-xs text-[#ff8a96]">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            {/* Official PayPal Checkout Area */}
            <div className="space-y-3 pt-1">
              {/* 3-Stage Visual Checkout Progress Stepper */}
              <div
                data-testid="checkout-progress-stepper"
                data-stage={checkoutStep}
                aria-label="Checkout verification progress"
                className="rounded-[12px] bg-[#121218] border border-white/10 px-3 py-2.5 space-y-2"
              >
                <div className="grid grid-cols-3 items-start relative">
                  {/* Connector Tracks */}
                  <div
                    aria-hidden="true"
                    className="absolute top-[11px] left-[16.67%] right-[16.67%] h-[2px] bg-white/10 overflow-hidden rounded-full"
                  >
                    <div
                      className={`h-full transition-all duration-500 ${
                        checkoutStep === 'verified'
                          ? 'w-full bg-gradient-to-r from-amber-400 via-[#22d3ee] to-emerald-400'
                          : checkoutStep === 'verifying'
                          ? 'w-1/2 bg-gradient-to-r from-amber-400 to-[#22d3ee]'
                          : checkoutStep === 'pending'
                          ? 'w-[18%] bg-amber-400'
                          : 'w-0'
                      }`}
                    />
                  </div>

                  {/* Step 1: Payment Pending */}
                  <div className="relative z-10 flex flex-col items-center gap-1.5 text-center px-1">
                    <div
                      data-testid="stepper-step-pending"
                      className={`w-6 h-6 rounded-full border flex items-center justify-center text-[10px] font-mono font-bold transition-all duration-300 ${
                        checkoutStep === 'verifying' || checkoutStep === 'verified'
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                          : checkoutStep === 'pending'
                          ? 'bg-amber-500/20 border-amber-400 text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.35)] animate-pulse'
                          : 'bg-[#1a1a24] border-white/25 text-[#d4d2dc]'
                      }`}
                    >
                      {checkoutStep === 'verifying' || checkoutStep === 'verified' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        '1'
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-mono leading-tight transition-colors ${
                        checkoutStep === 'pending'
                          ? 'text-amber-300 font-semibold'
                          : checkoutStep === 'verifying' || checkoutStep === 'verified'
                          ? 'text-emerald-300'
                          : 'text-[#c7c4d4]'
                      }`}
                    >
                      Payment Pending
                    </span>
                  </div>

                  {/* Step 2: Verifying... */}
                  <div className="relative z-10 flex flex-col items-center gap-1.5 text-center px-1">
                    <div
                      data-testid="stepper-step-verifying"
                      className={`w-6 h-6 rounded-full border flex items-center justify-center text-[10px] font-mono font-bold transition-all duration-300 ${
                        checkoutStep === 'verified'
                          ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                          : checkoutStep === 'verifying'
                          ? 'bg-[#22d3ee]/20 border-[#22d3ee] text-[#22d3ee] shadow-[0_0_14px_rgba(34,211,238,0.4)]'
                          : 'bg-[#14141c] border-white/12 text-[#6e6b7c]'
                      }`}
                    >
                      {checkoutStep === 'verified' ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : checkoutStep === 'verifying' ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        '2'
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-mono leading-tight transition-colors ${
                        checkoutStep === 'verifying'
                          ? 'text-[#22d3ee] font-semibold'
                          : checkoutStep === 'verified'
                          ? 'text-emerald-300'
                          : 'text-[#6e6b7c]'
                      }`}
                    >
                      Verifying...
                    </span>
                  </div>

                  {/* Step 3: Verified/Download Ready */}
                  <div className="relative z-10 flex flex-col items-center gap-1.5 text-center px-1">
                    <div
                      data-testid="stepper-step-verified"
                      className={`w-6 h-6 rounded-full border flex items-center justify-center text-[10px] font-mono font-bold transition-all duration-300 ${
                        checkoutStep === 'verified'
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-300 shadow-[0_0_16px_rgba(52,211,153,0.45)]'
                          : 'bg-[#14141c] border-white/12 text-[#6e6b7c]'
                      }`}
                    >
                      {checkoutStep === 'verified' ? (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      ) : (
                        '3'
                      )}
                    </div>
                    <span
                      className={`text-[10px] font-mono leading-tight transition-colors ${
                        checkoutStep === 'verified'
                          ? 'text-emerald-300 font-semibold'
                          : 'text-[#6e6b7c]'
                      }`}
                    >
                      Verified/Download Ready
                    </span>
                  </div>
                </div>
              </div>

              {pricing.totalUsd <= 0 ? (
                <button
                  type="button"
                  disabled={isCapturing}
                  onClick={handleFreeUnlock}
                  className="w-full h-12 rounded-[10px] bg-[#fe1e34] hover:bg-[#e1192d] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {checkoutStep === 'verified'
                      ? 'Verified/Download Ready — Redirecting...'
                      : isCapturing
                      ? 'Verifying...'
                      : 'Unlock Free Download'}
                  </span>
                </button>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-[12px] bg-[#121218] border border-white/10 p-2.5 space-y-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                    {isCapturing && (
                      <div
                        data-testid="checkout-status-banner"
                        className={`flex items-center justify-center gap-2 py-2.5 text-xs font-mono ${
                          checkoutStep === 'verified'
                            ? 'text-emerald-300'
                            : checkoutStep === 'pending'
                            ? 'text-amber-300'
                            : 'text-[#22d3ee]'
                        }`}
                      >
                        {checkoutStep === 'verified' ? (
                          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <div
                            className={`w-4 h-4 rounded-full border-2 animate-spin ${
                              checkoutStep === 'pending'
                                ? 'border-amber-400/30 border-t-amber-400'
                                : 'border-[#22d3ee]/30 border-t-[#22d3ee]'
                            }`}
                          />
                        )}
                        <span>
                          {checkoutStep === 'verified'
                            ? 'Verified/Download Ready — opening Download Vault...'
                            : checkoutStep === 'pending'
                            ? 'Payment Pending — awaiting authorization...'
                            : 'Verifying PayPal payment & preparing download...'}
                        </span>
                      </div>
                    )}

                    {!modelReadyForCheckout ? (
                      <div
                        data-testid="paypal-waiting-for-model"
                        className="flex flex-col items-center justify-center gap-1.5 py-3 px-2 text-center"
                      >
                        <div className="flex items-center gap-2 text-xs font-mono text-[#c9c6d4]">
                          <div className="w-3.5 h-3.5 rounded-full border-2 border-white/15 border-t-[#22d3ee] animate-spin" />
                          <span>
                            {showVersionModal
                              ? 'Select a 3D version first...'
                              : `Loading 3D preview (${modelLoadPercent}%) before PayPal...`}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-[#7c798a]">
                          Checkout activates automatically once the 3D viewer is ready
                        </span>
                      </div>
                    ) : (
                      <>
                        {(!paypalSdkReady || !paypalButtonsReady) && !paypalSdkError && (
                          <div className="flex items-center justify-center gap-2 py-2.5 text-xs font-mono text-[#9b98a6]">
                            <div className="w-4 h-4 rounded-full border-2 border-white/15 border-t-[#ffc439] animate-spin" />
                            <span>Connecting Live PayPal Checkout...</span>
                          </div>
                        )}

                        {paypalSdkError && (
                          <div className="flex items-center justify-between gap-2 rounded-[8px] bg-amber-500/10 border border-amber-400/30 px-3 py-2 text-xs text-amber-200">
                            <span>{paypalSdkError}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setPaypalSdkError('');
                                setPaypalAutoRetried(false);
                                setPaypalRetryKey((k) => k + 1);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-amber-400/15 hover:bg-amber-400/25 text-amber-100 font-mono text-[11px] shrink-0 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          </div>
                        )}
                      </>
                    )}

                    <div
                      className={`space-y-2.5 ${
                        !modelReadyForCheckout || isCapturing ? 'hidden' : ''
                      }`}
                    >
                      <div
                        ref={paypalContainerRef}
                        data-testid="paypal-product-buttons"
                        className="min-h-[44px] w-full rounded-[4px] ring-1 ring-[#fe1e34]/50 hover:ring-[#fe1e34]/85 transition-all"
                      />
                      <div
                        ref={cardContainerRef}
                        data-testid="paypal-card-button"
                        className="min-h-[44px] w-full rounded-[4px]"
                      />
                    </div>
                  </div>

                  {/* Direct Hosted Live PayPal Checkout Link (reliable cross-browser / anti-noack backup) */}
                  <button
                    type="button"
                    data-testid="paypal-direct-link-btn"
                    disabled={isCreatingHostedLink || isCapturing}
                    onClick={handleOpenHostedPayPalLink}
                    className="w-full h-10 px-3.5 rounded-[10px] bg-[#181822] hover:bg-[#222232] border border-white/14 hover:border-[#22d3ee]/60 text-xs font-medium text-[#e4e2ec] hover:text-white inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {isCreatingHostedLink ? (
                      <>
                        <div className="w-3.5 h-3.5 rounded-full border-2 border-white/25 border-t-[#22d3ee] animate-spin" />
                        <span>Generating Live PayPal Checkout Link...</span>
                      </>
                    ) : (
                      <>
                        <ExternalLink className="w-3.5 h-3.5 text-[#22d3ee]" />
                        <span>Open Direct PayPal Checkout Link</span>
                      </>
                    )}
                  </button>

                  {/* Secret QA Test Bypass — rendered ONLY when email matches yosiffathy2012@gmail.com */}
                  {isSecretQaEmail && (
                    <button
                      type="button"
                      data-testid="secret-test-bypass-btn"
                      disabled={isCapturing}
                      onClick={handleSecretTestBypass}
                      className="w-full h-9 px-3 rounded-[8px] bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-400/35 text-[11px] font-mono text-emerald-300 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Simulate Payment Success → Download Vault (QA)</span>
                    </button>
                  )}
                </div>
              )}

              {/* Clear Security & Instant Delivery Assurance */}
              <div className="flex flex-col gap-1.5 pt-0.5 text-xs text-[#9b98a6]">
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Encrypted PayPal & Debit/Credit Card Checkout</span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" />
                  <span>Instant redirect to Google Drive & Direct Download upon payment</span>
                </div>
                {downloadFiles.length > 1 ? (
                  <div className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#fe1e34] shrink-0" />
                    <span className="truncate font-mono text-[11px] text-[#c7c4d4]">
                      Includes {downloadFiles.length} files ({includedFormatsLabel}
                      {totalBundleSizeBytes > 0 ? ` · ${formatFileSize(totalBundleSizeBytes)}` : ''})
                    </span>
                  </div>
                ) : (
                  primaryDeliveryFile?.fileName && (
                    <div className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-[#fe1e34] shrink-0" />
                      <span className="truncate font-mono text-[11px] text-[#c7c4d4]">
                        Includes: {primaryDeliveryFile.fileName}
                      </span>
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Multi-File Version Chooser Popup on Initial Arrival */}
      {showVersionModal && previewFiles.length > 1 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="version-chooser-title"
          data-testid="version-chooser-modal"
          className="fixed inset-0 z-[110] bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg rounded-[18px] bg-[#111116] border border-white/15 shadow-[0_28px_80px_rgba(0,0,0,0.8)] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[#22d3ee]">
                  <Layers className="w-3.5 h-3.5" />
                  <span>{previewFiles.length} 3D Versions Available</span>
                </div>
                <h2
                  id="version-chooser-title"
                  className="font-display text-xl font-bold text-[#fcfcfc]"
                >
                  Choose a Version to Inspect
                </h2>
                <p className="text-xs text-[#a9a6b8] leading-relaxed">
                  Select which file you want to preview in 3D first. You can switch between all versions anytime using the tabs in the 3D viewer.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close version selector"
                onClick={() => setShowVersionModal(false)}
                className="p-1.5 rounded-[8px] text-[#9e9b9b] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 max-h-[55vh] overflow-y-auto pr-1">
              {previewFiles.map((file, idx) => {
                const isPending = pendingModalVersionId === file.id;
                const isSelected = activeFile?.id === file.id && !pendingModalVersionId;
                return (
                  <button
                    key={file.id}
                    type="button"
                    disabled={Boolean(pendingModalVersionId)}
                    onClick={() => handleSelectVersionFromModal(file.id)}
                    className={`w-full text-left flex items-center justify-between gap-3 p-3.5 rounded-[12px] border transition-all cursor-pointer active:scale-[0.99] disabled:cursor-wait ${
                      isPending
                        ? 'bg-[#fe1e34]/20 border-[#fe1e34] text-white shadow-[0_0_24px_rgba(254,30,52,0.28)]'
                        : isSelected
                          ? 'bg-[#fe1e34]/12 border-[#fe1e34]/80 text-white'
                          : 'bg-[#17171f] border-white/10 hover:border-white/30 text-[#e4e2ec]'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-8 h-8 rounded-[9px] bg-[#0c0c11] border border-white/12 flex items-center justify-center text-xs font-mono font-semibold text-[#fe1e34] shrink-0">
                        0{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#fcfcfc] truncate">
                          {file.label}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] font-mono text-[#9b98a6] mt-0.5">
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

                    {isPending ? (
                      <div className="flex items-center gap-1.5 text-[11px] font-mono text-[#22d3ee] shrink-0">
                        <div className="w-3.5 h-3.5 rounded-full border-2 border-[#22d3ee]/30 border-t-[#22d3ee] animate-spin" />
                        <span>Opening...</span>
                      </div>
                    ) : (
                      <ArrowRight className="w-4 h-4 text-[#9b98a6] shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
