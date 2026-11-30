import { useCallback, useEffect, useState } from 'react';
import type { ReviewGrade } from './reviewEngine';
import { browserPrefsStorage, readSfxVolume } from './prefsStore';
import {
  customSfxRecordOf,
  customSfxVersion,
  customSfxRecords,
  ensureCustomSfxLoaded,
  isCustomSfxLoaded,
  type RatingId,
} from './customSfxStore';

/**
 * 复盘评级音效。
 *
 * 播放优先级（按评级分发）：
 *
 *   1. 该评级的**自定义音频**：用户导入的音频存在 IndexedDB（见 `customSfxStore`），
 *      解码结果按评级缓存在内存里，复盘连点时既不重读库也不重解码；
 *   2. 否则回落到当前选中的**全局音效预设**——预设本身只在 `!!`（妙手）出声，
 *      其余评级只用视觉弹出，否则六个人轮着响会把复盘变成噪音。
 *
 * 具体放哪一版声音由**内置音效预设注册表**决定（见 `REVIEW_SOUND_PRESETS`）：
 * 新增预设只需要往注册表追加一条（含素材基名与合成分支），设置菜单会自动多出一项。
 *
 * 静音开关、选中的预设与音效音量都持久化在 localStorage，静音对所有声音统一生效；
 * 音量（0~100）与预设自带的归一化系数 `gain` 相乘得到最终播放增益。
 */

export const SFX_MUTED_KEY = 'brawl.draft.sfxMuted';
export const SFX_SOUND_KEY = 'brawl.draft.sfxSound';

const SFX_MODULES = import.meta.glob('../assets/sfx/*.{mp3,ogg,wav}', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

/** 按基名取素材 URL（`brilliant.mp3` → 基名 `brilliant`）；没有该文件时返回 null */
function localSfxUrl(base: string): string | null {
  for (const [path, url] of Object.entries(SFX_MODULES)) {
    const name = path.slice(path.lastIndexOf('/') + 1).replace(/\.(mp3|ogg|wav)$/i, '');
    if (name === base) return url;
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * 静音开关（localStorage）
 * ------------------------------------------------------------------ */

export function isSfxMuted(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(SFX_MUTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSfxMuted(muted: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SFX_MUTED_KEY, muted ? '1' : '0');
  } catch {
    /* 隐私模式 / 配额满：只影响持久化 */
  }
}

/** 静音状态的 React 绑定：状态在进程内唯一来源，变更同步落盘 */
export function useSfxMuted(): { muted: boolean; toggle: () => void } {
  const [muted, setMuted] = useState(() => isSfxMuted());

  useEffect(() => {
    setSfxMuted(muted);
  }, [muted]);

  const toggle = useCallback(() => setMuted((prev) => !prev), []);

  return { muted, toggle };
}

/* ------------------------------------------------------------------ *
 * Web Audio 合成（每个预设一条合成分支）
 * ------------------------------------------------------------------ */

type AudioContextCtor = typeof AudioContext;

let audioCtx: AudioContext | null = null;

function contextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  // Safari / 老 WebView 只有 webkit 前缀版；两者都没有就返回 null（静默降级）
  const legacy = (globalThis as typeof globalThis & { webkitAudioContext?: AudioContextCtor })
    .webkitAudioContext;
  return (typeof AudioContext !== 'undefined' ? AudioContext : null) ?? legacy ?? null;
}

function ensureContext(): AudioContext | null {
  if (audioCtx) return audioCtx;
  const Ctor = contextCtor();
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    return audioCtx;
  } catch {
    return null;
  }
}

/**
 * 唤醒音频上下文。
 *
 * 浏览器要求 AudioContext 必须在用户手势里创建 / resume，所以「复盘」按钮的
 * onClick 里先调一次它；等卡片揭晓时，声音才不会被静默拦截。
 *
 * 顺带把当前选中的预设与已配置的自定义音频预解码进缓存：
 * 揭晓那一刻直接开播，不必等读库 + decode。
 */
export function unlockSfx(): void {
  const ctx = ensureContext();
  if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  warmPreset(presetById(readReviewSound()));
  warmCustomSfx(ctx);
}

interface ToneSpec {
  /** 起始频率（Hz） */
  freq: number;
  /** 相对本次播放起点的延迟（秒） */
  start: number;
  /** 时长（秒） */
  dur: number;
  type?: OscillatorType;
  /** 相对主音量的增益（0~1） */
  gain?: number;
}

/** 主音量：合成音整体偏轻，避免在手机扬声器上刺耳 */
const MASTER_GAIN = 0.16;

/**
 * 播一串合成音。
 *
 * `scale` 是本次播放的最终增益系数（`音量 × 预设归一化系数`，见 `playPreset`），
 * 乘在主音量上：素材响度差异由预设的 `gain` 拉平，用户音量再整体缩放。
 */
function playTones(ctx: AudioContext, tones: readonly ToneSpec[], scale = 1): void {
  const now = ctx.currentTime;
  for (const tone of tones) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    const t0 = now + tone.start;
    const t1 = t0 + tone.dur;

    osc.type = tone.type ?? 'sine';
    osc.frequency.setValueAtTime(tone.freq, t0);

    const peak = Math.max(0.0001, (tone.gain ?? 1) * MASTER_GAIN * scale);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(peak, t0 + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, t1);

    osc.connect(env);
    env.connect(ctx.destination);

    osc.start(t0);
    osc.stop(t1 + 0.02);
  }
}

