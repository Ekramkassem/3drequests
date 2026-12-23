import type {
  LightingPresetId,
  ModelFormat3D,
  ProceduralModelPreset,
  ProductAnalyticsSummary,
  ProductBuyerActivity,
  ProductCountryStat,
  ProductDownloadRecord,
  ProductFileAsset,
  ProductFileUsage,
  ProductOrderReceipt,
  ProductPricingBreakdown,
  ProductTaxMode,
  ProductViewerSettings,
  ProductViewRecord,
  StudioProduct3D,
} from '../types.ts';

export const PRODUCT_LIMITS = {
  ID_MAX: 80,
  SLUG_MAX: 80,
  NAME_MAX: 140,
  DESC_MAX: 2500,
  URL_MAX: 260000,
  DRIVE_ID_MAX: 128,
  FILE_NAME_MAX: 180,
  FILE_LABEL_MAX: 80,
  FILES_MAX: 15,
  PRICE_MAX: 100000,
  TAX_PERCENT_MAX: 60,
  TAX_FIXED_MAX: 50000,
} as const;

export const VIEWER_LIMITS = {
  EXPOSURE_MIN: 0.2,
  EXPOSURE_MAX: 2.0,
  KEY_MIN: 0.0,
  KEY_MAX: 4.0,
  AZIMUTH_MIN: 0,
  AZIMUTH_MAX: 360,
  ELEVATION_MIN: 5,
  ELEVATION_MAX: 85,
  AMBIENT_MIN: 0.0,
  AMBIENT_MAX: 2.5,
  RIM_MIN: 0.0,
  RIM_MAX: 4.0,
  ENV_MIN: 0.0,
  ENV_MAX: 2.0,
  ROUGHNESS_MIN: 0.05,
  ROUGHNESS_MAX: 1.0,
  METALNESS_MIN: 0.0,
  METALNESS_MAX: 1.0,
  ROTATION_MIN: -180,
  ROTATION_MAX: 180,
} as const;

export interface LightingPresetConfig {
  label: string;
  bgHex: string;
  keyColor: string;
  keyIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  rimColor: string;
  rimIntensity: number;
  envIntensity: number;
  exposure: number;
}

export const LIGHTING_PRESET_CONFIGS: Record<LightingPresetId, LightingPresetConfig> = {
  studio: {
    label: 'Studio',
    bgHex: '#0c0d10',
    keyColor: '#fff4e6',
    keyIntensity: 2.1,
    hemiSky: '#a8c6ff',
    hemiGround: '#111216',
    hemiIntensity: 0.42,
    rimColor: '#56c2ff',
    rimIntensity: 1.05,
    envIntensity: 0.45,
    exposure: 0.9,
  },
  warm: {
    label: 'Warm Gallery',
    bgHex: '#13100e',
    keyColor: '#ffd9b3',
    keyIntensity: 2.25,
    hemiSky: '#ffe7cc',
    hemiGround: '#1b120e',
    hemiIntensity: 0.38,
    rimColor: '#fe4a55',
    rimIntensity: 1.0,
    envIntensity: 0.42,
    exposure: 0.92,
  },
  dramatic: {
    label: 'Dramatic Rim',
    bgHex: '#07080b',
    keyColor: '#e8efff',
    keyIntensity: 1.95,
    hemiSky: '#43557a',
    hemiGround: '#08090c',
    hemiIntensity: 0.22,
    rimColor: '#fe1e34',
    rimIntensity: 1.85,
    envIntensity: 0.28,
    exposure: 0.88,
  },
  'high-key': {
    label: 'Bright Clay',
    bgHex: '#20232a',
    keyColor: '#ffffff',
    keyIntensity: 1.9,
    hemiSky: '#dce6f5',
    hemiGround: '#30343c',
    hemiIntensity: 0.65,
    rimColor: '#b8d4ff',
    rimIntensity: 0.8,
    envIntensity: 0.55,
    exposure: 0.95,
  },
};

export const VALID_LIGHTING_PRESETS: LightingPresetId[] = [
  'studio',
  'warm',
  'dramatic',
  'high-key',
];

