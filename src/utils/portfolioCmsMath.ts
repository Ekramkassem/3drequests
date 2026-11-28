import type { PortfolioSectorItem, ProjectItem, SectorIconKey } from '../types.ts';
import {
  optimizeCloudinaryUrl,
  stripCloudinaryAutoTransforms,
} from './cloudinaryUpload.ts';

export const CMS_LIMITS = {
  SECTOR_ID_MAX: 64,
  SECTOR_LABEL_MAX: 80,
  SECTOR_SUBTITLE_MAX: 120,
  SECTOR_DESC_MAX: 400,
  PROJECT_ID_MAX: 96,
  PROJECT_TITLE_MAX: 140,
  CLIENT_MAX: 120,
  YEAR_MAX: 16,
  SUMMARY_MAX: 1000,
  RATIONALE_MAX: 2000,
  DIMENSIONS_MAX: 120,
  SPEC_FIELD_MAX: 120,
  IMAGE_REF_MAX: 260000,
  MAX_ARRAY_ITEMS: 20,
  MAX_TAG_LENGTH: 120,
  MAX_SOFTWARE_LENGTH: 80,
  MAX_DOC_BYTES: 900_000, // Keep safely under Firestore's 1 MiB document limit
} as const;

export const SECTOR_ICON_OPTIONS: { key: SectorIconKey; label: string }[] = [
  { key: 'cpu', label: 'Hardware / CPU' },
  { key: 'flame', label: 'Sculpture / Flame' },
  { key: 'disc', label: 'CAD / Disc' },
  { key: 'gamepad', label: 'Game / Controller' },
  { key: 'box', label: '3D Print / Cube' },
  { key: 'shapes', label: 'Motion / Shapes' },
  { key: 'building', label: 'Architecture' },
  { key: 'layers', label: 'Systems / Layers' },
  { key: 'sparkles', label: 'Featured / Spark' },
];

export const DEFAULT_PORTFOLIO_SECTORS: PortfolioSectorItem[] = [
  {
    id: 'product',
    label: 'Product Design',
    subtitle: 'Hardware & CMF',
    description: 'Consumer hardware, audio acoustics, optical enclosures, and CMF look-development.',
    thumbnail: '/portfolio_assets/PRJ-01_Aether_Acoustics_Halo_Headphones/PRJ-01_Hero.jpg',
    iconKey: 'cpu',
    sortOrder: 0,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'prj-01-aether-halo',
  },
  {
    id: 'character',
    label: 'Characters',
    subtitle: 'Anatomy & Busts',
    description: 'High-resolution anatomical sculpts, armored specialists, and game-ready character kits.',
    thumbnail: '/character_assets/CH-01_Vanguard_09___Arctic_Recon_Specialist/CH-01_View1_View_1___Front_3_4_Full_Body.jpg',
    iconKey: 'flame',
    sortOrder: 1,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'ch-01-vanguard-recon',
  },
  {
    id: 'industrial',
    label: 'Industrial CAD',
    subtitle: 'Robotics & Tooling',
    description: 'NURBS mechanical engineering, robotic arms, and manufacturing-ready STEP assemblies.',
    thumbnail: '/portfolio_assets/PRJ-07_Atlas-6_Collaborative_Robot/PRJ-07_Hero.jpg',
    iconKey: 'disc',
    sortOrder: 2,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'prj-07-atlas-robot',
  },
  {
    id: 'game-assets',
    label: 'Game Assets',
    subtitle: 'Weapons & Environments',
    description: 'Real-time PBR hero props, modular environments, and Unreal/Unity optimized assets.',
    thumbnail: '/portfolio_assets/PRJ-17_Sunken_Astrolabe_Diorama/PRJ-17_Hero.jpg',
    iconKey: 'gamepad',
    sortOrder: 3,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'prj-17-sunken-astrolabe',
  },
  {
    id: '3dprint',
    label: '3D Prototyping',
    subtitle: 'Additive & SLA',
    description: 'Watertight manifold assemblies engineered for SLA resin, SLS nylon, and precision FDM.',
    thumbnail: '/portfolio_assets/PRJ-29_Voronoi_Gyro_Core_Puzzle/PRJ-29_Assembled_Hero.jpg',
    iconKey: 'box',
    sortOrder: 4,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'prj-29-voronoi-gyro',
  },
  {
    id: 'animation',
    label: 'Animation & CGI',
    subtitle: 'Kinetic & Fluid',
    description: 'High-speed fluid simulations, mechanical cutaways, and launch commercial CGI films.',
    thumbnail: '/portfolio_assets/PRJ-28_Nitro_Zero_Beverage_Splash/PRJ-28_Hero.jpg',
    iconKey: 'shapes',
    sortOrder: 5,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'prj-28-nitro-zero',
  },
  {
    id: 'architecture',
    label: 'Architecture',
    subtitle: 'Spatial & Interiors',
    description: 'Photorealistic architectural visualization, moody twilight exteriors, and bespoke interiors.',
    thumbnail: '/portfolio_assets/PRJ-21_Atelier_Nord_Japandi_Penthouse/PRJ-21_Hero.jpg',
    iconKey: 'building',
    sortOrder: 6,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'prj-21-atelier-nord',
  },
  {
    id: 'experimental',
    label: 'Custom 3D',
    subtitle: 'Specialized Systems',
    description: 'Bespoke procedural setups, experiential installations, and cross-disciplinary prototypes.',
    thumbnail: '/portfolio_assets/PRJ-20_Casa_Maris_Brutalist_Villa/PRJ-20_Twilight_Hero.jpg',
    iconKey: 'layers',
    sortOrder: 7,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: 'prj-20-casa-maris',
  },
];

