function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('ai-edit-studio', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}

export async function browserLoad(key: string): Promise<string | null> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('projects').objectStore('projects').get(key);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

let pending = Promise.resolve();
export function browserSave(key: string, value: string) {
  pending = pending.catch(() => undefined).then(async () => {
    const db = await database();
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('projects', 'readwrite');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.objectStore('projects').put(value, key);
      });
    } finally {
      db.close();
    }
  });
  return pending;
}