export const DEFAULT_PRODUCT_VIEWER_SETTINGS: ProductViewerSettings = {
  lightingPreset: 'studio',
  exposure: LIGHTING_PRESET_CONFIGS.studio.exposure,
  keyIntensity: LIGHTING_PRESET_CONFIGS.studio.keyIntensity,
  keyLightAzimuth: 47,
  keyLightElevation: 45,
  ambientIntensity: LIGHTING_PRESET_CONFIGS.studio.hemiIntensity,
  rimIntensity: LIGHTING_PRESET_CONFIGS.studio.rimIntensity,
  envIntensity: LIGHTING_PRESET_CONFIGS.studio.envIntensity,
  modelColor: '',
  backgroundColor: '',
  roughness: null,
  metalness: null,
  modelRotationX: 0,
  modelRotationY: 0,
  modelRotationZ: 0,
};

function clampRounded(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(max, Math.max(min, num));
  return Math.round(clamped * 100) / 100;
}

export function sanitizeHexColor(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : '';
}

export function applyLightingPresetToSettings(
  presetId: LightingPresetId,
  current?: Partial<ProductViewerSettings>
): ProductViewerSettings {
  const validPreset: LightingPresetId = VALID_LIGHTING_PRESETS.includes(presetId)
    ? presetId
    : 'studio';
  const cfg = LIGHTING_PRESET_CONFIGS[validPreset];
  return {
    lightingPreset: validPreset,
    exposure: cfg.exposure,
    keyIntensity: cfg.keyIntensity,
    keyLightAzimuth: Math.round(
      clampRounded(
        current?.keyLightAzimuth,
        VIEWER_LIMITS.AZIMUTH_MIN,
        VIEWER_LIMITS.AZIMUTH_MAX,
        DEFAULT_PRODUCT_VIEWER_SETTINGS.keyLightAzimuth ?? 47
      )
    ),
    keyLightElevation: Math.round(
      clampRounded(
        current?.keyLightElevation,
        VIEWER_LIMITS.ELEVATION_MIN,
        VIEWER_LIMITS.ELEVATION_MAX,
        DEFAULT_PRODUCT_VIEWER_SETTINGS.keyLightElevation ?? 45
      )
    ),
    ambientIntensity: cfg.hemiIntensity,
    rimIntensity: cfg.rimIntensity,
    envIntensity: cfg.envIntensity,
    modelColor: sanitizeHexColor(current?.modelColor),
    backgroundColor: '',
    roughness:
      current?.roughness === null || current?.roughness === undefined
        ? null
        : clampRounded(
            current.roughness,
            VIEWER_LIMITS.ROUGHNESS_MIN,
            VIEWER_LIMITS.ROUGHNESS_MAX,
            0.55
          ),
    metalness:
      current?.metalness === null || current?.metalness === undefined
        ? null
        : clampRounded(
            current.metalness,
            VIEWER_LIMITS.METALNESS_MIN,
            VIEWER_LIMITS.METALNESS_MAX,
            0.15
          ),
    modelRotationX: Math.round(
      clampRounded(
        current?.modelRotationX,
        VIEWER_LIMITS.ROTATION_MIN,
        VIEWER_LIMITS.ROTATION_MAX,
        0
      )
    ),
    modelRotationY: Math.round(
      clampRounded(
        current?.modelRotationY,
        VIEWER_LIMITS.ROTATION_MIN,
        VIEWER_LIMITS.ROTATION_MAX,
        0
      )
    ),
    modelRotationZ: Math.round(
      clampRounded(
        current?.modelRotationZ,
        VIEWER_LIMITS.ROTATION_MIN,
        VIEWER_LIMITS.ROTATION_MAX,
        0
      )
    ),
  };
}

