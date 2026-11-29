import * as THREE from 'three';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { unzipSync } from 'three/addons/libs/fflate.module.js';
import {
  decodeTrianglePaintTree,
  parse3mfHexColor,
  parseSlicerFilamentPalette,
  parseSlicerObjectExtruders,
  resolveExtruderLinearRgb,
  srgbChannelToLinear,
  type SlicerObjectExtruderMap,
  type Vec3Tuple,
} from '../../utils/threeMfColorParser.ts';

interface Parsed3mfResources {
  basematerials: Map<string, { displayColor: string; metallicness?: number; roughness?: number }[]>;
  colorgroups: Map<string, [number, number, number][]>;
  objects: Map<string, Element>;
}

function normalizeArchivePath(rawPath: string): string {
  return (rawPath || '').replace(/^\/+/, '').replace(/\\/g, '/').toLowerCase();
}

function findZipEntryText(
  zip: Record<string, Uint8Array>,
  pattern: RegExp,
  decoder: TextDecoder
): string | null {
  for (const key of Object.keys(zip)) {
    if (pattern.test(key)) {
      return decoder.decode(zip[key]);
    }
  }
  return null;
}

function parseTransformMatrix(attr: string | null): THREE.Matrix4 | null {
  if (!attr) return null;
  const t = attr
    .trim()
    .split(/\s+/)
    .map((n) => parseFloat(n));
  if (t.length < 12 || t.some((n) => !Number.isFinite(n))) return null;
  const m = new THREE.Matrix4();
  m.set(
    t[0], t[3], t[6], t[9],
    t[1], t[4], t[7], t[10],
    t[2], t[5], t[8], t[11],
    0, 0, 0, 1
  );
  return m;
}

function upgradeMaterialsToStudioPbr(root: THREE.Object3D): void {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;

    if (mesh.geometry && !mesh.geometry.attributes.normal) {
      mesh.geometry.computeVertexNormals();
    }

    const convertOne = (mat: THREE.Material): THREE.Material => {
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.side = THREE.DoubleSide;
        return mat;
      }
      if (mat instanceof THREE.MeshPhongMaterial || mat instanceof THREE.MeshLambertMaterial) {
        const std = new THREE.MeshStandardMaterial({
          name: mat.name,
          color: mat.color ? mat.color.clone() : new THREE.Color('#ffffff'),
          map: mat.map || null,
          vertexColors: Boolean(mat.vertexColors),
          transparent: mat.transparent || mat.opacity < 0.999,
          opacity: mat.opacity,
          roughness: 0.36,
          metalness: 0.06,
          side: THREE.DoubleSide,
        });
        mat.dispose();
        return std;
      }
      return mat;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(convertOne);
    } else if (mesh.material) {
      mesh.material = convertOne(mesh.material);
    }
  });
}

