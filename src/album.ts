/** A photo that the player took. */
export interface Photo {
  id: number;
  /** When, as milliseconds. */
  taken: number;
  /** Such as "Ginza, Tokyo", and what was on the clock there. */
  where: string;
  clock: string;
  picture: Blob;
}

/** Photos stay in the browser, on the player's own device. */
class Album {
  private opened?: Promise<IDBDatabase>;

  private open(): Promise<IDBDatabase> {
    return (this.opened ??= new Promise((done, failed) => {
      const asked = indexedDB.open("xplore-album", 1);
      asked.onupgradeneeded = () => asked.result.createObjectStore("photos", { keyPath: "id", autoIncrement: true });
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => failed(asked.error);
    }));
  }
  private async ask<T>(mode: IDBTransactionMode, what: (photos: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const base = await this.open();
    return new Promise((done, failed) => {
      const asked = what(base.transaction("photos", mode).objectStore("photos"));
      asked.onsuccess = () => done(asked.result);
      asked.onerror = () => failed(asked.error);
    });
  }

  /** All photos, with the last one first. */
  async all(): Promise<Photo[]> {
    return (await this.ask<Photo[]>("readonly", (photos) => photos.getAll())).reverse();
  }
  async add(photo: Omit<Photo, "id">): Promise<void> {
    await this.ask("readwrite", (photos) => photos.add(photo));
  }
  async remove(id: number): Promise<void> {
    await this.ask("readwrite", (photos) => photos.delete(id));
  }
}
export const album = new Album();
