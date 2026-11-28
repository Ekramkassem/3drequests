import React, { useRef, useState } from 'react';
import { Image as ImageIcon, Paperclip, Trash2, Upload, Sparkles } from 'lucide-react';
import { soundFX } from '../../utils/soundFX.ts';
import { compressImageFileToDataUrl } from '../../utils/imageCompressor.ts';

export interface UploadedAttachmentInfo {
  fileName: string;
  formattedSummary: string;
  previewDataUrl: string | null;
  isImage: boolean;
  sizeLabel: string;
}

interface ImageAttachmentUploaderProps {
  value?: string;
  onChange: (summaryName: string, info: UploadedAttachmentInfo | null) => void;
  label?: string;
  sublabel?: string;
  compact?: boolean;
  accentColor?: 'red' | 'cyan';
  inputId?: string;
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

export const ImageAttachmentUploader: React.FC<ImageAttachmentUploaderProps> = ({
  value = '',
  onChange,
  label = 'Upload Reference Image, Sketch, or 3D File',
  sublabel = 'PNG, JPG, WEBP, GIF, STL, STEP, OBJ, FBX, PDF or ZIP',
  compact = false,
  accentColor = 'cyan',
  inputId,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [fileMeta, setFileMeta] = useState<{ name: string; sizeLabel: string; isImage: boolean } | null>(
    null
  );

  const handleFile = async (file: File | undefined | null) => {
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
        // Fallback to FileReader if canvas compression fails (e.g. non-raster SVG)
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

  const handleClear = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    soundFX.playStep(-1);
    setPreviewUrl(null);
    setFileMeta(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    onChange('', null);
  };

  const activeName = fileMeta?.name || value;
  const borderAccent =
    accentColor === 'red'
      ? isDragging
        ? 'border-[#fe1e34] bg-[#fe1e34]/12 shadow-[0_0_24px_rgba(254,30,52,0.3)]'
        : 'border-white/[0.2] hover:border-[#fe1e34]/80'
      : isDragging
      ? 'border-[#22d3ee] bg-[#22d3ee]/12 shadow-[0_0_24px_rgba(34,211,238,0.3)]'
      : 'border-white/[0.2] hover:border-[#22d3ee]/80';

  return (
    <div className="w-full">
      <input
        ref={fileInputRef}
        id={inputId}
        type="file"
        accept="image/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.stl,.step,.stp,.obj,.fbx,.glb,.gltf,.pdf,.zip"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {activeName ? (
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
                Change image / file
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
            handleFile(e.dataTransfer.files?.[0]);
          }}
          className={`group rounded-[12px] border border-dashed ${borderAccent} bg-black/30 backdrop-blur-md transition-all cursor-pointer ${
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
                  {label}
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
              <span>Browse</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