function parseResourcesFromModelDoc(doc: Document): Parsed3mfResources {
  const basematerials = new Map<
    string,
    { displayColor: string; metallicness?: number; roughness?: number }[]
  >();
  const colorgroups = new Map<string, [number, number, number][]>();
  const objects = new Map<string, Element>();
  const metallicMap = new Map<string, { metallicness: number; roughness: number }[]>();

  const allElems = doc.getElementsByTagName('*');

  // First pass: collect PBR metallic display properties (namespace-safe)
  for (let i = 0; i < allElems.length; i += 1) {
    const el = allElems[i];
    const localName = (el.localName || el.nodeName).toLowerCase();
    if (localName === 'pbmetallicdisplayproperties') {
      const id = el.getAttribute('id');
      if (!id) continue;
      const entries: { metallicness: number; roughness: number }[] = [];
      for (let j = 0; j < el.children.length; j += 1) {
        const m = el.children[j];
        if ((m.localName || m.nodeName).toLowerCase() !== 'pbmetallic') continue;
        entries.push({
          metallicness: parseFloat(m.getAttribute('metallicness') || '0.06') || 0.06,
          roughness: parseFloat(m.getAttribute('roughness') || '0.36') || 0.36,
        });
      }
      metallicMap.set(id, entries);
    }
  }

  // Second pass: basematerials, colorgroups, and objects (namespace-safe)
  for (let i = 0; i < allElems.length; i += 1) {
    const el = allElems[i];
    const localName = (el.localName || el.nodeName).toLowerCase();
    if (localName === 'basematerials') {
      const id = el.getAttribute('id');
      if (!id) continue;
      const bases: { displayColor: string; metallicness?: number; roughness?: number }[] = [];
      let baseIdx = 0;
      for (let j = 0; j < el.children.length; j += 1) {
        const base = el.children[j];
        if ((base.localName || base.nodeName).toLowerCase() !== 'base') continue;
        const dpId = base.getAttribute('displaypropertiesid') || el.getAttribute('displaypropertiesid');
        const pbr = dpId ? metallicMap.get(dpId)?.[baseIdx] : undefined;
        bases.push({
          displayColor: base.getAttribute('displaycolor') || '#D8DCE3',
          metallicness: pbr?.metallicness,
          roughness: pbr?.roughness,
        });
        baseIdx += 1;
      }
      basematerials.set(id, bases);
    } else if (localName === 'colorgroup') {
      const id = el.getAttribute('id');
      if (!id) continue;
      const list: [number, number, number][] = [];
      for (let j = 0; j < el.children.length; j += 1) {
        const cEl = el.children[j];
        if ((cEl.localName || cEl.nodeName).toLowerCase() !== 'color') continue;
        const parsed = parse3mfHexColor(cEl.getAttribute('color'));
        if (parsed) {
          list.push([
            srgbChannelToLinear(parsed.r),
            srgbChannelToLinear(parsed.g),
            srgbChannelToLinear(parsed.b),
          ]);
        } else {
          list.push([0.75, 0.75, 0.75]);
        }
      }
      colorgroups.set(id, list);
    } else if (localName === 'object') {
      const id = el.getAttribute('id');
      if (id) objects.set(id, el);
    }
  }

  return { basematerials, colorgroups, objects };
}

function getTrianglePaintAttr(triEl: Element): string | null {
  return (
    triEl.getAttribute('paint_color') ||
    triEl.getAttribute('slic3rpe:mmu_segmentation') ||
    triEl.getAttributeNS('*', 'mmu_segmentation') ||
    triEl.getAttributeNS('*', 'paint_color') ||
    null
  );
}

