import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import type {
  ModelFormat3D,
  ProceduralModelPreset,
  ProductDownloadRecord,
  ProductFileAsset,
  ProductOrderReceipt,
  ProductTaxMode,
  ProductViewRecord,
  StudioProduct3D,
} from '../types.ts';
import {
  calculateProductPricing,
  deriveVersionLabelFromFileName,
  detect3DModelFormat,
  sanitizeProductForFirestore,
  sanitizeProductViewerSettings,
  slugifyProductSlug,
  STARTER_DEMO_PRODUCTS,
} from './productDeliveryMath.ts';

const RECEIPT_STORAGE_PREFIX = 'studio_3d_order_receipt_v1:';
const VISITOR_ID_STORAGE_KEY = 'studio_3d_visitor_id_v1';
const VISITED_SLUGS_STORAGE_KEY = 'studio_3d_visited_slugs_v1';
const LOCAL_VIEWS_KEY = 'studio_3d_local_views_v1';
const LOCAL_ORDERS_KEY = 'studio_3d_local_orders_v1';
const LOCAL_DOWNLOADS_KEY = 'studio_3d_local_downloads_v1';

const VALID_3D_FORMATS: ModelFormat3D[] = ['glb', 'gltf', 'obj', 'stl', 'fbx', '3mf', 'zip'];
const VALID_PRESETS: ProceduralModelPreset[] = ['mecha-helm', 'chrono-core', 'sentinel-bust'];

const TIMEZONE_COUNTRY_HINTS: Record<string, { code: string; name: string }> = {
  'Africa/Cairo': { code: 'EG', name: 'Egypt' },
  'Asia/Riyadh': { code: 'SA', name: 'Saudi Arabia' },
  'Asia/Dubai': { code: 'AE', name: 'United Arab Emirates' },
  'Asia/Kuwait': { code: 'KW', name: 'Kuwait' },
  'Asia/Qatar': { code: 'QA', name: 'Qatar' },
  'Asia/Amman': { code: 'JO', name: 'Jordan' },
  'Europe/London': { code: 'GB', name: 'United Kingdom' },
  'Europe/Paris': { code: 'FR', name: 'France' },
  'Europe/Berlin': { code: 'DE', name: 'Germany' },
  'Europe/Madrid': { code: 'ES', name: 'Spain' },
  'Europe/Rome': { code: 'IT', name: 'Italy' },
  'Europe/Amsterdam': { code: 'NL', name: 'Netherlands' },
  'America/New_York': { code: 'US', name: 'United States' },
  'America/Chicago': { code: 'US', name: 'United States' },
  'America/Denver': { code: 'US', name: 'United States' },
  'America/Los_Angeles': { code: 'US', name: 'United States' },
  'America/Toronto': { code: 'CA', name: 'Canada' },
  'America/Vancouver': { code: 'CA', name: 'Canada' },
  'Australia/Sydney': { code: 'AU', name: 'Australia' },
  'Asia/Tokyo': { code: 'JP', name: 'Japan' },
  'Asia/Seoul': { code: 'KR', name: 'South Korea' },
  'Asia/Singapore': { code: 'SG', name: 'Singapore' },
  'Asia/Kolkata': { code: 'IN', name: 'India' },
  'America/Sao_Paulo': { code: 'BR', name: 'Brazil' },
};

function timestampToMs(val: unknown): number | undefined {
  if (!val) return undefined;
  if (typeof val === 'number') return val;
  const ts = val as Timestamp;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  return undefined;
}

function readLocalList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function appendLocalItem<T extends { id?: string; orderId?: string }>(
  key: string,
  item: T,
  maxItems = 250
): void {
  try {
    const existing = readLocalList<T>(key);
    const itemKey = item.id || item.orderId;
    const filtered = itemKey
      ? existing.filter((x) => (x.id || x.orderId) !== itemKey)
      : existing;
    filtered.unshift(item);
    localStorage.setItem(key, JSON.stringify(filtered.slice(0, maxItems)));
  } catch {
    // Ignore storage quota issues
  }
}

function getOrCreateVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const created = `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `vis_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
}

