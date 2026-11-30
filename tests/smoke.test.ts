import { describe, it, expect } from 'vitest';

describe('smoke', () => {
  it('runs vitest with fake-indexeddb', () => {
    expect(typeof indexedDB).toBe('object');
    expect(typeof crypto.subtle).toBe('object');
  });
});

