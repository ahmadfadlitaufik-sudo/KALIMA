/** Semua data Kalima di browser memakai kunci berawalan ini. */
const KALIMA_KEY_PREFIX = 'kalima';

/** Hapus salinan data usaha dari perangkat (dipakai saat keluar), tanpa menyentuh data aplikasi lain. */
export const clearLocalBusinessData = (storage: Storage): void => {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key?.startsWith(KALIMA_KEY_PREFIX)) {
      keys.push(key);
    }
  }
  keys.forEach((key) => storage.removeItem(key));
};
