import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Crop,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Hand,
  Loader2,
  Paintbrush,
  RotateCcw,
  RotateCw,
  Scissors,
  Sparkles,
  Undo2,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CROP_PRESETS,
  applyBrushMaskStroke,
  clampNum,
  composeMaskedRgba,
  computeCoverScale,
  computeCropFrameRect,
  computeRemovedBackgroundMask,
  detectBorderBackgroundColor,
  maskHasTransparency,
  type CropPresetId,
  type RGBColor,
} from '../../utils/imageEditorMath.ts';
import { soundFX } from '../../utils/soundFX.ts';

export interface ImageEditorModalProps {
  isOpen: boolean;
  imageSrc: string;
  assetLabel: string;
  defaultPreset?: CropPresetId;
  onClose: () => void;
  onApply: (editedDataUrl: string) => void;
}

type EditorTab = 'crop' | 'bg';
type ToolMode = 'pan' | 'wand' | 'erase' | 'restore';
type StageBackdrop = 'checker' | 'dark' | 'light';

const MAX_WORK_DIM = 1200;
const MAX_EXPORT_DIM = 1200;
const MAX_EXPORT_CHARS = 185_000;
const MAX_ALPHA_EXPORT_CHARS = 260_000;

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  isOpen,
  imageSrc,
  assetLabel,
  defaultPreset = '4:3',
  onClose,
  onApply,
}) => {
  const [activeTab, setActiveTab] = useState<EditorTab>('crop');
  const [tool, setTool] = useState<ToolMode>('pan');
  const [backdrop, setBackdrop] = useState<StageBackdrop>('checker');

  // Crop & reposition state
  const [preset, setPreset] = useState<CropPresetId>(defaultPreset);
  const [zoom, setZoom] = useState<number>(1);
  const [panX, setPanX] = useState<number>(0);
  const [panY, setPanY] = useState<number>(0);
  const [rotation, setRotation] = useState<number>(0);
  const [flipH, setFlipH] = useState<boolean>(false);
  const [flipV, setFlipV] = useState<boolean>(false);

  // Non-AI Background Removal state
  const [bgEnabled, setBgEnabled] = useState<boolean>(false);
  const [contiguous, setContiguous] = useState<boolean>(true);
  const [tolerance, setTolerance] = useState<number>(22);
  const [feather, setFeather] = useState<number>(10);
  const [choke, setChoke] = useState<number>(1);
  const [brushSize, setBrushSize] = useState<number>(28);
  const [detectedColor, setDetectedColor] = useState<RGBColor>({ r: 12, g: 12, b: 14 });
  const [undoDepth, setUndoDepth] = useState<number>(0);

  // Loading & export status
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [stageDims, setStageDims] = useState<{ w: number; h: number }>({ w: 640, h: 460 });

  // Offscreen pixel buffers (kept in refs for 60fps interaction without React state lag)
  const sourceRgbaRef = useRef<Uint8ClampedArray | null>(null);
  const alphaMaskRef = useRef<Uint8ClampedArray | null>(null);
  const maskHistoryRef = useRef<Uint8ClampedArray[]>([]);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);

  // Pointer interaction refs
  const isPointerDownRef = useRef<boolean>(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number }>({
    x: 0,
    y: 0,
    panX: 0,
    panY: 0,
  });

  // Reset editor whenever opened with a new image
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('crop');
    setTool('pan');
    setBackdrop('checker');
    setPreset(defaultPreset);
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setBgEnabled(false);
    setContiguous(true);
    setTolerance(22);
    setFeather(10);
    setChoke(1);
    setBrushSize(28);
    setUndoDepth(0);
    setLoadError(null);
    maskHistoryRef.current = [];
  }, [isOpen, imageSrc, defaultPreset]);

  // Escape key to close
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Measure interactive stage container
  useEffect(() => {
    if (!isOpen) return;
    const el = stageContainerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const nextW = Math.round(rect.width);
      const nextH = Math.round(rect.height);
      if (nextW > 40 && nextH > 40) {
        setStageDims((prev) => (prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH }));
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen]);

  const rebuildOffscreenBitmap = useCallback(() => {
    const src = sourceRgbaRef.current;
    const mask = alphaMaskRef.current;
    const canvas = offscreenCanvasRef.current;
    if (!src || !mask || !canvas || imgDims.w <= 0 || imgDims.h <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const composed = composeMaskedRgba(src, mask);
    const imageData = ctx.createImageData(imgDims.w, imgDims.h);
    imageData.data.set(composed);
    ctx.putImageData(imageData, 0, 0);
  }, [imgDims.w, imgDims.h]);

  // Load target image into offscreen RGBA canvas
  useEffect(() => {
    if (!isOpen || !imageSrc) return;
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      if (cancelled) return;
      try {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (w > MAX_WORK_DIM || h > MAX_WORK_DIM) {
          const ratio = Math.min(MAX_WORK_DIM / w, MAX_WORK_DIM / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }

        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          throw new Error('Could not initialize 2D editing canvas.');
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);

        const src = new Uint8ClampedArray(imageData.data);
        const initMask = new Uint8ClampedArray(w * h);
        for (let i = 0; i < w * h; i++) {
          initMask[i] = src[i * 4 + 3];
        }

        sourceRgbaRef.current = src;
        alphaMaskRef.current = initMask;
        offscreenCanvasRef.current = off;
        maskHistoryRef.current = [];
        setDetectedColor(detectBorderBackgroundColor(src, w, h));
        setImgDims({ w, h });
        setLoading(false);
      } catch {
        setLoadError(
          'This external image blocks canvas pixel access (CORS). Upload a local image or use a studio asset path to edit it.'
        );
        setLoading(false);
      }
    };

    img.onerror = () => {
      if (cancelled) return;
      setLoadError('Could not load image for editing.');
      setLoading(false);
    };

    img.src = imageSrc;

    return () => {
      cancelled = true;
    };
  }, [isOpen, imageSrc]);

  // Compute current target aspect ratio and centered crop frame
  const targetRatio = useMemo(() => {
    const found = CROP_PRESETS.find((p) => p.id === preset);
    if (found?.ratio) return found.ratio;
    return imgDims.w > 0 && imgDims.h > 0 ? imgDims.w / imgDims.h : 4 / 3;
  }, [preset, imgDims.w, imgDims.h]);

  const cropBox = useMemo(
    () => computeCropFrameRect(stageDims.w, stageDims.h, targetRatio, 26),
    [stageDims.w, stageDims.h, targetRatio]
  );

  const baseCoverScale = useMemo(
    () => computeCoverScale(imgDims.w, imgDims.h, cropBox.width, cropBox.height, rotation),
    [imgDims.w, imgDims.h, cropBox.width, cropBox.height, rotation]
  );

  const effectiveScale = baseCoverScale * zoom;

  // Draw the interactive editor canvas
  const renderStage = useCallback(() => {
    const canvas = stageCanvasRef.current;
    const off = offscreenCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = stageDims.w;
    const h = stageDims.h;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    // 1. Backdrop inside stage
    if (backdrop === 'dark') {
      ctx.fillStyle = '#080808';
      ctx.fillRect(0, 0, w, h);
    } else if (backdrop === 'light') {
      ctx.fillStyle = '#f2f2f4';
      ctx.fillRect(0, 0, w, h);
    } else {
      // Subtle dark-studio checkerboard for crisp alpha inspection
      const tile = 14;
      ctx.fillStyle = '#141416';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#1e1e22';
      for (let y = 0; y < h; y += tile) {
        for (let x = ((y / tile) % 2) * tile; x < w; x += tile * 2) {
          ctx.fillRect(x, y, tile, tile);
        }
      }
    }

    // 2. Transformed image centered on crop frame
    if (off && imgDims.w > 0 && imgDims.h > 0) {
      const cx = cropBox.x + cropBox.width / 2 + panX;
      const cy = cropBox.y + cropBox.height / 2 + panY;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(flipH ? -effectiveScale : effectiveScale, flipV ? -effectiveScale : effectiveScale);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(off, -imgDims.w / 2, -imgDims.h / 2);
      ctx.restore();
    }

    // 3. Dim region outside the crop frame
    ctx.save();
    ctx.fillStyle = 'rgba(5, 5, 7, 0.72)';
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.rect(cropBox.x, cropBox.y, cropBox.width, cropBox.height);
    ctx.fill('evenodd');
    ctx.restore();

    // 4. Rule-of-thirds grid inside crop frame
    ctx.save();
    ctx.strokeStyle = 'rgba(252, 252, 252, 0.16)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 2; i++) {
      const gx = Math.round(cropBox.x + (cropBox.width * i) / 3) + 0.5;
      const gy = Math.round(cropBox.y + (cropBox.height * i) / 3) + 0.5;
      ctx.beginPath();
      ctx.moveTo(gx, cropBox.y);
      ctx.lineTo(gx, cropBox.y + cropBox.height);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cropBox.x, gy);
      ctx.lineTo(cropBox.x + cropBox.width, gy);
      ctx.stroke();
    }

    // 5. Crisp crop border & crimson studio corner brackets
    ctx.strokeStyle = 'rgba(252, 252, 252, 0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(cropBox.x) + 0.5,
      Math.round(cropBox.y) + 0.5,
      Math.round(cropBox.width),
      Math.round(cropBox.height)
    );

    const cornerLen = 16;
    ctx.strokeStyle = '#fe1e34';
    ctx.lineWidth = 2.5;
    const x0 = cropBox.x;
    const y0 = cropBox.y;
    const x1 = cropBox.x + cropBox.width;
    const y1 = cropBox.y + cropBox.height;

    const corners: Array<[number, number, number, number, number, number]> = [
      [x0, y0 + cornerLen, x0, y0, x0 + cornerLen, y0],
      [x1 - cornerLen, y0, x1, y0, x1, y0 + cornerLen],
      [x0, y1 - cornerLen, x0, y1, x0 + cornerLen, y1],
      [x1 - cornerLen, y1, x1, y1, x1, y1 - cornerLen],
    ];
    for (const [ax, ay, bx, by, cx2, cy2] of corners) {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.lineTo(cx2, cy2);
      ctx.stroke();
    }
    ctx.restore();
    ctx.restore();
  }, [
    stageDims.w,
    stageDims.h,
    backdrop,
    imgDims.w,
    imgDims.h,
    cropBox,
    panX,
    panY,
    rotation,
    flipH,
    flipV,
    effectiveScale,
  ]);

  useEffect(() => {
    if (!isOpen || loading) return;
    renderStage();
  }, [isOpen, loading, renderStage]);

  // Push mask snapshot to Undo history (max 15 steps)
  const pushMaskUndo = useCallback(() => {
    if (!alphaMaskRef.current) return;
    maskHistoryRef.current.push(new Uint8ClampedArray(alphaMaskRef.current));
    if (maskHistoryRef.current.length > 15) {
      maskHistoryRef.current.shift();
    }
    setUndoDepth(maskHistoryRef.current.length);
  }, []);

  // Live auto background removal whenever parameters change while enabled
  const runAutoBgRemoval = useCallback(
    (
      nextTol: number,
      nextFeather: number,
      nextContiguous: boolean,
      nextChoke: number,
      targetRgb: RGBColor
    ) => {
      const src = sourceRgbaRef.current;
      if (!src || imgDims.w <= 0 || imgDims.h <= 0) return;
      const mask = computeRemovedBackgroundMask(src, imgDims.w, imgDims.h, {
        targetColor: targetRgb,
        tolerance: nextTol,
        feather: nextFeather,
        contiguous: nextContiguous,
        choke: nextChoke,
      });
      alphaMaskRef.current = mask;
      rebuildOffscreenBitmap();
      renderStage();
    },
    [imgDims.w, imgDims.h, rebuildOffscreenBitmap, renderStage]
  );

  const handleToggleAutoBg = () => {
    const src = sourceRgbaRef.current;
    if (!src) return;
    soundFX.playSelect();
    pushMaskUndo();
    if (!bgEnabled) {
      setBgEnabled(true);
      runAutoBgRemoval(tolerance, feather, contiguous, choke, detectedColor);
    } else {
      setBgEnabled(false);
      // Restore full original alpha
      const fresh = new Uint8ClampedArray(imgDims.w * imgDims.h);
      for (let i = 0; i < fresh.length; i++) {
        fresh[i] = src[i * 4 + 3];
      }
      alphaMaskRef.current = fresh;
      rebuildOffscreenBitmap();
      renderStage();
    }
  };

  const handleUndoMask = () => {
    const prev = maskHistoryRef.current.pop();
    if (!prev) return;
    soundFX.playSelect();
    alphaMaskRef.current = prev;
    setUndoDepth(maskHistoryRef.current.length);
    setBgEnabled(maskHasTransparency(prev));
    rebuildOffscreenBitmap();
    renderStage();
  };

  const handleResetMask = () => {
    const src = sourceRgbaRef.current;
    if (!src) return;
    soundFX.playSelect();
    pushMaskUndo();
    const fresh = new Uint8ClampedArray(imgDims.w * imgDims.h);
    for (let i = 0; i < fresh.length; i++) {
      fresh[i] = src[i * 4 + 3];
    }
    alphaMaskRef.current = fresh;
    setBgEnabled(false);
    rebuildOffscreenBitmap();
    renderStage();
  };

  const handleResetCrop = () => {
    soundFX.playSelect();
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
  };

  // Convert stage pointer coordinate (sx, sy) into source image pixel coordinate (ix, iy)
  const stageToImageCoords = useCallback(
    (sx: number, sy: number): { ix: number; iy: number } | null => {
      if (imgDims.w <= 0 || imgDims.h <= 0 || effectiveScale <= 0) return null;
      const cx = cropBox.x + cropBox.width / 2 + panX;
      const cy = cropBox.y + cropBox.height / 2 + panY;
      const dx = sx - cx;
      const dy = sy - cy;

      const rad = (-rotation * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const rx = dx * cos - dy * sin;
      const ry = dx * sin + dy * cos;

      const ux = (flipH ? -rx : rx) / effectiveScale + imgDims.w / 2;
      const uy = (flipV ? -ry : ry) / effectiveScale + imgDims.h / 2;
      return { ix: ux, iy: uy };
    },
    [imgDims.w, imgDims.h, effectiveScale, cropBox, panX, panY, rotation, flipH, flipV]
  );

  // Canvas pointer events for Pan, Magic Wand, Erase Brush, and Restore Brush
  const handleStagePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (loading || loadError) return;
    const canvas = stageCanvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (tool === 'pan') {
      isPointerDownRef.current = true;
      dragStartRef.current = { x: e.clientX, y: e.clientY, panX, panY };
      return;
    }

    const pt = stageToImageCoords(sx, sy);
    if (!pt || pt.ix < 0 || pt.iy < 0 || pt.ix >= imgDims.w || pt.iy >= imgDims.h) return;

    const src = sourceRgbaRef.current;
    const curMask = alphaMaskRef.current;
    if (!src || !curMask) return;

    if (tool === 'wand') {
      soundFX.playSelect();
      pushMaskUndo();
      const px = Math.floor(pt.ix);
      const py = Math.floor(pt.iy);
      const pIdx = (py * imgDims.w + px) * 4;
      const pickedRgb: RGBColor = { r: src[pIdx], g: src[pIdx + 1], b: src[pIdx + 2] };
      setDetectedColor(pickedRgb);
      setBgEnabled(true);
      const nextMask = computeRemovedBackgroundMask(
        src,
        imgDims.w,
        imgDims.h,
        {
          targetColor: pickedRgb,
          tolerance,
          feather,
          contiguous: true,
          seeds: [{ x: px, y: py }],
          choke,
        },
        curMask
      );
      alphaMaskRef.current = nextMask;
      rebuildOffscreenBitmap();
      renderStage();
      return;
    }

    if (tool === 'erase' || tool === 'restore') {
      isPointerDownRef.current = true;
      pushMaskUndo();
      const imgRadius = Math.max(2, brushSize / Math.max(0.15, effectiveScale));
      const nextMask = applyBrushMaskStroke(
        curMask,
        src,
        imgDims.w,
        imgDims.h,
        pt.ix,
        pt.iy,
        imgRadius,
        tool,
        0.65
      );
      alphaMaskRef.current = nextMask;
      setBgEnabled(maskHasTransparency(nextMask));
      rebuildOffscreenBitmap();
      renderStage();
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPointerDownRef.current) return;
    if (tool === 'pan') {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setPanX(dragStartRef.current.panX + dx);
      setPanY(dragStartRef.current.panY + dy);
      return;
    }

    if (tool === 'erase' || tool === 'restore') {
      const canvas = stageCanvasRef.current;
      const src = sourceRgbaRef.current;
      const curMask = alphaMaskRef.current;
      if (!canvas || !src || !curMask) return;
      const rect = canvas.getBoundingClientRect();
      const pt = stageToImageCoords(e.clientX - rect.left, e.clientY - rect.top);
      if (!pt) return;
      const imgRadius = Math.max(2, brushSize / Math.max(0.15, effectiveScale));
      const nextMask = applyBrushMaskStroke(
        curMask,
        src,
        imgDims.w,
        imgDims.h,
        pt.ix,
        pt.iy,
        imgRadius,
        tool,
        0.65
      );
      alphaMaskRef.current = nextMask;
      rebuildOffscreenBitmap();
      renderStage();
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    isPointerDownRef.current = false;
    try {
      stageCanvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    setZoom((prev) => clampNum(Number((prev + delta).toFixed(2)), 0.4, 3.5));
  };

  // Export final cropped + masked image as compressed WebP/PNG/JPEG data URL under Firestore cap
  const handleApplyExport = async () => {
    const off = offscreenCanvasRef.current;
    const mask = alphaMaskRef.current;
    if (!off || !mask || imgDims.w <= 0 || imgDims.h <= 0) return;

    setExporting(true);
    try {
      const hasAlpha = maskHasTransparency(mask);
      let outW = MAX_EXPORT_DIM;
      let outH = Math.round(outW / targetRatio);
      if (outH > MAX_EXPORT_DIM) {
        outH = MAX_EXPORT_DIM;
        outW = Math.round(outH * targetRatio);
      }

      const exportCanvas = document.createElement('canvas');
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas export unavailable.');

      const renderAtScale = (w: number, h: number) => {
        exportCanvas.width = w;
        exportCanvas.height = h;
        ctx.clearRect(0, 0, w, h);
        const scaleFactor = w / Math.max(1, cropBox.width);

        ctx.save();
        ctx.translate(w / 2 + panX * scaleFactor, h / 2 + panY * scaleFactor);
        ctx.rotate((rotation * Math.PI) / 180);
        const drawScale = effectiveScale * scaleFactor;
        ctx.scale(flipH ? -drawScale : drawScale, flipV ? -drawScale : drawScale);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(off, -imgDims.w / 2, -imgDims.h / 2);
        ctx.restore();
      };

      const maxChars = hasAlpha ? MAX_ALPHA_EXPORT_CHARS : MAX_EXPORT_CHARS;
      const mimeOrder: ('image/webp' | 'image/jpeg' | 'image/png')[] = hasAlpha
        ? ['image/png', 'image/webp']
        : ['image/webp', 'image/jpeg'];

      let finalDataUrl: string | null = null;
      let curW = outW;
      let curH = outH;

      for (let step = 0; step < 4 && !finalDataUrl; step++) {
        renderAtScale(curW, curH);
        for (const mime of mimeOrder) {
          const qualities =
            mime === 'image/png'
              ? [1]
              : hasAlpha
                ? [0.96, 0.92, 0.86, 0.8]
                : [0.88, 0.78, 0.66, 0.54];
          for (const q of qualities) {
            const url = exportCanvas.toDataURL(mime, q);
            if (url.startsWith(`data:${mime};base64,`) && url.length <= maxChars) {
              finalDataUrl = url;
              break;
            }
          }
          if (finalDataUrl) break;
        }
        curW = Math.max(420, Math.round(curW * 0.78));
        curH = Math.max(420, Math.round(curH * 0.78));
      }

      if (!finalDataUrl) {
        throw new Error('Edited image exceeded size budget. Try cropping tighter or lowering zoom.');
      }

      soundFX.playPowerup(true);
      onApply(finalDataUrl);
      onClose();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to export edited image.');
    } finally {
      setExporting(false);
    }
  };

  if (!isOpen) return null;

  const cursorClass =
    tool === 'pan'
      ? 'cursor-grab active:cursor-grabbing'
      : tool === 'wand'
        ? 'cursor-crosshair'
        : 'cursor-cell';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Image Editor — ${assetLabel}`}
      className="fixed inset-0 z-[9999] bg-black/88 flex items-center justify-center p-2.5 sm:p-5"
    >
      <div className="w-full max-w-[1060px] h-[92vh] sm:h-[90vh] max-h-[820px] rounded-[16px] bg-[#100f10] border border-[#2c2b2c] shadow-[0_32px_90px_rgba(0,0,0,0.95)] flex flex-col overflow-hidden text-[#fcfcfc]">
        {/* TOP MODAL BAR */}
        <div className="px-3.5 sm:px-5 py-3 border-b border-[#242324] bg-[#141314] flex items-center justify-between gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.16em] text-[#fe1e34] min-w-0">
              <Crop className="w-3.5 h-3.5 shrink-0" />
              <span className="whitespace-nowrap shrink-0">CRM IMAGE STUDIO</span>
              <span aria-hidden="true" className="text-[#4a4848] shrink-0">/</span>
              <span className="text-[#9e9b9b] truncate min-w-0">{assetLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Stage Backdrop Preview Toggle */}
            <div className="hidden sm:flex items-center gap-1 bg-[#0b0b0c] p-0.5 rounded-[6px] border border-[#262525]">
              {(
                [
                  { id: 'checker', label: 'Alpha' },
                  { id: 'dark', label: 'Dark' },
                  { id: 'light', label: 'Light' },
                ] as { id: StageBackdrop; label: string }[]
              ).map((bgOpt) => (
                <button
                  key={bgOpt.id}
                  type="button"
                  onClick={() => setBackdrop(bgOpt.id)}
                  className={`px-2 py-1 rounded-[4px] text-[9px] font-mono uppercase transition-colors ${
                    backdrop === bgOpt.id
                      ? 'bg-[#262526] text-[#fcfcfc] font-semibold'
                      : 'text-[#7d7b7b] hover:text-[#d4d2d2]'
                  }`}
                >
                  {bgOpt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close image editor"
              className="p-1.5 rounded-[6px] bg-[#1c1b1c] hover:bg-[#fe1e34] text-[#b5b2b2] hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* WORKSPACE BODY: INTERACTIVE CANVAS + CONTROLS RAIL */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_316px] overflow-y-auto lg:overflow-hidden">
          {/* LEFT: INTERACTIVE CROP & MASK CANVAS */}
          <div className="flex flex-col min-h-[320px] lg:min-h-[480px] bg-[#09090a] border-b lg:border-b-0 lg:border-r border-[#242324]">
            {/* Compact Tool Ribbon */}
            <div className="px-3 py-2 border-b border-[#1d1c1d] bg-[#0e0d0e] flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1 overflow-x-auto">
                {(
                  [
                    { id: 'pan', label: 'Move', shortLabel: 'Move', icon: <Hand className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'wand', label: 'Magic Wand', shortLabel: 'Wand', icon: <Wand2 className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'erase', label: 'Erase', shortLabel: 'Erase', icon: <Eraser className="w-3.5 h-3.5 shrink-0" /> },
                    { id: 'restore', label: 'Restore', shortLabel: 'Restore', icon: <Paintbrush className="w-3.5 h-3.5 shrink-0" /> },
                  ] as { id: ToolMode; label: string; shortLabel: string; icon: React.ReactNode }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTool(t.id);
                      if (t.id !== 'pan') setActiveTab('bg');
                    }}
                    className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-[6px] text-[10px] font-mono uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors ${
                      tool === t.id
                        ? 'bg-[#fe1e34] text-white font-semibold'
                        : 'bg-[#171617] text-[#b5b2b2] hover:text-[#fcfcfc] border border-[#262525]'
                    }`}
                  >
                    {t.icon}
                    <span className="hidden sm:inline">{t.label}</span>
                    <span className="sm:hidden">{t.shortLabel}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 text-[10px] font-mono text-[#7d7b7b]">
                {undoDepth > 0 && (
                  <button
                    type="button"
                    onClick={handleUndoMask}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] bg-[#1a191a] hover:bg-[#262526] border border-[#2c2b2c] text-[#d4d2d2]"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>Undo</span>
                  </button>
                )}
                <span className="tabular-nums hidden sm:inline">
                  {Math.round(zoom * 100)}%
                </span>
              </div>
            </div>

            {/* Canvas Stage */}
            <div ref={stageContainerRef} className="relative flex-1 h-[300px] min-h-[280px] lg:h-auto lg:min-h-0 select-none overflow-hidden">
              {loading && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-[#09090a]/90 text-xs font-mono text-[#9e9b9b]">
                  <Loader2 className="w-5 h-5 text-[#fe1e34] animate-spin" />
                  <span>Loading image workspace...</span>
                </div>
              )}

              {loadError && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 text-center bg-[#09090a]/95 space-y-3">
                  <p className="text-xs font-mono text-red-300 max-w-md leading-relaxed">
                    {loadError}
                  </p>
                </div>
              )}

              <canvas
                ref={stageCanvasRef}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerCancel={handleStagePointerUp}
                onWheel={handleStageWheel}
                className={`absolute inset-0 w-full h-full block touch-none ${cursorClass}`}
              />

              {/* Contextual hint bar at bottom of canvas */}
              {!loading && !loadError && (
                <div className="pointer-events-none absolute bottom-2.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-[6px] bg-black/75 border border-white/10 text-[10px] font-mono text-[#c5c2c2] whitespace-nowrap">
                  {tool === 'pan' && 'Drag to reposition · Scroll to zoom'}
                  {tool === 'wand' && 'Click any background area to clear matching region'}
                  {tool === 'erase' && 'Paint directly on canvas to erase remaining background'}
                  {tool === 'restore' && 'Paint directly on canvas to bring back original pixels'}
                </div>
              )}
            </div>
          </div>

          {/* RIGHT: CROP / BACKGROUND CONTROLS PANEL */}
          <div className="flex flex-col bg-[#100f10] overflow-y-auto">
            {/* Mode Switcher */}
            <div className="p-3 border-b border-[#222122] grid grid-cols-2 gap-1.5 bg-[#121112]">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('crop');
                  setTool('pan');
                }}
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-[7px] text-[11px] font-mono uppercase tracking-wider transition-colors ${
                  activeTab === 'crop'
                    ? 'bg-[#fe1e34] text-white font-semibold'
                    : 'bg-[#1a191a] text-[#9e9b9b] hover:text-[#fcfcfc] border border-[#262525]'
                }`}
              >
                <Crop className="w-3.5 h-3.5" />
                <span>Crop &amp; Frame</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('bg')}
                className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-[7px] text-[11px] font-mono uppercase tracking-wider transition-colors ${
                  activeTab === 'bg'
                    ? 'bg-[#fe1e34] text-white font-semibold'
                    : 'bg-[#1a191a] text-[#9e9b9b] hover:text-[#fcfcfc] border border-[#262525]'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Remove BG</span>
              </button>
            </div>

            {activeTab === 'crop' ? (
              <div className="p-4 space-y-5 flex-1">
                {/* Aspect Ratio Presets */}
                <div className="space-y-2">
                  <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                    Website Frame Aspect Ratio
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {CROP_PRESETS.map((p) => {
                      const active = preset === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            soundFX.playSelect();
                            setPreset(p.id);
                            setPanX(0);
                            setPanY(0);
                          }}
                          className={`p-2 rounded-[7px] border text-left transition-colors ${
                            active
                              ? 'bg-[#fe1e34]/15 border-[#fe1e34] text-[#fcfcfc]'
                              : 'bg-[#0b0b0c] border-[#242324] text-[#b5b2b2] hover:border-[#444]'
                          }`}
                        >
                          <div className="text-[11px] font-mono font-semibold">{p.label}</div>
                          <div className="text-[9px] font-mono text-[#737373]">{p.hint}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Zoom Control */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                    <span>Zoom &amp; Scale</span>
                    <span className="tabular-nums text-[#fcfcfc]">{Math.round(zoom * 100)}%</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setZoom((z) => clampNum(Number((z - 0.15).toFixed(2)), 0.4, 3.5))}
                      className="p-1.5 rounded-[6px] bg-[#171617] border border-[#262525] text-[#b5b2b2] hover:text-white"
                    >
                      <ZoomOut className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="range"
                      min={0.4}
                      max={3.5}
                      step={0.02}
                      value={zoom}
                      onChange={(e) => setZoom(Number(e.target.value))}
                      className="flex-1 accent-[#fe1e34]"
                    />
                    <button
                      type="button"
                      onClick={() => setZoom((z) => clampNum(Number((z + 0.15).toFixed(2)), 0.4, 3.5))}
                      className="p-1.5 rounded-[6px] bg-[#171617] border border-[#262525] text-[#b5b2b2] hover:text-white"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Rotation & Flip */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.16em] text-[#9e9b9b]">
                    <span>Rotate &amp; Mirror</span>
                    <span className="tabular-nums text-[#fcfcfc]">{rotation}°</span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={rotation}
                    onChange={(e) => setRotation(Number(e.target.value))}
                    className="w-full accent-[#fe1e34]"
                  />
                  <div className="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setRotation((r) => ((r - 90 + 180) % 360) - 180)}
                      title="Rotate -90°"
                      className="py-2 rounded-[6px] bg-[#171617] hover:bg-[#232223] border border-[#262525] flex items-center justify-center text-[#d4d2d2]"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotation((r) => ((r + 90 + 180) % 360) - 180)}
                      title="Rotate +90°"
                      className="py-2 rounded-[6px] bg-[#171617] hover:bg-[#232223] border border-[#262525] flex items-center justify-center text-[#d4d2d2]"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlipH((v) => !v)}
                      title="Flip Horizontal"
                      className={`py-2 rounded-[6px] border flex items-center justify-center transition-colors ${
                        flipH
                          ? 'bg-[#fe1e34]/20 border-[#fe1e34] text-white'
                          : 'bg-[#171617] hover:bg-[#232223] border-[#262525] text-[#d4d2d2]'
                      }`}
                    >
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setFlipV((v) => !v)}
                      title="Flip Vertical"
                      className={`py-2 rounded-[6px] border flex items-center justify-center transition-colors ${
                        flipV
                          ? 'bg-[#fe1e34]/20 border-[#fe1e34] text-white'
                          : 'bg-[#171617] hover:bg-[#232223] border-[#262525] text-[#d4d2d2]'
                      }`}
                    >
                      <FlipVertical2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Quick Reset */}
                <button
                  type="button"
                  onClick={handleResetCrop}
                  className="w-full py-2 rounded-[7px] bg-[#151415] hover:bg-[#1e1d1e] border border-[#282728] text-[11px] font-mono uppercase tracking-wider text-[#b5b2b2] hover:text-[#fcfcfc] transition-colors"
                >
                  Reset Framing &amp; Position
                </button>
              </div>
            ) : (
              <div className="p-4 space-y-4 flex-1">
                {/* Primary One-Click Auto Remove BG Button */}
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={loading || !!loadError}
                    onClick={handleToggleAutoBg}
                    className={`w-full py-2.5 px-3 rounded-[8px] text-[11px] font-mono font-semibold uppercase tracking-[0.1em] whitespace-nowrap flex items-center justify-center gap-2 transition-colors ${
                      bgEnabled
                        ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        : 'bg-[#fe1e34] hover:bg-[#dc192c] text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>{bgEnabled ? 'BG Removed · Reset' : 'Auto Remove Background'}</span>
                  </button>

                  <div className="flex items-center justify-between px-2.5 py-2 rounded-[7px] bg-[#0b0b0c] border border-[#222122] text-[10px] font-mono text-[#9e9b9b]">
                    <span>Detected Backdrop</span>
                    <span className="inline-flex items-center gap-1.5 text-[#fcfcfc]">
                      <span
                        className="w-3.5 h-3.5 rounded-[3px] border border-white/25 inline-block"
                        style={{
                          backgroundColor: `rgb(${detectedColor.r}, ${detectedColor.g}, ${detectedColor.b})`,
                        }}
                      />
                      <span className="tabular-nums">
                        {detectedColor.r}, {detectedColor.g}, {detectedColor.b}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Contiguous Edge Flood vs Global Toggle */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setContiguous(true);
                      if (bgEnabled) runAutoBgRemoval(tolerance, feather, true, choke, detectedColor);
                    }}
                    className={`py-1.5 px-2 rounded-[6px] border text-[10px] font-mono uppercase transition-colors ${
                      contiguous
                        ? 'bg-[#fe1e34]/15 border-[#fe1e34] text-[#fcfcfc] font-semibold'
                        : 'bg-[#0b0b0c] border-[#242324] text-[#8e8d8d]'
                    }`}
                  >
                    Edge Flood-Fill
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setContiguous(false);
                      if (bgEnabled) runAutoBgRemoval(tolerance, feather, false, choke, detectedColor);
                    }}
                    className={`py-1.5 px-2 rounded-[6px] border text-[10px] font-mono uppercase transition-colors ${
                      !contiguous
                        ? 'bg-[#fe1e34]/15 border-[#fe1e34] text-[#fcfcfc] font-semibold'
                        : 'bg-[#0b0b0c] border-[#242324] text-[#8e8d8d]'
                    }`}
                  >
                    All Matching
                  </button>
                </div>

                {/* Tolerance Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-[#9e9b9b]">
                    <span>Color Tolerance</span>
                    <span className="tabular-nums text-[#fcfcfc]">{tolerance}</span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={120}
                    step={1}
                    value={tolerance}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setTolerance(next);
                      if (bgEnabled) runAutoBgRemoval(next, feather, contiguous, choke, detectedColor);
                    }}
                    className="w-full accent-[#fe1e34]"
                  />
                </div>

                {/* Edge Feather Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-[#9e9b9b]">
                    <span>Edge Smoothness</span>
                    <span className="tabular-nums text-[#fcfcfc]">{feather}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={1}
                    value={feather}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setFeather(next);
                      if (bgEnabled) runAutoBgRemoval(tolerance, next, contiguous, choke, detectedColor);
                    }}
                    className="w-full accent-[#fe1e34]"
                  />
                </div>

                {/* Halo Fringe Choke */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-[#9e9b9b]">
                    <span>Edge Halo Cleanup</span>
                    <span className="tabular-nums text-[#fcfcfc]">{choke}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={1}
                    value={choke}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setChoke(next);
                      if (bgEnabled) runAutoBgRemoval(tolerance, feather, contiguous, next, detectedColor);
                    }}
                    className="w-full accent-[#fe1e34]"
                  />
                </div>

                {/* Brush Size (when Erase or Restore selected) */}
                {(tool === 'erase' || tool === 'restore') && (
                  <div className="space-y-1.5 pt-2 border-t border-[#222122]">
                    <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-[0.14em] text-[#9e9b9b]">
                      <span>{tool === 'erase' ? 'Eraser' : 'Restore'} Brush Size</span>
                      <span className="tabular-nums text-[#fcfcfc]">{brushSize}px</span>
                    </div>
                    <input
                      type="range"
                      min={6}
                      max={80}
                      step={2}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-full accent-[#fe1e34]"
                    />
                  </div>
                )}

                {/* Magic Wand & Reset Shortcuts */}
                <div className="pt-2 border-t border-[#222122] space-y-2">
                  <p className="text-[10px] font-mono text-[#7a7878] leading-relaxed">
                    Use <strong className="text-[#d4d2d2]">Magic Wand</strong> to click enclosed holes, or <strong className="text-[#d4d2d2]">Erase / Restore</strong> brushes to refine edges.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetMask}
                    className="w-full py-2 rounded-[7px] bg-[#151415] hover:bg-[#1e1d1e] border border-[#282728] text-[10px] font-mono uppercase tracking-wider text-[#b5b2b2] hover:text-[#fcfcfc] transition-colors"
                  >
                    Restore Full Background
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* BOTTOM ACTION FOOTER */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#242324] bg-[#141314] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[10px] font-mono text-[#7d7b7b]">
            {bgEnabled
              ? 'Exports transparent WebP optimized for Firebase & WebGL showcase'
              : 'Exports cropped WebP/JPEG optimized for Firebase & WebGL showcase'}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-[8px] bg-[#1a191a] hover:bg-[#252425] border border-[#2d2c2d] text-xs font-mono text-[#d4d2d2] transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={loading || !!loadError || exporting}
              onClick={handleApplyExport}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-[8px] bg-[#fe1e34] hover:bg-[#dc192c] text-white text-xs font-mono font-semibold uppercase tracking-[0.12em] transition-colors disabled:opacity-50"
            >
              {exporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply to Asset</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
