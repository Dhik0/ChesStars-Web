import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  AudioLines,
  Check,
  ChevronRight,
  ChevronsUpDown,
  Database,
  Download,
  EyeOff,
  Languages,
  Moon,
  MoonStar,
  Music2,
  Paintbrush,
  Palette,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sun,
  SunMoon,
  Timer,
  Trash2,
  Volume1,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import { PageVeil } from './PageHeader';
import M3ExpressiveSlider from './M3ExpressiveSlider';
import Avatar from './Avatar';
import { GRADE_TONE, GradeGlyph } from './MatchReviewSheet';
import { LANG_CHOICES, LANG_LABEL, useTranslation } from '../i18n';
import { pullMessage } from '../i18n/format';
import { brawlerSearchNames } from '../i18n/gameData';
import { CLASS_COLOR, CLASS_ORDER, type BrawlerClass } from '../data/brawlerProfile';
import { RARITY_META, RARITY_ORDER, rarityOf, type RarityKey } from '../data/rarity';
import { getClass } from '../data/metaIndex';
import { matchScore } from '../data/localization';
import { GRADE_ORDER } from '../services/reviewEngine';
import { raritySectionStyle, themeAccent } from '../utils/display';
import {
  REVEAL_INTERVAL_MAX,
  REVEAL_INTERVAL_MIN,
  REVEAL_INTERVAL_STEP,
  SFX_VOLUME_MAX,
  SFX_VOLUME_MIN,
  SFX_VOLUME_STEP,
  browserPrefsStorage,
  readRevealInterval,
  readSfxVolume,
  writeRevealInterval,
  writeSfxVolume,
  type DisplayPrefs,
} from '../services/prefsStore';
import type { MetaSnapshot, PullResult } from '../services/metaStore';
import type { ThemeMode } from '../services/themeStore';
import {
  REVIEW_SOUND_PRESETS,
  isSfxMuted,
  previewCustomSfx,
  previewReviewSound,
  readReviewSound,
  setReviewSound,
  setSfxMuted,
  type ReviewSoundId,
} from '../services/reviewSfx';
import {
  CUSTOM_SFX_RATINGS,
  clearCustomSfx,
  customSfxCount,
  customSfxRecords,
  deleteCustomSfx,
  ensureCustomSfxLoaded,
  saveCustomSfx,
  subscribeCustomSfx,
  type RatingId,
} from '../services/customSfxStore';
import { useTheme } from '../utils/useTheme';
import {
  SWIPE_BACK_EASE,
  SWIPE_BACK_MIN_SCALE,
  SWIPE_BACK_MS,
  SWIPE_BACK_RADIUS_PX,
  SWIPE_BACK_SETTLE_MS,
  useSwipeBack,
  visualOffset,
} from '../utils/useSwipeBack';

/** 「设置」页里四个推入式二级子页（`custom-sfx` 是 BP 与复盘设置下的三级子页） */
export type SettingsPage = 'appearance' | 'draft' | 'data' | 'blocked' | 'custom-sfx';

interface SettingsViewProps {
  snapshot: MetaSnapshot;
  /** 有子页推入时，底层主界面微微左移 */
  subpageOpen: boolean;
  languageOpen: boolean;
  onLanguageOpenChange: (open: boolean) => void;
  onOpenPage: (page: SettingsPage) => void;
  onOpenThemeColor: () => void;
}

interface SettingsSubpageProps {
  page: SettingsPage;
  onBack: () => void;
  /**
   * 退场开始的瞬间通知上层：此刻子页仍整屏覆盖，
   * 上层可以趁机把底层主界面的左移偏移收回去，露出来的就是完整居中的主页。
   */
  onCloseStart: () => void;
  /** 子页在栈里的深度：0 = 紧贴设置主页，数值越大越靠上（决定 z-index） */
  depth: number;
  /** 是否是最顶层子页：只有它能接管右滑返回，下层一律禁用 */
  enabled: boolean;
  snapshot: MetaSnapshot;
  onPull: () => Promise<PullResult>;
  displayPrefs: DisplayPrefs;
  onDisplayPrefsChange: (prefs: DisplayPrefs) => void;
  blockedCount: number;
  blockedIds: number[];
  onApplyBlockedIds: (ids: number[]) => void;
  onOpenPage: (page: SettingsPage) => void;
  onOpenThemeColor: () => void;
}

const SOURCE_KEY: Record<MetaSnapshot['source'], string> = {
  builtin: 'settings.sourceBuiltin',
  cache: 'settings.sourceCache',
  remote: 'settings.sourceRemote',
};

const SOURCE_STYLE: Record<MetaSnapshot['source'], string> = {
  builtin: 'bg-raised text-body',
  cache: 'bg-accent-soft text-accent',
  remote: 'bg-strong/20 text-strong',
};

/** 四档主题：自动（跟随系统）/ 浅色 / Tonal 深色 / OLED 纯黑 */
const THEME_MODES: ReadonlyArray<{ key: ThemeMode; labelKey: string; icon: LucideIcon }> = [
  { key: 'system', labelKey: 'settings.themeAuto', icon: SunMoon },
  { key: 'light', labelKey: 'settings.themeLight', icon: Sun },
  { key: 'dark', labelKey: 'settings.themeDark', icon: Moon },
  { key: 'oled', labelKey: 'settings.themeBlack', icon: MoonStar },
];

const SUBPAGE_TITLE_KEY: Record<SettingsPage, string> = {
  appearance: 'settings.pageAppearance',
  draft: 'settings.pageDraft',
  data: 'settings.pageData',
  blocked: 'settings.draftBlocked',
  'custom-sfx': 'settings.sfxCustomTitle',
};

/* ------------------------------------------------------------------ *
 * 共用小组件
 * ------------------------------------------------------------------ */

/**
 * 列表行标尺（DESIGN.md 第 3 节）：min-h 64px、16/14 内距、
 * 22px 左侧图标、17px 主字 / 13px 副字。行本身不画分割线，靠卡片缝隙分隔。
 */
const ROW_BASE = 'flex w-full min-h-[64px] items-center gap-3.5 px-4 py-3.5 text-left';

