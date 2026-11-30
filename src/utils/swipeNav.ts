/**
 * 左右滑动切页：判定。
 *
 * 这一层只回答一件事：`decideSwipe`（纯函数）——这一次抬手**该不该**切页、切哪一边。
 * 跟手位移与松手过渡已经随主 Tab 滑动重构搬进 `App.tsx` 的 `useMainTabSwipe`，
 * 这里不再持有任何 DOM / 手势状态。
 *
 * 切页本身由调用方执行（改 tab），这里不碰任何业务状态。
 *
 * 为什么禁用条件这么多：这是移动端最容易「打架」的一块——
 * 安卓全面屏的左右边缘侧滑是系统返回、横向滚动的标签栏要吃掉横滑、
 * 竖向滚动列表里斜着划一下不该翻页、BP 选人界面正要点英雄更不该翻页。
 * 任何一个条件漏掉，用户都会觉得「这应用不听话」。
 */

/** 屏幕左右边缘的禁区宽度：安卓全面屏侧滑返回的手势区 */
export const SWIPE_EDGE_PX = 28;
/** 触发切页的最小横向位移 */
export const SWIPE_MIN_DISTANCE = 56;

export type SwipeDirection = 'next' | 'prev';

export interface SwipePoint {
  x: number;
  y: number;
}

export interface SwipeDecisionInput {
  start: SwipePoint;
  end: SwipePoint;
  /** 视口宽度（用于边缘禁区判定） */
  viewportWidth: number;
  /** 当前是否允许切页：弹窗打开 / BP 选人操作态 / 横屏双栏时传 false */
  enabled: boolean;
  /** 手指落点是否位于可横向滚动的子容器内（标签栏、横向卡片列表等） */
  inHorizontalScroller: boolean;
  edge?: number;
  minDistance?: number;
}

/** 落点是否落在左右边缘禁区 */
export function isEdgeTouch(x: number, viewportWidth: number, edge = SWIPE_EDGE_PX): boolean {
  return x <= edge || x >= viewportWidth - edge;
}

/**
 * 判定一次手势是否切页。
 *
 * 返回 `'next'` = 去下一个 Tab（手指向左），`'prev'` = 上一个，`null` = 不切。
 * 禁用条件按「最省事就能排除」的顺序排列，先排除的代价最低。
 */
export function decideSwipe(input: SwipeDecisionInput): SwipeDirection | null {
  if (!input.enabled) return null;
  if (input.inHorizontalScroller) return null;

  const edge = input.edge ?? SWIPE_EDGE_PX;
  if (isEdgeTouch(input.start.x, input.viewportWidth, edge)) return null;

  const dx = input.end.x - input.start.x;
  const dy = input.end.y - input.start.y;
  const minDistance = input.minDistance ?? SWIPE_MIN_DISTANCE;

  // 位移不够：多半是点按或手抖
  if (Math.abs(dx) < minDistance) return null;
  // 竖向占优：用户在滚列表，不是要翻页
  if (Math.abs(dx) <= Math.abs(dy)) return null;

  return dx < 0 ? 'next' : 'prev';
}

/**
 * 手指落点是否在「可横向滚动」的容器里。
 *
 * 只看真正能滚的（`scrollWidth` 超出 `clientWidth` 且有横向溢出样式），
 * 否则页面上每一个 `overflow-hidden` 的包装层都会被误判成横滑容器，
 * 滑动切页就彻底失效了。
 */
export function hasHorizontalScroller(
  target: EventTarget | null,
  boundary: Element | null,
): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return false;

  let node: Element | null = target;
  while (node && node !== boundary) {
    if (node.scrollWidth - node.clientWidth > 4) {
      const overflowX = window.getComputedStyle(node).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'overlay') return true;
    }
    node = node.parentElement;
  }
  return false;
}
