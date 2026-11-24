import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PORTFOLIO_SECTORS,
  slugifyCmsId,
  isValidImageReference,
  mergeSectorsWithOverrides,
  mergeProjectsWithOverrides,
  reorderGalleryImages,
  sanitizeSectorPayload,
  sanitizeProjectPayload,
  type RemoteSectorRecord,
  type RemoteProjectRecord,
} from './portfolioCmsMath.ts';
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
});
