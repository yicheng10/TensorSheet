import { formatRangeA1, parseA1Range } from '../../types/tensor';

export interface ChartPreset {
  id: string;
  nameEn: string;
  nameZh: string;
  descEn: string;
  descZh: string;
  /** Whether the template exposes explicit `x` and `y` variables vs a single `data` variable. */
  vars: 'xy' | 'data';
  buildCode: (range?: string | null) => string;
}

/**
 * Derive smart initial `x` / `y` Python expressions from an optional A1 range:
 * - Multi-column range (e.g. A2:B10): splits first two columns into `x` and `y`.
 * - Single-column / single-row multi-cell range (e.g. B2:B10): keeps `x = None` (auto 1..N) and assigns `y`.
 * - Single cell or empty (e.g. A1 or null): leaves `x = None`, `y = None` so user can pick separately.
 */
function resolveXYExpressions(range?: string | null): { xExpr: string; yExpr: string; titleRange: string } {
  if (!range) return { xExpr: 'None', yExpr: 'None', titleRange: 'Custom' };
  const parsed = parseA1Range(range);
  if (!parsed) return { xExpr: 'None', yExpr: `r('${range}', flat=True)`, titleRange: range };
  const { x1, y1, x2, y2, sheetZ } = parsed;
  const zSuffix = sheetZ ? `#${sheetZ}` : '';
  const cols = x2 - x1 + 1;
  const rows = y2 - y1 + 1;
  if (cols === 1 && rows === 1) {
    return { xExpr: 'None', yExpr: 'None', titleRange: 'Custom' };
  }
  if (cols >= 2 && rows >= 2) {
    const xRng = `${formatRangeA1(x1, y1, x1, y2)}${zSuffix}`;
    const yRng = `${formatRangeA1(x1 + 1, y1, x1 + 1, y2)}${zSuffix}`;
    return {
      xExpr: `r('${xRng}', flat=True)`,
      yExpr: `r('${yRng}', flat=True)`,
      titleRange: range,
    };
  }
  return {
    xExpr: 'None',
    yExpr: `r('${range}', flat=True)`,
    titleRange: range,
  };
}

function resolveDataExpression(range?: string | null, flat = false): { dataExpr: string; titleRange: string } {
  if (!range) return { dataExpr: 'None', titleRange: 'Custom' };
  const parsed = parseA1Range(range);
  if (parsed && parsed.x1 === parsed.x2 && parsed.y1 === parsed.y2) {
    return { dataExpr: 'None', titleRange: 'Custom' };
  }
  return {
    dataExpr: flat ? `r('${range}', flat=True)` : `r('${range}')`,
    titleRange: range,
  };
}