function inferCountryFromTimezone(): { countryCode: string; countryName: string } {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    if (tz && TIMEZONE_COUNTRY_HINTS[tz]) {
      return {
        countryCode: TIMEZONE_COUNTRY_HINTS[tz].code,
        countryName: TIMEZONE_COUNTRY_HINTS[tz].name,
      };
    }
    if (tz.startsWith('America/')) return { countryCode: 'US', countryName: 'United States' };
  } catch {
    // Ignore Intl errors
  }
  return { countryCode: 'UN', countryName: 'Direct / Local' };
}

function parseFirestoreFiles(
  rawFiles: unknown,
  fallbackPreset: ProceduralModelPreset
): ProductFileAsset[] | undefined {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) return undefined;
  const parsed: ProductFileAsset[] = [];
  rawFiles.forEach((item, idx) => {
    if (!item || typeof item !== 'object') return;
    const rec = item as Record<string, unknown>;
    const fileName = String(rec.fileName || '');
    const rawFmt = String(rec.format || '') as ModelFormat3D;
    const format: ModelFormat3D = VALID_3D_FORMATS.includes(rawFmt)
      ? rawFmt
      : detect3DModelFormat(fileName || String(rec.modelUrl || ''));
    const rawPreset = String(rec.proceduralPreset || '') as ProceduralModelPreset;
    const proceduralPreset: ProceduralModelPreset = VALID_PRESETS.includes(rawPreset)
      ? rawPreset
      : fallbackPreset;

    parsed.push({
      id: String(rec.id || `file-${idx + 1}`),
      label: String(rec.label || deriveVersionLabelFromFileName(fileName, idx + 1)),
      fileName,
      format,
      fileSizeBytes: Math.max(0, Math.round(Number(rec.fileSizeBytes) || 0)),
      modelUrl: String(rec.modelUrl || ''),
      driveFileId: String(rec.driveFileId || ''),
      driveShareUrl: String(rec.driveShareUrl || ''),
      driveDownloadUrl: String(rec.driveDownloadUrl || ''),
      proceduralPreset,
      allowPreview: rec.allowPreview !== false,
      allowDownload: rec.allowDownload !== false,
    });
  });
  return parsed.length > 0 ? parsed : undefined;
}

export function mapFirestoreDocToProduct(
  id: string,
  raw: Record<string, unknown>
): StudioProduct3D {
  const priceUsd = Number(raw.priceUsd) || 0;
  const taxMode: ProductTaxMode = raw.taxMode === 'fixed' ? 'fixed' : 'percent';
  const taxValue = Number(raw.taxValue) || 0;
  const pricing = calculateProductPricing(priceUsd, taxMode, taxValue);

  const rawFormat = String(raw.modelFormat || 'glb') as ModelFormat3D;
  const modelFormat: ModelFormat3D = VALID_3D_FORMATS.includes(rawFormat) ? rawFormat : 'glb';

  const rawPreset = String(raw.proceduralPreset || 'mecha-helm') as ProceduralModelPreset;
  const proceduralPreset: ProceduralModelPreset = VALID_PRESETS.includes(rawPreset)
    ? rawPreset
    : 'mecha-helm';

  const files = parseFirestoreFiles(raw.files, proceduralPreset);

  return {
    id,
    slug: String(raw.slug || id),
    name: String(raw.name || 'Untitled 3D Asset'),
    description: String(raw.description || ''),
    thumbnailUrl: String(raw.thumbnailUrl || ''),
    priceUsd: pricing.subtotalUsd,
    taxMode: pricing.taxMode,
    taxValue: pricing.taxValue,
    taxAmountUsd: pricing.taxAmountUsd,
    totalUsd: pricing.totalUsd,
    currency: 'USD',
    modelFormat,
    modelFileName: String(raw.modelFileName || ''),
    modelFileSizeBytes: Math.max(0, Math.round(Number(raw.modelFileSizeBytes) || 0)),
    modelUrl: String(raw.modelUrl || ''),
    driveFileId: String(raw.driveFileId || ''),
    driveShareUrl: String(raw.driveShareUrl || ''),
    driveDownloadUrl: String(raw.driveDownloadUrl || ''),
    ...(files ? { files } : {}),
    proceduralPreset,
    ...(raw.viewerSettings && typeof raw.viewerSettings === 'object'
      ? { viewerSettings: sanitizeProductViewerSettings(raw.viewerSettings) }
      : {}),
    isPublished: raw.isPublished !== false,
    isStarterDemo: false,
    createdAtMs: timestampToMs(raw.createdAt),
    updatedAtMs: timestampToMs(raw.updatedAt),
  };
}

