import React, { useRef, useState } from 'react';
import { AdminImage } from './AdminApiService';
import { optimizeImageFile } from './imageOptimizer';

export interface QueuedImage {
  id: string;
  file: File;
  previewUrl: string;
}

interface ImageUploaderProps {
  isNew: boolean;
  images: AdminImage[];
  queuedImages: QueuedImage[];
  uploading: boolean;
  onUploadNow: (files: File[]) => Promise<void>;
  onReorderExisting: (orderedImageIds: number[]) => Promise<void>;
  onDeleteExisting: (imageId: number) => Promise<void>;
  onQueueAdd: (items: QueuedImage[]) => void;
  onQueueRemove: (id: string) => void;
  onQueueMove: (index: number, direction: -1 | 1) => void;
}

export default function ImageUploader({
  isNew,
  images,
  queuedImages,
  uploading,
  onUploadNow,
  onReorderExisting,
  onDeleteExisting,
  onQueueAdd,
  onQueueRemove,
  onQueueMove,
}: ImageUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [optimizing, setOptimizing] = useState(false);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const rawFiles = Array.from(fileList).filter(f =>
      ['image/webp', 'image/jpeg', 'image/png'].includes(f.type) ||
      /\.(webp|jpe?g|png)$/i.test(f.name)
    );
    if (rawFiles.length === 0) return;

    setOptimizing(true);
    try {
      const optimized = await Promise.all(rawFiles.map(optimizeImageFile));
      if (isNew) {
        const queued: QueuedImage[] = optimized.map((file, idx) => ({
          id: `${Date.now()}_${idx}_${Math.random().toString(36).slice(2)}`,
          file,
          previewUrl: URL.createObjectURL(file),
        }));
        onQueueAdd(queued);
      } else {
        await onUploadNow(optimized);
      }
    } finally {
      setOptimizing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const moveExisting = async (index: number, targetIndex: number) => {
    if (targetIndex < 0 || targetIndex >= images.length) return;
    const next = [...images];
    const [item] = next.splice(index, 1);
    next.splice(targetIndex, 0, item);
    await onReorderExisting(next.map(i => i.id));
  };

  const setAsCover = async (index: number) => {
    if (index === 0) return;
    const next = [...images];
    const [item] = next.splice(index, 1);
    next.unshift(item);
    await onReorderExisting(next.map(i => i.id));
  };

  return (
    <div className="admin-image-manager">
      <div
        className={`admin-dropzone ${dragOver ? 'drag-over' : ''}`}
        onDragOver={e => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => {
          e.preventDefault();
          setDragOver(false);
          handleFilesSelected(e.dataTransfer.files);
        }}
        onClick={() => fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/webp,image/jpeg,image/png"
          multiple
          style={{ display: 'none' }}
          onChange={e => handleFilesSelected(e.target.files)}
        />
        <div className="admin-dropzone-text">
          {optimizing
            ? 'Optimizing images to WebP…'
            : uploading
            ? 'Uploading images…'
            : 'Drop images here or click to browse (WebP, JPEG, PNG — auto-optimized)'}
        </div>
      </div>

      {isNew ? (
        queuedImages.length > 0 ? (
          <div className="admin-image-grid">
            {queuedImages.map((item, idx) => (
              <div key={item.id} className="admin-image-card">
                <div className="admin-image-thumb-wrap">
                  <img src={item.previewUrl} alt={`Queued ${idx + 1}`} className="admin-image-thumb" />
                  {idx === 0 && <span className="admin-badge admin-badge-cover">Cover</span>}
                </div>
                <div className="admin-image-actions">
                  <button
                    type="button"
                    className="admin-btn-xs"
                    disabled={idx === 0}
                    onClick={() => onQueueMove(idx, -1)}
                    title="Move left"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className="admin-btn-xs"
                    disabled={idx === queuedImages.length - 1}
                    onClick={() => onQueueMove(idx, 1)}
                    title="Move right"
                  >
                    →
                  </button>
                  <button
                    type="button"
                    className="admin-btn-xs admin-btn-danger-xs"
                    onClick={() => onQueueRemove(item.id)}
                    title="Remove"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="admin-hint">Selected images will be uploaded automatically when you create the POI. The first image becomes the cover.</p>
        )
      ) : images.length > 0 ? (
        <div className="admin-image-grid">
          {images.map((img, idx) => (
            <div key={img.id} className="admin-image-card">
              <div className="admin-image-thumb-wrap">
                <img src={img.imagePath} alt={`POI image ${idx + 1}`} className="admin-image-thumb" />
                {idx === 0 && <span className="admin-badge admin-badge-cover">Cover</span>}
              </div>
              <div className="admin-image-actions">
                {idx > 0 && (
                  <button
                    type="button"
                    className="admin-btn-xs"
                    disabled={uploading}
                    onClick={() => setAsCover(idx)}
                  >
                    Set Cover
                  </button>
                )}
                <button
                  type="button"
                  className="admin-btn-xs"
                  disabled={uploading || idx === 0}
                  onClick={() => moveExisting(idx, idx - 1)}
                  title="Move left"
                >
                  ←
                </button>
                <button
                  type="button"
                  className="admin-btn-xs"
                  disabled={uploading || idx === images.length - 1}
                  onClick={() => moveExisting(idx, idx + 1)}
                  title="Move right"
                >
                  →
                </button>
                <button
                  type="button"
                  className="admin-btn-xs admin-btn-danger-xs"
                  disabled={uploading}
                  onClick={() => {
                    if (window.confirm('Delete this image permanently?')) {
                      onDeleteExisting(img.id);
                    }
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="admin-hint">No images uploaded yet. Upload at least one image for the cover photo.</p>
      )}
    </div>
  );
}
