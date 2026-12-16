// Separate from the offline visit outbox. This entire database is disposable.
export type DiskCell = { key: string; saved: number; payload: string };
export interface CellStorage {
  read(keys: string[]): Promise<unknown[]>;
  write(rows: DiskCell[]): Promise<void>;
}
const LIMIT = 384;
const MAX_AGE = 24 * 60 * 60_000;

function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => T): Promise<T> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("zerogrid-parcel-cells", 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore("cells", { keyPath: "key" }).createIndex("saved", "saved");
    };
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error("Storage busy"));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("cells", mode);
        tx.onabort = () => reject(tx.error);
        const result = run(tx.objectStore("cells"));
        tx.oncomplete = () => resolve(result);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

export const parcelStorage: CellStorage = {
  async read(keys) {
    const rows = await transaction("readonly", (store) => keys.map((key) => store.get(key)));
    return rows.map((row) => row.result);
  },
  async write(rows) {
    if (!rows.length) return;
    await transaction("readwrite", (store) => {
      for (const row of rows) store.put(row);
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - LIMIT;
        const oldest = store.index("saved").openKeyCursor();
        oldest.onsuccess = () => {
          const item = oldest.result;
          if (!item || (excess <= 0 && Number(item.key) > Date.now() - MAX_AGE)) return;
          store.delete(item.primaryKey);
          excess--;
          item.continue();
        };
      };
    });
  },
};

export function validDiskCell(value: unknown, key: string): value is DiskCell {
  const row = value as DiskCell | undefined;
  return (
    row?.key === key &&
    typeof row.payload === "string" &&
    row.payload.length <= 96_000 &&
    row.saved <= Date.now() &&
    Date.now() - row.saved < MAX_AGE
  );
}
