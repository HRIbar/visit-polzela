import React, { useEffect, useState } from 'react';
import { Language } from '../types/POI';
import {
  AdminApiService,
  AdminImage,
  AdminPOI,
  AdminPOIWritePayload,
  AdminTranslation,
} from './AdminApiService';
import MapLocationPicker, { buildMapUrls } from './MapLocationPicker';
import ImageUploader, { QueuedImage } from './ImageUploader';

const LANGS: Language[] = ['EN', 'SL', 'DE', 'NL'];
const LANG_LABELS: Record<Language, string> = {
  EN: 'English (EN)',
  SL: 'Slovenian (SL)',
  DE: 'German (DE)',
  NL: 'Dutch (NL)',
};

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

function emptyTranslations(): Record<Language, AdminTranslation> {
  return {
    EN: { displayName: '', description: '' },
    SL: { displayName: '', description: '' },
    DE: { displayName: '', description: '' },
    NL: { displayName: '', description: '' },
  };
}

interface POIEditorFormProps {
  poi: AdminPOI | null; // null => creating a new POI
  onSaved: (saved: AdminPOI, wasNew: boolean) => void;
  onDeleted: (deletedKey: string) => void;
  onImagesChanged: (key: string, images: AdminImage[]) => void;
  onUnauthorized: () => void;
  onToast: (message: string, type?: 'success' | 'error') => void;
}

