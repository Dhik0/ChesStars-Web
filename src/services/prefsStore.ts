/**
 * 「BP 与复盘设置」里的界面偏好。
 *
 * 与 themeStore 同一套约定：读写走纯函数 + 注入 storage，单测不需要 jsdom。
 * 偏好只影响展示层，不碰算分引擎与对局数据。
 * 旧存储里残留的进阶开关键不再读取，会被直接忽略。
 */

export const PREFS_HIDE_BLOCKED_KEY = 'brawl.draft.prefs.hideBlocked';
/** 屏蔽名单与 utils/blockedBrawlers 共用同一个键和同一份数据（正整数 ID 数组） */
export const PREFS_BLOCKED_BRAWLERS_KEY = 'brawl.draft.blockedBrawlers';
/** 复盘音效音量（0~100 整数），播放时与预设自身的归一化系数相乘 */
export const PREFS_SFX_VOLUME_KEY = 'brawl.draft.prefs.sfxVolume';

export const SFX_VOLUME_MIN = 0;
export const SFX_VOLUME_MAX = 100;
export const SFX_VOLUME_STEP = 5;
export const DEFAULT_SFX_VOLUME = SFX_VOLUME_MAX;

export interface DisplayPrefs {
  /** 己方选人阶段，推荐栏是否跳过个人屏蔽名单（默认开 = 保持原行为） */
  hideBlocked: boolean;
}

export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  hideBlocked: true,
};

export interface PrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 只认 'true' / 'false'，脏值一律回落默认，避免 Boolean('false') 陷阱 */
function readBool(raw: string | null, fallback: boolean): boolean {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return fallback;
}

/** 读不到存储（隐私模式 / node 单测）时全部按默认 */
export function readDisplayPrefs(storage: PrefsStorage | null): DisplayPrefs {
  if (!storage) return { ...DEFAULT_DISPLAY_PREFS };
  return {
    hideBlocked: readBool(storage.getItem(PREFS_HIDE_BLOCKED_KEY), DEFAULT_DISPLAY_PREFS.hideBlocked),
  };
}

export function writeDisplayPrefs(storage: PrefsStorage | null, prefs: DisplayPrefs): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_HIDE_BLOCKED_KEY, String(prefs.hideBlocked));
  } catch {
    /* 写失败只影响「下次启动还记得」，本次会话照常生效 */
  }
}

/* ------------------------------------------------------------------ *
 * 战绩数值录入精度（大致「万」/ 准确整数）
 * ------------------------------------------------------------------ */

/**
 * 大数值（伤害 / 治疗 / 承伤 / 金库伤害）的录入精度。
 *
 * `false` = 大致：输入框按「万」显示与录入（`11.5` 即 `115000`），手机上敲得快；
 * `true`  = 准确：直接录完整整数（`115420`），从战绩面板照抄不换算。
 *
 * 这只是**显示层**偏好：对局数据里存的永远是原始整数，两种模式共用同一份数据。
 */
export const PREFS_EXACT_STAT_MODE_KEY = 'brawl.draft.prefs.exactStatMode';
export const DEFAULT_EXACT_STAT_MODE = false;

/** 读取数值精度偏好；没存过 / 存储不可用 / 脏值一律回落「大致」 */
export function readExactStatMode(storage: PrefsStorage | null): boolean {
  if (!storage) return DEFAULT_EXACT_STAT_MODE;
  try {
    return readBool(storage.getItem(PREFS_EXACT_STAT_MODE_KEY), DEFAULT_EXACT_STAT_MODE);
  } catch {
    return DEFAULT_EXACT_STAT_MODE;
  }
}

/** 写入数值精度偏好；写失败只影响下次启动，本次会话照常生效 */
export function writeExactStatMode(storage: PrefsStorage | null, exact: boolean): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_EXACT_STAT_MODE_KEY, String(exact));
  } catch {
    /* 隐私模式 / 配额满：忽略 */
  }
}

/** 与 utils/blockedBrawlers 的 sanitize 同规则：只留正整数 ID、去重、保序 */
function sanitizeBlockedIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: number[] = [];
  for (const value of raw) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/** 读取屏蔽名单；JSON 损坏 / 存储不可用时返回空数组 */
