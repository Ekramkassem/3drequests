import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateProductAnalytics,
  applyLightingPresetToSettings,
  applyProductFileUsage,
  buildGoogleDriveLinks,
  calculateProductPricing,
  DEFAULT_PRODUCT_VIEWER_SETTINGS,
  detect3DModelFormat,
  extractGoogleDriveFileId,
  getProductFileUsage,
  isSecretTestBypassEmail,
  isValidProductSlug,
  resolveDownloadFiles,
  resolveModelPreviewUrl,
  resolvePreviewFiles,
  resolveProductDownloadLinks,
  resolveProductFiles,
  sanitizeProductForFirestore,
  sanitizeProductViewerSettings,
  slugifyProductSlug,
  STARTER_DEMO_PRODUCTS,
} from './productDeliveryMath';
import type {
  ProductDownloadRecord,
  ProductOrderReceipt,
  ProductViewRecord,
} from '../types';

test('slugifyProductSlug generates clean URL-safe slugs and validates properly', () => {
  assert.equal(slugifyProductSlug('Cyber Samurai Helmet v2!'), 'cyber-samurai-helmet-v2');
  assert.equal(slugifyProductSlug('  My___Custom  Product  '), 'my-custom-product');
  assert.equal(slugifyProductSlug('!!!', 'fallback-item'), 'fallback-item');
  assert.equal(isValidProductSlug('cyber-samurai-v2'), true);
  assert.equal(isValidProductSlug('UPPERCASE'), false);
  assert.equal(isValidProductSlug('a'), false);
  assert.equal(isValidProductSlug('bad/slug'), false);
});

test('calculateProductPricing computes percentage and fixed taxes accurately', () => {
  const pct = calculateProductPricing(120, 'percent', 15);
  assert.equal(pct.subtotalUsd, 120);
  assert.equal(pct.taxAmountUsd, 18);
  assert.equal(pct.totalUsd, 138);
  assert.equal(pct.effectiveTaxPercent, 15);

  const fixed = calculateProductPricing(95, 'fixed', 5.5);
  assert.equal(fixed.subtotalUsd, 95);
  assert.equal(fixed.taxAmountUsd, 5.5);
  assert.equal(fixed.totalUsd, 100.5);

  const zero = calculateProductPricing(-10, 'percent', -5);
  assert.equal(zero.subtotalUsd, 0);
  assert.equal(zero.taxAmountUsd, 0);
  assert.equal(zero.totalUsd, 0);
});

test('extractGoogleDriveFileId parses share URLs, download URLs, and raw IDs', () => {
  const sampleId = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
  assert.equal(
    extractGoogleDriveFileId(`https://drive.google.com/file/d/${sampleId}/view?usp=sharing`),
    sampleId
  );
  assert.equal(
    extractGoogleDriveFileId(`https://drive.google.com/uc?export=download&id=${sampleId}`),
    sampleId
  );
  assert.equal(
    extractGoogleDriveFileId(`https://drive.google.com/open?id=${sampleId}`),
    sampleId
  );
  assert.equal(extractGoogleDriveFileId(sampleId), sampleId);
  assert.equal(extractGoogleDriveFileId('https://example.com/file.glb'), null);

  const links = buildGoogleDriveLinks(sampleId);
  assert.equal(links.shareUrl, `https://drive.google.com/file/d/${sampleId}/view?usp=sharing`);
  assert.equal(links.directDownloadUrl, `https://drive.google.com/uc?export=download&id=${sampleId}`);
  assert.equal(links.previewProxyUrl, `/api/products/drive-proxy/${sampleId}`);
});

test('detect3DModelFormat identifies standard 3D mesh formats including .3mf', () => {
  assert.equal(detect3DModelFormat('hero.glb'), 'glb');
  assert.equal(detect3DModelFormat('MODEL.STL?token=123'), 'stl');
  assert.equal(detect3DModelFormat('character.fbx'), 'fbx');
  assert.equal(detect3DModelFormat('sculpture.obj'), 'obj');
  assert.equal(detect3DModelFormat('multi-color-print.3mf'), '3mf');
  assert.equal(detect3DModelFormat('MULTICOLOR.3MF?download=1'), '3mf');
  assert.equal(detect3DModelFormat('archive.zip'), 'zip');
});

