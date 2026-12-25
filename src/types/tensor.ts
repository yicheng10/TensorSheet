export interface AxisDef {
  id: string;
  name: string;
  unit?: string;
  coords?: Array<number | string>;
}

export interface CellBorder {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
  color: string;
  width: number;
}

export interface CellStyle {
  fontFamily?: string | null;
  fontSize?: number | null;
  bold?: boolean;
  italic?: boolean;
  color?: string | null;
  fill?: string | null;
  align?: 'left' | 'center' | 'right' | null;
  border?: CellBorder | null;
}

export interface CellStylePatch {
  fontFamily?: string | null;
  fontSize?: number | null;
  bold?: boolean;
  italic?: boolean;
  color?: string | null;
  fill?: string | null;
  align?: 'left' | 'center' | 'right' | null;
  border?: Partial<CellBorder> | null;
}

export interface CellRef {
  scope: number[]; // [z, d4, d5, ...]
  range: string;   // "A1:C4" or "B2"
}

export interface ArrayPreview {
  shape: number[];
  columns?: string[] | null;
  rows: Array<Array<number | string | boolean | null>>;
}

export interface CellData {
  pos: number[];
  kind: 'value' | 'py_formula' | 'excel_formula';
  raw: number | string | boolean | null;
  cachedValue: number | string | boolean | null;
  cachedType?: 'scalar' | 'array' | 'dataframe' | 'error' | null;
  cachedPreview?: ArrayPreview | null;
  spill?: boolean;
  spilledFrom?: string | null;
  refs: CellRef[];
  dirty: boolean;
  lastError?: string | null;
  style?: string | null;
}

export interface ChartPanelState {
  mode: 'floating' | 'docked';
  dockArea: 'right' | 'bottom';
  x: number;
  y: number;
  w: number;
  h: number;
  pinned: boolean;
  minimized: boolean;
}

export interface ChartData {
  id: string;
  title: string;
  contextDrawer: number[];
  contextSheetZ: number;
  code: string;
  refs: CellRef[];
  dirty: boolean;
  panelState: ChartPanelState;
  format: 'png' | 'svg';
  imageData?: string | null;
  stdout?: string;
  lastError?: string | null;
}

export interface MacroData {
  id: string;
  name: string;
  pinnedToToolbar: boolean;
  code: string;
}

export interface WorkbookMeta {
  title: string;
  createdAt: string;
  maxDim: number;
}

export interface FreezePane {
  rows: number;
  cols: number;
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

export interface WorkbookState {
  schemaVersion: string;
  meta: WorkbookMeta;
  axes: AxisDef[];
  explicitExtents: Record<string, number>;
  minZCount: number;
  frozenPanes?: Record<string, FreezePane>;
  styles: Record<string, CellStyle>;
  cells: CellData[];
  charts: ChartData[];
  macros: MacroData[];
  currentFilePath?: string | null;
  canUndo?: boolean | null;
  canRedo?: boolean | null;
  undoLabel?: string | null;
  redoLabel?: string | null;
}

export interface DirtyReport {
  dirtyCells: string[];
  dirtyCharts: string[];
}

export interface NavEntry {
  d0: number;
  d1: number;
  d2: number;
  v0: number;
  v1: number;
  v2: number;
}

export interface KernelHealth {
  alive: boolean;
  state: 'idle' | 'busy' | 'restarting' | string;
  python: string;
  cjkFont?: string;
  packages: Record<string, string>;
  error?: string;
}

// ---------------------------------------------------------------------------
// Coordinate & A1 helpers
// ---------------------------------------------------------------------------

export function colToIndex(col: string): number {
  let res = 0;
  for (const ch of col.toUpperCase()) {
    res = res * 26 + (ch.charCodeAt(0) - 64);
  }
  return res;
}

export function indexToCol(idx: number): string {
  let n = Math.max(1, Math.floor(idx));
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function canonicalPos(pos: number[]): number[] {
  const clean = pos.map((v) => Math.max(1, Math.round(v)));
  while (clean.length < 3) clean.push(1);
  while (clean.length > 3 && clean[clean.length - 1] === 1) clean.pop();
  return clean;
}

export function canonicalKey(pos: number[]): string {
  return canonicalPos(pos).join(',');
}

export function canonicalScopeKey(sheetZ: number, drawer: number[] = []): string {
  const clean = [sheetZ, ...drawer].map((v) => Math.max(1, Math.round(v)));
  while (clean.length > 1 && clean[clean.length - 1] === 1) clean.pop();
  return clean.join(',');
}

export function padPos(pos: number[], targetDim: number): number[] {
  const out = pos.map((v) => Math.max(1, Math.round(v)));
  while (out.length < targetDim) out.push(1);
  return out;
}

export function formatRangeA1(x1: number, y1: number, x2: number, y2: number): string {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  if (minX === maxX && minY === maxY) return `${indexToCol(minX)}${minY}`;
  return `${indexToCol(minX)}${minY}:${indexToCol(maxX)}${maxY}`;
}

export function isFormulaKind(kind: CellData['kind'] | undefined): boolean {
  return kind === 'py_formula' || kind === 'excel_formula';
}

export function isPyFormulaRaw(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  return s === '=py' || s.startsWith('=py ') || s.startsWith('=py\t') || s.startsWith('=py\n');
}

export function isExcelFormulaRaw(raw: string): boolean {
  const s = raw.trim();
  return s.length >= 2 && s.startsWith('=') && !isPyFormulaRaw(s);
}

export function cellHasData(cell: CellData | undefined): boolean {
  if (!cell) return false;
  if (isFormulaKind(cell.kind)) return true;
  return cell.raw !== null && cell.raw !== undefined;
}

export interface ParsedHighlight {
  rawText: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  sheetZ: number | null;
  color: string;
}

export const REF_HIGHLIGHT_COLORS = [
  '#2563eb',
  '#d97706',
  '#059669',
  '#7c3aed',
  '#e11d48',
  '#0891b2',
];

const R_CALL_RE = /\br\(\s*['"]([^'"]+)['"]([^)]*)\)/g;
const A1_CELL_RE = /^\$?([A-Za-z]+)\$?(\d+)$/;
const EXCEL_REF_RE = /(?<![A-Za-z0-9_])(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?:#\d+)?)(?![A-Za-z0-9_(])/g;

export function parseA1Range(
  ref: string,
): { x1: number; y1: number; x2: number; y2: number; sheetZ: number | null } | null {
  let raw = ref.trim();
  let sheetZ: number | null = null;
  const hashIdx = raw.indexOf('#');
  if (hashIdx >= 0) {
    const zStr = raw.slice(hashIdx + 1).trim();
    raw = raw.slice(0, hashIdx).trim();
    const zNum = parseInt(zStr, 10);
    if (!Number.isNaN(zNum) && zNum >= 1) sheetZ = zNum;
  }
  const parts = raw.split(':');
  if (parts.length === 1) {
    const m = A1_CELL_RE.exec(parts[0].trim());
    if (!m) return null;
    const x = colToIndex(m[1]);
    const y = parseInt(m[2], 10);
    return { x1: x, y1: y, x2: x, y2: y, sheetZ };
  }
  if (parts.length === 2) {
    const m1 = A1_CELL_RE.exec(parts[0].trim());
    const m2 = A1_CELL_RE.exec(parts[1].trim());
    if (!m1 || !m2) return null;
    const x1 = colToIndex(m1[1]);
    const y1 = parseInt(m1[2], 10);
    const x2 = colToIndex(m2[1]);
    const y2 = parseInt(m2[2], 10);
    return {
      x1: Math.min(x1, x2),
      y1: Math.min(y1, y2),
      x2: Math.max(x1, x2),
      y2: Math.max(y1, y2),
      sheetZ,
    };
  }
  return null;
}

export function parseRefsFromCode(code: string): ParsedHighlight[] {
  if (!code) return [];
  const results: ParsedHighlight[] = [];
  let colorIdx = 0;

  if (code.includes('r(')) {
    R_CALL_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = R_CALL_RE.exec(code)) !== null) {
      const refStr = match[1];
      const kwargs = match[2] || '';
      const parsed = parseA1Range(refStr);
      if (!parsed) continue;
      let sheetZ = parsed.sheetZ;
      const zKw = /\bz\s*=\s*(\d+)/.exec(kwargs);
      if (zKw) sheetZ = parseInt(zKw[1], 10);
      results.push({
        rawText: refStr,
        x1: parsed.x1,
        y1: parsed.y1,
        x2: parsed.x2,
        y2: parsed.y2,
        sheetZ,
        color: REF_HIGHLIGHT_COLORS[colorIdx % REF_HIGHLIGHT_COLORS.length],
      });
      colorIdx++;
    }
    return results;
  }