/** 行内次要按钮（自定义音效的导入 / 试听 / 删除）：36px 高，横向热区补足 48px */
const ROW_ACTION = 'flex h-9 shrink-0 items-center rounded-[12px] px-2.5 text-[12.5px] font-medium active:bg-press';

/** 分段卡片里的一行导航入口：每行独立成卡（.m3-item） */
function ListRow({
  icon,
  title,
  subtitle,
  onClick,
  trailing,
  rowRef,
  disabled = false,
}: {
  icon?: ReactNode;
  title: string;
  subtitle?: string;
  onClick?: () => void;
  trailing?: ReactNode;
  rowRef?: RefObject<HTMLButtonElement>;
  /** 上级开关关闭时整行置灰且不响应（如音效预设跟随复盘音效总开关） */
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      ref={rowRef}
      onClick={onClick}
      disabled={disabled}
      className={`m3-item ${ROW_BASE} ${disabled ? 'pointer-events-none opacity-50' : ''}`}
    >
      {icon && <span className="list-icon">{icon}</span>}
      <span className="min-w-0 flex-1">
        <span className="list-title truncate">{title}</span>
        {subtitle && <span className="list-subtitle truncate">{subtitle}</span>}
      </span>
      {trailing ?? <ChevronRight size={20} className="shrink-0 text-faint" />}
    </button>
  );
}

/** 全局 M3 开关：52×32 轨 + 24px 圆点，关态内嵌 ×、开态内嵌 ✓，图标切换由 CSS 负责 */
function Toggle({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="m3-switch"
    >
      <span className="m3-switch-thumb">
        <svg
          className="m3-switch-icon m3-switch-icon-off"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.8}
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M7.5 7.5 16.5 16.5M16.5 7.5 7.5 16.5" />
        </svg>
        <svg
          className="m3-switch-icon m3-switch-icon-on"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
    </button>
  );
}

/**
 * 开关行：整行不可点（避免误触），只有右侧开关响应。
 * children 用于把随开关展开的区域贴在同一个卡片内部下沿（主题色入口），
 * 这样卡片收起时外端圆角仍是 20px，不会被 0fr 容器顶成尖角。
 */
function ToggleRow({
  icon,
  title,
  checked,
  onChange,
  children,
}: {
  icon: ReactNode;
  title: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <div className="m3-item">
      <div className={ROW_BASE}>
        <span className="list-icon">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="list-title truncate">{title}</span>
        </span>
        <Toggle checked={checked} label={title} onChange={onChange} />
      </div>
      {children}
    </div>
  );
}

/**
 * 数值行：标题 + 右侧当前值，滑块占满下方整行（音量 / 得分展示间隔共用）。
 *
 * 拖动过程只上报数值（实时写盘），松手（指针抬起 / 方向键松开）才走 `onRelease`——
 * 音量靠它在松手时试听一次，否则拖动全程会按 input 事件高频重叠播放同一段声音。
 * 滑块自己吃掉触摸事件，移动端横向拖动不会被侧滑返回当成返回手势。
 */
function SliderRow({
  icon,
  title,
  value,
  min,
  max,
  step,
  formatValue,
  disabled = false,
  onChange,
  onRelease,
}: {
  icon: ReactNode;
  title: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** 右侧当前值的显示格式（`92%` / `0.8s`） */
  formatValue: (value: number) => string;
  disabled?: boolean;
  onChange: (next: number) => void;
  onRelease?: (next: number) => void;
}) {
  return (
    <div className={`m3-item ${disabled ? 'opacity-50' : ''}`}>
      <div className={ROW_BASE}>
        <span className="list-icon">{icon}</span>
        <span className="min-w-0 flex-1">
          <span className="list-title truncate">{title}</span>
        </span>
        <span className="list-trailing tabular-nums">{formatValue(value)}</span>
      </div>
      <div className="px-4 pb-3.5">
        <M3ExpressiveSlider
          value={value}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          ariaLabel={title}
          onChange={onChange}
          onRelease={onRelease}
        />
      </div>
    </div>
  );
}

/** 分段组合卡片组：小标题恒在组上方 10px，组内每行独立成卡 */
function Group({
  label,
  children,
  className = '',
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`mb-7 ${className}`}>
      <h2 className="section-label">{label}</h2>
      <div className="m3-group">{children}</div>
    </section>
  );
}

/**
 * 职业筛选胶囊：与 BP 选人池同款（同 CLASS_ORDER / CLASS_COLOR、同横向滚动与选中态）。
 * 窄屏只横滑不换行，避免把下面的稀有度分区顶出可视区。
 */