export function subscribeStudioProducts(
  isAdmin: boolean,
  onProducts: (products: StudioProduct3D[]) => void,
  onError?: (err: Error) => void
): () => void {
  const colRef = collection(db, 'studio_products');
  const q = isAdmin ? query(colRef) : query(colRef, where('isPublished', '==', true));

  return onSnapshot(
    q,
    (snap) => {
      const remoteMap = new Map<string, StudioProduct3D>();
      snap.forEach((docSnap) => {
        const mapped = mapFirestoreDocToProduct(
          docSnap.id,
          docSnap.data() as Record<string, unknown>
        );
        remoteMap.set(mapped.slug, mapped);
      });

      const merged: StudioProduct3D[] = Array.from(remoteMap.values()).sort(
        (a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0)
      );

      for (const starter of STARTER_DEMO_PRODUCTS) {
        if (!remoteMap.has(starter.slug)) {
          merged.push(starter);
        }
      }
      onProducts(merged);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'studio_products');
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(error)));
      }
      onProducts([...STARTER_DEMO_PRODUCTS]);
    }
  );
}

export async function fetchStudioProductBySlug(
  rawSlug: string
): Promise<StudioProduct3D | null> {
  const slug = slugifyProductSlug(rawSlug, '');
  if (!slug) return null;

  try {
    const ref = doc(db, 'studio_products', slug);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapFirestoreDocToProduct(snap.id, snap.data() as Record<string, unknown>);
    }
  } catch {
    // Fall back to starter catalog if offline or document is not in Firestore
  }

  const starter = STARTER_DEMO_PRODUCTS.find((p) => p.slug === slug);
  if (starter) return starter;

  try {
    const q = query(
      collection(db, 'studio_products'),
      where('slug', '==', slug),
      where('isPublished', '==', true)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const first = snap.docs[0];
      return mapFirestoreDocToProduct(first.id, first.data() as Record<string, unknown>);
    }
  } catch {
    // Ignore fallback scan errors
  }

  return null;
}

export async function saveStudioProduct(
  draft: StudioProduct3D,
  previousSlug?: string
): Promise<{ ok: boolean; product?: StudioProduct3D; error?: string }> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    return { ok: false, error: 'You must be signed in as Studio Admin to save products.' };
  }

  const slug = slugifyProductSlug(draft.slug || draft.name, '');
  if (!slug || slug.length < 2) {
    return { ok: false, error: 'Please provide a valid URL slug (at least 2 letters or numbers).' };
  }
  if (!draft.name.trim()) {
    return { ok: false, error: 'Product name is required.' };
  }

  const payload = sanitizeProductForFirestore({ ...draft, id: slug, slug }, uid);
  const targetRef = doc(db, 'studio_products', slug);

  try {
    const existingSnap = await getDoc(targetRef);
    const fullDoc = existingSnap.exists()
      ? {
          ...payload,
          createdAt: existingSnap.data().createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      : {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

    await setDoc(targetRef, fullDoc);

    if (previousSlug && previousSlug !== slug) {
      const oldRef = doc(db, 'studio_products', previousSlug);
      const oldSnap = await getDoc(oldRef);
      if (oldSnap.exists()) {
        await deleteDoc(oldRef);
      }
    }

    const saved = mapFirestoreDocToProduct(slug, payload);
    return { ok: true, product: saved };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, `studio_products/${slug}`);
    } catch {
      // Logged
    }
    const errCode = (error as { code?: string } | null)?.code;
    const baseMsg = error instanceof Error ? error.message : 'Failed to save product to Firestore.';
    const detail =
      errCode === 'permission-denied'
        ? ` (${auth.currentUser?.email || 'signed-out'}, verified: ${String(auth.currentUser?.emailVerified)}, db: ${auth.app.options.projectId})`
        : '';
    return {
      ok: false,
      error: `${baseMsg}${detail}`,
    };
  }
}

