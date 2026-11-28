import type { Assessment, CalendarEvent, Course, TuitionFee, UserProfile } from '../types.ts';

const DB_NAME = 'scholarledger_supabase_cache_v1';
const DB_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const OUTBOX_STORE = 'outbox';

export interface CachedSnapshot {
  uid: string;
  profile: UserProfile | null;
  courses: Course[];
  assessments: Assessment[];
  events: CalendarEvent[];
  tuition: TuitionFee[];
  updatedAt: number;
}

export type OutboxTable = 'profiles' | 'courses' | 'assessments' | 'calendar_events' | 'tuition_fees';

export interface OutboxMutation {
  id?: number;
  uid: string;
  table: OutboxTable;
  op: 'upsert' | 'delete';
  recordId: string;
  payload?: Record<string, unknown>;
  createdAt: number;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'uid' });
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, { keyPath: 'id', autoIncrement: true });
        store.createIndex('by_uid', 'uid', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function readCachedSnapshot(uid: string): Promise<CachedSnapshot | null> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
      const req = tx.objectStore(SNAPSHOT_STORE).get(uid);
      req.onsuccess = () => resolve((req.result as CachedSnapshot | undefined) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function writeCachedSnapshot(snapshot: CachedSnapshot): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
      tx.objectStore(SNAPSHOT_STORE).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IndexedDB quota errors gracefully
  }
}

export async function enqueueOutboxMutation(mutation: Omit<OutboxMutation, 'id' | 'createdAt'>): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readwrite');
      tx.objectStore(OUTBOX_STORE).add({
        ...mutation,
        createdAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors
  }
}

export async function listOutboxMutations(uid: string): Promise<OutboxMutation[]> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readonly');
      const index = tx.objectStore(OUTBOX_STORE).index('by_uid');
      const req = index.getAll(uid);
      req.onsuccess = () => {
        const items = (req.result as OutboxMutation[]) || [];
        items.sort((a, b) => (a.id || 0) - (b.id || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeOutboxMutation(id: number): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readwrite');
      tx.objectStore(OUTBOX_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors
  }
}
