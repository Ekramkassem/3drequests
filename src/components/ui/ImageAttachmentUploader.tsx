import React, { useRef, useState } from 'react';
import { Image as ImageIcon, Paperclip, Plus, Trash2, Upload, Sparkles, X } from 'lucide-react';
import { soundFX } from '../../utils/soundFX.ts';
import {
  compressImageFileToDataUrl,
  buildReferenceContactSheet,
} from '../../utils/imageCompressor.ts';

export interface UploadedImageItem {
  id: string;
  fileName: string;
  previewDataUrl: string;
  sizeLabel: string;
  sizeBytes: number;
}

export interface UploadedAttachmentInfo {
  fileName: string;
  formattedSummary: string;
  previewDataUrl: string | null;
  isImage: boolean;
  sizeLabel: string;
  items?: UploadedImageItem[];
}

interface ImageAttachmentUploaderProps {
  value?: string;
  onChange: (summaryName: string, info: UploadedAttachmentInfo | null) => void;
  label?: string;
  sublabel?: string;
  compact?: boolean;
  inlineButton?: boolean;
  accentColor?: 'red' | 'cyan';
  inputId?: string;
  multiple?: boolean;
  imagesOnly?: boolean;
  maxFiles?: number;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

const VALID_FIRESTORE_IMAGE_REGEX =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;

export const ImageAttachmentUploader: React.FC<ImageAttachmentUploaderProps> = ({
  value = '',
  onChange,
  label = 'Upload Reference Image, Sketch, or 3D File',
  sublabel = 'PNG, JPG, WEBP, GIF, STL, STEP, OBJ, FBX, PDF or ZIP',
  compact = false,
  inlineButton = false,
  accentColor = 'cyan',
  inputId,
  multiple = false,
  imagesOnly = false,
  maxFiles = 6,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileMeta, setFileMeta] = useState<{ name: string; sizeLabel: string; isImage: boolean } | null>(
    null
  );
  const [uploadedItems, setUploadedItems] = useState<UploadedImageItem[]>([]);
  const [uploadError, setUploadError] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const emitMultipleItems = async (items: UploadedImageItem[]) => {
    if (items.length === 0) {
      setPreviewUrl(null);
      setFileMeta(null);
      onChange('', null);
      return;
    }

    const totalBytes = items.reduce((acc, item) => acc + item.sizeBytes, 0);
    const totalSizeLabel = formatBytes(totalBytes);
    const namesJoined = items.map((i) => i.fileName).join(', ');
    const summaryPrefix =
      items.length === 1
        ? `${items[0].fileName} (${items[0].sizeLabel} · Image Reference)`
        : `${items.length} images: ${namesJoined} (${totalSizeLabel})`;
    const formattedSummary = summaryPrefix.slice(0, 235);

    const compositeDataUrl = await buildReferenceContactSheet(
      items.map((i) => i.previewDataUrl),
      210_000
    );

    setPreviewUrl(compositeDataUrl || items[0].previewDataUrl);
    setFileMeta({
      name: items.length === 1 ? items[0].fileName : `${items.length} Reference Images`,
      sizeLabel: totalSizeLabel,
      isImage: true,
    });

    onChange(formattedSummary, {
      fileName: items.length === 1 ? items[0].fileName : `${items.length} images`,
      formattedSummary,
      previewDataUrl: compositeDataUrl || items[0].previewDataUrl,
      isImage: true,
      sizeLabel: totalSizeLabel,
      items,
    });
  };

  const compressSingleImage = async (file: File): Promise<UploadedImageItem | null> => {
    const cleanName = file.name.slice(0, 140);
    const sizeLabel = formatBytes(file.size);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file, 1280, 210_000);
      return {
        id,
        fileName: cleanName,
        previewDataUrl: compressedDataUrl,
        sizeLabel,
        sizeBytes: file.size,
      };
    } catch {
      return await new Promise<UploadedImageItem | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => {
          const rawUrl = typeof reader.result === 'string' ? reader.result : null;
          if (rawUrl && rawUrl.length <= 240_000 && VALID_FIRESTORE_IMAGE_REGEX.test(rawUrl)) {
            resolve({
              id,
              fileName: cleanName,
              previewDataUrl: rawUrl,
              sizeLabel,
              sizeBytes: file.size,
            });
          } else {
            resolve(null);
          }
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
    }
  };

