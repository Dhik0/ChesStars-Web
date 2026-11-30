import { useEffect, useRef, type TouchEvent as ReactTouchEvent } from 'react';
import { hasHorizontalScroller } from './swipeNav';

/**
 * 设置二级子页的「跟手右滑返回」，带 Material 3 Expressive 的预测性返回动画。
 *
 * 和一级 Tab 的左右滑切页是两套手势，互不干扰：
 *   - 一级切页跟手位移有阻尼（最多露 56px），这里要求 1:1 跟随手指；
 *   - 一级切页在左右两侧 28px 都是禁区，这里只避开**最左侧** 28px
 *     （安卓全面屏系统返回手势区），右侧起滑反而最自然；
 *   - 松手越过屏宽 30%、或者轻扫一下就弹出返回，否则回弹复位。
 *
 * 所有样式都直接写 style，不走 state：子页里上百个 DOM 节点，
 * 每帧重渲染会明显掉帧。
 *
 * 子页栈式叠放时只有最顶层传 `enabled: true`，下层监听保持静默——
 * 一次侧滑只拖动、只关闭当前这一层，不会连带下面那层或触发两次返回。
 *
 * 这里**不画**边缘返回箭头胶囊：安卓系统自带边缘指示器，
 * 再叠一个会重影，原生手感反而更差。
 */

/** 最左侧的系统手势盲区 */
export const SWIPE_BACK_EDGE_PX = 28;
/** 松手判定阈值：拖过屏宽的 30% */
export const SWIPE_BACK_THRESHOLD = 0.3;
/** 推入 / 弹出 / 回弹统一用这条曲线 */
export const SWIPE_BACK_MS = 260;
export const SWIPE_BACK_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
/**
 * 退场过渡结束后多留一帧再卸载子页。
 * 定时器和过渡同长时，卸载可能抢在最后一帧之前，右侧会闪出半条边。
 */
export const SWIPE_BACK_SETTLE_MS = SWIPE_BACK_MS + 40;
/** 预测性返回：前景子页最多缩到 0.9，外框圆角最大 28px */
export const SWIPE_BACK_MIN_SCALE = 0.9;
export const SWIPE_BACK_RADIUS_PX = 28;
/** 底层遮罩的最大虚化半径 */
export const SWIPE_BACK_BLUR_PX = 12;
/** 轻扫：位移过 24px 且速度 ≥ 0.35 px/ms 直接返回（与一级切页同一套手感） */
const FLICK_MIN_PX = 24;
const FLICK_VELOCITY = 0.35;
/** 速度取样：最近 100ms 的窗口；停手超过 90ms 再松手按「拖」处理 */
const VELOCITY_WINDOW_MS = 100;
const VELOCITY_IDLE_MS = 90;
const VELOCITY_MIN_SPAN_MS = 16;
/** 横向手势锁定距离：8～10px 区间取最灵敏的下限 */
const AXIS_LOCK_PX = 8;
/**
 * 横向位移要比纵向多出 10% 才算右滑返回。
 *
 * 拇指从屏幕左侧往右划时天然带一点纵向弧线，比值卡在 1:1 会被当成斜滑直接作废，
 * 用户的感觉就是「侧滑没反应」。放宽到 1.1 之后，明确的横向手势都能第一时间锁定。
 */
const AXIS_RATIO = 1.1;
/** 反向判据同样要留余量：纵向过死区的 1.5 倍且明显占优，才判定为在滚列表 */
const VERTICAL_ESCAPE_PX = AXIS_LOCK_PX * 1.5;

/**
 * 起手点是不是原生 range 控件（音量 / 透明度滑块）。
 *
 * 滑块要靠横向拖动改值，父级再按横向手势算位移就会边拖边滑页；
 * 触摸事件本身也不可靠地冒泡到页面容器（各浏览器对原生控件不一致），
 * 所以在手势入口统一跳过——比在每个滑块上 stopPropagation 更稳。
 */
function isRangeInput(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input[type="range"]') !== null;
}

/**
 * 纯函数：这一次抬手该不该关掉子页（只看位移）。
 * 只认向右拖；起点落在左侧系统手势区、位移不够、向左拖一律返回 false。
 */