/**
 * 「极限充能」的合成音：明亮清脆的上升大三和弦琶音（C-E-G-C）+ 两枚高频闪烁，
 * 做出「亮片」质感——这是没有 Fan Kit 素材时听到的那一版。
 */
const HYPERCHARGE_TONES: readonly ToneSpec[] = [
  { freq: 523.25, start: 0, dur: 0.16, type: 'triangle', gain: 0.55 },
  { freq: 659.25, start: 0.07, dur: 0.16, type: 'triangle', gain: 0.55 },
  { freq: 783.99, start: 0.14, dur: 0.18, type: 'triangle', gain: 0.6 },
  { freq: 1046.5, start: 0.21, dur: 0.26, type: 'triangle', gain: 0.65 },
  { freq: 2093, start: 0.3, dur: 0.09, type: 'sine', gain: 0.22 },
  { freq: 3136, start: 0.35, dur: 0.09, type: 'sine', gain: 0.16 },
];

function synthHypercharge(scale = 1): void {
  const ctx = ensureContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  try {
    playTones(ctx, HYPERCHARGE_TONES, scale);
  } catch {
    /* 音频不可用（老 WebView / 被策略禁用）：静默降级 */
  }
}

/* ------------------------------------------------------------------ *
 * 内置音效预设注册表
 * ------------------------------------------------------------------ */

export interface ReviewSoundPreset {
  /** 持久化与播放用的稳定 ID（写进 localStorage，改名会丢用户选择） */
  id: string;
  /** 设置页显示名的词条 key（三语词库） */
  labelKey: string;
  /**
   * 本地素材基名，按顺序取第一个存在的文件；全都没有就走 `synth`。
   * 新预设按 `<id>.mp3` 放进 `src/assets/sfx/` 即可被识别。
   */
  files: readonly string[];
  /**
   * 预设自带的归一化系数：拉平各素材本身的响度差。
   * 最终播放增益 = `(音效音量 / 100) × gain`，见 `playPreset`。
   */
  gain: number;
  /** 没有素材时的合成音分支；入参是本次播放的最终增益系数 */
  synth: (scale?: number) => void;
}

/**
 * 内置音效注册表 —— 唯一的预设来源。
 *
 * 新增音效只做两件事：往这个数组追加一条、写它的合成分支；
 * 设置菜单、持久化、试听与复盘播放都由这份列表驱动，UI 组件不需要改动。
 *
 * 「自定义」不在表里：它是按评级分别导入的本地音频（见 `customSfxStore`），
 * 播放时优先于这里的任何预设，不占预设菜单的位置，归一化系数固定按 1.0 算。
 */
export const REVIEW_SOUND_PRESETS = [
  {
    id: 'hypercharge',
    labelKey: 'settings.sfxPreset.hypercharge',
    // 素材沿用现有的 brilliant.mp3（即 Fan Kit 的 brawl_hypercharge_01），母带明显更响
    files: ['hypercharge', 'brilliant'],
    gain: 0.4,
    synth: synthHypercharge,
  },
  {
    id: 'pro-2025',
    labelKey: 'settings.sfxPreset.pro2025',
    files: ['pro-2025'],
    gain: 1,
    synth: synthHypercharge,
  },
  {
    id: 'pro-2026',
    labelKey: 'settings.sfxPreset.pro2026',
    files: ['pro-2026'],
    gain: 1,
    synth: synthHypercharge,
  },
] as const satisfies readonly ReviewSoundPreset[];