export function readBlockedIds(storage: PrefsStorage | null): number[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(PREFS_BLOCKED_BRAWLERS_KEY);
    if (!raw) return [];
    return sanitizeBlockedIds(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

/** 批量写入屏蔽名单（设置页的批量屏蔽入口用） */
export function writeBlockedIds(storage: PrefsStorage | null, ids: number[]): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_BLOCKED_BRAWLERS_KEY, JSON.stringify(sanitizeBlockedIds(ids)));
  } catch {
    /* 写失败只影响下次启动，本次会话的内存状态仍然有效 */
  }
}

/** 清空屏蔽名单 */
export function clearBlockedIds(storage: PrefsStorage | null): void {
  writeBlockedIds(storage, []);
}

/**
 * 音量钳制到 0~100 的整数。
 *
 * 滑块只产出整数档，但存储可能被旧版本 / 手改写脏，读和写各过一遍这里：
 * 非数字（含 NaN / Infinity）一律回落默认值，越界夹到边界，不做四舍五入以外的加工。
 */
export function clampSfxVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SFX_VOLUME;
  return Math.min(SFX_VOLUME_MAX, Math.max(SFX_VOLUME_MIN, Math.round(value)));
}

/** 读取音效音量；没存过 / 存储不可用 / 脏值一律回落 100 */
export function readSfxVolume(storage: PrefsStorage | null): number {
  if (!storage) return DEFAULT_SFX_VOLUME;
  try {
    const raw = storage.getItem(PREFS_SFX_VOLUME_KEY);
    if (raw === null || raw.trim() === '') return DEFAULT_SFX_VOLUME;
    return clampSfxVolume(Number(raw));
  } catch {
    return DEFAULT_SFX_VOLUME;
  }
}

/** 写入音效音量（已钳制）；写失败只影响下次启动，本次会话仍按内存值播放 */
export function writeSfxVolume(storage: PrefsStorage | null, volume: number): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_SFX_VOLUME_KEY, String(clampSfxVolume(volume)));
  } catch {
    /* 隐私模式 / 配额满：忽略 */
  }
}

/** 复盘逐个揭晓评级的间隔（秒，0.1 步进），音效与流光跟着同一拍 */
export const PREFS_REVEAL_INTERVAL_KEY = 'brawl.draft.prefs.revealInterval';

export const REVEAL_INTERVAL_MIN = 0.2;
export const REVEAL_INTERVAL_MAX = 2;
export const REVEAL_INTERVAL_STEP = 0.1;
export const DEFAULT_REVEAL_INTERVAL = 0.8;

/**
 * 间隔钳制到 0.2~2.0 秒，并对齐到 0.1 档。
 *
 * 滑块只产出 0.1 的整数倍，但浮点累加会攒出 0.7999999 这种尾数；
 * 存储也可能被旧版本 / 手改写脏，读和写各过一遍这里。
 */
export function clampRevealInterval(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_REVEAL_INTERVAL;
  const snapped = Math.round(value * 10) / 10;
  return Math.min(REVEAL_INTERVAL_MAX, Math.max(REVEAL_INTERVAL_MIN, snapped));
}

/** 读取揭晓间隔；没存过 / 存储不可用 / 脏值一律回落 0.8 秒 */
export function readRevealInterval(storage: PrefsStorage | null): number {
  if (!storage) return DEFAULT_REVEAL_INTERVAL;
  try {
    const raw = storage.getItem(PREFS_REVEAL_INTERVAL_KEY);
    if (raw === null || raw.trim() === '') return DEFAULT_REVEAL_INTERVAL;
    return clampRevealInterval(Number(raw));
  } catch {
    return DEFAULT_REVEAL_INTERVAL;
  }
}

/** 写入揭晓间隔（已钳制）；复盘弹窗每次打开现读，改完下一局即生效 */
export function writeRevealInterval(storage: PrefsStorage | null, seconds: number): void {
  if (!storage) return;
  try {
    storage.setItem(PREFS_REVEAL_INTERVAL_KEY, String(clampRevealInterval(seconds)));
  } catch {
    /* 隐私模式 / 配额满：忽略，本次会话仍按内存值揭晓 */
  }
}

export function browserPrefsStorage(): PrefsStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
