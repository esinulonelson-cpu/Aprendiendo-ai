// Lightweight IndexedDB cache for optional raster data URLs so localStorage
// and Supabase 1 MB course_data JSONB limits are never exceeded.

const DB_NAME = "aprendiendo_visuals_v1";
const STORE_NAME = "images";

function openVisualDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

const SAFE_RASTER_DATA_URL_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

export async function cacheRasterVisual(
  key: string,
  imageDataUrl: string
): Promise<void> {
  const cleanUrl = imageDataUrl.trim().replace(/[\r\n]+/g, "");
  if (!SAFE_RASTER_DATA_URL_RE.test(cleanUrl)) return;
  const db = await openVisualDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(cleanUrl, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore storage failures
  }
}

export async function loadCachedRasterVisual(
  key: string
): Promise<string | null> {
  const db = await openVisualDb();
  if (!db) return null;
  try {
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () =>
        resolve(
          typeof req.result === "string" && SAFE_RASTER_DATA_URL_RE.test(req.result)
            ? req.result
            : null
        );
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
