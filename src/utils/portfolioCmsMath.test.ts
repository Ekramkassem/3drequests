import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PORTFOLIO_SECTORS,
  applyProjectBgRemovalToSectors,
  slugifyCmsId,
  isValidImageReference,
  mergeSectorsWithOverrides,
  mergeProjectsWithOverrides,
  reorderGalleryImages,
  reorderBooleanFlags,
  resolveCrmSectorHeroImage,
  sanitizeSectorPayload,
  sanitizeProjectPayload,
  type RemoteSectorRecord,
  type RemoteProjectRecord,
} from './portfolioCmsMath.ts';
import {
  optimizeCloudinaryUrl,
  stripCloudinaryAutoTransforms,
  toCloudinaryThumbnailUrl,
  isCloudinaryUrl,
} from './cloudinaryUpload.ts';
import type { ProjectItem } from '../types.ts';

const SAMPLE_STATIC_PROJECTS: ProjectItem[] = [
  {
    id: 'prj-01-aether-halo',
    title: 'Aether Halo Headphones',
    category: 'product',
    categoryLabel: 'Product Design',
    client: 'Aether Acoustics',
    year: '2025',
    heroImage: '/portfolio_assets/PRJ-01_Aether_Acoustics_Halo_Headphones/PRJ-01_Hero.jpg',
    galleryImages: ['/portfolio_assets/PRJ-01_Aether_Acoustics_Halo_Headphones/PRJ-01_Hero.jpg'],
    summary: 'Flagship acoustics industrial design.',
    creativeRationale: 'Precision CNC anodized aluminum.',
    deliverables: ['STEP Master', '4K Renders'],
    materials: ['Anodized Aluminum'],
    software: ['Rhino', 'KeyShot'],
    technicalSpecs: {
      polycount: '140k quads',
      topologyType: 'NURBS + Sub-D',
      textureResolution: '4K PBR',
      engineCompatibility: 'Unreal 5',
    },
    featured: true,
  },
  {
    id: 'ch-01-vanguard-recon',
    title: 'Vanguard 09 Recon',
    category: 'character',
    categoryLabel: 'Characters',
    client: 'Internal Showcase',
    year: '2025',
    heroImage: '/character_assets/CH-01_Hero.jpg',
    galleryImages: ['/character_assets/CH-01_Hero.jpg'],
    summary: 'Arctic tactical specialist.',
    creativeRationale: 'Hard-surface armor over sculpted anatomy.',
    deliverables: ['FBX Rig'],
    materials: ['Composite Shell'],
    software: ['ZBrush', 'Blender'],
    technicalSpecs: {
      polycount: '88k tris',
      topologyType: 'Game Topology',
      textureResolution: '4K UDIM',
      engineCompatibility: 'UE5 / Unity',
    },
    featured: true,
  },
];