export async function saveProductViewerSettings(
  productSlug: string,
  viewerSettings: unknown
): Promise<{ ok: boolean; viewerSettings?: ReturnType<typeof sanitizeProductViewerSettings>; error?: string }> {
  const user = auth.currentUser;
  const uid = user?.uid;
  if (!uid) {
    return { ok: false, error: 'You must be signed in as Studio Admin to save 3D stage settings.' };
  }

  const slug = slugifyProductSlug(productSlug, '');
  if (!slug || slug.length < 2) {
    return { ok: false, error: 'Save the product first before saving 3D stage settings.' };
  }

  const sanitized = sanitizeProductViewerSettings(viewerSettings);
  const targetRef = doc(db, 'studio_products', slug);

  try {
    await updateDoc(targetRef, {
      viewerSettings: sanitized,
      updatedBy: uid.slice(0, 128),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, viewerSettings: sanitized };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.UPDATE, `studio_products/${slug}`);
    } catch {
      // Logged
    }
    const errCode = (error as { code?: string } | null)?.code;
    const baseMsg =
      error instanceof Error ? error.message : 'Failed to save 3D stage settings to Firestore.';
    const detail =
      errCode === 'permission-denied'
        ? ` (path: studio_products/${slug}, signed in: ${user?.email || 'none'}, verified: ${String(user?.emailVerified)})`
        : '';
    return {
      ok: false,
      error: `${baseMsg}${detail}`,
    };
  }
}

export async function deleteStudioProduct(
  slug: string
): Promise<{ ok: boolean; error?: string }> {
  if (!auth.currentUser?.uid) {
    return { ok: false, error: 'Admin sign-in required.' };
  }
  try {
    await deleteDoc(doc(db, 'studio_products', slug));
    return { ok: true };
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, `studio_products/${slug}`);
    } catch {
      // Logged
    }
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Could not delete product.',
    };
  }
}

