import { createDeviceKeys, type DeviceKeys } from "@/lib/e2ee/keys";

/** Where this browser keeps its own keys. The browser stores them without revealing the private halves. */
const DB = "ghostline-keys";
const STORE = "devices";
type Entry = { id: string; keys: DeviceKeys };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function inStore<T>(work: (store: IDBObjectStore, done: (value: T) => void) => void): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      let value: T;
      work(tx.objectStore(STORE), (v) => (value = v));
      // Only once it's really saved: keys the server knows about but we lost would be useless.
      tx.oncomplete = () => resolve(value);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** This device's keys, made the first time. Two tabs starting together end up with the same ones. */
export async function loadDeviceKeys(userId: string, deviceKey: string): Promise<DeviceKeys> {
  const id = `${userId}:${deviceKey}`;
  const found = await inStore<DeviceKeys | undefined>((store, done) => {
    store.get(id).onsuccess = (e) => done((e.target as IDBRequest<Entry | undefined>).result?.keys);
  });
  if (found) return found;
  const fresh = await createDeviceKeys();
  return inStore<DeviceKeys>((store, done) => {
    store.get(id).onsuccess = (e) => {
      const first = (e.target as IDBRequest<Entry | undefined>).result;
      if (!first) store.put({ id, keys: fresh } satisfies Entry);
      done(first?.keys ?? fresh);
    };
  });
}

/** On signing out: whoever uses this browser next has no business with them. */
export async function forgetDeviceKeys(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await inStore<void>((store) => void store.clear());
}
