export type PageType =
  | 'home'
  | 'services'
  | 'portfolio'
  | 'about'
  | 'contact'
  | 'crm'
  | 'black-friday'
  | 'product'
  | 'download';

export type BuiltInPortfolioCategory =
  | 'all'
  | 'product'
  | 'character'
  | 'industrial'
  | 'game-assets'
  | '3dprint'
  | 'animation'
  | 'architecture'
  | 'experimental';

// Widened to string so newly created CMS sectors work seamlessly across every gallery & filter
export type PortfolioCategory = BuiltInPortfolioCategory | (string & {});

export type SectorIconKey =
  | 'sparkles'
  | 'cpu'
  | 'flame'
  | 'disc'
  | 'gamepad'
  | 'box'
  | 'shapes'
  | 'building'
  | 'layers';

export interface PortfolioSectorItem {
  id: string;
  label: string;
  subtitle: string;
  description?: string;
  thumbnail: string;
  iconKey: SectorIconKey;
  sortOrder: number;
  isPublished: boolean;
  isDeleted?: boolean;
  preferredProjectId?: string;
  isCustom?: boolean;
  isOverridden?: boolean;
}

export interface ProjectItem {
  id: string;
  title: string;
  category: PortfolioCategory;
  categoryLabel: string;
  client: string;
  year: string;
  heroImage: string;
  galleryImages: string[];
  removeHeroBackground?: boolean;
  galleryRemoveBackground?: boolean[];
  summary: string;
  creativeRationale: string;
  deliverables: string[];
  materials: string[];
  dimensions?: string;
  software: string[];
  technicalSpecs: {
    polycount: string;
    topologyType: string;
    textureResolution: string;
    engineCompatibility: string;
  };
  featured?: boolean;
  isPublished?: boolean;
  isDeleted?: boolean;
  sortOrder?: number;
  isCustom?: boolean;
  isOverridden?: boolean;
}

export interface CreativeCapability {
  id: string;
  number: string;
  title: string;
  tagline: string;
  description: string;
  previewImage: string;
  deliverables: string[];
  disciplines: string[];
  featured?: boolean;
}

export interface DetailedService {
  id: string;
  number: string;
  title: string;
  tagline: string;
  description: string;
  image: string;
  deliverables: string[];
  suitableFor: string;
  timeline: string;
  startingRange: string;
  softwareStack: string[];
}

export interface StudioApproachStage {
  number: string;
  title: string;
  subtitle: string;
  description: string;
  deliverableSummary: string;
}

export interface TestimonialItem {
  quote: string;
  author: string;
  role: string;
  company: string;
  outcome: string;
}

export interface DesignRequestForm {
  projectType: string;
  sectorId?: string;
  sectorLabel?: string;
  projectDescription: string;
  referenceLinks: string;
  desiredOutcome: string;
  fileAttachmentName?: string;
  fileAttachmentDataUrl?: string;
  budgetRange: string;
  desiredTimeline: string;
  additionalRequirements: string;
  name: string;
  email: string;
  preferredChannel?: string;
  company: string;
  requiresNda: boolean;
}

export type ClientRequestSource = 'contact-form' | 'request-modal';
export type ClientRequestStatus = 'new' | 'emailed' | 'reviewed' | 'archived';
export type ClientRequestEmailStatus = 'pending' | 'sent' | 'failed';

export interface ClientRequestRecord {
  id: string;
  referenceCode: string;
  source: ClientRequestSource;
  sectorId: string;
  sectorLabel: string;
  projectType: string;
  executionTier?: string;
  addons?: string[];
  budgetRange: string;
  desiredTimeline: string;
  projectDescription: string;
  fileAttachmentName?: string;
  fileAttachmentDataUrl?: string;
  requiresNda: boolean;
  name: string;
  email: string;
  company?: string;
  preferredChannel?: string;
  status: ClientRequestStatus;
  emailStatus: ClientRequestEmailStatus;
  emailedTo: string;
  gmailMessageId?: string;
  emailError?: string;
  createdAtMs: number;
}