/** 预设 ID 的联合类型：由注册表自动推导，追加预设时无需手改 */
export type ReviewSoundId = (typeof REVIEW_SOUND_PRESETS)[number]['id'];

/** 读取不到或值无效时的兜底预设 */
export const DEFAULT_REVIEW_SOUND: ReviewSoundId = 'hypercharge';

export function isReviewSoundId(value: string | null): value is ReviewSoundId {
  return value !== null && REVIEW_SOUND_PRESETS.some((preset) => preset.id === value);
}

/** 当前选中的音效预设：非法 / 缺失一律回退到默认项 */
export function readReviewSound(): ReviewSoundId {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_REVIEW_SOUND;
    const raw = localStorage.getItem(SFX_SOUND_KEY);
    return isReviewSoundId(raw) ? raw : DEFAULT_REVIEW_SOUND;
  } catch {
    return DEFAULT_REVIEW_SOUND;
  }
}

export function setReviewSound(id: ReviewSoundId): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SFX_SOUND_KEY, id);
  } catch {
    /* 隐私模式 / 配额满：只影响持久化 */
  }
}

/* ------------------------------------------------------------------ *
 * 播放
 * ------------------------------------------------------------------ */

/** 素材音量：解码后的 mp3 本身已经混好，留一点余量避免手机扬声器削波 */
const FILE_GAIN = 0.9;

/**
 * 用户音量系数（0~1）：设置页的滑块值除以 100。
 *
 * 每次播放现读存储，不在模块里缓存——滑块拖动时直接落盘，
 * 松手试听与下一局复盘都能立刻用上新值，不需要额外的订阅链路。
 */
function sfxVolumeScale(): number {
  return Math.min(1, Math.max(0, readSfxVolume(browserPrefsStorage()) / 100));
}

/** 增益一律夹在 0~1：`<audio>` 的 volume 与 GainNode 都不接受越界值 */
function clampGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** 每份素材一个解码结果（Promise 缓存，天然去重并发请求） */
const bufferCache = new Map<string, Promise<AudioBuffer | null>>();
/** `<audio>` 兜底用的播放器实例：Web Audio 不可用时才用得上 */
const audioCache = new Map<string, HTMLAudioElement>();

/**
 * 解码 mp3 → AudioBuffer。
 *
 * 同时兼容 Promise 与回调两种签名：新版浏览器返回 Promise，Safari / 老 WebView
 * 只认回调（返回 undefined），两边都挂上，谁先到算谁。
 */
function decodeBuffer(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (buffer: AudioBuffer | null) => {
      if (settled) return;
      settled = true;
      resolve(buffer);
    };
    try {
      const maybe = ctx.decodeAudioData(data, (buffer) => done(buffer), () => done(null));
      if (maybe && typeof (maybe as Promise<AudioBuffer>).then === 'function') {
        (maybe as Promise<AudioBuffer>).then((buffer) => done(buffer)).catch(() => done(null));
      }
    } catch {
      done(null);
    }
  });
}

/** 取素材的 AudioBuffer；失败结果不留在缓存里，下次还能重试 */
function bufferFor(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  const hit = bufferCache.get(url);
  if (hit) return hit;

  const task = (
    typeof fetch === 'function'
      ? fetch(url)
          .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error('http'))))
          .catch(() => null)
      : Promise.resolve(null)
  ).then((data) => (data ? decodeBuffer(ctx, data) : null));

  bufferCache.set(url, task);
  void task.then((buffer) => {
    if (!buffer) bufferCache.delete(url);
  });
  return task;
}

/**
 * 起一段播放。
 *
 * 相比 `<audio>` 元素：每次 new 一个 BufferSource，连点不会因为 `currentTime = 0`
 * 抢占同一元素而卡顿，也不会进入系统媒体会话（安卓上不会顶掉正在放的音乐）。
 *
 * `scale` 是本次的最终增益系数（音量 × 预设归一化），乘在素材余量上。
 */
function startBuffer(ctx: AudioContext, buffer: AudioBuffer, scale = 1): boolean {
  try {
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = clampGain(FILE_GAIN * scale);
    source.connect(gain);
    gain.connect(ctx.destination);
    source.start();
    return true;
  } catch {
    return false;
  }
}

