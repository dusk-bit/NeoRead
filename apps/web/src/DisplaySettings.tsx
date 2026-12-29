import { useState } from "react";
import { t } from "./i18n";
import { Check, ChevronDown, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  allColorPalettes,
  BUILTIN_COLOR_PALETTES,
  resolveActiveColorPalette,
  validBrandColor,
  type ColorPalette,
  type LibraryMode,
  type ReaderTheme,
} from "@neoread/core";
import { Button } from "@neoread/ui/components/button";
import { Checkbox } from "@neoread/ui/components/checkbox";
import { Input } from "@neoread/ui/components/input";
import { Switch } from "@neoread/ui/components/switch";
import { Tabs, TabsList, TabsTrigger } from "@neoread/ui/components/tabs";
import { Textarea } from "@neoread/ui/components/textarea";
import { toast } from "sonner";
import { AppearancePicker } from "./AppearancePicker";
import {
  parsePaletteImportJSON,
  themeBrandColor,
  useResolvedTheme,
} from "./appearance";
import { libraryModes } from "./LibraryModeSwitcher";
import { savePaperPreferences } from "./papers/actions";
import {
  columnOrder,
  showColumn,
  tableColumnLabel,
  visibleColumns,
} from "./papers/columns";
import { choosePrimaryLanguage } from "./neoread-settings";
import { primaryLanguageLabels, primaryLanguages } from "./primary-language";
import {
  libraryMode,
  primaryLibraryMode,
  updateLibraryPreferences,
  useReaderStore,
} from "./store";

const BUILTIN_PALETTE_IDS = new Set(BUILTIN_COLOR_PALETTES.map((p) => p.id));
const DEFAULT_PALETTE_VALUE = "__default__";

const NATIVE_PREVIEW: Record<
  "light" | "sepia" | "dark" | "black",
  { chrome: string; paper: string; ink: string; accent: string; border: string }
> = {
  light: {
    chrome: "#f4f4f4",
    paper: "#ffffff",
    ink: "#262626",
    accent: "#1e1e1e",
    border: "#e5e5e5",
  },
  sepia: {
    chrome: "#eeede7",
    paper: "#f7f6f2",
    ink: "#1f1e1d",
    accent: "#c2643e",
    border: "#e2e1db",
  },
  dark: {
    chrome: "#211e21",
    paper: "#2f2c2f",
    ink: "#e4dfda",
    accent: "#e4dfda",
    border: "#423e42",
  },
  black: {
    chrome: "#141414",
    paper: "#1b1b1b",
    ink: "#e8e8e8",
    accent: "#e4e4e4",
    border: "#323232",
  },
};

function PaletteSwatchCard({
  label,
  chrome,
  paper,
  ink,
  accent,
  border,
  selected,
  onSelect,
}: {
  label: string;
  chrome: string;
  paper: string;
  ink: string;
  accent: string;
  border: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={`group flex flex-col gap-1.5 rounded-lg border p-1.5 text-left transition-colors ${
        selected
          ? "border-primary bg-primary/8 ring-1 ring-primary/40"
          : "border-border/80 bg-transparent hover:border-foreground/30 hover:bg-muted/40"
      }`}
    >
      <div
        className="relative flex h-11 w-full overflow-hidden rounded-md border p-1"
        style={{ backgroundColor: chrome, borderColor: border }}
        aria-hidden="true"
      >
        <div
          className="flex h-full w-full flex-col justify-center gap-1 rounded-[4px] border px-2 py-1"
          style={{ backgroundColor: paper, borderColor: border }}
        >
          <span
            className="block h-1 w-3/4 rounded-full"
            style={{ backgroundColor: ink, opacity: 0.85 }}
          />
          <span
            className="block h-1 w-1/2 rounded-full"
            style={{ backgroundColor: ink, opacity: 0.35 }}
          />
        </div>
        <span
          className="absolute right-2 bottom-2 size-2 rounded-full"
          style={{ backgroundColor: accent }}
        />
        {selected && (
          <span
            className="absolute top-1.5 right-1.5 flex size-4 items-center justify-center rounded-full"
            style={{ backgroundColor: accent, color: paper }}
          >
            <Check className="size-2.5 stroke-[3]" />
          </span>
        )}
      </div>
      <span className="truncate px-0.5 text-xs font-medium text-foreground">
        {label}
      </span>
    </button>
  );
}