export default function POIEditorForm({
  poi,
  onSaved,
  onDeleted,
  onImagesChanged,
  onUnauthorized,
  onToast,
}: POIEditorFormProps) {
  const isNew = poi === null;

  const [keySlug, setKeySlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [shortDescription, setShortDescription] = useState('');
  const [osmUrl, setOsmUrl] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [appleMapsUrl, setAppleMapsUrl] = useState('');
  const [translations, setTranslations] = useState<Record<Language, AdminTranslation>>(emptyTranslations);
  const [activeLang, setActiveLang] = useState<Language>('EN');
  const [images, setImages] = useState<AdminImage[]>([]);
  const [queuedImages, setQueuedImages] = useState<QueuedImage[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Clean up any local object URLs when switching POIs
    queuedImages.forEach(q => URL.revokeObjectURL(q.previewUrl));
    setQueuedImages([]);
    setError(null);
    setActiveLang('EN');

    if (poi) {
      setKeySlug(poi.key);
      setSlugTouched(true);
      setShortDescription(poi.shortDescription || '');
      setOsmUrl(poi.osmUrl || '');
      setGoogleMapsUrl(poi.googleMapsUrl || '');
      setAppleMapsUrl(poi.appleMapsUrl || '');
      const merged = emptyTranslations();
      for (const l of LANGS) {
        if (poi.translations?.[l]) {
          merged[l] = {
            displayName: poi.translations[l]?.displayName || '',
            description: poi.translations[l]?.description || '',
          };
        }
      }
      setTranslations(merged);
      setImages(poi.images || []);
    } else {
      const defaults = buildMapUrls(46.2803, 15.0726);
      setKeySlug('');
      setSlugTouched(false);
      setShortDescription('');
      setOsmUrl(defaults.osmUrl);
      setGoogleMapsUrl(defaults.googleMapsUrl);
      setAppleMapsUrl(defaults.appleMapsUrl);
      setTranslations(emptyTranslations());
      setImages([]);
    }
  }, [poi?.key, isNew]);

  const updateTranslation = (lang: Language, field: keyof AdminTranslation, value: string) => {
    setTranslations(prev => ({
      ...prev,
      [lang]: {
        ...prev[lang],
        [field]: value,
      },
    }));

    if (isNew && lang === 'EN' && field === 'displayName' && !slugTouched) {
      setKeySlug(slugify(value));
    }
  };

  const handleApiError = (err: any, fallback: string) => {
    if (err?.name === 'AdminUnauthorizedError') {
      onUnauthorized();
      return;
    }
    const msg = err?.message || fallback;
    setError(msg);
    onToast(msg, 'error');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!translations.EN.displayName.trim()) {
      setError('English (EN) display title is required.');
      setActiveLang('EN');
      return;
    }

    if (isNew && !/^[a-z0-9][a-z0-9-]{1,62}$/.test(keySlug.trim())) {
      setError('Key must be 2-63 lowercase letters, digits, or hyphens (e.g. thermal-spa-polzela).');
      return;
    }

    const payload: AdminPOIWritePayload = {
      ...(isNew ? { key: keySlug.trim() } : {}),
      shortDescription: shortDescription.trim(),
      osmUrl: osmUrl.trim(),
      googleMapsUrl: googleMapsUrl.trim(),
      appleMapsUrl: appleMapsUrl.trim(),
      translations,
    };

    setSaving(true);
    try {
      let saved: AdminPOI;
      if (isNew) {
        saved = await AdminApiService.createPOI(payload);
        if (queuedImages.length > 0) {
          setUploading(true);
          try {
            const uploaded = await AdminApiService.uploadImages(
              saved.key,
              queuedImages.map(q => q.file),
              true
            );
            saved = { ...saved, images: uploaded };
            queuedImages.forEach(q => URL.revokeObjectURL(q.previewUrl));
            setQueuedImages([]);
          } finally {
            setUploading(false);
          }
        }
        onToast(`Created "${saved.translations.EN?.displayName || saved.key}"`, 'success');
      } else {
        saved = await AdminApiService.updatePOI(poi!.key, payload);
        onToast(`Saved changes to "${saved.translations.EN?.displayName || saved.key}"`, 'success');
      }
      setImages(saved.images || []);
      onSaved(saved, isNew);
    } catch (err: any) {
      handleApiError(err, 'Failed to save POI.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadNow = async (files: File[]) => {
    if (!poi) return;
    setUploading(true);
    try {
      await AdminApiService.uploadImages(poi.key, files, false);
      const refreshed = await AdminApiService.getPOI(poi.key);
      setImages(refreshed.images);
      onImagesChanged(poi.key, refreshed.images);
      onToast(`Uploaded ${files.length} image(s)`, 'success');
    } catch (err: any) {
      handleApiError(err, 'Failed to upload image(s).');
    } finally {
      setUploading(false);
    }
  };

  const handleReorderExisting = async (orderedImageIds: number[]) => {
    if (!poi) return;
    setUploading(true);
    try {
      const updated = await AdminApiService.reorderImages(poi.key, orderedImageIds);
      setImages(updated);
      onImagesChanged(poi.key, updated);
      onToast('Updated image order', 'success');
    } catch (err: any) {
      handleApiError(err, 'Failed to reorder images.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteExisting = async (imageId: number) => {
    if (!poi) return;
    setUploading(true);
    try {
      const remaining = await AdminApiService.deleteImage(poi.key, imageId);
      setImages(remaining);
      onImagesChanged(poi.key, remaining);
      onToast('Image deleted', 'success');
    } catch (err: any) {
      handleApiError(err, 'Failed to delete image.');
    } finally {
      setUploading(false);
    }
  };

  const handleDeletePOI = async () => {
    if (!poi) return;
    const title = poi.translations.EN?.displayName || poi.key;
    const confirmed = window.prompt(
      `Type "${poi.key}" to permanently delete "${title}" and all its translations and uploaded images:`
    );
    if (confirmed !== poi.key) {
      return;
    }

    setDeleting(true);
    try {
      await AdminApiService.deletePOI(poi.key);
      onToast(`Deleted "${title}"`, 'success');
      onDeleted(poi.key);
    } catch (err: any) {
      handleApiError(err, 'Failed to delete POI.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <form className="admin-editor-form" onSubmit={handleSubmit}>
      <div className="admin-editor-header">
        <h2>{isNew ? 'Create New Point of Interest' : `Edit: ${poi.translations.EN?.displayName || poi.key}`}</h2>
        {!isNew && (
          <a
            href={`/poi/${encodeURIComponent(poi.key)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="admin-btn admin-btn-secondary"
          >
            Preview on Site ↗
          </a>
        )}
      </div>

      {error && <div className="admin-alert admin-alert-error">{error}</div>}

      {/* Section 1: Identity & Basics */}
      <section className="admin-section">
        <h3>1. Identity &amp; Basics</h3>
        <div className="admin-field-row">
          <div className="admin-field">
            <label className="admin-label">English Title *</label>
            <input
              type="text"
              className="admin-input"
              value={translations.EN.displayName}
              onChange={e => updateTranslation('EN', 'displayName', e.target.value)}
              placeholder="e.g. Komenda Castle"
              required
            />
          </div>
          <div className="admin-field">
            <label className="admin-label">URL Key (slug) *</label>
            <input
              type="text"
              className="admin-input"
              value={keySlug}
              onChange={e => {
                setSlugTouched(true);
                setKeySlug(e.target.value.toLowerCase());
              }}
              placeholder="e.g. komenda-castle"
              readOnly={!isNew}
              disabled={!isNew}
            />
            <span className="admin-hint">
              {isNew ? 'Lowercase letters, numbers, hyphens. Cannot be changed after creation.' : 'Read-only identifier.'}
            </span>
          </div>
        </div>

        <div className="admin-field">
          <label className="admin-label">Short Description (SEO / metadata)</label>
          <input
            type="text"
            className="admin-input"
            value={shortDescription}
            onChange={e => setShortDescription(e.target.value)}
            placeholder="Brief 1-sentence summary"
          />
        </div>
      </section>

      {/* Section 2: Multilingual Content */}
      <section className="admin-section">
        <h3>2. Multilingual Content</h3>
        <div className="admin-lang-tabs">
          {LANGS.map(lang => {
            const filled = Boolean(
              translations[lang].displayName.trim() || translations[lang].description.trim()
            );
            return (
              <button
                key={lang}
                type="button"
                className={`admin-lang-tab ${activeLang === lang ? 'active' : ''}`}
                onClick={() => setActiveLang(lang)}
              >
                <span className={`admin-status-dot ${filled ? 'filled' : ''}`} />
                {lang}
                {lang === 'EN' && ' *'}
              </button>
            );
          })}
        </div>

        <div className="admin-lang-panel">
          <div className="admin-field">
            <label className="admin-label">Display Title — {LANG_LABELS[activeLang]}</label>
            <input
              type="text"
              className="admin-input"
              value={translations[activeLang].displayName}
              onChange={e => updateTranslation(activeLang, 'displayName', e.target.value)}
              placeholder={activeLang === 'EN' ? 'Required English title' : 'Optional — falls back to EN if empty'}
            />
          </div>

          <div className="admin-field">
            <label className="admin-label">Description — {LANG_LABELS[activeLang]}</label>
            <textarea
              className="admin-textarea"
              rows={8}
              value={translations[activeLang].description}
              onChange={e => updateTranslation(activeLang, 'description', e.target.value)}
              placeholder="Write multi-paragraph description (separate paragraphs with a blank line)…"
            />
          </div>
        </div>
      </section>

      {/* Section 3: Location Picker */}
      <section className="admin-section">
        <h3>3. Map Location</h3>
        <MapLocationPicker
          osmUrl={osmUrl}
          googleMapsUrl={googleMapsUrl}
          appleMapsUrl={appleMapsUrl}
          onChangeUrls={({ osmUrl: o, googleMapsUrl: g, appleMapsUrl: a }) => {
            setOsmUrl(o);
            setGoogleMapsUrl(g);
            setAppleMapsUrl(a);
          }}
        />
      </section>

      {/* Section 4: Image Manager */}
      <section className="admin-section">
        <h3>4. Images</h3>
        <ImageUploader
          isNew={isNew}
          images={images}
          queuedImages={queuedImages}
          uploading={uploading}
          onUploadNow={handleUploadNow}
          onReorderExisting={handleReorderExisting}
          onDeleteExisting={handleDeleteExisting}
          onQueueAdd={items => setQueuedImages(prev => [...prev, ...items])}
          onQueueRemove={id => {
            setQueuedImages(prev => {
              const target = prev.find(i => i.id === id);
              if (target) URL.revokeObjectURL(target.previewUrl);
              return prev.filter(i => i.id !== id);
            });
          }}
          onQueueMove={(idx, dir) => {
            setQueuedImages(prev => {
              const targetIdx = idx + dir;
              if (targetIdx < 0 || targetIdx >= prev.length) return prev;
              const next = [...prev];
              const [moved] = next.splice(idx, 1);
              next.splice(targetIdx, 0, moved);
              return next;
            });
          }}
        />
      </section>

      {/* Footer Actions */}
      <div className="admin-editor-footer">
        <button type="submit" className="admin-btn admin-btn-primary" disabled={saving || uploading}>
          {saving ? 'Saving…' : isNew ? 'Create POI' : 'Save Changes'}
        </button>

        {!isNew && (
          <button
            type="button"
            className="admin-btn admin-btn-danger"
            onClick={handleDeletePOI}
            disabled={deleting || saving}
          >
            {deleting ? 'Deleting…' : 'Delete POI'}
          </button>
        )}
      </div>
    </form>
  );
}