export function sanitizeProductViewerSettings(raw: unknown): ProductViewerSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PRODUCT_VIEWER_SETTINGS };
  }
  const rec = raw as Record<string, unknown>;
  const rawPreset = String(rec.lightingPreset || 'studio') as LightingPresetId;
  const lightingPreset: LightingPresetId = VALID_LIGHTING_PRESETS.includes(rawPreset)
    ? rawPreset
    : 'studio';
  const cfg = LIGHTING_PRESET_CONFIGS[lightingPreset];

  const roughness =
    rec.roughness === null || rec.roughness === undefined || rec.roughness === ''
      ? null
      : clampRounded(
          rec.roughness,
          VIEWER_LIMITS.ROUGHNESS_MIN,
          VIEWER_LIMITS.ROUGHNESS_MAX,
          0.55
        );
  const metalness =
    rec.metalness === null || rec.metalness === undefined || rec.metalness === ''
      ? null
      : clampRounded(
          rec.metalness,
          VIEWER_LIMITS.METALNESS_MIN,
          VIEWER_LIMITS.METALNESS_MAX,
          0.15
        );

  return {
    lightingPreset,
    exposure: clampRounded(
      rec.exposure,
      VIEWER_LIMITS.EXPOSURE_MIN,
      VIEWER_LIMITS.EXPOSURE_MAX,
      cfg.exposure
    ),
    keyIntensity: clampRounded(
      rec.keyIntensity,
      VIEWER_LIMITS.KEY_MIN,
      VIEWER_LIMITS.KEY_MAX,
      cfg.keyIntensity
    ),
    keyLightAzimuth: Math.round(
      clampRounded(
        rec.keyLightAzimuth,
        VIEWER_LIMITS.AZIMUTH_MIN,
        VIEWER_LIMITS.AZIMUTH_MAX,
        DEFAULT_PRODUCT_VIEWER_SETTINGS.keyLightAzimuth ?? 47
      )
    ),
    keyLightElevation: Math.round(
      clampRounded(
        rec.keyLightElevation,
        VIEWER_LIMITS.ELEVATION_MIN,
        VIEWER_LIMITS.ELEVATION_MAX,
        DEFAULT_PRODUCT_VIEWER_SETTINGS.keyLightElevation ?? 45
      )
    ),
    ambientIntensity: clampRounded(
      rec.ambientIntensity,
      VIEWER_LIMITS.AMBIENT_MIN,
      VIEWER_LIMITS.AMBIENT_MAX,
      cfg.hemiIntensity
    ),
    rimIntensity: clampRounded(
      rec.rimIntensity,
      VIEWER_LIMITS.RIM_MIN,
      VIEWER_LIMITS.RIM_MAX,
      cfg.rimIntensity
    ),
    envIntensity: clampRounded(
      rec.envIntensity,
      VIEWER_LIMITS.ENV_MIN,
      VIEWER_LIMITS.ENV_MAX,
      cfg.envIntensity
    ),
    modelColor: sanitizeHexColor(rec.modelColor),
    backgroundColor: sanitizeHexColor(rec.backgroundColor),
    roughness,
    metalness,
    modelRotationX: Math.round(
      clampRounded(
        rec.modelRotationX,
        VIEWER_LIMITS.ROTATION_MIN,
        VIEWER_LIMITS.ROTATION_MAX,
        0
      )
    ),
    modelRotationY: Math.round(
      clampRounded(
        rec.modelRotationY,
        VIEWER_LIMITS.ROTATION_MIN,
        VIEWER_LIMITS.ROTATION_MAX,
        0
      )
    ),
    modelRotationZ: Math.round(
      clampRounded(
        rec.modelRotationZ,
        VIEWER_LIMITS.ROTATION_MIN,
        VIEWER_LIMITS.ROTATION_MAX,
        0
      )
    ),
  };
}

export function resolveProductViewerSettings(
  product?: Pick<StudioProduct3D, 'viewerSettings'> | null
): ProductViewerSettings {
  return sanitizeProductViewerSettings(product?.viewerSettings);
}

export const ALLOWED_3D_EXTENSIONS = [
  'glb',
  'gltf',
  'obj',
  'stl',
  'fbx',
  '3mf',
  'zip',
] as const;

export const SECRET_TEST_BYPASS_EMAIL = 'yosiffathy2012@gmail.com';

export function isSecretTestBypassEmail(email: string): boolean {
  return (email || '').trim().toLowerCase() === SECRET_TEST_BYPASS_EMAIL;
}

export function slugifyProductSlug(input: string, fallback = '3d-asset'): string {
  const cleaned = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, PRODUCT_LIMITS.SLUG_MAX);
  return cleaned || fallback;
}

