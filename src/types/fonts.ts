export interface FontPreset {
  id: string;
  label: string;
  value: string;
  isCustom?: boolean;
}

export const CURATED_FONTS: FontPreset[] = [
  {
    id: 'mono',
    label: 'JetBrains Mono',
    value: '"JetBrains Mono", Consolas, ui-monospace, monospace',
  },
  {
    id: 'sans',
    label: 'Inter / System Sans',
    value: 'Inter, "Segoe UI", "Microsoft JhengHei", sans-serif',
  },
  {
    id: 'jhenghei',
    label: '微軟正黑體 (JhengHei)',
    value: '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif',
  },
  {
    id: 'notosans',
    label: '思源黑體 (Noto Sans TC)',
    value: '"Noto Sans TC", "Microsoft JhengHei", sans-serif',
  },
  {
    id: 'serif',
    label: 'Georgia Serif',
    value: 'Georgia, "Noto Serif TC", serif',
  },
];

export const DEFAULT_UI_FONT = CURATED_FONTS[1].value;
export const DEFAULT_GRID_FONT = CURATED_FONTS[0].value;

export function formatCustomFontValue(name: string): string {
  const clean = name.trim().replace(/["']/g, '');
  return `"${clean}", "Microsoft JhengHei", sans-serif`;
}

export function buildFontOptions(customFonts: string[]): FontPreset[] {
  const out: FontPreset[] = [...CURATED_FONTS];
  const seen = new Set(out.map((f) => f.label.toLowerCase()));
  for (const raw of customFonts) {
    const clean = raw.trim().replace(/["']/g, '');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: `custom:${key}`,
      label: clean,
      value: formatCustomFontValue(clean),
      isCustom: true,
    });
  }
  return out;
}