test('isSecretTestBypassEmail matches ONLY yosiffathy2012@gmail.com (case-insensitive)', () => {
  assert.equal(isSecretTestBypassEmail('yosiffathy2012@gmail.com'), true);
  assert.equal(isSecretTestBypassEmail('  YOSIFFATHY2012@GMAIL.COM  '), true);
  assert.equal(isSecretTestBypassEmail('yosiffathy2020@gmail.com'), false);
  assert.equal(isSecretTestBypassEmail('other@example.com'), false);
  assert.equal(isSecretTestBypassEmail(''), false);
});

test('resolveProductFiles returns multi-file array or synthesizes primary fallback', () => {
  const multi = resolveProductFiles(STARTER_DEMO_PRODUCTS[0]);
  assert.equal(multi.length, 2);
  assert.equal(multi[0].format, 'glb');
  assert.equal(multi[1].format, '3mf');

  const single = resolveProductFiles(STARTER_DEMO_PRODUCTS[2]);
  assert.equal(single.length, 1);
  assert.equal(single[0].format, '3mf');
});

test('sanitizeProductForFirestore enforces bounded fields, calculated totals, and multi-file assets', () => {
  const sample = {
    ...STARTER_DEMO_PRODUCTS[0],
    slug: 'Custom Product 99!!',
    priceUsd: 200,
    taxMode: 'percent' as const,
    taxValue: 14,
  };
  const sanitized = sanitizeProductForFirestore(sample, 'admin-uid-123');
  assert.equal(sanitized.id, 'custom-product-99');
  assert.equal(sanitized.slug, 'custom-product-99');
  assert.equal(sanitized.priceUsd, 200);
  assert.equal(sanitized.taxAmountUsd, 28);
  assert.equal(sanitized.totalUsd, 228);
  assert.equal(sanitized.updatedBy, 'admin-uid-123');
  assert.ok(Array.isArray(sanitized.files));
  assert.equal((sanitized.files as unknown[]).length, 2);
});

test('preview-only and download-only file roles strictly isolate showcase vs download vault', () => {
  assert.deepEqual(applyProductFileUsage('both'), { allowPreview: true, allowDownload: true });
  assert.deepEqual(applyProductFileUsage('preview-only'), {
    allowPreview: true,
    allowDownload: false,
  });
  assert.deepEqual(applyProductFileUsage('download-only'), {
    allowPreview: false,
    allowDownload: true,
  });
  assert.equal(getProductFileUsage({}), 'both');
  assert.equal(getProductFileUsage({ allowPreview: true, allowDownload: false }), 'preview-only');
  assert.equal(getProductFileUsage({ allowPreview: false, allowDownload: true }), 'download-only');

  const mixedProduct = {
    ...STARTER_DEMO_PRODUCTS[0],
    files: [
      {
        id: 'preview-glb',
        label: 'Interactive GLB',
        fileName: 'showcase.glb',
        format: 'glb' as const,
        fileSizeBytes: 5_000_000,
        modelUrl: 'https://res.cloudinary.com/demo/raw/upload/showcase.glb',
        driveFileId: '',
        driveShareUrl: '',
        driveDownloadUrl: 'https://res.cloudinary.com/demo/raw/upload/showcase.glb',
        allowPreview: true,
        allowDownload: false,
      },
      {
        id: 'delivery-stl',
        label: 'Print STL',
        fileName: 'printable-full.stl',
        format: 'stl' as const,
        fileSizeBytes: 42_000_000,
        modelUrl: 'https://res.cloudinary.com/demo/raw/upload/printable-full.stl',
        driveFileId: '',
        driveShareUrl: '',
        driveDownloadUrl: 'https://res.cloudinary.com/demo/raw/upload/printable-full.stl',
        allowPreview: false,
        allowDownload: true,
      },
      {
        id: 'legacy-zip',
        label: 'Legacy Textures',
        fileName: 'textures.zip',
        format: 'zip' as const,
        fileSizeBytes: 12_000_000,
        modelUrl: 'https://res.cloudinary.com/demo/raw/upload/textures.zip',
        driveFileId: '',
        driveShareUrl: '',
        driveDownloadUrl: 'https://res.cloudinary.com/demo/raw/upload/textures.zip',
      },
    ],
  };

  const previewFiles = resolvePreviewFiles(mixedProduct);
  assert.deepEqual(
    previewFiles.map((f) => f.id),
    ['preview-glb', 'legacy-zip']
  );
  assert.equal(
    resolveModelPreviewUrl(mixedProduct),
    'https://res.cloudinary.com/demo/raw/upload/showcase.glb'
  );

  const downloadFiles = resolveDownloadFiles(mixedProduct);
  assert.deepEqual(
    downloadFiles.map((f) => f.id),
    ['delivery-stl', 'legacy-zip']
  );
  assert.equal(
    resolveProductDownloadLinks(mixedProduct).directUrl,
    'https://res.cloudinary.com/demo/raw/upload/printable-full.stl'
  );

  const downloadOnlyProduct = {
    ...mixedProduct,
    files: [mixedProduct.files[1]],
  };
  assert.equal(resolvePreviewFiles(downloadOnlyProduct).length, 0);
  assert.equal(resolveModelPreviewUrl(downloadOnlyProduct), null);

  const previewOnlyProduct = {
    ...mixedProduct,
    files: [mixedProduct.files[0]],
  };
  assert.equal(resolveDownloadFiles(previewOnlyProduct).length, 0);
  assert.deepEqual(resolveProductDownloadLinks(previewOnlyProduct), {
    directUrl: null,
    driveUrl: null,
  });

  const sanitized = sanitizeProductForFirestore(mixedProduct, 'admin-uid');
  const sanitizedFiles = sanitized.files as Array<{
    id: string;
    allowPreview: boolean;
    allowDownload: boolean;
  }>;
  assert.equal(sanitizedFiles[0].allowPreview, true);
  assert.equal(sanitizedFiles[0].allowDownload, false);
  assert.equal(sanitizedFiles[1].allowPreview, false);
  assert.equal(sanitizedFiles[1].allowDownload, true);
  assert.equal(sanitizedFiles[2].allowPreview, true);
  assert.equal(sanitizedFiles[2].allowDownload, true);
});

