import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DISPLAY_PREFS,
  PREFS_HIDE_BLOCKED_KEY,
  readDisplayPrefs,
  writeDisplayPrefs,
  type PrefsStorage,
} from './prefsStore';

/** 最小 storage 替身：单测跑在 node，不需要 jsdom */
function fakeStorage(initial: Record<string, string> = {}): PrefsStorage & {
  data: Map<string, string>;
} {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe('界面偏好读写', () => {
  it('没存过时保持原行为：隐藏已屏蔽英雄', () => {
    expect(readDisplayPrefs(null)).toEqual(DEFAULT_DISPLAY_PREFS);
    expect(readDisplayPrefs(fakeStorage())).toEqual({ hideBlocked: true });
  });

  it('写入后能原样读回', () => {
    const storage = fakeStorage();
    writeDisplayPrefs(storage, { hideBlocked: false });
    expect(storage.getItem(PREFS_HIDE_BLOCKED_KEY)).toBe('false');
    expect(readDisplayPrefs(storage)).toEqual({ hideBlocked: false });
  });

  it('脏值不会被 Boolean() 陷阱读成 true', () => {
    const storage = fakeStorage({ [PREFS_HIDE_BLOCKED_KEY]: 'false' });
    expect(readDisplayPrefs(storage)).toEqual({ hideBlocked: false });
  });
});
