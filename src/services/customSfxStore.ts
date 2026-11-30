/**
 * 复盘音效「自定义」音频的本地存储（**按评级分文件**）。
 *
 * 纯本地：文件只写进 IndexedDB，不经过任何网络请求、不上传服务器。
 * 库里每个评级一条记录（键 = 评级 ID），导入即覆盖该评级、删除只清那一条。
 *
 * 失败语义沿用 `idb.ts` 的约定，在这里转成**可判断的结果**交给界面：
 *   - 体积超限 / 读不出数据 → 不写入存储，界面给一句提示；
 *   - 写入失败（配额满、隐私模式）→ 同样不落盘，播放自动回落全局预设。
 *
 * 内存里始终留一份记录快照（`records`）：
 *   - 界面用它渲染「已配置 X / 9」与文件名，变更时整体替换并通知订阅者；
 *   - 播放模块用它同步判断某个评级有没有自定义音频，不必每 800ms 读一次库。
 * 每次写入 / 删除都会把该评级的 `version` +1，播放模块据此让解码缓存失效。
 */

import type { ReviewGrade } from './reviewEngine';
import { GRADE_ORDER } from './reviewEngine';
import { idbDelete, idbGet, idbSet, isIdbSupported, type IdbStoreConfig } from './idb';

const CONFIG: IdbStoreConfig = { dbName: 'brawl.draft.customSfx', storeName: 'files', version: 1 };

/** 旧版单文件模型的固定键：读到就顺手清掉，不再参与任何逻辑 */
const LEGACY_KEY = 'custom';

/** 单文件上限 5MB：超出直接拒绝，不写进存储 */
export const CUSTOM_SFX_MAX_BYTES = 5 * 1024 * 1024;

/** 评级 ID（与复盘评级一一对应，同时是库里的键） */
export type RatingId = ReviewGrade;

/** 可单独配置音频的评级，顺序即设置页列表顺序 */
export const CUSTOM_SFX_RATINGS: readonly RatingId[] = GRADE_ORDER;

export interface CustomSfxRecord {
  ratingId: RatingId;
  /** 原始文件名，设置页直接展示（过长由界面截断） */
  fileName: string;
  /** 文件 MIME（部分来源为空字符串，播放时按音频兜底） */
  mime: string;
  /** 原始音频数据，播放时解码成 AudioBuffer */
  data: ArrayBuffer;
  savedAt: string;
}

/** 导入失败的原因：界面据此挑一句提示，不暴露内部细节 */
export type CustomSfxSaveFailure = 'too-large' | 'unreadable' | 'storage';

export type CustomSfxSaveResult =
  | { ok: true; record: CustomSfxRecord }
  | { ok: false; reason: CustomSfxSaveFailure };

/* ------------------------------------------------------------------ *
 * 内存快照与订阅
 * ------------------------------------------------------------------ */

/** 记录快照：只在写入 / 删除 / 清空时整体替换，保证引用稳定可供 React 订阅 */
let records: ReadonlyMap<RatingId, CustomSfxRecord> = new Map();
let loaded = false;
let loading: Promise<void> | null = null;
/** 每个评级各自的失效计数：导入 / 删除 / 清空都会 +1 */
const versions = new Map<RatingId, number>();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function bumpVersion(ratingId: RatingId): void {
  versions.set(ratingId, (versions.get(ratingId) ?? 0) + 1);
}

/** 订阅记录变化（配合 `useSyncExternalStore`） */
export function subscribeCustomSfx(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 当前记录快照（界面渲染用；播放模块只关心「有没有」） */
export function customSfxRecords(): ReadonlyMap<RatingId, CustomSfxRecord> {
  return records;
}

/** 已配置的评级数量（0~9） */
export function customSfxCount(): number {
  return records.size;
}

/** 某个评级的自定义音频；没配置返回 null */
export function customSfxRecordOf(ratingId: RatingId): CustomSfxRecord | null {
  return records.get(ratingId) ?? null;
}

/** 记录是否已从库里读过（false 时播放模块不做「没配置」的判断） */
export function isCustomSfxLoaded(): boolean {
  return loaded;
}

/** 某个评级的失效计数：播放模块用它判断解码缓存还能不能用 */
export function customSfxVersion(ratingId: RatingId): number {
  return versions.get(ratingId) ?? 0;
}

/* ------------------------------------------------------------------ *
 * 读库
 * ------------------------------------------------------------------ */

/**
 * 读文件字节。
 *
 * `File.arrayBuffer()` 在老 WebView 上可能缺失，缺了就退回 FileReader——
 * 两条路径都拿 ArrayBuffer，后续存储与解码只认这一种形态。
 */
function readFileBytes(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer();
  return new Promise<ArrayBuffer>((resolve, reject) => {
    try {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result instanceof ArrayBuffer) resolve(reader.result);
        else reject(new Error('unreadable'));
      };
      reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
      reader.readAsArrayBuffer(file);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('unreadable'));
    }
  });
}

