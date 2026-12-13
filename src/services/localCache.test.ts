import { describe, expect, it } from 'vitest';
import { clearLocalBusinessData } from './localCache';

const memoryStorage = (entries: Record<string, string>): Storage => {
  const data = new Map(Object.entries(entries));
  return {
    get length() { return data.size; },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
    removeItem: (key: string) => { data.delete(key); },
    clear: () => data.clear(),
  };
};

describe('clearLocalBusinessData', () => {
  it('removes every Kalima key and keeps keys of other apps', () => {
    const storage = memoryStorage({ kalima_app_v1_orders: '[]', kalima_fixed_assets: '[]', 'other-app': 'x' });

    clearLocalBusinessData(storage);

    expect(storage.length).toBe(1);
    expect(storage.getItem('other-app')).toBe('x');
  });
});