function ColorPaletteSetting({
  theme,
  setTheme,
}: {
  theme: ReaderTheme;
  setTheme: (patch: Partial<ReaderTheme>) => void;
}) {
  const resolved = useResolvedTheme(theme);
  const slot =
    resolved.mode === "dark" && resolved.pdfDarkContrast === "high"
      ? "black"
      : resolved.mode;
  const expectedAppearance = resolved.mode === "dark" ? "dark" : "light";
  const allForMode = allColorPalettes(theme.customPalettes).filter(
    (p) => p.appearance === expectedAppearance,
  );
  const readingPalettes = allForMode.filter((p) => p.category !== "paseo");
  const paseoPalettes = allForMode.filter((p) => p.category === "paseo");
  const active = resolveActiveColorPalette(resolved);
  const isCustomActive = !!active && !BUILTIN_PALETTE_IDS.has(active.id);
  const [showMore, setShowMore] = useState(
    () => active?.category === "paseo",
  );
  const [importing, setImporting] = useState(false);
  const [draft, setDraft] = useState("");
  const nativePreview = NATIVE_PREVIEW[slot];

  const selectPalette = (value: string) => {
    const next = { ...(theme.colorPalettes ?? {}) };
    if (value === DEFAULT_PALETTE_VALUE) delete next[slot];
    else next[slot] = value;
    setTheme({ colorPalettes: next });
  };

  const removeCustomPalette = () => {
    if (!active || !isCustomActive) return;
    const customPalettes = (theme.customPalettes ?? []).filter(
      (p) => p.id !== active.id,
    );
    const nextSlots = Object.fromEntries(
      Object.entries(theme.colorPalettes ?? {}).filter(
        ([, id]) => id !== active.id,
      ),
    );
    setTheme({ customPalettes, colorPalettes: nextSlots });
  };

  const handleImport = () => {
    try {
      const parsed = parsePaletteImportJSON(draft);
      if (!parsed.length) {
        toast.error(
          t(
            "未找到有效的主题配色 JSON（需包含 id、name、appearance 与 8 个 #rrggbb 色值）",
          ),
        );
        return;
      }
      const merged = new Map<string, ColorPalette>();
      for (const existing of theme.customPalettes ?? [])
        merged.set(existing.id, existing);
      for (const item of parsed) merged.set(item.id, item);
      const matching = parsed.find((p) => p.appearance === expectedAppearance);
      const nextSlots = { ...(theme.colorPalettes ?? {}) };
      if (matching) nextSlots[slot] = matching.id;
      setTheme({
        customPalettes: [...merged.values()],
        colorPalettes: nextSlots,
      });
      setDraft("");
      setImporting(false);
      toast.success(
        matching
          ? `${t("已导入并应用")} ${matching.name}`
          : `${t("已导入")} ${parsed.length} ${t("套配色")}`,
      );
    } catch {
      toast.error(t("JSON 格式无效，请粘贴 Paseo 主题对象或数组"));
    }
  };

  const renderPaletteCard = (palette: ColorPalette) => (
    <PaletteSwatchCard
      key={palette.id}
      label={palette.name}
      chrome={
        palette.colors.chrome ??
        (palette.appearance === "dark"
          ? palette.colors.background
          : palette.colors.raised)
      }
      paper={palette.colors.background}
      ink={palette.colors.foreground}
      accent={palette.colors.accent}
      border={palette.colors.border}
      selected={active?.id === palette.id}
      onSelect={() => selectPalette(palette.id)}
    />
  );

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <span id="color-palette-label" className="text-sm">
          {t("阅读配色")}
        </span>
        <div className="flex items-center gap-1.5">
          {active && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("恢复默认配色方案")}
              title={t("恢复默认配色方案")}
              onClick={() => selectPalette(DEFAULT_PALETTE_VALUE)}
            >
              <RotateCcw />
            </Button>
          )}
          {isCustomActive && (
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={t("删除当前自定义配色")}
              title={t("删除当前自定义配色")}
              onClick={removeCustomPalette}
            >
              <Trash2 />
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setImporting((v) => !v)}
          >
            <Plus className="size-3.5" />
            {t("导入")}
          </Button>
        </div>
      </div>

      <div
        role="group"
        aria-labelledby="color-palette-label"
        className="grid grid-cols-3 gap-2"
      >
        <PaletteSwatchCard
          label={t("原生默认")}
          chrome={nativePreview.chrome}
          paper={nativePreview.paper}
          ink={nativePreview.ink}
          accent={nativePreview.accent}
          border={nativePreview.border}
          selected={!active}
          onSelect={() => selectPalette(DEFAULT_PALETTE_VALUE)}
        />
        {readingPalettes.map(renderPaletteCard)}
      </div>

      {paseoPalettes.length > 0 && (
        <div className="space-y-2 pt-0.5">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ChevronDown
              className={`size-3.5 transition-transform ${showMore ? "rotate-180" : ""}`}
            />
            {t("更多编辑器配色（Paseo）")}
          </button>
          {showMore && (
            <div className="grid grid-cols-3 gap-2">
              {paseoPalettes.map(renderPaletteCard)}
            </div>
          )}
        </div>
      )}

      {importing && (
        <div className="space-y-2 rounded-md border border-border bg-muted/40 p-2.5">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            rows={4}
            placeholder='{"id":"my-theme","name":"My Theme","appearance":"dark","colors":{"chrome":"#1c1b19","background":"#272522","foreground":"#e2dcd1","raised":"#312e2a","control":"#3b3732","border":"#443f39","accent":"#d49b6a","mutedForeground":"#9e978b","ring":"#7a7267"}}'
            className="font-mono text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setImporting(false)}
            >
              {t("取消")}
            </Button>
            <Button type="button" size="sm" onClick={handleImport}>
              {t("导入配色")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function ThemeColorSetting({
  theme,
  setTheme,
  field,
}: {
  theme: ReaderTheme;
  setTheme: (patch: Partial<ReaderTheme>) => void;
  field: "brandColors" | "hoverColors";
}) {
  const { mode, defaultColor, customColor, hoverColor } = themeBrandColor(
    useResolvedTheme(theme),
  );
  const hover = field === "hoverColors";
  const id = hover ? "reader-hover-color" : "brand-color";
  const reset = hover ? t("恢复默认阅读悬停高亮色") : t("恢复默认主题色");
  const color = hover ? hoverColor : customColor;
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="text-sm">
        {hover ? t("阅读悬停高亮色") : t("主题色")}
      </label>
      <div className="flex items-center gap-2">
        {color && (
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={reset}
            title={reset}
            className="pointer-coarse:size-11"
            onClick={() => {
              const colors = Object.fromEntries(
                Object.entries(theme[field] ?? {}).filter(
                  ([key]) => key !== mode,
                ),
              );
              setTheme({ [field]: colors });
            }}
          >
            <RotateCcw />
          </Button>
        )}
        <Input
          key={mode}
          id={id}
          type="color"
          value={color ?? customColor ?? defaultColor}
          className="h-8 w-9 cursor-pointer p-[3px] pointer-coarse:size-11"
          onChange={(event) => {
            const next = event.currentTarget.value;
            if (validBrandColor(next))
              setTheme({ [field]: { ...theme[field], [mode]: next } });
          }}
        />
      </div>
    </div>
  );
}

const libraryModeOrder: LibraryMode[] = ["papers", "books"];

const showError = (error: unknown) =>
  toast.error(error instanceof Error ? error.message : String(error));

/** The 显示 tab of the settings dialog. */
export function DisplaySettings() {
  const { theme, setTheme, libraryPreferences } = useReaderStore();
  const paperPreferences =
    useReaderStore((s) => s.libraryPreferences.papers) || {};
  return (
    <>
      <section
        id="settings-appearance"
        className="space-y-4"
        data-settings-block
      >
        <h3 className="text-sm font-medium">{t("外观")}</h3>
        <AppearancePicker theme={theme} setTheme={setTheme} layout="settings" />
        <ColorPaletteSetting theme={theme} setTheme={setTheme} />
        <ThemeColorSetting
          field="brandColors"
          theme={theme}
          setTheme={setTheme}
        />
        <ThemeColorSetting
          field="hoverColors"
          theme={theme}
          setTheme={setTheme}
        />
        <div className="flex items-center justify-between gap-3 text-sm">
          <span id="motion-label">{t("动态效果")}</span>
          <Switch
            id="motion-enabled"
            aria-labelledby="motion-label"
            checked={theme.reducedMotion !== true}
            onCheckedChange={(enabled) => setTheme({ reducedMotion: !enabled })}
          />
        </div>
      </section>
      <section
        id="settings-primary-language"
        className="space-y-4"
        data-settings-block
      >
        <h3 className="text-sm font-medium">{t("语言")}</h3>
        <div className="flex items-center justify-between gap-3 text-sm">
          <div className="min-w-0">
            <span id="primary-language-label">{t("首语言")}</span>
            <p
              id="primary-language-description"
              className="text-xs text-muted-foreground"
            >
              {t(
                "界面也使用首语言显示。与首语言相同的文档不会翻译，也只保留原文和重排。",
              )}
            </p>
          </div>
          <Tabs
            className="shrink-0"
            value={theme.primaryLanguage === "en" ? "en" : "zh"}
            onValueChange={(value: unknown) => {
              if (value === "zh" || value === "en")
                choosePrimaryLanguage(value);
            }}
          >
            <TabsList
              aria-labelledby="primary-language-label"
              aria-describedby="primary-language-description"
            >
              {primaryLanguages.map((code) => (
                <TabsTrigger key={code} value={code}>
                  {primaryLanguageLabels[code]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </section>
      <section
        id="settings-library-display"
        className="space-y-4"
        data-settings-block
      >
        <h3 className="text-sm font-medium">
          {t("书库", { context: "settings" })}
        </h3>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span id="primary-library-label" className="shrink-0">
            {t("主要模式")}
          </span>
          <Tabs
            className="min-w-0"
            value={primaryLibraryMode(libraryPreferences)}
            onValueChange={(value: unknown) => {
              if (value !== "papers" && value !== "books") return;
              void updateLibraryPreferences({ primaryMode: value }).catch(
                showError,
              );
            }}
          >
            <TabsList
              aria-labelledby="primary-library-label"
              className="w-full"
            >
              {libraryModeOrder.map((mode) => (
                <TabsTrigger key={mode} value={mode}>
                  {libraryModes[mode].label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <div>
            <label id="bilingual-titles-label" htmlFor="bilingual-titles">
              {t("双语标题")}
            </label>
            <p
              id="bilingual-titles-description"
              className="text-xs text-muted-foreground"
            >
              {t("在原标题下显示已有译名，不会自动翻译。")}
            </p>
          </div>
          <Switch
            id="bilingual-titles"
            aria-labelledby="bilingual-titles-label"
            aria-describedby="bilingual-titles-description"
            checked={libraryPreferences.showBilingualTitles === true}
            onCheckedChange={(checked) =>
              void updateLibraryPreferences({
                showBilingualTitles: checked,
              }).catch(showError)
            }
          />
        </div>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span id="authors-label">{t("显示作者名称")}</span>
          <Switch
            aria-labelledby="authors-label"
            checked={paperPreferences.showAuthors !== false}
            onCheckedChange={(checked) =>
              void savePaperPreferences((prefs) => ({
                ...prefs,
                showAuthors: checked,
              }))
            }
          />
        </div>
        {libraryMode(libraryPreferences) === "papers" && (
          <fieldset>
            <legend className="mb-2 text-sm">{t("表格显示列")}</legend>
            <div className="grid grid-cols-4 gap-x-4 gap-y-3">
              {columnOrder(paperPreferences).map((column) => (
                <label
                  key={column}
                  htmlFor={`paper-column-${column}`}
                  className="flex min-w-0 items-center gap-2 text-sm"
                >
                  <Checkbox
                    id={`paper-column-${column}`}
                    checked={visibleColumns(paperPreferences).includes(column)}
                    onCheckedChange={(checked) =>
                      void savePaperPreferences((prefs) =>
                        showColumn(prefs, column, checked),
                      )
                    }
                  />
                  <span className="truncate">{tableColumnLabel(column)}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </section>
    </>
  );
}