function buildSlicerAwareMesh(
  objectEl: Element,
  resources: Parsed3mfResources,
  parentExtruder: number,
  objectIdForMeta: string,
  extruderMap: SlicerObjectExtruderMap,
  filamentPalette: string[]
): THREE.Mesh | null {
  const meshEl = objectEl.querySelector('mesh');
  if (!meshEl) return null;

  const vertexNodes = meshEl.querySelectorAll('vertices > vertex');
  const triangleNodes = meshEl.querySelectorAll('triangles > triangle');
  if (vertexNodes.length === 0 || triangleNodes.length === 0) return null;

  const verts: Vec3Tuple[] = new Array(vertexNodes.length);
  for (let i = 0; i < vertexNodes.length; i += 1) {
    const v = vertexNodes[i];
    verts[i] = {
      x: parseFloat(v.getAttribute('x') || '0') || 0,
      y: parseFloat(v.getAttribute('y') || '0') || 0,
      z: parseFloat(v.getAttribute('z') || '0') || 0,
    };
  }

  const objPid = objectEl.getAttribute('pid');
  const objPindex = objectEl.getAttribute('pindex');
  const volumeRanges = extruderMap.volumeRanges.get(objectIdForMeta) || [];

  const positions: number[] = [];
  const colors: number[] = [];

  const resolveVolumeExtruder = (triIdx: number): number => {
    for (let r = 0; r < volumeRanges.length; r += 1) {
      if (triIdx >= volumeRanges[r].firstId && triIdx <= volumeRanges[r].lastId) {
        return volumeRanges[r].extruder;
      }
    }
    return parentExtruder;
  };

  for (let i = 0; i < triangleNodes.length; i += 1) {
    const tri = triangleNodes[i];
    const v1Idx = parseInt(tri.getAttribute('v1') || '0', 10);
    const v2Idx = parseInt(tri.getAttribute('v2') || '0', 10);
    const v3Idx = parseInt(tri.getAttribute('v3') || '0', 10);
    const a = verts[v1Idx];
    const b = verts[v2Idx];
    const c = verts[v3Idx];
    if (!a || !b || !c) continue;

    const paintAttr = getTrianglePaintAttr(tri);
    const triPid = tri.getAttribute('pid') || objPid;

    // 1. Bambu / Orca / Prusa per-triangle brush-painted multi-color takes highest priority
    if (paintAttr) {
      const baseExt = resolveVolumeExtruder(i);
      const subTris = decodeTrianglePaintTree(paintAttr, baseExt, a, b, c);
      for (let s = 0; s < subTris.length; s += 1) {
        const sub = subTris[s];
        const [lr, lg, lb] = resolveExtruderLinearRgb(sub.extruder, filamentPalette);
        positions.push(
          sub.v0.x, sub.v0.y, sub.v0.z,
          sub.v1.x, sub.v1.y, sub.v1.z,
          sub.v2.x, sub.v2.y, sub.v2.z
        );
        colors.push(lr, lg, lb, lr, lg, lb, lr, lg, lb);
      }
      continue;
    }

    // 2. Standard 3MF Color Group (per-vertex or per-triangle RGB)
    if (triPid && resources.colorgroups.has(triPid)) {
      const cg = resources.colorgroups.get(triPid)!;
      const p1 = parseInt(tri.getAttribute('p1') ?? objPindex ?? '0', 10);
      const p2 = parseInt(tri.getAttribute('p2') ?? String(p1), 10);
      const p3 = parseInt(tri.getAttribute('p3') ?? String(p1), 10);
      const c1 = cg[p1] || cg[0] || [0.8, 0.8, 0.8];
      const c2 = cg[p2] || c1;
      const c3 = cg[p3] || c1;
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      colors.push(c1[0], c1[1], c1[2], c2[0], c2[1], c2[2], c3[0], c3[1], c3[2]);
      continue;
    }

    // 3. Standard 3MF Base Materials
    if (triPid && resources.basematerials.has(triPid)) {
      const bm = resources.basematerials.get(triPid)!;
      const p1 = parseInt(tri.getAttribute('p1') ?? objPindex ?? '0', 10);
      const entry = bm[p1] || bm[0];
      const parsed = parse3mfHexColor(entry?.displayColor);
      const lr = parsed ? srgbChannelToLinear(parsed.r) : 0.8;
      const lg = parsed ? srgbChannelToLinear(parsed.g) : 0.8;
      const lb = parsed ? srgbChannelToLinear(parsed.b) : 0.8;
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
      colors.push(lr, lg, lb, lr, lg, lb, lr, lg, lb);
      continue;
    }

    // 4. Slicer per-part / per-volume / per-object filament color
    const ext = resolveVolumeExtruder(i);
    const [lr, lg, lb] = resolveExtruderLinearRgb(ext, filamentPalette);
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    colors.push(lr, lg, lb, lr, lg, lb, lr, lg, lb);
  }

  if (positions.length === 0) return null;

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  const name = objectEl.getAttribute('name');
  if (name) mesh.name = name;
  return mesh;
}