function ClassChip({
  label,
  active,
  color,
  accent = false,
  onClick,
}: {
  label: string;
  active: boolean;
  color: string;
  /** 「全部」这类不属于具体职业的标签，选中态直接走 --accent */
  accent?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex h-[var(--chip-h)] shrink-0 items-center whitespace-nowrap rounded-full border px-2 text-[10.5px] font-medium transition-colors ${
        active
          ? ''
          : 'border-line-strong/80 bg-surface/70 text-muted active:bg-press'
      }`}
      style={
        active
          ? accent
            ? {
                backgroundColor: 'rgb(var(--accent-rgb) / 0.14)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }
            : { backgroundColor: `${color}2E`, borderColor: `${color}99`, color }
          : undefined
      }
    >
      {label}
    </button>
  );
}

/* ------------------------------------------------------------------ *
 * 锚定悬浮语言选单
 * ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ *
 * 锚定悬浮选单（语言 / 音效预设共用同一套状态机与视觉）
 * ------------------------------------------------------------------ */

/** placement 决定卷轴从锚点的哪一侧揭开，由触发行在视口里的剩余空间算出 */
type MenuAnchor = { left: number; top: number; placement: 'up' | 'down' };

/** 浮层宽度与锚点间距：语言选单与音效预设共用同一套尺寸 */
const MENU_WIDTH = 248;
const MENU_GAP = 8;
/** 退场卷轴 170ms，多留一帧再卸载 DOM */
const MENU_EXIT_MS = 180;
/** 语言选单 4 项的实测高度（用于决定向上还是向下弹） */
const LANG_MENU_HEIGHT = 208;
/** 按项数估算浮层高度：单项约 56px，加上下内边距 */
const menuHeightFor = (count: number) => count * 56 + 16;

/**
 * 锚定浮层的开关状态机（语言选单 / 音效预设共用）。
 *
 * 外层只持有「开 / 关」，锚点计算、退场定时器与卸载时机都在这里，
 * 保证点外部、滚动、返回键这些关闭路径都能播完反向卷轴再卸载。
 */
function useAnchoredMenu(open: boolean, onOpenChange: (open: boolean) => void) {
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const [mounted, setMounted] = useState(false);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);

  /** 按触发行的位置决定向上 / 向下弹，并夹在视口内 */
  const openAt = (row: HTMLElement | null, height: number) => {
    const rect = row?.getBoundingClientRect();
    if (!rect) {
      setAnchor({ left: 20, top: 120, placement: 'down' });
      onOpenChange(true);
      return;
    }
    const left = Math.max(
      12,
      Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 12),
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    // 下方放不下且上方更宽裕时向上弹，否则向下弹
    const placement: MenuAnchor['placement'] =
      spaceBelow < height + MENU_GAP && rect.top > spaceBelow ? 'up' : 'down';
    const top =
      placement === 'up'
        ? Math.max(12, rect.top - height - MENU_GAP)
        : Math.max(12, Math.min(rect.bottom + MENU_GAP, window.innerHeight - height - 12));
    setAnchor({ left, top, placement });
    onOpenChange(true);
  };

  /** 选单内部触发的关闭：先切退场态，再让外层状态翻转 */
  const requestClose = () => {
    setClosing(true);
    onOpenChange(false);
  };

  /**
   * open 由外层持有（Esc / 返回键也会直接改它），
   * 所以这里按 prop 滞后一帧卸载，保证所有关闭路径都能播完反向卷轴。
   */
  useEffect(() => {
    if (open) {
      if (closeTimer.current !== null) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
      setClosing(false);
      setMounted(true);
      return;
    }
    if (!mounted) return;
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      setMounted(false);
      setClosing(false);
      setAnchor(null);
      closeTimer.current = null;
    }, MENU_EXIT_MS);
  }, [open, mounted]);

  useEffect(
    () => () => {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  /** 列表滚动 / 窗口变化时收起选单，避免悬浮层停在错误的锚点 */
  useEffect(() => {
    if (!open) return;
    const close = () => onOpenChange(false);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, { capture: true, passive: true });
    return () => {
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, { capture: true });
    };
  }, [open, onOpenChange]);

  return { anchor, mounted, closing, openAt, requestClose };
}

interface MenuEntry {
  key: string;
  label: string;
  active: boolean;
  onSelect: () => void;
}

/**
 * M3 圆角浮层选单：遮罩、定位、投影与卷轴动效完全同一套。
 * 选项由调用方给，这里不关心业务——新增音效预设不需要动这段。
 */
function AnchoredMenu({
  anchor,
  closing,
  ariaLabel,
  items,
  onClose,
}: {
  anchor: MenuAnchor;
  closing: boolean;
  ariaLabel: string;
  items: readonly MenuEntry[];
  onClose: () => void;
}) {
  const up = anchor.placement === 'up';
  const panelMotion = up
    ? closing
      ? 'lang-menu-up-out'
      : 'lang-menu-up-in'
    : closing
      ? 'lang-menu-down-out'
      : 'lang-menu-down-in';

  return createPortal(
    <>
      {/* 微暗遮罩：点空白处收起，列表本身不发生任何排版位移 */}
      <div
        className={`scrim fixed inset-0 z-40 ${
          closing ? 'lang-scrim-out pointer-events-none' : 'lang-scrim-in'
        }`}
        onClick={onClose}
        aria-hidden
      />
      {/* 外层只管定位与投影，卷轴裁切放在内层，阴影不会被 clip-path 切掉 */}
      <div
        className={`fixed z-[45] min-w-[230px] w-[248px] max-w-[calc(100vw-24px)] ${
          closing ? 'pointer-events-none' : ''
        }`}
        style={{
          left: anchor.left,
          top: anchor.top,
          filter: 'var(--menu-filter)',
        }}
      >
        <div
          role="menu"
          aria-label={ariaLabel}
          aria-hidden={closing || undefined}
          className={`${panelMotion} rounded-[20px] border border-line-strong/40 p-1.5`}
          style={{
            transformOrigin: up ? '85% 100%' : '85% 0%',
            backgroundColor: 'var(--menu-bg)',
          }}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitemradio"
              aria-checked={item.active}
              onClick={item.onSelect}
              className={`flex w-full items-center gap-2 rounded-[14px] px-5 py-3.5 text-left text-[16px] font-medium transition-colors active:bg-white/[0.06] ${
                item.active ? 'text-[color:var(--menu-selected-fg)]' : 'text-body'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.active && <Check size={18} strokeWidth={2.6} className="shrink-0" />}
            </button>
          ))}
        </div>
      </div>
    </>,
    document.body,
  );
}

/* ------------------------------------------------------------------ *
 * 设置主界面：干净的三组导航列表
 * ------------------------------------------------------------------ */

/**
 * 设置页（一级页面）。
 *
 * 主界面只做导航：外观 / 偏好 / 通用三组，点一行推入二级子页；
 * 语言是入口附近弹出的悬浮选单，不占文档流，切换零排版抖动。
 * 面向普通用户：不展示算法、网络链路与技术参数（见项目长期 UI 文案规范）。
 */