  if (isExcelFormulaRaw(code)) {
    // Strip quoted strings before scanning A1 refs
    const stripped = code.slice(1).replace(/"(?:""|[^"])*"/g, '""');
    EXCEL_REF_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = EXCEL_REF_RE.exec(stripped)) !== null) {
      const refStr = match[1];
      const parsed = parseA1Range(refStr);
      if (!parsed) continue;
      results.push({
        rawText: refStr,
        x1: parsed.x1,
        y1: parsed.y1,
        x2: parsed.x2,
        y2: parsed.y2,
        sheetZ: parsed.sheetZ,
        color: REF_HIGHLIGHT_COLORS[colorIdx % REF_HIGHLIGHT_COLORS.length],
      });
      colorIdx++;
    }
  }
  return results;
}

export function formatCellDisplay(cell: CellData | undefined): string {
  if (!cellHasData(cell) || !cell) return '';
  const val = isFormulaKind(cell.kind) ? cell.cachedValue : (cell.cachedValue ?? cell.raw);
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return String(val);
    return Math.abs(val) >= 1000 || Math.abs(val) < 0.01
      ? val.toPrecision(4)
      : String(Number(val.toFixed(3)));
  }
  return String(val);
}

export function getSheetCustomLabel(axes: AxisDef[], z: number): string {
  const coord = axes[2]?.coords?.[z - 1];
  if (coord === undefined || coord === null) return '';
  return String(coord).trim();
}

export function getSheetTabLabel(axes: AxisDef[], z: number, friendlyDefault?: string): string {
  const zAxis = axes[2];
  const coord = zAxis?.coords?.[z - 1];
  if (coord !== undefined && coord !== null && String(coord).trim() !== '') {
    if (typeof coord === 'number' && zAxis?.unit) {
      return `${coord}${zAxis.unit}`;
    }
    return String(coord).trim();
  }
  return friendlyDefault ?? `Z=${z}`;
}

export function getSheetHeaderLabel(axes: AxisDef[], z: number, friendlyDefault?: string): string {
  if (friendlyDefault) {
    return getSheetCustomLabel(axes, z) !== '' ? getSheetTabLabel(axes, z) : friendlyDefault;
  }
  if (getSheetCustomLabel(axes, z) !== '') {
    return `${getSheetTabLabel(axes, z)} (Z=${z})`;
  }
  return `${axes[2]?.name || 'Z'} = ${z}`;
}
