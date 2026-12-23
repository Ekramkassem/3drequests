import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUp,
  BarChart3,
  Box,
  Check,
  CheckCircle2,
  Clock,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  ImagePlus,
  Layers,
  Link2,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  LightingPresetId,
  ModelFormat3D,
  ProceduralModelPreset,
  ProductDownloadRecord,
  ProductFileAsset,
  ProductFileUsage,
  ProductOrderReceipt,
  ProductViewerSettings,
  ProductViewRecord,
  StudioProduct3D,
} from '../../types.ts';
import {
  aggregateProductAnalytics,
  applyLightingPresetToSettings,
  applyProductFileUsage,
  buildGoogleDriveLinks,
  buildProductShareUrl,
  calculateProductPricing,
  DEFAULT_PRODUCT_VIEWER_SETTINGS,
  deriveVersionLabelFromFileName,
  detect3DModelFormat,
  extractGoogleDriveFileId,
  formatFileSize,
  getProductFileUsage,
  isFileDownloadEnabled,
  isFilePreviewEnabled,
  isValidProductSlug,
  LIGHTING_PRESET_CONFIGS,
  PRODUCT_LIMITS,
  resolveFileAssetPreviewUrl,
  resolvePreviewFiles,
  resolveProductFiles,
  sanitizeProductViewerSettings,
  slugifyProductSlug,
  STARTER_DEMO_PRODUCTS,
  VALID_LIGHTING_PRESETS,
  VIEWER_LIMITS,
} from '../../utils/productDeliveryMath.ts';
import { Interactive3DModelViewer } from '../product/Interactive3DModelViewer.tsx';
import {
  deleteStudioProduct,
  saveProductViewerSettings,
  saveStudioProduct,
  subscribeProductDownloads,
  subscribeProductOrders,
  subscribeProductViews,
  subscribeStudioProducts,
} from '../../utils/productDeliveryStore.ts';
import {
  deleteFileFromGoogleDrive,
  upload3DFileToGoogleDrive,
} from '../../utils/googleDriveService.ts';
import { uploadImageFileToCloudinary } from '../../utils/cloudinaryUpload.ts';
import { auth, getGmailAccessToken } from '../../firebase.ts';
import { GoogleSignInButton } from '../GoogleSignInButton.tsx';
import { soundFX } from '../../utils/soundFX.ts';

