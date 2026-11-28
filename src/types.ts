export type PageType =
  | 'home'
  | 'services'
  | 'portfolio'
  | 'about'
  | 'contact'
  | 'crm'
  | 'black-friday';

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