export function isValidProductSlug(slug: string): boolean {
  return (
    typeof slug === 'string' &&
    slug.length >= 2 &&
    slug.length <= PRODUCT_LIMITS.SLUG_MAX &&
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
  );
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateProductPricing(
  priceUsd: number,
  taxMode: ProductTaxMode,
  taxValue: number
): ProductPricingBreakdown {
  const safePrice = roundCurrency(
    Math.min(PRODUCT_LIMITS.PRICE_MAX, Math.max(0, Number(priceUsd) || 0))
  );
  const rawTax = Math.max(0, Number(taxValue) || 0);

  let taxAmountUsd = 0;
  let effectiveTaxPercent = 0;

  if (taxMode === 'percent') {
    const clampedPct = Math.min(PRODUCT_LIMITS.TAX_PERCENT_MAX, rawTax);
    effectiveTaxPercent = roundCurrency(clampedPct);
    taxAmountUsd = roundCurrency((safePrice * clampedPct) / 100);
  } else {
    taxAmountUsd = roundCurrency(Math.min(PRODUCT_LIMITS.TAX_FIXED_MAX, rawTax));
    effectiveTaxPercent =
      safePrice > 0 ? roundCurrency((taxAmountUsd / safePrice) * 100) : 0;
  }

  const totalUsd = roundCurrency(safePrice + taxAmountUsd);
  return {
    subtotalUsd: safePrice,
    taxMode,
    taxValue: taxMode === 'percent' ? effectiveTaxPercent : taxAmountUsd,
    taxAmountUsd,
    effectiveTaxPercent,
    totalUsd,
  };
}

export function extractGoogleDriveFileId(input: string): string | null {
  const trimmed = (input || '').trim();
  if (!trimmed) return null;

  // Raw Drive file ID (18-100 url-safe chars, no slashes or spaces)
  if (/^[a-zA-Z0-9_-]{18,100}$/.test(trimmed)) {
    return trimmed;
  }

  const patterns = [
    /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,120})/i,
    /drive\.google\.com\/open\?(?:[^#]*&)?id=([a-zA-Z0-9_-]{10,120})/i,
    /drive\.google\.com\/uc\?(?:[^#]*&)?id=([a-zA-Z0-9_-]{10,120})/i,
    /drive\.usercontent\.google\.com\/download\?(?:[^#]*&)?id=([a-zA-Z0-9_-]{10,120})/i,
  ];

  for (const regex of patterns) {
    const match = trimmed.match(regex);
    if (match?.[1]) return match[1];
  }

  return null;
}

export function buildGoogleDriveLinks(fileId: string): {
  shareUrl: string;
  directDownloadUrl: string;
  previewProxyUrl: string;
} {
  const cleanId = encodeURIComponent(fileId.trim());
  return {
    shareUrl: `https://drive.google.com/file/d/${cleanId}/view?usp=sharing`,
    directDownloadUrl: `https://drive.google.com/uc?export=download&id=${cleanId}`,
    previewProxyUrl: `/api/products/drive-proxy/${cleanId}`,
  };
}

export function detect3DModelFormat(fileNameOrUrl: string): ModelFormat3D {
  const cleaned = (fileNameOrUrl || '').split('?')[0].split('#')[0].toLowerCase();
  if (cleaned.endsWith('.glb')) return 'glb';
  if (cleaned.endsWith('.gltf')) return 'gltf';
  if (cleaned.endsWith('.obj')) return 'obj';
  if (cleaned.endsWith('.stl')) return 'stl';
  if (cleaned.endsWith('.fbx')) return 'fbx';
  if (cleaned.endsWith('.3mf')) return '3mf';
  if (cleaned.endsWith('.zip')) return 'zip';
  return 'glb';
}

export function deriveVersionLabelFromFileName(
  fileName: string,
  fallbackIndex = 1
): string {
  const base = (fileName || '')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return `Version ${fallbackIndex}`;
  return base
    .split(' ')
    .map((word) => (word ? word[0].toUpperCase() + word.slice(1) : ''))
    .join(' ')
    .slice(0, PRODUCT_LIMITS.FILE_LABEL_MAX);
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildProductShareUrl(slug: string, origin?: string): string {
  const base =
    origin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://3drequests.com');
  return `${base.replace(/\/+$/, '')}/#product/${encodeURIComponent(slug)}`;
}

export function buildProductDownloadUrl(
  slug: string,
  orderId: string,
  origin?: string
): string {
  const base =
    origin ||
    (typeof window !== 'undefined' ? window.location.origin : 'https://3drequests.com');
  return `${base.replace(/\/+$/, '')}/#download/${encodeURIComponent(slug)}?order=${encodeURIComponent(orderId)}`;
}

export function resolveFileAssetPreviewUrl(file: ProductFileAsset): string | null {
  if (file.modelUrl && file.modelUrl.trim().length > 0) {
    return file.modelUrl.trim();
  }
  if (file.driveFileId && file.driveFileId.trim().length > 0) {
    return buildGoogleDriveLinks(file.driveFileId).previewProxyUrl;
  }
  return null;
}

export function resolveFileAssetDownloadLinks(file: ProductFileAsset): {
  directUrl: string | null;
  driveUrl: string | null;
} {
  const driveId =
    file.driveFileId?.trim() ||
    (file.driveShareUrl ? extractGoogleDriveFileId(file.driveShareUrl) : null);

  if (driveId) {
    const links = buildGoogleDriveLinks(driveId);
    return {
      directUrl: file.driveDownloadUrl?.trim() || links.directDownloadUrl,
      driveUrl: file.driveShareUrl?.trim() || links.shareUrl,
    };
  }

  return {
    directUrl: file.driveDownloadUrl?.trim() || file.modelUrl?.trim() || null,
    driveUrl: file.driveShareUrl?.trim() || null,
  };
}

export function resolveProductFiles(product: StudioProduct3D): ProductFileAsset[] {
  if (Array.isArray(product.files) && product.files.length > 0) {
    return product.files;
  }
  return [
    {
      id: 'primary-file',
      label: deriveVersionLabelFromFileName(
        product.modelFileName || product.name,
        1
      ),
      fileName: product.modelFileName || `${product.slug}.${product.modelFormat}`,
      format: product.modelFormat || 'glb',
      fileSizeBytes: Math.max(0, Math.round(Number(product.modelFileSizeBytes) || 0)),
      modelUrl: product.modelUrl || '',
      driveFileId: product.driveFileId || '',
      driveShareUrl: product.driveShareUrl || '',
      driveDownloadUrl: product.driveDownloadUrl || '',
      proceduralPreset: product.proceduralPreset || 'mecha-helm',
    },
  ];
}

export function isFilePreviewEnabled(
  file: Pick<ProductFileAsset, 'allowPreview'>
): boolean {
  return file.allowPreview !== false;
}

export function isFileDownloadEnabled(
  file: Pick<ProductFileAsset, 'allowDownload'>
): boolean {
  return file.allowDownload !== false;
}

export function getProductFileUsage(
  file: Pick<ProductFileAsset, 'allowPreview' | 'allowDownload'>
): ProductFileUsage {
  const preview = isFilePreviewEnabled(file);
  const download = isFileDownloadEnabled(file);
  if (preview && !download) return 'preview-only';
  if (!preview && download) return 'download-only';
  return 'both';
}

export function applyProductFileUsage(usage: ProductFileUsage): {
  allowPreview: boolean;
  allowDownload: boolean;
} {
  if (usage === 'preview-only') {
    return { allowPreview: true, allowDownload: false };
  }
  if (usage === 'download-only') {
    return { allowPreview: false, allowDownload: true };
  }
  return { allowPreview: true, allowDownload: true };
}

export function resolvePreviewFiles(product: StudioProduct3D): ProductFileAsset[] {
  return resolveProductFiles(product).filter(isFilePreviewEnabled);
}

export function resolveDownloadFiles(product: StudioProduct3D): ProductFileAsset[] {
  return resolveProductFiles(product).filter(isFileDownloadEnabled);
}

export function resolveModelPreviewUrl(product: StudioProduct3D): string | null {
  const hasExplicitFiles = Array.isArray(product.files) && product.files.length > 0;
  const previewFiles = resolvePreviewFiles(product);
  const primary = previewFiles[0];
  if (primary) {
    const resolved = resolveFileAssetPreviewUrl(primary);
    if (resolved) return resolved;
  }
  if (hasExplicitFiles) {
    return null;
  }
  if (product.modelUrl && product.modelUrl.trim().length > 0) {
    return product.modelUrl.trim();
  }
  if (product.driveFileId && product.driveFileId.trim().length > 0) {
    return buildGoogleDriveLinks(product.driveFileId).previewProxyUrl;
  }
  return null;
}

export function resolveProductDownloadLinks(product: StudioProduct3D): {
  directUrl: string | null;
  driveUrl: string | null;
} {
  const hasExplicitFiles = Array.isArray(product.files) && product.files.length > 0;
  const downloadFiles = resolveDownloadFiles(product);
  const primary = downloadFiles[0];
  if (primary) {
    const resolved = resolveFileAssetDownloadLinks(primary);
    if (resolved.directUrl || resolved.driveUrl) return resolved;
  }
  if (hasExplicitFiles) {
    return { directUrl: null, driveUrl: null };
  }

  const driveId =
    product.driveFileId?.trim() ||
    (product.driveShareUrl ? extractGoogleDriveFileId(product.driveShareUrl) : null);

  if (driveId) {
    const links = buildGoogleDriveLinks(driveId);
    return {
      directUrl: product.driveDownloadUrl?.trim() || links.directDownloadUrl,
      driveUrl: product.driveShareUrl?.trim() || links.shareUrl,
    };
  }

  return {
    directUrl: product.driveDownloadUrl?.trim() || product.modelUrl?.trim() || null,
    driveUrl: product.driveShareUrl?.trim() || null,
  };
}

export function sanitizeProductFileAsset(
  raw: ProductFileAsset,
  index: number,
  fallbackPreset: ProceduralModelPreset
): ProductFileAsset {
  const safeId =
    (raw.id || `v${index + 1}`)
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64) || `file-${index + 1}`;
  const validFormats: ModelFormat3D[] = ['glb', 'gltf', 'obj', 'stl', 'fbx', '3mf', 'zip'];
  const format: ModelFormat3D = validFormats.includes(raw.format)
    ? raw.format
    : detect3DModelFormat(raw.fileName || raw.modelUrl || '');
  const driveId =
    (raw.driveFileId || '').trim() ||
    (raw.driveShareUrl ? extractGoogleDriveFileId(raw.driveShareUrl) || '' : '');
  const driveLinks = driveId ? buildGoogleDriveLinks(driveId) : null;
  const validPresets: ProceduralModelPreset[] = ['mecha-helm', 'chrono-core', 'sentinel-bust'];
  const preset =
    raw.proceduralPreset && validPresets.includes(raw.proceduralPreset)
      ? raw.proceduralPreset
      : fallbackPreset;

  return {
    id: safeId,
    label: (raw.label || deriveVersionLabelFromFileName(raw.fileName, index + 1))
      .trim()
      .slice(0, PRODUCT_LIMITS.FILE_LABEL_MAX) || `Version ${index + 1}`,
    fileName: (raw.fileName || '').trim().slice(0, PRODUCT_LIMITS.FILE_NAME_MAX),
    format,
    fileSizeBytes: Math.max(0, Math.round(Number(raw.fileSizeBytes) || 0)),
    modelUrl: (raw.modelUrl || driveLinks?.previewProxyUrl || '').trim().slice(0, 2000),
    driveFileId: driveId.slice(0, PRODUCT_LIMITS.DRIVE_ID_MAX),
    driveShareUrl: (raw.driveShareUrl?.trim() || driveLinks?.shareUrl || '').slice(0, 1000),
    driveDownloadUrl: (
      raw.driveDownloadUrl?.trim() ||
      driveLinks?.directDownloadUrl ||
      ''
    ).slice(0, 1000),
    proceduralPreset: preset,
    allowPreview: raw.allowPreview !== false,
    allowDownload: raw.allowDownload !== false,
  };
}

export function sanitizeProductForFirestore(
  product: StudioProduct3D,
  updatedByUid: string
): Record<string, unknown> {
  const slug = slugifyProductSlug(product.slug || product.name, `asset-${Date.now()}`);
  const pricing = calculateProductPricing(
    product.priceUsd,
    product.taxMode,
    product.taxValue
  );
  const validPresets: ProceduralModelPreset[] = ['mecha-helm', 'chrono-core', 'sentinel-bust'];
  const fallbackPreset: ProceduralModelPreset = validPresets.includes(product.proceduralPreset)
    ? product.proceduralPreset
    : 'mecha-helm';

  const sanitizedFiles = Array.isArray(product.files) && product.files.length > 0
    ? product.files
        .slice(0, PRODUCT_LIMITS.FILES_MAX)
        .map((f, idx) => sanitizeProductFileAsset(f, idx, fallbackPreset))
    : [];

  const primary = sanitizedFiles[0];

  const driveId =
    primary?.driveFileId ||
    product.driveFileId?.trim() ||
    (product.driveShareUrl ? extractGoogleDriveFileId(product.driveShareUrl) || '' : '');
  const driveLinks = driveId ? buildGoogleDriveLinks(driveId) : null;

  const baseDoc: Record<string, unknown> = {
    id: slug.slice(0, PRODUCT_LIMITS.ID_MAX),
    slug: slug.slice(0, PRODUCT_LIMITS.SLUG_MAX),
    name: product.name.trim().slice(0, PRODUCT_LIMITS.NAME_MAX),
    description: product.description.trim().slice(0, PRODUCT_LIMITS.DESC_MAX),
    thumbnailUrl: (product.thumbnailUrl || '').trim().slice(0, PRODUCT_LIMITS.URL_MAX),
    priceUsd: pricing.subtotalUsd,
    taxMode: pricing.taxMode,
    taxValue: pricing.taxValue,
    taxAmountUsd: pricing.taxAmountUsd,
    totalUsd: pricing.totalUsd,
    currency: 'USD',
    modelFormat: primary?.format || product.modelFormat || 'glb',
    modelFileName: (primary?.fileName || product.modelFileName || '')
      .trim()
      .slice(0, PRODUCT_LIMITS.FILE_NAME_MAX),
    modelFileSizeBytes: Math.max(
      0,
      Math.round(Number(primary?.fileSizeBytes ?? product.modelFileSizeBytes) || 0)
    ),
    modelUrl: (primary?.modelUrl || product.modelUrl || '').trim().slice(0, 2000),
    driveFileId: driveId.slice(0, PRODUCT_LIMITS.DRIVE_ID_MAX),
    driveShareUrl: (
      primary?.driveShareUrl ||
      product.driveShareUrl?.trim() ||
      driveLinks?.shareUrl ||
      ''
    ).slice(0, 1000),
    driveDownloadUrl: (
      primary?.driveDownloadUrl ||
      product.driveDownloadUrl?.trim() ||
      driveLinks?.directDownloadUrl ||
      ''
    ).slice(0, 1000),
    proceduralPreset: fallbackPreset,
    isPublished: product.isPublished !== false,
    updatedBy: updatedByUid.slice(0, 128),
  };

  if (sanitizedFiles.length > 0) {
    baseDoc.files = sanitizedFiles;
  }

  if (product.viewerSettings) {
    baseDoc.viewerSettings = sanitizeProductViewerSettings(product.viewerSettings);
  }

  return baseDoc;
}

export function aggregateProductAnalytics(
  productSlug: string,
  views: ProductViewRecord[],
  orders: ProductOrderReceipt[],
  downloads: ProductDownloadRecord[]
): ProductAnalyticsSummary {
  const slugLower = (productSlug || '').trim().toLowerCase();

  // Deduplicate visitors by visitorId per product
  const uniqueVisitorMap = new Map<string, ProductViewRecord>();
  for (const v of views) {
    if ((v.productSlug || '').trim().toLowerCase() !== slugLower) continue;
    const key = v.visitorId || v.id;
    if (!uniqueVisitorMap.has(key)) {
      uniqueVisitorMap.set(key, v);
    }
  }

  const countryMap = new Map<string, ProductCountryStat>();
  for (const v of uniqueVisitorMap.values()) {
    const code = (v.countryCode || 'UN').toUpperCase();
    const name = v.countryName || 'Unknown';
    const existing = countryMap.get(code);
    if (existing) {
      existing.visitors += 1;
    } else {
      countryMap.set(code, { countryCode: code, countryName: name, visitors: 1 });
    }
  }

  const countries = Array.from(countryMap.values()).sort(
    (a, b) => b.visitors - a.visitors || a.countryName.localeCompare(b.countryName)
  );

  const matchingDownloads = downloads.filter(
    (d) => (d.productSlug || '').trim().toLowerCase() === slugLower
  );

  const downloadsByOrder = new Map<string, ProductDownloadRecord[]>();
  for (const d of matchingDownloads) {
    const list = downloadsByOrder.get(d.orderId) || [];
    list.push(d);
    downloadsByOrder.set(d.orderId, list);
  }

  const matchingOrders = orders
    .filter((o) => (o.productSlug || '').trim().toLowerCase() === slugLower)
    .sort((a, b) => (b.paidAtMs || 0) - (a.paidAtMs || 0));

  const buyers: ProductBuyerActivity[] = matchingOrders.map((order) => {
    const dlList = downloadsByOrder.get(order.orderId) || [];
    const fileSet = new Set<string>();
    let lastDownloadMs: number | undefined;
    for (const d of dlList) {
      if (d.fileName) fileSet.add(d.fileName);
      if (d.createdAtMs && (!lastDownloadMs || d.createdAtMs > lastDownloadMs)) {
        lastDownloadMs = d.createdAtMs;
      }
    }
    return {
      order,
      downloaded: dlList.length > 0,
      downloadCount: dlList.length,
      downloadedFiles: Array.from(fileSet),
      lastDownloadMs,
    };
  });

  const downloadedOrdersCount = buyers.filter((b) => b.downloaded).length;

  return {
    productSlug,
    uniqueVisitors: uniqueVisitorMap.size,
    countries,
    paidOrdersCount: buyers.length,
    downloadedOrdersCount,
    totalDownloadsCount: matchingDownloads.length,
    buyers,
  };
}

export const STARTER_DEMO_PRODUCTS: StudioProduct3D[] = [
  {
    id: 'chrono-mecha-helm',
    slug: 'chrono-mecha-helm',
    name: 'Valkyrie MK-IV Tactical Helmet',
    description:
      'Production-ready hard-surface helmet assembly with beveled armor plates, optical visor shroud, twin ear gyro pods, and watertight manifold topology ready for 8K renders, Unreal Engine 5, or multi-color .3MF resin printing.',
    thumbnailUrl: '',
    priceUsd: 120,
    taxMode: 'percent',
    taxValue: 10,
    taxAmountUsd: 12,
    totalUsd: 132,
    currency: 'USD',
    modelFormat: 'glb',
    modelFileName: 'valkyrie-mk4-helmet.glb',
    modelFileSizeBytes: 18_450_000,
    modelUrl: '',
    driveFileId: '',
    driveShareUrl: '',
    driveDownloadUrl: '',
    files: [
      {
        id: 'v1-tactical-glb',
        label: 'V1 · Tactical Render (.GLB)',
        fileName: 'valkyrie-mk4-helmet.glb',
        format: 'glb',
        fileSizeBytes: 18_450_000,
        modelUrl: '',
        driveFileId: '',
        driveShareUrl: '',
        driveDownloadUrl: '',
        proceduralPreset: 'mecha-helm',
      },
      {
        id: 'v2-multicolor-3mf',
        label: 'V2 · Multi-Color Print (.3MF)',
        fileName: 'valkyrie-mk4-print-ready.3mf',
        format: '3mf',
        fileSizeBytes: 22_140_000,
        modelUrl: '',
        driveFileId: '',
        driveShareUrl: '',
        driveDownloadUrl: '',
        proceduralPreset: 'sentinel-bust',
      },
    ],
    proceduralPreset: 'mecha-helm',
    isPublished: true,
    isStarterDemo: true,
  },
  {
    id: 'atelier-tourbillon-core',
    slug: 'atelier-tourbillon-core',
    name: 'Atelier Kinetic Tourbillon Core',
    description:
      'Precision-machined horological centerpiece featuring chamfered outer bezel, suspended gear cage, crown stem assembly, and ruby jewel accents. Engineered for macro commercial visualization and luxury packaging.',
    thumbnailUrl: '',
    priceUsd: 180,
    taxMode: 'percent',
    taxValue: 8,
    taxAmountUsd: 14.4,
    totalUsd: 194.4,
    currency: 'USD',
    modelFormat: 'glb',
    modelFileName: 'atelier-tourbillon-core.glb',
    modelFileSizeBytes: 24_120_000,
    modelUrl: '',
    driveFileId: '',
    driveShareUrl: '',
    driveDownloadUrl: '',
    proceduralPreset: 'chrono-core',
    isPublished: true,
    isStarterDemo: true,
  },
  {
    id: 'sculpt-monolith-bust',
    slug: 'sculpt-monolith-bust',
    name: 'Obsidian Sentinel Collectible Bust',
    description:
      'High-detail stylized character bust mounted on a keyed collector plinth. Supplied with watertight .3MF & STL variants for studio presentation and multi-part resin fabrication.',
    thumbnailUrl: '',
    priceUsd: 95,
    taxMode: 'fixed',
    taxValue: 5,
    taxAmountUsd: 5,
    totalUsd: 100,
    currency: 'USD',
    modelFormat: '3mf',
    modelFileName: 'obsidian-sentinel-bust.3mf',
    modelFileSizeBytes: 31_600_000,
    modelUrl: '',
    driveFileId: '',
    driveShareUrl: '',
    driveDownloadUrl: '',
    proceduralPreset: 'sentinel-bust',
    isPublished: true,
    isStarterDemo: true,
  },
];