interface CrmProductsPanelProps {
  isAdmin: boolean;
  workspaceToken: string | null;
  connectedEmail: string | null;
  isConnectingWorkspace: boolean;
  onConnectWorkspace: () => Promise<{ ok: boolean; email?: string; error?: string }>;
  onOpenProductPage: (slug: string) => void;
  onOpenDownloadPreview: (slug: string) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const ADMIN_MODEL_COLOR_SWATCHES = [
  { id: 'original', label: 'Original', hex: '' },
  { id: 'obsidian', label: 'Obsidian', hex: '#1e222b' },
  { id: 'slate', label: 'Slate Clay', hex: '#5f6775' },
  { id: 'ivory', label: 'Ivory Clay', hex: '#c9c2b6' },
  { id: 'titanium', label: 'Titanium', hex: '#9ea7b5' },
  { id: 'crimson', label: 'Crimson', hex: '#c92032' },
  { id: 'gold', label: 'Gold', hex: '#c79a40' },
  { id: 'cobalt', label: 'Cobalt', hex: '#2859c7' },
  { id: 'emerald', label: 'Emerald', hex: '#13966b' },
] as const;

const ADMIN_BG_SWATCHES = [
  { id: 'preset', label: 'Preset', hex: '' },
  { id: 'void', label: 'Obsidian', hex: '#07080b' },
  { id: 'studio', label: 'Charcoal', hex: '#0c0d10' },
  { id: 'warm', label: 'Espresso', hex: '#151210' },
  { id: 'slate', label: 'Graphite', hex: '#1e222a' },
  { id: 'mid', label: 'Mid Grey', hex: '#373c46' },
] as const;

function createBlankProduct(): StudioProduct3D {
  return {
    id: '',
    slug: '',
    name: '',
    description: '',
    thumbnailUrl: '',
    priceUsd: 120,
    taxMode: 'percent',
    taxValue: 10,
    taxAmountUsd: 12,
    totalUsd: 132,
    currency: 'USD',
    modelFormat: 'glb',
    modelFileName: '',
    modelFileSizeBytes: 0,
    modelUrl: '',
    driveFileId: '',
    driveShareUrl: '',
    driveDownloadUrl: '',
    files: [],
    proceduralPreset: 'mecha-helm',
    viewerSettings: { ...DEFAULT_PRODUCT_VIEWER_SETTINGS },
    isPublished: true,
    isStarterDemo: false,
  };
}

function syncDraftPrimaryFromFiles(
  draft: StudioProduct3D,
  nextFiles: ProductFileAsset[]
): StudioProduct3D {
  const primary = nextFiles[0];
  if (!primary) {
    return {
      ...draft,
      files: [],
      modelFileName: '',
      modelFileSizeBytes: 0,
      modelUrl: '',
      driveFileId: '',
      driveShareUrl: '',
      driveDownloadUrl: '',
    };
  }
  return {
    ...draft,
    files: nextFiles,
    modelFormat: primary.format,
    modelFileName: primary.fileName,
    modelFileSizeBytes: primary.fileSizeBytes,
    modelUrl: primary.modelUrl,
    driveFileId: primary.driveFileId,
    driveShareUrl: primary.driveShareUrl,
    driveDownloadUrl: primary.driveDownloadUrl,
  };
}

function getDraftFilesList(draft: StudioProduct3D): ProductFileAsset[] {
  if (Array.isArray(draft.files)) {
    return draft.files;
  }
  if (draft.modelFileName || draft.modelUrl || draft.driveFileId) {
    return resolveProductFiles(draft);
  }
  return [];
}

function formatDateTimeShort(ms?: number): string {
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const CrmProductsPanel: React.FC<CrmProductsPanelProps> = ({
  isAdmin,
  workspaceToken,
  connectedEmail,
  isConnectingWorkspace,
  onConnectWorkspace,
  onOpenProductPage,
  onOpenDownloadPreview,
  onToast,
}) => {
  const [products, setProducts] = useState<StudioProduct3D[]>(() => [...STARTER_DEMO_PRODUCTS]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [draft, setDraft] = useState<StudioProduct3D | null>(null);
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [slugTouched, setSlugTouched] = useState<boolean>(false);
  const [editorTab, setEditorTab] = useState<'setup' | 'analytics'>('setup');

  // Product analytics realtime data (admin-only Firestore + local session tracking)
  const [productViews, setProductViews] = useState<ProductViewRecord[]>([]);
  const [productOrders, setProductOrders] = useState<ProductOrderReceipt[]>([]);
  const [productDownloads, setProductDownloads] = useState<ProductDownloadRecord[]>([]);
  const [paypalOrderChecks, setPaypalOrderChecks] = useState<
    Record<
      string,
      {
        verified: boolean;
        kind: 'paypal-live' | 'qa-test' | 'free' | 'unverified';
        paypalStatus?: string;
        capturedAmount?: number;
        captureId?: string;
      }
    >
  >({});
  const [isVerifyingPayPalOrders, setIsVerifyingPayPalOrders] = useState<boolean>(false);

  // Upload & saving states
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [isSavingStage, setIsSavingStage] = useState<boolean>(false);
  const [stageSaveFeedback, setStageSaveFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [uploadingThumb, setUploadingThumb] = useState<boolean>(false);
  const [uploading3D, setUploading3D] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadStage, setUploadStage] = useState<string>('');
  const [driveLinkInput, setDriveLinkInput] = useState<string>('');
  const [uploadFileRole, setUploadFileRole] = useState<ProductFileUsage>('both');
  const [showLiveStagePreview, setShowLiveStagePreview] = useState<boolean>(true);
  const [previewVersionId, setPreviewVersionId] = useState<string>('');
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [missingLocalUrls, setMissingLocalUrls] = useState<Record<string, boolean>>({});

  // Explicit confirmation dialog for destructive product / Google Drive actions
  const [confirmModal, setConfirmModal] = useState<{
    kind: 'delete-product' | 'delete-drive-file';
    targetFileId?: string;
    targetDriveFileId?: string;
    title: string;
    description: string;
    confirmLabel: string;
  } | null>(null);

  const thumbInputRef = useRef<HTMLInputElement>(null);
  const driveModelInputRef = useRef<HTMLInputElement>(null);
  const serverModelInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = subscribeStudioProducts(isAdmin, (items) => {
      setProducts(items);
    });
    return () => unsub();
  }, [isAdmin]);

  useEffect(() => {
    const unsubViews = subscribeProductViews(isAdmin, setProductViews);
    const unsubOrders = subscribeProductOrders(isAdmin, setProductOrders);
    const unsubDownloads = subscribeProductDownloads(isAdmin, setProductDownloads);
    return () => {
      unsubViews();
      unsubOrders();
      unsubDownloads();
    };
  }, [isAdmin]);

  // Select first product by default when list arrives
  useEffect(() => {
    if (!isCreating && !draft && products.length > 0) {
      const first = products[0];
      setSelectedSlug(first.slug);
      setDraft({ ...first, files: getDraftFilesList(first) });
      setDriveLinkInput('');
      setSlugTouched(true);
    }
  }, [products, isCreating, draft]);

  const analyticsBySlug = useMemo(() => {
    const map = new Map<string, ReturnType<typeof aggregateProductAnalytics>>();
    for (const prod of products) {
      map.set(
        prod.slug,
        aggregateProductAnalytics(prod.slug, productViews, productOrders, productDownloads)
      );
    }
    if (draft?.slug && !map.has(draft.slug)) {
      map.set(
        draft.slug,
        aggregateProductAnalytics(draft.slug, productViews, productOrders, productDownloads)
      );
    }
    return map;
  }, [products, draft?.slug, productViews, productOrders, productDownloads]);

  const activeAnalytics = useMemo(() => {
    const targetSlug = draft?.slug || selectedSlug || '';
    if (!targetSlug) return null;
    return (
      analyticsBySlug.get(targetSlug) ||
      aggregateProductAnalytics(targetSlug, productViews, productOrders, productDownloads)
    );
  }, [draft?.slug, selectedSlug, analyticsBySlug, productViews, productOrders, productDownloads]);

  const activeBuyerOrderIdsKey = useMemo(() => {
    if (!activeAnalytics?.buyers?.length) return '';
    return activeAnalytics.buyers
      .map((b) => b.order.orderId)
      .sort()
      .join(',');
  }, [activeAnalytics]);

  const verifyBuyersAgainstPayPal = async (orderIds: string[]) => {
    if (!isAdmin || !auth.currentUser || orderIds.length === 0) return;
    setIsVerifyingPayPalOrders(true);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/paypal/verify-orders-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ orderIds }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        statuses?: Record<
          string,
          {
            verified: boolean;
            kind: 'paypal-live' | 'qa-test' | 'free' | 'unverified';
            paypalStatus?: string;
            capturedAmount?: number;
            captureId?: string;
          }
        >;
      } | null;
      if (res.ok && data?.ok && data.statuses) {
        setPaypalOrderChecks((prev) => ({ ...prev, ...data.statuses }));
      }
    } catch {
      // Non-fatal: dashboard still displays stored Firestore rows
    } finally {
      setIsVerifyingPayPalOrders(false);
    }
  };

  useEffect(() => {
    if (!isAdmin || editorTab !== 'analytics' || !activeBuyerOrderIdsKey) return;
    const ids = activeBuyerOrderIdsKey.split(',').filter(Boolean);
    void verifyBuyersAgainstPayPal(ids);
  }, [isAdmin, editorTab, activeBuyerOrderIdsKey]);

  const verifiedRevenueStats = useMemo(() => {
    const buyers = activeAnalytics?.buyers || [];
    let verifiedPayPalCount = 0;
    let verifiedPayPalRevenue = 0;
    let qaBypassCount = 0;
    for (const row of buyers) {
      const id = row.order.orderId;
      const check = paypalOrderChecks[id];
      if (check?.kind === 'qa-test' || id.startsWith('TEST-')) {
        qaBypassCount += 1;
      } else if (check?.kind === 'paypal-live' && check.verified) {
        verifiedPayPalCount += 1;
        verifiedPayPalRevenue += check.capturedAmount ?? row.order.totalUsd;
      }
    }
    return { verifiedPayPalCount, verifiedPayPalRevenue, qaBypassCount };
  }, [activeAnalytics, paypalOrderChecks]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.modelFormat.toLowerCase().includes(q)
    );
  }, [products, searchQuery]);

  const pricing = useMemo(() => {
    if (!draft) return null;
    return calculateProductPricing(draft.priceUsd, draft.taxMode, draft.taxValue);
  }, [draft?.priceUsd, draft?.taxMode, draft?.taxValue]);

  const activeShareUrl = useMemo(() => {
    if (!draft) return '';
    const effectiveSlug = slugifyProductSlug(draft.slug || draft.name, 'new-3d-product');
    return buildProductShareUrl(effectiveSlug);
  }, [draft?.slug, draft?.name]);

  const draftFiles = useMemo(() => (draft ? getDraftFilesList(draft) : []), [draft]);

  const draftPreviewFiles = useMemo(
    () => (draft ? resolvePreviewFiles({ ...draft, files: draftFiles.length > 0 ? draftFiles : undefined }) : []),
    [draft, draftFiles]
  );

  const activeDraftPreviewFile = useMemo(() => {
    if (!draftPreviewFiles.length) return null;
    return draftPreviewFiles.find((f) => f.id === previewVersionId) || draftPreviewFiles[0];
  }, [draftPreviewFiles, previewVersionId]);

  const draftPreviewUrl = useMemo(
    () => (activeDraftPreviewFile ? resolveFileAssetPreviewUrl(activeDraftPreviewFile) : null),
    [activeDraftPreviewFile]
  );

  const draftPreviewFallbackUrl = useMemo(() => {
    if (activeDraftPreviewFile?.driveFileId) {
      return buildGoogleDriveLinks(activeDraftPreviewFile.driveFileId).previewProxyUrl;
    }
    if (activeDraftPreviewFile?.modelUrl?.startsWith('https://res.cloudinary.com/')) {
      return `/api/products/cloud-raw?src=${encodeURIComponent(activeDraftPreviewFile.modelUrl)}`;
    }
    return null;
  }, [activeDraftPreviewFile]);

  const draftViewerSettings = useMemo<ProductViewerSettings>(
    () => sanitizeProductViewerSettings(draft?.viewerSettings),
    [draft?.viewerSettings]
  );

  const savedViewerSettingsForSelected = useMemo<ProductViewerSettings>(() => {
    const matched = selectedSlug ? products.find((p) => p.slug === selectedSlug) : undefined;
    return sanitizeProductViewerSettings(matched?.viewerSettings);
  }, [products, selectedSlug]);

  const hasUnsavedViewerSettings = useMemo(() => {
    if (!draft) return false;
    if (isCreating || !selectedSlug || draft.isStarterDemo) return true;
    const matched = products.find((p) => p.slug === selectedSlug);
    if (!matched?.viewerSettings) return true;
    return JSON.stringify(draftViewerSettings) !== JSON.stringify(savedViewerSettingsForSelected);
  }, [draft, isCreating, selectedSlug, products, draftViewerSettings, savedViewerSettingsForSelected]);

  const updateViewerSettings = (patch: Partial<ProductViewerSettings>) => {
    setStageSaveFeedback(null);
    setDraft((prev) => {
      if (!prev) return prev;
      const current = sanitizeProductViewerSettings(prev.viewerSettings);
      return {
        ...prev,
        viewerSettings: sanitizeProductViewerSettings({ ...current, ...patch }),
      };
    });
  };

  const applyViewerPreset = (presetId: LightingPresetId) => {
    soundFX.playSelect();
    setStageSaveFeedback(null);
    setDraft((prev) => {
      if (!prev) return prev;
      const current = sanitizeProductViewerSettings(prev.viewerSettings);
      return {
        ...prev,
        viewerSettings: applyLightingPresetToSettings(presetId, current),
      };
    });
  };

  const resetViewerSettings = () => {
    soundFX.playSelect();
    setStageSaveFeedback(null);
    setDraft((prev) =>
      prev ? { ...prev, viewerSettings: { ...DEFAULT_PRODUCT_VIEWER_SETTINGS } } : prev
    );
  };

  useEffect(() => {
    const localUrls = Array.from(
      new Set(
        draftFiles
          .map((f) => f.modelUrl)
          .filter((u): u is string => Boolean(u && u.startsWith('/api/products/local-model/')))
      )
    );
    if (localUrls.length === 0) {
      setMissingLocalUrls({});
      return;
    }

    let cancelled = false;
    Promise.all(
      localUrls.map(async (u) => {
        try {
          const r = await fetch(u, { method: 'HEAD' });
          return [u, !r.ok] as const;
        } catch {
          return [u, true] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, boolean> = {};
      for (const [u, isMissing] of entries) {
        next[u] = isMissing;
      }
      setMissingLocalUrls(next);
    });

    return () => {
      cancelled = true;
    };
  }, [draftFiles]);

  const handleSelectProduct = (prod: StudioProduct3D) => {
    soundFX.playSelect();
    setIsCreating(false);
    setSelectedSlug(prod.slug);
    setDraft({ ...prod, files: getDraftFilesList(prod) });
    setDriveLinkInput('');
    setSlugTouched(true);
    setStageSaveFeedback(null);
  };

  const handleStartNewProduct = () => {
    soundFX.playSelect();
    setIsCreating(true);
    setEditorTab('setup');
    setSelectedSlug(null);
    setDraft(createBlankProduct());
    setDriveLinkInput('');
    setUploadFileRole('both');
    setSlugTouched(false);
    setStageSaveFeedback(null);
  };

  const handleCopyShareLink = (slugToCopy: string) => {
    const url = buildProductShareUrl(slugToCopy);
    navigator.clipboard?.writeText(url).catch(() => {});
    soundFX.playSelect();
    setCopiedSlug(slugToCopy);
    onToast('success', `Product link copied: ${url}`);
    window.setTimeout(() => setCopiedSlug(null), 2200);
  };

  const handleThumbnailUpload = async (file: File | undefined) => {
    if (!file || !draft) return;
    setUploadingThumb(true);
    try {
      const uploadedUrl = await uploadImageFileToCloudinary(file, 'studio-3d-products');
      setDraft((prev) => (prev ? { ...prev, thumbnailUrl: uploadedUrl } : prev));
      soundFX.playPowerup(true);
      onToast('success', 'Product image uploaded to Cloudinary.');
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not upload product image.'
      );
    } finally {
      setUploadingThumb(false);
    }
  };

  const handleUploadModelsToGoogleDrive = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !draft) return;
    const filesToUpload = Array.from(fileList).slice(0, PRODUCT_LIMITS.FILES_MAX);

    let token = workspaceToken || getGmailAccessToken();
    if (!token) {
      const authRes = await onConnectWorkspace();
      if (!authRes.ok) {
        onToast(
          'error',
          authRes.error || 'Please connect Google Drive first to upload 3D files.'
        );
        return;
      }
      token = getGmailAccessToken();
    }

    if (!token) {
      onToast('error', 'Google Drive access token unavailable. Please reconnect Google Workspace.');
      return;
    }

    setUploading3D(true);
    const uploadedAssets: ProductFileAsset[] = [];

    try {
      let firstWarning: string | undefined;
      for (let i = 0; i < filesToUpload.length; i += 1) {
        const file = filesToUpload[i];
        const prefix = filesToUpload.length > 1 ? `[${i + 1}/${filesToUpload.length}] ` : '';
        setUploadProgress(5);
        setUploadStage(`${prefix}Starting Google Drive upload for ${file.name}...`);

        const result = await upload3DFileToGoogleDrive(file, token, (pct, stage) => {
          setUploadProgress(pct);
          setUploadStage(`${prefix}${stage}`);
        });
        if (result.shareWarning && !firstWarning) {
          firstWarning = result.shareWarning;
        }

        const format = detect3DModelFormat(result.fileName);
        const roleFlags = applyProductFileUsage(uploadFileRole);
        uploadedAssets.push({
          id: `drv_${Date.now().toString(36)}_${i}`,
          label: deriveVersionLabelFromFileName(result.fileName, draftFiles.length + i + 1),
          fileName: result.fileName,
          format,
          fileSizeBytes: result.fileSizeBytes,
          modelUrl: result.previewProxyUrl,
          driveFileId: result.fileId,
          driveShareUrl: result.shareUrl,
          driveDownloadUrl: result.directDownloadUrl,
          proceduralPreset: draft.proceduralPreset,
          ...roleFlags,
        });
      }

      setDraft((prev) => {
        if (!prev) return prev;
        const combined = [...getDraftFilesList(prev), ...uploadedAssets].slice(
          0,
          PRODUCT_LIMITS.FILES_MAX
        );
        return syncDraftPrimaryFromFiles(prev, combined);
      });

      soundFX.playPowerup(true);
      if (firstWarning) {
        onToast('error', firstWarning);
      } else {
        onToast(
          'success',
          uploadedAssets.length > 1
            ? `Uploaded ${uploadedAssets.length} 3D files to Google Drive (public access verified).`
            : `Uploaded "${uploadedAssets[0].fileName}" to Google Drive (public access verified).`
        );
      }
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Google Drive upload failed.'
      );
    } finally {
      setUploading3D(false);
      if (driveModelInputRef.current) driveModelInputRef.current.value = '';
    }
  };

  const handleUploadModelsToServer = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !draft) return;
    if (!auth.currentUser) {
      onToast('error', 'Please sign in as Studio Admin first.');
      return;
    }

    const filesToUpload = Array.from(fileList).slice(0, PRODUCT_LIMITS.FILES_MAX);
    setUploading3D(true);
    const uploadedAssets: ProductFileAsset[] = [];

    try {
      const idToken = await auth.currentUser.getIdToken();
      for (let i = 0; i < filesToUpload.length; i += 1) {
        const file = filesToUpload[i];
        const prefix = filesToUpload.length > 1 ? `[${i + 1}/${filesToUpload.length}] ` : '';
        setUploadProgress(Math.round(((i + 0.3) / filesToUpload.length) * 100));
        setUploadStage(`${prefix}Uploading ${file.name} to Studio server...`);

        const res = await fetch('/api/products/upload-model', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': file.type || 'application/octet-stream',
            'X-File-Name': file.name,
          },
          body: file,
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          fileName?: string;
          fileSizeBytes?: number;
          modelFormat?: ModelFormat3D;
          modelUrl?: string;
          downloadUrl?: string;
          error?: string;
        } | null;

        if (!res.ok || !data?.ok || !data.modelUrl) {
          throw new Error(data?.error || `Server upload failed for ${file.name}.`);
        }

        const resolvedFileName = data.fileName || file.name;
        const roleFlags = applyProductFileUsage(uploadFileRole);
        uploadedAssets.push({
          id: `srv_${Date.now().toString(36)}_${i}`,
          label: deriveVersionLabelFromFileName(resolvedFileName, draftFiles.length + i + 1),
          fileName: resolvedFileName,
          format: data.modelFormat || detect3DModelFormat(resolvedFileName),
          fileSizeBytes: data.fileSizeBytes || file.size,
          modelUrl: data.modelUrl,
          driveFileId: '',
          driveShareUrl: '',
          driveDownloadUrl: data.downloadUrl || data.modelUrl,
          proceduralPreset: draft.proceduralPreset,
          ...roleFlags,
        });
        setUploadProgress(Math.round(((i + 1) / filesToUpload.length) * 100));
      }

      setDraft((prev) => {
        if (!prev) return prev;
        const combined = [...getDraftFilesList(prev), ...uploadedAssets].slice(
          0,
          PRODUCT_LIMITS.FILES_MAX
        );
        return syncDraftPrimaryFromFiles(prev, combined);
      });

      soundFX.playPowerup(true);
      onToast(
        'success',
        uploadedAssets.length > 1
          ? `Uploaded ${uploadedAssets.length} 3D files to permanent Cloud CDN for all Live & Shared links.`
          : `Uploaded "${uploadedAssets[0].fileName}" to permanent Cloud CDN for all Live & Shared links.`
      );
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Cloud 3D upload failed.');
    } finally {
      setUploading3D(false);
      if (serverModelInputRef.current) serverModelInputRef.current.value = '';
    }
  };

  const handleApplyPastedDriveLink = () => {
    if (!draft) return;
    const fileId = extractGoogleDriveFileId(driveLinkInput);
    if (!fileId) {
      onToast(
        'error',
        'Could not detect a valid Google Drive file ID. Paste a link like https://drive.google.com/file/d/FILE_ID/view'
      );
      return;
    }
    const links = buildGoogleDriveLinks(fileId);
    const nextIndex = draftFiles.length + 1;
    const roleFlags = applyProductFileUsage(uploadFileRole);
    const newAsset: ProductFileAsset = {
      id: `drvlink_${Date.now().toString(36)}`,
      label: `Version ${nextIndex} (Drive)`,
      fileName: `version-${nextIndex}.${draft.modelFormat || 'glb'}`,
      format: draft.modelFormat || 'glb',
      fileSizeBytes: 0,
      modelUrl: links.previewProxyUrl,
      driveFileId: fileId,
      driveShareUrl: links.shareUrl,
      driveDownloadUrl: links.directDownloadUrl,
      proceduralPreset: draft.proceduralPreset,
      ...roleFlags,
    };

    setDraft((prev) => {
      if (!prev) return prev;
      const combined = [...getDraftFilesList(prev), newAsset].slice(0, PRODUCT_LIMITS.FILES_MAX);
      return syncDraftPrimaryFromFiles(prev, combined);
    });
    setDriveLinkInput('');
    soundFX.playSelect();
    onToast('success', `Added Google Drive file (${fileId.slice(0, 12)}...) to product versions.`);
  };

  const handleUpdateFileItem = (fileId: string, patch: Partial<ProductFileAsset>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const updated = getDraftFilesList(prev).map((f) =>
        f.id === fileId ? { ...f, ...patch } : f
      );
      return syncDraftPrimaryFromFiles(prev, updated);
    });
  };

  const handlePromoteFilePrimary = (fileId: string) => {
    soundFX.playSelect();
    setDraft((prev) => {
      if (!prev) return prev;
      const list = getDraftFilesList(prev);
      const target = list.find((f) => f.id === fileId);
      if (!target) return prev;
      const reordered = [target, ...list.filter((f) => f.id !== fileId)];
      return syncDraftPrimaryFromFiles(prev, reordered);
    });
  };

  const handleRemoveFileFromDraft = (fileId: string) => {
    soundFX.playSelect();
    setDraft((prev) => {
      if (!prev) return prev;
      const remaining = getDraftFilesList(prev).filter((f) => f.id !== fileId);
      return syncDraftPrimaryFromFiles(prev, remaining);
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    const cleanSlug = slugifyProductSlug(draft.slug || draft.name, '');
    if (!isValidProductSlug(cleanSlug)) {
      onToast('error', 'Please enter a valid URL ending (letters, numbers, hyphens, min 2 chars).');
      return;
    }
    if (!draft.name.trim()) {
      onToast('error', 'Please enter the product name.');
      return;
    }

    setIsSaving(true);
    const previousSlug =
      !isCreating && selectedSlug && !draft.isStarterDemo ? selectedSlug : undefined;
    const res = await saveStudioProduct({ ...draft, slug: cleanSlug, id: cleanSlug }, previousSlug);
    setIsSaving(false);

    if (res.ok && res.product) {
      soundFX.playPowerup(true);
      setIsCreating(false);
      setSelectedSlug(res.product.slug);
      setDraft({ ...res.product, files: getDraftFilesList(res.product) });
      setSlugTouched(true);
      setStageSaveFeedback({
        type: 'success',
        text: 'Saved for all visitors',
      });
      onToast(
        'success',
        `Saved "${res.product.name}"! Shareable link: ${buildProductShareUrl(res.product.slug)}`
      );
    } else {
      setStageSaveFeedback({
        type: 'error',
        text: res.error || 'Could not save product.',
      });
      onToast('error', res.error || 'Could not save product.');
    }
  };

  const handleSaveStageSettings = async () => {
    if (!draft) return;
    if (!isAdmin) {
      const msg = 'Sign in as Studio Admin to save 3D stage settings.';
      setStageSaveFeedback({ type: 'error', text: msg });
      onToast('error', msg);
      return;
    }

    if (isCreating || !selectedSlug || draft.isStarterDemo) {
      const cleanSlug = slugifyProductSlug(draft.slug || draft.name, '');
      if (!isValidProductSlug(cleanSlug)) {
        const msg = 'Enter a valid product URL ending (slug) before saving stage settings.';
        setStageSaveFeedback({ type: 'error', text: msg });
        onToast('error', msg);
        return;
      }
      if (!draft.name.trim()) {
        const msg = 'Enter a product name before saving stage settings.';
        setStageSaveFeedback({ type: 'error', text: msg });
        onToast('error', msg);
        return;
      }
      setIsSavingStage(true);
      const res = await saveStudioProduct({
        ...draft,
        slug: cleanSlug,
        id: cleanSlug,
        viewerSettings: draftViewerSettings,
      });
      setIsSavingStage(false);
      if (res.ok && res.product) {
        soundFX.playPowerup(true);
        setIsCreating(false);
        setSelectedSlug(res.product.slug);
        setDraft({ ...res.product, files: getDraftFilesList(res.product) });
        setSlugTouched(true);
        setStageSaveFeedback({
          type: 'success',
          text: 'Saved product & 3D stage for all visitors',
        });
        onToast('success', `Saved 3D stage settings for "${res.product.name}".`);
      } else {
        const msg = res.error || 'Could not save 3D stage settings.';
        setStageSaveFeedback({ type: 'error', text: msg });
        onToast('error', msg);
      }
      return;
    }

    setIsSavingStage(true);
    setStageSaveFeedback(null);
    const res = await saveProductViewerSettings(selectedSlug, draftViewerSettings);
    setIsSavingStage(false);

    if (res.ok && res.viewerSettings) {
      const savedSettings = res.viewerSettings;
      soundFX.playPowerup(true);
      setDraft((prev) => (prev ? { ...prev, viewerSettings: savedSettings } : prev));
      setProducts((prev) =>
        prev.map((item) =>
          item.slug === selectedSlug ? { ...item, viewerSettings: savedSettings } : item
        )
      );
      setStageSaveFeedback({
        type: 'success',
        text: 'Saved for all visitors',
      });
      onToast(
        'success',
        `Saved 3D stage settings for "${draft.name}". Visitors now see this default view.`
      );
    } else {
      const msg = res.error || 'Could not save 3D stage settings.';
      setStageSaveFeedback({ type: 'error', text: msg });
      onToast('error', msg);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmModal || !draft) return;
    const { kind, targetFileId, targetDriveFileId } = confirmModal;
    setConfirmModal(null);

    if (kind === 'delete-drive-file' && targetDriveFileId) {
      const token = workspaceToken || getGmailAccessToken();
      if (!token) {
        onToast('error', 'Connect Google Drive before removing a Drive file.');
        return;
      }
      try {
        await deleteFileFromGoogleDrive(targetDriveFileId, token);
        setDraft((prev) => {
          if (!prev) return prev;
          const remaining = getDraftFilesList(prev).filter((f) => f.id !== targetFileId);
          return syncDraftPrimaryFromFiles(prev, remaining);
        });
        soundFX.playSelect();
        onToast('success', 'File permanently deleted from Google Drive.');
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'Google Drive delete failed.');
      }
      return;
    }

    if (kind === 'delete-product' && draft.slug) {
      const res = await deleteStudioProduct(draft.slug);
      if (res.ok) {
        soundFX.playSelect();
        onToast('success', `Deleted product "${draft.name}".`);
        const next = products.find((p) => p.slug !== draft.slug) || null;
        setSelectedSlug(next?.slug || null);
        setDraft(next ? { ...next, files: getDraftFilesList(next) } : null);
        setIsCreating(false);
      } else {
        onToast('error', res.error || 'Could not delete product.');
      }
    }
  };

  return (
    <>
      {/* PANE 2: PRODUCT LIST */}
      <section className="rounded-[14px] bg-[#100f10] border border-[#262525] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
            3D Products ({filteredProducts.length})
          </div>
          <button
            type="button"
            onClick={handleStartNewProduct}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#fe1e34] hover:bg-[#e1192d] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Product</span>
          </button>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#6d6b6b] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products or slug..."
            className="w-full h-9 pl-8 pr-3 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] placeholder:text-[#5c5a5a] focus:outline-none"
          />
        </div>

        <div className="space-y-1.5 max-h-[68vh] overflow-y-auto pr-1">
          {filteredProducts.map((prod) => {
            const active = !isCreating && selectedSlug === prod.slug;
            const stats = analyticsBySlug.get(prod.slug);
            const fileCount = resolveProductFiles(prod).length;
            return (
              <div
                key={prod.slug}
                className={`rounded-[10px] border p-2.5 transition-colors ${
                  active
                    ? 'bg-[#fe1e34]/12 border-[#fe1e34]'
                    : 'bg-[#141315] border-[#252427] hover:border-[#3b3940]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleSelectProduct(prod)}
                  className="w-full text-left flex items-start gap-3 cursor-pointer"
                >
                  {prod.thumbnailUrl ? (
                    <img
                      src={prod.thumbnailUrl}
                      alt={prod.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-[8px] object-cover border border-white/10 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-[8px] bg-[#1d1c20] border border-white/10 flex items-center justify-center shrink-0">
                      <Box className="w-5 h-5 text-[#fe1e34]" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-[#fcfcfc] truncate">
                      {prod.name}
                    </div>
                    <div className="text-[11px] font-mono text-[#8e8b9b] truncate">
                      /#product/{prod.slug}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[11px] font-mono tabular-nums text-[#c9c6d4]">
                      <span className="text-emerald-400 font-semibold">
                        ${prod.totalUsd.toFixed(2)}
                      </span>
                      <span aria-hidden="true" className="text-white/25">·</span>
                      <span className="uppercase">{prod.modelFormat}</span>
                      {fileCount > 1 && (
                        <>
                          <span aria-hidden="true" className="text-white/25">·</span>
                          <span className="text-[#22d3ee]">{fileCount} files</span>
                        </>
                      )}
                    </div>
                    {stats && (
                      <div className="flex items-center gap-2.5 mt-1.5 text-[10px] font-mono text-[#9b98a6] tabular-nums">
                        <span title="Unique visitors">
                          {stats.uniqueVisitors} views
                        </span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span title="Completed payments" className="text-emerald-300/90">
                          {stats.paidOrdersCount} paid
                        </span>
                        <span aria-hidden="true" className="text-white/20">·</span>
                        <span title="Buyers who downloaded" className="text-[#22d3ee]/90">
                          {stats.downloadedOrdersCount} dl
                        </span>
                      </div>
                    )}
                  </div>
                </button>

                <div className="flex items-center gap-1.5 mt-2 pt-2 border-t border-white/8">
                  <button
                    type="button"
                    onClick={() => handleCopyShareLink(prod.slug)}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-[6px] bg-white/[0.04] hover:bg-white/[0.09] text-[10px] font-mono text-[#d4d2dc] transition-colors cursor-pointer"
                  >
                    {copiedSlug === prod.slug ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenProductPage(prod.slug)}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded-[6px] bg-white/[0.04] hover:bg-[#fe1e34]/20 text-[10px] font-mono text-[#fcfcfc] transition-colors cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3 text-[#fe1e34]" />
                    <span>Open 3D</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* PANE 3: PRODUCT CREATOR / EDITOR + ANALYTICS TRACKER */}
      <section className="rounded-[14px] bg-[#100f10] border border-[#262525] p-5 sm:p-6">
        {!draft ? (
          <div className="py-16 text-center space-y-3">
            <Box className="w-10 h-10 text-[#fe1e34] mx-auto" />
            <h2 className="font-display text-lg font-bold text-[#fcfcfc]">
              Create Your First 3D Delivery Product
            </h2>
            <p className="text-xs text-[#9e9b9b] max-w-md mx-auto">
              Upload one or multiple 3D models (.GLB, .3MF, .STL, .OBJ, .FBX), set price and taxes, connect Google Drive, and track every visitor and buyer.
            </p>
            <button
              type="button"
              onClick={handleStartNewProduct}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#fe1e34] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create 3D Product</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Top Mode Switcher: Product Setup vs. Analytics & Buyers */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242324]">
              <div>
                <h2 className="font-display text-xl font-bold text-[#fcfcfc]">
                  {isCreating ? 'Create New 3D Product' : draft.name || 'Edit Product'}
                </h2>
                <p className="text-xs text-[#9e9b9b] mt-0.5">
                  Interactive 360° preview, multi-file delivery, PayPal checkout &amp; visitor analytics.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isCreating && (
                  <div
                    role="tablist"
                    aria-label="Product editor sections"
                    className="inline-flex items-center gap-1 p-1 rounded-[9px] bg-[#0a0a0d] border border-[#292730]"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={editorTab === 'setup'}
                      onClick={() => {
                        soundFX.playSelect();
                        setEditorTab('setup');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] text-xs font-medium transition-colors cursor-pointer ${
                        editorTab === 'setup'
                          ? 'bg-[#fe1e34] text-white'
                          : 'text-[#b5b2c2] hover:text-white'
                      }`}
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>Product Setup</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={editorTab === 'analytics'}
                      data-testid="crm-product-analytics-tab"
                      onClick={() => {
                        soundFX.playSelect();
                        setEditorTab('analytics');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] text-xs font-medium transition-colors cursor-pointer ${
                        editorTab === 'analytics'
                          ? 'bg-[#fe1e34] text-white'
                          : 'text-[#b5b2c2] hover:text-white'
                      }`}
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      <span>Analytics &amp; Buyers</span>
                      {activeAnalytics &&
                        (activeAnalytics.uniqueVisitors > 0 || activeAnalytics.paidOrdersCount > 0) && (
                          <span className="ml-0.5 px-1.5 py-0.5 rounded-[5px] bg-black/30 font-mono text-[10px] tabular-nums">
                            {activeAnalytics.uniqueVisitors}
                          </span>
                        )}
                    </button>
                  </div>
                )}

                {!isCreating && draft.slug && (
                  <>
                    <button
                      type="button"
                      onClick={() => onOpenProductPage(draft.slug)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#19181b] hover:bg-[#242228] border border-[#323038] text-xs font-medium text-[#fcfcfc] transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#22d3ee]" />
                      <span>Open 3D Page</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenDownloadPreview(draft.slug)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#19181b] hover:bg-[#242228] border border-[#323038] text-xs font-medium text-[#d4d2dc] transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Preview Download</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {editorTab === 'analytics' && !isCreating && activeAnalytics ? (
              <div data-testid="crm-product-analytics" className="space-y-5">
                {/* 4 Studio KPI Cards */}
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                  <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#9b98a6]">
                      <span>UNIQUE VISITORS</span>
                      <Users className="w-4 h-4 text-[#22d3ee]" />
                    </div>
                    <div className="font-display text-2xl font-extrabold tabular-nums text-[#fcfcfc]">
                      {activeAnalytics.uniqueVisitors}
                    </div>
                    <div className="text-[11px] text-[#8e8b9b] font-mono truncate">
                      /#product/{draft.slug}
                    </div>
                  </div>

                  <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#9b98a6]">
                      <span>COUNTRIES</span>
                      <Globe className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="font-display text-2xl font-extrabold tabular-nums text-[#fcfcfc]">
                      {activeAnalytics.countries.length}
                    </div>
                    <div className="text-[11px] text-[#8e8b9b] truncate">
                      {activeAnalytics.countries[0]
                        ? `Top: ${activeAnalytics.countries[0].countryName}`
                        : 'Awaiting visits'}
                    </div>
                  </div>

                  <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#9b98a6]">
                      <span>COMPLETED PAYMENTS</span>
                      <ShoppingBag className="w-4 h-4 text-emerald-400" />
                    </div>
                    <div className="font-display text-2xl font-extrabold tabular-nums text-emerald-400">
                      {activeAnalytics.paidOrdersCount}
                    </div>
                    <div className="text-[11px] text-[#8e8b9b] font-mono tabular-nums space-y-0.5">
                      <div>
                        ${verifiedRevenueStats.verifiedPayPalRevenue.toFixed(2)} PayPal verified ({verifiedRevenueStats.verifiedPayPalCount})
                      </div>
                      {verifiedRevenueStats.qaBypassCount > 0 && (
                        <div className="text-[10px] text-amber-300/80">
                          +{verifiedRevenueStats.qaBypassCount} QA test {verifiedRevenueStats.qaBypassCount === 1 ? 'bypass' : 'bypasses'}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#9b98a6]">
                      <span>DOWNLOADED</span>
                      <Download className="w-4 h-4 text-[#fe1e34]" />
                    </div>
                    <div className="font-display text-2xl font-extrabold tabular-nums text-[#fcfcfc]">
                      {activeAnalytics.downloadedOrdersCount}
                    </div>
                    <div className="text-[11px] text-[#8e8b9b] font-mono tabular-nums">
                      {activeAnalytics.totalDownloadsCount} file downloads
                    </div>
                  </div>
                </div>

                {/* Visitors by Country */}
                <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#fcfcfc]">
                      <Globe className="w-4 h-4 text-[#22d3ee]" />
                      <span>Unique Visitors by Country</span>
                    </div>
                    <span className="text-[11px] font-mono text-[#8e8b9b]">
                      {activeAnalytics.uniqueVisitors} unique total
                    </span>
                  </div>

                  {activeAnalytics.countries.length === 0 ? (
                    <p className="text-xs text-[#8e8b9b] py-3">
                      No visits recorded for this product link yet. Share{' '}
                      <span className="font-mono text-[#c9c6d4]">{activeShareUrl}</span> to start tracking visitors and their countries.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {activeAnalytics.countries.map((c) => {
                        const pct =
                          activeAnalytics.uniqueVisitors > 0
                            ? Math.round((c.visitors / activeAnalytics.uniqueVisitors) * 100)
                            : 0;
                        return (
                          <div key={c.countryCode} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <div className="flex items-center gap-2">
                                <span className="px-1.5 py-0.5 rounded-[5px] bg-[#0b0b0e] border border-white/10 font-mono text-[10px] text-[#22d3ee]">
                                  {c.countryCode}
                                </span>
                                <span className="text-[#e4e2ec] font-medium">{c.countryName}</span>
                              </div>
                              <div className="font-mono text-[11px] tabular-nums text-[#c9c6d4]">
                                {c.visitors} {c.visitors === 1 ? 'visitor' : 'visitors'} ({pct}%)
                              </div>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-[#0a0a0d] overflow-hidden">
                              <div
                                className="h-full bg-gradient-to-r from-[#fe1e34] to-[#22d3ee]"
                                style={{ width: `${Math.max(4, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Paid Buyers & Download Status Table */}
                <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#fcfcfc]">
                      <ShoppingBag className="w-4 h-4 text-emerald-400" />
                      <span>Completed Payments &amp; File Downloads</span>
                    </div>
                    <div className="flex items-center gap-3">
                      {isAdmin && activeAnalytics.buyers.length > 0 && (
                        <button
                          type="button"
                          disabled={isVerifyingPayPalOrders}
                          onClick={() =>
                            void verifyBuyersAgainstPayPal(
                              activeAnalytics.buyers.map((b) => b.order.orderId)
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] bg-[#0b0b0e] hover:bg-[#1e1c24] border border-white/12 text-[10px] font-mono text-[#22d3ee] transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${isVerifyingPayPalOrders ? 'animate-spin' : ''}`}
                          />
                          <span>
                            {isVerifyingPayPalOrders ? 'Verifying PayPal...' : 'Verify with PayPal'}
                          </span>
                        </button>
                      )}
                      <span className="text-[11px] font-mono text-[#8e8b9b]">
                        {activeAnalytics.downloadedOrdersCount} / {activeAnalytics.paidOrdersCount} downloaded
                      </span>
                    </div>
                  </div>

                  {activeAnalytics.buyers.length === 0 ? (
                    <p className="text-xs text-[#8e8b9b] py-3">
                      No completed payments recorded for this product yet. Once a client pays, their details and download confirmation appear here automatically.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-white/10 text-[10px] font-mono uppercase tracking-wider text-[#8e8b9b]">
                            <th className="py-2 pr-3">Buyer</th>
                            <th className="py-2 px-3">Paid</th>
                            <th className="py-2 px-3">PayPal Verification &amp; Date</th>
                            <th className="py-2 pl-3 text-right">Download Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/8">
                          {activeAnalytics.buyers.map((row) => {
                            const orderCheck = paypalOrderChecks[row.order.orderId];
                            const isQaTest =
                              orderCheck?.kind === 'qa-test' ||
                              row.order.orderId.startsWith('TEST-');
                            const isFree =
                              orderCheck?.kind === 'free' ||
                              row.order.orderId.startsWith('FREE-');
                            const isPayPalVerified =
                              orderCheck?.kind === 'paypal-live' && orderCheck.verified;

                            return (
                              <tr key={row.order.orderId} className="align-top">
                                <td className="py-2.5 pr-3">
                                  <div className="font-semibold text-[#fcfcfc]">
                                    {row.order.buyerName}
                                  </div>
                                  <div className="font-mono text-[11px] text-[#9b98a6]">
                                    {row.order.buyerEmail}
                                  </div>
                                  <div className="font-mono text-[10px] text-[#6d6a7a]">
                                    {row.order.orderId}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-mono font-semibold tabular-nums text-emerald-400 whitespace-nowrap">
                                  ${row.order.totalUsd.toFixed(2)}
                                </td>
                                <td className="py-2.5 px-3 text-[11px] text-[#c9c6d4] space-y-1">
                                  <div>{row.order.paymentMethod}</div>
                                  <div>
                                    {isPayPalVerified ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-mono text-[10px]">
                                        <ShieldCheck className="w-3 h-3" />
                                        <span>PayPal Paid · Money Received</span>
                                      </span>
                                    ) : isQaTest ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-amber-500/12 border border-amber-400/35 text-amber-300 font-mono text-[10px]">
                                        <AlertTriangle className="w-3 h-3" />
                                        <span>QA Test Bypass (No Charge)</span>
                                      </span>
                                    ) : isFree ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-cyan-500/15 border border-cyan-400/35 text-cyan-200 font-mono text-[10px]">
                                        <CheckCircle2 className="w-3 h-3" />
                                        <span>Free Release</span>
                                      </span>
                                    ) : orderCheck ? (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-red-500/15 border border-red-400/40 text-red-300 font-mono text-[10px]">
                                        <ShieldAlert className="w-3 h-3" />
                                        <span>
                                          Unverified ({orderCheck.paypalStatus || 'Not Captured'})
                                        </span>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-white/5 border border-white/15 text-[#9b98a6] font-mono text-[10px]">
                                        <Clock className="w-3 h-3" />
                                        <span>Checking PayPal...</span>
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono text-[10px] text-[#8e8b9b]">
                                    {formatDateTimeShort(row.order.paidAtMs)}
                                  </div>
                                </td>
                                <td className="py-2.5 pl-3 text-right">
                                  {row.downloaded ? (
                                    <div className="inline-flex flex-col items-end gap-1">
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 font-mono text-[10px]">
                                        <CheckCircle2 className="w-3 h-3" />
                                        <span>
                                          Downloaded ({row.downloadCount})
                                        </span>
                                      </span>
                                      {row.downloadedFiles.length > 0 && (
                                        <span className="font-mono text-[10px] text-[#9b98a6] max-w-[200px] truncate">
                                          {row.downloadedFiles.join(', ')}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-amber-500/12 border border-amber-400/35 text-amber-200 font-mono text-[10px]">
                                      <Clock className="w-3 h-3" />
                                      <span>Paid · Pending Download</span>
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSave} noValidate className="space-y-6">
                {!isAdmin && (
                  <div className="rounded-[10px] bg-amber-500/10 border border-amber-400/35 px-4 py-3 text-xs text-amber-200">
                    Sign in as Studio Admin in the header above to save products to Firestore or upload 3D models.
                  </div>
                )}

                {/* 1. Custom Shareable Link Builder */}
                <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="crm-product-slug"
                      className="flex items-center gap-1.5 text-xs font-semibold text-[#fcfcfc]"
                    >
                      <Link2 className="w-3.5 h-3.5 text-[#22d3ee]" />
                      <span>Custom Client Link Ending (Slug)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyShareLink(
                          slugifyProductSlug(draft.slug || draft.name, 'new-3d-product')
                        )
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-[#22d3ee] hover:underline cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Full URL</span>
                    </button>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <span className="px-3 py-2 rounded-[8px] bg-[#0b0b0e] border border-[#26252c] text-xs font-mono text-[#8e8b9b] whitespace-nowrap">
                      {typeof window !== 'undefined' ? window.location.origin : 'https://3drequests.com'}/#product/
                    </span>
                    <input
                      id="crm-product-slug"
                      type="text"
                      value={draft.slug}
                      onChange={(e) => {
                        setSlugTouched(true);
                        setDraft({
                          ...draft,
                          slug: e.target.value
                            .toLowerCase()
                            .replace(/[^a-z0-9-]+/g, '-')
                            .replace(/--+/g, '-'),
                        });
                      }}
                      placeholder="custom-helmet-v2"
                      className="flex-1 min-w-0 h-10 px-3 rounded-[8px] bg-[#0b0b0e] border border-[#2e2c36] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                    />
                  </div>
                  <p className="text-[11px] font-mono text-[#8e8b9b] truncate">
                    Live link: <span className="text-[#d4d2dc]">{activeShareUrl}</span>
                  </p>
                </div>

                {/* 2. Product Name, Image & Description */}
                <div className="grid grid-cols-1 md:grid-cols-[160px_minmax(0,1fr)] gap-4 items-start">
                  {/* Product Image Uploader */}
                  <div className="space-y-2">
                    <span className="block text-xs font-medium text-[#c9c6d4]">Product Image</span>
                    <div className="relative w-full aspect-square rounded-[12px] overflow-hidden bg-[#0c0c0f] border border-[#2a2832] flex items-center justify-center">
                      {draft.thumbnailUrl ? (
                        <img
                          src={draft.thumbnailUrl}
                          alt={draft.name || 'Product thumbnail'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center p-3 space-y-1">
                          <ImagePlus className="w-6 h-6 text-[#6e6b7c] mx-auto" />
                          <span className="block text-[10px] font-mono text-[#7c798a]">
                            Upload Cover
                          </span>
                        </div>
                      )}
                    </div>
                    <input
                      ref={thumbInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => handleThumbnailUpload(e.target.files?.[0])}
                    />
                    <button
                      type="button"
                      disabled={uploadingThumb}
                      onClick={() => thumbInputRef.current?.click()}
                      className="w-full py-2 rounded-[8px] bg-[#1a1920] hover:bg-[#25232e] border border-[#32303c] text-xs font-medium text-[#fcfcfc] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#fe1e34]" />
                      <span>{uploadingThumb ? 'Uploading...' : 'Upload Image'}</span>
                    </button>
                  </div>

                  {/* Name & Description */}
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label htmlFor="crm-product-name" className="block text-xs font-medium text-[#c9c6d4]">
                        Product Name *
                      </label>
                      <input
                        id="crm-product-name"
                        type="text"
                        required
                        value={draft.name}
                        onChange={(e) => {
                          const nextName = e.target.value;
                          setDraft({
                            ...draft,
                            name: nextName,
                            slug: slugTouched ? draft.slug : slugifyProductSlug(nextName, ''),
                          });
                        }}
                        placeholder="e.g. Valkyrie MK-IV Tactical Helmet"
                        className="w-full h-10 px-3.5 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] focus:border-[#fe1e34] text-sm text-[#fcfcfc] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="crm-product-desc" className="block text-xs font-medium text-[#c9c6d4]">
                        Description
                      </label>
                      <textarea
                        id="crm-product-desc"
                        rows={3}
                        value={draft.description}
                        onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                        placeholder="Describe topology, scale, included files, and commercial license terms..."
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] focus:border-[#fe1e34] text-sm text-[#fcfcfc] focus:outline-none resize-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="crm-product-thumb-url" className="block text-xs font-medium text-[#9e9b9b]">
                        Or Image URL
                      </label>
                      <input
                        id="crm-product-thumb-url"
                        type="url"
                        value={draft.thumbnailUrl}
                        onChange={(e) => setDraft({ ...draft, thumbnailUrl: e.target.value })}
                        placeholder="https://res.cloudinary.com/..."
                        className="w-full h-9 px-3 rounded-[8px] bg-[#0b0b0e] border border-[#26252c] focus:border-[#fe1e34] text-xs font-mono text-[#d4d2dc] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Price & Tax Configuration (Live PayPal Calculation) */}
                <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-3">
                  <div className="text-xs font-semibold text-[#fcfcfc]">
                    Pricing &amp; Taxes (Wired to PayPal Checkout)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <label htmlFor="crm-product-price" className="block text-xs text-[#b5b2c2]">
                        Base Price (USD) *
                      </label>
                      <input
                        id="crm-product-price"
                        type="number"
                        min="0"
                        max="100000"
                        step="0.01"
                        value={draft.priceUsd}
                        onChange={(e) =>
                          setDraft({ ...draft, priceUsd: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full h-10 px-3 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] focus:border-[#fe1e34] text-sm font-mono tabular-nums text-[#fcfcfc] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="crm-product-tax-mode" className="block text-xs text-[#b5b2c2]">
                        Tax Type
                      </label>
                      <select
                        id="crm-product-tax-mode"
                        value={draft.taxMode}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            taxMode: e.target.value === 'fixed' ? 'fixed' : 'percent',
                          })
                        }
                        className="w-full h-10 px-3 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      >
                        <option value="percent">Percentage (%)</option>
                        <option value="fixed">Fixed Amount ($ USD)</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="crm-product-tax-val" className="block text-xs text-[#b5b2c2]">
                        {draft.taxMode === 'percent' ? 'Tax Rate (%)' : 'Tax Amount (USD)'}
                      </label>
                      <input
                        id="crm-product-tax-val"
                        type="number"
                        min="0"
                        max={draft.taxMode === 'percent' ? '60' : '50000'}
                        step="0.01"
                        value={draft.taxValue}
                        onChange={(e) =>
                          setDraft({ ...draft, taxValue: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full h-10 px-3 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] focus:border-[#fe1e34] text-sm font-mono tabular-nums text-[#fcfcfc] focus:outline-none"
                      />
                    </div>
                  </div>

                  {pricing && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs font-mono tabular-nums">
                      <div className="flex flex-wrap items-center gap-3 text-[#b5b2c2]">
                        <span>Subtotal: ${pricing.subtotalUsd.toFixed(2)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Tax: ${pricing.taxAmountUsd.toFixed(2)} ({pricing.effectiveTaxPercent}%)
                        </span>
                      </div>
                      <div className="text-sm font-bold text-emerald-400">
                        PayPal Checkout Total: ${pricing.totalUsd.toFixed(2)} USD
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Multi-File 3D Model Upload & Google Drive Delivery */}
                <div className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-[#fcfcfc] flex items-center gap-1.5">
                        <HardDrive className="w-4 h-4 text-[#22d3ee]" />
                        <span>3D Model Files &amp; Multi-Version Delivery (Up to 15 Files)</span>
                      </div>
                      <p className="text-[11px] text-[#9b98a6] mt-0.5">
                        Upload one or multiple .GLB, .GLTF, .3MF, .STL, .OBJ, .FBX, or .ZIP files. Clients get a version selector popup &amp; inspector tabs when multiple files are attached.
                      </p>
                    </div>

                    {!workspaceToken ? (
                      <GoogleSignInButton
                        onClick={() => {
                          onConnectWorkspace().then((res) => {
                            if (res.ok) {
                              onToast(
                                'success',
                                `Google Drive connected (${res.email || 'Authorized'}).`
                              );
                            } else if (res.error) {
                              onToast('error', res.error);
                            }
                          });
                        }}
                        disabled={isConnectingWorkspace}
                        label={isConnectingWorkspace ? 'Connecting Drive...' : 'Connect Google Drive'}
                      />
                    ) : (
                      <span className="text-xs font-mono text-emerald-400">
                        Google Drive Ready{connectedEmail ? ` · ${connectedEmail}` : ''}
                      </span>
                    )}
                  </div>

                  {/* Hidden multi-file inputs supporting .3mf */}
                  <input
                    ref={driveModelInputRef}
                    type="file"
                    multiple
                    accept=".glb,.gltf,.obj,.stl,.fbx,.3mf,.zip"
                    className="hidden"
                    onChange={(e) => handleUploadModelsToGoogleDrive(e.target.files)}
                  />
                  <input
                    ref={serverModelInputRef}
                    type="file"
                    multiple
                    accept=".glb,.gltf,.obj,.stl,.fbx,.3mf,.zip"
                    className="hidden"
                    onChange={(e) => handleUploadModelsToServer(e.target.files)}
                  />

                  {/* File Role Selector for Newly Uploaded / Added Files */}
                  <div
                    data-testid="crm-upload-file-role-selector"
                    className="rounded-[10px] bg-[#0e0d12] border border-white/10 p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#c9c6d4]">
                        Use New Uploaded / Added Files For
                      </span>
                      <span className="text-[10px] font-mono text-[#8e8b9b]">
                        Can also be changed per file below
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          {
                            id: 'both' as ProductFileUsage,
                            label: 'Preview + Download',
                            hint: 'Visible in viewer & delivered after payment',
                            icon: Layers,
                          },
                          {
                            id: 'preview-only' as ProductFileUsage,
                            label: 'Preview Only',
                            hint: '3D showcase only (hidden after payment)',
                            icon: Eye,
                          },
                          {
                            id: 'download-only' as ProductFileUsage,
                            label: 'Download Only',
                            hint: 'Hidden before payment (e.g. .STL / .ZIP)',
                            icon: Download,
                          },
                        ] as const
                      ).map((opt) => {
                        const Icon = opt.icon;
                        const isSelected = uploadFileRole === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              soundFX.playSelect();
                              setUploadFileRole(opt.id);
                            }}
                            aria-pressed={isSelected}
                            className={`text-left rounded-[8px] border px-3 py-2 transition-colors cursor-pointer ${
                              isSelected
                                ? opt.id === 'preview-only'
                                  ? 'bg-[#22d3ee]/14 border-[#22d3ee]/70 text-[#e0fbff]'
                                  : opt.id === 'download-only'
                                    ? 'bg-emerald-500/14 border-emerald-400/70 text-emerald-100'
                                    : 'bg-[#fe1e34]/14 border-[#fe1e34]/70 text-white'
                                : 'bg-[#14131a] border-white/10 hover:border-white/25 text-[#c7c4d4]'
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-xs font-semibold">
                              <Icon className="w-3.5 h-3.5 shrink-0" />
                              <span>{opt.label}</span>
                            </div>
                            <p className="text-[10px] text-[#9b98a6] mt-0.5 leading-snug">
                              {opt.hint}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Dual Multi-File Upload Actions */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={uploading3D}
                      onClick={() => driveModelInputRef.current?.click()}
                      className="h-11 px-4 rounded-[10px] bg-[#22d3ee]/15 hover:bg-[#22d3ee]/25 border border-[#22d3ee]/50 text-xs font-semibold text-[#e0fbff] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <HardDrive className="w-4 h-4 text-[#22d3ee] shrink-0" />
                      <span className="truncate">Google Drive (All Visitors &amp; Deploys)</span>
                    </button>

                    <button
                      type="button"
                      disabled={uploading3D || !isAdmin}
                      onClick={() => serverModelInputRef.current?.click()}
                      className="h-11 px-4 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/18 text-xs font-semibold text-[#fcfcfc] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <CloudUpload className="w-4 h-4 text-[#fe1e34] shrink-0" />
                      <span className="truncate">Quick Cloud CDN (≤10 MB · Permanent)</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-[#8e8b9b]">
                    Both upload options store 3D files permanently in the cloud for every visitor across Live &amp; Shared links (use Google Drive for files larger than 10 MB).
                  </p>

                  {uploading3D && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono text-[#c9c6d4]">
                        <span>{uploadStage}</span>
                        <span className="tabular-nums">{uploadProgress}%</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-black/60 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#fe1e34] to-[#22d3ee] transition-all duration-300"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Paste Existing Google Drive Link to Append a Version */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={driveLinkInput}
                      onChange={(e) => setDriveLinkInput(e.target.value)}
                      placeholder="Or paste existing Google Drive share URL or File ID to add as a file..."
                      className="flex-1 min-w-0 h-9 px-3 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] focus:border-[#22d3ee] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleApplyPastedDriveLink}
                      className="px-3.5 h-9 rounded-[8px] bg-[#1d1c24] hover:bg-[#292733] border border-[#353340] text-xs font-mono text-[#fcfcfc] whitespace-nowrap cursor-pointer"
                    >
                      + Add Drive File
                    </button>
                  </div>

                  {/* Attached Multi-File Versions Manager */}
                  {draftFiles.length > 0 && (() => {
                    const previewCount = draftFiles.filter(isFilePreviewEnabled).length;
                    const downloadCount = draftFiles.filter(isFileDownloadEnabled).length;
                    return (
                    <div
                      data-testid="crm-multi-files-list"
                      className="space-y-2 pt-2 border-t border-white/10"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#c9c6d4]">
                        <span className="inline-flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-[#22d3ee]" />
                          <span>Attached 3D Files &amp; Versions ({draftFiles.length})</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-2 text-[10px]">
                          <span className={previewCount > 0 ? 'text-[#22d3ee]' : 'text-amber-300'}>
                            {previewCount} preview
                          </span>
                          <span aria-hidden="true" className="text-white/25">·</span>
                          <span className={downloadCount > 0 ? 'text-emerald-300' : 'text-amber-300'}>
                            {downloadCount} download
                          </span>
                          {previewCount > 1 && (
                            <>
                              <span aria-hidden="true" className="text-white/25">·</span>
                              <span className="text-[#9b98a6]">
                                Preview popup + tabs active
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      {previewCount === 0 && (
                        <div className="flex items-center gap-2 rounded-[8px] bg-amber-500/10 border border-amber-400/35 px-2.5 py-1.5 text-[11px] text-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>
                            No file is enabled for Interactive Preview. Visitors will see the fallback studio mesh until you mark a file as Preview Only or Both.
                          </span>
                        </div>
                      )}

                      {downloadCount === 0 && (
                        <div className="flex items-center gap-2 rounded-[8px] bg-amber-500/10 border border-amber-400/35 px-2.5 py-1.5 text-[11px] text-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>
                            No file is enabled for Post-Payment Download. Buyers will not receive any downloadable files after paying until you mark a file as Download Only or Both.
                          </span>
                        </div>
                      )}

                      <div className="space-y-2">
                        {draftFiles.map((file, idx) => {
                          const isBrokenLocal =
                            Boolean(file.modelUrl?.startsWith('/api/products/local-model/')) &&
                            missingLocalUrls[file.modelUrl];
                          const fileUsage = getProductFileUsage(file);
                          return (
                          <div
                            key={file.id}
                            className={`rounded-[10px] bg-[#0c0c10] border p-3 space-y-2.5 ${
                              isBrokenLocal ? 'border-amber-400/55' : 'border-white/10'
                            }`}
                          >
                            {isBrokenLocal && (
                              <div className="flex items-center gap-2 rounded-[8px] bg-amber-500/12 border border-amber-400/35 px-2.5 py-1.5 text-[11px] text-amber-200">
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                <span>
                                  Temporary server file missing/expired ({file.fileName || '3D file'}). Remove this entry and re-upload via Quick Cloud CDN or Google Drive, then click Save.
                                </span>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                                <span className="px-1.5 py-0.5 rounded-[5px] bg-[#fe1e34]/20 text-[#ff8a96]">
                                  {idx === 0 ? 'PRIMARY' : `V${idx + 1}`}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold ${
                                    fileUsage === 'preview-only'
                                      ? 'bg-[#22d3ee]/16 text-[#6ce6ff]'
                                      : fileUsage === 'download-only'
                                        ? 'bg-emerald-500/16 text-emerald-300'
                                        : 'bg-white/10 text-[#e4e2ec]'
                                  }`}
                                >
                                  {fileUsage === 'preview-only'
                                    ? 'PREVIEW ONLY'
                                    : fileUsage === 'download-only'
                                      ? 'DOWNLOAD ONLY'
                                      : 'PREVIEW + DOWNLOAD'}
                                </span>
                                <span className="uppercase text-[#22d3ee]">.{file.format}</span>
                                {file.fileSizeBytes > 0 && (
                                  <span className="text-[#8e8b9b]">
                                    {formatFileSize(file.fileSizeBytes)}
                                  </span>
                                )}
                                {file.modelUrl?.startsWith('https://res.cloudinary.com/') && (
                                  <span className="px-1.5 py-0.5 rounded-[4px] bg-emerald-500/15 text-emerald-300 text-[10px]">
                                    Cloud CDN
                                  </span>
                                )}
                                {file.driveShareUrl && (
                                  <a
                                    href={file.driveShareUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#22d3ee] hover:underline inline-flex items-center gap-0.5"
                                  >
                                    <span>Drive</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {idx > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handlePromoteFilePrimary(file.id)}
                                    title="Move to top of list"
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-white/[0.05] hover:bg-white/[0.1] text-[10px] font-mono text-[#d4d2dc] cursor-pointer"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                    <span>Set Primary</span>
                                  </button>
                                )}
                                {file.driveFileId && workspaceToken ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmModal({
                                        kind: 'delete-drive-file',
                                        targetFileId: file.id,
                                        targetDriveFileId: file.driveFileId,
                                        title: 'Delete file from Google Drive?',
                                        description: `This will permanently delete "${file.fileName || file.driveFileId}" from your Google Drive account and remove it from this product.`,
                                        confirmLabel: 'Delete from Drive',
                                      })
                                    }
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-[#fe1e34]/12 hover:bg-[#fe1e34]/25 text-[10px] font-mono text-[#ff8a96] cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Delete Drive</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveFileFromDraft(file.id)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[6px] bg-white/[0.05] hover:bg-[#fe1e34]/20 text-[10px] font-mono text-[#ff8a96] cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Remove</span>
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Per-File Visibility / Role Toggle */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10px] font-mono text-[#8e8b9b] mr-1">
                                Visibility:
                              </span>
                              {(
                                [
                                  { id: 'both' as ProductFileUsage, label: 'Both', icon: Layers },
                                  {
                                    id: 'preview-only' as ProductFileUsage,
                                    label: 'Preview Only',
                                    icon: Eye,
                                  },
                                  {
                                    id: 'download-only' as ProductFileUsage,
                                    label: 'Download Only',
                                    icon: Download,
                                  },
                                ] as const
                              ).map((role) => {
                                const Icon = role.icon;
                                const active = fileUsage === role.id;
                                return (
                                  <button
                                    key={role.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => {
                                      soundFX.playSelect();
                                      handleUpdateFileItem(
                                        file.id,
                                        applyProductFileUsage(role.id)
                                      );
                                    }}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[6px] border text-[10px] font-mono transition-colors cursor-pointer ${
                                      active
                                        ? role.id === 'preview-only'
                                          ? 'bg-[#22d3ee]/18 border-[#22d3ee]/70 text-[#e0fbff]'
                                          : role.id === 'download-only'
                                            ? 'bg-emerald-500/18 border-emerald-400/70 text-emerald-200'
                                            : 'bg-[#fe1e34]/18 border-[#fe1e34]/70 text-white'
                                        : 'bg-[#14141a] border-white/10 hover:border-white/25 text-[#9b98a6]'
                                    }`}
                                  >
                                    <Icon className="w-3 h-3 shrink-0" />
                                    <span>{role.label}</span>
                                  </button>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="text"
                                value={file.label}
                                onChange={(e) =>
                                  handleUpdateFileItem(file.id, { label: e.target.value })
                                }
                                placeholder="Tab label (e.g. V1 · Render)"
                                aria-label={`Version ${idx + 1} label`}
                                className="h-8 px-2.5 rounded-[7px] bg-[#14141a] border border-white/10 focus:border-[#fe1e34] text-xs text-[#fcfcfc] focus:outline-none"
                              />
                              <input
                                type="text"
                                value={file.fileName}
                                onChange={(e) =>
                                  handleUpdateFileItem(file.id, { fileName: e.target.value })
                                }
                                placeholder="filename.3mf"
                                aria-label={`Version ${idx + 1} file name`}
                                className="h-8 px-2.5 rounded-[7px] bg-[#14141a] border border-white/10 focus:border-[#fe1e34] text-xs font-mono text-[#d4d2dc] focus:outline-none"
                              />
                              <select
                                value={file.format}
                                onChange={(e) =>
                                  handleUpdateFileItem(file.id, {
                                    format: e.target.value as ModelFormat3D,
                                  })
                                }
                                aria-label={`Version ${idx + 1} format`}
                                className="h-8 px-2.5 rounded-[7px] bg-[#14141a] border border-white/10 focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                              >
                                <option value="glb">.GLB (PBR)</option>
                                <option value="3mf">.3MF (Multi-Color Print)</option>
                                <option value="gltf">.GLTF</option>
                                <option value="stl">.STL (3D Print)</option>
                                <option value="obj">.OBJ</option>
                                <option value="fbx">.FBX</option>
                                <option value="zip">.ZIP Bundle</option>
                              </select>
                            </div>
                          </div>
                          );
                        })}
                      </div>
                    </div>
                    );
                  })()}

                  {/* Primary Format & Fallback Showcase Selector */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/8">
                    <div className="space-y-1">
                      <label htmlFor="crm-model-format" className="block text-[11px] text-[#9b98a6]">
                        Primary 3D Format
                      </label>
                      <select
                        id="crm-model-format"
                        value={draft.modelFormat}
                        onChange={(e) => {
                          const nextFmt = e.target.value as ModelFormat3D;
                          setDraft((prev) => {
                            if (!prev) return prev;
                            const list = getDraftFilesList(prev);
                            if (list.length > 0) {
                              const updated = list.map((f, i) =>
                                i === 0 ? { ...f, format: nextFmt } : f
                              );
                              return syncDraftPrimaryFromFiles(prev, updated);
                            }
                            return { ...prev, modelFormat: nextFmt };
                          });
                        }}
                        className="w-full h-9 px-2.5 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      >
                        <option value="glb">.GLB (Recommended PBR)</option>
                        <option value="3mf">.3MF (Multi-Color 3D Print)</option>
                        <option value="gltf">.GLTF</option>
                        <option value="stl">.STL (3D Print)</option>
                        <option value="obj">.OBJ</option>
                        <option value="fbx">.FBX</option>
                        <option value="zip">.ZIP Bundle</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="crm-model-filename" className="block text-[11px] text-[#9b98a6]">
                        Primary File Name
                      </label>
                      <input
                        id="crm-model-filename"
                        type="text"
                        value={draft.modelFileName}
                        onChange={(e) => {
                          const nextName = e.target.value;
                          setDraft((prev) => {
                            if (!prev) return prev;
                            const list = getDraftFilesList(prev);
                            if (list.length > 0) {
                              const updated = list.map((f, i) =>
                                i === 0 ? { ...f, fileName: nextName } : f
                              );
                              return syncDraftPrimaryFromFiles(prev, updated);
                            }
                            return { ...prev, modelFileName: nextName };
                          });
                        }}
                        placeholder="model.3mf"
                        className="w-full h-9 px-2.5 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="crm-fallback-preset" className="block text-[11px] text-[#9b98a6]">
                        Fallback Studio Mesh
                      </label>
                      <select
                        id="crm-fallback-preset"
                        value={draft.proceduralPreset}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            proceduralPreset: e.target.value as ProceduralModelPreset,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-[8px] bg-[#0b0b0e] border border-[#2a2832] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      >
                        <option value="mecha-helm">Tactical Helmet</option>
                        <option value="chrono-core">Tourbillon Core</option>
                        <option value="sentinel-bust">Collectible Bust</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* 5. Admin-Only 3D Stage Appearance (Exposure, Lighting, Color & Finish) */}
                <div
                  data-testid="crm-viewer-appearance-panel"
                  className="rounded-[12px] bg-[#151419] border border-[#2a2832] p-4 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-[#fcfcfc] flex flex-wrap items-center gap-1.5">
                        <Sun className="w-4 h-4 text-[#fe1e34]" />
                        <span>3D Stage Appearance (Admin Only)</span>
                        {hasUnsavedViewerSettings ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-[10px] font-mono uppercase tracking-wider text-amber-200">
                            Unsaved
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-mono uppercase tracking-wider text-emerald-200">
                            <Check className="w-2.5 h-2.5" />
                            <span>Saved</span>
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#9b98a6] mt-0.5">
                        Dial in exposure, lighting, reflections, background, color, and finish. Click Save Stage to apply to every visitor automatically.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSaveStageSettings}
                        disabled={isSavingStage || isSaving || !isAdmin}
                        data-testid="crm-save-stage-btn"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] bg-[#fe1e34] hover:bg-[#e1192d] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[11px] font-semibold transition-colors cursor-pointer"
                      >
                        <Save className="w-3 h-3" />
                        <span>{isSavingStage ? 'Saving...' : 'Save Stage'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={resetViewerSettings}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] bg-white/[0.04] hover:bg-white/[0.09] border border-white/12 text-[11px] font-mono text-[#c9c7d1] hover:text-white transition-colors cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowLiveStagePreview((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[7px] bg-[#1d1c24] hover:bg-[#292733] border border-[#353340] text-[11px] font-mono text-[#fcfcfc] transition-colors cursor-pointer"
                      >
                        {showLiveStagePreview ? (
                          <>
                            <EyeOff className="w-3 h-3 text-[#9b98a6]" />
                            <span>Hide Preview</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3 text-[#22d3ee]" />
                            <span>Show Preview</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {stageSaveFeedback && (
                    <div
                      role={stageSaveFeedback.type === 'error' ? 'alert' : 'status'}
                      className={`rounded-[8px] px-3 py-2 border text-[11px] font-mono flex items-center justify-between gap-2 ${
                        stageSaveFeedback.type === 'success'
                          ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                          : 'bg-red-950/40 border-[#fe1e34]/50 text-red-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5">
                        {stageSaveFeedback.type === 'success' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-[#fe1e34] shrink-0" />
                        )}
                        <span>{stageSaveFeedback.text}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setStageSaveFeedback(null)}
                        className="text-current opacity-70 hover:opacity-100 cursor-pointer"
                        aria-label="Dismiss stage save message"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div
                    className={
                      showLiveStagePreview
                        ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-4 items-start'
                        : 'space-y-4'
                    }
                  >
                    {showLiveStagePreview && (
                      <div className="rounded-[12px] overflow-hidden border border-white/12 h-[380px] sm:h-[440px]">
                        <Interactive3DModelViewer
                          modelUrl={draftPreviewUrl}
                          fallbackDriveProxyUrl={draftPreviewFallbackUrl}
                          modelFormat={activeDraftPreviewFile?.format || draft.modelFormat}
                          proceduralPreset={
                            activeDraftPreviewFile?.proceduralPreset || draft.proceduralPreset
                          }
                          productName={draft.name || 'Draft 3D Model'}
                          activeFileLabel={activeDraftPreviewFile?.label || draft.name || 'Preview'}
                          versions={draftPreviewFiles}
                          activeVersionId={activeDraftPreviewFile?.id}
                          viewerSettings={draftViewerSettings}
                          onSelectVersion={(id) => setPreviewVersionId(id)}
                          className="h-full min-h-[380px]"
                        />
                      </div>
                    )}

                    <div className="space-y-4 rounded-[10px] bg-[#0e0d12] border border-white/10 p-3.5">
                      {/* Lighting Presets */}
                      <div className="space-y-1.5">
                        <span className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[#9b98a6]">
                          Lighting Preset
                        </span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {VALID_LIGHTING_PRESETS.map((presetId) => {
                            const active = draftViewerSettings.lightingPreset === presetId;
                            return (
                              <button
                                key={presetId}
                                type="button"
                                aria-pressed={active}
                                onClick={() => applyViewerPreset(presetId)}
                                className={`px-2.5 py-1.5 rounded-[7px] text-[11px] font-medium border transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#fe1e34]/18 border-[#fe1e34] text-white'
                                    : 'bg-[#16151c] border-white/10 hover:border-white/25 text-[#c7c4d4]'
                                }`}
                              >
                                {LIGHTING_PRESET_CONFIGS[presetId].label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Exposure & Light Intensity Sliders */}
                      <div className="space-y-2.5 pt-2 border-t border-white/8">
                        {(
                          [
                            {
                              id: 'crm-viewer-exposure',
                              label: 'Exposure',
                              key: 'exposure' as const,
                              min: VIEWER_LIMITS.EXPOSURE_MIN,
                              max: VIEWER_LIMITS.EXPOSURE_MAX,
                              step: 0.01,
                              unit: '',
                              decimals: 2,
                            },
                            {
                              id: 'crm-viewer-key',
                              label: 'Key Light',
                              key: 'keyIntensity' as const,
                              min: VIEWER_LIMITS.KEY_MIN,
                              max: VIEWER_LIMITS.KEY_MAX,
                              step: 0.01,
                              unit: '',
                              decimals: 2,
                            },
                            {
                              id: 'crm-viewer-light-angle',
                              label: 'Light Angle',
                              key: 'keyLightAzimuth' as const,
                              min: VIEWER_LIMITS.AZIMUTH_MIN,
                              max: VIEWER_LIMITS.AZIMUTH_MAX,
                              step: 1,
                              unit: '°',
                              decimals: 0,
                            },
                            {
                              id: 'crm-viewer-light-height',
                              label: 'Light Height',
                              key: 'keyLightElevation' as const,
                              min: VIEWER_LIMITS.ELEVATION_MIN,
                              max: VIEWER_LIMITS.ELEVATION_MAX,
                              step: 1,
                              unit: '°',
                              decimals: 0,
                            },
                            {
                              id: 'crm-viewer-ambient',
                              label: 'Ambient Fill',
                              key: 'ambientIntensity' as const,
                              min: VIEWER_LIMITS.AMBIENT_MIN,
                              max: VIEWER_LIMITS.AMBIENT_MAX,
                              step: 0.01,
                              unit: '',
                              decimals: 2,
                            },
                            {
                              id: 'crm-viewer-rim',
                              label: 'Rim Light',
                              key: 'rimIntensity' as const,
                              min: VIEWER_LIMITS.RIM_MIN,
                              max: VIEWER_LIMITS.RIM_MAX,
                              step: 0.01,
                              unit: '',
                              decimals: 2,
                            },
                            {
                              id: 'crm-viewer-env',
                              label: 'Reflections (Env)',
                              key: 'envIntensity' as const,
                              min: VIEWER_LIMITS.ENV_MIN,
                              max: VIEWER_LIMITS.ENV_MAX,
                              step: 0.01,
                              unit: '',
                              decimals: 2,
                            },
                          ] as const
                        ).map((ctrl) => {
                          const rawVal =
                            draftViewerSettings[ctrl.key] ??
                            (ctrl.key === 'keyLightAzimuth'
                              ? 47
                              : ctrl.key === 'keyLightElevation'
                                ? 45
                                : 0);
                          return (
                            <div key={ctrl.key} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <label htmlFor={ctrl.id} className="text-[#c9c6d4]">
                                  {ctrl.label}
                                </label>
                                <span className="font-mono tabular-nums text-[#22d3ee]">
                                  {rawVal.toFixed(ctrl.decimals)}
                                  {ctrl.unit}
                                </span>
                              </div>
                              <input
                                id={ctrl.id}
                                type="range"
                                min={ctrl.min}
                                max={ctrl.max}
                                step={ctrl.step}
                                value={rawVal}
                                onChange={(e) =>
                                  updateViewerSettings({ [ctrl.key]: Number(e.target.value) })
                                }
                                className="w-full h-1.5 rounded-full accent-[#fe1e34] bg-[#22212a] cursor-pointer"
                              />
                            </div>
                          );
                        })}
                      </div>

                      {/* Default Model Orientation / Rotation */}
                      <div className="space-y-2.5 pt-2 border-t border-white/8">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-[0.14em] text-[#9b98a6]">
                            <RotateCw className="w-3 h-3 text-[#fe1e34]" />
                            <span>Default Rotation</span>
                          </span>
                          {(draftViewerSettings.modelRotationX ||
                            draftViewerSettings.modelRotationY ||
                            draftViewerSettings.modelRotationZ) ? (
                            <button
                              type="button"
                              onClick={() =>
                                updateViewerSettings({
                                  modelRotationX: 0,
                                  modelRotationY: 0,
                                  modelRotationZ: 0,
                                })
                              }
                              className="text-[10px] font-mono text-[#9b98a6] hover:text-white underline cursor-pointer"
                            >
                              Reset 0°
                            </button>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          <button
                            type="button"
                            title="Stand Z-up models upright (X -90°)"
                            onClick={() => {
                              soundFX.playSelect();
                              updateViewerSettings({ modelRotationX: -90 });
                            }}
                            className={`px-1.5 py-1.5 rounded-[7px] text-[10px] font-mono border transition-colors cursor-pointer ${
                              (draftViewerSettings.modelRotationX ?? 0) === -90
                                ? 'bg-[#fe1e34]/18 border-[#fe1e34] text-white'
                                : 'bg-[#16151c] border-white/10 hover:border-white/25 text-[#c7c4d4]'
                            }`}
                          >
                            X −90°
                          </button>
                          <button
                            type="button"
                            title="Rotate horizontally +90°"
                            onClick={() => {
                              soundFX.playSelect();
                              const cur = draftViewerSettings.modelRotationY ?? 0;
                              const raw = ((((cur + 90) + 180) % 360) + 360) % 360 - 180;
                              updateViewerSettings({ modelRotationY: raw === -180 ? 180 : raw });
                            }}
                            className="px-1.5 py-1.5 rounded-[7px] text-[10px] font-mono bg-[#16151c] border border-white/10 hover:border-white/25 text-[#c7c4d4] transition-colors cursor-pointer"
                          >
                            Y +90°
                          </button>
                          <button
                            type="button"
                            title="Flip front / back 180°"
                            onClick={() => {
                              soundFX.playSelect();
                              const cur = draftViewerSettings.modelRotationY ?? 0;
                              const next = cur > 0 ? cur - 180 : cur + 180;
                              updateViewerSettings({ modelRotationY: next });
                            }}
                            className="px-1.5 py-1.5 rounded-[7px] text-[10px] font-mono bg-[#16151c] border border-white/10 hover:border-white/25 text-[#c7c4d4] transition-colors cursor-pointer"
                          >
                            Flip 180°
                          </button>
                          <button
                            type="button"
                            title="Reset rotation to 0°"
                            onClick={() => {
                              soundFX.playSelect();
                              updateViewerSettings({
                                modelRotationX: 0,
                                modelRotationY: 0,
                                modelRotationZ: 0,
                              });
                            }}
                            className="px-1.5 py-1.5 rounded-[7px] text-[10px] font-mono bg-[#16151c] border border-white/10 hover:border-white/25 text-[#c7c4d4] transition-colors cursor-pointer"
                          >
                            0°
                          </button>
                        </div>

                        {(
                          [
                            {
                              id: 'crm-viewer-rot-x',
                              label: 'Rotate X (Tilt / Upright)',
                              key: 'modelRotationX' as const,
                            },
                            {
                              id: 'crm-viewer-rot-y',
                              label: 'Rotate Y (Turn / Face Front)',
                              key: 'modelRotationY' as const,
                            },
                            {
                              id: 'crm-viewer-rot-z',
                              label: 'Rotate Z (Roll / Level)',
                              key: 'modelRotationZ' as const,
                            },
                          ] as const
                        ).map((axis) => {
                          const val = draftViewerSettings[axis.key] ?? 0;
                          return (
                            <div key={axis.key} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px]">
                                <label htmlFor={axis.id} className="text-[#c9c6d4]">
                                  {axis.label}
                                </label>
                                <span className="font-mono tabular-nums text-[#22d3ee]">
                                  {val}°
                                </span>
                              </div>
                              <input
                                id={axis.id}
                                type="range"
                                min={VIEWER_LIMITS.ROTATION_MIN}
                                max={VIEWER_LIMITS.ROTATION_MAX}
                                step={1}
                                value={val}
                                onChange={(e) =>
                                  updateViewerSettings({ [axis.key]: Number(e.target.value) })
                                }
                                className="w-full h-1.5 rounded-full accent-[#fe1e34] bg-[#22212a] cursor-pointer"
                              />
                            </div>
                          );
                        })}
                      </div>

                      {/* Model Color Override */}
                      <div className="space-y-1.5 pt-2 border-t border-white/8">
                        <div className="flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-[0.14em] text-[#9b98a6]">
                            <Palette className="w-3 h-3 text-[#fe1e34]" />
                            <span>Model Color</span>
                          </span>
                          <span className="font-mono text-[10px] text-[#8e8b9b]">
                            {draftViewerSettings.modelColor || 'Original'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ADMIN_MODEL_COLOR_SWATCHES.map((sw) => {
                            const active = draftViewerSettings.modelColor === sw.hex;
                            return (
                              <button
                                key={sw.id}
                                type="button"
                                title={sw.label}
                                aria-label={`Model color ${sw.label}`}
                                onClick={() => {
                                  soundFX.playSelect();
                                  updateViewerSettings({ modelColor: sw.hex });
                                }}
                                className={`w-6 h-6 rounded-full border-2 transition-transform cursor-pointer ${
                                  active
                                    ? 'border-[#fe1e34] scale-110'
                                    : 'border-white/25 hover:border-white/60'
                                }`}
                                style={{
                                  background: sw.hex
                                    ? sw.hex
                                    : 'conic-gradient(#fe1e34, #f59e0b, #22d3ee, #fe1e34)',
                                }}
                              />
                            );
                          })}
                          <label
                            title="Custom model color"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-[#16151c] border border-white/15 text-[10px] font-mono text-[#c9c6d4] cursor-pointer"
                          >
                            <input
                              type="color"
                              aria-label="Custom model color"
                              value={draftViewerSettings.modelColor || '#8a8f99'}
                              onChange={(e) => updateViewerSettings({ modelColor: e.target.value })}
                              className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer"
                            />
                            <span>Pick</span>
                          </label>
                        </div>
                      </div>

                      {/* Surface Finish: Roughness & Metalness */}
                      <div className="space-y-2.5 pt-2 border-t border-white/8">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <label htmlFor="crm-viewer-roughness" className="text-[#c9c6d4]">
                              Roughness
                            </label>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono tabular-nums text-[#22d3ee]">
                                {draftViewerSettings.roughness === null
                                  ? 'Orig'
                                  : draftViewerSettings.roughness.toFixed(2)}
                              </span>
                              {draftViewerSettings.roughness !== null && (
                                <button
                                  type="button"
                                  onClick={() => updateViewerSettings({ roughness: null })}
                                  className="text-[10px] font-mono text-[#9b98a6] hover:text-white underline cursor-pointer"
                                >
                                  Orig
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            id="crm-viewer-roughness"
                            type="range"
                            min={VIEWER_LIMITS.ROUGHNESS_MIN}
                            max={VIEWER_LIMITS.ROUGHNESS_MAX}
                            step={0.05}
                            value={draftViewerSettings.roughness ?? 0.65}
                            onChange={(e) =>
                              updateViewerSettings({ roughness: Number(e.target.value) })
                            }
                            className="w-full h-1.5 rounded-full accent-[#fe1e34] bg-[#22212a] cursor-pointer"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <label htmlFor="crm-viewer-metalness" className="text-[#c9c6d4]">
                              Metalness
                            </label>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono tabular-nums text-[#22d3ee]">
                                {draftViewerSettings.metalness === null
                                  ? 'Orig'
                                  : draftViewerSettings.metalness.toFixed(2)}
                              </span>
                              {draftViewerSettings.metalness !== null && (
                                <button
                                  type="button"
                                  onClick={() => updateViewerSettings({ metalness: null })}
                                  className="text-[10px] font-mono text-[#9b98a6] hover:text-white underline cursor-pointer"
                                >
                                  Orig
                                </button>
                              )}
                            </div>
                          </div>
                          <input
                            id="crm-viewer-metalness"
                            type="range"
                            min={VIEWER_LIMITS.METALNESS_MIN}
                            max={VIEWER_LIMITS.METALNESS_MAX}
                            step={0.05}
                            value={draftViewerSettings.metalness ?? 0.1}
                            onChange={(e) =>
                              updateViewerSettings({ metalness: Number(e.target.value) })
                            }
                            className="w-full h-1.5 rounded-full accent-[#fe1e34] bg-[#22212a] cursor-pointer"
                          />
                        </div>
                      </div>

                      {/* Stage Background Color */}
                      <div className="space-y-1.5 pt-2 border-t border-white/8">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#9b98a6]">
                            Background
                          </span>
                          <span className="font-mono text-[10px] text-[#8e8b9b]">
                            {draftViewerSettings.backgroundColor || 'Preset'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ADMIN_BG_SWATCHES.map((bg) => {
                            const active = draftViewerSettings.backgroundColor === bg.hex;
                            const displayBg =
                              bg.hex || LIGHTING_PRESET_CONFIGS[draftViewerSettings.lightingPreset].bgHex;
                            return (
                              <button
                                key={bg.id}
                                type="button"
                                title={bg.label}
                                aria-label={`Background ${bg.label}`}
                                onClick={() => {
                                  soundFX.playSelect();
                                  updateViewerSettings({ backgroundColor: bg.hex });
                                }}
                                className={`h-6 px-2 rounded-[6px] border text-[10px] font-mono transition-colors cursor-pointer ${
                                  active
                                    ? 'border-[#fe1e34] text-white'
                                    : 'border-white/15 text-[#c7c4d4] hover:border-white/40'
                                }`}
                                style={{ backgroundColor: displayBg }}
                              >
                                {bg.id === 'preset' ? 'Auto' : ''}
                              </button>
                            );
                          })}
                          <label
                            title="Custom background color"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] bg-[#16151c] border border-white/15 text-[10px] font-mono text-[#c9c6d4] cursor-pointer"
                          >
                            <input
                              type="color"
                              aria-label="Custom background color"
                              value={
                                draftViewerSettings.backgroundColor ||
                                LIGHTING_PRESET_CONFIGS[draftViewerSettings.lightingPreset].bgHex
                              }
                              onChange={(e) =>
                                updateViewerSettings({ backgroundColor: e.target.value })
                              }
                              className="w-4 h-4 rounded border-0 bg-transparent cursor-pointer"
                            />
                            <span>Pick</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 6. Visibility, Save & Delete Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#242324]">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, isPublished: !draft.isPublished })}
                      className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] border text-xs font-mono transition-colors cursor-pointer ${
                        draft.isPublished
                          ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#19181b] border-[#323038] text-[#9e9b9b]'
                      }`}
                    >
                      {draft.isPublished ? (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          <span>Published (Client Link Active)</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>Draft (Hidden from Clients)</span>
                        </>
                      )}
                    </button>

                    {!isCreating && !draft.isStarterDemo && isAdmin && (
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmModal({
                            kind: 'delete-product',
                            title: `Delete "${draft.name}"?`,
                            description: `This removes the product page /#product/${draft.slug} from Firestore. Clients will no longer be able to view or purchase via this link.`,
                            confirmLabel: 'Delete Product',
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#fe1e34]/10 hover:bg-[#fe1e34]/20 border border-[#fe1e34]/35 text-xs font-mono text-[#ff8593] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isSaving || !isAdmin}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#e1192d] text-white text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'Saving...' : 'Save & Publish Link'}</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </section>

      {/* Explicit Confirmation Dialog for Destructive Actions (Workspace API + Firestore) */}
      {confirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-action-title"
          className="fixed inset-0 z-[120] bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-[16px] bg-[#141318] border border-white/18 p-6 space-y-4 shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[#fe1e34]/15 border border-[#fe1e34]/40 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4 text-[#fe1e34]" />
                </div>
                <h3 id="confirm-action-title" className="font-display text-base font-bold text-white">
                  {confirmModal.title}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close confirmation dialog"
                onClick={() => setConfirmModal(null)}
                className="text-[#9e9b9b] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#c7c4d4] leading-relaxed">{confirmModal.description}</p>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-[8px] bg-[#1e1d24] hover:bg-[#292732] text-xs font-medium text-[#d4d2dc] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeConfirmedAction}
                className="px-4 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#e1192d] text-xs font-semibold text-white cursor-pointer"
              >
                {confirmModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
