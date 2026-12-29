import { expect, it } from "vitest";
import { defaultTheme } from "@neoread/core";
import { pdfObjectColors } from "./pdf-dark-mode";

it("maps solid paper and ink once per palette and keeps transparent colors", () => {
  const theme = { ...defaultTheme, mode: "dark" as const };
  const colors = pdfObjectColors(theme)!;
  expect(colors.mapColor("#ffffff")).toBe(colors.background);
  expect(colors.mapColor("#000000")).toBe(colors.foreground);
  expect(colors.mapColor("transparent")).toBe("transparent");
  expect(pdfObjectColors({ ...theme })).toBe(colors);
  expect(pdfObjectColors({ ...theme, mode: "light" })).toBeNull();
  expect(
    pdfObjectColors({ ...theme, pdfDarkContrast: "high" })!.mapColor("#000000"),
  ).toBe("#ffffff");

  const mocha = pdfObjectColors({
    ...theme,
    colorPalettes: { dark: "catppuccin-mocha" },
  })!;
  expect(mocha).not.toBe(colors);
  expect(mocha.background).toBe("#1e1e2e");
  expect(mocha.foreground).toBe("#cdd6f4");
  expect(mocha.mapColor("#ffffff")).toBe("#1e1e2e");
  expect(mocha.mapColor("#000000")).toBe("#cdd6f4");

  // Sepia and custom light palettes tint PDF paper and soften black ink natively.
  const matcha = pdfObjectColors({
    ...defaultTheme,
    mode: "sepia",
    colorPalettes: { sepia: "matcha-paper" },
  })!;
  expect(matcha.background).toBe("#edf2ea");
  expect(matcha.foreground).toBe("#2d3830");
  expect(matcha.mapColor("#ffffff")).toBe("#edf2ea");
  expect(matcha.mapColor("#000000")).toBe("#2d3830");
  expect(matcha.mapColor("#0066cc")).not.toBe("#2d3830");
});