  const handleFiles = async (fileList: FileList | File[] | undefined | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploadError('');

    const files = Array.from(fileList);

    if (multiple || imagesOnly) {
      const validImages = files.filter(
        (file) =>
          (file.type.startsWith('image/') && !file.type.includes('svg')) ||
          IMAGE_EXTENSION_REGEX.test(file.name)
      );

      if (validImages.length === 0) {
        soundFX.playStep(-1);
        setUploadError('Only image files (PNG, JPG, WEBP, GIF) are allowed.');
        return;
      }

      if (validImages.length < files.length) {
        setUploadError('Some non-image files were skipped. Only images are supported.');
      }

      const remainingSlots = multiple ? Math.max(0, maxFiles - uploadedItems.length) : 1;
      if (multiple && remainingSlots <= 0) {
        soundFX.playStep(-1);
        setUploadError(`You can attach up to ${maxFiles} reference images.`);
        return;
      }

      const toProcess = validImages.slice(0, remainingSlots);
      if (validImages.length > remainingSlots) {
        setUploadError(`Maximum ${maxFiles} images allowed. Extra files were skipped.`);
      }

      setIsProcessing(true);
      soundFX.playPowerup(true);
      try {
        const processed: UploadedImageItem[] = [];
        for (const file of toProcess) {
          const item = await compressSingleImage(file);
          if (item) processed.push(item);
        }

        if (processed.length === 0) {
          setUploadError('Could not process selected image(s). Try standard PNG, JPG, or WEBP.');
          return;
        }

        const nextItems = multiple ? [...uploadedItems, ...processed].slice(0, maxFiles) : processed;
        setUploadedItems(nextItems);
        await emitMultipleItems(nextItems);
      } finally {
        setIsProcessing(false);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
      }
      return;
    }

    // Legacy single-file mode (used by other pages allowing 3D files)
    const file = files[0];
    if (!file) return;
    soundFX.playPowerup(true);

    const isImg =
      file.type.startsWith('image/') ||
      /\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(file.name);
    const sizeLabel = formatBytes(file.size);
    const cleanName = file.name.slice(0, 140);
    const formattedSummary = `${cleanName} (${sizeLabel}${isImg ? ' · Image Reference' : ''})`.slice(
      0,
      235
    );

    if (isImg) {
      try {
        const compressedDataUrl = await compressImageFileToDataUrl(file, 1280, 220_000);
        setPreviewUrl(compressedDataUrl);
        setFileMeta({ name: cleanName, sizeLabel, isImage: true });
        onChange(formattedSummary, {
          fileName: cleanName,
          formattedSummary,
          previewDataUrl: compressedDataUrl,
          isImage: true,
          sizeLabel,
        });
        return;
      } catch {
        const reader = new FileReader();
        reader.onload = () => {
          const rawUrl = typeof reader.result === 'string' ? reader.result : null;
          const firestoreSafeUrl =
            rawUrl &&
            rawUrl.length <= 250_000 &&
            VALID_FIRESTORE_IMAGE_REGEX.test(rawUrl)
              ? rawUrl
              : null;
          setPreviewUrl(rawUrl);
          setFileMeta({ name: cleanName, sizeLabel, isImage: true });
          onChange(formattedSummary, {
            fileName: cleanName,
            formattedSummary,
            previewDataUrl: firestoreSafeUrl,
            isImage: true,
            sizeLabel,
          });
        };
        reader.readAsDataURL(file);
        return;
      }
    } else {
      setPreviewUrl(null);
      setFileMeta({ name: cleanName, sizeLabel, isImage: false });
      onChange(formattedSummary, {
        fileName: cleanName,
        formattedSummary,
        previewDataUrl: null,
        isImage: false,
        sizeLabel,
      });
    }
  };