export interface ValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
}

export type ModelFormat3D = 'glb' | 'gltf' | 'obj' | 'stl' | 'fbx' | '3mf' | 'zip';
export type ProductTaxMode = 'percent' | 'fixed';
export type ProceduralModelPreset = 'mecha-helm' | 'chrono-core' | 'sentinel-bust';

export interface ProductPricingBreakdown {
  subtotalUsd: number;
  taxMode: ProductTaxMode;
  taxValue: number;
  taxAmountUsd: number;
  effectiveTaxPercent: number;
  totalUsd: number;
}

export type ProductFileUsage = 'both' | 'preview-only' | 'download-only';

export interface ProductFileAsset {
  id: string;
  label: string;
  fileName: string;
  format: ModelFormat3D;
  fileSizeBytes: number;
  modelUrl: string;
  driveFileId: string;
  driveShareUrl: string;
  driveDownloadUrl: string;
  proceduralPreset?: ProceduralModelPreset;
  allowPreview?: boolean;
  allowDownload?: boolean;
}

export type LightingPresetId = 'studio' | 'warm' | 'dramatic' | 'high-key';

export interface ProductViewerSettings {
  lightingPreset: LightingPresetId;
  exposure: number;
  keyIntensity: number;
  keyLightAzimuth?: number;
  keyLightElevation?: number;
  ambientIntensity: number;
  rimIntensity: number;
  envIntensity: number;
  modelColor: string;
  backgroundColor: string;
  roughness: number | null;
  metalness: number | null;
  modelRotationX?: number;
  modelRotationY?: number;
  modelRotationZ?: number;
}

export interface StudioProduct3D {
  id: string;
  slug: string;
  name: string;
  description: string;
  thumbnailUrl: string;
  priceUsd: number;
  taxMode: ProductTaxMode;
  taxValue: number;
  taxAmountUsd: number;
  totalUsd: number;
  currency: 'USD';
  modelFormat: ModelFormat3D;
  modelFileName: string;
  modelFileSizeBytes: number;
  modelUrl: string;
  driveFileId: string;
  driveShareUrl: string;
  driveDownloadUrl: string;
  files?: ProductFileAsset[];
  proceduralPreset: ProceduralModelPreset;
  viewerSettings?: ProductViewerSettings;
  isPublished: boolean;
  isStarterDemo?: boolean;
  createdAtMs?: number;
  updatedAtMs?: number;
}

export interface ProductOrderReceipt {
  orderId: string;
  captureId: string;
  productId: string;
  productSlug: string;
  productName: string;
  thumbnailUrl?: string;
  subtotalUsd: number;
  taxAmountUsd: number;
  totalUsd: number;
  currency: 'USD';
  buyerName: string;
  buyerEmail: string;
  paymentMethod: string;
  paidAtMs: number;
  downloadToken?: string;
  verifiedViaPayPal?: boolean;
  invoiceEmailSent?: boolean;
}

export interface ProductViewRecord {
  id: string;
  productId: string;
  productSlug: string;
  visitorId: string;
  countryCode: string;
  countryName: string;
  createdAtMs: number;
}

export interface ProductDownloadRecord {
  id: string;
  orderId: string;
  productId: string;
  productSlug: string;
  buyerName: string;
  buyerEmail: string;
  fileName: string;
  createdAtMs: number;
}

export interface ProductBuyerActivity {
  order: ProductOrderReceipt;
  downloaded: boolean;
  downloadCount: number;
  downloadedFiles: string[];
  lastDownloadMs?: number;
}

export interface ProductCountryStat {
  countryCode: string;
  countryName: string;
  visitors: number;
}

export interface ProductAnalyticsSummary {
  productSlug: string;
  uniqueVisitors: number;
  countries: ProductCountryStat[];
  paidOrdersCount: number;
  downloadedOrdersCount: number;
  totalDownloadsCount: number;
  buyers: ProductBuyerActivity[];
}


