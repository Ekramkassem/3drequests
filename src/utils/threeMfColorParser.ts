export interface ParsedRgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface PaintedSubTriangle {
  v0: Vec3Tuple;
  v1: Vec3Tuple;
  v2: Vec3Tuple;
  extruder: number; // 1-based extruder slot
}

export interface VolumeExtruderRange {
  firstId: number;
  lastId: number;
  extruder: number;
}

export interface SlicerObjectExtruderMap {
  objectExtruders: Map<string, number>;
  partExtruders: Map<string, number>; // key: `${objectId}:${partId}` or `part:${partId}`
  volumeRanges: Map<string, VolumeExtruderRange[]>; // key: objectId
}

export const DEFAULT_FILAMENT_PALETTE = [
  '#E4E7EC', // Slot 1: Light Neutral
  '#FE1E34', // Slot 2: Studio Crimson
  '#22D3EE', // Slot 3: Cyan
  '#F59E0B', // Slot 4: Amber Gold
  '#10B981', // Slot 5: Emerald
  '#3B82F6', // Slot 6: Cobalt
  '#A855F7', // Slot 7: Violet
  '#1E222B', // Slot 8: Obsidian
];

/**
 * Parses a 3MF/slicer hex color string (#RGB, #RRGGBB, #RRGGBBAA) into sRGB 0..1 RGBA.
 */
export function parse3mfHexColor(raw: string | null | undefined): ParsedRgbaColor | null {
  if (!raw) return null;
  let hex = raw.trim();
  if (!hex) return null;
  if (hex.startsWith('#')) hex = hex.slice(1);
  if (hex.length === 3) {
    hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
  }
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hex)) {
    return null;
  }
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
  return { r, g, b, a };
}

/**
 * Converts a single sRGB channel [0..1] to linear space for Three.js vertex colors.
 */
export function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Normalizes any valid hex color to uppercase #RRGGBB (or #RRGGBBAA).
 */
export function normalizeHexString(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let hex = raw.trim();
  if (!hex) return null;
  if (!hex.startsWith('#')) hex = `#${hex}`;
  if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hex)) {
    return hex.toUpperCase();
  }
  return null;
}

/**
 * Extracts 1-based filament hex colors (returned as 0-based array where index 0 = Extruder 1)
 * from Bambu Studio / OrcaSlicer / PrusaSlicer metadata text files.
 */
export function parseSlicerFilamentPalette(metadataTexts: {
  projectSettingsJson?: string | null;
  sliceInfoXml?: string | null;
  slic3rConfigText?: string | null;
}): string[] {
  const palette: string[] = [];

  // 1. Bambu Studio / OrcaSlicer: Metadata/project_settings.config (JSON)
  if (metadataTexts.projectSettingsJson) {
    try {
      const parsed = JSON.parse(metadataTexts.projectSettingsJson) as Record<string, unknown>;
      const candidates = [
        parsed.filament_colour,
        parsed.filament_color,
        parsed.extruder_colour,
        parsed.default_filament_colour,
      ];
      for (const candidate of candidates) {
        if (Array.isArray(candidate) && candidate.length > 0) {
          candidate.forEach((val, idx) => {
            const norm = typeof val === 'string' ? normalizeHexString(val) : null;
            if (norm && !palette[idx]) {
              palette[idx] = norm;
            }
          });
        }
      }
    } catch {
      // Ignore invalid JSON
    }
  }

  // 2. Bambu Studio / OrcaSlicer: Metadata/slice_info.config (XML <filament id="1" color="#RRGGBB"/>)
  if (metadataTexts.sliceInfoXml) {
    const filamentTagRegex = /<filament\b[^>]*>/gi;
    let match: RegExpExecArray | null;
    while ((match = filamentTagRegex.exec(metadataTexts.sliceInfoXml)) !== null) {
      const tag = match[0];
      const idMatch = tag.match(/\bid\s*=\s*["'](\d+)["']/i);
      const colorMatch = tag.match(/\bcolor\s*=\s*["']([^"']+)["']/i);
      if (idMatch && colorMatch) {
        const idx = Math.max(0, parseInt(idMatch[1], 10) - 1);
        const norm = normalizeHexString(colorMatch[1]);
        if (norm && !palette[idx]) {
          palette[idx] = norm;
        }
      }
    }
  }

  // 3. PrusaSlicer / SuperSlicer: Metadata/Slic3r_PE.config (; extruder_colour = #FF0000;#00FF00)
  if (metadataTexts.slic3rConfigText) {
    const lines = metadataTexts.slic3rConfigText.split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*;?\s*(extruder_colour|filament_colour)\s*=\s*(.+)$/i);
      if (!m) continue;
      const tokens = m[2]
        .split(/[;,]/)
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
      tokens.forEach((tok, idx) => {
        const norm = normalizeHexString(tok);
        if (norm && !palette[idx]) {
          palette[idx] = norm;
        }
      });
    }
  }

  // Fill any sparse holes with deterministic fallback palette colors
  for (let i = 0; i < palette.length; i += 1) {
    if (!palette[i]) {
      palette[i] = DEFAULT_FILAMENT_PALETTE[i % DEFAULT_FILAMENT_PALETTE.length];
    }
  }

  return palette;
}