async function playViaWebAudio(ctx: AudioContext, url: string, scale = 1): Promise<boolean> {
  const buffer = await bufferFor(ctx, url);
  if (!buffer) return false;
  return startBuffer(ctx, buffer, scale);
}

/** 兜底：`<audio>` 元素（Web Audio 被禁用 / 解码失败时） */
function playViaElement(url: string, scale = 1): Promise<boolean> {
  try {
    let el = audioCache.get(url);
    if (!el) {
      el = new Audio(url);
      el.preload = 'auto';
      audioCache.set(url, el);
    }
    // 元素是复用的：每次播放都重设音量，否则会停留在上一次的档位
    el.volume = clampGain(FILE_GAIN * scale);
    el.currentTime = 0;
    return el
      .play()
      .then(() => true)
      .catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

/* ------------------------------------------------------------------ *
 * 自定义音频（IndexedDB → 按评级的内存解码缓存）
 * ------------------------------------------------------------------ */

/**
 * 每个评级一份解码结果，按该评级的 `customSfxVersion` 失效：
 * 导入 / 删除 / 清空后版本 +1，旧结果自然作废，不需要谁去手动清。
 */
const customDecoded = new Map<RatingId, { version: number; buffer: AudioBuffer }>();
const customPending = new Map<RatingId, { version: number; task: Promise<AudioBuffer | null> }>();
/** `<audio>` 兜底用的 object URL，同样按版本复用 */
const customObjectUrls = new Map<RatingId, { version: number; url: string }>();

function releaseCustomObjectUrl(ratingId: RatingId): void {
  const cached = customObjectUrls.get(ratingId);
  if (!cached) return;
  customObjectUrls.delete(ratingId);
  audioCache.delete(cached.url);
  try {
    URL.revokeObjectURL(cached.url);
  } catch {
    /* 已释放 / 环境不支持：忽略 */
  }
}

/** 丢掉某个评级的解码结果与兜底 URL（版本变化时调用） */
function dropCustomCache(ratingId: RatingId): void {
  customDecoded.delete(ratingId);
  customPending.delete(ratingId);
  releaseCustomObjectUrl(ratingId);
}

/**
 * 取某个评级自定义音频的 AudioBuffer。
 *
 * 复盘弹窗每 800ms 揭晓一位，这里必须命中缓存：同一版本内只读一次内存记录、
 * 只解码一次；并发调用共享同一个 Promise。
 */
function customBufferFor(ctx: AudioContext, ratingId: RatingId): Promise<AudioBuffer | null> {
  const version = customSfxVersion(ratingId);

  const hit = customDecoded.get(ratingId);
  if (hit && hit.version === version) return Promise.resolve(hit.buffer);
  if (hit) dropCustomCache(ratingId);

  const pending = customPending.get(ratingId);
  if (pending && pending.version === version) return pending.task;

  const task = ensureCustomSfxLoaded()
    .then(() => {
      const record = customSfxRecordOf(ratingId);
      return record ? decodeBuffer(ctx, record.data) : null;
    })
    .catch(() => null)
    .then((buffer) => {
      if (!buffer) return null;
      // 解码期间被替换 / 删除：这次结果作废，下次按新版本重来
      if (customSfxVersion(ratingId) !== version) return null;
      customDecoded.set(ratingId, { version, buffer });
      return buffer;
    });

  customPending.set(ratingId, { version, task });
  void task.then(() => {
    if (customPending.get(ratingId)?.task === task) customPending.delete(ratingId);
  });
  return task;
}

/** `<audio>` 兜底：把存下来的字节包成 object URL 播放 */
async function playCustomViaElement(ratingId: RatingId, scale: number): Promise<boolean> {
  const version = customSfxVersion(ratingId);
  const cached = customObjectUrls.get(ratingId);
  let url = cached && cached.version === version ? cached.url : null;

  if (!url) {
    await ensureCustomSfxLoaded();
    const record = customSfxRecordOf(ratingId);
    if (!record) return false;
    try {
      releaseCustomObjectUrl(ratingId);
      url = URL.createObjectURL(new Blob([record.data], { type: record.mime || 'audio/mpeg' }));
      customObjectUrls.set(ratingId, { version, url });
    } catch {
      return false;
    }
  }
  return playViaElement(url, scale);
}

/**
 * 播某个评级的自定义音频。
 *
 * 返回 false 表示「这个评级没有自定义音频」——调用方据此决定是否回落到预设。
 * 有音频但读库 / 解码失败时静默放弃，复盘流程不因为一段音频而中断。
 *
 * 自定义音频没有预设归一化系数（按 1.0 算），增益只由用户音量决定。
 */
function playCustomSound(ratingId: RatingId): boolean {
  if (!isCustomSfxLoaded()) {
    // 记录还没读进内存：先读一次，本拍先不出声（下一次揭晓就能命中）
    void ensureCustomSfxLoaded();
    return false;
  }
  if (!customSfxRecordOf(ratingId)) {
    // 已被删除 / 清空：顺手把旧解码结果与兜底 URL 一起丢掉，不留悬挂缓存
    if (customDecoded.has(ratingId) || customObjectUrls.has(ratingId)) {
      dropCustomCache(ratingId);
    }
    return false;
  }

  const scale = sfxVolumeScale();
  const ctx = ensureContext();
  if (!ctx) {
    void playCustomViaElement(ratingId, scale);
    return true;
  }

  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  void customBufferFor(ctx, ratingId)
    .then((buffer) => (buffer ? startBuffer(ctx, buffer, scale) : false))
    .catch(() => false)
    .then((ok) => {
      if (!ok) void playCustomViaElement(ratingId, scale);
    });
  return true;
}

/** 预热：把所有已配置的评级一次性解码进缓存（复盘揭晓时才零延迟） */
function warmCustomSfx(ctx: AudioContext | null): void {
  void ensureCustomSfxLoaded().then(() => {
    if (!ctx) return;
    for (const ratingId of customSfxRecords().keys()) void customBufferFor(ctx, ratingId);
  });
}

function presetById(id: ReviewSoundId): ReviewSoundPreset {
  return REVIEW_SOUND_PRESETS.find((preset) => preset.id === id) ?? REVIEW_SOUND_PRESETS[0];
}

/** 预设第一个存在的本地素材 URL（没有素材返回 null） */
function presetUrl(preset: ReviewSoundPreset): string | null {
  for (const base of preset.files) {
    const url = localSfxUrl(base);
    if (url) return url;
  }
  return null;
}

/** 预热：把素材提前抓下来解码进缓存，揭晓时才不用等网络 */
function warmPreset(preset: ReviewSoundPreset): void {
  const ctx = ensureContext();
  if (!ctx) return;
  const url = presetUrl(preset);
  if (!url) return;
  void bufferFor(ctx, url);
}

/**
 * 播一个预设：素材优先（Web Audio → `<audio>`），全都播不动才回退合成音。
 *
 * 三条路径共用同一个最终增益 `(音效音量 / 100) × 预设 gain`：
 * 预设的 `gain` 只负责拉平素材响度，用户音量永远是最外层的统一缩放。
 */
function playPreset(preset: ReviewSoundPreset): void {
  const scale = sfxVolumeScale() * preset.gain;
  if (scale <= 0) return;

  const url = presetUrl(preset);
  if (!url) {
    preset.synth(scale);
    return;
  }

  const ctx = ensureContext();
  if (!ctx) {
    void playViaElement(url, scale).then((ok) => {
      if (!ok) preset.synth(scale);
    });
    return;
  }

  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  void playViaWebAudio(ctx, url, scale)
    .catch(() => false)
    .then((ok) => {
      if (ok) return;
      void playViaElement(url, scale).then((fallbackOk) => {
        if (!fallbackOk) preset.synth(scale);
      });
    });
}

/**
 * 复盘音效的唯一入口。
 *
 * 传入的是**当前揭晓的评级**：该评级有自定义音频就先播它（用户自己配的，
 * 每一档都可以出声）；没有则回落到全局预设，而预设按既有体验只在 `!!` 出声。
 * 静音时一律直接返回。
 */
export function playReviewSfx(grade: ReviewGrade, sound: ReviewSoundId): void {
  if (isSfxMuted()) return;
  if (playCustomSound(grade)) return;
  if (grade !== 'brilliant') return;
  playPreset(presetById(sound));
}

/** 设置页试听：不看评级，直接播选中的预设（静音时不出声） */
export function previewReviewSound(sound: ReviewSoundId): void {
  if (isSfxMuted()) return;
  playPreset(presetById(sound));
}

/** 设置页试听某个评级的自定义音频（静音时不出声；没配过则回落到全局预设） */
export function previewCustomSfx(ratingId: RatingId): void {
  if (isSfxMuted()) return;
  if (playCustomSound(ratingId)) return;
  playPreset(presetById(readReviewSound()));
}