export interface RemoteSectorRecord {
  id: string;
  label: string;
  subtitle: string;
  description?: string;
  thumbnail: string;
  iconKey: string;
  sortOrder: number;
  isPublished: boolean;
  isDeleted: boolean;
  preferredProjectId?: string;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RemoteProjectRecord {
  id: string;
  title: string;
  category: string;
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
  featured: boolean;
  isPublished: boolean;
  isDeleted: boolean;
  sortOrder: number;
  updatedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]+$/;
const VALID_DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const VALID_ICON_KEYS = new Set<SectorIconKey>([
  'sparkles',
  'cpu',
  'flame',
  'disc',
  'gamepad',
  'box',
  'shapes',
  'building',
  'layers',
]);

export function slugifyCmsId(raw: string, maxLen: number = CMS_LIMITS.SECTOR_ID_MAX): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');

  const fallback = cleaned.length > 0 ? cleaned : `item-${Date.now().toString(36)}`;
  return fallback.slice(0, maxLen);
}

export function isValidCmsId(id: string, maxLen: number): boolean {
  return id.length >= 1 && id.length <= maxLen && VALID_ID_RE.test(id);
}

export function isValidImageReference(value: string): boolean {
  if (typeof value !== 'string') return false;
  if (value.length > CMS_LIMITS.IMAGE_REF_MAX) return false;
  if (value.length === 0) return true;
  return (
    value.startsWith('/') ||
    value.startsWith('https://') ||
    VALID_DATA_IMAGE_RE.test(value)
  );
}

export function coerceIconKey(key: string | undefined): SectorIconKey {
  if (key && VALID_ICON_KEYS.has(key as SectorIconKey)) {
    return key as SectorIconKey;
  }
  return 'layers';
}

