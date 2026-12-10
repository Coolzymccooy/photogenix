/** Exported galleries and the responses clients sent back, kept in this device's IndexedDB. */
import type { MarkPlan } from './apply';
import type { ClientResponse, GalleryRecord } from './response';

/** What applying a response's favourites did, so one undo can reverse it, after a reload too. */
export type AppliedMark = ({ readonly kind: 'mark'; readonly plan: MarkPlan } | { readonly kind: 'album'; readonly albumId: string; readonly itemIds: readonly string[] }) & {
  /** The favourites it used: a client's later file may differ. */
  readonly favourites: readonly string[];
};

export interface StoredResponse {
  /** `<gallery id>:<response id>`: a client's later file replaces their earlier one. */
  readonly id: string;
  readonly response: ClientResponse;
  readonly importedAt: number;
  readonly applied?: AppliedMark;
}

const DB = 'photogenix_deliver_v1';
type StoreName = 'galleries' | 'responses';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('galleries', { keyPath: 'id' });
      req.result.createObjectStore('responses', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('DELIVER_IDB_OPEN_FAILED'));
  });
}

async function write(store: StoreName, change: (s: IDBObjectStore) => void): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('DELIVER_IDB_WRITE_FAILED'));
      tx.onabort = () => reject(tx.error ?? new Error('DELIVER_IDB_WRITE_FAILED'));
      change(tx.objectStore(store));
    });
  } finally {
    db.close();
  }
}

export const putGallery = (g: GalleryRecord): Promise<void> => write('galleries', (s) => void s.put(g));
export const putResponse = (r: StoredResponse): Promise<void> => write('responses', (s) => void s.put(r));
export const deleteResponse = (id: string): Promise<void> => write('responses', (s) => void s.delete(id));

export async function loadDeliver(): Promise<{ galleries: readonly GalleryRecord[]; responses: readonly StoredResponse[] }> {
  const db = await openDb();
  try {
    const all = <T>(store: StoreName) =>
      new Promise<T[]>((resolve, reject) => {
        const req = db.transaction(store, 'readonly').objectStore(store).getAll();
        req.onsuccess = () => resolve(req.result as T[]);
        req.onerror = () => reject(req.error ?? new Error('DELIVER_IDB_READ_FAILED'));
      });
    const [galleries, responses] = await Promise.all([all<GalleryRecord>('galleries'), all<StoredResponse>('responses')]);
    return { galleries, responses };
  } finally {
    db.close();
  }
}