test('aggregateProductAnalytics deduplicates visitors, ranks countries, and joins paid orders with downloads', () => {
  const views: ProductViewRecord[] = [
    {
      id: 'v1',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      visitorId: 'vis_a',
      countryCode: 'EG',
      countryName: 'Egypt',
      createdAtMs: 1000,
    },
    {
      id: 'v2',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      visitorId: 'vis_a', // Duplicate visitor for same product
      countryCode: 'EG',
      countryName: 'Egypt',
      createdAtMs: 2000,
    },
    {
      id: 'v3',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      visitorId: 'vis_b',
      countryCode: 'US',
      countryName: 'United States',
      createdAtMs: 3000,
    },
    {
      id: 'v4',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      visitorId: 'vis_c',
      countryCode: 'US',
      countryName: 'United States',
      createdAtMs: 4000,
    },
    {
      id: 'v5',
      productId: 'other-product',
      productSlug: 'other-product',
      visitorId: 'vis_d',
      countryCode: 'DE',
      countryName: 'Germany',
      createdAtMs: 5000,
    },
  ];

  const orders: ProductOrderReceipt[] = [
    {
      orderId: 'ORD-1',
      captureId: 'CAP-1',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      productName: 'Valkyrie',
      subtotalUsd: 120,
      taxAmountUsd: 12,
      totalUsd: 132,
      currency: 'USD',
      buyerName: 'Buyer One',
      buyerEmail: 'one@example.com',
      paymentMethod: 'PayPal',
      paidAtMs: 6000,
    },
    {
      orderId: 'ORD-2',
      captureId: 'CAP-2',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      productName: 'Valkyrie',
      subtotalUsd: 120,
      taxAmountUsd: 12,
      totalUsd: 132,
      currency: 'USD',
      buyerName: 'Buyer Two',
      buyerEmail: 'two@example.com',
      paymentMethod: 'Card',
      paidAtMs: 7000,
    },
  ];

  const downloads: ProductDownloadRecord[] = [
    {
      id: 'dl-1',
      orderId: 'ORD-1',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      buyerName: 'Buyer One',
      buyerEmail: 'one@example.com',
      fileName: 'valkyrie-mk4-helmet.glb',
      createdAtMs: 8000,
    },
    {
      id: 'dl-2',
      orderId: 'ORD-1',
      productId: 'chrono-mecha-helm',
      productSlug: 'chrono-mecha-helm',
      buyerName: 'Buyer One',
      buyerEmail: 'one@example.com',
      fileName: 'valkyrie-mk4-print-ready.3mf',
      createdAtMs: 8500,
    },
  ];

  const summary = aggregateProductAnalytics('chrono-mecha-helm', views, orders, downloads);
  assert.equal(summary.uniqueVisitors, 3);
  assert.equal(summary.countries.length, 2);
  assert.equal(summary.countries[0].countryCode, 'US');
  assert.equal(summary.countries[0].visitors, 2);
  assert.equal(summary.countries[1].countryCode, 'EG');
  assert.equal(summary.countries[1].visitors, 1);
  assert.equal(summary.paidOrdersCount, 2);
  assert.equal(summary.downloadedOrdersCount, 1);
  assert.equal(summary.totalDownloadsCount, 2);

  // Ordered newest first (ORD-2 then ORD-1)
  assert.equal(summary.buyers[0].order.orderId, 'ORD-2');
  assert.equal(summary.buyers[0].downloaded, false);
  assert.equal(summary.buyers[1].order.orderId, 'ORD-1');
  assert.equal(summary.buyers[1].downloaded, true);
  assert.equal(summary.buyers[1].downloadCount, 2);
  assert.deepEqual(summary.buyers[1].downloadedFiles, [
    'valkyrie-mk4-helmet.glb',
    'valkyrie-mk4-print-ready.3mf',
  ]);
});