export function shouldSwipeBack(
  startX: number,
  endX: number,
  viewportWidth: number,
  edge = SWIPE_BACK_EDGE_PX,
  threshold = SWIPE_BACK_THRESHOLD,
): boolean {
  if (startX <= edge) return false;
  return endX - startX > viewportWidth * threshold;
}

export interface SwipeBackElementRef {
  current: HTMLElement | null;
}

export interface SwipeBackOptions {
  /** 是否接管手势：子页栈里只有最顶层为 true */
  enabled: boolean;
  /** 整块子页（被 translate / scale 的元素） */
  pageRef: SwipeBackElementRef;
  /** 子页后面那层遮罩：拖动时按进度减弱暗度与毛玻璃 */
  scrimRef: SwipeBackElementRef;
  /** 退场开始（松手提交返回）时立即回调：上层趁机收回底层偏移 */
  onCloseStart?: () => void;
  onBack: () => void;
}

export interface SwipeBackHandlers {
  onTouchStart: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchMove: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: ReactTouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
}

interface VelocitySample {
  /** performance.now() 时间戳（ms） */
  t: number;
  /** 手指横坐标 */
  x: number;
}

interface Gesture {
  startX: number;
  startY: number;
  startedAt: number;
  samples: VelocitySample[];
  width: number;
  /** 锁定横向手势那一刻子页已经存在的位移（入场动画没播完时不为 0） */
  origin: number;
  horizontal: boolean;
  dead: boolean;
}