function parseSlicerEnhanced3MF(zip: Record<string, Uint8Array>): THREE.Group | null {
  const decoder = new TextDecoder();
  const parser = new DOMParser();

  const projectSettingsJson = findZipEntryText(zip, /^Metadata\/project_settings\.config$/i, decoder);
  const sliceInfoXml = findZipEntryText(zip, /^Metadata\/slice_info\.config$/i, decoder);
  const slic3rConfigText = findZipEntryText(zip, /^Metadata\/Slic3r_PE\.config$/i, decoder);
  const modelSettingsXml = findZipEntryText(zip, /^Metadata\/model_settings\.config$/i, decoder);
  const slic3rModelXml = findZipEntryText(zip, /^Metadata\/Slic3r_PE_model\.config$/i, decoder);

  const filamentPalette = parseSlicerFilamentPalette({
    projectSettingsJson,
    sliceInfoXml,
    slic3rConfigText,
  });
  const extruderMap = parseSlicerObjectExtruders({
    modelSettingsXml,
    slic3rModelXml,
  });

  // Identify root .model file and all sub-models (e.g., 3D/Objects/object_1.model)
  const modelDocs = new Map<string, Document>();
  const modelResources = new Map<string, Parsed3mfResources>();
  let rootModelPath: string | null = null;
  let hasSlicerPaintOrSubModels =
    filamentPalette.length > 0 ||
    extruderMap.objectExtruders.size > 0 ||
    extruderMap.partExtruders.size > 0 ||
    extruderMap.volumeRanges.size > 0;
  let hasEmbeddedTextures = false;

  for (const key of Object.keys(zip)) {
    const normKey = normalizeArchivePath(key);
    if (/^3D\/Textures?\//i.test(normKey)) {
      hasEmbeddedTextures = true;
    }
    if (!/^3D\/.*\.model$/i.test(normKey)) continue;
    const text = decoder.decode(zip[key]);
    if (
      !hasSlicerPaintOrSubModels &&
      (text.includes('paint_color=') ||
        text.includes('mmu_segmentation=') ||
        /p:path\s*=/i.test(text))
    ) {
      hasSlicerPaintOrSubModels = true;
    }
    const doc = parser.parseFromString(text, 'application/xml');
    modelDocs.set(normKey, doc);
    modelResources.set(normKey, parseResourcesFromModelDoc(doc));
    if (/^3D\/[^/]+\.model$/i.test(normKey)) {
      rootModelPath = normKey;
    }
  }

  // If this is a standard UV-textured 3MF without slicer painting, let ThreeMFLoader handle textures
  if (hasEmbeddedTextures && !hasSlicerPaintOrSubModels) {
    return null;
  }

  if (!hasSlicerPaintOrSubModels || !rootModelPath) {
    return null;
  }

  const rootDoc = modelDocs.get(rootModelPath);
  if (!rootDoc) return null;

  const buildObjectRecursive = (
    modelPath: string,
    objectId: string,
    inheritedExtruder: number,
    rootObjectId: string,
    depth = 0
  ): THREE.Object3D | null => {
    if (depth > 16) return null;
    const res = modelResources.get(modelPath);
    if (!res) return null;
    const objEl = res.objects.get(objectId);
    if (!objEl) return null;

    const partExt =
      extruderMap.partExtruders.get(`${rootObjectId}:${objectId}`) ??
      extruderMap.partExtruders.get(`part:${objectId}`);
    const objExt = extruderMap.objectExtruders.get(objectId);
    const activeExtruder = partExt ?? objExt ?? inheritedExtruder;

    // Direct mesh object
    if (objEl.querySelector('mesh')) {
      return buildSlicerAwareMesh(
        objEl,
        res,
        activeExtruder,
        rootObjectId,
        extruderMap,
        filamentPalette
      );
    }

    // Composite object with <components><component .../></components>
    const compNodes = objEl.querySelectorAll('components > component');
    if (compNodes.length === 0) return null;

    const group = new THREE.Group();
    const objName = objEl.getAttribute('name');
    if (objName) group.name = objName;

    compNodes.forEach((comp) => {
      const targetId = comp.getAttribute('objectid');
      if (!targetId) return;
      const pPathAttr =
        comp.getAttribute('p:path') ||
        comp.getAttributeNS('http://schemas.microsoft.com/3dmanufacturing/production/2015/06', 'path');
      const targetPath = pPathAttr ? normalizeArchivePath(pPathAttr) : modelPath;

      const childObj = buildObjectRecursive(
        targetPath,
        targetId,
        activeExtruder,
        rootObjectId,
        depth + 1
      );
      if (!childObj) return;

      const matrix = parseTransformMatrix(comp.getAttribute('transform'));
      if (matrix) {
        childObj.applyMatrix4(matrix);
      }
      group.add(childObj);
    });

    return group.children.length > 0 ? group : null;
  };

  const rootGroup = new THREE.Group();
  const buildItems = rootDoc.querySelectorAll('build > item');
  buildItems.forEach((item) => {
    const objId = item.getAttribute('objectid');
    if (!objId) return;
    const pPathAttr =
      item.getAttribute('p:path') ||
      item.getAttributeNS('http://schemas.microsoft.com/3dmanufacturing/production/2015/06', 'path');
    const targetPath = pPathAttr ? normalizeArchivePath(pPathAttr) : rootModelPath!;
    const defaultExt = extruderMap.objectExtruders.get(objId) ?? 1;

    const built = buildObjectRecursive(targetPath, objId, defaultExt, objId, 0);
    if (!built) return;
    const matrix = parseTransformMatrix(item.getAttribute('transform'));
    if (matrix) {
      built.applyMatrix4(matrix);
    }
    rootGroup.add(built);
  });

  return rootGroup.children.length > 0 ? rootGroup : null;
}