export function mergeSectorsWithOverrides(
  defaults: PortfolioSectorItem[],
  remoteDocs: RemoteSectorRecord[],
  includeUnpublished: boolean
): PortfolioSectorItem[] {
  const defaultIds = new Set(defaults.map((s) => s.id));
  const remoteMap = new Map<string, RemoteSectorRecord>();
  remoteDocs.forEach((doc) => {
    if (doc && typeof doc.id === 'string' && doc.id.length > 0) {
      remoteMap.set(doc.id, doc);
    }
  });

  const merged: PortfolioSectorItem[] = [];

  for (const base of defaults) {
    const override = remoteMap.get(base.id);
    if (override) {
      if (override.isDeleted) continue;
      if (!includeUnpublished && !override.isPublished) continue;
      merged.push({
        id: base.id,
        label: override.label || base.label,
        subtitle: override.subtitle ?? base.subtitle,
        description: override.description ?? base.description ?? '',
        thumbnail: optimizeCloudinaryUrl(override.thumbnail || base.thumbnail),
        iconKey: coerceIconKey(override.iconKey || base.iconKey),
        sortOrder: Number.isInteger(override.sortOrder) ? override.sortOrder : base.sortOrder,
        isPublished: Boolean(override.isPublished),
        isDeleted: false,
        preferredProjectId: override.preferredProjectId ?? base.preferredProjectId ?? '',
        isCustom: false,
        isOverridden: true,
      });
    } else {
      merged.push({
        ...base,
        thumbnail: optimizeCloudinaryUrl(base.thumbnail),
        isCustom: false,
        isOverridden: false,
      });
    }
  }

  for (const remote of remoteDocs) {
    if (!remote || !remote.id || defaultIds.has(remote.id)) continue;
    if (remote.isDeleted) continue;
    if (!includeUnpublished && !remote.isPublished) continue;
    merged.push({
      id: remote.id,
      label: remote.label || remote.id,
      subtitle: remote.subtitle || '',
      description: remote.description || '',
      thumbnail: optimizeCloudinaryUrl(remote.thumbnail || ''),
      iconKey: coerceIconKey(remote.iconKey),
      sortOrder: Number.isInteger(remote.sortOrder) ? remote.sortOrder : 50,
      isPublished: Boolean(remote.isPublished),
      isDeleted: false,
      preferredProjectId: remote.preferredProjectId || '',
      isCustom: true,
      isOverridden: true,
    });
  }

  return merged.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.label.localeCompare(b.label);
  });
}

