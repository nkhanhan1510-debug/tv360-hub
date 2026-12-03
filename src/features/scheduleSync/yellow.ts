/** Yellow-background detection for Sheets API colors (spec: HSV hue 40-70, sat >= 0.15, value >= 0.8). */
export interface SheetsColor {
  red?: number;
  green?: number;
  blue?: number;
}

export interface SheetsCellFormat {
  backgroundColor?: SheetsColor;
  backgroundColorStyle?: { rgbColor?: SheetsColor };
}

export function isYellow(color: SheetsColor | undefined | null): boolean {
  if (!color) return false;
  // The Sheets API omits zero-valued RGB fields.
  const r = color.red ?? 0;
  const g = color.green ?? 0;
  const b = color.blue ?? 0;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (max < 0.8 || delta === 0) return false;
  if (delta / max < 0.15) return false;
  let hue: number;
  if (max === r) hue = 60 * (((g - b) / delta) % 6);
  else if (max === g) hue = 60 * ((b - r) / delta + 2);
  else hue = 60 * ((r - g) / delta + 4);
  if (hue < 0) hue += 360;
  return hue >= 40 && hue <= 70;
}

/** Reads backgroundColorStyle.rgbColor first, then backgroundColor. */
export function isYellowFormat(fmt: SheetsCellFormat | undefined | null): boolean {
  if (!fmt) return false;
  return isYellow(fmt.backgroundColorStyle?.rgbColor ?? fmt.backgroundColor);
}