/** Curated Matplotlib presets (8 essential templates, strictly < 10). */
export const CHART_PRESETS: ChartPreset[] = [
  {
    id: 'line',
    nameEn: 'Line Plot',
    nameZh: '折線圖',
    descEn: 'Separate X / Y trend curve with markers',
    descZh: '可獨立指定 X / Y 的趨勢折線圖',
    vars: 'xy',
    buildCode: (rng) => {
      const { xExpr, yExpr, titleRange } = resolveXYExpressions(rng);
      return (
        `# Data (use Pick X / Pick Y buttons or edit r('...') directly)\n` +
        `x = ${xExpr}  # Optional X range (None = 1..N)\n` +
        `y = ${yExpr}  # Y values\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
        `if y is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick Y (and optional X) range below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    yv = np.asarray(y, dtype=float).ravel()\n` +
        `    xv = np.arange(1, len(yv) + 1) if x is None else np.asarray(x, dtype=float).ravel()\n` +
        `    n = min(len(xv), len(yv))\n` +
        `    m = np.isfinite(xv[:n]) & np.isfinite(yv[:n])\n` +
        `    ax.plot(xv[:n][m], yv[:n][m], marker='o', linewidth=2)\n` +
        `    ax.set_xlabel('X')\n` +
        `    ax.set_ylabel('Y')\n` +
        `    ax.set_title('Line Plot (${titleRange})')\n` +
        `    ax.grid(True, alpha=0.3)\n` +
        `fig`
      );
    },
  },
  {
    id: 'scatter',
    nameEn: 'Scatter Plot',
    nameZh: '散佈圖',
    descEn: 'Separate X & Y ranges scatter plot',
    descZh: '可分別框選 X、Y 範圍的散佈點圖',
    vars: 'xy',
    buildCode: (rng) => {
      const { xExpr, yExpr, titleRange } = resolveXYExpressions(rng);
      return (
        `# Data (use Pick X / Pick Y buttons or edit r('...') directly)\n` +
        `x = ${xExpr}\n` +
        `y = ${yExpr}\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
        `if y is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick X and Y ranges below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    yv = np.asarray(y, dtype=float).ravel()\n` +
        `    xv = np.arange(1, len(yv) + 1) if x is None else np.asarray(x, dtype=float).ravel()\n` +
        `    n = min(len(xv), len(yv))\n` +
        `    m = np.isfinite(xv[:n]) & np.isfinite(yv[:n])\n` +
        `    ax.scatter(xv[:n][m], yv[:n][m], s=42, alpha=0.85)\n` +
        `    ax.set_xlabel('X')\n` +
        `    ax.set_ylabel('Y')\n` +
        `    ax.set_title('Scatter Plot (${titleRange})')\n` +
        `    ax.grid(True, alpha=0.3)\n` +
        `fig`
      );
    },
  },
  {
    id: 'scatter_fit',
    nameEn: 'Scatter + Linear Fit',
    nameZh: '散佈＋線性迴歸',
    descEn: 'Separate X & Y with trendline & R²',
    descZh: '獨立 X / Y 散佈圖附趨勢線與 R²',
    vars: 'xy',
    buildCode: (rng) => {
      const { xExpr, yExpr, titleRange } = resolveXYExpressions(rng);
      return (
        `# Data (use Pick X / Pick Y buttons or edit r('...') directly)\n` +
        `x = ${xExpr}\n` +
        `y = ${yExpr}\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
        `if y is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick X and Y ranges below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    yv = np.asarray(y, dtype=float).ravel()\n` +
        `    xv = np.arange(1, len(yv) + 1) if x is None else np.asarray(x, dtype=float).ravel()\n` +
        `    n = min(len(xv), len(yv))\n` +
        `    m = np.isfinite(xv[:n]) & np.isfinite(yv[:n])\n` +
        `    xv, yv = xv[:n][m], yv[:n][m]\n` +
        `    if len(xv) < 2:\n` +
        `        ax.text(0.5, 0.5, 'Need at least 2 valid numeric (X, Y) points', ha='center', va='center')\n` +
        `        ax.set_axis_off()\n` +
        `    else:\n` +
        `        res = stats.linregress(xv, yv)\n` +
        `        xs = np.linspace(xv.min(), xv.max(), 100)\n` +
        `        ax.scatter(xv, yv, s=40, alpha=0.8, label='Data')\n` +
        `        ax.plot(xs, res.slope * xs + res.intercept, 'r--', linewidth=2,\n` +
        `                label=f'y={res.slope:.3g}x+{res.intercept:.3g} (R²={res.rvalue**2:.3f})')\n` +
        `        ax.set_xlabel('X')\n` +
        `        ax.set_ylabel('Y')\n` +
        `        ax.set_title('Linear Fit (${titleRange})')\n` +
        `        ax.legend(fontsize=8)\n` +
        `        ax.grid(True, alpha=0.3)\n` +
        `fig`
      );
    },
  },
  {
    id: 'bar',
    nameEn: 'Bar Chart',
    nameZh: '長條圖',
    descEn: 'Compare values or column means',
    descZh: '數值或各欄平均比較',
    vars: 'data',
    buildCode: (rng) => {
      const { dataExpr, titleRange } = resolveDataExpression(rng, false);
      return (
        `# Data (use Pick Data button or edit r('...') directly)\n` +
        `data = ${dataExpr}\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
        `if data is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick Data range below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    arr = np.asarray(data, dtype=float)\n` +
        `    vals = np.nanmean(arr, axis=0) if (arr.ndim == 2 and arr.shape[0] > 1 and arr.shape[1] > 1) else arr.ravel()\n` +
        `    vals = np.nan_to_num(vals, nan=0.0)\n` +
        `    ax.bar(np.arange(1, len(vals) + 1), vals, width=0.65, alpha=0.88)\n` +
        `    ax.set_xlabel('Item')\n` +
        `    ax.set_ylabel('Value')\n` +
        `    ax.set_title('Bar Chart (${titleRange})')\n` +
        `    ax.grid(True, axis='y', alpha=0.3)\n` +
        `fig`
      );
    },
  },
  {
    id: 'hist',
    nameEn: 'Histogram',
    nameZh: '直方圖',
    descEn: 'Value distribution & mean line',
    descZh: '數值分布與平均值虛線',
    vars: 'data',
    buildCode: (rng) => {
      const { dataExpr, titleRange } = resolveDataExpression(rng, true);
      return (
        `# Data (use Pick Data button or edit r('...') directly)\n` +
        `data = ${dataExpr}\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
        `if data is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick Data range below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    raw = np.asarray(data, dtype=float).ravel()\n` +
        `    vals = raw[np.isfinite(raw)]\n` +
        `    if len(vals) == 0:\n` +
        `        ax.text(0.5, 0.5, 'No finite numeric values in selected range', ha='center', va='center')\n` +
        `        ax.set_axis_off()\n` +
        `    else:\n` +
        `        ax.hist(vals, bins='auto', alpha=0.82, edgecolor='white')\n` +
        `        ax.axvline(np.mean(vals), color='crimson', linestyle='--', linewidth=1.8, label=f'Mean = {np.mean(vals):.3g}')\n` +
        `        ax.legend(fontsize=8)\n` +
        `        ax.set_xlabel('Value')\n` +
        `        ax.set_ylabel('Count')\n` +
        `        ax.set_title('Histogram (${titleRange})')\n` +
        `        ax.grid(True, axis='y', alpha=0.3)\n` +
        `fig`
      );
    },
  },
  {
    id: 'box',
    nameEn: 'Box Plot',
    nameZh: '箱形圖',
    descEn: 'Distribution across columns',
    descZh: '各欄四分位數與離群值',
    vars: 'data',
    buildCode: (rng) => {
      const { dataExpr, titleRange } = resolveDataExpression(rng, false);
      return (
        `# Data (use Pick Data button or edit r('...') directly)\n` +
        `data = ${dataExpr}\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
        `if data is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick Data range below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    arr = np.asarray(data, dtype=float)\n` +
        `    cols = [arr[np.isfinite(arr)]] if arr.ndim == 1 else [arr[:, i][np.isfinite(arr[:, i])] for i in range(arr.shape[1])]\n` +
        `    cols = [c for c in cols if len(c) > 0]\n` +
        `    if not cols:\n` +
        `        ax.text(0.5, 0.5, 'No finite numeric values in selected range', ha='center', va='center')\n` +
        `        ax.set_axis_off()\n` +
        `    else:\n` +
        `        ax.boxplot(cols, tick_labels=[f'C{i+1}' for i in range(len(cols))])\n` +
        `        ax.set_ylabel('Value')\n` +
        `        ax.set_title('Box Plot (${titleRange})')\n` +
        `        ax.grid(True, axis='y', alpha=0.3)\n` +
        `fig`
      );
    },
  },
  {
    id: 'heatmap',
    nameEn: 'Heatmap (2D Matrix)',
    nameZh: '熱力圖 (2D 矩陣)',
    descEn: 'Color-mapped 2D matrix',
    descZh: '二維數值矩陣色階熱力圖',
    vars: 'data',
    buildCode: (rng) => {
      const { dataExpr, titleRange } = resolveDataExpression(rng, false);
      return (
        `# Data (use Pick Data button or edit r('...') directly)\n` +
        `data = ${dataExpr}\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.7), dpi=150)\n` +
        `if data is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick a 2D Data range below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    mat = np.asarray(data, dtype=float)\n` +
        `    if mat.ndim == 1:\n` +
        `        mat = mat.reshape(1, -1)\n` +
        `    im = ax.imshow(mat, cmap='viridis', aspect='auto')\n` +
        `    ax.set_title('Heatmap (${titleRange})')\n` +
        `    fig.colorbar(im, ax=ax)\n` +
        `fig`
      );
    },
  },
  {
    id: 'multi_line',
    nameEn: 'Multi-Series Line',
    nameZh: '多曲線比較',
    descEn: 'Plot each column as a curve',
    descZh: '每欄繪製為獨立曲線並顯示圖例',
    vars: 'data',
    buildCode: (rng) => {
      const { dataExpr, titleRange } = resolveDataExpression(rng, false);
      return (
        `# Data (use Pick Data button or edit r('...') directly)\n` +
        `data = ${dataExpr}\n\n` +
        `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
        `if data is None:\n` +
        `    ax.text(0.5, 0.5, 'Pick a multi-column Data range below, then click Run', ha='center', va='center')\n` +
        `    ax.set_axis_off()\n` +
        `else:\n` +
        `    arr = np.asarray(data, dtype=float)\n` +
        `    if arr.ndim == 1:\n` +
        `        arr = arr.reshape(-1, 1)\n` +
        `    xv = np.arange(1, arr.shape[0] + 1)\n` +
        `    for i in range(arr.shape[1]):\n` +
        `        ax.plot(xv, arr[:, i], marker='o', markersize=4, linewidth=1.8, label=f'Series {i+1}')\n` +
        `    ax.set_xlabel('Row')\n` +
        `    ax.set_ylabel('Value')\n` +
        `    ax.set_title('Multi-Series (${titleRange})')\n` +
        `    ax.legend(fontsize=8)\n` +
        `    ax.grid(True, alpha=0.3)\n` +
        `fig`
      );
    },
  },
];

export type SimpleChartType = 'bar' | 'barh' | 'line' | 'pie';

export interface SimpleChartConfig {
  type: SimpleChartType;
  range: string;
  title: string;
  xLabel: string;
  yLabel: string;
}

export interface SimpleChartTypeOption {
  id: SimpleChartType;
  nameEn: string;
  nameZh: string;
  descEn: string;
  descZh: string;
}

export const SIMPLE_CHART_TYPES: SimpleChartTypeOption[] = [
  {
    id: 'bar',
    nameEn: 'Bar Chart',
    nameZh: '長條圖',
    descEn: 'Compare categories or scores side by side',
    descZh: '比較各項目或成績高低（支援文字名稱＋數值）',
  },
  {
    id: 'barh',
    nameEn: 'Horizontal Bar',
    nameZh: '橫條圖',
    descEn: 'Great for long category or student names',
    descZh: '適合項目名稱或姓名較長的橫向排名比較',
  },
  {
    id: 'line',
    nameEn: 'Line Chart',
    nameZh: '折線圖',
    descEn: 'Track changes across weeks, months, or exams',
    descZh: '追蹤各月份、各次段考或時間趨勢變化',
  },
  {
    id: 'pie',
    nameEn: 'Pie Chart',
    nameZh: '圓餅圖',
    descEn: 'Show percentage share of each category',
    descZh: '呈現各項目費用或人數佔比百分比',
  },
];

const SIMPLE_CHART_HEADER = '# @ts-simple-chart:';

function pyStr(s: string): string {
  return JSON.stringify(s);
}

/**
 * Generate a clean, label-aware Matplotlib script for Standard Mode users.
 * Automatically handles 2-column (Label + Value), single-column, and header rows!
 */
export function buildSimpleChartCode(cfg: SimpleChartConfig): string {
  const metaJson = JSON.stringify({
    type: cfg.type,
    range: cfg.range,
    title: cfg.title,
    xLabel: cfg.xLabel,
    yLabel: cfg.yLabel,
  });
  const rng = cfg.range.trim();
  const titleLit = pyStr(cfg.title || '');
  const xLit = pyStr(cfg.xLabel || '');
  const yLit = pyStr(cfg.yLabel || '');

  const commonExtract =
    `${SIMPLE_CHART_HEADER} ${metaJson}\n` +
    `raw_data = r(${pyStr(rng)}, dtype=object)\n` +
    `fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)\n` +
    `def _to_num(v):\n` +
    `    try:\n` +
    `        if v is None or isinstance(v, bool): return None\n` +
    `        f = float(v)\n` +
    `        return f if np.isfinite(f) else None\n` +
    `    except Exception:\n` +
    `        return None\n` +
    `arr = np.asarray(raw_data, dtype=object)\n` +
    `if arr.ndim == 0:\n` +
    `    arr = arr.reshape(1, 1)\n` +
    `elif arr.ndim == 1:\n` +
    `    arr = arr.reshape(-1, 1)\n` +
    `labels, vals = [], []\n` +
    `auto_x, auto_y = ${xLit}, ${yLit}\n` +
    `if arr.shape[1] >= 2:\n` +
    `    start_r = 0\n` +
    `    if arr.shape[0] >= 2 and _to_num(arr[0, 1]) is None:\n` +
    `        if not auto_x and arr[0, 0] is not None: auto_x = str(arr[0, 0])\n` +
    `        if not auto_y and arr[0, 1] is not None: auto_y = str(arr[0, 1])\n` +
    `        start_r = 1\n` +
    `    for row in arr[start_r:]:\n` +
    `        num = _to_num(row[1])\n` +
    `        if num is not None:\n` +
    `            lbl = str(row[0]).strip() if row[0] is not None and str(row[0]).strip() else str(len(labels) + 1)\n` +
    `            labels.append(lbl)\n` +
    `            vals.append(num)\n` +
    `else:\n` +
    `    flat_items = arr.ravel().tolist()\n` +
    `    start_i = 1 if (len(flat_items) >= 2 and _to_num(flat_items[0]) is None) else 0\n` +
    `    if start_i == 1 and not auto_y and flat_items[0] is not None: auto_y = str(flat_items[0])\n` +
    `    for item in flat_items[start_i:]:\n` +
    `        num = _to_num(item)\n` +
    `        if num is not None:\n` +
    `            labels.append(str(len(labels) + 1))\n` +
    `            vals.append(num)\n` +
    `if not vals:\n` +
    `    ax.text(0.5, 0.5, 'No numeric data in selected range', ha='center', va='center')\n` +
    `    ax.set_axis_off()\n` +
    `else:\n`;

  if (cfg.type === 'pie') {
    return (
      commonExtract +
      `    pos_pairs = [(l, v) for l, v in zip(labels, vals) if v > 0]\n` +
      `    if not pos_pairs:\n` +
      `        ax.text(0.5, 0.5, 'Pie chart requires positive values', ha='center', va='center')\n` +
      `        ax.set_axis_off()\n` +
      `    else:\n` +
      `        pl, pv = zip(*pos_pairs)\n` +
      `        ax.pie(pv, labels=pl, autopct='%1.1f%%', startangle=90)\n` +
      `        ax.axis('equal')\n` +
      `        if ${titleLit}: ax.set_title(${titleLit})\n` +
      `fig`
    );
  }

  if (cfg.type === 'barh') {
    return (
      commonExtract +
      `    y_pos = np.arange(len(vals))\n` +
      `    ax.barh(y_pos, vals, color='#2563eb', alpha=0.88)\n` +
      `    ax.set_yticks(y_pos)\n` +
      `    ax.set_yticklabels(labels)\n` +
      `    ax.invert_yaxis()\n` +
      `    if auto_y: ax.set_xlabel(auto_y)\n` +
      `    if auto_x: ax.set_ylabel(auto_x)\n` +
      `    if ${titleLit}: ax.set_title(${titleLit})\n` +
      `    ax.grid(True, axis='x', alpha=0.3)\n` +
      `fig`
    );
  }

  if (cfg.type === 'line') {
    return (
      commonExtract +
      `    x_pos = np.arange(len(vals))\n` +
      `    ax.plot(x_pos, vals, marker='o', linewidth=2.2, color='#2563eb')\n` +
      `    ax.set_xticks(x_pos)\n` +
      `    ax.set_xticklabels(labels, rotation=25 if len(labels) > 6 else 0)\n` +
      `    if auto_x: ax.set_xlabel(auto_x)\n` +
      `    if auto_y: ax.set_ylabel(auto_y)\n` +
      `    if ${titleLit}: ax.set_title(${titleLit})\n` +
      `    ax.grid(True, alpha=0.3)\n` +
      `fig`
    );
  }

  // Default: bar
  return (
    commonExtract +
    `    x_pos = np.arange(len(vals))\n` +
    `    ax.bar(x_pos, vals, width=0.62, color='#2563eb', alpha=0.88)\n` +
    `    ax.set_xticks(x_pos)\n` +
    `    ax.set_xticklabels(labels, rotation=25 if len(labels) > 6 else 0)\n` +
    `    if auto_x: ax.set_xlabel(auto_x)\n` +
    `    if auto_y: ax.set_ylabel(auto_y)\n` +
    `    if ${titleLit}: ax.set_title(${titleLit})\n` +
    `    ax.grid(True, axis='y', alpha=0.3)\n` +
    `fig`
  );
}

export function parseSimpleChartConfig(code: string): SimpleChartConfig | null {
  if (!code) return null;
  const firstLine = code.split(/\r?\n/, 1)[0]?.trim() || '';
  if (!firstLine.startsWith(SIMPLE_CHART_HEADER)) return null;
  try {
    const parsed = JSON.parse(firstLine.slice(SIMPLE_CHART_HEADER.length).trim()) as Partial<SimpleChartConfig>;
    if (!parsed || !parsed.type || !['bar', 'barh', 'line', 'pie'].includes(parsed.type)) return null;
    return {
      type: parsed.type,
      range: typeof parsed.range === 'string' ? parsed.range : 'A1:B6',
      title: typeof parsed.title === 'string' ? parsed.title : '',
      xLabel: typeof parsed.xLabel === 'string' ? parsed.xLabel : '',
      yLabel: typeof parsed.yLabel === 'string' ? parsed.yLabel : '',
    };
  } catch {
    return null;
  }
}

export function extractFirstRangeFromCode(code: string): string | null {
  const m = /\br\(\s*['"]([^'"]+)['"]/.exec(code);
  return m ? m[1] : null;
}

/**
 * Replace (or prepend) a top-level variable assignment (`x = ...`, `y = ...`, `data = ...`)
 * in a chart script while preserving inline comments cleanly.
 */
export function assignRangeVarInCode(
  code: string,
  varName: 'x' | 'y' | 'data',
  rangeStr: string,
  flat: boolean,
): string {
  const expr = flat ? `r('${rangeStr}', flat=True)` : `r('${rangeStr}')`;
  const re = new RegExp(`^([ \\t]*${varName}[ \\t]*=[ \\t]*)([^#\\r\\n]*)(.*)$`, 'm');
  if (re.test(code)) {
    return code.replace(re, (_m, prefix: string, _oldVal: string, comment: string) =>
      comment ? `${prefix}${expr}  ${comment.trimStart()}` : `${prefix}${expr}`,
    );
  }
  return `${varName} = ${expr}\n${code}`;
}