export function mergeProjectsWithOverrides(
  staticProjects: ProjectItem[],
  remoteDocs: RemoteProjectRecord[],
  sectors: PortfolioSectorItem[],
  includeUnpublished: boolean
): ProjectItem[] {
  const staticIds = new Set(staticProjects.map((p) => p.id));
  const sectorLabelById = new Map<string, string>();
  sectors.forEach((s) => sectorLabelById.set(s.id, s.label));

  const remoteMap = new Map<string, RemoteProjectRecord>();
  remoteDocs.forEach((doc) => {
    if (doc && typeof doc.id === 'string' && doc.id.length > 0) {
      remoteMap.set(doc.id, doc);
    }
  });

  const merged: ProjectItem[] = [];

  // Custom projects first (sorted by sortOrder ascending) so newly added works appear prominently
  const customRemotes = remoteDocs
    .filter((r) => r && r.id && !staticIds.has(r.id) && !r.isDeleted)
    .filter((r) => includeUnpublished || r.isPublished)
    .sort((a, b) => (a.sortOrder ?? 100) - (b.sortOrder ?? 100));

  for (const remote of customRemotes) {
    const dynamicSectorLabel = sectorLabelById.get(remote.category) || remote.categoryLabel || remote.category;
    const rawGallery = Array.isArray(remote.galleryImages) ? remote.galleryImages : [];
    const removeHeroBg = Boolean(remote.removeHeroBackground);
    const galleryRemoveBg = alignGalleryRemoveBackground(
      remote.galleryRemoveBackground,
      rawGallery.length
    );
    merged.push({
      id: remote.id,
      title: remote.title,
      category: remote.category,
      categoryLabel: dynamicSectorLabel,
      client: remote.client || '',
      year: remote.year || String(new Date().getFullYear()),
      heroImage: optimizeCloudinaryUrl(remote.heroImage || rawGallery[0] || '', removeHeroBg),
      galleryImages: rawGallery.map((img, idx) =>
        optimizeCloudinaryUrl(img, galleryRemoveBg[idx])
      ),
      removeHeroBackground: removeHeroBg,
      galleryRemoveBackground: galleryRemoveBg,
      summary: remote.summary || '',
      creativeRationale: remote.creativeRationale || '',
      deliverables: Array.isArray(remote.deliverables) ? remote.deliverables : [],
      materials: Array.isArray(remote.materials) ? remote.materials : [],
      dimensions: remote.dimensions || '',
      software: Array.isArray(remote.software) ? remote.software : [],
      technicalSpecs: {
        polycount: remote.technicalSpecs?.polycount || 'TBD',
        topologyType: remote.technicalSpecs?.topologyType || 'Sub-D / CAD',
        textureResolution: remote.technicalSpecs?.textureResolution || '4K PBR',
        engineCompatibility: remote.technicalSpecs?.engineCompatibility || 'Universal',
      },
      featured: Boolean(remote.featured),
      isPublished: Boolean(remote.isPublished),
      isDeleted: false,
      sortOrder: Number.isInteger(remote.sortOrder) ? remote.sortOrder : 0,
      isCustom: true,
      isOverridden: true,
    });
  }

  for (let i = 0; i < staticProjects.length; i++) {
    const base = staticProjects[i];
    const override = remoteMap.get(base.id);
    if (override) {
      if (override.isDeleted) continue;
      if (!includeUnpublished && !override.isPublished) continue;
      const dynamicSectorLabel =
        sectorLabelById.get(override.category) || override.categoryLabel || base.categoryLabel;
      const rawGallery =
        Array.isArray(override.galleryImages) && override.galleryImages.length > 0
          ? override.galleryImages
          : base.galleryImages;
      const removeHeroBg = Boolean(override.removeHeroBackground);
      const galleryRemoveBg = alignGalleryRemoveBackground(
        override.galleryRemoveBackground,
        rawGallery.length
      );
      merged.push({
        id: base.id,
        title: override.title || base.title,
        category: override.category || base.category,
        categoryLabel: dynamicSectorLabel,
        client: override.client ?? base.client,
        year: override.year ?? base.year,
        heroImage: optimizeCloudinaryUrl(override.heroImage || base.heroImage, removeHeroBg),
        galleryImages: rawGallery.map((img, idx) =>
          optimizeCloudinaryUrl(img, galleryRemoveBg[idx])
        ),
        removeHeroBackground: removeHeroBg,
        galleryRemoveBackground: galleryRemoveBg,
        summary: override.summary ?? base.summary,
        creativeRationale: override.creativeRationale ?? base.creativeRationale,
        deliverables: Array.isArray(override.deliverables) ? override.deliverables : base.deliverables,
        materials: Array.isArray(override.materials) ? override.materials : base.materials,
        dimensions: override.dimensions ?? base.dimensions ?? '',
        software: Array.isArray(override.software) ? override.software : base.software,
        technicalSpecs: {
          polycount: override.technicalSpecs?.polycount ?? base.technicalSpecs.polycount,
          topologyType: override.technicalSpecs?.topologyType ?? base.technicalSpecs.topologyType,
          textureResolution:
            override.technicalSpecs?.textureResolution ?? base.technicalSpecs.textureResolution,
          engineCompatibility:
            override.technicalSpecs?.engineCompatibility ?? base.technicalSpecs.engineCompatibility,
        },
        featured: Boolean(override.featured),
        isPublished: Boolean(override.isPublished),
        isDeleted: false,
        sortOrder: Number.isInteger(override.sortOrder) ? override.sortOrder : i + 100,
        isCustom: false,
        isOverridden: true,
      });
    } else {
      const dynamicSectorLabel = sectorLabelById.get(base.category) || base.categoryLabel;
      const removeHeroBg = Boolean(base.removeHeroBackground);
      const galleryRemoveBg = alignGalleryRemoveBackground(
        base.galleryRemoveBackground,
        base.galleryImages.length
      );
      merged.push({
        ...base,
        heroImage: optimizeCloudinaryUrl(base.heroImage, removeHeroBg),
        galleryImages: base.galleryImages.map((img, idx) =>
          optimizeCloudinaryUrl(img, galleryRemoveBg[idx])
        ),
        removeHeroBackground: removeHeroBg,
        galleryRemoveBackground: galleryRemoveBg,
        categoryLabel: dynamicSectorLabel,
        isPublished: true,
        isDeleted: false,
        sortOrder: i + 100,
        isCustom: false,
        isOverridden: false,
      });
    }
  }

  return merged;
}