  const handleRemoveItem = async (id: string) => {
    soundFX.playStep(-1);
    setUploadError('');
    const nextItems = uploadedItems.filter((item) => item.id !== id);
    setUploadedItems(nextItems);
    await emitMultipleItems(nextItems);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    soundFX.playStep(-1);
    setUploadError('');
    setPreviewUrl(null);
    setFileMeta(null);
    setUploadedItems([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    onChange('', null);
  };

  const acceptAttr = imagesOnly
    ? 'image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif'
    : 'image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.stl,.step,.stp,.obj,.fbx,.glb,.gltf,.pdf,.zip';

  const activeName = fileMeta?.name || value;
  const borderAccent =
    accentColor === 'red'
      ? isDragging
        ? 'border-[#fe1e34] bg-[#fe1e34]/12 shadow-[0_0_24px_rgba(254,30,52,0.3)]'
        : 'border-white/[0.2] hover:border-[#fe1e34]/80'
      : isDragging
      ? 'border-[#22d3ee] bg-[#22d3ee]/12 shadow-[0_0_24px_rgba(34,211,238,0.3)]'
      : 'border-white/[0.2] hover:border-[#22d3ee]/80';

  const hasMultiImages = multiple && uploadedItems.length > 0;

  if (inlineButton) {
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2">
        <input
          ref={fileInputRef}
          id={inputId}
          type="file"
          multiple={multiple}
          accept={acceptAttr}
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />

        <button
          type="button"
          disabled={isProcessing || (multiple && uploadedItems.length >= maxFiles)}
          onMouseEnter={() => soundFX.playHover()}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-[10px] bg-white/[0.07] hover:bg-[#22d3ee]/20 border border-white/20 hover:border-[#22d3ee]/70 text-[10px] sm:text-[11px] font-mono uppercase tracking-normal sm:tracking-wider text-[#e2dfec] hover:text-white transition-all cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
        >
          <ImageIcon className="w-3.5 h-3.5 text-[#22d3ee] shrink-0" />
          <span>
            {isProcessing
              ? 'Processing...'
              : uploadedItems.length > 0
              ? `Add (${uploadedItems.length}/${maxFiles})`
              : 'Attach Images'}
          </span>
        </button>

        {uploadedItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {uploadedItems.map((item) => (
              <div
                key={item.id}
                className="relative group w-8 h-8 rounded-[8px] overflow-hidden border border-white/25 bg-black/50 shrink-0"
                title={item.fileName}
              >
                <img
                  src={item.previewDataUrl}
                  alt={item.fileName}
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => handleRemoveItem(item.id)}
                  aria-label={`Remove ${item.fileName}`}
                  className="absolute inset-0 bg-black/65 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <button
              type="button"
              onClick={handleClear}
              className="text-[10px] font-mono text-[#ff7b8a] hover:underline px-1 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {uploadError && (
          <span className="text-[10px] font-mono text-[#ff7b8a] w-full">{uploadError}</span>
        )}
      </div>
    );
  }

  return (
    <div className="w-full space-y-2">
      <input
        ref={fileInputRef}
        id={inputId}
        type="file"
        multiple={multiple}
        accept={acceptAttr}
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      {hasMultiImages ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`relative rounded-[14px] border ${
            isDragging ? 'border-[#22d3ee] bg-[#22d3ee]/10' : 'border-white/[0.22] bg-black/35'
          } backdrop-blur-md p-3.5 space-y-3 transition-all`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-[10px] font-mono uppercase tracking-wider text-emerald-300">
                <Sparkles className="w-2.5 h-2.5" />
                {uploadedItems.length} / {maxFiles} Images Attached
              </span>
              {fileMeta?.sizeLabel && (
                <span className="text-[10px] font-mono text-[#9e9aa8]">
                  {fileMeta.sizeLabel}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {uploadedItems.length < maxFiles && (
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#22d3ee]/15 hover:bg-[#22d3ee]/25 border border-[#22d3ee]/45 text-[10px] font-mono uppercase tracking-wider text-[#22d3ee] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add Images</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-[8px] bg-white/[0.05] hover:bg-[#fe1e34]/20 text-[10px] font-mono uppercase tracking-wider text-[#b5b2b2] hover:text-[#ff6b7b] border border-transparent hover:border-[#fe1e34]/40 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear All</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {uploadedItems.map((item) => (
              <div
                key={item.id}
                className="group relative rounded-[10px] overflow-hidden border border-white/15 bg-black/45"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#0c0b12]">
                  <img
                    src={item.previewDataUrl}
                    alt={item.fileName}
                    className="w-full h-full object-cover"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveItem(item.id)}
                  aria-label={`Remove ${item.fileName}`}
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/75 hover:bg-[#fe1e34] border border-white/25 text-white flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                <div className="px-2 py-1.5 flex items-center justify-between gap-1.5 bg-black/60">
                  <span className="text-[10px] text-[#fcfcfc] truncate">{item.fileName}</span>
                  <span className="text-[9px] font-mono text-[#9e9aa8] shrink-0">
                    {item.sizeLabel}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : activeName && !multiple ? (
        <div
          className={`relative rounded-[12px] border border-white/[0.22] bg-black/45 backdrop-blur-md transition-all ${
            compact ? 'p-2.5' : 'p-3.5'
          }`}
        >
          <div className="flex items-center gap-3">
            {previewUrl ? (
              <div
                className={`relative rounded-[8px] overflow-hidden border border-white/20 bg-[#0c0b0e] shrink-0 ${
                  compact ? 'w-11 h-11' : 'w-16 h-16'
                }`}
              >
                <img
                  src={previewUrl}
                  alt={activeName}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : (
              <div
                className={`rounded-[8px] border border-white/15 bg-white/[0.05] flex items-center justify-center shrink-0 ${
                  compact ? 'w-10 h-10' : 'w-12 h-12'
                }`}
              >
                <Paperclip className="w-4 h-4 text-[#22d3ee]" />
              </div>
            )}

            <div className="min-w-0 flex-1 text-left">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/30 text-[9px] font-mono uppercase tracking-wider text-emerald-300">
                  <Sparkles className="w-2.5 h-2.5" />
                  {previewUrl ? 'Image Attached' : 'File Attached'}
                </span>
                {fileMeta?.sizeLabel && (
                  <span className="text-[10px] font-mono text-[#9e9aa8]">
                    {fileMeta.sizeLabel}
                  </span>
                )}
              </div>
              <p className="text-xs font-semibold text-[#fcfcfc] truncate mt-1">
                {activeName}
              </p>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[10px] font-mono text-[#22d3ee] hover:underline mt-0.5 cursor-pointer"
              >
                {imagesOnly ? 'Change image' : 'Change image / file'}
              </button>
            </div>

            <button
              type="button"
              onClick={handleClear}
              aria-label="Remove uploaded image"
              className="p-2 rounded-[8px] bg-white/[0.05] hover:bg-[#fe1e34]/20 text-[#b5b2b2] hover:text-[#ff6b7b] border border-transparent hover:border-[#fe1e34]/40 transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onMouseEnter={() => soundFX.playHover()}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`group rounded-[12px] border border-dashed ${borderAccent} bg-black/25 backdrop-blur-md transition-all cursor-pointer ${
            compact ? 'px-3.5 py-2.5' : 'p-4'
          }`}
        >
          <div className={`flex items-center ${compact ? 'gap-2.5' : 'gap-3.5'}`}>
            <div
              className={`rounded-[10px] bg-white/[0.04] border border-white/[0.1] group-hover:border-[#fe1e34]/50 group-hover:bg-[#fe1e34]/10 flex items-center justify-center shrink-0 transition-colors ${
                compact ? 'w-8 h-8' : 'w-11 h-11'
              }`}
            >
              <ImageIcon className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} text-[#fe1e34]`} />
            </div>

            <div className="min-w-0 flex-1 text-left">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-[#e6e4ed] group-hover:text-white truncate">
                  {isProcessing ? 'Optimizing images...' : label}
                </span>
              </div>
              {!compact && (
                <span className="text-[10px] font-mono text-[#8e8a9c] block mt-0.5">
                  {sublabel}
                </span>
              )}
            </div>

            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-white/[0.06] group-hover:bg-[#fe1e34] text-[10px] font-mono uppercase tracking-wider text-[#d4d2d9] group-hover:text-white transition-colors shrink-0">
              <Upload className="w-3 h-3" />
              <span>{multiple ? 'Browse Images' : 'Browse'}</span>
            </span>
          </div>
        </div>
      )}

      {uploadError && (
        <p className="text-[11px] font-mono text-[#ff7b8a]">{uploadError}</p>
      )}
    </div>
  );
};