describe('portfolioCmsMath', () => {
  it('slugifyCmsId converts human labels into valid Firestore document IDs', () => {
    assert.equal(slugifyCmsId('  Automotive & Aerospace CAD! '), 'automotive-aerospace-cad');
    assert.equal(slugifyCmsId('PRJ_99 Hero---Render'), 'prj_99-hero-render');
    assert.ok(slugifyCmsId('   ').startsWith('item-'));
  });

  it('isValidImageReference allows relative asset paths, HTTPS URLs, and safe data URLs, and rejects http/javascript', () => {
    assert.equal(isValidImageReference('/portfolio_assets/hero.jpg'), true);
    assert.equal(isValidImageReference('https://cdn.example.com/render.webp'), true);
    assert.equal(isValidImageReference('data:image/webp;base64,UklGRh4AAABXRUJQ'), true);
    assert.equal(isValidImageReference('javascript:alert(1)'), false);
    assert.equal(isValidImageReference('http://insecure.example.com/a.jpg'), false);
    assert.equal(isValidImageReference('data:image/svg+xml;base64,PHN2Zz4='), false);
  });

  it('mergeSectorsWithOverrides applies live renames, thumbnails, custom sectors, soft deletes, and visibility filtering', () => {
    const remotes: RemoteSectorRecord[] = [
      {
        id: 'product',
        label: 'Hardware & Audio',
        subtitle: 'Bespoke Industrial Devices',
        thumbnail: 'https://cdn.example.com/new-thumb.webp',
        iconKey: 'cpu',
        sortOrder: 0,
        isPublished: true,
        isDeleted: false,
      },
      {
        id: 'experimental',
        label: 'Custom 3D',
        subtitle: 'Hidden',
        thumbnail: '/portfolio_assets/x.jpg',
        iconKey: 'layers',
        sortOrder: 7,
        isPublished: true,
        isDeleted: true,
      },
      {
        id: 'automotive',
        label: 'Automotive Concept',
        subtitle: 'Vehicles & Mobility',
        thumbnail: 'https://cdn.example.com/auto.webp',
        iconKey: 'disc',
        sortOrder: 1,
        isPublished: false,
        isDeleted: false,
      },
    ];

    const publicSectors = mergeSectorsWithOverrides(DEFAULT_PORTFOLIO_SECTORS, remotes, false);
    assert.equal(publicSectors.find((s) => s.id === 'product')?.label, 'Hardware & Audio');
    assert.equal(publicSectors.find((s) => s.id === 'product')?.thumbnail, 'https://cdn.example.com/new-thumb.webp');
    assert.equal(publicSectors.find((s) => s.id === 'experimental'), undefined);
    assert.equal(publicSectors.find((s) => s.id === 'automotive'), undefined);

    const adminSectors = mergeSectorsWithOverrides(DEFAULT_PORTFOLIO_SECTORS, remotes, true);
    assert.equal(adminSectors.find((s) => s.id === 'automotive')?.isCustom, true);
    assert.equal(adminSectors[1].id, 'automotive');
  });

  it('mergeProjectsWithOverrides propagates renamed sector labels, prepends custom projects, and hides deleted static projects', () => {
    const sectors = mergeSectorsWithOverrides(
      DEFAULT_PORTFOLIO_SECTORS,
      [
        {
          id: 'product',
          label: 'Consumer Tech',
          subtitle: 'Hardware',
          thumbnail: '/portfolio_assets/x.jpg',
          iconKey: 'cpu',
          sortOrder: 0,
          isPublished: true,
          isDeleted: false,
        },
      ],
      true
    );

    const remoteProjects: RemoteProjectRecord[] = [
      {
        id: 'custom-drone-01',
        title: 'Apex Autonomous Drone',
        category: 'product',
        categoryLabel: 'Product Design',
        client: 'Apex Aero',
        year: '2026',
        heroImage: 'https://cdn.example.com/drone.webp',
        galleryImages: ['https://cdn.example.com/drone.webp', 'https://cdn.example.com/drone-2.webp'],
        summary: 'Carbon monocoque UAV.',
        creativeRationale: 'CFD-driven fuselage.',
        deliverables: ['STEP', 'Renders'],
        materials: ['Carbon Fiber'],
        software: ['Fusion 360'],
        technicalSpecs: {
          polycount: '220k',
          topologyType: 'NURBS',
          textureResolution: '4K',
          engineCompatibility: 'UE5',
        },
        featured: true,
        isPublished: true,
        isDeleted: false,
        sortOrder: 0,
      },
      {
        id: 'ch-01-vanguard-recon',
        title: 'Vanguard 09 Recon',
        category: 'character',
        categoryLabel: 'Characters',
        client: 'Internal',
        year: '2025',
        heroImage: '/character_assets/CH-01_Hero.jpg',
        galleryImages: ['/character_assets/CH-01_Hero.jpg'],
        summary: 'Deleted',
        creativeRationale: '',
        deliverables: [],
        materials: [],
        software: [],
        technicalSpecs: {
          polycount: '',
          topologyType: '',
          textureResolution: '',
          engineCompatibility: '',
        },
        featured: false,
        isPublished: true,
        isDeleted: true,
        sortOrder: 100,
      },
    ];

    const merged = mergeProjectsWithOverrides(SAMPLE_STATIC_PROJECTS, remoteProjects, sectors, false);
    assert.equal(merged.length, 2);
    assert.equal(merged[0].id, 'custom-drone-01');
    assert.equal(merged[0].categoryLabel, 'Consumer Tech');
    assert.equal(merged[1].id, 'prj-01-aether-halo');
    assert.equal(merged[1].categoryLabel, 'Consumer Tech');
  });

  it('reorderGalleryImages moves frames cleanly without mutating the source array', () => {
    const src = ['a.jpg', 'b.jpg', 'c.jpg'];
    const moved = reorderGalleryImages(src, 2, 0);
    assert.deepEqual(moved, ['c.jpg', 'a.jpg', 'b.jpg']);
    assert.deepEqual(src, ['a.jpg', 'b.jpg', 'c.jpg']);
  });

  it('sanitizeSectorPayload and sanitizeProjectPayload enforce schema bounds and reject invalid images', () => {
    const badSector = sanitizeSectorPayload(
      {
        id: 'bad',
        label: 'Bad Sector',
        subtitle: '',
        thumbnail: 'http://not-https.com/img.png',
        iconKey: 'cpu',
        sortOrder: 0,
        isPublished: true,
      },
      'admin-uid'
    );
    assert.equal(badSector.payload, null);
    assert.ok(badSector.error);

    const goodProject = sanitizeProjectPayload(
      {
        ...SAMPLE_STATIC_PROJECTS[0],
        title: '   Updated Halo Headphones   ',
      },
      'admin-uid',
      new Map([['product', 'Hardware & Audio']])
    );
    assert.equal(goodProject.error, null);
    assert.equal(goodProject.payload?.title, 'Updated Halo Headphones');
    assert.equal(goodProject.payload?.categoryLabel, 'Hardware & Audio');
    assert.equal(goodProject.payload?.updatedBy, 'admin-uid');
  });

  it('optimizeCloudinaryUrl supports two-tier sizing without double-counting AI background removal', () => {
    const raw = 'https://res.cloudinary.com/scp4btzq/image/upload/v1730000000/3drequests/hero.jpg';
    const fullOpaque = optimizeCloudinaryUrl(raw, false, 'full');
    const thumbOpaque = optimizeCloudinaryUrl(raw, false, 'thumbnail');
    assert.equal(
      fullOpaque,
      'https://res.cloudinary.com/scp4btzq/image/upload/f_auto,q_auto/v1730000000/3drequests/hero.jpg'
    );
    assert.equal(
      thumbOpaque,
      'https://res.cloudinary.com/scp4btzq/image/upload/w_600,c_limit/f_auto,q_auto/v1730000000/3drequests/hero.jpg'
    );
    assert.equal(optimizeCloudinaryUrl(fullOpaque), fullOpaque);
    assert.equal(toCloudinaryThumbnailUrl(fullOpaque), thumbOpaque);

    // Unified transform for BOTH thumbnail and full lightbox when Remove Background is true
    const bgRemovedFull = optimizeCloudinaryUrl(fullOpaque, true, 'full');
    const bgRemovedThumb = optimizeCloudinaryUrl(fullOpaque, true, 'thumbnail');
    assert.equal(
      bgRemovedFull,
      'https://res.cloudinary.com/scp4btzq/image/upload/e_background_removal/w_1000,c_limit/f_webp,q_auto/v1730000000/3drequests/hero.jpg'
    );
    assert.equal(bgRemovedThumb, bgRemovedFull);
    assert.equal(toCloudinaryThumbnailUrl(bgRemovedFull), bgRemovedFull);

    // Toggling off restores standard optimization cleanly without duplicating transforms
    assert.equal(optimizeCloudinaryUrl(bgRemovedFull, false, 'full'), fullOpaque);
    assert.equal(optimizeCloudinaryUrl(bgRemovedFull, false, 'thumbnail'), thumbOpaque);
    assert.equal(stripCloudinaryAutoTransforms(bgRemovedFull), raw);
    assert.equal(stripCloudinaryAutoTransforms(thumbOpaque), raw);
    assert.equal(isCloudinaryUrl(raw), true);
    assert.equal(optimizeCloudinaryUrl('/portfolio_assets/hero.jpg', true), '/portfolio_assets/hero.jpg');
  });

  it('mergeProjectsWithOverrides and sanitizeProjectPayload handle removeHeroBackground and galleryRemoveBackground flags', () => {
    const raw1 = 'https://res.cloudinary.com/scp4btzq/image/upload/v1730000001/3drequests/frame1.jpg';
    const raw2 = 'https://res.cloudinary.com/scp4btzq/image/upload/v1730000002/3drequests/frame2.jpg';

    const remoteProjects: RemoteProjectRecord[] = [
      {
        id: 'bg-cutout-item',
        title: 'Cutout Prototype',
        category: 'product',
        categoryLabel: 'Product Design',
        client: 'Studio',
        year: '2026',
        heroImage: raw1,
        removeHeroBackground: true,
        galleryImages: [raw1, raw2],
        galleryRemoveBackground: [true, false],
        summary: 'Transparent background test.',
        creativeRationale: '',
        deliverables: [],
        materials: [],
        software: [],
        technicalSpecs: {
          polycount: '',
          topologyType: '',
          textureResolution: '',
          engineCompatibility: '',
        },
        featured: false,
        isPublished: true,
        isDeleted: false,
        sortOrder: 0,
      },
    ];

    const merged = mergeProjectsWithOverrides([], remoteProjects, DEFAULT_PORTFOLIO_SECTORS, false);
    assert.equal(merged.length, 1);
    assert.equal(
      merged[0].heroImage,
      'https://res.cloudinary.com/scp4btzq/image/upload/e_background_removal/w_1000,c_limit/f_webp,q_auto/v1730000001/3drequests/frame1.jpg'
    );
    assert.equal(merged[0].removeHeroBackground, true);
    assert.equal(
      merged[0].galleryImages[0],
      'https://res.cloudinary.com/scp4btzq/image/upload/e_background_removal/w_1000,c_limit/f_webp,q_auto/v1730000001/3drequests/frame1.jpg'
    );
    assert.equal(
      merged[0].galleryImages[1],
      'https://res.cloudinary.com/scp4btzq/image/upload/f_auto,q_auto/v1730000002/3drequests/frame2.jpg'
    );
    assert.deepEqual(merged[0].galleryRemoveBackground, [true, false]);

    // Reordering flags stays aligned
    assert.deepEqual(reorderBooleanFlags([true, false], 2, 0, 1), [false, true]);

    // Sanitizing stores clean standard URLs alongside boolean flags so originals stay untouched
    const sanitized = sanitizeProjectPayload(merged[0], 'admin-uid');
    assert.equal(sanitized.error, null);
    assert.equal(sanitized.payload?.removeHeroBackground, true);
    assert.deepEqual(sanitized.payload?.galleryRemoveBackground, [true, false]);
    assert.equal(
      sanitized.payload?.heroImage,
      'https://res.cloudinary.com/scp4btzq/image/upload/f_auto,q_auto/v1730000001/3drequests/frame1.jpg'
    );
    assert.equal(
      sanitized.payload?.galleryImages[0],
      'https://res.cloudinary.com/scp4btzq/image/upload/f_auto,q_auto/v1730000001/3drequests/frame1.jpg'
    );
  });

  it('applyProjectBgRemovalToSectors and resolveCrmSectorHeroImage propagate Remove Background to sector cards', () => {
    const sameUrl = 'https://res.cloudinary.com/scp4btzq/image/upload/v1730000010/3drequests/hero.jpg';
    const migratedSectorThumb =
      'https://res.cloudinary.com/scp4btzq/image/upload/v1730000011/3drequests/sectors/character-thumb.jpg';
    const charProjectHero =
      'https://res.cloudinary.com/scp4btzq/image/upload/v1730000012/3drequests/projects/ch-01/hero.jpg';

    const baseSectors = mergeSectorsWithOverrides(
      [],
      [
        {
          id: 'product',
          label: 'Product Design',
          subtitle: 'Hardware',
          thumbnail: sameUrl,
          iconKey: 'cpu',
          sortOrder: 0,
          isPublished: true,
          isDeleted: false,
          preferredProjectId: '',
        },
        {
          id: 'character',
          label: 'Characters',
          subtitle: 'Sculpts',
          thumbnail: migratedSectorThumb,
          iconKey: 'flame',
          sortOrder: 1,
          isPublished: true,
          isDeleted: false,
          preferredProjectId: 'ch-01-vanguard-recon',
        },
      ],
      false
    );

    const projects = mergeProjectsWithOverrides(
      [],
      [
        {
          id: 'prj-01-aether-halo',
          title: 'Aether Halo',
          category: 'product',
          categoryLabel: 'Product Design',
          client: 'Aether',
          year: '2026',
          heroImage: sameUrl,
          removeHeroBackground: true,
          galleryImages: [sameUrl],
          galleryRemoveBackground: [true],
          summary: '',
          creativeRationale: '',
          deliverables: [],
          materials: [],
          software: [],
          technicalSpecs: { polycount: '', topologyType: '', textureResolution: '', engineCompatibility: '' },
          featured: true,
          isPublished: true,
          isDeleted: false,
          sortOrder: 0,
        },
        {
          id: 'ch-01-vanguard-recon',
          title: 'Vanguard 09',
          category: 'character',
          categoryLabel: 'Characters',
          client: 'Studio',
          year: '2026',
          heroImage: charProjectHero,
          removeHeroBackground: true,
          galleryImages: [charProjectHero],
          galleryRemoveBackground: [true],
          summary: '',
          creativeRationale: '',
          deliverables: [],
          materials: [],
          software: [],
          technicalSpecs: { polycount: '', topologyType: '', textureResolution: '', engineCompatibility: '' },
          featured: true,
          isPublished: true,
          isDeleted: false,
          sortOrder: 1,
        },
      ],
      baseSectors,
      false
    );

    const syncedSectors = applyProjectBgRemovalToSectors(baseSectors, projects);
    assert.equal(
      syncedSectors[0].thumbnail,
      'https://res.cloudinary.com/scp4btzq/image/upload/e_background_removal/w_1000,c_limit/f_webp,q_auto/v1730000010/3drequests/hero.jpg'
    );
    assert.equal(
      syncedSectors[1].thumbnail,
      'https://res.cloudinary.com/scp4btzq/image/upload/e_background_removal/w_1000,c_limit/f_webp,q_auto/v1730000011/3drequests/sectors/character-thumb.jpg'
    );
    assert.equal(
      resolveCrmSectorHeroImage(syncedSectors, projects, ['product'], ''),
      'https://res.cloudinary.com/scp4btzq/image/upload/e_background_removal/w_1000,c_limit/f_webp,q_auto/v1730000010/3drequests/hero.jpg'
    );
  });
});