/**
 * Propagates project-level Remove Background flags onto Portfolio Sector card thumbnails.
 * Whenever a sector's thumbnail matches a project image with background removal enabled
 * (or belongs to the sector's preferred hero project with removeHeroBackground enabled),
 * the sector card thumbnail automatically receives /e_background_removal/f_webp,q_auto/.
 */
export function applyProjectBgRemovalToSectors(
  sectors: PortfolioSectorItem[],
  projects: ProjectItem[]
): PortfolioSectorItem[] {
  if (!sectors.length) return sectors;

  const bgRemovedUrlBases = new Set<string>();
  const projectById = new Map<string, ProjectItem>();

  for (const project of projects) {
    if (!project) continue;
    projectById.set(project.id, project);

    if (project.removeHeroBackground && project.heroImage) {
      const heroBase = stripCloudinaryAutoTransforms(project.heroImage);
      if (heroBase) bgRemovedUrlBases.add(heroBase);
    }

    if (Array.isArray(project.galleryImages) && Array.isArray(project.galleryRemoveBackground)) {
      const len = Math.min(project.galleryImages.length, project.galleryRemoveBackground.length);
      for (let i = 0; i < len; i += 1) {
        if (project.galleryRemoveBackground[i] && project.galleryImages[i]) {
          const frameBase = stripCloudinaryAutoTransforms(project.galleryImages[i]);
          if (frameBase) bgRemovedUrlBases.add(frameBase);
        }
      }
    }
  }

  return sectors.map((sector) => {
    const preferredById = sector.preferredProjectId
      ? projectById.get(sector.preferredProjectId)
      : undefined;

    if (!sector.thumbnail) {
      const sectorProjects = projects.filter((p) => p.category === sector.id);
      const fallbackPreferred =
        preferredById ||
        sectorProjects.find((p) => p.featured) ||
        sectorProjects[0];
      if (!fallbackPreferred?.heroImage) return sector;
      return {
        ...sector,
        thumbnail: optimizeCloudinaryUrl(
          fallbackPreferred.heroImage,
          Boolean(fallbackPreferred.removeHeroBackground)
        ),
      };
    }

    const thumbBase = stripCloudinaryAutoTransforms(sector.thumbnail);
    const shouldRemoveBg =
      Boolean(thumbBase && bgRemovedUrlBases.has(thumbBase)) ||
      Boolean(preferredById?.removeHeroBackground);

    const nextThumb = optimizeCloudinaryUrl(sector.thumbnail, shouldRemoveBg);
    if (nextThumb === sector.thumbnail) return sector;
    return {
      ...sector,
      thumbnail: nextThumb,
    };
  });
}

export function alignGalleryRemoveBackground(
  flags: boolean[] | undefined,
  length: number
): boolean[] {
  const safeLen = Math.max(0, Math.min(length, CMS_LIMITS.MAX_ARRAY_ITEMS));
  const result: boolean[] = [];
  for (let i = 0; i < safeLen; i += 1) {
    result.push(Boolean(flags && flags[i]));
  }
  return result;
}

export function reorderGalleryImages(
  images: string[],
  fromIndex: number,
  toIndex: number
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= images.length ||
    toIndex >= images.length ||
    fromIndex === toIndex
  ) {
    return [...images];
  }
  const next = [...images];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function reorderBooleanFlags(
  flags: boolean[] | undefined,
  length: number,
  fromIndex: number,
  toIndex: number
): boolean[] {
  const aligned = alignGalleryRemoveBackground(flags, length);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= aligned.length ||
    toIndex >= aligned.length ||
    fromIndex === toIndex
  ) {
    return aligned;
  }
  const next = [...aligned];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function estimateFirestoreDocBytes(payload: unknown): number {
  try {
    const json = JSON.stringify(payload);
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(json).length;
    }
    return json.length * 2;
  } catch {
    return 0;
  }
}

