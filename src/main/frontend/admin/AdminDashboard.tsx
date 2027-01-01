import React, { useEffect, useMemo, useState } from 'react';
import { Language } from '../types/POI';
import { AdminApiService, AdminImage, AdminPOI } from './AdminApiService';
import POIEditorForm from './POIEditorForm';

const LANGS: Language[] = ['EN', 'SL', 'DE', 'NL'];

interface AdminDashboardProps {
  onUnauthorized: () => void;
}

export default function AdminDashboard({ onUnauthorized }: AdminDashboardProps) {
  const [pois, setPois] = useState<AdminPOI[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | '__new__' | null>(null);
  const [orderDirty, setOrderDirty] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast(prev => (prev?.message === message ? null : prev));
    }, 3500);
  };

  const fetchPOIs = async () => {
    setLoading(true);
    try {
      const list = await AdminApiService.listPOIs();
      setPois(list);
      setOrderDirty(false);
    } catch (err: any) {
      if (err?.name === 'AdminUnauthorizedError') {
        onUnauthorized();
        return;
      }
      showToast(err?.message || 'Failed to load POIs', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPOIs();
  }, []);

  const filteredPois = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return pois;
    return pois.filter(p => {
      const title = (p.translations.EN?.displayName || '').toLowerCase();
      return title.includes(q) || p.key.toLowerCase().includes(q);
    });
  }, [pois, search]);

  const selectedPoi = useMemo(() => {
    if (!selectedKey || selectedKey === '__new__') return null;
    return pois.find(p => p.key === selectedKey) || null;
  }, [pois, selectedKey]);

  const movePoi = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= pois.length) return;
    const next = [...pois];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setPois(next);
    setOrderDirty(true);
  };

  const handleSaveOrder = async () => {
    setSavingOrder(true);
    try {
      await AdminApiService.reorderPOIs(pois.map(p => p.key));
      setOrderDirty(false);
      showToast('POI display order saved', 'success');
    } catch (err: any) {
      if (err?.name === 'AdminUnauthorizedError') {
        onUnauthorized();
        return;
      }
      showToast(err?.message || 'Failed to save order', 'error');
    } finally {
      setSavingOrder(false);
    }
  };

  const handleSaved = (saved: AdminPOI, wasNew: boolean) => {
    setPois(prev => {
      if (wasNew) {
        return [...prev, saved];
      }
      return prev.map(p => (p.key === saved.key ? saved : p));
    });
    setSelectedKey(saved.key);
  };

  const handleDeleted = (deletedKey: string) => {
    setPois(prev => prev.filter(p => p.key !== deletedKey));
    setSelectedKey(null);
  };

  const handleImagesChanged = (key: string, images: AdminImage[]) => {
    setPois(prev => prev.map(p => (p.key === key ? { ...p, images } : p)));
  };

  return (
    <div className="admin-dashboard">
      {toast && (
        <div className={`admin-toast admin-toast-${toast.type}`}>
          {toast.message}
        </div>
      )}

      {/* Left panel: POI list */}
      <aside className="admin-sidebar">
        <div className="admin-sidebar-top">
          <button
            type="button"
            className="admin-btn admin-btn-primary admin-btn-full"
            onClick={() => setSelectedKey('__new__')}
          >
            + New POI
          </button>

          <input
            type="text"
            className="admin-input"
            placeholder="Filter by title or key…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />

          {orderDirty && (
            <button
              type="button"
              className="admin-btn admin-btn-accent admin-btn-full"
              onClick={handleSaveOrder}
              disabled={savingOrder}
            >
              {savingOrder ? 'Saving order…' : 'Save New Order'}
            </button>
          )}
        </div>

        {loading ? (
          <div className="admin-muted" style={{ padding: 16 }}>Loading POIs…</div>
        ) : (
          <div className="admin-poi-list">
            {filteredPois.map(poi => {
              const actualIndex = pois.findIndex(p => p.key === poi.key);
              const cover = poi.images[0]?.imagePath || '/images/placeholder.png';
              const isSelected = selectedKey === poi.key;
              return (
                <div
                  key={poi.key}
                  className={`admin-poi-item ${isSelected ? 'selected' : ''}`}
                  onClick={() => setSelectedKey(poi.key)}
                >
                  <img src={cover} alt="" className="admin-poi-thumb" />
                  <div className="admin-poi-meta">
                    <div className="admin-poi-name">
                      {poi.translations.EN?.displayName || poi.key}
                    </div>
                    <div className="admin-poi-slug">{poi.key}</div>
                    <div className="admin-poi-badges">
                      {LANGS.map(l => {
                        const has = Boolean(poi.translations[l]?.displayName?.trim());
                        return (
                          <span key={l} className={`admin-lang-pill ${has ? 'populated' : ''}`}>
                            {l}
                          </span>
                        );
                      })}
                      <span className="admin-img-count">📷 {poi.images.length}</span>
                    </div>
                  </div>
                  {!search.trim() && (
                    <div className="admin-reorder-btns" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        className="admin-btn-xs"
                        disabled={actualIndex === 0}
                        onClick={() => movePoi(actualIndex, -1)}
                        title="Move up"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="admin-btn-xs"
                        disabled={actualIndex === pois.length - 1}
                        onClick={() => movePoi(actualIndex, 1)}
                        title="Move down"
                      >
                        ↓
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
            {filteredPois.length === 0 && (
              <div className="admin-muted" style={{ padding: 16 }}>No POIs match your filter.</div>
            )}
          </div>
        )}
      </aside>

      {/* Right panel: Editor or empty state */}
      <main className="admin-main">
        {selectedKey === '__new__' || selectedPoi ? (
          <POIEditorForm
            poi={selectedKey === '__new__' ? null : selectedPoi}
            onSaved={handleSaved}
            onDeleted={handleDeleted}
            onImagesChanged={handleImagesChanged}
            onUnauthorized={onUnauthorized}
            onToast={showToast}
          />
        ) : (
          <div className="admin-empty-state">
            <h3>Select a Point of Interest</h3>
            <p className="admin-muted">
              Choose a POI from the list on the left to edit its multilingual content, map location, and images — or click <strong>+ New POI</strong> to add one.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}
