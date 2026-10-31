import { MAX_FILE_BYTES, MAX_PAGES, type RescuePage } from "./recovery";
const DB_NAME = "thai-pdf-rescue-local";
const STORE = "session";
export type Session = {
  version: 1;
  name: string;
  bytes: ArrayBuffer;
  pages: RescuePage[];
  selected: number;
  savedAt: string;
};
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
/** Reject damaged/unsupported checkpoints without altering the persisted record. */
export function validateSession(value: unknown): Session {
  if (
    !isRecord(value) || value.version !== 1 || typeof value.name !== "string" ||
    !value.name.toLowerCase().endsWith(".pdf") ||
    !(value.bytes instanceof ArrayBuffer) || value.bytes.byteLength < 1 || value.bytes.byteLength > MAX_FILE_BYTES ||
    !Array.isArray(value.pages) || value.pages.length < 1 || value.pages.length > MAX_PAGES ||
    !isCount(value.selected) || value.selected >= value.pages.length ||
    typeof value.savedAt !== "string" || !Number.isFinite(Date.parse(value.savedAt)) ||
    !Array.from(value.pages).every((page: unknown, index) =>
      isRecord(page) && page.number === index + 1 &&
      typeof page.raw === "string" && typeof page.baseline === "string" && typeof page.text === "string" &&
      typeof page.kind === "string" && ["text", "repairable", "scan", "uncertain"].includes(page.kind) &&
      isCount(page.repaired) && isCount(page.unknown) &&
      (page.source === "text" || page.source === "ocr") &&
      (page.confidence === null || typeof page.confidence === "number" && Number.isFinite(page.confidence) && page.confidence >= 0 && page.confidence <= 100) &&
      Array.isArray(page.warnings) && Array.from(page.warnings).every(warning => typeof warning === "string"),
    )
  ) throw new Error("Checkpoint ไม่ถูกต้องหรือเป็นรุ่นที่ไม่รองรับ ข้อมูลเดิมไม่ถูกลบ");
  return value as Session;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function saveSession(session: Session): Promise<void> {
  validateSession(session);
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put(session, "latest");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export async function loadSession(): Promise<Session | null> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const request = db
        .transaction(STORE, "readonly")
        .objectStore(STORE)
        .get("latest");
      request.onsuccess = () => {
        try {
          resolve(request.result == null ? null : validateSession(request.result));
        } catch (error) {
          reject(error);
        }
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}
export async function clearSession(): Promise<void> {
  const db = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete("latest");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