export interface SanitizedSectorPayload {
  id: string;
  label: string;
  subtitle: string;
  description: string;
  thumbnail: string;
  iconKey: SectorIconKey;
  sortOrder: number;
  isPublished: boolean;
  isDeleted: boolean;
  preferredProjectId: string;
  updatedBy: string;
}

export function sanitizeSectorPayload(
  input: PortfolioSectorItem,
  uid: string
): { payload: SanitizedSectorPayload | null; error: string | null } {
  const id = slugifyCmsId(input.id || input.label, CMS_LIMITS.SECTOR_ID_MAX);
  if (!isValidCmsId(id, CMS_LIMITS.SECTOR_ID_MAX)) {
    return { payload: null, error: 'Sector slug must contain only letters, numbers, hyphens, or underscores.' };
  }

  const label = (input.label || '').trim().slice(0, CMS_LIMITS.SECTOR_LABEL_MAX);
  if (label.length === 0) {
    return { payload: null, error: 'Sector title is required.' };
  }

  const thumbnail = optimizeCloudinaryUrl((input.thumbnail || '').trim());
  if (!isValidImageReference(thumbnail)) {
    return {
      payload: null,
      error: 'Thumbnail must be a studio asset path (/...), HTTPS URL, or compressed image under 250KB.',
    };
  }

  const sortOrder = Math.max(0, Math.min(999, Math.round(Number(input.sortOrder) || 0)));

  const payload: SanitizedSectorPayload = {
    id,
    label,
    subtitle: (input.subtitle || '').trim().slice(0, CMS_LIMITS.SECTOR_SUBTITLE_MAX),
    description: (input.description || '').trim().slice(0, CMS_LIMITS.SECTOR_DESC_MAX),
    thumbnail,
    iconKey: coerceIconKey(input.iconKey),
    sortOrder,
    isPublished: Boolean(input.isPublished),
    isDeleted: Boolean(input.isDeleted),
    preferredProjectId: (input.preferredProjectId || '').trim().slice(0, CMS_LIMITS.PROJECT_ID_MAX),
    updatedBy: uid,
  };

  if (estimateFirestoreDocBytes(payload) > CMS_LIMITS.MAX_DOC_BYTES) {
    return { payload: null, error: 'Sector payload exceeds Firestore document size limit.' };
  }

  return { payload, error: null };
}

export interface SanitizedProjectPayload {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  client: string;
  year: string;
  heroImage: string;
  galleryImages: string[];
  removeHeroBackground: boolean;
  galleryRemoveBackground: boolean[];
  summary: string;
  creativeRationale: string;
  deliverables: string[];
  materials: string[];
  dimensions: string;
  software: string[];
  technicalSpecs: {
    polycount: string;
    topologyType: string;
    textureResolution: string;
    engineCompatibility: string;
  };
  featured: boolean;
  isPublished: boolean;
  isDeleted: boolean;
  sortOrder: number;
  updatedBy: string;
}

function sanitizeStringList(items: string[] | undefined, maxItemLen: number): string[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((v) => String(v || '').trim().slice(0, maxItemLen))
    .filter((v) => v.length > 0)
    .slice(0, CMS_LIMITS.MAX_ARRAY_ITEMS);
}

