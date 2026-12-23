import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  Check,
  Cloud,
  CloudUpload,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FolderKanban,
  ImagePlus,
  Inbox,
  Layers,
  Lock,
  LogOut,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Send,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ClientRequestRecord,
  ClientRequestStatus,
  PageType,
  PortfolioSectorItem,
  ProjectItem,
  SectorIconKey,
} from '../../types.ts';
import { usePortfolioCms } from '../../context/PortfolioCmsContext.tsx';
import {
  CMS_LIMITS,
  SECTOR_ICON_OPTIONS,
  alignGalleryRemoveBackground,
  applyProjectBgRemovalToSectors,
  estimateFirestoreDocBytes,
  reorderBooleanFlags,
  reorderGalleryImages,
  slugifyCmsId,
} from '../../utils/portfolioCmsMath.ts';
import {
  DEFAULT_REQUEST_RECIPIENT_EMAIL,
  formatClientRequestEmail,
} from '../../utils/gmailService.ts';
import {
  isCloudinaryUrl,
  optimizeCloudinaryUrl,
  stripCloudinaryAutoTransforms,
  uploadDataUrlOrUrlToCloudinary,
  uploadImageFileToCloudinary,
} from '../../utils/cloudinaryUpload.ts';
import { soundFX } from '../../utils/soundFX.ts';
import { ImageEditorModal } from '../crm/ImageEditorModal.tsx';
import { GoogleSignInButton } from '../GoogleSignInButton.tsx';
import { GmailConfirmSendModal } from '../GmailConfirmSendModal.tsx';
import { CrmProductsPanel } from '../crm/CrmProductsPanel.tsx';
import type { CropPresetId } from '../../utils/imageEditorMath.ts';

interface CrmDashboardPageProps {
  onNavigate: (page: PageType) => void;
  onPreviewProject: (project: ProjectItem) => void;
  onOpenProductPage?: (slug: string) => void;
  onOpenDownloadPreview?: (slug: string) => void;
}

type CollectionTab = 'sectors' | 'projects' | 'requests' | 'products';
type FilterMode = 'all' | 'cloud' | 'drafts';
type RequestFilterMode = 'all' | 'pending' | 'sent';
type ImageEditTarget =
  | { kind: 'sector-thumb'; src: string; label: string; preset: CropPresetId }
  | { kind: 'project-hero'; src: string; label: string; preset: CropPresetId }
  | { kind: 'project-gallery'; index: number; src: string; label: string; preset: CropPresetId };

function createBlankSector(nextSortOrder: number): PortfolioSectorItem {
  return {
    id: '',
    label: '',
    subtitle: '',
    description: '',
    thumbnail: '',
    iconKey: 'layers',
    sortOrder: nextSortOrder,
    isPublished: true,
    isDeleted: false,
    preferredProjectId: '',
    isCustom: true,
  };
}

function createBlankProject(defaultSector: PortfolioSectorItem | undefined): ProjectItem {
  return {
    id: '',
    title: '',
    category: defaultSector?.id || 'product',
    categoryLabel: defaultSector?.label || 'Product Design',
    client: 'Internal Studio Commission',
    year: String(new Date().getFullYear()),
    heroImage: defaultSector?.thumbnail || '',
    removeHeroBackground: false,
    galleryImages: defaultSector?.thumbnail ? [defaultSector.thumbnail] : [],
    galleryRemoveBackground: defaultSector?.thumbnail ? [false] : [],
    summary: '',
    creativeRationale: '',
    deliverables: ['Master 3D Asset', '4K Studio Renders'],
    materials: ['PBR Metal & Polymer'],
    dimensions: '',
    software: ['Blender', 'Substance 3D'],
    technicalSpecs: {
      polycount: '120k quads',
      topologyType: 'Sub-D Clean Quads',
      textureResolution: '4K PBR',
      engineCompatibility: 'Unreal Engine 5 / Blender',
    },
    featured: false,
    isPublished: true,
    isDeleted: false,
    sortOrder: 0,
    isCustom: true,
  };
}

