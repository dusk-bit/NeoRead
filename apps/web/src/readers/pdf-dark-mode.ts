import { resolveActiveColorPalette, type ReaderTheme } from "@neoread/core";

/** "soft" is graphite, recolored onto the dark theme's warm surface; "high" is pure black. */
export type PDFDarkContrast = "high" | "soft";

export interface PDFDarkTint {
  background: string;
  foreground: string;
}

/** Lightness of recolored paper and ink. */
const lightness = {
  high: [0, 1],
  soft: [0.18, 0.86],
} satisfies Record<PDFDarkContrast, [number, number]>;

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

/** Tinted paper and ink, replacing the neutral grays at the lightness ends. */
const defaultTints: Partial<Record<PDFDarkContrast, PDFDarkTint>> = {
  soft: { background: "#2f2c2f", foreground: "#dcd7d2" },
};
const tintTables = new Map<string, Uint8Array[] | null>();
/** Per-channel lookup from a neutral recolored value to the tinted one. */
function tintChannels(contrast: PDFDarkContrast, customTint?: PDFDarkTint) {
  const tint = customTint ?? defaultTints[contrast];
  const key = tint ? `${contrast}:${tint.background}:${tint.foreground}` : contrast;
  if (tintTables.has(key)) return tintTables.get(key)!;
  const [paper, ink] = lightness[contrast].map((value) => value * 255);
  const tables = tint
    ? (() => {
        const paperRgb = hexToRgb(tint.background);
        const inkRgb = hexToRgb(tint.foreground);
        return [0, 1, 2].map((channel) =>
          Uint8Array.from({ length: 256 }, (_, value) =>
            Math.max(
              0,
              Math.min(
                255,
                Math.round(
                  paperRgb[channel] +
                    ((inkRgb[channel] - paperRgb[channel]) * (value - paper)) /
                      (ink - paper),
                ),
              ),
            ),
          ),
        );
      })()
    : null;
  tintTables.set(key, tables);
  return tables;
}

export function pdfDarkPalette(
  contrast: PDFDarkContrast = "soft",
  customTint?: PDFDarkTint,
) {
  if (customTint) return customTint;
  return contrast === "high"
    ? { background: "#000000", foreground: "#ffffff" }
    : { background: "#2f2c2f", foreground: "#dcd7d2" };
}

export interface PDFDarkRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rgbToHsl(r: number, g: number, b: number) {
  ((r /= 255), (g /= 255), (b /= 255));
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  let h = 0;
  const l = (max + min) / 2;
  let s = 0;
  if (delta) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h /= 6;
    if (h < 0) h++;
  }
  return { h, s, l };
}

function hslToRgb(h: number, s: number, l: number) {
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const section = h * 6;
  const x = chroma * (1 - Math.abs((section % 2) - 1));
  const [r, g, b] =
    section < 1
      ? [chroma, x, 0]
      : section < 2
        ? [x, chroma, 0]
        : section < 3
          ? [0, chroma, x]
          : section < 4
            ? [0, x, chroma]
            : section < 5
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const m = l - chroma / 2;
  return [r, g, b].map((channel) => Math.round((channel + m) * 255));
}

/** Adapt grayscale to the selected contrast while preserving colored hues. */
export function adaptPDFColor(
  r: number,
  g: number,
  b: number,
  contrast: PDFDarkContrast = "soft",
  customTint?: PDFDarkTint,
) {
  const { h, s, l } = rgbToHsl(r, g, b);
  const [paper, ink] = lightness[contrast];
  let nextL = paper + (ink - paper) * (1 - l);
  // HSL saturation is unstable near white. Use absolute chroma and a smooth
  // transition so barely tinted antialiasing pixels cannot become bright halos.
  const chroma = Math.max(r, g, b) - Math.min(r, g, b);
  const weight = Math.max(0, Math.min(1, (chroma - 12) / 36));
  nextL += weight * (Math.min(0.87, Math.max(0.64, nextL)) - nextL);
  const rgb = hslToRgb(
    h,
    s * weight,
    contrast === "high" ? nextL : Math.min(ink, Math.max(paper, nextL)),
  );
  const tint = tintChannels(contrast, customTint);
  return tint ? rgb.map((value, channel) => tint[channel][value]) : rgb;
}

/** Consumed by the pinned PDF.js patch, entirely on the renderer thread. */
export interface PDFObjectColors {
  background: string;
  foreground: string;
  mapColor: (color: string) => string;
}
const palettes = new Map<string, PDFObjectColors>();
export function pdfObjectColors(theme: ReaderTheme): PDFObjectColors | null {
  if (theme.mode !== "dark") return null;
  const contrast = theme.pdfDarkContrast ?? "soft";
  const active = resolveActiveColorPalette(theme);
  const customTint: PDFDarkTint | undefined = active
    ? { background: active.colors.background, foreground: active.colors.foreground }
    : undefined;
  const key = customTint
    ? `${contrast}:${customTint.background}:${customTint.foreground}`
    : contrast;
  let palette = palettes.get(key);
  if (!palette) {
    const colors = new Map<string, string>();
    palette = {
      ...pdfDarkPalette(contrast, customTint),
      mapColor(color) {
        const cached = colors.get(color);
        if (cached) return cached;
        // PDF.js normalizes solid drawing colors to hex. Patterns and images
        // are separate drawing objects and must not be flattened/recolored.
        if (!/^#[0-9a-f]{6}$/i.test(color)) return color;
        const rgb = [1, 3, 5].map((offset) =>
          parseInt(color.slice(offset, offset + 2), 16),
        );
        const mapped = adaptPDFColor(
          rgb[0],
          rgb[1],
          rgb[2],
          contrast,
          customTint,
        );
        const result =
          "#" +
          mapped
            .map((channel) => channel.toString(16).padStart(2, "0"))
            .join("");
        // Bound cache growth for PDFs with thousands of individually colored paths.
        if (colors.size < 4096) colors.set(color, result);
        return result;
      },
    };
    palettes.set(key, palette);
  }
  return palette;
}