export function sanitizeProjectPayload(
  input: ProjectItem,
  uid: string,
  sectorLabelLookup?: Map<string, string>
): { payload: SanitizedProjectPayload | null; error: string | null } {
  const id = slugifyCmsId(input.id || input.title, CMS_LIMITS.PROJECT_ID_MAX);
  if (!isValidCmsId(id, CMS_LIMITS.PROJECT_ID_MAX)) {
    return { payload: null, error: 'Project ID must contain only letters, numbers, hyphens, or underscores.' };
  }

  const title = (input.title || '').trim().slice(0, CMS_LIMITS.PROJECT_TITLE_MAX);
  if (title.length === 0) {
    return { payload: null, error: 'Project title is required.' };
  }

  const category = slugifyCmsId(String(input.category || 'product'), CMS_LIMITS.SECTOR_ID_MAX);
  if (!isValidCmsId(category, CMS_LIMITS.SECTOR_ID_MAX)) {
    return { payload: null, error: 'Valid sector assignment is required.' };
  }

  // Persist clean non-destructive URLs in Firestore; background removal is controlled via boolean flags
  const heroImage = optimizeCloudinaryUrl((input.heroImage || '').trim(), false);
  if (!isValidImageReference(heroImage)) {
    return {
      payload: null,
      error: 'Hero image must be a studio asset path (/...), HTTPS URL, or compressed image under 250KB.',
    };
  }

  const rawGallery = Array.isArray(input.galleryImages) ? input.galleryImages : [];
  const rawRemoveFlags = Array.isArray(input.galleryRemoveBackground)
    ? input.galleryRemoveBackground
    : [];
  const galleryImages: string[] = [];
  const galleryFlags: boolean[] = [];
  const maxItems = Math.min(rawGallery.length, CMS_LIMITS.MAX_ARRAY_ITEMS);
  for (let i = 0; i < maxItems; i += 1) {
    const trimmed = optimizeCloudinaryUrl(String(rawGallery[i] || '').trim(), false);
    if (!trimmed) continue;
    if (!isValidImageReference(trimmed)) {
      return {
        payload: null,
        error: 'One of the gallery images is invalid or exceeds the 250KB image limit.',
      };
    }
    galleryImages.push(trimmed);
    galleryFlags.push(Boolean(rawRemoveFlags[i]));
  }

  const removeHeroBackground = Boolean(input.removeHeroBackground);

  // Ensure hero image is included if gallery is empty and hero exists
  const finalHero = heroImage || galleryImages[0] || '';
  const finalGallery =
    galleryImages.length > 0 ? galleryImages : finalHero ? [finalHero] : [];
  const finalGalleryRemoveBackground =
    galleryImages.length > 0
      ? galleryFlags
      : finalHero
        ? [removeHeroBackground]
        : [];

  const resolvedCategoryLabel = (
    sectorLabelLookup?.get(category) ||
    input.categoryLabel ||
    category
  )
    .trim()
    .slice(0, CMS_LIMITS.SECTOR_LABEL_MAX);

  const payload: SanitizedProjectPayload = {
    id,
    title,
    category,
    categoryLabel: resolvedCategoryLabel || 'Portfolio',
    client: (input.client || '').trim().slice(0, CMS_LIMITS.CLIENT_MAX),
    year: (input.year || String(new Date().getFullYear())).trim().slice(0, CMS_LIMITS.YEAR_MAX),
    heroImage: finalHero,
    galleryImages: finalGallery,
    removeHeroBackground,
    galleryRemoveBackground: finalGalleryRemoveBackground,
    summary: (input.summary || '').trim().slice(0, CMS_LIMITS.SUMMARY_MAX),
    creativeRationale: (input.creativeRationale || '').trim().slice(0, CMS_LIMITS.RATIONALE_MAX),
    deliverables: sanitizeStringList(input.deliverables, CMS_LIMITS.MAX_TAG_LENGTH),
    materials: sanitizeStringList(input.materials, CMS_LIMITS.MAX_TAG_LENGTH),
    dimensions: (input.dimensions || '').trim().slice(0, CMS_LIMITS.DIMENSIONS_MAX),
    software: sanitizeStringList(input.software, CMS_LIMITS.MAX_SOFTWARE_LENGTH),
    technicalSpecs: {
      polycount: (input.technicalSpecs?.polycount || '').trim().slice(0, CMS_LIMITS.SPEC_FIELD_MAX),
      topologyType: (input.technicalSpecs?.topologyType || '').trim().slice(0, CMS_LIMITS.SPEC_FIELD_MAX),
      textureResolution: (input.technicalSpecs?.textureResolution || '').trim().slice(0, CMS_LIMITS.SPEC_FIELD_MAX),
      engineCompatibility: (input.technicalSpecs?.engineCompatibility || '').trim().slice(0, CMS_LIMITS.SPEC_FIELD_MAX),
    },
    featured: Boolean(input.featured),
    isPublished: input.isPublished !== false,
    isDeleted: Boolean(input.isDeleted),
    sortOrder: Math.max(0, Math.min(9999, Math.round(Number(input.sortOrder) || 0))),
    updatedBy: uid,
  };

  const docBytes = estimateFirestoreDocBytes(payload);
  if (docBytes > CMS_LIMITS.MAX_DOC_BYTES) {
    return {
      payload: null,
      error: `Project payload is ${(docBytes / 1024).toFixed(0)}KB, exceeding the ${(CMS_LIMITS.MAX_DOC_BYTES / 1024).toFixed(0)}KB Firestore limit. Use hosted HTTPS URLs or fewer embedded uploads.`,
    };
  }

  return { payload, error: null };
}