// Inline tag-array editor for Deliverables, Materials, and Software components
const TagArrayField: React.FC<{
  label: string;
  placeholder: string;
  items: string[];
  onChange: (next: string[]) => void;
}> = ({ label, placeholder, items, onChange }) => {
  const [draft, setDraft] = useState('');

  const handleAdd = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    if (items.length >= CMS_LIMITS.MAX_ARRAY_ITEMS) return;
    if (!items.includes(trimmed)) {
      onChange([...items, trimmed]);
    }
    setDraft('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
          {label}
        </label>
        <span className="text-[10px] font-mono text-[#626060] tabular-nums">
          {items.length}/{CMS_LIMITS.MAX_ARRAY_ITEMS}
        </span>
      </div>
      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={placeholder}
          className="flex-1 min-w-0 px-3 py-2 rounded-[8px] bg-[#0b0b0c] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] placeholder:text-[#525252] focus:outline-none"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="px-3 py-2 rounded-[8px] bg-[#1a191a] hover:bg-[#252425] border border-[#2f2e2f] text-xs font-mono text-[#fcfcfc] transition-colors shrink-0"
        >
          Add
        </button>
      </div>
      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {items.map((item, idx) => (
            <span
              key={`${item}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-[#171617] border border-[#2b2a2b] text-[11px] font-mono text-[#d4d2d2]"
            >
              <span>{item}</span>
              <button
                type="button"
                onClick={() => onChange(items.filter((_, i) => i !== idx))}
                aria-label={`Remove ${item}`}
                className="text-[#737373] hover:text-[#fe1e34] transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

export const CrmDashboardPage: React.FC<CrmDashboardPageProps> = ({
  onNavigate,
  onPreviewProject,
  onOpenProductPage,
  onOpenDownloadPreview,
}) => {
  const {
    allSectors,
    allProjects,
    clientRequests,
    cloudSectorCount,
    cloudProjectCount,
    remoteSectorIds,
    remoteProjectIds,
    isLoadingPortfolio,
    fetchError,
    authUser,
    authLoading,
    isAdmin,
    isConnected,
    isMutating,
    authError,
    syncError,
    gmailAccessToken,
    connectedGmailEmail,
    backgroundRelayActive,
    permanentRelayActive,
    isConnectingGmail,
    gmailError,
    defaultRecipientEmail,
    retrySync,
    signInWithGoogle,
    signOutAdmin,
    connectGmailAccount,
    disconnectGmail,
    testPermanentRelay,
    updateRelayRecipientEmail,
    sendClientRequestEmail,
    sendAllPendingClientRequests,
    updateClientRequestStatus,
    deleteClientRequest,
    saveSector,
    deleteSector,
    revertSectorToDefault,
    saveProject,
    deleteProject,
    revertProjectToDefault,
    seedDefaultSectorsToCloud,
    seedStarterCatalogToCloud,
    migrateAssetsToCloudinary,
    clearErrors,
  } = usePortfolioCms();

  const [activeTab, setActiveTab] = useState<CollectionTab>(() => {
    if (typeof window !== 'undefined' && window.location.hash.includes('tab=products')) {
      return 'products';
    }
    return 'sectors';
  });
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [requestFilterMode, setRequestFilterMode] = useState<RequestFilterMode>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Active editor state
  const [selectedSectorId, setSelectedSectorId] = useState<string | null>(null);
  const [sectorDraft, setSectorDraft] = useState<PortfolioSectorItem | null>(null);
  const [isCreatingSector, setIsCreatingSector] = useState<boolean>(false);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [projectDraft, setProjectDraft] = useState<ProjectItem | null>(null);
  const [isCreatingProject, setIsCreatingProject] = useState<boolean>(false);

  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
  const [gmailConfirmTarget, setGmailConfirmTarget] = useState<ClientRequestRecord | null>(null);
  const [batchConfirmRequests, setBatchConfirmRequests] = useState<ClientRequestRecord[]>([]);
  const [recipientEmailOverride, setRecipientEmailOverride] = useState<string>(
    defaultRecipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL
  );

  // Gallery URL input + image upload feedback
  const [newFrameUrl, setNewFrameUrl] = useState<string>('');
  const [uploadingImage, setUploadingImage] = useState<boolean>(false);
  const [migrationStatus, setMigrationStatus] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [imageEditTarget, setImageEditTarget] = useState<ImageEditTarget | null>(null);

  const sectorThumbFileInputRef = useRef<HTMLInputElement>(null);
  const heroFileInputRef = useRef<HTMLInputElement>(null);
  const galleryFileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4800);
  };

  const openImageEditor = (target: ImageEditTarget) => {
    if (!target.src.trim()) return;
    soundFX.playSelect();
    setImageEditTarget(target);
  };

  const handleApplyEditedImage = async (editedDataUrl: string) => {
    if (!imageEditTarget) return;
    const currentTarget = imageEditTarget;
    setImageEditTarget(null);

    if (!isAdmin) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) {
        showToast('error', 'Sign in with your Studio Admin account to upload edited assets to Cloudinary.');
        return;
      }
    }

    setUploadingImage(true);
    try {
      if (currentTarget.kind === 'sector-thumb' && sectorDraft) {
        const sectorKey = slugifyCmsId(sectorDraft.id || sectorDraft.label || 'sector', CMS_LIMITS.SECTOR_ID_MAX) || 'sector';
        const cloudinaryUrl = await uploadDataUrlOrUrlToCloudinary(
          editedDataUrl,
          `3drequests/sectors/${sectorKey}`,
          `${sectorKey}-edited`
        );
        setSectorDraft({ ...sectorDraft, thumbnail: cloudinaryUrl });
        showToast('success', 'Edited thumbnail uploaded to Cloudinary. Click Save & Publish to push live.');
      } else if (currentTarget.kind === 'project-hero' && projectDraft) {
        const projectKey = slugifyCmsId(projectDraft.id || projectDraft.title || 'project', CMS_LIMITS.PROJECT_ID_MAX) || 'project';
        const cloudinaryUrl = await uploadDataUrlOrUrlToCloudinary(
          editedDataUrl,
          `3drequests/projects/${projectKey}`,
          'hero-edited'
        );
        const oldHeroBase = stripCloudinaryAutoTransforms(currentTarget.src);
        const nextGallery = projectDraft.galleryImages.map((img) =>
          stripCloudinaryAutoTransforms(img) === oldHeroBase ? cloudinaryUrl : img
        );
        setProjectDraft({
          ...projectDraft,
          heroImage: cloudinaryUrl,
          galleryImages: nextGallery,
        });
        showToast('success', 'Edited hero cover uploaded to Cloudinary. Click Save & Publish to push live.');
      } else if (currentTarget.kind === 'project-gallery' && projectDraft) {
        const projectKey = slugifyCmsId(projectDraft.id || projectDraft.title || 'project', CMS_LIMITS.PROJECT_ID_MAX) || 'project';
        const cloudinaryUrl = await uploadDataUrlOrUrlToCloudinary(
          editedDataUrl,
          `3drequests/projects/${projectKey}`,
          `frame-${currentTarget.index + 1}-edited`
        );
        const oldUrlBase = stripCloudinaryAutoTransforms(
          projectDraft.galleryImages[currentTarget.index] || ''
        );
        const nextGallery = projectDraft.galleryImages.map((img, i) =>
          i === currentTarget.index ? cloudinaryUrl : img
        );
        setProjectDraft({
          ...projectDraft,
          galleryImages: nextGallery,
          heroImage:
            stripCloudinaryAutoTransforms(projectDraft.heroImage) === oldUrlBase
              ? cloudinaryUrl
              : projectDraft.heroImage,
        });
        showToast('success', 'Edited frame uploaded to Cloudinary. Click Save & Publish to push live.');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not upload edited image to Cloudinary.');
    } finally {
      setUploadingImage(false);
    }
  };

  // Initialize default selection once data is ready
  useEffect(() => {
    if (!isCreatingSector && !selectedSectorId && allSectors.length > 0) {
      setSelectedSectorId(allSectors[0].id);
      setSectorDraft({ ...allSectors[0] });
    }
  }, [allSectors, selectedSectorId, isCreatingSector]);

  useEffect(() => {
    if (!isCreatingProject && !selectedProjectId && allProjects.length > 0) {
      const first = allProjects[0];
      setSelectedProjectId(first.id);
      setProjectDraft({
        ...first,
        removeHeroBackground: Boolean(first.removeHeroBackground),
        galleryImages: [...first.galleryImages],
        galleryRemoveBackground: alignGalleryRemoveBackground(
          first.galleryRemoveBackground,
          first.galleryImages.length
        ),
        deliverables: [...first.deliverables],
        materials: [...first.materials],
        software: [...first.software],
        technicalSpecs: { ...first.technicalSpecs },
      });
    }
  }, [allProjects, selectedProjectId, isCreatingProject]);

  useEffect(() => {
    if (clientRequests.length === 0) {
      setSelectedRequestId(null);
      return;
    }
    if (!selectedRequestId || !clientRequests.some((r) => r.id === selectedRequestId)) {
      setSelectedRequestId(clientRequests[0].id);
    }
  }, [clientRequests, selectedRequestId]);

  // Project counts per sector
  const projectCountsBySector = useMemo(() => {
    const counts = new Map<string, number>();
    allProjects.forEach((p) => {
      counts.set(p.category, (counts.get(p.category) || 0) + 1);
    });
    return counts;
  }, [allProjects]);

  // Filtered sectors list
  const visibleSectors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allSectors.filter((s) => {
      if (filterMode === 'cloud' && !remoteSectorIds.has(s.id)) return false;
      if (filterMode === 'drafts' && s.isPublished) return false;
      if (!q) return true;
      return (
        s.label.toLowerCase().includes(q) ||
        s.subtitle.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
      );
    });
  }, [allSectors, filterMode, searchQuery, remoteSectorIds]);

  // Filtered projects list
  const visibleProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allProjects.filter((p) => {
      if (sectorFilter !== 'all' && p.category !== sectorFilter) return false;
      if (filterMode === 'cloud' && !remoteProjectIds.has(p.id)) return false;
      if (filterMode === 'drafts' && p.isPublished !== false) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.client.toLowerCase().includes(q) ||
        p.categoryLabel.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q) ||
        p.software.some((sw) => sw.toLowerCase().includes(q))
      );
    });
  }, [allProjects, sectorFilter, filterMode, searchQuery, remoteProjectIds]);

  const visibleRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clientRequests.filter((r) => {
      if (requestFilterMode === 'pending' && r.emailStatus !== 'pending') return false;
      if (requestFilterMode === 'sent' && r.emailStatus !== 'sent') return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.sectorLabel.toLowerCase().includes(q) ||
        r.referenceCode.toLowerCase().includes(q) ||
        r.projectDescription.toLowerCase().includes(q)
      );
    });
  }, [clientRequests, requestFilterMode, searchQuery]);

  const selectedRequest = useMemo(
    () => clientRequests.find((r) => r.id === selectedRequestId) || null,
    [clientRequests, selectedRequestId]
  );

  const pendingRequestCount = useMemo(
    () => clientRequests.filter((r) => r.emailStatus !== 'sent').length,
    [clientRequests]
  );

  // Quick-pick project thumbnails for the currently edited sector
  const sectorProjectThumbs = useMemo(() => {
    if (!sectorDraft) return [];
    const matches = allProjects.filter((p) => p.category === sectorDraft.id);
    const pool = matches.length > 0 ? matches : allProjects.slice(0, 8);
    return pool.slice(0, 8);
  }, [allProjects, sectorDraft]);

  const draftDocBytes = useMemo(() => {
    if (activeTab === 'projects' && projectDraft) {
      return estimateFirestoreDocBytes(projectDraft);
    }
    if (activeTab === 'sectors' && sectorDraft) {
      return estimateFirestoreDocBytes(sectorDraft);
    }
    return 0;
  }, [activeTab, projectDraft, sectorDraft]);

  const selectSector = (sector: PortfolioSectorItem) => {
    soundFX.playSelect();
    setIsCreatingSector(false);
    setConfirmDeleteKey(null);
    setSelectedSectorId(sector.id);
    setSectorDraft({ ...sector });
  };

  const startNewSector = () => {
    soundFX.playSelect();
    setActiveTab('sectors');
    setIsCreatingSector(true);
    setConfirmDeleteKey(null);
    setSelectedSectorId(null);
    setSectorDraft(createBlankSector(allSectors.length));
  };

  const selectProject = (project: ProjectItem) => {
    soundFX.playSelect();
    setIsCreatingProject(false);
    setConfirmDeleteKey(null);
    setSelectedProjectId(project.id);
    setProjectDraft({
      ...project,
      removeHeroBackground: Boolean(project.removeHeroBackground),
      galleryImages: [...project.galleryImages],
      galleryRemoveBackground: alignGalleryRemoveBackground(
        project.galleryRemoveBackground,
        project.galleryImages.length
      ),
      deliverables: [...project.deliverables],
      materials: [...project.materials],
      software: [...project.software],
      technicalSpecs: { ...project.technicalSpecs },
    });
  };

  const startNewProject = () => {
    soundFX.playSelect();
    setActiveTab('projects');
    setIsCreatingProject(true);
    setConfirmDeleteKey(null);
    setSelectedProjectId(null);
    const defaultSector =
      (sectorFilter !== 'all' ? allSectors.find((s) => s.id === sectorFilter) : undefined) ||
      allSectors[0];
    setProjectDraft(createBlankProject(defaultSector));
  };

  // Upload handlers (unsigned uploads directly to Cloudinary with automatic /f_auto,q_auto/ optimization)
  const handleSectorThumbUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !sectorDraft) return;
    if (!isAdmin) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) return;
    }
    setUploadingImage(true);
    try {
      const sectorKey =
        slugifyCmsId(sectorDraft.id || sectorDraft.label || 'sector', CMS_LIMITS.SECTOR_ID_MAX) ||
        'sector';
      const downloadUrl = await uploadImageFileToCloudinary(
        file,
        `3drequests/sectors/${sectorKey}`,
        `${sectorKey}-thumb`
      );
      setSectorDraft({ ...sectorDraft, thumbnail: downloadUrl });
      showToast('success', 'Thumbnail uploaded to Cloudinary. Click Save & Publish to push live.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Cloudinary upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleProjectHeroUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !projectDraft) return;
    if (!isAdmin) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) return;
    }
    setUploadingImage(true);
    try {
      const projectKey =
        slugifyCmsId(projectDraft.id || projectDraft.title || 'project', CMS_LIMITS.PROJECT_ID_MAX) ||
        'project';
      const downloadUrl = await uploadImageFileToCloudinary(
        file,
        `3drequests/projects/${projectKey}`,
        'hero'
      );
      const currentFlags = alignGalleryRemoveBackground(
        projectDraft.galleryRemoveBackground,
        projectDraft.galleryImages.length
      );
      const alreadyInGallery = projectDraft.galleryImages.some(
        (img) => stripCloudinaryAutoTransforms(img) === stripCloudinaryAutoTransforms(downloadUrl)
      );
      const nextGallery = alreadyInGallery
        ? projectDraft.galleryImages
        : [downloadUrl, ...projectDraft.galleryImages];
      const nextFlags = alreadyInGallery
        ? currentFlags
        : [Boolean(projectDraft.removeHeroBackground), ...currentFlags];
      setProjectDraft({
        ...projectDraft,
        heroImage: downloadUrl,
        galleryImages: nextGallery.slice(0, CMS_LIMITS.MAX_ARRAY_ITEMS),
        galleryRemoveBackground: nextFlags.slice(0, CMS_LIMITS.MAX_ARRAY_ITEMS),
      });
      showToast('success', 'Hero image uploaded to Cloudinary.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Hero upload to Cloudinary failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !projectDraft) return;
    if (!isAdmin) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) return;
    }
    setUploadingImage(true);
    try {
      const projectKey =
        slugifyCmsId(projectDraft.id || projectDraft.title || 'project', CMS_LIMITS.PROJECT_ID_MAX) ||
        'project';
      const added: string[] = [];
      for (let i = 0; i < files.length; i += 1) {
        if (projectDraft.galleryImages.length + added.length >= CMS_LIMITS.MAX_ARRAY_ITEMS) break;
        const downloadUrl = await uploadImageFileToCloudinary(
          files[i],
          `3drequests/projects/${projectKey}`,
          `frame-${projectDraft.galleryImages.length + added.length + 1}`
        );
        added.push(downloadUrl);
      }
      const currentFlags = alignGalleryRemoveBackground(
        projectDraft.galleryRemoveBackground,
        projectDraft.galleryImages.length
      );
      const nextGallery = [...projectDraft.galleryImages, ...added];
      const nextFlags = [...currentFlags, ...added.map(() => false)];
      setProjectDraft({
        ...projectDraft,
        heroImage: projectDraft.heroImage || nextGallery[0] || '',
        galleryImages: nextGallery,
        galleryRemoveBackground: nextFlags,
      });
      showToast(
        'success',
        `Uploaded ${added.length} frame${added.length === 1 ? '' : 's'} to Cloudinary.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gallery upload to Cloudinary failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleAddGalleryUrl = () => {
    if (!projectDraft) return;
    const trimmed = optimizeCloudinaryUrl(newFrameUrl.trim());
    if (!trimmed) return;
    if (projectDraft.galleryImages.length >= CMS_LIMITS.MAX_ARRAY_ITEMS) {
      showToast('error', `Maximum ${CMS_LIMITS.MAX_ARRAY_ITEMS} gallery frames per project.`);
      return;
    }
    const currentFlags = alignGalleryRemoveBackground(
      projectDraft.galleryRemoveBackground,
      projectDraft.galleryImages.length
    );
    const nextGallery = [...projectDraft.galleryImages, trimmed];
    setProjectDraft({
      ...projectDraft,
      heroImage: projectDraft.heroImage || trimmed,
      galleryImages: nextGallery,
      galleryRemoveBackground: [...currentFlags, false],
    });
    setNewFrameUrl('');
  };

  const toggleHeroRemoveBackground = (checked: boolean) => {
    if (!projectDraft) return;
    const heroBase = stripCloudinaryAutoTransforms(projectDraft.heroImage || '');
    const currentFlags = alignGalleryRemoveBackground(
      projectDraft.galleryRemoveBackground,
      projectDraft.galleryImages.length
    );
    const nextFlags = projectDraft.galleryImages.map((img, idx) =>
      heroBase && stripCloudinaryAutoTransforms(img) === heroBase ? checked : currentFlags[idx]
    );
    setProjectDraft({
      ...projectDraft,
      removeHeroBackground: checked,
      galleryRemoveBackground: nextFlags,
    });
  };

  const toggleGalleryRemoveBackground = (frameIndex: number, checked: boolean) => {
    if (!projectDraft) return;
    const currentFlags = alignGalleryRemoveBackground(
      projectDraft.galleryRemoveBackground,
      projectDraft.galleryImages.length
    );
    const nextFlags = currentFlags.map((flag, i) => (i === frameIndex ? checked : flag));
    const frameBase = stripCloudinaryAutoTransforms(projectDraft.galleryImages[frameIndex] || '');
    const heroBase = stripCloudinaryAutoTransforms(projectDraft.heroImage || '');
    const matchesHero = Boolean(frameBase && heroBase && frameBase === heroBase);
    setProjectDraft({
      ...projectDraft,
      removeHeroBackground: matchesHero ? checked : Boolean(projectDraft.removeHeroBackground),
      galleryRemoveBackground: nextFlags,
    });
  };

  // Save & Delete handlers
  const handleSaveSector = async () => {
    if (!sectorDraft) return;
    if (!isAdmin) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) return;
    }
    const computedId = isCreatingSector
      ? slugifyCmsId(sectorDraft.id || sectorDraft.label, CMS_LIMITS.SECTOR_ID_MAX)
      : sectorDraft.id;
    const result = await saveSector({ ...sectorDraft, id: computedId });
    if (result.ok && result.id) {
      soundFX.playPowerup(true);
      setIsCreatingSector(false);
      setSelectedSectorId(result.id);
      setSectorDraft({ ...sectorDraft, id: result.id, isOverridden: true });
      showToast('success', `Sector "${sectorDraft.label}" published live to Firebase.`);
    } else {
      showToast('error', result.error || 'Could not publish sector.');
    }
  };

  const handleDeleteSector = async () => {
    if (!sectorDraft || !sectorDraft.id) return;
    const key = `sector:${sectorDraft.id}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    const result = await deleteSector(sectorDraft.id);
    setConfirmDeleteKey(null);
    if (result.ok) {
      soundFX.playSelect();
      showToast('success', `Sector "${sectorDraft.label}" removed from live portfolio.`);
      const next = allSectors.find((s) => s.id !== sectorDraft.id) || null;
      setSelectedSectorId(next?.id || null);
      setSectorDraft(next ? { ...next } : null);
    } else {
      showToast('error', result.error || 'Could not remove sector.');
    }
  };

  const handleRevertSector = async () => {
    if (!sectorDraft?.id) return;
    const result = await revertSectorToDefault(sectorDraft.id);
    if (result.ok) {
      soundFX.playSelect();
      showToast('success', 'Reverted sector back to built-in studio defaults.');
      setSelectedSectorId(null);
    } else {
      showToast('error', result.error || 'Could not revert sector.');
    }
  };

  const handleSaveProject = async () => {
    if (!projectDraft) return;
    if (!isAdmin) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) return;
    }
    const computedId = isCreatingProject
      ? slugifyCmsId(projectDraft.id || projectDraft.title, CMS_LIMITS.PROJECT_ID_MAX)
      : projectDraft.id;
    const result = await saveProject({ ...projectDraft, id: computedId });
    if (result.ok && result.id) {
      soundFX.playPowerup(true);
      setIsCreatingProject(false);
      setSelectedProjectId(result.id);
      setProjectDraft({ ...projectDraft, id: result.id, isOverridden: true });
      showToast('success', `Project "${projectDraft.title}" published live to Firebase.`);
    } else {
      showToast('error', result.error || 'Could not publish project.');
    }
  };

  const handleDeleteProject = async () => {
    if (!projectDraft || !projectDraft.id) return;
    const key = `project:${projectDraft.id}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    const result = await deleteProject(projectDraft.id);
    setConfirmDeleteKey(null);
    if (result.ok) {
      soundFX.playSelect();
      showToast('success', `Project "${projectDraft.title}" removed from live portfolio.`);
      const next = allProjects.find((p) => p.id !== projectDraft.id) || null;
      setSelectedProjectId(next?.id || null);
      setProjectDraft(next ? { ...next } : null);
    } else {
      showToast('error', result.error || 'Could not delete project.');
    }
  };

  const handleRevertProject = async () => {
    if (!projectDraft?.id) return;
    const result = await revertProjectToDefault(projectDraft.id);
    if (result.ok) {
      soundFX.playSelect();
      showToast('success', 'Reverted project back to built-in studio archive version.');
      setSelectedProjectId(null);
    } else {
      showToast('error', result.error || 'Could not revert project.');
    }
  };

  const handleSeedSectors = async () => {
    const res = await seedDefaultSectorsToCloud();
    if (res.ok) {
      soundFX.playPowerup(true);
      showToast(
        'success',
        res.count && res.count > 0
          ? `Synced ${res.count} studio sectors into Firestore.`
          : 'All starter sectors are already synced in Firestore.'
      );
    } else {
      showToast('error', res.error || 'Sync failed.');
    }
  };

  const handleSeedStarterArchive = async () => {
    setMigrationStatus('Checking existing Firestore docs & importing only missing starter projects...');
    const res = await seedStarterCatalogToCloud((msg) => setMigrationStatus(msg));
    setMigrationStatus(null);
    if (res.ok) {
      soundFX.playPowerup(true);
      showToast(
        'success',
        `Imported ${res.sectorsAdded} missing sectors & ${res.projectsAdded} missing projects (preserved ${res.sectorsSkipped} existing sectors & ${res.projectsSkipped} existing projects untouched).`
      );
    } else {
      showToast(
        'error',
        res.error
          ? `${res.error} (Imported ${res.projectsAdded} before pause — click again to resume safely.)`
          : 'Starter catalog import failed.'
      );
    }
  };

  const handleMigrateAssetsToCloudinary = async () => {
    setMigrationStatus('Scanning Firestore documents for local/base64/non-Cloudinary images...');
    const res = await migrateAssetsToCloudinary((msg) => setMigrationStatus(msg));
    setMigrationStatus(null);
    if (res.ok) {
      soundFX.playPowerup(true);
      showToast(
        'success',
        res.uploadedImages > 0
          ? `Migrated ${res.uploadedImages} image${res.uploadedImages === 1 ? '' : 's'} to Cloudinary across ${res.updatedSectors} sectors & ${res.updatedProjects} projects.`
          : 'All Firestore sector and project images are already hosted on Cloudinary.'
      );
    } else {
      showToast('error', res.error || 'Cloudinary asset migration failed.');
    }
  };

  const unsentRequests = useMemo(
    () => clientRequests.filter((r) => r.emailStatus !== 'sent'),
    [clientRequests]
  );

  const handleConnectGmailFromCrm = async () => {
    const authRes = await connectGmailAccount();
    if (!authRes.ok) {
      showToast('error', authRes.error || 'Could not connect Gmail.');
      return;
    }
    if (unsentRequests.length > 0) {
      setBatchConfirmRequests(unsentRequests);
      setGmailConfirmTarget(null);
      showToast(
        'success',
        `Background Gmail Auto-Sender connected! Confirm below to send ${unsentRequests.length} existing unsent brief(s). Future client requests will auto-send immediately.`
      );
    } else {
      showToast(
        'success',
        'Background Gmail Auto-Sender connected! All new client requests will be emailed automatically — even when you close the site.'
      );
    }
  };

  const handleOpenGmailConfirm = async (req: ClientRequestRecord) => {
    const targetAddr = recipientEmailOverride.trim() || defaultRecipientEmail || DEFAULT_REQUEST_RECIPIENT_EMAIL;
    const preparedReq: ClientRequestRecord = { ...req, emailedTo: targetAddr };
    if (!permanentRelayActive && !gmailAccessToken) {
      const authRes = await connectGmailAccount();
      if (!authRes.ok) {
        showToast('error', authRes.error || 'Connect Gmail to send formatted request emails.');
        return;
      }
    }
    setBatchConfirmRequests([]);
    setGmailConfirmTarget(preparedReq);
  };

  const handleOpenBatchGmailConfirm = async () => {
    if (unsentRequests.length === 0) return;
    if (!permanentRelayActive && !gmailAccessToken) {
      await handleConnectGmailFromCrm();
      return;
    }
    setGmailConfirmTarget(null);
    setBatchConfirmRequests(unsentRequests);
  };

  const handleSaveTargetEmail = async () => {
    const res = await updateRelayRecipientEmail(recipientEmailOverride);
    if (res.ok) {
      showToast('success', `Target inbox saved: ${res.recipientEmail}`);
    } else {
      showToast('error', res.error || 'Could not save target email.');
    }
  };

  const handleTestPermanentRelay = async () => {
    const res = await testPermanentRelay(recipientEmailOverride);
    if (res.ok) {
      showToast('success', `Test email sent via 24/7 Studio SMTP to ${res.emailedTo}`);
    } else {
      showToast('error', res.error || '24/7 Studio SMTP test failed.');
    }
  };

  const handleConfirmSendGmail = async (recipientEmail: string) => {
    if (batchConfirmRequests.length > 0) {
      const batchRes = await sendAllPendingClientRequests(batchConfirmRequests, recipientEmail);
      setBatchConfirmRequests([]);
      if (batchRes.sentCount > 0) {
        soundFX.playPowerup(true);
        showToast(
          'success',
          `Sent ${batchRes.sentCount} formatted brief${batchRes.sentCount === 1 ? '' : 's'} via Gmail to ${recipientEmail}.`
        );
      }
      if (batchRes.failedCount > 0) {
        showToast('error', batchRes.error || `${batchRes.failedCount} email(s) failed to send.`);
      }
      return;
    }
    if (!gmailConfirmTarget) return;
    const res = await sendClientRequestEmail(gmailConfirmTarget, recipientEmail);
    if (res.ok) {
      soundFX.playPowerup(true);
      setGmailConfirmTarget(null);
      showToast(
        'success',
        `Formatted request email sent via Gmail to ${recipientEmail} (ID: ${res.messageId || 'sent'}).`
      );
    } else {
      showToast('error', res.error || 'Gmail delivery failed.');
    }
  };

  const handleDeleteRequest = async (requestId: string) => {
    const key = `request:${requestId}`;
    if (confirmDeleteKey !== key) {
      setConfirmDeleteKey(key);
      return;
    }
    const res = await deleteClientRequest(requestId);
    setConfirmDeleteKey(null);
    if (res.ok) {
      soundFX.playSelect();
      showToast('success', 'Client request removed from Firestore CRM.');
    } else {
      showToast('error', res.error || 'Could not remove request.');
    }
  };

  const docSizeKb = Math.round(draftDocBytes / 1024);
  const docSizeMaxKb = Math.round(CMS_LIMITS.MAX_DOC_BYTES / 1024);
  const docSizePercent = Math.min(100, Math.round((draftDocBytes / CMS_LIMITS.MAX_DOC_BYTES) * 100));

  return (
    <div className="relative min-h-screen bg-[#080808]/94 text-[#fcfcfc] pt-24 pb-16">
      <div className="max-w-[1520px] mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
        {/* TOP STUDIO COMMAND HEADER */}
        <header className="rounded-[14px] bg-[#100f10] border border-[#262525] p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.22em] text-[#fe1e34]">
              <Database className="w-3.5 h-3.5" />
              <span>3D REQUESTS // PORTFOLIO CMS</span>
              <span aria-hidden="true" className="text-[#4a4848]">/</span>
              <span className="text-[#9e9b9b]">
                {fetchError
                  ? 'FIRESTORE SYNC ERROR'
                  : isLoadingPortfolio
                    ? 'SYNCING FIRESTORE...'
                    : isConnected
                      ? 'FIREBASE LIVE'
                      : 'CONNECTING...'}
              </span>
            </div>
            <h1 className="font-display text-2xl sm:text-[28px] font-extrabold tracking-tight text-[#fcfcfc]">
              Studio Asset &amp; Collection Manager<span className="text-[#fe1e34]">.</span>
            </h1>
            <p className="text-xs text-[#9e9b9b] max-w-2xl">
              Firestore is the sole source of truth for all sectors and projects, with media uploaded directly to Cloudinary (auto-optimized via f_auto,q_auto).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Live Portfolio Jump Button */}
            <button
              type="button"
              onClick={() => {
                soundFX.playSelect();
                onNavigate('portfolio');
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[8px] bg-[#171617] hover:bg-[#222122] border border-[#2c2b2c] hover:border-[#fcfcfc]/30 text-[11px] font-mono uppercase tracking-[0.12em] text-[#fcfcfc] transition-colors whitespace-nowrap"
            >
              <span>View Live Portfolio</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[#fe1e34]" />
            </button>

            {/* Admin Cloud Sync, Starter Import & Cloudinary Migration */}
            {isAdmin && (
              <>
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={handleSeedSectors}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[8px] bg-[#171617] hover:bg-[#222122] border border-[#2c2b2c] hover:border-[#fe1e34]/60 text-[11px] font-mono uppercase tracking-[0.12em] text-[#d4d2d2] hover:text-[#fcfcfc] transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <CloudUpload className="w-3.5 h-3.5 text-[#fe1e34]" />
                  <span>Sync Sectors</span>
                </button>

                <button
                  type="button"
                  disabled={isMutating || Boolean(migrationStatus)}
                  onClick={handleSeedStarterArchive}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[8px] bg-[#171617] hover:bg-[#222122] border border-[#2c2b2c] hover:border-emerald-400/60 text-[11px] font-mono uppercase tracking-[0.12em] text-[#d4d2d2] hover:text-[#fcfcfc] transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Database className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Import Starter Archive</span>
                </button>

                <button
                  type="button"
                  disabled={isMutating || Boolean(migrationStatus)}
                  onClick={handleMigrateAssetsToCloudinary}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-[8px] bg-[#171617] hover:bg-[#222122] border border-[#2c2b2c] hover:border-cyan-400/60 text-[11px] font-mono uppercase tracking-[0.12em] text-[#d4d2d2] hover:text-[#fcfcfc] transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Cloud className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Migrate Assets to Cloudinary</span>
                </button>
              </>
            )}

            {/* Google Admin Auth Control */}
            {authLoading ? (
              <div className="px-3.5 py-2.5 rounded-[8px] bg-[#171617] border border-[#262525] text-[11px] font-mono text-[#8e8d8d]">
                Checking session...
              </div>
            ) : authUser ? (
              <div className="flex items-center gap-2.5 pl-3 pr-2 py-1.5 rounded-[8px] bg-[#151415] border border-[#2c2b2c]">
                <div className="text-right leading-tight">
                  <div className="text-[11px] font-mono text-[#fcfcfc] truncate max-w-[170px]">
                    {authUser.email}
                  </div>
                  <div
                    className={`text-[9px] font-mono uppercase tracking-[0.16em] ${
                      isAdmin ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    {isAdmin ? 'Verified Studio Admin' : 'Viewer Only (Not Admin)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={signOutAdmin}
                  title="Sign out"
                  className="p-2 rounded-[6px] bg-[#1e1d1e] hover:bg-[#fe1e34] text-[#d4d2d2] hover:text-white transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <GoogleSignInButton onClick={signInWithGoogle} label="Sign in with Google" />
            )}
          </div>
        </header>

        {/* AUTH / SYNC ALERTS OR TOASTS */}
        {!authLoading && !isAdmin && (
          <div className="rounded-[10px] bg-[#141112] border border-[#fe1e34]/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-xs text-[#d4d2d2]">
              <Lock className="w-4 h-4 text-[#fe1e34] shrink-0 mt-0.5 sm:mt-0" />
              <span>
                {authUser
                  ? `Signed in as ${authUser.email}, which does not have Studio Admin write permissions.`
                  : 'Preview mode active — browse and stage edits below, then sign in with your Studio Admin Google account to publish live & manage Gmail requests.'}
              </span>
            </div>
            {!authUser && (
              <GoogleSignInButton
                compact
                onClick={signInWithGoogle}
                label="Sign in with Google"
              />
            )}
          </div>
        )}

        {(migrationStatus || fetchError || authError || syncError || gmailError) && (
          <div
            className={`rounded-[10px] px-4 py-3 border flex items-center justify-between gap-3 text-xs font-mono ${
              migrationStatus
                ? 'bg-cyan-950/40 border-cyan-500/40 text-cyan-200'
                : 'bg-red-950/40 border-[#fe1e34]/50 text-red-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {migrationStatus ? (
                <Cloud className="w-4 h-4 text-cyan-400 shrink-0 animate-pulse" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#fe1e34] shrink-0" />
              )}
              <span>{migrationStatus || fetchError || gmailError || authError || syncError}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {fetchError && (
                <button
                  type="button"
                  onClick={retrySync}
                  className="px-2.5 py-1 rounded bg-[#fe1e34] text-white text-[10px] font-bold uppercase tracking-wider"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={clearErrors}
                className="text-current opacity-70 hover:opacity-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {toast && (
          <div
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`fixed bottom-5 right-5 z-[140] max-w-md rounded-[10px] px-4 py-3 border shadow-2xl flex items-center justify-between gap-3 text-xs font-mono backdrop-blur-md ${
              toast.type === 'success'
                ? 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100'
                : 'bg-red-950/95 border-[#fe1e34]/60 text-red-100'
            }`}
          >
            <div className="flex items-center gap-2">
              {toast.type === 'success' ? (
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <Sparkles className="w-4 h-4 text-[#fe1e34] shrink-0" />
              )}
              <span>{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-current opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              aria-label="Dismiss notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* COMPACT KPI METRIC STRIP */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-[10px] bg-[#100f10] border border-[#242324] px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#7a7878]">
                Active Sectors
              </div>
              <div className="font-display text-2xl font-bold tabular-nums text-[#fcfcfc]">
                {allSectors.length}
              </div>
            </div>
            <Layers className="w-5 h-5 text-[#fe1e34]" />
          </div>

          <div className="rounded-[10px] bg-[#100f10] border border-[#242324] px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#7a7878]">
                Catalog Projects
              </div>
              <div className="font-display text-2xl font-bold tabular-nums text-[#fcfcfc]">
                {allProjects.length}
              </div>
            </div>
            <FolderKanban className="w-5 h-5 text-[#fe1e34]" />
          </div>

          <div className="rounded-[10px] bg-[#100f10] border border-[#242324] px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#7a7878]">
                Cloud Overrides
              </div>
              <div className="font-display text-2xl font-bold tabular-nums text-[#fcfcfc]">
                {cloudSectorCount + cloudProjectCount}
              </div>
            </div>
            <Cloud className="w-5 h-5 text-emerald-400" />
          </div>

          <div className="rounded-[10px] bg-[#100f10] border border-[#242324] px-4 py-3 flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#7a7878]">
                Unpublished Drafts
              </div>
              <div className="font-display text-2xl font-bold tabular-nums text-[#fcfcfc]">
                {allSectors.filter((s) => !s.isPublished).length +
                  allProjects.filter((p) => p.isPublished === false).length}
              </div>
            </div>
            <EyeOff className="w-5 h-5 text-[#9e9b9b]" />
          </div>
        </div>

        {/* =====================================================================
            WEBFLOW-STYLE 3-PANE CMS WORKSPACE
           ===================================================================== */}
        <div className="grid grid-cols-1 lg:grid-cols-[240px_320px_minmax(0,1fr)] xl:grid-cols-[250px_350px_minmax(0,1fr)] gap-4 items-start">
          {/* PANE 1: COLLECTIONS & SECTOR FILTER SIDEBAR */}
          <aside className="rounded-[14px] bg-[#100f10] border border-[#262525] p-3.5 space-y-5">
            {/* Collection Switcher */}
            <div className="space-y-1.5">
              <div className="px-2 text-[10px] font-mono uppercase tracking-[0.2em] text-[#6d6b6b]">
                CMS Collections
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playSelect();
                  setActiveTab('sectors');
                  setConfirmDeleteKey(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[8px] text-xs font-mono transition-colors ${
                  activeTab === 'sectors'
                    ? 'bg-[#fe1e34]/15 border border-[#fe1e34] text-[#fcfcfc] font-semibold'
                    : 'bg-transparent border border-transparent text-[#b5b2b2] hover:bg-[#171617] hover:text-[#fcfcfc]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-[#fe1e34]" />
                  <span>Portfolio Sectors</span>
                </span>
                <span className="tabular-nums text-[10px] text-[#9e9b9b]">{allSectors.length}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playSelect();
                  setActiveTab('projects');
                  setConfirmDeleteKey(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[8px] text-xs font-mono transition-colors ${
                  activeTab === 'projects'
                    ? 'bg-[#fe1e34]/15 border border-[#fe1e34] text-[#fcfcfc] font-semibold'
                    : 'bg-transparent border border-transparent text-[#b5b2b2] hover:bg-[#171617] hover:text-[#fcfcfc]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <FolderKanban className="w-3.5 h-3.5 text-[#fe1e34]" />
                  <span>Sector Projects</span>
                </span>
                <span className="tabular-nums text-[10px] text-[#9e9b9b]">{allProjects.length}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playSelect();
                  setActiveTab('requests');
                  setConfirmDeleteKey(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[8px] text-xs font-mono transition-colors ${
                  activeTab === 'requests'
                    ? 'bg-[#fe1e34]/15 border border-[#fe1e34] text-[#fcfcfc] font-semibold'
                    : 'bg-transparent border border-transparent text-[#b5b2b2] hover:bg-[#171617] hover:text-[#fcfcfc]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#fe1e34]" />
                  <span>Requests &amp; Gmail</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  {pendingRequestCount > 0 && (
                    <span className="w-1.5 h-1.5 rounded-full bg-[#fe1e34]" />
                  )}
                  <span className="tabular-nums text-[10px] text-[#9e9b9b]">
                    {clientRequests.length}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFX.playSelect();
                  setActiveTab('products');
                  setConfirmDeleteKey(null);
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-[8px] text-xs font-mono transition-colors ${
                  activeTab === 'products'
                    ? 'bg-[#fe1e34]/15 border border-[#fe1e34] text-[#fcfcfc] font-semibold'
                    : 'bg-transparent border border-transparent text-[#b5b2b2] hover:bg-[#171617] hover:text-[#fcfcfc]'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Box className="w-3.5 h-3.5 text-[#22d3ee]" />
                  <span>3D Products</span>
                </span>
                <span className="text-[9px] uppercase tracking-wider text-[#22d3ee]">NEW</span>
              </button>
            </div>

            {/* Quick Create Actions */}
            <div className="space-y-2 pt-2 border-t border-[#222122]">
              <div className="px-2 text-[10px] font-mono uppercase tracking-[0.2em] text-[#6d6b6b]">
                Quick Create
              </div>
              <button
                type="button"
                onClick={() => {
                  soundFX.playSelect();
                  setActiveTab('products');
                  setConfirmDeleteKey(null);
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-[8px] bg-[#22d3ee]/15 hover:bg-[#22d3ee]/25 border border-[#22d3ee]/45 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#e0fbff] transition-colors"
              >
                <Box className="w-3.5 h-3.5 text-[#22d3ee]" />
                <span>Create 3D Product</span>
              </button>
              <button
                type="button"
                onClick={startNewSector}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-[8px] bg-[#171617] hover:bg-[#222122] border border-[#2c2b2c] hover:border-[#fe1e34] text-[11px] font-mono uppercase tracking-wider text-[#fcfcfc] transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-[#fe1e34]" />
                <span>New Sector</span>
              </button>
              <button
                type="button"
                onClick={startNewProject}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-[11px] font-mono font-semibold uppercase tracking-wider text-white transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Project</span>
              </button>
            </div>

            {/* Sector Scope Filter for Projects */}
            <div className="space-y-1 pt-2 border-t border-[#222122]">
              <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-[0.2em] text-[#6d6b6b]">
                Filter Projects By Sector
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('projects');
                  setSectorFilter('all');
                }}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-[6px] text-[11px] font-mono transition-colors ${
                  activeTab === 'projects' && sectorFilter === 'all'
                    ? 'bg-[#1c1b1c] text-[#fcfcfc] font-semibold'
                    : 'text-[#8e8d8d] hover:text-[#fcfcfc] hover:bg-[#151415]'
                }`}
              >
                <span className="truncate">All Sectors</span>
                <span className="tabular-nums text-[10px]">{allProjects.length}</span>
              </button>
              <div className="max-h-[300px] overflow-y-auto space-y-0.5 pr-0.5">
                {allSectors.map((sector) => {
                  const count = projectCountsBySector.get(sector.id) || 0;
                  const active = activeTab === 'projects' && sectorFilter === sector.id;
                  return (
                    <button
                      key={sector.id}
                      type="button"
                      onClick={() => {
                        setActiveTab('projects');
                        setSectorFilter(sector.id);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[6px] text-[11px] font-mono transition-colors ${
                        active
                          ? 'bg-[#1c1b1c] text-[#fcfcfc] font-semibold border-l-2 border-[#fe1e34]'
                          : 'text-[#8e8d8d] hover:text-[#fcfcfc] hover:bg-[#151415]'
                      }`}
                    >
                      <span className="truncate text-left">{sector.label}</span>
                      <span className="tabular-nums text-[10px] shrink-0">{count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {activeTab === 'products' ? (
            <CrmProductsPanel
              isAdmin={isAdmin}
              workspaceToken={gmailAccessToken}
              connectedEmail={connectedGmailEmail}
              isConnectingWorkspace={isConnectingGmail}
              onConnectWorkspace={connectGmailAccount}
              onOpenProductPage={(slug) => {
                if (onOpenProductPage) {
                  onOpenProductPage(slug);
                } else {
                  window.location.hash = `product/${encodeURIComponent(slug)}`;
                }
              }}
              onOpenDownloadPreview={(slug) => {
                if (onOpenDownloadPreview) {
                  onOpenDownloadPreview(slug);
                } else {
                  window.location.hash = `download/${encodeURIComponent(slug)}?order=PREVIEW-${Date.now()}`;
                }
              }}
              onToast={showToast}
            />
          ) : (
            <>
              {/* PANE 2: COLLECTION ITEMS LIST */}
              <section className="rounded-[14px] bg-[#100f10] border border-[#262525] flex flex-col overflow-hidden lg:max-h-[calc(100vh-220px)]">
            <div className="p-3.5 border-b border-[#222122] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-[0.14em] text-[#fcfcfc] font-semibold">
                  {activeTab === 'sectors'
                    ? `Sectors (${visibleSectors.length})`
                    : activeTab === 'projects'
                    ? `Projects (${visibleProjects.length})`
                    : `Requests (${visibleRequests.length})`}
                </span>
                {activeTab === 'requests' ? (
                  <div className="flex items-center gap-1 bg-[#171617] p-0.5 rounded-[6px] border border-[#262525]">
                    {(['all', 'pending', 'sent'] as RequestFilterMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setRequestFilterMode(mode)}
                        className={`px-2 py-0.5 rounded-[4px] text-[9px] font-mono uppercase transition-colors ${
                          requestFilterMode === mode
                            ? 'bg-[#fe1e34] text-white font-semibold'
                            : 'text-[#8e8d8d] hover:text-[#fcfcfc]'
                        }`}
                      >
                        {mode === 'pending' ? 'unsent' : mode}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-1 bg-[#171617] p-0.5 rounded-[6px] border border-[#262525]">
                    {(['all', 'cloud', 'drafts'] as FilterMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setFilterMode(mode)}
                        className={`px-2 py-0.5 rounded-[4px] text-[9px] font-mono uppercase transition-colors ${
                          filterMode === mode
                            ? 'bg-[#fe1e34] text-white font-semibold'
                            : 'text-[#8e8d8d] hover:text-[#fcfcfc]'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#666] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    activeTab === 'sectors'
                      ? 'Search sectors...'
                      : activeTab === 'projects'
                      ? 'Search projects, client, software...'
                      : 'Search client, sector, ref #...'
                  }
                  className="w-full pl-8 pr-8 py-2 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] placeholder:text-[#525252] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737373] hover:text-[#fcfcfc]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y divide-[#1c1b1c] overflow-y-auto max-h-[420px] lg:max-h-none flex-1">
              {activeTab === 'requests' ? (
                visibleRequests.length === 0 ? (
                  <div className="p-8 text-center space-y-2 text-xs font-mono text-[#737373]">
                    <Inbox className="w-6 h-6 text-[#fe1e34] mx-auto opacity-80" />
                    <p>
                      {isAdmin
                        ? 'No client requests logged yet. Submissions from the Contact Form and 5-Step Configurator appear here.'
                        : 'Sign in with your Studio Admin Google account to view incoming client requests.'}
                    </p>
                  </div>
                ) : (
                  visibleRequests.map((req) => {
                    const isSelected = selectedRequestId === req.id;
                    return (
                      <button
                        key={req.id}
                        type="button"
                        onClick={() => {
                          soundFX.playSelect();
                          setSelectedRequestId(req.id);
                          setConfirmDeleteKey(null);
                        }}
                        className={`w-full p-3.5 text-left transition-colors space-y-1 ${
                          isSelected
                            ? 'bg-[#1b1415] border-l-2 border-[#fe1e34]'
                            : 'hover:bg-[#151415]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#fcfcfc] truncate">
                            {req.name}
                          </span>
                          <span
                            className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded shrink-0 ${
                              req.emailStatus === 'sent'
                                ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                                : req.emailStatus === 'failed'
                                ? 'bg-red-950/60 text-red-300 border border-red-500/30'
                                : 'bg-amber-950/60 text-amber-300 border border-amber-500/30'
                            }`}
                          >
                            {req.emailStatus === 'sent'
                              ? 'SENT'
                              : req.emailStatus === 'failed'
                              ? 'FAILED'
                              : 'READY'}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#9e9b9b]">
                          <span className="truncate">{req.sectorLabel}</span>
                          <span className="text-[#fe1e34] shrink-0">{req.referenceCode}</span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#6e6b6b]">
                          <span className="truncate">{req.budgetRange}</span>
                          <span className="shrink-0 uppercase">{req.status}</span>
                        </div>
                      </button>
                    );
                  })
                )
              ) : activeTab === 'sectors' ? (
                isLoadingPortfolio && allSectors.length === 0 ? (
                  <div className="p-3 space-y-2.5">
                    {Array.from({ length: 5 }).map((_, idx) => (
                      <div
                        key={`crm-sector-skel-${idx}`}
                        className="flex items-center gap-3 p-2.5 rounded-[8px] bg-[#151415] animate-pulse"
                      >
                        <div className="w-12 h-10 rounded-[6px] bg-white/10 shrink-0" />
                        <div className="flex-1 space-y-1.5">
                          <div className="h-3 w-2/3 rounded bg-white/10" />
                          <div className="h-2.5 w-1/2 rounded bg-white/[0.06]" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : visibleSectors.length === 0 ? (
                  <div className="p-8 text-center text-xs font-mono text-[#737373]">
                    {allSectors.length === 0
                      ? 'No sectors in Firestore yet. Sign in as Studio Admin and click "Import Starter Archive" or "Sync Sectors".'
                      : 'No sectors match your filter.'}
                  </div>
                ) : (
                  visibleSectors.map((sector) => {
                    const isSelected = !isCreatingSector && selectedSectorId === sector.id;
                    const count = projectCountsBySector.get(sector.id) || 0;
                    const inCloud = remoteSectorIds.has(sector.id);
                    return (
                      <button
                        key={sector.id}
                        type="button"
                        onClick={() => selectSector(sector)}
                        className={`w-full p-3 flex items-center gap-3 text-left transition-colors ${
                          isSelected
                            ? 'bg-[#1b1415] border-l-2 border-[#fe1e34]'
                            : 'hover:bg-[#151415]'
                        }`}
                      >
                        <div className="w-12 h-10 rounded-[6px] overflow-hidden bg-[#0a0a0a] border border-[#262525] shrink-0">
                          {sector.thumbnail ? (
                            <img
                              src={sector.thumbnail}
                              alt={sector.label}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#fcfcfc] truncate">
                              {sector.label}
                            </span>
                            <span className="text-[10px] font-mono text-[#8e8d8d] tabular-nums shrink-0">
                              #{String(sector.sortOrder + 1).padStart(2, '0')}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5 text-[10px] font-mono text-[#7d7b7b]">
                            <span className="truncate">{sector.subtitle || sector.id}</span>
                            <span className="shrink-0 tabular-nums">{count} works</span>
                          </div>
                          <div className="flex items-center gap-2 mt-1 text-[9px] font-mono uppercase">
                            <span className={sector.isPublished ? 'text-emerald-400' : 'text-amber-400'}>
                              {sector.isPublished ? 'Live' : 'Draft'}
                            </span>
                            {inCloud && <span className="text-[#fe1e34]">· Cloud</span>}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )
              ) : isLoadingPortfolio && allProjects.length === 0 ? (
                <div className="p-3 space-y-2.5">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={`crm-proj-skel-${idx}`}
                      className="flex items-center gap-3 p-2.5 rounded-[8px] bg-[#151415] animate-pulse"
                    >
                      <div className="w-12 h-10 rounded-[6px] bg-white/10 shrink-0" />
                      <div className="flex-1 space-y-1.5">
                        <div className="h-3 w-3/4 rounded bg-white/10" />
                        <div className="h-2.5 w-1/2 rounded bg-white/[0.06]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleProjects.length === 0 ? (
                <div className="p-8 text-center text-xs font-mono text-[#737373]">
                  {allProjects.length === 0
                    ? 'No projects in Firestore yet. Click "Import Starter Archive" or "New Project".'
                    : 'No projects match this filter.'}
                </div>
              ) : (
                visibleProjects.slice(0, 120).map((project) => {
                  const isSelected = !isCreatingProject && selectedProjectId === project.id;
                  const inCloud = remoteProjectIds.has(project.id);
                  return (
                    <button
                      key={project.id}
                      type="button"
                      onClick={() => selectProject(project)}
                      className={`w-full p-3 flex items-center gap-3 text-left transition-colors ${
                        isSelected
                          ? 'bg-[#1b1415] border-l-2 border-[#fe1e34]'
                          : 'hover:bg-[#151415]'
                      }`}
                    >
                      <div className="w-12 h-10 rounded-[6px] overflow-hidden bg-[#0a0a0a] border border-[#262525] shrink-0">
                        {project.heroImage ? (
                          <img
                            src={project.heroImage}
                            alt={project.title}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        ) : null}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-[#fcfcfc] truncate">
                            {project.title}
                          </span>
                          {project.featured && (
                            <Star className="w-3 h-3 text-[#fe1e34] fill-[#fe1e34] shrink-0" />
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 mt-0.5 text-[10px] font-mono text-[#7d7b7b]">
                          <span className="truncate">{project.categoryLabel}</span>
                          <span className="shrink-0 tabular-nums">
                            {project.galleryImages.length} pics
                          </span>
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[9px] font-mono uppercase">
                          <span
                            className={
                              project.isPublished !== false ? 'text-emerald-400' : 'text-amber-400'
                            }
                          >
                            {project.isPublished !== false ? 'Live' : 'Draft'}
                          </span>
                          {inCloud && <span className="text-[#fe1e34]">· Cloud</span>}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </section>

          {/* PANE 3: LIVE INSPECTOR & ASSET EDITOR */}
          <section className="rounded-[14px] bg-[#100f10] border border-[#262525] overflow-hidden">
            {activeTab === 'sectors' && sectorDraft ? (
              <div key="sector-inspector" className="divide-y divide-[#222122]">
                {/* Inspector Header */}
                <div className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#131213]">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#fe1e34]">
                      {isCreatingSector ? 'NEW SECTOR COLLECTION ITEM' : `SECTOR // ${sectorDraft.id}`}
                    </div>
                    <h2 className="font-display text-xl font-bold text-[#fcfcfc] truncate">
                      {sectorDraft.label || 'Untitled Sector'}
                    </h2>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                    {!isCreatingSector && !sectorDraft.isCustom && remoteSectorIds.has(sectorDraft.id) && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={handleRevertSector}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#1a191a] hover:bg-[#242324] border border-[#2d2c2d] text-[11px] font-mono text-[#b5b2b2] hover:text-[#fcfcfc] transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Revert Default</span>
                      </button>
                    )}

                    {!isCreatingSector && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={handleDeleteSector}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border text-[11px] font-mono transition-colors whitespace-nowrap ${
                          confirmDeleteKey === `sector:${sectorDraft.id}`
                            ? 'bg-red-600 border-red-500 text-white font-semibold'
                            : 'bg-[#1a1415] hover:bg-red-950/60 border-[#382325] text-red-300'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {confirmDeleteKey === `sector:${sectorDraft.id}`
                            ? 'Confirm Remove'
                            : 'Remove'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isMutating || uploadingImage}
                      onClick={handleSaveSector}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-[11px] font-mono font-semibold uppercase tracking-[0.12em] transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isMutating ? 'Publishing...' : 'Save & Publish'}</span>
                    </button>
                  </div>
                </div>

                {/* Sector Form + Live Fan Card Preview */}
                <div className="p-4 sm:p-6 grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_250px] gap-6">
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                          Sector Display Name
                        </label>
                        <input
                          type="text"
                          value={sectorDraft.label ?? ''}
                          maxLength={CMS_LIMITS.SECTOR_LABEL_MAX}
                          onChange={(e) => {
                            const label = e.target.value;
                            setSectorDraft({
                              ...sectorDraft,
                              label,
                              id: isCreatingSector
                                ? slugifyCmsId(label, CMS_LIMITS.SECTOR_ID_MAX)
                                : sectorDraft.id,
                            });
                          }}
                          placeholder="e.g. Automotive & Mobility"
                          className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-sm text-[#fcfcfc] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                          Sector Slug ID
                        </label>
                        <input
                          type="text"
                          value={sectorDraft.id ?? ''}
                          disabled={!isCreatingSector}
                          maxLength={CMS_LIMITS.SECTOR_ID_MAX}
                          onChange={(e) =>
                            setSectorDraft({
                              ...sectorDraft,
                              id: slugifyCmsId(e.target.value, CMS_LIMITS.SECTOR_ID_MAX),
                            })
                          }
                          placeholder="automotive-mobility"
                          className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#d4d2d2] disabled:opacity-55 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                          Subtitle Descriptor
                        </label>
                        <input
                          type="text"
                          value={sectorDraft.subtitle ?? ''}
                          maxLength={CMS_LIMITS.SECTOR_SUBTITLE_MAX}
                          onChange={(e) =>
                            setSectorDraft({ ...sectorDraft, subtitle: e.target.value })
                          }
                          placeholder="e.g. Hardware & CMF"
                          className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                        />
                      </div>

                      <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3">
                        <div className="space-y-1.5">
                          <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                            Order
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={999}
                            value={sectorDraft.sortOrder ?? 0}
                            onChange={(e) =>
                              setSectorDraft({
                                ...sectorDraft,
                                sortOrder: Math.max(0, Math.min(999, Number(e.target.value) || 0)),
                              })
                            }
                            className="w-full px-3 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono tabular-nums text-[#fcfcfc] focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                            Tile Icon
                          </label>
                          <select
                            value={sectorDraft.iconKey ?? 'layers'}
                            onChange={(e) =>
                              setSectorDraft({
                                ...sectorDraft,
                                iconKey: e.target.value as SectorIconKey,
                              })
                            }
                            className="w-full px-2.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                          >
                            {SECTOR_ICON_OPTIONS.map((opt) => (
                              <option key={opt.key} value={opt.key}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                        Editorial Description
                      </label>
                      <textarea
                        rows={2}
                        value={sectorDraft.description ?? ''}
                        maxLength={CMS_LIMITS.SECTOR_DESC_MAX}
                        onChange={(e) =>
                          setSectorDraft({ ...sectorDraft, description: e.target.value })
                        }
                        placeholder="Short overview of this discipline's deliverables and craft..."
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs text-[#fcfcfc] focus:outline-none resize-y"
                      />
                    </div>

                    {/* Publish Status Toggle */}
                    <div className="flex items-center justify-between p-3.5 rounded-[10px] bg-[#0b0b0c] border border-[#222122]">
                      <div>
                        <div className="text-xs font-semibold text-[#fcfcfc]">
                          Published on Live Portfolio
                        </div>
                        <div className="text-[11px] text-[#7d7b7b]">
                          Toggle off to hide this sector from the Discipline Fan and public navigation.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setSectorDraft({ ...sectorDraft, isPublished: !sectorDraft.isPublished })
                        }
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] text-[10px] font-mono uppercase font-semibold transition-colors ${
                          sectorDraft.isPublished
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-[#1a191a] text-[#8e8d8d] border border-[#2d2c2d]'
                        }`}
                      >
                        {sectorDraft.isPublished ? (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>Published</span>
                          </>
                        ) : (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>Draft</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Sector Thumbnail Controls */}
                    <div className="space-y-3 pt-2 border-t border-[#222122]">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                          Sector Thumbnail Image (Fan Card Cover)
                        </label>
                        <input
                          ref={sectorThumbFileInputRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleSectorThumbUpload}
                          className="hidden"
                        />
                        <div className="flex items-center gap-1.5">
                          {sectorDraft.thumbnail && (
                            <button
                              type="button"
                              onClick={() =>
                                openImageEditor({
                                  kind: 'sector-thumb',
                                  src: sectorDraft.thumbnail,
                                  label: `${sectorDraft.label || 'Sector'} // Fan Cover`,
                                  preset: '3:4',
                                })
                              }
                              title="Crop, reposition, or remove background"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[6px] bg-[#1a191a] hover:bg-[#fe1e34] border border-[#302f30] hover:border-[#fe1e34] text-[10px] font-mono uppercase tracking-wider text-[#fcfcfc] transition-colors"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={uploadingImage}
                            onClick={() => sectorThumbFileInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#1a191a] hover:bg-[#262526] border border-[#302f30] text-[10px] font-mono uppercase tracking-wider text-[#fcfcfc] transition-colors"
                          >
                            <Upload className="w-3 h-3 text-[#fe1e34]" />
                            <span>{uploadingImage ? 'Uploading...' : 'Upload to Cloudinary'}</span>
                          </button>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={sectorDraft.thumbnail ?? ''}
                        onChange={(e) =>
                          setSectorDraft({ ...sectorDraft, thumbnail: e.target.value })
                        }
                        placeholder="https://res.cloudinary.com/scp4btzq/... or https://..."
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#d4d2d2] focus:outline-none"
                      />

                      {/* Quick-pick from existing sector projects */}
                      {sectorProjectThumbs.length > 0 && (
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-mono text-[#6e6c6c]">
                            Or pick a cover frame from projects in this sector:
                          </div>
                          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                            {sectorProjectThumbs.map((proj) => {
                              const active =
                                Boolean(sectorDraft.thumbnail) &&
                                stripCloudinaryAutoTransforms(sectorDraft.thumbnail) ===
                                  stripCloudinaryAutoTransforms(proj.heroImage);
                              return (
                                <button
                                  key={proj.id}
                                  type="button"
                                  onClick={() =>
                                    setSectorDraft({
                                      ...sectorDraft,
                                      thumbnail: proj.heroImage,
                                      preferredProjectId: proj.id,
                                    })
                                  }
                                  title={proj.title}
                                  className={`aspect-square rounded-[6px] overflow-hidden border transition-all ${
                                    proj.removeHeroBackground
                                      ? 'bg-[radial-gradient(#2c2b2c_1px,transparent_1px)] [background-size:8px_8px] bg-[#161617]'
                                      : 'bg-[#0b0b0c]'
                                  } ${
                                    active
                                      ? 'border-[#fe1e34] ring-1 ring-[#fe1e34]'
                                      : 'border-[#262525] hover:border-[#fcfcfc]/50 opacity-80 hover:opacity-100'
                                  }`}
                                >
                                  <img
                                    src={optimizeCloudinaryUrl(
                                      proj.heroImage,
                                      Boolean(proj.removeHeroBackground)
                                    )}
                                    alt={proj.title}
                                    loading="lazy"
                                    decoding="async"
                                    className={`w-full h-full ${
                                      proj.removeHeroBackground ? 'object-contain' : 'object-cover'
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Live Discipline Fan Card Preview */}
                  {(() => {
                    const resolvedPreviewThumb =
                      applyProjectBgRemovalToSectors([sectorDraft], allProjects)[0]?.thumbnail ||
                      '';
                    const previewIsCutout = resolvedPreviewThumb.includes('/e_background_removal/');
                    return (
                  <div className="space-y-2.5">
                    <div className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#7d7b7b]">
                      Live Fan Card Preview
                    </div>
                    <div
                      className={`relative group w-full max-w-[230px] aspect-[3/4] rounded-[18px] overflow-hidden border border-[#fe1e34]/70 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] ${
                        previewIsCutout
                          ? 'bg-gradient-to-b from-[#1a191f] via-[#111014] to-[#08080a]'
                          : 'bg-[#0b0b0c]'
                      }`}
                    >
                      {resolvedPreviewThumb ? (
                        <img
                          src={resolvedPreviewThumb}
                          alt={sectorDraft.label}
                          loading="lazy"
                          decoding="async"
                          className={`w-full h-full ${
                            previewIsCutout ? 'object-contain p-3' : 'object-cover'
                          }`}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-xs font-mono text-[#525252]">
                          No Thumbnail
                        </div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent pointer-events-none" />
                      <div className="absolute top-3 left-3 right-3 flex items-center justify-between text-[10px] font-mono pointer-events-none">
                        <span className="px-2 py-0.5 rounded-[4px] bg-black/65 border border-white/15 text-[#fcfcfc]">
                          {String(sectorDraft.sortOrder + 1).padStart(2, '0')}
                        </span>
                        <span className="px-2 py-0.5 rounded-[4px] bg-[#fe1e34] text-white font-bold tabular-nums">
                          {projectCountsBySector.get(sectorDraft.id) || 0} WORKS
                        </span>
                      </div>
                      <div className="absolute bottom-3.5 left-3.5 right-12 space-y-0.5 pointer-events-none">
                        <div className="font-display text-base font-bold text-[#fcfcfc] leading-tight">
                          {sectorDraft.label || 'Sector Title'}
                        </div>
                        <div className="text-[10px] font-mono text-[#b5b2b2] uppercase tracking-wider">
                          {sectorDraft.subtitle || 'Discipline Subtitle'}
                        </div>
                      </div>
                      {sectorDraft.thumbnail && (
                        <button
                          type="button"
                          data-testid="edit-sector-thumb-btn"
                          aria-label="Edit sector thumbnail"
                          title="Crop, reposition, or remove background"
                          onClick={() =>
                            openImageEditor({
                              kind: 'sector-thumb',
                              src: sectorDraft.thumbnail,
                              label: `${sectorDraft.label || 'Sector'} // Fan Cover`,
                              preset: '3:4',
                            })
                          }
                          className="absolute bottom-3 right-3 z-10 w-7 h-7 rounded-[6px] bg-black/80 hover:bg-[#fe1e34] border border-white/25 hover:border-[#fe1e34] text-[#fcfcfc] flex items-center justify-center shadow-lg transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="text-[10px] font-mono text-[#6e6c6c] leading-relaxed">
                      Renaming this sector also updates the 3D Ribbon intro text and every linked project&apos;s discipline badge.
                    </div>
                  </div>
                    );
                  })()}
                </div>
              </div>
            ) : activeTab === 'projects' && projectDraft ? (
              <div key="project-inspector" className="divide-y divide-[#222122]">
                {/* Project Inspector Header */}
                <div className="p-4 sm:p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-[#131213]">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#fe1e34]">
                      {isCreatingProject ? 'NEW PORTFOLIO PROJECT' : `PROJECT // ${projectDraft.id}`}
                    </div>
                    <h2 className="font-display text-lg sm:text-xl font-bold text-[#fcfcfc] truncate">
                      {projectDraft.title || 'Untitled Project'}
                    </h2>
                  </div>

                  <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playSelect();
                        const alignedFlags = alignGalleryRemoveBackground(
                          projectDraft.galleryRemoveBackground,
                          projectDraft.galleryImages.length
                        );
                        onPreviewProject({
                          ...projectDraft,
                          heroImage: optimizeCloudinaryUrl(
                            projectDraft.heroImage,
                            Boolean(projectDraft.removeHeroBackground)
                          ),
                          galleryImages: projectDraft.galleryImages.map((img, i) =>
                            optimizeCloudinaryUrl(img, alignedFlags[i])
                          ),
                          galleryRemoveBackground: alignedFlags,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#1a191a] hover:bg-[#252425] border border-[#2f2e2f] text-[11px] font-mono text-[#fcfcfc] transition-colors whitespace-nowrap"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#fe1e34]" />
                      <span>Preview</span>
                    </button>

                    {!isCreatingProject && !projectDraft.isCustom && remoteProjectIds.has(projectDraft.id) && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={handleRevertProject}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#1a191a] hover:bg-[#242324] border border-[#2d2c2d] text-[11px] font-mono text-[#b5b2b2] hover:text-[#fcfcfc] transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Revert</span>
                      </button>
                    )}

                    {!isCreatingProject && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={handleDeleteProject}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border text-[11px] font-mono transition-colors whitespace-nowrap ${
                          confirmDeleteKey === `project:${projectDraft.id}`
                            ? 'bg-red-600 border-red-500 text-white font-semibold'
                            : 'bg-[#1a1415] hover:bg-red-950/60 border-[#382325] text-red-300'
                        }`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {confirmDeleteKey === `project:${projectDraft.id}`
                            ? 'Confirm Delete'
                            : 'Delete'}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isMutating || uploadingImage}
                      onClick={handleSaveProject}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-[11px] font-mono font-semibold uppercase tracking-[0.12em] transition-colors disabled:opacity-50 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{isMutating ? 'Publishing...' : 'Save & Publish'}</span>
                    </button>
                  </div>
                </div>

                {/* Project Form Body */}
                <div className="p-4 sm:p-6 space-y-6">
                  {/* SECTION A: VISUAL ASSETS & GALLERY PICS MANAGER */}
                  <div className="rounded-[12px] bg-[#0b0b0c] border border-[#242324] p-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-mono uppercase tracking-[0.14em] text-[#fcfcfc] font-semibold flex items-center gap-2">
                          <ImagePlus className="w-4 h-4 text-[#fe1e34]" />
                          <span>Project Imagery &amp; Showcase Gallery</span>
                        </div>
                        <p className="text-[11px] text-[#7d7b7b]">
                          Reorder frames, swap the hero cover, upload renders directly to Cloudinary, or attach hosted HTTPS URLs.
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono text-[#7d7b7b] tabular-nums">
                          Doc {docSizeKb} / {docSizeMaxKb} KB
                        </span>
                        <div className="w-20 h-1.5 rounded-full bg-[#1d1c1d] overflow-hidden">
                          <div
                            className={`h-full ${
                              docSizePercent > 85 ? 'bg-[#fe1e34]' : 'bg-emerald-400'
                            }`}
                            style={{ width: `${docSizePercent}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Hero Image Bar */}
                    <div className="grid grid-cols-1 md:grid-cols-[120px_minmax(0,1fr)] gap-3 items-center p-3 rounded-[8px] bg-[#121112] border border-[#222122]">
                      <div
                        className={`relative group aspect-[16/10] w-full rounded-[6px] overflow-hidden border border-[#262525] ${
                          projectDraft.removeHeroBackground
                            ? 'bg-[radial-gradient(#2c2b2c_1px,transparent_1px)] [background-size:10px_10px] bg-[#161617]'
                            : 'bg-[#080808]'
                        }`}
                      >
                        {projectDraft.heroImage ? (
                          <>
                            <img
                              src={optimizeCloudinaryUrl(
                                projectDraft.heroImage,
                                Boolean(projectDraft.removeHeroBackground)
                              )}
                              alt="Hero Cover"
                              loading="lazy"
                              decoding="async"
                              className={`w-full h-full ${
                                projectDraft.removeHeroBackground ? 'object-contain' : 'object-cover'
                              }`}
                            />
                            <button
                              type="button"
                              data-testid="edit-hero-img-btn"
                              aria-label="Edit hero cover image"
                              title="Crop, reposition, or remove background"
                              onClick={() =>
                                openImageEditor({
                                  kind: 'project-hero',
                                  src: projectDraft.heroImage,
                                  label: `${projectDraft.title || 'Project'} // Hero Cover`,
                                  preset: '16:10',
                                })
                              }
                              className="absolute bottom-1 right-1 z-10 w-6 h-6 rounded-[5px] bg-black/80 hover:bg-[#fe1e34] border border-white/25 hover:border-[#fe1e34] text-[#fcfcfc] flex items-center justify-center shadow-md transition-colors"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </>
                        ) : null}
                      </div>
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#fe1e34] font-semibold">
                            Primary Hero Cover Image
                          </span>
                          <input
                            ref={heroFileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            onChange={handleProjectHeroUpload}
                            className="hidden"
                          />
                          <div className="flex flex-wrap items-center gap-1.5">
                            <label
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-[5px] border text-[10px] font-mono cursor-pointer select-none transition-colors ${
                                projectDraft.removeHeroBackground
                                  ? 'bg-[#2a1216] border-[#fe1e34]/70 text-[#fcfcfc]'
                                  : 'bg-[#171617] border-[#2c2b2c] text-[#b5b2b2] hover:border-[#3e3c3d]'
                              }`}
                              title={
                                isCloudinaryUrl(projectDraft.heroImage)
                                  ? 'Injects /e_background_removal/w_1000,c_limit/f_webp,q_auto/ via Cloudinary without modifying original file'
                                  : 'Applies automatically once image is hosted on Cloudinary'
                              }
                            >
                              <input
                                type="checkbox"
                                checked={Boolean(projectDraft.removeHeroBackground)}
                                onChange={(e) => toggleHeroRemoveBackground(e.target.checked)}
                                className="w-3 h-3 accent-[#fe1e34] cursor-pointer"
                              />
                              <span>Remove Background</span>
                            </label>
                            {projectDraft.heroImage && (
                              <button
                                type="button"
                                onClick={() =>
                                  openImageEditor({
                                    kind: 'project-hero',
                                    src: projectDraft.heroImage,
                                    label: `${projectDraft.title || 'Project'} // Hero Cover`,
                                    preset: '16:10',
                                  })
                                }
                                title="Crop, reposition, or remove background"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] bg-[#1c1b1c] hover:bg-[#fe1e34] border border-[#302f30] hover:border-[#fe1e34] text-[10px] font-mono uppercase text-[#fcfcfc] transition-colors"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={uploadingImage}
                              onClick={() => heroFileInputRef.current?.click()}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-[#1c1b1c] hover:bg-[#272627] border border-[#302f30] text-[10px] font-mono uppercase text-[#fcfcfc]"
                            >
                              <Upload className="w-3 h-3 text-[#fe1e34]" />
                              <span>{uploadingImage ? 'Uploading...' : 'Upload Hero'}</span>
                            </button>
                          </div>
                        </div>
                        <input
                          type="text"
                          value={projectDraft.heroImage ?? ''}
                          onChange={(e) =>
                            setProjectDraft({ ...projectDraft, heroImage: e.target.value })
                          }
                          placeholder="https://res.cloudinary.com/scp4btzq/... or https://..."
                          className="w-full px-3 py-2 rounded-[6px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#d4d2d2] focus:outline-none"
                        />
                      </div>
                    </div>

                    {/* Gallery Frames Strip */}
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                          Showcase Frames ({projectDraft.galleryImages.length} / {CMS_LIMITS.MAX_ARRAY_ITEMS})
                        </span>
                        <input
                          ref={galleryFileInputRef}
                          type="file"
                          multiple
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleGalleryUpload}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingImage}
                          onClick={() => galleryFileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[6px] bg-[#1a191a] hover:bg-[#262526] border border-[#302f30] text-[10px] font-mono uppercase tracking-wider text-[#fcfcfc]"
                        >
                          <Upload className="w-3 h-3 text-[#fe1e34]" />
                          <span>Upload Gallery Pics</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {projectDraft.galleryImages.map((imgUrl, idx) => {
                          const isHero =
                            Boolean(projectDraft.heroImage) &&
                            stripCloudinaryAutoTransforms(projectDraft.heroImage) ===
                              stripCloudinaryAutoTransforms(imgUrl);
                          const frameRemoveBg = Boolean(projectDraft.galleryRemoveBackground?.[idx]);
                          return (
                            <div
                              key={`${idx}-${stripCloudinaryAutoTransforms(imgUrl).slice(0, 48)}`}
                              className={`rounded-[8px] overflow-hidden bg-[#131213] border transition-colors ${
                                isHero ? 'border-[#fe1e34]' : 'border-[#262525]'
                              }`}
                            >
                              <div
                                className={`relative group aspect-[4/3] ${
                                  frameRemoveBg
                                    ? 'bg-[radial-gradient(#2c2b2c_1px,transparent_1px)] [background-size:10px_10px] bg-[#161617]'
                                    : 'bg-[#080808]'
                                }`}
                              >
                                <img
                                  src={optimizeCloudinaryUrl(imgUrl, frameRemoveBg)}
                                  alt={`Frame ${idx + 1}`}
                                  loading="lazy"
                                  decoding="async"
                                  className={`w-full h-full ${
                                    frameRemoveBg ? 'object-contain' : 'object-cover'
                                  }`}
                                />
                                <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[3px] bg-black/75 text-[9px] font-mono text-[#fcfcfc] tabular-nums pointer-events-none">
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                                {isHero && (
                                  <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-[3px] bg-[#fe1e34] text-[9px] font-mono text-white font-bold pointer-events-none">
                                    HERO
                                  </span>
                                )}
                                <button
                                  type="button"
                                  data-testid={`edit-gallery-img-btn-${idx}`}
                                  aria-label={`Edit frame ${idx + 1}`}
                                  title="Crop, reposition, or remove background"
                                  onClick={() =>
                                    openImageEditor({
                                      kind: 'project-gallery',
                                      index: idx,
                                      src: imgUrl,
                                      label: `${projectDraft.title || 'Project'} // Frame ${String(idx + 1).padStart(2, '0')}`,
                                      preset: isHero ? '16:10' : '4:3',
                                    })
                                  }
                                  className="absolute bottom-1.5 right-1.5 z-10 w-6 h-6 rounded-[5px] bg-black/80 hover:bg-[#fe1e34] border border-white/25 hover:border-[#fe1e34] text-[#fcfcfc] flex items-center justify-center shadow-md transition-colors"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              </div>
                              <label
                                className={`px-2 py-1.5 flex items-center gap-1.5 border-t border-[#1e1d1e] text-[10px] font-mono cursor-pointer select-none transition-colors ${
                                  frameRemoveBg
                                    ? 'bg-[#221114] text-[#fcfcfc]'
                                    : 'bg-[#121112] text-[#9e9b9b] hover:text-[#fcfcfc]'
                                }`}
                                title={
                                  isCloudinaryUrl(imgUrl)
                                    ? 'Injects /e_background_removal/w_1000,c_limit/f_webp,q_auto/ via Cloudinary without modifying original file'
                                    : 'Applies automatically once image is hosted on Cloudinary'
                                }
                              >
                                <input
                                  type="checkbox"
                                  checked={frameRemoveBg}
                                  onChange={(e) =>
                                    toggleGalleryRemoveBackground(idx, e.target.checked)
                                  }
                                  className="w-3 h-3 accent-[#fe1e34] cursor-pointer shrink-0"
                                />
                                <span className="truncate">Remove Background</span>
                              </label>
                              <div className="p-1.5 flex items-center justify-between gap-1 bg-[#100f10] border-t border-[#1b1a1b]">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() =>
                                      setProjectDraft({
                                        ...projectDraft,
                                        galleryImages: reorderGalleryImages(
                                          projectDraft.galleryImages,
                                          idx,
                                          idx - 1
                                        ),
                                        galleryRemoveBackground: reorderBooleanFlags(
                                          projectDraft.galleryRemoveBackground,
                                          projectDraft.galleryImages.length,
                                          idx,
                                          idx - 1
                                        ),
                                      })
                                    }
                                    title="Move earlier"
                                    className="p-1 rounded-[4px] bg-[#1a191a] hover:bg-[#272627] text-[#b5b2b2] disabled:opacity-30"
                                  >
                                    <ArrowLeft className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === projectDraft.galleryImages.length - 1}
                                    onClick={() =>
                                      setProjectDraft({
                                        ...projectDraft,
                                        galleryImages: reorderGalleryImages(
                                          projectDraft.galleryImages,
                                          idx,
                                          idx + 1
                                        ),
                                        galleryRemoveBackground: reorderBooleanFlags(
                                          projectDraft.galleryRemoveBackground,
                                          projectDraft.galleryImages.length,
                                          idx,
                                          idx + 1
                                        ),
                                      })
                                    }
                                    title="Move later"
                                    className="p-1 rounded-[4px] bg-[#1a191a] hover:bg-[#272627] text-[#b5b2b2] disabled:opacity-30"
                                  >
                                    <ArrowRight className="w-3 h-3" />
                                  </button>
                                </div>

                                <div className="flex items-center gap-1">
                                  {!isHero && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setProjectDraft({
                                          ...projectDraft,
                                          heroImage: imgUrl,
                                          removeHeroBackground: frameRemoveBg,
                                        })
                                      }
                                      title="Set as Hero Cover"
                                      className="p-1 rounded-[4px] bg-[#1a191a] hover:bg-[#fe1e34] text-[#b5b2b2] hover:text-white"
                                    >
                                      <Star className="w-3 h-3" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const currentFlags = alignGalleryRemoveBackground(
                                        projectDraft.galleryRemoveBackground,
                                        projectDraft.galleryImages.length
                                      );
                                      const nextGallery = projectDraft.galleryImages.filter(
                                        (_, i) => i !== idx
                                      );
                                      const nextFlags = currentFlags.filter((_, i) => i !== idx);
                                      setProjectDraft({
                                        ...projectDraft,
                                        galleryImages: nextGallery,
                                        galleryRemoveBackground: nextFlags,
                                        heroImage: isHero
                                          ? nextGallery[0] || ''
                                          : projectDraft.heroImage,
                                        removeHeroBackground: isHero
                                          ? Boolean(nextFlags[0])
                                          : Boolean(projectDraft.removeHeroBackground),
                                      });
                                    }}
                                    title="Remove frame"
                                    className="p-1 rounded-[4px] bg-[#1a191a] hover:bg-red-600 text-[#b5b2b2] hover:text-white"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Add Frame by URL */}
                      <div className="flex gap-2 pt-1">
                        <input
                          type="text"
                          value={newFrameUrl}
                          onChange={(e) => setNewFrameUrl(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddGalleryUrl();
                            }
                          }}
                          placeholder="Paste Cloudinary or HTTPS image URL (https://res.cloudinary.com/scp4btzq/...)"
                          className="flex-1 min-w-0 px-3 py-2 rounded-[8px] bg-[#121112] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] placeholder:text-[#525252] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={handleAddGalleryUrl}
                          className="px-3.5 py-2 rounded-[8px] bg-[#1a191a] hover:bg-[#262526] border border-[#302f30] text-xs font-mono text-[#fcfcfc] shrink-0"
                        >
                          Add Pic URL
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* SECTION B: PROJECT IDENTITY & SECTOR ASSIGNMENT */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                        Project Title
                      </label>
                      <input
                        type="text"
                        value={projectDraft.title ?? ''}
                        maxLength={CMS_LIMITS.PROJECT_TITLE_MAX}
                        onChange={(e) => {
                          const title = e.target.value;
                          setProjectDraft({
                            ...projectDraft,
                            title,
                            id: isCreatingProject
                              ? slugifyCmsId(title, CMS_LIMITS.PROJECT_ID_MAX)
                              : projectDraft.id,
                          });
                        }}
                        placeholder="e.g. Chronos Ceramic Tourbillon"
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-sm text-[#fcfcfc] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                        Assigned Portfolio Sector
                      </label>
                      <select
                        value={projectDraft.category ?? 'product'}
                        onChange={(e) => {
                          const cat = e.target.value;
                          const matched = allSectors.find((s) => s.id === cat);
                          setProjectDraft({
                            ...projectDraft,
                            category: cat,
                            categoryLabel: matched?.label || cat,
                          });
                        }}
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      >
                        {allSectors.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label} ({s.id})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                        Client / Commission Partner
                      </label>
                      <input
                        type="text"
                        value={projectDraft.client ?? ''}
                        maxLength={CMS_LIMITS.CLIENT_MAX}
                        onChange={(e) =>
                          setProjectDraft({ ...projectDraft, client: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs text-[#fcfcfc] focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                          Year
                        </label>
                        <input
                          type="text"
                          value={projectDraft.year ?? ''}
                          maxLength={CMS_LIMITS.YEAR_MAX}
                          onChange={(e) =>
                            setProjectDraft({ ...projectDraft, year: e.target.value })
                          }
                          className="w-full px-3 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono tabular-nums text-[#fcfcfc] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                          Slug ID
                        </label>
                        <input
                          type="text"
                          value={projectDraft.id ?? ''}
                          disabled={!isCreatingProject}
                          onChange={(e) =>
                            setProjectDraft({
                              ...projectDraft,
                              id: slugifyCmsId(e.target.value, CMS_LIMITS.PROJECT_ID_MAX),
                            })
                          }
                          className="w-full px-3 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] text-xs font-mono text-[#b5b2b2] disabled:opacity-55 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Summary & Rationale */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                        Sub Text / Project Summary (Displayed in Showcase)
                      </label>
                      <textarea
                        rows={3}
                        value={projectDraft.summary ?? ''}
                        maxLength={CMS_LIMITS.SUMMARY_MAX}
                        onChange={(e) =>
                          setProjectDraft({ ...projectDraft, summary: e.target.value })
                        }
                        placeholder="Concise caption shown beside the image in the WebGL showcase..."
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs text-[#fcfcfc] focus:outline-none resize-y"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                        Creative Rationale &amp; Engineering Notes
                      </label>
                      <textarea
                        rows={3}
                        value={projectDraft.creativeRationale ?? ''}
                        maxLength={CMS_LIMITS.RATIONALE_MAX}
                        onChange={(e) =>
                          setProjectDraft({ ...projectDraft, creativeRationale: e.target.value })
                        }
                        className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs text-[#fcfcfc] focus:outline-none resize-y"
                      />
                    </div>
                  </div>

                  {/* Toggles Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setProjectDraft({
                          ...projectDraft,
                          isPublished: projectDraft.isPublished === false,
                        })
                      }
                      className={`p-3 rounded-[8px] border flex items-center justify-between text-xs font-mono transition-colors ${
                        projectDraft.isPublished !== false
                          ? 'bg-emerald-950/25 border-emerald-500/40 text-emerald-200'
                          : 'bg-[#0b0b0c] border-[#262525] text-[#8e8d8d]'
                      }`}
                    >
                      <span>Visibility Status</span>
                      <span className="uppercase font-semibold">
                        {projectDraft.isPublished !== false ? 'Published Live' : 'Hidden Draft'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setProjectDraft({ ...projectDraft, featured: !projectDraft.featured })
                      }
                      className={`p-3 rounded-[8px] border flex items-center justify-between text-xs font-mono transition-colors ${
                        projectDraft.featured
                          ? 'bg-[#fe1e34]/15 border-[#fe1e34]/60 text-[#fcfcfc]'
                          : 'bg-[#0b0b0c] border-[#262525] text-[#8e8d8d]'
                      }`}
                    >
                      <span>Sector Spotlight Featured</span>
                      <span className="uppercase font-semibold">
                        {projectDraft.featured ? 'Featured' : 'Standard'}
                      </span>
                    </button>
                  </div>

                  {/* SECTION C: COMPONENTS & TECHNICAL SPECS */}
                  <div className="pt-2 border-t border-[#222122] grid grid-cols-1 md:grid-cols-3 gap-4">
                    <TagArrayField
                      label="Deliverables"
                      placeholder="e.g. STEP Master"
                      items={projectDraft.deliverables}
                      onChange={(deliverables) => setProjectDraft({ ...projectDraft, deliverables })}
                    />
                    <TagArrayField
                      label="Materials & CMF"
                      placeholder="e.g. Anodized Aluminum"
                      items={projectDraft.materials}
                      onChange={(materials) => setProjectDraft({ ...projectDraft, materials })}
                    />
                    <TagArrayField
                      label="Software Stack"
                      placeholder="e.g. ZBrush, Rhino"
                      items={projectDraft.software}
                      onChange={(software) => setProjectDraft({ ...projectDraft, software })}
                    />
                  </div>

                  <div className="pt-2 border-t border-[#222122] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="space-y-1">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[#8e8d8d]">
                        Polycount
                      </label>
                      <input
                        type="text"
                        value={projectDraft.technicalSpecs?.polycount ?? ''}
                        onChange={(e) =>
                          setProjectDraft({
                            ...projectDraft,
                            technicalSpecs: {
                              ...projectDraft.technicalSpecs,
                              polycount: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-[6px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[#8e8d8d]">
                        Topology
                      </label>
                      <input
                        type="text"
                        value={projectDraft.technicalSpecs?.topologyType ?? ''}
                        onChange={(e) =>
                          setProjectDraft({
                            ...projectDraft,
                            technicalSpecs: {
                              ...projectDraft.technicalSpecs,
                              topologyType: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-[6px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[#8e8d8d]">
                        Textures
                      </label>
                      <input
                        type="text"
                        value={projectDraft.technicalSpecs?.textureResolution ?? ''}
                        onChange={(e) =>
                          setProjectDraft({
                            ...projectDraft,
                            technicalSpecs: {
                              ...projectDraft.technicalSpecs,
                              textureResolution: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-[6px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[#8e8d8d]">
                        Engine / Pipeline
                      </label>
                      <input
                        type="text"
                        value={projectDraft.technicalSpecs?.engineCompatibility ?? ''}
                        onChange={(e) =>
                          setProjectDraft({
                            ...projectDraft,
                            technicalSpecs: {
                              ...projectDraft.technicalSpecs,
                              engineCompatibility: e.target.value,
                            },
                          })
                        }
                        className="w-full px-3 py-2 rounded-[6px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[10px] font-mono uppercase tracking-[0.14em] text-[#8e8d8d]">
                        Dimensions
                      </label>
                      <input
                        type="text"
                        value={projectDraft.dimensions ?? ''}
                        onChange={(e) =>
                          setProjectDraft({ ...projectDraft, dimensions: e.target.value })
                        }
                        placeholder="e.g. 240 × 180 mm"
                        className="w-full px-3 py-2 rounded-[6px] bg-[#0a0a0b] border border-[#262525] focus:border-[#fe1e34] text-xs font-mono text-[#fcfcfc] focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : activeTab === 'requests' ? (
              <div key="requests-inspector" className="divide-y divide-[#222122]">
                {/* Gmail Integration & Persistent Background Auto-Send Relay Status Bar */}
                <div className="p-4 sm:p-5 bg-[#131214] flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#fe1e34]">
                      ADMIN GMAIL AUTO-RELAY &amp; CLIENT BRIEF INBOX (PRIVATE TO STUDIO ADMIN)
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] border ${
                          permanentRelayActive
                            ? 'bg-emerald-950/50 border-emerald-400/50 text-emerald-300'
                            : gmailAccessToken || backgroundRelayActive
                            ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                            : 'bg-[#19181a] border-[#2e2c2e] text-[#b5b2b2]'
                        }`}
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>
                          {permanentRelayActive
                            ? `24/7 Studio SMTP Active (${
                                connectedGmailEmail && !connectedGmailEmail.endsWith('@gmail.com')
                                  ? 'Spacemail'
                                  : 'SMTP'
                              }): ${connectedGmailEmail || 'Configured'}`
                            : backgroundRelayActive && connectedGmailEmail
                            ? `Temporary Session Relay (Expires ~1h): ${connectedGmailEmail}`
                            : connectedGmailEmail
                            ? `Connected: ${connectedGmailEmail}`
                            : gmailAccessToken || backgroundRelayActive
                            ? 'Auto-Send Relay Active'
                            : 'Permanent Email Relay Not Configured'}
                        </span>
                      </span>

                      <div className="flex items-center gap-2 bg-[#0a0a0c] border border-[#282628] rounded-[6px] px-2.5 py-1">
                        <span className="text-[10px] text-[#7c7979] uppercase">Target:</span>
                        <input
                          type="email"
                          value={recipientEmailOverride}
                          onChange={(e) => setRecipientEmailOverride(e.target.value)}
                          aria-label="Target studio notification email address"
                          className="bg-transparent text-xs font-mono text-[#fcfcfc] focus:outline-none w-48"
                        />
                        <button
                          type="button"
                          onClick={handleSaveTargetEmail}
                          className="text-[10px] font-mono uppercase text-[#22d3ee] hover:underline cursor-pointer"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] font-mono text-[#8e8d8d]">
                      {permanentRelayActive
                        ? `Permanent 24/7 delivery is ON — client briefs go to ${recipientEmailOverride || defaultRecipientEmail}, clients receive auto-confirmations, and PayPal buyers receive invoices + download links from ${connectedGmailEmail || 'studio mailbox'}.`
                        : `Configure SMTP_HOST, SMTP_USER, and SMTP_PASS (Spacemail) or Gmail App Password in your server environment for 24/7 client confirmations and buyer invoices.`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {unsentRequests.length > 0 && (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={handleOpenBatchGmailConfirm}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-[11px] font-mono font-semibold uppercase tracking-wider transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send All Unsent ({unsentRequests.length})</span>
                      </button>
                    )}
                    {permanentRelayActive ? (
                      <button
                        type="button"
                        disabled={isMutating}
                        onClick={handleTestPermanentRelay}
                        className="px-3.5 py-2 rounded-[8px] bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/40 text-[11px] font-mono text-emerald-300 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Send Test Email
                      </button>
                    ) : gmailAccessToken || backgroundRelayActive ? (
                      <button
                        type="button"
                        onClick={disconnectGmail}
                        className="px-3.5 py-2 rounded-[8px] bg-[#1a191b] hover:bg-[#252427] border border-[#302e32] text-[11px] font-mono text-[#d4d2d2] transition-colors cursor-pointer"
                      >
                        Disconnect Session Relay
                      </button>
                    ) : (
                      <GoogleSignInButton
                        compact
                        onClick={handleConnectGmailFromCrm}
                        disabled={isConnectingGmail}
                        label={
                          isConnectingGmail
                            ? 'Connecting Gmail...'
                            : unsentRequests.length > 0
                            ? `Connect Admin Gmail & Send (${unsentRequests.length})`
                            : 'Connect Temporary Session Gmail'
                        }
                      />
                    )}
                  </div>
                </div>

                {selectedRequest ? (
                  (() => {
                    const emailPreview = formatClientRequestEmail(
                      selectedRequest,
                      recipientEmailOverride || DEFAULT_REQUEST_RECIPIENT_EMAIL
                    );
                    return (
                      <div className="p-4 sm:p-6 space-y-6">
                        {/* Request Header & Dispatch Controls */}
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#222122]">
                          <div>
                            <div className="flex flex-wrap items-center gap-2 text-[10px] font-mono uppercase tracking-[0.18em] text-[#fe1e34]">
                              <span>{selectedRequest.referenceCode}</span>
                              <span aria-hidden="true" className="text-[#4a4848]">·</span>
                              <span>
                                {selectedRequest.source === 'request-modal'
                                  ? '5-STEP CONFIGURATOR'
                                  : 'CONTACT FORM'}
                              </span>
                              <span aria-hidden="true" className="text-[#4a4848]">·</span>
                              <span className="text-[#9e9b9b]">
                                {new Date(selectedRequest.createdAtMs).toLocaleString()}
                              </span>
                            </div>
                            <h2 className="font-display text-xl font-bold text-[#fcfcfc] mt-1">
                              {selectedRequest.name} — {selectedRequest.sectorLabel}
                            </h2>
                            <p className="text-xs font-mono text-[#b5b2b2]">
                              Reply-To: {selectedRequest.email}
                              {selectedRequest.company ? ` · ${selectedRequest.company}` : ''}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              value={selectedRequest.status}
                              onChange={(e) =>
                                updateClientRequestStatus(
                                  selectedRequest.id,
                                  e.target.value as ClientRequestStatus
                                )
                              }
                              aria-label="Request workflow status"
                              className="px-3 py-2 rounded-[8px] bg-[#0a0a0c] border border-[#282628] text-xs font-mono text-[#fcfcfc] focus:outline-none focus:border-[#fe1e34]"
                            >
                              <option value="new">Status: New</option>
                              <option value="emailed">Status: Emailed</option>
                              <option value="reviewed">Status: Reviewed</option>
                              <option value="archived">Status: Archived</option>
                            </select>

                            <a
                              href={emailPreview.mailtoHref}
                              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] bg-[#1a191a] hover:bg-[#252425] border border-[#2f2e2f] text-[11px] font-mono text-[#fcfcfc] transition-colors"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-[#fe1e34]" />
                              <span>Mail App</span>
                            </a>

                            <button
                              type="button"
                              disabled={isMutating}
                              onClick={() => handleOpenGmailConfirm(selectedRequest)}
                              className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-[11px] font-mono font-semibold uppercase tracking-wider transition-colors disabled:opacity-50"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Send via Gmail</span>
                            </button>

                            {isAdmin && (
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => handleDeleteRequest(selectedRequest.id)}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[8px] border text-[11px] font-mono transition-colors ${
                                  confirmDeleteKey === `request:${selectedRequest.id}`
                                    ? 'bg-red-600 border-red-500 text-white font-semibold'
                                    : 'bg-[#1a1415] hover:bg-red-950/60 border-[#382325] text-red-300'
                                }`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>
                                  {confirmDeleteKey === `request:${selectedRequest.id}`
                                    ? 'Confirm Delete'
                                    : 'Delete'}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Gmail Delivery Status Pill */}
                        {selectedRequest.emailStatus === 'sent' && (
                          <div className="p-3 rounded-[8px] bg-emerald-950/35 border border-emerald-500/35 text-xs font-mono text-emerald-200 flex items-center justify-between gap-2">
                            <span>
                              Delivered via Gmail to {selectedRequest.emailedTo}{' '}
                              {selectedRequest.gmailMessageId
                                ? `(Message ID: ${selectedRequest.gmailMessageId})`
                                : ''}
                            </span>
                            <span className="uppercase text-[10px] font-bold text-emerald-400">
                              SENT
                            </span>
                          </div>
                        )}

                        {selectedRequest.emailStatus === 'failed' && selectedRequest.emailError && (
                          <div className="p-3 rounded-[8px] bg-red-950/40 border border-red-500/40 text-xs font-mono text-red-200">
                            Last Gmail dispatch error: {selectedRequest.emailError}
                          </div>
                        )}

                        {/* Key Parameters Grid */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                          <div className="p-3 rounded-[8px] bg-[#0a0a0c] border border-[#222124]">
                            <span className="block text-[10px] text-[#7a7878] uppercase">
                              Chosen Sector
                            </span>
                            <span className="text-[#fcfcfc] font-semibold">
                              {selectedRequest.sectorLabel}
                            </span>
                          </div>
                          <div className="p-3 rounded-[8px] bg-[#0a0a0c] border border-[#222124]">
                            <span className="block text-[10px] text-[#7a7878] uppercase">
                              Estimated Budget
                            </span>
                            <span className="text-[#fe1e34] font-bold">
                              {selectedRequest.budgetRange}
                            </span>
                          </div>
                          <div className="p-3 rounded-[8px] bg-[#0a0a0c] border border-[#222124]">
                            <span className="block text-[10px] text-[#7a7878] uppercase">
                              Desired Timeline
                            </span>
                            <span className="text-[#d4d2d2]">{selectedRequest.desiredTimeline}</span>
                          </div>
                          <div className="p-3 rounded-[8px] bg-[#0a0a0c] border border-[#222124]">
                            <span className="block text-[10px] text-[#7a7878] uppercase">
                              NDA Protection
                            </span>
                            <span className="inline-flex items-center gap-1 text-[#d4d2d2]">
                              <Shield className="w-3 h-3 text-[#fe1e34]" />
                              <span>{selectedRequest.requiresNda ? 'Required' : 'Standard'}</span>
                            </span>
                          </div>
                        </div>

                        {/* Uploaded Reference Image / Attachment Card (Stored in Firestore DB) */}
                        {(selectedRequest.fileAttachmentDataUrl || selectedRequest.fileAttachmentName) && (
                          <div className="p-4 rounded-[12px] bg-[#0b0b0e] border border-[#28262b] space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <span className="block text-[10px] font-mono uppercase tracking-[0.16em] text-[#22d3ee]">
                                  Uploaded Client Reference Asset (Saved in Database)
                                </span>
                                <span className="text-xs font-mono text-[#fcfcfc] font-semibold">
                                  {selectedRequest.fileAttachmentName || 'Reference Image'}
                                </span>
                              </div>
                              {selectedRequest.fileAttachmentDataUrl && (
                                <a
                                  href={selectedRequest.fileAttachmentDataUrl}
                                  download={
                                    (selectedRequest.fileAttachmentName || `reference-${selectedRequest.referenceCode}`)
                                      .split(' (')[0]
                                      .replace(/[^a-zA-Z0-9._-]/g, '_')
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-[10px] font-mono uppercase font-semibold tracking-wider transition-colors"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Download Uploaded Picture</span>
                                </a>
                              )}
                            </div>
                            {selectedRequest.fileAttachmentDataUrl && (
                              <div className="rounded-[10px] overflow-hidden border border-white/15 bg-black/60 max-w-md">
                                <img
                                  src={selectedRequest.fileAttachmentDataUrl}
                                  alt={selectedRequest.fileAttachmentName || 'Client Reference'}
                                  className="w-full max-h-72 object-contain"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        {/* Formatted Email Preview Card */}
                        <div className="rounded-[12px] border border-[#282628] bg-[#0a0a0c] overflow-hidden">
                          <div className="px-4 py-2.5 bg-[#151417] border-b border-[#242224] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-[#a3a0a0]">
                            <span>Formatted Email Preview → {emailPreview.to}</span>
                            <span className="text-[#fcfcfc]">Subject: {emailPreview.subject}</span>
                          </div>
                          <pre className="p-4 text-xs font-mono text-[#e7e4ee] whitespace-pre-wrap leading-relaxed overflow-x-auto">
                            {emailPreview.textBody}
                          </pre>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="p-14 text-center space-y-3">
                    <Inbox className="w-8 h-8 text-[#fe1e34] mx-auto opacity-80" />
                    <p className="text-xs font-mono text-[#8e8d8d]">
                      Select an incoming client request from the left list to inspect its formatted brief and send via Gmail.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <div className="p-14 text-center space-y-3">
                <Database className="w-8 h-8 text-[#fe1e34] mx-auto opacity-80" />
                <p className="text-xs font-mono text-[#8e8d8d]">
                  Select a sector or project from the left collection list to edit its live assets.
                </p>
              </div>
            )}
          </section>
            </>
          )}
        </div>
      </div>

      {/* CRM-only Image Editor Popup (Crop / Reposition / Background Removal) */}
      <ImageEditorModal
        isOpen={Boolean(imageEditTarget)}
        imageSrc={imageEditTarget?.src || ''}
        assetLabel={imageEditTarget?.label || 'Asset Image'}
        defaultPreset={imageEditTarget?.preset || '4:3'}
        onClose={() => setImageEditTarget(null)}
        onApply={handleApplyEditedImage}
      />

      {/* Mandatory explicit user confirmation dialog before Gmail send */}
      <GmailConfirmSendModal
        isOpen={Boolean(gmailConfirmTarget) || batchConfirmRequests.length > 0}
        request={gmailConfirmTarget}
        requests={batchConfirmRequests}
        connectedGmailEmail={connectedGmailEmail}
        isSending={isMutating}
        errorMessage={gmailError}
        onConfirmSend={handleConfirmSendGmail}
        onClose={() => {
          setGmailConfirmTarget(null);
          setBatchConfirmRequests([]);
        }}
      />
    </div>
  );
};