/** 子页当前的实际位移：入场动画期间 transform 还在跑，直接读几何值最稳 */
export function visualOffset(page: HTMLElement | null): number {
  const parent = page?.parentElement;
  if (!page || !parent) return 0;
  return Math.max(0, page.getBoundingClientRect().left - parent.getBoundingClientRect().left);
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/**
 * 按手势进度画一帧预测性返回。
 *
 * 只用 `progress`（0 = 原位，1 = 整屏滑出）一个量驱动四件事：
 *   1. 前景子页 1:1 右移，跟住手指；
 *   2. 等比缩到 `SWIPE_BACK_MIN_SCALE`，`transform-origin` 锁在左中——
 *      卡片上下沿会露出底层，形成「整块剥离」的观感；
 *   3. 外框圆角 0 → 28px、投影随进度浮起，撑出卡片厚度；
 *   4. 底层遮罩的暗度与毛玻璃同步减弱，进度拉满时前一级页面完全清晰。
 */
function paintProgress(
  page: HTMLElement | null,
  scrim: HTMLElement | null,
  offset: number,
  width: number,
): void {
  const progress = width > 0 ? clamp01(offset / width) : 0;

  if (page) {
    const scale = 1 - (1 - SWIPE_BACK_MIN_SCALE) * progress;
    page.style.transition = 'none';
    page.style.transform = `translate3d(${offset}px, 0, 0) scale(${scale.toFixed(4)})`;
    page.style.borderRadius = `${(SWIPE_BACK_RADIUS_PX * progress).toFixed(2)}px`;
    page.style.boxShadow = `0 ${(8 * progress).toFixed(1)}px ${(28 * progress).toFixed(1)}px rgb(0 0 0 / ${(
      0.32 * progress
    ).toFixed(3)})`;
  }

  if (scrim) {
    const rest = 1 - progress;
    scrim.style.transition = 'none';
    scrim.style.opacity = String(rest);
    const blur = `blur(${(SWIPE_BACK_BLUR_PX * rest).toFixed(2)}px)`;
    scrim.style.backdropFilter = blur;
    scrim.style.setProperty('-webkit-backdrop-filter', blur);
  }
}

/**
 * 把预测性返回留下的内联样式彻底还原：transform / 圆角 / 投影 / 裁剪 / 过渡
 * 全部清空，横向滚动位置归零。
 *
 * 回弹、取消、卸载前都走这一条，否则子页会带着 scale 或圆角进入下一次手势，
 * 容器也可能带着 scrollLeft 让整页左偏贴边。
 */
function resetSurface(page: HTMLElement | null, scrim: HTMLElement | null): void {
  if (page) {
    page.style.transition = '';
    page.style.transform = '';
    page.style.willChange = '';
    page.style.borderRadius = '';
    page.style.boxShadow = '';
    page.style.transformOrigin = '';
    page.style.overflow = '';
    page.style.pointerEvents = '';
    page.scrollLeft = 0;
  }
  if (scrim) {
    scrim.style.transition = '';
    scrim.style.opacity = '1';
    scrim.style.backdropFilter = '';
    scrim.style.removeProperty('-webkit-backdrop-filter');
  }
}

/**
 * 松手瞬间的横向速度（px/ms）。
 *
 * 取最近 100ms 的取样窗口而不是整段平均：慢慢拖到一半再甩一下，平均值会被
 * 前面的慢速拖累，用户会觉得「甩了却不走」。手指停住超过 90ms 再松手一律按 0 算
 * ——那是「拖到位再放开」，不该被当成轻扫。
 */
function swipeVelocity(g: Gesture, endX: number, now: number): number {
  const last = g.samples[g.samples.length - 1];
  const first = g.samples[0];
  if (!last || !first) return 0;
  if (now - last.t > VELOCITY_IDLE_MS) return 0;
  const anchor = g.samples.find((s) => s.t >= now - VELOCITY_WINDOW_MS) ?? last;
  const span = now - anchor.t;
  if (span >= VELOCITY_MIN_SPAN_MS) return (endX - anchor.x) / span;
  const total = now - g.startedAt;
  return total > 0 ? (endX - first.x) / total : 0;
}

export function useSwipeBack({
  enabled,
  pageRef,
  scrimRef,
  onCloseStart,
  onBack,
}: SwipeBackOptions): SwipeBackHandlers {
  const gesture = useRef<Gesture | null>(null);
  const closing = useRef(false);
  const timer = useRef<number | null>(null);
  const backRef = useRef(onBack);
  backRef.current = onBack;
  const closeStartRef = useRef(onCloseStart);
  closeStartRef.current = onCloseStart;

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const clearTimer = (): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  /**
   * 弹出返回：整块滑出右侧、缩到最小、圆角撑满，播完交给 App 卸载子页。
   * 遮罩同时把暗度与虚化一起收干净，露出来的前一级页面是完整的。
   */
  const finish = (g: Gesture): void => {
    if (closing.current) return;
    closing.current = true;
    // 先通知上层收回底层偏移：子页此刻仍整屏覆盖，这次位移看不见
    closeStartRef.current?.();

    const page = pageRef.current;
    const scrim = scrimRef.current;
    const easing = SWIPE_BACK_EASE;
    if (page) {
      page.style.transition = `transform ${SWIPE_BACK_MS}ms ${easing}, border-radius ${SWIPE_BACK_MS}ms ${easing}`;
      page.style.transform = `translate3d(${g.width}px, 0, 0) scale(${SWIPE_BACK_MIN_SCALE})`;
      page.style.borderRadius = `${SWIPE_BACK_RADIUS_PX}px`;
      // 退场期间不再接受点击 / 手势，避免半路打断过渡
      page.style.pointerEvents = 'none';
    }
    if (scrim) {
      scrim.style.transition = `opacity ${SWIPE_BACK_MS}ms ${easing}, backdrop-filter ${SWIPE_BACK_MS}ms ${easing}, -webkit-backdrop-filter ${SWIPE_BACK_MS}ms ${easing}`;
      scrim.style.opacity = '0';
      scrim.style.backdropFilter = 'blur(0px)';
      scrim.style.setProperty('-webkit-backdrop-filter', 'blur(0px)');
    }
    timer.current = window.setTimeout(() => backRef.current(), SWIPE_BACK_SETTLE_MS);
  };

  /** 回弹复位：沿 M3 减速曲线回到 scale(1) / 圆角 0 / 位移 0，动画结束清空内联样式 */
  const snapBack = (): void => {
    const page = pageRef.current;
    const scrim = scrimRef.current;
    const easing = SWIPE_BACK_EASE;
    if (page) {
      page.style.transition = `transform ${SWIPE_BACK_MS}ms ${easing}, border-radius ${SWIPE_BACK_MS}ms ${easing}, box-shadow ${SWIPE_BACK_MS}ms ${easing}`;
      page.style.transform = 'translate3d(0px, 0, 0) scale(1)';
      page.style.borderRadius = '0px';
      page.style.boxShadow = 'none';
    }
    if (scrim) {
      scrim.style.transition = `opacity ${SWIPE_BACK_MS}ms ${easing}, backdrop-filter ${SWIPE_BACK_MS}ms ${easing}, -webkit-backdrop-filter ${SWIPE_BACK_MS}ms ${easing}`;
      scrim.style.opacity = '1';
      scrim.style.backdropFilter = 'blur(0px)';
      scrim.style.setProperty('-webkit-backdrop-filter', 'blur(0px)');
    }
    clearTimer();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      resetSurface(pageRef.current, scrimRef.current);
    }, SWIPE_BACK_MS);
  };

  return {
    onTouchStart(event) {
      gesture.current = null;
      if (!enabled || closing.current || event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (!touch) return;
      if (touch.clientX <= SWIPE_BACK_EDGE_PX) return;
      if (isRangeInput(event.target)) return;
      if (hasHorizontalScroller(event.target, pageRef.current)) return;

      // 上一次回弹还没收尾就被重新按住：直接落位，免得新位移从旧角度起步，
      // 也顺手把内联样式清干净（否则会带着 scale / 圆角进入下一次手势）。
      // 只清回弹留下的痕迹；样式要等确认横向手势再动，
      // 否则竖滑 / 点一下也会把入场动画打断，子页会停在半路。
      if (timer.current !== null) {
        clearTimer();
        resetSurface(pageRef.current, scrimRef.current);
      }

      const now = performance.now();
      gesture.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startedAt: now,
        samples: [{ t: now, x: touch.clientX }],
        width: window.innerWidth,
        origin: 0,
        horizontal: false,
        dead: false,
      };
    },

    onTouchMove(event) {
      const g = gesture.current;
      if (!g || g.dead || closing.current) return;
      const touch = event.touches[0];
      if (!touch) return;

      const dx = touch.clientX - g.startX;
      const dy = touch.clientY - g.startY;

      if (!g.horizontal) {
        if (dx > AXIS_LOCK_PX && dx > Math.abs(dy) * AXIS_RATIO) {
          g.horizontal = true;
          // 入场动画可能还在跑：先量出当前位移冻结成内联值，再停掉动画。
          // 直接把 animation 设 none 会让子页瞬移回原位，视觉上是一次抽搐。
          const page = pageRef.current;
          g.origin = visualOffset(page);
          if (page) {
            page.style.animation = 'none';
            page.style.transition = 'none';
            page.style.willChange = 'transform, border-radius';
            // 圆角要真的裁掉内部内容，卡片才有厚度
            page.style.overflow = 'hidden';
            // 锁在左中：缩放时上下沿先收，露出底层那层「卡片被剥离」
            page.style.transformOrigin = '0 50%';
          }
        } else if (
          Math.abs(dy) > VERTICAL_ESCAPE_PX &&
          Math.abs(dy) > Math.abs(dx) * AXIS_RATIO
        ) {
          // 竖向明显占优：用户在滚列表，这一下不是返回手势，交回浏览器
          g.dead = true;
          return;
        } else if (-dx > AXIS_LOCK_PX && -dx > Math.abs(dy) * AXIS_RATIO) {
          // 明确向左划：同样不是返回手势
          g.dead = true;
          return;
        } else {
          // 方向还没分出来：继续等，不动任何样式（点一下 / 斜着起手都不会抖）
          return;
        }
      }

      const now = performance.now();
      g.samples.push({ t: now, x: touch.clientX });
      if (g.samples.length > 12) g.samples.shift();

      const offset = Math.max(0, Math.min(g.origin + dx, g.width));
      paintProgress(pageRef.current, scrimRef.current, offset, g.width);
    },

    onTouchEnd(event) {
      const g = gesture.current;
      gesture.current = null;
      if (!g || g.dead || closing.current) return;
      // 没锁定过横向手势（只是点了一下 / 竖向滑动）：全程没动过样式，无需回弹
      if (!g.horizontal) return;

      const touch = event.changedTouches[0];
      if (!touch) {
        snapBack();
        return;
      }
      const now = performance.now();
      const velocity = swipeVelocity(g, touch.clientX, now);
      const dx = touch.clientX - g.startX;
      const flicked = dx >= FLICK_MIN_PX && velocity >= FLICK_VELOCITY;
      if (flicked || shouldSwipeBack(g.startX, touch.clientX, g.width)) finish(g);
      else snapBack();
    },

    onTouchCancel() {
      const g = gesture.current;
      gesture.current = null;
      if (g && g.horizontal && !g.dead) snapBack();
    },
  };
}
