/** Watermark logos, kept on this machine in IndexedDB; export recipes refer to them by id. */

const DB = 'photogenix_watermarks_v1';
const STORE = 'images';
/** Long edge a logo is stored at: inside the engine's 4096 px limit and sharp on a large print. */
const MAX_EDGE = 3000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Watermark store unavailable'));
  });
}

async function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error('Watermark store failed'));
    });
  } finally {
    db.close();
  }
}

/** Stores a logo file as PNG and returns its id. Throws when the file is not an image the browser can read. */
export async function saveWatermarkImage(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Not a readable image');
  });
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const png = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!png) throw new Error('Not a readable image');
  const id = crypto.randomUUID();
  await run('readwrite', (s) => s.put(png, id));
  return id;
}

export async function loadWatermarkImage(id: string): Promise<Blob | null> {
  const found = (await run('readonly', (s) => s.get(id))) as Blob | undefined;
  return found ?? null;
}

export async function deleteWatermarkImage(id: string): Promise<void> {
  await run('readwrite', (s) => s.delete(id));
}
