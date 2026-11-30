import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

/** 键盘上会真正改值的按键：只有这些键松开才回调 onRelease（试听一次） */
const STEP_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/** 手柄与两侧轨道之间的断口宽度 */
const TRACK_GAP = 6;
/** 交互热区高度 / 轨道高度 / 手柄高度（px） */
const HIT_HEIGHT = 36;
const TRACK_HEIGHT = 16;
const HANDLE_HEIGHT = 32;

export interface M3ExpressiveSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** 已激活轨道的外观覆盖（自定义纯色 / 渐变）；不传则用 --accent 实底 */
  activeTrackStyle?: CSSProperties;
  /** 竖条手柄颜色，默认与激活轨道同色 */
  handleColor?: string;
  ariaLabel?: string;
  className?: string;
  onChange: (value: number) => void;
  /** 松手（指针抬起 / 方向键松开且值有变化）后回调 */
  onRelease?: (value: number) => void;
}

/**
 * Material 3 Expressive 滑块。
 *
 * 结构：一层纯视觉轨道（左右分段 + 中间竖条手柄），叠一个透明原生
 * <input type="range"> 接管全部指针 / 键盘交互。原生控件只负责取值，
 * 不参与绘制，因此桌面浏览器与 Android WebView 的观感完全一致。
 *
 * 视觉规范：
 * - 热区 36px，轨道 16px，手柄 4px × 32px 全圆角竖条（按住微扩到 6px）。
 * - 已激活段外侧大圆角、靠近手柄一侧 4px 小圆角，与手柄留 6px 断口。
 * - 未激活段取 --m3-surface-container-highest，靠近手柄一侧 4px 小圆角，
 *   进度 < 95% 时在最右端内侧显示 4px 终点指示点。
 */
export default function M3ExpressiveSlider({
  value,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  activeTrackStyle,
  handleColor,
  ariaLabel,
  className = '',
  onChange,
  onRelease,
}: M3ExpressiveSliderProps) {
  const [dragging, setDragging] = useState(false);
  /** 方向键按下前的值：松开时只有值真的变了才试听 */
  const keyStart = useRef<number | null>(null);

  // 指针可能在输入框外抬起（拖出轨道），统一在 window 上收尾
  useEffect(() => {
    if (!dragging) return;
    const stop = () => setDragging(false);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [dragging]);

  const span = max - min;
  const pct = span > 0 ? Math.min(100, Math.max(0, ((value - min) / span) * 100)) : 0;

  const handleWidth = dragging ? 6 : 4;
  /** 手柄半宽 + 断口：两侧轨道离手柄中心的距离 */
  const edge = TRACK_GAP + handleWidth / 2;

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!STEP_KEYS.has(event.key)) return;
    keyStart.current = Number(event.currentTarget.value);
  };

  const handleKeyUp = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!STEP_KEYS.has(event.key)) return;
    const start = keyStart.current;
    keyStart.current = null;
    if (start === null) return;
    const next = Number(event.currentTarget.value);
    if (next !== start) onRelease?.(next);
  };

  return (
    <div
      className={`relative w-full touch-none select-none ${className}`}
      style={{ height: HIT_HEIGHT }}
      onTouchStart={(event) => event.stopPropagation()}
    >
      {/* 交互层：完全透明，只取值不绘制 */}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
        onPointerDown={() => setDragging(true)}
        onPointerUp={() => {
          setDragging(false);
          onRelease?.(value);
        }}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={handleKeyDown}
        onKeyUp={handleKeyUp}
        className="absolute inset-0 z-10 h-full w-full cursor-pointer touch-none appearance-none bg-transparent opacity-0 disabled:cursor-default"
      />

      {/* 视觉层：左右两段轨道 + 竖条手柄，不接管指针 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0"
        style={{ left: 2, right: 2 }}
      >
        {/* 已激活轨道 */}
        <div
          className="absolute top-1/2 -translate-y-1/2"
          style={{
            left: 0,
            width: `max(0px, calc(${pct}% - ${edge}px))`,
            height: TRACK_HEIGHT,
            backgroundColor: 'var(--accent)',
            borderTopLeftRadius: 9999,
            borderBottomLeftRadius: 9999,
            borderTopRightRadius: 4,
            borderBottomRightRadius: 4,
            ...activeTrackStyle,
          }}
        />

        {/* 未激活轨道 */}
        <div
          className="absolute top-1/2 -translate-y-1/2"
          style={{
            left: `calc(${pct}% + ${edge}px)`,
            width: `max(0px, calc(${100 - pct}% - ${edge}px))`,
            height: TRACK_HEIGHT,
            backgroundColor: 'var(--m3-surface-container-highest)',
            borderTopLeftRadius: 4,
            borderBottomLeftRadius: 4,
            borderTopRightRadius: 9999,
            borderBottomRightRadius: 9999,
          }}
        >
          {pct < 95 && (
            <span
              className="absolute top-1/2 -translate-y-1/2 rounded-full"
              style={{
                right: 6,
                width: 4,
                height: 4,
                backgroundColor: 'rgb(var(--c-faint))',
              }}
            />
          )}
        </div>

        {/* 竖条手柄 */}
        <div
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${pct}%`,
            width: handleWidth,
            height: HANDLE_HEIGHT,
            borderRadius: 9999,
            backgroundColor: handleColor ?? 'var(--accent)',
            transition: 'width 140ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
        />
      </div>
    </div>
  );
}