/** 单条记录是否可用（数据损坏 / 半截写入一律当作没配置） */
function isValidRecord(value: CustomSfxRecord | null): value is CustomSfxRecord {
  if (!value) return false;
  if (typeof value.fileName !== 'string' || !value.fileName) return false;
  return value.data instanceof ArrayBuffer && value.data.byteLength > 0;
}

/** 逐评级读库：单个评级读失败不影响其余 */
async function readAllRecords(): Promise<Map<RatingId, CustomSfxRecord>> {
  const out = new Map<RatingId, CustomSfxRecord>();
  if (!isIdbSupported()) return out;
  await Promise.all(
    CUSTOM_SFX_RATINGS.map(async (ratingId) => {
      try {
        const record = await idbGet<CustomSfxRecord>(CONFIG, ratingId);
        if (isValidRecord(record)) out.set(ratingId, { ...record, ratingId });
      } catch {
        /* 单条读取失败：当作未配置 */
      }
    }),
  );
  return out;
}

/** 清掉旧版单文件模型的残留记录（一次性，失败无妨） */
function dropLegacyRecord(): void {
  if (!isIdbSupported()) return;
  void idbGet<CustomSfxRecord>(CONFIG, LEGACY_KEY)
    .then((legacy) => (legacy ? idbDelete(CONFIG, LEGACY_KEY) : undefined))
    .catch(() => undefined);
}

/**
 * 确保记录已读进内存（只读一次，之后全走快照）。
 * 写入 / 删除前都会先 await 它，避免「读到一半又被写」的竞争。
 */
export function ensureCustomSfxLoaded(): Promise<void> {
  if (loaded) return Promise.resolve();
  if (loading) return loading;
  loading = readAllRecords()
    .then((map) => {
      records = map;
      loaded = true;
      loading = null;
      dropLegacyRecord();
      emit();
    })
    .catch(() => {
      // 环境不支持 / 打开超时：当作全部未配置，本会话不再重试
      loaded = true;
      loading = null;
    });
  return loading;
}

/* ------------------------------------------------------------------ *
 * 写 / 删
 * ------------------------------------------------------------------ */

/** 写入用户为某个评级选中的音频文件（超过 5MB 直接拒绝） */
export async function saveCustomSfx(
  ratingId: RatingId,
  file: File,
): Promise<CustomSfxSaveResult> {
  if (file.size > CUSTOM_SFX_MAX_BYTES) return { ok: false, reason: 'too-large' };

  let data: ArrayBuffer;
  try {
    data = await readFileBytes(file);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  // 有些来源（云盘 / 相册代理）报的 size 不可靠，以真实字节数为准再判一次
  if (data.byteLength === 0) return { ok: false, reason: 'unreadable' };
  if (data.byteLength > CUSTOM_SFX_MAX_BYTES) return { ok: false, reason: 'too-large' };

  const record: CustomSfxRecord = {
    ratingId,
    fileName: file.name || 'audio',
    mime: file.type || '',
    data,
    savedAt: new Date().toISOString(),
  };

  await ensureCustomSfxLoaded();
  try {
    await idbSet(CONFIG, ratingId, record);
  } catch {
    return { ok: false, reason: 'storage' };
  }

  const next = new Map(records);
  next.set(ratingId, record);
  records = next;
  bumpVersion(ratingId);
  emit();
  return { ok: true, record };
}

/** 删除某个评级的自定义音频：先失效缓存，再清库（清库失败也不影响界面回落） */
export async function deleteCustomSfx(ratingId: RatingId): Promise<void> {
  await ensureCustomSfxLoaded();
  bumpVersion(ratingId);
  if (records.has(ratingId)) {
    const next = new Map(records);
    next.delete(ratingId);
    records = next;
    emit();
  }
  if (!isIdbSupported()) return;
  try {
    await idbDelete(CONFIG, ratingId);
  } catch {
    /* 配额 / 隐私模式：删不掉也不阻断，播放已回落全局预设 */
  }
}

/** 清空全部评级的自定义音频（界面「清空全部」） */
export async function clearCustomSfx(): Promise<void> {
  await ensureCustomSfxLoaded();
  const ids = [...records.keys()];
  for (const ratingId of CUSTOM_SFX_RATINGS) bumpVersion(ratingId);
  if (ids.length > 0) {
    records = new Map();
    emit();
  }
  if (!isIdbSupported()) return;
  await Promise.all(
    ids.map((ratingId) =>
      idbDelete(CONFIG, ratingId).catch(() => {
        /* 同上：单条删不掉不影响其余 */
      }),
    ),
  );
}
