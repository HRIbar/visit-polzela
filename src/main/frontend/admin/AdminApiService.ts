import { Language } from '../types/POI';

export interface AdminTranslation {
  displayName: string;
  description: string;
}

export interface AdminImage {
  id: number;
  imagePath: string;
  sortOrder: number;
  storedInDb: boolean;
}

export interface AdminPOI {
  key: string;
  shortDescription: string;
  displayOrder: number;
  osmUrl: string;
  googleMapsUrl: string;
  appleMapsUrl: string;
  updatedAt?: string;
  translations: Partial<Record<Language, AdminTranslation>>;
  images: AdminImage[];
}

export interface AdminPOIWritePayload {
  key?: string;
  shortDescription: string;
  displayOrder?: number;
  osmUrl: string;
  googleMapsUrl: string;
  appleMapsUrl: string;
  translations: Partial<Record<Language, AdminTranslation>>;
}

export class AdminUnauthorizedError extends Error {
  constructor(message = 'Session expired. Please log in again.') {
    super(message);
    this.name = 'AdminUnauthorizedError';
  }
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (data && typeof data.error === 'string') {
      return data.error;
    }
  } catch {
    // ignore non-JSON body
  }
  return `Request failed (HTTP ${res.status})`;
}

async function adminFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: {
      'X-Requested-With': 'XMLHttpRequest',
      ...(init.headers || {}),
    },
  });

  if (res.status === 401 && !url.endsWith('/api/admin/auth/login') && !url.endsWith('/api/admin/auth/me')) {
    throw new AdminUnauthorizedError();
  }

  return res;
}

export const AdminApiService = {
  async checkAuth(): Promise<boolean> {
    try {
      const res = await adminFetch('/api/admin/auth/me', { cache: 'no-store' });
      return res.ok;
    } catch {
      return false;
    }
  },

  async login(password: string): Promise<void> {
    const res = await adminFetch('/api/admin/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
  },

  async logout(): Promise<void> {
    await adminFetch('/api/admin/auth/logout', { method: 'POST' });
  },

  async listPOIs(): Promise<AdminPOI[]> {
    const res = await adminFetch('/api/admin/pois', { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json();
  },

  async getPOI(key: string): Promise<AdminPOI> {
    const res = await adminFetch(`/api/admin/pois/${encodeURIComponent(key)}`, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json();
  },

  async createPOI(payload: AdminPOIWritePayload): Promise<AdminPOI> {
    const res = await adminFetch('/api/admin/pois', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json();
  },

  async updatePOI(key: string, payload: AdminPOIWritePayload): Promise<AdminPOI> {
    const res = await adminFetch(`/api/admin/pois/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json();
  },

  async deletePOI(key: string): Promise<void> {
    const res = await adminFetch(`/api/admin/pois/${encodeURIComponent(key)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
  },

  async reorderPOIs(orderedKeys: string[]): Promise<void> {
    const res = await adminFetch('/api/admin/pois/reorder', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedKeys }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
  },

  async uploadImages(key: string, files: File[], asCover = false): Promise<AdminImage[]> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }
    const query = asCover ? '?asCover=true' : '';
    const res = await adminFetch(`/api/admin/pois/${encodeURIComponent(key)}/images${query}`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json();
  },

  async reorderImages(key: string, orderedImageIds: number[]): Promise<AdminImage[]> {
    const res = await adminFetch(`/api/admin/pois/${encodeURIComponent(key)}/images/reorder`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedImageIds }),
    });
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json();
  },

  async deleteImage(key: string, imageId: number): Promise<AdminImage[]> {
    const res = await adminFetch(
      `/api/admin/pois/${encodeURIComponent(key)}/images/${imageId}`,
      { method: 'DELETE' }
    );
    if (!res.ok) {
      throw new Error(await parseErrorMessage(res));
    }
    return res.json();
  },
};