export async function recordProductOrderReceipt(
  receipt: ProductOrderReceipt
): Promise<{ ok: boolean; error?: string }> {
  try {
    sessionStorage.setItem(
      `${RECEIPT_STORAGE_PREFIX}${receipt.productSlug}:${receipt.orderId}`,
      JSON.stringify(receipt)
    );
    sessionStorage.setItem(
      `${RECEIPT_STORAGE_PREFIX}latest:${receipt.productSlug}`,
      JSON.stringify(receipt)
    );
  } catch {
    // Ignore storage quota issues
  }

  const safeOrderId =
    receipt.orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96) || `ORD-${Date.now()}`;
  const safeProductId =
    receipt.productId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'asset';
  const normalizedReceipt: ProductOrderReceipt = {
    ...receipt,
    orderId: safeOrderId,
    productId: safeProductId,
    buyerName: (receipt.buyerName || 'Studio Client').slice(0, 120),
    buyerEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(receipt.buyerEmail)
      ? receipt.buyerEmail.slice(0, 160)
      : 'client@3drequests.com',
  };

  appendLocalItem(LOCAL_ORDERS_KEY, normalizedReceipt);

  try {
    await setDoc(doc(db, 'product_orders', safeOrderId), {
      orderId: safeOrderId,
      captureId: normalizedReceipt.captureId.slice(0, 96) || safeOrderId,
      productId: safeProductId,
      productSlug: normalizedReceipt.productSlug.slice(0, 80),
      productName: normalizedReceipt.productName.slice(0, 140),
      subtotalUsd: Number(normalizedReceipt.subtotalUsd) || 0,
      taxAmountUsd: Number(normalizedReceipt.taxAmountUsd) || 0,
      totalUsd: Number(normalizedReceipt.totalUsd) || 0,
      currency: 'USD',
      buyerName: normalizedReceipt.buyerName,
      buyerEmail: normalizedReceipt.buyerEmail,
      paymentMethod: (normalizedReceipt.paymentMethod || 'PayPal Checkout').slice(0, 120),
      status: 'paid',
      createdAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (error) {
    console.warn('[ProductOrder] Firestore write skipped:', error);
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export function loadStoredOrderReceipt(
  productSlug: string,
  orderId?: string | null
): ProductOrderReceipt | null {
  try {
    if (orderId) {
      const exact = sessionStorage.getItem(`${RECEIPT_STORAGE_PREFIX}${productSlug}:${orderId}`);
      if (exact) return JSON.parse(exact) as ProductOrderReceipt;
    }
    const latest = sessionStorage.getItem(`${RECEIPT_STORAGE_PREFIX}latest:${productSlug}`);
    if (latest) return JSON.parse(latest) as ProductOrderReceipt;
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export async function recordProductPageView(
  productId: string,
  productSlug: string
): Promise<void> {
  const safeSlug = slugifyProductSlug(productSlug, '');
  if (!safeSlug || safeSlug.length < 2) return;

  const visitorId = getOrCreateVisitorId();
  const safeProductId =
    (productId || safeSlug).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || safeSlug;
  const viewId = `${safeSlug.slice(0, 60)}__${visitorId}`.slice(0, 128);

  // Skip repeat tracking from the exact same browser for this product
  try {
    const rawVisited = localStorage.getItem(VISITED_SLUGS_STORAGE_KEY);
    const visitedMap = rawVisited ? (JSON.parse(rawVisited) as Record<string, number>) : {};
    if (visitedMap[safeSlug]) {
      return;
    }
    visitedMap[safeSlug] = Date.now();
    localStorage.setItem(VISITED_SLUGS_STORAGE_KEY, JSON.stringify(visitedMap));
  } catch {
    // Continue even if localStorage is blocked
  }

  let countryCode = 'UN';
  let countryName = 'Direct / Local';
  try {
    const res = await fetch('/api/products/visitor-geo');
    if (res.ok) {
      const geo = (await res.json()) as { countryCode?: string; countryName?: string };
      if (geo.countryCode && geo.countryCode !== 'UN') {
        countryCode = String(geo.countryCode).toUpperCase().slice(0, 8);
        countryName = String(geo.countryName || countryCode).slice(0, 80);
      } else {
        const tzHint = inferCountryFromTimezone();
        countryCode = tzHint.countryCode;
        countryName = tzHint.countryName;
      }
    }
  } catch {
    const tzHint = inferCountryFromTimezone();
    countryCode = tzHint.countryCode;
    countryName = tzHint.countryName;
  }

  const localRecord: ProductViewRecord = {
    id: viewId,
    productId: safeProductId,
    productSlug: safeSlug,
    visitorId,
    countryCode,
    countryName,
    createdAtMs: Date.now(),
  };
  appendLocalItem(LOCAL_VIEWS_KEY, localRecord);

  try {
    await setDoc(doc(db, 'product_views', viewId), {
      id: viewId,
      productId: safeProductId,
      productSlug: safeSlug,
      visitorId,
      countryCode,
      countryName,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Silently ignore duplicate-view update rejections or offline environments
  }
}

export async function recordProductFileDownload(input: {
  orderId: string;
  productId: string;
  productSlug: string;
  buyerName: string;
  buyerEmail: string;
  fileName: string;
}): Promise<void> {
  const safeSlug = slugifyProductSlug(input.productSlug, 'asset');
  const safeProductId =
    (input.productId || safeSlug).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || safeSlug;
  const safeOrderId =
    (input.orderId || `ORD-${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 96) ||
    `ORD-${Date.now()}`;
  const downloadId = `dl_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 8)}`.slice(0, 128);
  const safeBuyerName = (input.buyerName || 'Studio Client').trim().slice(0, 120) || 'Studio Client';
  const safeBuyerEmail = (input.buyerEmail || '').trim().slice(0, 160);
  const safeFileName = (input.fileName || `${safeSlug}.glb`).trim().slice(0, 180) || `${safeSlug}.glb`;

  const localRecord: ProductDownloadRecord = {
    id: downloadId,
    orderId: safeOrderId,
    productId: safeProductId,
    productSlug: safeSlug,
    buyerName: safeBuyerName,
    buyerEmail: safeBuyerEmail,
    fileName: safeFileName,
    createdAtMs: Date.now(),
  };
  appendLocalItem(LOCAL_DOWNLOADS_KEY, localRecord);

  try {
    await setDoc(doc(db, 'product_downloads', downloadId), {
      id: downloadId,
      orderId: safeOrderId,
      productId: safeProductId,
      productSlug: safeSlug,
      buyerName: safeBuyerName,
      buyerEmail: safeBuyerEmail,
      fileName: safeFileName,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('[ProductDownload] Firestore write skipped:', error);
  }
}

export function subscribeProductViews(
  isAdmin: boolean,
  onViews: (views: ProductViewRecord[]) => void
): () => void {
  const localSeed = readLocalList<ProductViewRecord>(LOCAL_VIEWS_KEY);
  onViews(localSeed);

  if (!isAdmin) {
    return () => {};
  }

  return onSnapshot(
    query(collection(db, 'product_views')),
    (snap) => {
      const mergedMap = new Map<string, ProductViewRecord>();
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        mergedMap.set(docSnap.id, {
          id: docSnap.id,
          productId: String(d.productId || ''),
          productSlug: String(d.productSlug || ''),
          visitorId: String(d.visitorId || docSnap.id),
          countryCode: String(d.countryCode || 'UN'),
          countryName: String(d.countryName || 'Unknown'),
          createdAtMs: timestampToMs(d.createdAt) || Date.now(),
        });
      });
      for (const local of readLocalList<ProductViewRecord>(LOCAL_VIEWS_KEY)) {
        if (!mergedMap.has(local.id)) {
          mergedMap.set(local.id, local);
        }
      }
      onViews(
        Array.from(mergedMap.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
      );
    },
    () => {
      onViews(readLocalList<ProductViewRecord>(LOCAL_VIEWS_KEY));
    }
  );
}

export function subscribeProductOrders(
  isAdmin: boolean,
  onOrders: (orders: ProductOrderReceipt[]) => void
): () => void {
  const localSeed = readLocalList<ProductOrderReceipt>(LOCAL_ORDERS_KEY);
  onOrders(localSeed);

  if (!isAdmin) {
    return () => {};
  }

  return onSnapshot(
    query(collection(db, 'product_orders')),
    (snap) => {
      const mergedMap = new Map<string, ProductOrderReceipt>();
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        const oid = String(d.orderId || docSnap.id);
        mergedMap.set(oid, {
          orderId: oid,
          captureId: String(d.captureId || oid),
          productId: String(d.productId || ''),
          productSlug: String(d.productSlug || ''),
          productName: String(d.productName || ''),
          subtotalUsd: Number(d.subtotalUsd) || 0,
          taxAmountUsd: Number(d.taxAmountUsd) || 0,
          totalUsd: Number(d.totalUsd) || 0,
          currency: 'USD',
          buyerName: String(d.buyerName || 'Studio Client'),
          buyerEmail: String(d.buyerEmail || ''),
          paymentMethod: String(d.paymentMethod || 'PayPal Checkout'),
          paidAtMs: timestampToMs(d.createdAt) || Date.now(),
        });
      });
      for (const local of readLocalList<ProductOrderReceipt>(LOCAL_ORDERS_KEY)) {
        if (!mergedMap.has(local.orderId)) {
          mergedMap.set(local.orderId, local);
        }
      }
      onOrders(
        Array.from(mergedMap.values()).sort((a, b) => (b.paidAtMs || 0) - (a.paidAtMs || 0))
      );
    },
    () => {
      onOrders(readLocalList<ProductOrderReceipt>(LOCAL_ORDERS_KEY));
    }
  );
}

export function subscribeProductDownloads(
  isAdmin: boolean,
  onDownloads: (downloads: ProductDownloadRecord[]) => void
): () => void {
  const localSeed = readLocalList<ProductDownloadRecord>(LOCAL_DOWNLOADS_KEY);
  onDownloads(localSeed);

  if (!isAdmin) {
    return () => {};
  }

  return onSnapshot(
    query(collection(db, 'product_downloads')),
    (snap) => {
      const mergedMap = new Map<string, ProductDownloadRecord>();
      snap.forEach((docSnap) => {
        const d = docSnap.data() as Record<string, unknown>;
        mergedMap.set(docSnap.id, {
          id: docSnap.id,
          orderId: String(d.orderId || ''),
          productId: String(d.productId || ''),
          productSlug: String(d.productSlug || ''),
          buyerName: String(d.buyerName || 'Studio Client'),
          buyerEmail: String(d.buyerEmail || ''),
          fileName: String(d.fileName || ''),
          createdAtMs: timestampToMs(d.createdAt) || Date.now(),
        });
      });
      for (const local of readLocalList<ProductDownloadRecord>(LOCAL_DOWNLOADS_KEY)) {
        if (!mergedMap.has(local.id)) {
          mergedMap.set(local.id, local);
        }
      }
      onDownloads(
        Array.from(mergedMap.values()).sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
      );
    },
    () => {
      onDownloads(readLocalList<ProductDownloadRecord>(LOCAL_DOWNLOADS_KEY));
    }
  );
}