test('viewerSettings clamps lighting/exposure values, validates hex colors, and persists in Firestore payload', () => {
  const defaults = sanitizeProductViewerSettings(undefined);
  assert.deepEqual(defaults, DEFAULT_PRODUCT_VIEWER_SETTINGS);

  const clamped = sanitizeProductViewerSettings({
    lightingPreset: 'unknown-preset',
    exposure: 99,
    keyIntensity: -5,
    keyLightAzimuth: 500,
    keyLightElevation: -20,
    ambientIntensity: 10,
    rimIntensity: 1.456,
    envIntensity: -1,
    modelColor: 'not-a-hex',
    backgroundColor: '#1A2B3C',
    roughness: 0.001,
    metalness: 5,
    modelRotationX: -240,
    modelRotationY: 95.6,
    modelRotationZ: 300,
  });
  assert.equal(clamped.lightingPreset, 'studio');
  assert.equal(clamped.exposure, 2.0);
  assert.equal(clamped.keyIntensity, 0);
  assert.equal(clamped.keyLightAzimuth, 360);
  assert.equal(clamped.keyLightElevation, 5);
  assert.equal(clamped.ambientIntensity, 2.5);
  assert.equal(clamped.rimIntensity, 1.46);
  assert.equal(clamped.envIntensity, 0);
  assert.equal(clamped.modelColor, '');
  assert.equal(clamped.backgroundColor, '#1a2b3c');
  assert.equal(clamped.roughness, 0.05);
  assert.equal(clamped.metalness, 1.0);
  assert.equal(clamped.modelRotationX, -180);
  assert.equal(clamped.modelRotationY, 96);
  assert.equal(clamped.modelRotationZ, 180);

  const dramatic = applyLightingPresetToSettings('dramatic', {
    keyLightAzimuth: 135,
    keyLightElevation: 30,
    modelColor: '#AABBCC',
    roughness: 0.65,
    metalness: 0.1,
    modelRotationX: -90,
    modelRotationY: 180,
    modelRotationZ: 15,
  });
  assert.equal(dramatic.lightingPreset, 'dramatic');
  assert.equal(dramatic.keyLightAzimuth, 135);
  assert.equal(dramatic.keyLightElevation, 30);
  assert.equal(dramatic.modelColor, '#aabbcc');
  assert.equal(dramatic.roughness, 0.65);
  assert.equal(dramatic.metalness, 0.1);
  assert.equal(dramatic.backgroundColor, '');
  assert.equal(dramatic.modelRotationX, -90);
  assert.equal(dramatic.modelRotationY, 180);
  assert.equal(dramatic.modelRotationZ, 15);

  const sanitizedProduct = sanitizeProductForFirestore(
    {
      ...STARTER_DEMO_PRODUCTS[0],
      viewerSettings: dramatic,
    },
    'admin-uid'
  );
  assert.deepEqual(sanitizedProduct.viewerSettings, dramatic);
});