function yieldToBrowserFrame(): Promise<void> {
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

/**
 * Parses an already-downloaded .3mf ArrayBuffer with full color & PBR studio fidelity:
 * - Standard 3MF Base Materials, Color Groups, PBR Metallic Display Properties, and 2D Textures
 * - Bambu Studio / OrcaSlicer filament palettes, per-part extruders, p:path assemblies, and per-triangle paint_color
 * - PrusaSlicer filament palettes, volume extruders, and mmu_segmentation painting
 * - Automatic Z-up -> Y-up orientation and MeshStandardMaterial PBR upgrade
 */
export async function loadEnhanced3MFFromBuffer(
  buffer: ArrayBuffer,
  onStage?: (percent: number, stage: string) => void
): Promise<THREE.Group> {
  onStage?.(88, 'Extracting 3MF archive & filament palettes...');
  await yieldToBrowserFrame();

  let parsedGroup: THREE.Group | null = null;
  try {
    const zip = unzipSync(new Uint8Array(buffer));
    onStage?.(91, 'Decoding 3MF geometry & multi-color layers...');
    await yieldToBrowserFrame();
    parsedGroup = parseSlicerEnhanced3MF(zip);
  } catch (err) {
    console.warn('[Enhanced3MF] Slicer multi-color parse fell back to ThreeMFLoader:', err);
  }

  if (!parsedGroup) {
    onStage?.(92, 'Decoding standard 3MF materials...');
    await yieldToBrowserFrame();
    const threeMfLoader = new ThreeMFLoader();
    parsedGroup = threeMfLoader.parse(buffer);
  }

  onStage?.(95, 'Applying PBR studio lighting materials...');
  await yieldToBrowserFrame();
  upgradeMaterialsToStudioPbr(parsedGroup);

  // 3MF spec is Z-up; rotate into Three.js Y-up so models stand upright like .GLB
  const uprightWrapper = new THREE.Group();
  parsedGroup.rotation.x = -Math.PI / 2;
  uprightWrapper.add(parsedGroup);
  return uprightWrapper;
}

export async function loadEnhanced3MF(
  url: string,
  onStage?: (percent: number, stage: string) => void
): Promise<THREE.Group> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch 3MF model (${response.status})`);
  }
  const buffer = await response.arrayBuffer();
  return loadEnhanced3MFFromBuffer(buffer, onStage);
}