/**
 * Resolves the live CRM sector hero image (prioritizing CRM-edited sector.thumbnail,
 * then preferredProject.heroImage, then featured project heroImage, then fallbackImage).
 */
export function resolveCrmSectorHeroImage(
  sectors: PortfolioSectorItem[],
  projects: ProjectItem[],
  candidateIdsOrKeywords: string[],
  fallbackImage: string,
  fallbackIndex?: number,
  excludeSectorIds: string[] = []
): string {
  const excluded = new Set(excludeSectorIds.map((id) => id.toLowerCase()));
  const pool = sectors.filter((s) => !excluded.has(s.id.toLowerCase()));

  let matchedSector: PortfolioSectorItem | undefined;

  for (const cand of candidateIdsOrKeywords) {
    const c = cand.toLowerCase();
    const exact = pool.find(
      (s) => s.id.toLowerCase() === c || s.label.toLowerCase() === c
    );
    if (exact) {
      matchedSector = exact;
      break;
    }
    const partial = pool.find(
      (s) =>
        s.id.toLowerCase().includes(c) ||
        s.label.toLowerCase().includes(c) ||
        (s.subtitle || '').toLowerCase().includes(c)
    );
    if (partial) {
      matchedSector = partial;
      break;
    }
  }

  if (!matchedSector && typeof fallbackIndex === 'number' && sectors[fallbackIndex]) {
    const byIdx = sectors[fallbackIndex];
    if (!excluded.has(byIdx.id.toLowerCase())) {
      matchedSector = byIdx;
    }
  }

  if (!matchedSector && pool.length > 0 && typeof fallbackIndex === 'number') {
    matchedSector = pool[fallbackIndex % pool.length];
  }

  if (!matchedSector) {
    return optimizeCloudinaryUrl(fallbackImage);
  }

  const sectorProjects = projects.filter((p) => p.category === matchedSector.id);
  const preferred =
    sectorProjects.find((p) => p.id === matchedSector.preferredProjectId) ||
    sectorProjects.find((p) => p.featured) ||
    sectorProjects[0];

  if (matchedSector.thumbnail) {
    const thumbHasBgRemoval =
      matchedSector.thumbnail.includes('/e_background_removal/') ||
      Boolean(
        preferred &&
          preferred.removeHeroBackground &&
          (preferred.id === matchedSector.preferredProjectId ||
            stripCloudinaryAutoTransforms(preferred.heroImage) ===
              stripCloudinaryAutoTransforms(matchedSector.thumbnail))
      );
    return optimizeCloudinaryUrl(matchedSector.thumbnail, thumbHasBgRemoval);
  }
  if (preferred?.heroImage) {
    return optimizeCloudinaryUrl(preferred.heroImage, Boolean(preferred.removeHeroBackground));
  }
  return optimizeCloudinaryUrl(fallbackImage);
}

