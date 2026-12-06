import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { isEastAsian } from "@/utils/editor/font-file";

const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
const KANA = /[\u3040-\u30ff]/;
const KOREAN_NAME =
  /\b(KR|Korean|Malgun|Batang|Gulim|Dotum|Gungsuh|Nanum|AppleMyungjo|AppleSDGothicNeo)\b/i;
const JAPANESE_NAME =
  /\b(JP|Japanese|Hiragino|YuGothic|YuMincho|Meiryo|Osaka|MS P?(Gothic|Mincho)|Tsukushi|Toppan)\b/i;
const CHINESE_NAME =
  /\b(SC|TC|HK|CJK|PingFang|Songti|Heiti|Kaiti|Baoli|Libian|Xingkai|Yuanti|Weibei|SimSun|SimHei|FangSong|YaHei|JhengHei|DengXian|MingLiU|PMingLiU|DFKai|ST(Song|Heiti|Kaiti|Fangsong|Xihei|Zhongsong|Xingkai|Liti|Xinwei|Caiyun|Hupo)|FZ\w+|Source Han|Noto (Sans|Serif) (SC|TC|HK|CJK))\b/i;

/** Picks a representative preview glyph for a font based on its names/aliases. */
export function fontPreviewGlyph(names: string[]): string {
  if (names.some((n) => HANGUL.test(n) || KOREAN_NAME.test(n))) return "가";
  if (names.some((n) => KANA.test(n) || JAPANESE_NAME.test(n))) return "あ";
  if (names.some((n) => isEastAsian(n) || CHINESE_NAME.test(n))) return "永";
  return "Aa";
}

/** Focus ring shared by the clickable controls on the settings page. */
export const settingsFocusRing =
  "outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** A titled card holding related settings rows. */
export function SettingsGroup({
  id,
  title,
  icon: Icon,
  children,
}: {
  /** Anchor for links such as /settings#storage */
  id?: string;
  title: React.ReactNode;
  icon?: LucideIcon;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6 space-y-2.5">
      <div className="flex items-center gap-2 px-1">
        {Icon && <Icon className="h-4 w-4 shrink-0 text-primary/80" />}
        <h2 className="text-[13px] font-semibold tracking-wide text-text-secondary">
          {title}
        </h2>
      </div>
      <div className="divide-y divide-border/70 rounded-2xl border border-border/80 bg-muted/40 dark:bg-white/[0.03]">
        {children}
      </div>
    </section>
  );
}

/**
 * One setting: title and description on the left, its control on the right
 * (stacked on small screens unless `inline` is set). `children` render full
 * width underneath.
 */
export function SettingsRow({
  title,
  description,
  control,
  inline,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  control?: React.ReactNode;
  inline?: boolean;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-4 p-5", className)}>
      <div
        className={cn(
          "flex gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-8",
          inline ? "flex-row items-center justify-between gap-4" : "flex-col",
        )}
      >
        <div className="min-w-0 flex-1 space-y-1">
          <h3 className="text-[15px] font-medium leading-snug">{title}</h3>
          {description && (
            <p className="max-w-xl text-sm leading-relaxed text-text-secondary">
              {description}
            </p>
          )}
        </div>
        {control && <div className="shrink-0">{control}</div>}
      </div>
      {children}
    </div>
  );
}

/** On/off switch. */
export function Switch({
  checked,
  onCheckedChange,
  disabled,
  label,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        settingsFocusRing,
        checked ? "bg-primary" : "bg-slate-300 dark:bg-white/20",
      )}
    >
      <span
        className={cn(
          "inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform",
          checked ? "translate-x-[22px]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}