export default function SettingsView({
  snapshot,
  subpageOpen,
  languageOpen,
  onLanguageOpenChange,
  onOpenPage,
}: SettingsViewProps) {
  const { t, lang, langChoice, setLangChoice } = useTranslation();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const langRowRef = useRef<HTMLButtonElement | null>(null);
  const langMenu = useAnchoredMenu(languageOpen, onLanguageOpenChange);

  /** 数据行的副标题：只回答「数据是哪天的」 */
  const dataSummary = `${t('settings.dataDate')} ${snapshot.dataDate ?? t('settings.unknown')}`;

  /** 语言选单选项：当前项右侧显示对勾，选中即切换并收起 */
  const langItems: MenuEntry[] = LANG_CHOICES.map((choice) => ({
    key: choice,
    label: choice === 'system' ? t('settings.languageSystem') : LANG_LABEL[choice],
    active: choice === langChoice,
    onSelect: () => {
      setLangChoice(choice);
      langMenu.requestClose();
    },
  }));

  return (
    <div
      className={`settings-page relative flex h-full min-h-0 flex-col bg-app ${
        subpageOpen ? 'settings-underlay' : ''
      }`}
    >
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
        <header className="page-head settings-page-head">
          <h1 className="page-title font-medium">{t('settings.title')}</h1>
        </header>

        <Group label={t('settings.sectionAppearance')}>
          <ListRow
            icon={<Palette size={22} />}
            title={t('settings.navAppearance')}
            onClick={() => onOpenPage('appearance')}
          />
        </Group>

        <Group label={t('settings.sectionPreference')}>
          <ListRow
            icon={<SlidersHorizontal size={22} />}
            title={t('settings.navDraft')}
            onClick={() => onOpenPage('draft')}
          />
        </Group>

        <Group label={t('settings.sectionGeneral')}>
          <ListRow
            rowRef={langRowRef}
            icon={<Languages size={22} />}
            title={t('settings.language')}
            onClick={() => langMenu.openAt(langRowRef.current, LANG_MENU_HEIGHT)}
            trailing={
              <span className="list-trailing">
                {LANG_LABEL[lang]}
                <ChevronsUpDown size={16} className="text-accent" />
              </span>
            }
          />
          <ListRow
            icon={<Database size={22} />}
            title={t('settings.navData')}
            subtitle={dataSummary}
            onClick={() => onOpenPage('data')}
          />
        </Group>
      </div>

      <PageVeil />
      {langMenu.mounted && langMenu.anchor && (
        <AnchoredMenu
          anchor={langMenu.anchor}
          closing={langMenu.closing}
          ariaLabel={t('settings.language')}
          items={langItems}
          onClose={langMenu.requestClose}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * 二级子页
 * ------------------------------------------------------------------ */

/** 格式化元数据更新时间（按当前语言） */
function formatTime(iso: string, lang: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * 主题子页：四段连接按钮 + Monet 开关卡。
 * 主题色入口作为展开区贴在 Monet 那张卡片内部下沿——不用独立子节点，
 * 关/开两种状态下卡片外端圆角都严格保持 20px。
 */
function AppearancePage({ onOpenThemeColor }: Pick<SettingsSubpageProps, 'onOpenThemeColor'>) {
  const { t } = useTranslation();
  const { mode, monetEnabled, customAccent, setMode, setMonetEnabled } = useTheme();

  return (
    <div className="space-y-5">
      {/* 四档模式：连接分段按钮，组内 3px 缝，选中项收成全圆角药丸 */}
      <div
        className="m3-segment-group"
        role="radiogroup"
        aria-label={t('settings.themeMode')}
      >
        {THEME_MODES.map(({ key, labelKey, icon: Icon }) => {
          const active = mode === key;
          return (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setMode(key)}
              className="m3-segment"
            >
              <Icon size={19} strokeWidth={2} aria-hidden />
              <span className="block">{t(labelKey)}</span>
            </button>
          );
        })}
      </div>

      {/* 分段卡片：Monet 开关 + 主题色入口（展开区在卡片内部） */}
      <div className="m3-group">
        <ToggleRow
          icon={<Paintbrush size={22} />}
          title={t('settings.monetTitle')}
          checked={monetEnabled}
          onChange={setMonetEnabled}
        >
          {/* 随 Monet 开关手风琴展开：关闭时整行完全收起，不占位也不响应点击 */}
          <div className="theme-color-reveal" data-open={monetEnabled}>
            <div>
              <button
                type="button"
                onClick={onOpenThemeColor}
                className={`m3-item ${ROW_BASE}`}
              >
                <span className="list-icon">
                  <Palette size={22} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="list-title truncate">{t('settings.themeColorTitle')}</span>
                </span>
                <span className="list-trailing">
                  <span
                    className="theme-swatch h-5 w-5 rounded-full border border-line-strong"
                    style={{
                      backgroundColor: `rgb(${customAccent.r} ${customAccent.g} ${customAccent.b} / ${customAccent.a})`,
                    }}
                  />
                  <ChevronRight size={18} className="text-faint" />
                </span>
              </button>
            </div>
          </div>
        </ToggleRow>
      </div>
    </div>
  );
}

/** 按 ID 取内置音效预设：ID 来自注册表推导的联合类型，这里只给 TS 一个兜底 */
function soundPresetOf(id: ReviewSoundId) {
  return REVIEW_SOUND_PRESETS.find((preset) => preset.id === id) ?? REVIEW_SOUND_PRESETS[0];
}

function DraftPage({
  displayPrefs,
  onDisplayPrefsChange,
  blockedCount,
  onOpenPage,
}: Pick<SettingsSubpageProps, 'displayPrefs' | 'onDisplayPrefsChange' | 'blockedCount'> & {
  onOpenPage: (page: SettingsPage) => void;
}) {
  const { t } = useTranslation();
  const [sfxOn, setSfxOn] = useState(() => !isSfxMuted());
  /** 当前选中的音效预设（读取时已把非法值回退成默认项） */
  const [soundId, setSoundId] = useState<ReviewSoundId>(() => readReviewSound());
  /** 音效音量（0~100）：与静音 / 预设同一条本地存储路径，不走 App 的偏好下传 */
  const [volume, setVolume] = useState(() => readSfxVolume(browserPrefsStorage()));
  /** 复盘逐个揭晓的间隔（秒）：同一套本地存储路径，复盘弹窗每次打开现读 */
  const [revealInterval, setRevealInterval] = useState(() =>
    readRevealInterval(browserPrefsStorage()),
  );
  const [presetOpen, setPresetOpen] = useState(false);
  const presetRowRef = useRef<HTMLButtonElement | null>(null);
  const presetMenu = useAnchoredMenu(presetOpen, setPresetOpen);

  /** 已配置自定义音频的评级数量：跟随存储快照刷新，从三级页返回时即时对齐 */
  const customCount = useSyncExternalStore(subscribeCustomSfx, customSfxCount, customSfxCount);

  // 进页面就把记录读进内存：行右侧的计数读这份快照
  useEffect(() => {
    void ensureCustomSfxLoaded();
  }, []);

  const toggleSfx = (next: boolean) => {
    setSfxOn(next);
    setSfxMuted(!next);
    // 总开关关掉后选单不该继续浮在上面（这一行本身也已置灰）
    if (!next) setPresetOpen(false);
  };

  const soundLabel = t(soundPresetOf(soundId).labelKey);

  const selectSound = (id: ReviewSoundId) => {
    setSoundId(id);
    setReviewSound(id);
    // 选中即试听一次，不用等下一局复盘才知道换了声音
    previewReviewSound(id);
    presetMenu.requestClose();
  };

  /** 拖动即落盘：数值与持久化同步，播放侧每次现读，松手试听就已是新音量 */
  const changeVolume = (next: number) => {
    setVolume(next);
    writeSfxVolume(browserPrefsStorage(), next);
  };

  /** 松手试听一次当前预设；音量为 0 或总开关关闭时不出声 */
  const previewVolume = (next: number) => {
    if (!sfxOn || next <= 0) return;
    previewReviewSound(soundId);
  };

  /** 拖动即落盘：复盘弹窗下次打开就按新间隔揭晓 */
  const changeRevealInterval = (next: number) => {
    setRevealInterval(next);
    writeRevealInterval(browserPrefsStorage(), next);
  };

  /** 选项直接由注册表生成：新增内置音效不需要改这段 UI */
  const presetItems: MenuEntry[] = REVIEW_SOUND_PRESETS.map((preset) => ({
    key: preset.id,
    label: t(preset.labelKey),
    active: preset.id === soundId,
    onSelect: () => selectSound(preset.id),
  }));

  return (
    <>
      <Group label={t('settings.draftSectionBlocked')} className="mt-2">
        <ListRow
          icon={<EyeOff size={22} />}
          title={t('settings.draftBlocked')}
          onClick={() => onOpenPage('blocked')}
          trailing={
            <span className="list-trailing">
              {t('settings.draftBlockedCount', { n: blockedCount })}
              <ChevronRight size={18} className="text-faint" />
            </span>
          }
        />
        <ToggleRow
          icon={<EyeOff size={22} />}
          title={t('settings.draftHideBlocked')}
          checked={displayPrefs.hideBlocked}
          onChange={(hideBlocked) => onDisplayPrefsChange({ ...displayPrefs, hideBlocked })}
        />
        {/* 得分展示间隔：逐个揭晓评级的节奏，复盘弹窗每次打开现读 */}
        <SliderRow
          icon={<Timer size={22} />}
          title={t('settings.revealInterval')}
          value={revealInterval}
          min={REVEAL_INTERVAL_MIN}
          max={REVEAL_INTERVAL_MAX}
          step={REVEAL_INTERVAL_STEP}
          formatValue={(value) => `${value.toFixed(1)}s`}
          onChange={changeRevealInterval}
        />
      </Group>

      <Group label={t('settings.draftSectionReview')}>
        <ToggleRow
          icon={<Volume2 size={22} />}
          title={t('settings.draftSfx')}
          checked={sfxOn}
          onChange={toggleSfx}
        />
        {/* 音效预设：与「语言」同款右侧当前值 + 双箭头，点击弹同款浮层选单 */}
        <ListRow
          rowRef={presetRowRef}
          icon={<Music2 size={22} />}
          title={t('settings.sfxPreset')}
          onClick={() =>
            presetMenu.openAt(presetRowRef.current, menuHeightFor(REVIEW_SOUND_PRESETS.length))
          }
          disabled={!sfxOn}
          trailing={
            <span className="list-trailing">
              {soundLabel}
              <ChevronsUpDown size={16} className="text-accent" />
            </span>
          }
        />
        {/* 音效音量：夹在预设与自定义之间，跟随上方总开关禁用 */}
        <SliderRow
          icon={<Volume1 size={22} />}
          title={t('settings.sfxVolume')}
          value={volume}
          min={SFX_VOLUME_MIN}
          max={SFX_VOLUME_MAX}
          step={SFX_VOLUME_STEP}
          formatValue={(value) => `${value}%`}
          disabled={!sfxOn}
          onChange={changeVolume}
          onRelease={previewVolume}
        />
        {/* 自定义音效：按评级分别导入，右侧显示已配置数量，点进三级页 */}
        <ListRow
          icon={<AudioLines size={22} />}
          title={t('settings.sfxCustomTitle')}
          onClick={() => onOpenPage('custom-sfx')}
          disabled={!sfxOn}
          trailing={
            <span className="list-trailing">
              {customCount}/{CUSTOM_SFX_RATINGS.length}
              <ChevronRight size={18} className="text-faint" />
            </span>
          }
        />
      </Group>

      {presetMenu.mounted && presetMenu.anchor && (
        <AnchoredMenu
          anchor={presetMenu.anchor}
          closing={presetMenu.closing}
          ariaLabel={t('settings.sfxPreset')}
          items={presetItems}
          onClose={presetMenu.requestClose}
        />
      )}
    </>
  );
}

/**
 * 自定义音效（三级子页）：9 个复盘评级各存一段本地音频。
 *
 * 顶部与「批量屏蔽」同布局：已配置计数 + 清空全部（无配置时禁用）；
 * 下方按评级顺序一行一档——未配置显示「跟随预设」+ 导入，已配置显示文件名 + 试听 / 删除，
 * 点行内其他区域即重新选择文件替换。文件只落本地，单条上限 5MB。
 */
function CustomSfxPage() {
  const { t } = useTranslation();
  /** 记录快照：导入 / 删除 / 清空后由存储层整体替换，这里直接渲染 */
  const records = useSyncExternalStore(subscribeCustomSfx, customSfxRecords, customSfxRecords);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /** 这次文件选择是给哪个评级用的（一个隐藏 input 服务全部 9 行） */
  const pendingRef = useRef<RatingId | null>(null);

  useEffect(() => {
    void ensureCustomSfxLoaded();
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** 唤起系统文件选择器（桌面浏览器与 Android WebView 都由系统接管） */
  const openPicker = (ratingId: RatingId) => {
    pendingRef.current = ratingId;
    try {
      fileInputRef.current?.click();
    } catch {
      /* 环境不支持文件选择：静默忽略，保持当前状态 */
    }
  };

  /** 用户选完文件：校验 → 落库 → 立即试听一次 */
  const applyFile = async (file: File | undefined) => {
    const ratingId = pendingRef.current;
    pendingRef.current = null;
    if (!file || !ratingId) return;
    const result = await saveCustomSfx(ratingId, file);
    if (!result.ok) {
      setNotice(
        t(result.reason === 'too-large' ? 'settings.sfxCustomTooLarge' : 'settings.sfxCustomFailed'),
      );
      return;
    }
    setNotice(null);
    previewCustomSfx(ratingId);
  };

  const count = records.size;

  return (
    <div className="space-y-3">
      <div className="m3-group">
        <div className="m3-item flex min-h-[64px] items-center gap-3 px-4 py-3.5">
          <span className="min-w-0 flex-1 text-[15px] font-medium text-body">
            {t('settings.sfxCustomConfigured', { n: count })}
          </span>
          <button
            type="button"
            disabled={count === 0}
            onClick={() => void clearCustomSfx()}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-[14px] bg-raised px-3 text-[13px] font-medium text-body active:bg-press disabled:opacity-40"
          >
            <Trash2 size={15} />
            {t('settings.blockedClearAll')}
          </button>
        </div>
      </div>

      <div className="m3-group">
        {GRADE_ORDER.map((grade) => {
          const record = records.get(grade) ?? null;
          return (
            <div key={grade} className="m3-item flex min-h-[64px] items-center gap-2 px-4 py-2.5">
              {/* 行主体（图标 / 名称 / 文件名）：点一下即选择或替换文件 */}
              <button
                type="button"
                onClick={() => openPicker(grade)}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${GRADE_TONE[grade]}`}
                >
                  <GradeGlyph grade={grade} size={13} />
                </span>
                <span className="min-w-0 flex-1 truncate text-[16px] font-medium text-body">
                  {t(`review.grade.${grade}`)}
                </span>
                {record && (
                  <span className="max-w-[76px] shrink-0 truncate text-[12.5px] text-muted">
                    {record.fileName}
                  </span>
                )}
              </button>

              {record ? (
                <span className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => previewCustomSfx(grade)}
                    className={`${ROW_ACTION} text-accent`}
                  >
                    {t('settings.sfxCustomPreview')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void deleteCustomSfx(grade)}
                    className={`${ROW_ACTION} text-danger`}
                  >
                    {t('settings.sfxCustomDelete')}
                  </button>
                </span>
              ) : (
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="text-[12.5px] text-subtle">
                    {t('settings.sfxCustomFollowPreset')}
                  </span>
                  <button
                    type="button"
                    onClick={() => openPicker(grade)}
                    className={`${ROW_ACTION} text-accent`}
                  >
                    {t('settings.sfxCustomImport')}
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>

      {notice && <p className="px-1 text-[12px] leading-snug text-danger">{notice}</p>}

      {/* 隐藏的原生文件选择器：桌面浏览器与 Capacitor Android WebView 共用 */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // 清空 value：同一个文件再选一次也能触发 change
          event.target.value = '';
          void applyFile(file);
        }}
      />
    </div>
  );
}

/**
 * 批量屏蔽：沿用 BP 选人池的职业筛选胶囊与稀有度分区卡片。
 * 搜索 / 职业 / 稀有度三者联动过滤，空分组自动隐藏；点一下即切换并落盘。
 */
function BlockedPage({
  snapshot,
  blockedIds,
  onApplyBlockedIds,
}: Pick<SettingsSubpageProps, 'snapshot' | 'blockedIds' | 'onApplyBlockedIds'>) {
  const { t, brawler } = useTranslation();
  const { resolved: theme } = useTheme();
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState<BrawlerClass | 'ALL'>('ALL');
  const blocked = useMemo(() => new Set(blockedIds), [blockedIds]);

  const allBrawlers = useMemo(
    () => [...snapshot.index.brawlerById.values()].sort((a, b) => a.id - b.id),
    [snapshot],
  );
  const filtered = useMemo(() => {
    const q = query.trim();
    return allBrawlers.filter((b) => {
      if (classFilter !== 'ALL' && getClass(snapshot.index, b.id) !== classFilter) return false;
      if (!q) return true;
      return matchScore(q, b.name, brawler(b.name), brawlerSearchNames(b.name)) > 0;
    });
  }, [allBrawlers, brawler, classFilter, query, snapshot.index]);

  /** 与 BP 池同一套稀有度顺序与配色；common 并入 rare，空组不渲染 */
  const sections = useMemo(() => {
    const buckets = new Map<RarityKey, typeof filtered>();
    for (const b of filtered) {
      const raw = rarityOf(b.id);
      const key: RarityKey = raw === 'common' ? 'rare' : raw;
      const arr = buckets.get(key);
      if (arr) arr.push(b);
      else buckets.set(key, [b]);
    }
    const out: { key: RarityKey; color: string; items: typeof filtered }[] = [];
    for (const key of RARITY_ORDER) {
      if (key === 'common') continue;
      const items = buckets.get(key);
      if (!items?.length) continue;
      out.push({ key, color: RARITY_META[key].color, items });
    }
    return out;
  }, [filtered]);

  const toggle = (id: number) => {
    onApplyBlockedIds(
      blocked.has(id) ? blockedIds.filter((x) => x !== id) : [...blockedIds, id],
    );
  };

  return (
    <div className="space-y-3">
      <div className="m3-group">
        <div className="m3-item flex min-h-[64px] items-center gap-3 px-4 py-3.5">
          <span className="min-w-0 flex-1 text-[15px] font-medium text-body">
            {t('settings.blockedSelected', { n: blockedIds.length })}
          </span>
          <button
            type="button"
            disabled={blockedIds.length === 0}
            onClick={() => onApplyBlockedIds([])}
            className="flex h-10 shrink-0 items-center gap-1.5 rounded-[14px] bg-raised px-3 text-[13px] font-medium text-body active:bg-press disabled:opacity-40"
          >
            <Trash2 size={15} />
            {t('settings.blockedClearAll')}
          </button>
        </div>
      </div>

      <label className="flex h-12 items-center gap-2 rounded-[18px] bg-raised px-4">
        <Search size={18} className="shrink-0 text-muted" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('settings.blockedSearch')}
          aria-label={t('settings.blockedSearch')}
          className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-body outline-none placeholder:text-subtle"
        />
      </label>

      {/* 职业筛选：与 BP 池同色同序，只横滑不换行 */}
      <div
        className="no-scrollbar -mx-1 flex items-center gap-1 overflow-x-auto overscroll-x-contain px-1"
        role="group"
        aria-label={t('pool.classFilter')}
      >
        <ClassChip
          label={t('pool.classAll')}
          active={classFilter === 'ALL'}
          color={themeAccent('#38BDF8', theme)}
          accent
          onClick={() => setClassFilter('ALL')}
        />
        {CLASS_ORDER.map((k) => (
          <ClassChip
            key={k}
            label={t(`class.${k}`)}
            active={classFilter === k}
            color={themeAccent(CLASS_COLOR[k], theme)}
            onClick={() => setClassFilter(classFilter === k ? 'ALL' : k)}
          />
        ))}
      </div>

      {sections.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-subtle">
          {t('settings.blockedNoResult')}
        </p>
      ) : (
        sections.map((sec) => (
          <section
            key={sec.key}
            className="rounded-[18px] border px-1.5 pb-1.5 pt-1"
            style={raritySectionStyle(sec.color, theme)}
          >
            <header className="mb-1 flex items-baseline justify-between gap-2">
              <span className="flex items-center gap-1">
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: themeAccent(sec.color, theme) }}
                />
                <h3
                  className="text-[11px] font-medium tracking-wide"
                  style={{ color: themeAccent(sec.color, theme) }}
                >
                  {t(`rarity.section.${sec.key}`)}
                </h3>
                <span className="text-[9px] tabular-nums text-subtle">{sec.items.length}</span>
              </span>
            </header>
            <div className="grid grid-cols-5 gap-x-1.5 gap-y-2">
              {sec.items.map((b) => {
                const selected = blocked.has(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={selected}
                    aria-label={brawler(b.name)}
                    onClick={() => toggle(b.id)}
                    className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[12px] border px-0.5 py-1 transition-colors active:bg-press ${
                      selected ? 'border-accent bg-accent-soft' : 'border-transparent'
                    }`}
                  >
                    <Avatar
                      id={b.id}
                      name={b.name}
                      size={44}
                      className={selected ? 'opacity-65' : undefined}
                    />
                    <span className="block w-full truncate text-center text-[9px] leading-tight text-body">
                      {brawler(b.name)}
                    </span>
                    {selected && (
                      <span className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center rounded-full bg-accent text-accent-on">
                        <Check size={11} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function DataPage({ snapshot, onPull }: Pick<SettingsSubpageProps, 'snapshot' | 'onPull'>) {
  const { t, lang, num, tier } = useTranslation();
  const [pulling, setPulling] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const tierText = (() => {
    const min = snapshot.meta.min_tier;
    const hit = snapshot.meta.tier_audit?.distribution.find((d) => d.tier === min);
    return hit?.label ? `${tier(hit.label)}+` : String(min);
  })();

  const handlePull = async () => {
    setPulling(true);
    setMessage(null);
    const res = await onPull();
    setMessage({ ok: res.ok, text: pullMessage(res, t, num) });
    setPulling(false);
  };

  return (
    <>
      <h2 className="section-label mt-2">{t('settings.sectionData')}</h2>
      <div className="m3-group">
        <div className="m3-item px-4 py-3.5">
          <div className="mb-3 flex items-center gap-2">
            <span className={`rounded-full px-2.5 py-1 text-[12px] font-semibold ${SOURCE_STYLE[snapshot.source]}`}>
              {t(SOURCE_KEY[snapshot.source])}
            </span>
            <span className="text-[12px] text-muted">
              {t('settings.updatedAt', { time: formatTime(snapshot.updatedAt, lang) })}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[13px]">
            <span className="text-muted">
              {t('settings.dataDate')}{' '}
              <span className="tabular-nums text-body">{snapshot.dataDate ?? t('settings.unknown')}</span>
            </span>
            <span className="text-muted">
              {t('settings.totalBattles')}{' '}
              <span className="tabular-nums text-body">{num(snapshot.totalBattles)}</span>
            </span>
            <span className="text-muted">
              {t('settings.minTier')} <span className="text-body">{tierText}</span>
            </span>
            <span className="text-muted">
              {t('settings.maps')}{' '}
              <span className="tabular-nums text-body">{snapshot.meta.maps.length}</span>
            </span>
            <span className="text-muted">
              {t('settings.brawlers')}{' '}
              <span className="tabular-nums text-body">{snapshot.meta.brawlers.length}</span>
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => void handlePull()}
        disabled={pulling}
        className="bg-accent text-accent-on mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-[20px] text-[15px] font-medium transition-opacity active:opacity-80 disabled:opacity-60"
      >
        {pulling ? <RefreshCw size={17} className="animate-spin" /> : <Download size={17} />}
        {pulling ? t('settings.pulling') : t('settings.pull')}
      </button>

      {message && (
        <p
          className={`mt-3 rounded-[16px] px-3.5 py-2.5 text-[13px] leading-snug ${
            message.ok ? 'bg-strong/10 text-strong' : 'bg-red-500/10 text-danger'
          }`}
        >
          {message.text}
        </p>
      )}
    </>
  );
}

/**
 * 把文档级横向滚动位置归零。
 *
 * 子页进出场全程走离屏 translateX，只要浏览器据此把 scrollLeft 改成非 0，
 * 整个面板就会整体左移、右侧露出一条底衬。进 / 出各归零一次，杜绝累积。
 */
function resetDocumentScroll(): void {
  const root = document.documentElement;
  if (root.scrollLeft !== 0) root.scrollLeft = 0;
  const body = document.body;
  if (body.scrollLeft !== 0) body.scrollLeft = 0;
}

/**
 * 推入式二级子页：整屏从右侧滑入，底层设置页左移压暗。
 * 返回箭头 / 跟手右滑都用同一条 260ms 曲线；松手越过 30% 屏宽即弹出返回。
 *
 * 支持栈式叠放：`depth` 决定压在第几层（z-index 递增），`enabled` 只给最顶层。
 * 从「BP 与复盘设置」推入「批量屏蔽」/「自定义音效」时下层保持挂载，返回只弹出顶层——
 * 下层既不重播入场动画，也不会在退场过程中露出设置主页。
 */
export const SettingsSubpage = forwardRef<{ requestClose: () => void }, SettingsSubpageProps>(
  function SettingsSubpage(
    {
      page,
      onBack,
      onCloseStart,
      depth,
      enabled,
      snapshot,
      onPull,
      displayPrefs,
      onDisplayPrefsChange,
      blockedCount,
      blockedIds,
      onApplyBlockedIds,
      onOpenPage,
      onOpenThemeColor,
    },
    ref,
  ) {
    const { t } = useTranslation();
    const pageRef = useRef<HTMLDivElement | null>(null);
    const scrimRef = useRef<HTMLDivElement | null>(null);
    const closeTimer = useRef<number | null>(null);
    /** 退场已经开始：防重入锁，一次返回只播一次退场、只调一次 onBack */
    const closing = useRef(false);
    const finished = useRef(false);

    const commitClose = useCallback(() => {
      if (finished.current) return;
      finished.current = true;
      // 卸载前再归零一次：返回之后文档不该残留任何横向滚动
      resetDocumentScroll();
      onBack();
    }, [onBack]);

    useEffect(
      () => () => {
        if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      },
      [],
    );

    /**
     * 返回箭头 / 返回键 / Escape：整块滑出右侧后再让 App 卸载子页。
     *
     * 入场动画 `.animate-subpage-in` 和退场过渡写的是同一个 transform，
     * 直接摘掉动画会让元素先跳回 translateX(0)，视觉上就是一次「闪回」。
     * 所以先把当前可见位移冻结成内联起点、强制一次回流，再切成退场过渡：
     * 起点与终点分属两帧，过渡必然从头播，且终态一直保持到卸载。
     *
     * 退场形态与手势提交时一致（缩小 + 撑起圆角），从返回键退出和从边缘划回来
     * 是同一种「卡片被剥离」的观感，不会因为入口不同而出现两套动画。
     */
    const requestClose = () => {
      if (closing.current || finished.current) return;
      closing.current = true;
      resetDocumentScroll();
      // 子页此刻仍整屏覆盖，先把底层偏移收回去，这次位移不会被看见
      onCloseStart();

      const pageEl = pageRef.current;
      const scrim = scrimRef.current;
      const easing = SWIPE_BACK_EASE;
      if (pageEl) {
        const start = visualOffset(pageEl);
        pageEl.style.animation = 'none';
        pageEl.style.transition = 'none';
        pageEl.style.willChange = 'transform, border-radius';
        pageEl.style.transform = `translate3d(${start}px, 0, 0) scale(1)`;
        // 强制回流：让上面这个起点成为过渡的真实起始值
        void pageEl.offsetWidth;
        pageEl.style.transition = `transform ${SWIPE_BACK_MS}ms ${easing}, border-radius ${SWIPE_BACK_MS}ms ${easing}`;
        pageEl.style.transform = `translate3d(100%, 0, 0) scale(${SWIPE_BACK_MIN_SCALE})`;
        pageEl.style.borderRadius = `${SWIPE_BACK_RADIUS_PX}px`;
        // 退场期间不再接受点击 / 手势，避免半路打断过渡
        pageEl.style.pointerEvents = 'none';
      }
      if (scrim) {
        scrim.style.transition = `opacity ${SWIPE_BACK_MS}ms ${easing}, backdrop-filter ${SWIPE_BACK_MS}ms ${easing}`;
        scrim.style.opacity = '0';
        scrim.style.backdropFilter = 'blur(0px)';
        scrim.style.setProperty('-webkit-backdrop-filter', 'blur(0px)');
      }
      // 比过渡多留一帧再卸载，终态一直保持到组件卸载
      closeTimer.current = window.setTimeout(commitClose, SWIPE_BACK_SETTLE_MS);
    };

    /** App 的返回键 / Escape 走同一条路径，避免绕过退场直接卸载 */
    const closeRef = useRef(requestClose);
    closeRef.current = requestClose;
    // 栈式叠放时 ref 只在最顶层挂载：层级变化要重新注册，否则返回键会打到已弹出的那一层
    useImperativeHandle(ref, () => ({ requestClose: () => closeRef.current() }), [ref]);

    const swipeHandlers = useSwipeBack({
      enabled,
      pageRef,
      scrimRef,
      onCloseStart,
      onBack: commitClose,
    });

    return (
      <div
        className="subpage-layer"
        style={{ zIndex: 40 + depth }}
      >
        {/*
          遮罩在子页下方：预测性返回时由 useSwipeBack 按进度写 opacity 与
          backdrop-filter，起手时虚化压暗、拉满进度时前一级页面完全清晰。
        */}
        <div
          ref={scrimRef}
          className="absolute inset-0 bg-black/45"
          style={{ opacity: 1 }}
          onClick={requestClose}
          aria-hidden
        />
        <div
          ref={pageRef}
          className="subpage-surface absolute inset-0 flex flex-col bg-app animate-subpage-in"
          style={{ touchAction: 'pan-y' }}
          {...swipeHandlers}
        >
          <header className="subpage-head">
            <button
              type="button"
              onClick={requestClose}
              className="subpage-back"
              aria-label={t('picker.back')}
            >
              <ArrowLeft size={22} strokeWidth={2.2} />
            </button>
            <h1 className="subpage-title">{t(SUBPAGE_TITLE_KEY[page])}</h1>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8">
            {page === 'appearance' && (
              <AppearancePage onOpenThemeColor={onOpenThemeColor} />
            )}
            {page === 'draft' && (
              <DraftPage
                displayPrefs={displayPrefs}
                onDisplayPrefsChange={onDisplayPrefsChange}
                blockedCount={blockedCount}
                onOpenPage={onOpenPage}
              />
            )}
            {page === 'blocked' && (
              <BlockedPage
                snapshot={snapshot}
                blockedIds={blockedIds}
                onApplyBlockedIds={onApplyBlockedIds}
              />
            )}
            {page === 'custom-sfx' && <CustomSfxPage />}
            {page === 'data' && <DataPage snapshot={snapshot} onPull={onPull} />}
          </div>
          <PageVeil />
        </div>
      </div>
    );
  },
);