/**
 * Parses Bambu/Orca `Metadata/model_settings.config` and PrusaSlicer `Metadata/Slic3r_PE_model.config`
 * without requiring a DOMParser (works identically in Node unit tests and browser).
 */
export function parseSlicerObjectExtruders(metadataTexts: {
  modelSettingsXml?: string | null;
  slic3rModelXml?: string | null;
}): SlicerObjectExtruderMap {
  const objectExtruders = new Map<string, number>();
  const partExtruders = new Map<string, number>();
  const volumeRanges = new Map<string, VolumeExtruderRange[]>();

  const parseExtruderMeta = (block: string): number | null => {
    const m = block.match(/<metadata\b[^>]*\bkey\s*=\s*["']extruder["'][^>]*\bvalue\s*=\s*["'](\d+)["'][^>]*\/?>/i)
      || block.match(/<metadata\b[^>]*\bvalue\s*=\s*["'](\d+)["'][^>]*\bkey\s*=\s*["']extruder["'][^>]*\/?>/i);
    if (!m) return null;
    const val = parseInt(m[1], 10);
    return Number.isFinite(val) && val >= 1 ? val : null;
  };

  const processXml = (xml: string | null | undefined) => {
    if (!xml) return;
    const objectRegex = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi;
    let objMatch: RegExpExecArray | null;
    while ((objMatch = objectRegex.exec(xml)) !== null) {
      const objAttrs = objMatch[1];
      const objBody = objMatch[2];
      const objIdMatch = objAttrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
      if (!objIdMatch) continue;
      const objId = objIdMatch[1];

      // Strip <part> and <volume> children temporarily to read object-level metadata
      const objLevelBody = objBody
        .replace(/<part\b[\s\S]*?<\/part>/gi, '')
        .replace(/<volume\b[\s\S]*?<\/volume>/gi, '');
      const objExtruder = parseExtruderMeta(objLevelBody);
      if (objExtruder !== null) {
        objectExtruders.set(objId, objExtruder);
      }

      // Bambu / Orca <part id="...">
      const partRegex = /<part\b([^>]*)>([\s\S]*?)<\/part>/gi;
      let partMatch: RegExpExecArray | null;
      while ((partMatch = partRegex.exec(objBody)) !== null) {
        const partAttrs = partMatch[1];
        const partBody = partMatch[2];
        const partIdMatch = partAttrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
        const partExt = parseExtruderMeta(partBody);
        if (partIdMatch && partExt !== null) {
          partExtruders.set(`${objId}:${partIdMatch[1]}`, partExt);
          if (!partExtruders.has(`part:${partIdMatch[1]}`)) {
            partExtruders.set(`part:${partIdMatch[1]}`, partExt);
          }
        }
      }

      // PrusaSlicer <volume firstid="0" lastid="120">
      const volRegex = /<volume\b([^>]*)>([\s\S]*?)<\/volume>/gi;
      let volMatch: RegExpExecArray | null;
      while ((volMatch = volRegex.exec(objBody)) !== null) {
        const volAttrs = volMatch[1];
        const volBody = volMatch[2];
        const firstMatch = volAttrs.match(/\bfirstid\s*=\s*["'](\d+)["']/i);
        const lastMatch = volAttrs.match(/\blastid\s*=\s*["'](\d+)["']/i);
        const volExt = parseExtruderMeta(volBody);
        if (firstMatch && lastMatch && volExt !== null) {
          const list = volumeRanges.get(objId) || [];
          list.push({
            firstId: parseInt(firstMatch[1], 10),
            lastId: parseInt(lastMatch[1], 10),
            extruder: volExt,
          });
          volumeRanges.set(objId, list);
        }
      }
    }
  };

  processXml(metadataTexts.modelSettingsXml);
  processXml(metadataTexts.slic3rModelXml);

  return { objectExtruders, partExtruders, volumeRanges };
}

function midpoint(a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
  };
}

/**
 * Decodes Bambu Studio / OrcaSlicer `paint_color` or PrusaSlicer `slic3rpe:mmu_segmentation`
 * hex-encoded TriangleSelector subdivision tree into colored leaf sub-triangles.
 *
 * Nibbles are read right-to-left:
 * - low 2 bits = number of split sides (0..3)
 * - high 2 bits = leaf state (when split==0; state==3 reads next nibble + 3 for extruders 3..18)
 *                 or specialSide (when split==1 or 2)
 */
export function decodeTrianglePaintTree(
  rawHex: string | null | undefined,
  baseExtruder: number,
  v0: Vec3Tuple,
  v1: Vec3Tuple,
  v2: Vec3Tuple
): PaintedSubTriangle[] {
  const safeBase = Math.max(1, baseExtruder || 1);
  const hex = (rawHex || '').trim();
  if (!hex || !/^[0-9a-fA-F]+$/.test(hex)) {
    return [{ v0, v1, v2, extruder: safeBase }];
  }

  let cursor = hex.length - 1;
  const output: PaintedSubTriangle[] = [];
  const MAX_SUB_TRIANGLES = 512;

  const readNibble = (): number => {
    if (cursor < 0) return 0;
    const val = parseInt(hex[cursor], 16);
    cursor -= 1;
    return Number.isNaN(val) ? 0 : val;
  };

  const decodeNode = (a: Vec3Tuple, b: Vec3Tuple, c: Vec3Tuple, depth: number): void => {
    if (output.length >= MAX_SUB_TRIANGLES) return;
    if (cursor < 0 || depth > 12) {
      output.push({ v0: a, v1: b, v2: c, extruder: safeBase });
      return;
    }

    const nibble = readNibble();
    const splitSides = nibble & 0x3;
    const high = (nibble >> 2) & 0x3;

    if (splitSides === 0) {
      let state = high;
      if (state === 3) {
        const ext = readNibble();
        state = 3 + ext;
      }
      const extruder = state === 0 ? safeBase : state;
      output.push({ v0: a, v1: b, v2: c, extruder });
      return;
    }

    const pts = [a, b, c];
    let children: [Vec3Tuple, Vec3Tuple, Vec3Tuple][];

    if (splitSides === 1) {
      // 1 split side -> 2 children (specialSide = edge index 0, 1, or 2 that is split)
      const s = high % 3;
      const p0 = pts[s];
      const p1 = pts[(s + 1) % 3];
      const p2 = pts[(s + 2) % 3];
      const m0 = midpoint(p0, p1);
      children = [
        [p2, p0, m0],
        [m0, p1, p2],
      ];
    } else if (splitSides === 2) {
      // 2 split sides -> 3 children (specialSide = edge index that is split first; next edge is also split)
      const s = high % 3;
      const p0 = pts[s];
      const p1 = pts[(s + 1) % 3];
      const p2 = pts[(s + 2) % 3];
      const m0 = midpoint(p0, p1);
      const m2 = midpoint(p2, p0);
      children = [
        [p0, m0, m2],
        [m0, p1, p2],
        [m2, m0, p2],
      ];
    } else {
      // 3 split sides -> 4 children (all 3 edges split at midpoints)
      const m0 = midpoint(a, b);
      const m1 = midpoint(b, c);
      const m2 = midpoint(c, a);
      children = [
        [a, m0, m2],
        [m0, b, m1],
        [m2, m1, c],
        [m0, m1, m2],
      ];
    }

    // PrusaSlicer / Bambu serializes child[0..N-1] then parent; reading right-to-left visits N-1 down to 0
    for (let i = children.length - 1; i >= 0; i -= 1) {
      const [ca, cb, cc] = children[i];
      decodeNode(ca, cb, cc, depth + 1);
    }
  };

  decodeNode(v0, v1, v2, 0);
  return output.length > 0 ? output : [{ v0, v1, v2, extruder: safeBase }];
}

/**
 * Resolves the linear RGB color for a 1-based filament extruder index from the parsed palette.
 */
export function resolveExtruderLinearRgb(
  extruder: number,
  palette: string[]
): [number, number, number] {
  const idx = Math.max(0, (extruder || 1) - 1);
  const hex =
    palette[idx] || DEFAULT_FILAMENT_PALETTE[idx % DEFAULT_FILAMENT_PALETTE.length];
  const parsed = parse3mfHexColor(hex) || { r: 0.85, g: 0.87, b: 0.9, a: 1 };
  return [
    srgbChannelToLinear(parsed.r),
    srgbChannelToLinear(parsed.g),
    srgbChannelToLinear(parsed.b),
  ];
}
