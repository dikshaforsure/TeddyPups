import { describe, expect, it } from 'vitest';
import { LruCache } from './lru.js';

describe('LruCache', () => {
  it('drops the least recently used entry first', () => {
    const cache = new LruCache(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');
    cache.set('c', 3);
    expect([cache.get('a'), cache.get('b'), cache.get('c')]).toEqual([1, undefined, 3]);
    expect(cache.size).toBe(2);
  });

  it('replaces a value without growing', () => {
    const cache = new LruCache(2);
    cache.set('a', 1);
    cache.set('a', 2);
    expect(cache.get('a')).toBe(2);
    expect(cache.size).toBe(1);
  });

  it('keeps an entry whose value is undefined', () => {
    const cache = new LruCache(1);
    cache.set('a', undefined);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.size).toBe(1);
  });

  it.each([0, -1, 1.5, '2', undefined])('refuses the limit %s', (limit) => {
    expect(() => new LruCache(limit)).toThrow(RangeError);
  });
});
