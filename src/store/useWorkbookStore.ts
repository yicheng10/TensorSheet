import { create } from 'zustand';
import {
  engineCall,
  pickOpenFileDialog,
  pickSaveFileDialog,
  setWindowTitle,
} from '../ipc/tauriClient';
import type {
  AxisDef,
  CellData,
  CellStyle,
  CellStylePatch,
  ChartData,
  ChartPanelState,
  DirtyReport,
  FreezePane,
  HistoryState,
  KernelHealth,
  MacroData,
  NavEntry,
  WorkbookMeta,
  WorkbookState,
} from '../types/tensor';
import type { ColormapName } from '../components/scene3d/helpers';
import {
  canonicalKey,
  canonicalScopeKey,
  cellHasData,
  getSheetTabLabel,
  isFormulaKind,
  padPos,
} from '../types/tensor';

export interface PinnedSheetRef {
  drawer: number[];
  sheetZ: number;
  label: string;
}

export interface SubspaceStats {
  count: number;
  mean: number | null;
  max: number | null;
  min: number | null;
}

function computeNumericRange(map: Map<string, CellData>): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const c of map.values()) {
    if (!cellHasData(c)) continue;
    const v = isFormulaKind(c.kind) ? c.cachedValue : (c.cachedValue ?? c.raw);
    if (typeof v === 'number' && Number.isFinite(v)) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { min: 0, max: 100 };
  if (min === max) return { min: min - 1, max: max + 1 };
  return { min: Math.floor(min * 2) / 2, max: Math.ceil(max * 2) / 2 };
}

export interface ConsoleLogEntry {
  id: number;
  ts: string;
  kind: 'stdout' | 'error' | 'info';
  text: string;
}

const DEFAULT_GRID_X = 6;
const DEFAULT_GRID_Y = 6;

let logSeq = 1;
let transitionTimer: number | null = null;
let transitionToken = 0;

function clearTransitionTimer() {
  transitionToken++;
  if (transitionTimer !== null) {
    window.clearTimeout(transitionTimer);
    transitionTimer = null;
  }
}

function updateNativeTitle(meta: WorkbookMeta, filePath: string | null, unsaved: boolean) {
  const fileName = filePath ? filePath.split(/[\\/]/).pop() || meta.title : meta.title;
  void setWindowTitle(`${unsaved ? '● ' : ''}${fileName} — TensorSheet`);
}

interface WorkbookStore {
  loaded: boolean;
  meta: WorkbookMeta;
  axes: AxisDef[];
  explicitExtents: Record<string, number>;
  minZCount: number;
  frozenPanes: Record<string, FreezePane>;
  styles: Record<string, CellStyle>;
  cellsMap: Map<string, CellData>;
  charts: ChartData[];
  macros: MacroData[];
  currentFilePath: string | null;
  unsavedChanges: boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  // Navigation & Transition
  navStack: NavEntry[];
  selectedSheetZ: number | null;
  closingSheetZ: number | null;
  sheetTransition: 'closed' | 'opening' | 'open' | 'closing';
  hoveredMacroIdx: number;
  hoveredSheetZ: number;
  camResetTick: number;
  // Opt-in visual layers (Heatmap OFF by default for strict structure/rendering decoupling)
  heatmapEnabled: boolean;
  colormap: ColormapName;
  macroStat: 'mean' | 'max';
  dataRange: { min: number; max: number };
  filterMin: number;
  filterMax: number;
  voxelEnabled: boolean;
  probeEnabled: boolean;
  probe: { x: number; y: number; z: number };
  pinnedSheet: PinnedSheetRef | null;
  diffMode: boolean;
  // Kernel status
  kernelState: 'idle' | 'busy' | 'restarting';
  kernelProgress: { current: number; total: number } | null;
  kernelHealth: KernelHealth | null;
  consoleLogs: ConsoleLogEntry[];
  // Actions
  applyWorkbookState: (wb: WorkbookState, unsaved?: boolean) => void;
  fetchWorkbook: () => Promise<void>;
  fetchKernelHealth: () => Promise<void>;
  newWorkbook: () => Promise<void>;
  openFilePath: (path: string) => Promise<string>;
  openFileNative: () => Promise<string | null>;
  saveFileNative: (forceDialog?: boolean) => Promise<string | null>;
  exportFileNative: (format: 'json' | 'csv' | 'npy') => Promise<string | null>;
  // Helpers
  getMaxDim: () => number;
  getTotalLayers: () => number;
  getCurrentLayer: () => number;
  getDimExtent: (dimIdx: number) => number;
  getFixedOuterMap: () => Record<number, number>;
  getCurrentDrawerArray: () => number[];
  buildFullPos: (x: number, y: number, z: number) => number[];
  getCell: (pos: number[]) => CellData | undefined;
  getCellStyle: (pos: number[]) => CellStyle | undefined;
  countCellsInSubspace: (fixedMap: Record<number, number>) => number;
  getSubspaceStats: (fixedMap: Record<number, number>) => SubspaceStats;
  getSheetStats: (sheetZ: number, drawer?: number[]) => SubspaceStats;
  getPinnedCellNumeric: (x: number, y: number) => number | null;
  getDirtyCount: () => number;
  // Navigation
  diveIn: (entry: NavEntry) => void;
  ascend: () => void;
  jumpToRoot: () => void;
  jumpToStackIdx: (idx: number) => void;
  selectSheet: (z: number | null) => void;
  openSheetImmediate: (z: number) => void;
  setHoveredMacroIdx: (idx: number) => void;
  setHoveredSheetZ: (z: number) => void;
  navigateToPos: (pos: number[], opts?: { open2D?: boolean }) => void;
  triggerCameraReset: () => void;
  // Data
  batchWriteCells: (
    ops: Array<{ pos: number[]; raw: unknown; kind?: 'value' | 'py_formula' | 'excel_formula'; spill?: boolean }>,
  ) => Promise<{ dirtyCells: string[]; dirtyCharts: string[] }>;
  styleCells: (
    positions: number[][],
    patch?: CellStylePatch,
    clear?: boolean,
  ) => Promise<void>;
  styleCellsBatch: (
    ops: Array<{ positions: number[][]; patch?: CellStylePatch; clear?: boolean }>,
  ) => Promise<void>;
  getSheetFreeze: (sheetZ: number, drawer?: number[]) => FreezePane;
  setFreezePane: (rows: number, cols: number) => Promise<void>;
  undo: () => Promise<string | null>;
  redo: () => Promise<string | null>;
  evalCells: (payload: {
    scope: 'single' | 'cells' | 'sheet' | 'workbook';
    positions?: number[][];
    contextDrawer?: number[];
    contextSheetZ?: number;
    force?: boolean;
    includeCharts?: boolean;
  }) => Promise<{ errors: Record<string, string>; cycleKeys: string[]; conflicts: number; interrupted: boolean }>;
  loadPreset: (name: string) => Promise<string>;
  updateAxisName: (index: number, name: string, unit?: string) => Promise<void>;
  renameSheetTab: (z: number, label: string) => Promise<void>;
  expandDim: (payload: { dimIndex?: number; minSize?: number; addZSheet?: boolean }) => Promise<void>;
  shiftGrid: (axis: 'row' | 'col', index: number, count: number) => Promise<number>;
  sortSheet: (col: number, ascending: boolean, hasHeader: boolean) => Promise<number>;
  // Charts
  createChart: (payload: {
    title: string;
    code: string;
    contextSheetZ?: number;
    contextDrawer?: number[];
    autoRender?: boolean;
    panelState?: ChartPanelState;
  }) => Promise<ChartData>;
  updateChart: (
    id: string,
    payload: Partial<{ title: string; code: string; format: 'png' | 'svg'; panelState: ChartPanelState }>,
  ) => Promise<void>;
  deleteChart: (id: string) => Promise<void>;
  renderChart: (chartId: string, opts?: { code?: string; format?: 'png' | 'svg'; dpi?: number }) => Promise<ChartData | null>;
  // Macros
  upsertMacro: (payload: { id?: string; name: string; pinnedToToolbar: boolean; code: string }) => Promise<MacroData>;
  deleteMacro: (id: string) => Promise<void>;
  runMacro: (payload: {
    macroId?: string;
    code?: string;
    selection?: Record<string, unknown>;
  }) => Promise<{ ok: boolean; deltaCount: number; error?: string | null }>;
  interruptKernel: () => Promise<void>;
  // Visual layers
  setHeatmapEnabled: (v: boolean) => void;
  setColormap: (c: ColormapName) => void;
  setMacroStat: (s: 'mean' | 'max') => void;
  setFilterRange: (min: number, max: number) => void;
  resetFilterRange: () => void;
  setVoxelEnabled: (v: boolean) => void;
  setProbeEnabled: (v: boolean) => void;
  setProbe: (p: { x: number; y: number; z: number }) => void;
  pinCurrentSheet: () => void;
  unpinSheet: () => void;
  setDiffMode: (v: boolean) => void;
  adjustCurrentSheetByDelta: (delta: number) => Promise<void>;
  // Kernel events
  setKernelState: (s: 'idle' | 'busy' | 'restarting') => void;
  setKernelProgress: (p: { current: number; total: number } | null) => void;
  appendLog: (kind: 'stdout' | 'error' | 'info', text: string) => void;
  clearLogs: () => void;
}

export const useWorkbookStore = create<WorkbookStore>((set, get) => ({
  loaded: false,
  meta: { title: 'Untitled_TensorSheet', createdAt: '', maxDim: 3 },
  axes: [
    { id: 'd1', name: 'X (Col)' },
    { id: 'd2', name: 'Y (Row)' },
    { id: 'd3', name: 'Z (Sheet)' },
  ],
  explicitExtents: {},
  minZCount: 3,
  frozenPanes: {},
  styles: {},
  cellsMap: new Map(),
  charts: [],
  macros: [],
  currentFilePath: null,
  unsavedChanges: false,
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  navStack: [],
  selectedSheetZ: null,
  closingSheetZ: null,
  sheetTransition: 'closed',
  hoveredMacroIdx: -1,
  hoveredSheetZ: -1,
  camResetTick: 0,
  heatmapEnabled: false,
  colormap: 'turbo',
  macroStat: 'mean',
  dataRange: { min: 0, max: 100 },
  filterMin: 0,
  filterMax: 100,
  voxelEnabled: false,
  probeEnabled: false,
  probe: { x: 2.5, y: 2.5, z: 2.0 },
  pinnedSheet: null,
  diffMode: false,
  kernelState: 'idle',
  kernelProgress: null,
  kernelHealth: null,
  consoleLogs: [],

  applyWorkbookState: (wb, unsaved = false) => {
    const map = new Map<string, CellData>();
    for (const c of wb.cells || []) {
      map.set(canonicalKey(c.pos), c);
    }
    const range = computeNumericRange(map);
    const filePath = wb.currentFilePath ?? null;
    const ext = (dimIdx: number) => {
      let maxV = dimIdx === 0 ? DEFAULT_GRID_X : dimIdx === 1 ? DEFAULT_GRID_Y : dimIdx === 2 ? (wb.minZCount || 3) : 1;
      const exp = (wb.explicitExtents || {})[String(dimIdx)];
      if (exp) maxV = Math.max(maxV, exp);
      for (const c of map.values()) {
        if (!cellHasData(c)) continue;
        const v = c.pos[dimIdx] ?? 1;
        if (v > maxV) maxV = v;
      }
      return maxV;
    };
    const mid = (dimIdx: number) => Math.max(1, Math.min(ext(dimIdx), Math.round(((1 + ext(dimIdx)) / 2) * 10) / 10));
    set({
      loaded: true,
      meta: wb.meta,
      axes: wb.axes,
      explicitExtents: wb.explicitExtents || {},
      minZCount: wb.minZCount || 3,
      frozenPanes: wb.frozenPanes || {},
      styles: wb.styles || {},
      cellsMap: map,
      charts: wb.charts || [],
      macros: wb.macros || [],
      currentFilePath: filePath,
      unsavedChanges: unsaved,
      canUndo: Boolean(wb.canUndo),
      canRedo: Boolean(wb.canRedo),
      undoLabel: wb.undoLabel ?? null,
      redoLabel: wb.redoLabel ?? null,
      dataRange: range,
      filterMin: range.min,
      filterMax: range.max,
      pinnedSheet: null,
      diffMode: false,
      probe: { x: mid(0), y: mid(1), z: mid(2) },
    });
    updateNativeTitle(wb.meta, filePath, unsaved);
  },

  fetchWorkbook: async () => {
    const wb = await engineCall<WorkbookState>('get_workbook');
    get().applyWorkbookState(wb, false);
  },

  fetchKernelHealth: async () => {
    try {
      const h = await engineCall<KernelHealth>('kernel_health');
      set({ kernelHealth: h });
    } catch {
      // ignore initial warmup error
    }
  },

  newWorkbook: async () => {
    clearTransitionTimer();
    const wb = await engineCall<WorkbookState>('new_workbook');
    get().applyWorkbookState(wb, false);
    set((s) => ({
      navStack: [],
      selectedSheetZ: null,
      closingSheetZ: null,
      sheetTransition: 'closed',
      camResetTick: s.camResetTick + 1,
    }));
  },

  openFilePath: async (path) => {
    const st = get();
    const res = await engineCall<{ message: string; importedCount: number; workbook: WorkbookState }>(
      'open_file',
      {
        path,
        contextSheetZ: st.selectedSheetZ ?? 1,
        contextDrawer: st.getCurrentDrawerArray(),
      },
    );
    clearTransitionTimer();
    get().applyWorkbookState(res.workbook, false);
    set((s) => ({
      navStack: [],
      selectedSheetZ: null,
      closingSheetZ: null,
      sheetTransition: 'closed',
      camResetTick: s.camResetTick + 1,
    }));
    return res.message;
  },

  openFileNative: async () => {
    const path = await pickOpenFileDialog();
    if (!path) return null;
    return get().openFilePath(path);
  },

  saveFileNative: async (forceDialog = false) => {
    const st = get();
    let targetPath = forceDialog ? null : st.currentFilePath;
    if (!targetPath) {
      const lowerTitle = st.meta.title.toLowerCase();
      const defName =
        lowerTitle.endsWith('.tsheet') || lowerTitle.endsWith('.tbook') || lowerTitle.endsWith('.tbook.json')
          ? st.meta.title
          : `${st.meta.title || 'workbook'}.tsheet`;
      targetPath = await pickSaveFileDialog(defName, 'json');
    }
    if (!targetPath) return null;
    const res = await engineCall<{ ok: boolean; path: string; workbook: WorkbookState }>('save_file', {
      path: targetPath,
    });
    set({
      currentFilePath: res.path,
      meta: res.workbook.meta,
      styles: res.workbook.styles || {},
      unsavedChanges: false,
    });
    updateNativeTitle(res.workbook.meta, res.path, false);
    return res.path;
  },

  exportFileNative: async (format) => {
    const st = get();
    const ext = format === 'json' ? 'tsheet' : format;
    const defName = `${st.meta.title || 'tensorsheet'}.${ext}`;
    const targetPath = await pickSaveFileDialog(defName, format);
    if (!targetPath) return null;
    const res = await engineCall<{ ok: boolean; path: string }>('export_file', {
      path: targetPath,
      format,
      mode: format === 'npy' ? 'drawer' : 'coo',
      contextSheetZ: st.selectedSheetZ ?? 1,
      contextDrawer: st.getCurrentDrawerArray(),
    });
    return res.path;
  },

  getMaxDim: () => {
    const st = get();
    let m = Math.max(3, st.meta.maxDim || 3, st.axes.length);
    for (const c of st.cellsMap.values()) {
      if (c.pos.length > m) m = c.pos.length;
    }
    for (const k of Object.keys(st.explicitExtents)) {
      const d = parseInt(k, 10) + 1;
      if (d > m) m = d;
    }
    return m;
  },

  getTotalLayers: () => Math.max(1, Math.ceil(get().getMaxDim() / 3)),
  getCurrentLayer: () => Math.max(1, get().getTotalLayers() - get().navStack.length),

  getDimExtent: (dimIdx) => {
    const st = get();
    let maxV = 1;
    if (dimIdx === 0) maxV = DEFAULT_GRID_X;
    else if (dimIdx === 1) maxV = DEFAULT_GRID_Y;
    else if (dimIdx === 2) maxV = st.minZCount;

    const exp = st.explicitExtents[String(dimIdx)];
    if (exp) maxV = Math.max(maxV, exp);

    for (const c of st.cellsMap.values()) {
      if (!cellHasData(c)) continue;
      const v = c.pos[dimIdx] ?? 1;
      if (v > maxV) maxV = v;
    }
    return maxV;
  },

  getFixedOuterMap: () => {
    const map: Record<number, number> = {};
    for (const entry of get().navStack) {
      map[entry.d0] = entry.v0;
      map[entry.d1] = entry.v1;
      map[entry.d2] = entry.v2;
    }
    return map;
  },

  getCurrentDrawerArray: () => {
    const fixed = get().getFixedOuterMap();
    const keys = Object.keys(fixed)
      .map(Number)
      .filter((d) => d >= 3)
      .sort((a, b) => a - b);
    if (keys.length === 0) return [];
    const maxIdx = keys[keys.length - 1];
    const out: number[] = [];
    for (let d = 3; d <= maxIdx; d++) out.push(fixed[d] ?? 1);
    return out;
  },

  buildFullPos: (x, y, z) => {
    const maxDim = get().getMaxDim();
    const pos = new Array(maxDim).fill(1);
    pos[0] = x;
    pos[1] = y;
    pos[2] = z;
    const fixed = get().getFixedOuterMap();
    for (const [dStr, val] of Object.entries(fixed)) {
      const d = Number(dStr);
      if (d < pos.length) pos[d] = val;
    }
    return pos;
  },

  getCell: (pos) => get().cellsMap.get(canonicalKey(pos)),

  getCellStyle: (pos) => {
    const st = get();
    const cell = st.cellsMap.get(canonicalKey(pos));
    return cell?.style ? st.styles[cell.style] : undefined;
  },

  countCellsInSubspace: (fixedMap) => {
    let count = 0;
    const entries = Object.entries(fixedMap).map(([k, v]) => [Number(k), v] as const);
    for (const c of get().cellsMap.values()) {
      if (!cellHasData(c)) continue;
      let ok = true;
      for (const [d, req] of entries) {
        if ((c.pos[d] ?? 1) !== req) {
          ok = false;
          break;
        }
      }
      if (ok) count++;
    }
    return count;
  },

  getSubspaceStats: (fixedMap) => {
    let count = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    const entries = Object.entries(fixedMap).map(([k, v]) => [Number(k), v] as const);
    for (const c of get().cellsMap.values()) {
      if (!cellHasData(c)) continue;
      let ok = true;
      for (const [d, req] of entries) {
        if ((c.pos[d] ?? 1) !== req) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const v = isFormulaKind(c.kind) ? c.cachedValue : (c.cachedValue ?? c.raw);
      if (typeof v === 'number' && Number.isFinite(v)) {
        count++;
        sum += v;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (count === 0) return { count: 0, mean: null, max: null, min: null };
    return { count, mean: sum / count, max, min };
  },

  getSheetStats: (sheetZ, drawer) => {
    const fixed: Record<number, number> = { 2: sheetZ };
    const outer = drawer ?? get().getCurrentDrawerArray();
    outer.forEach((v, idx) => {
      fixed[3 + idx] = v;
    });
    return get().getSubspaceStats(fixed);
  },

  getPinnedCellNumeric: (x, y) => {
    const pin = get().pinnedSheet;
    if (!pin) return null;
    const pos = [x, y, pin.sheetZ, ...pin.drawer];
    const c = get().cellsMap.get(canonicalKey(pos));
    if (!cellHasData(c) || !c) return null;
    const v = isFormulaKind(c.kind) ? c.cachedValue : (c.cachedValue ?? c.raw);
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  },

  getDirtyCount: () => {
    const st = get();
    let count = 0;
    for (const c of st.cellsMap.values()) {
      if (isFormulaKind(c.kind) && c.dirty) count++;
    }
    for (const ch of st.charts) {
      if (ch.dirty) count++;
    }
    return count;
  },

  diveIn: (entry) => {
    clearTransitionTimer();
    set((s) => ({
      navStack: [...s.navStack, entry],
      selectedSheetZ: null,
      closingSheetZ: null,
      sheetTransition: 'closed',
      hoveredMacroIdx: -1,
      camResetTick: s.camResetTick + 1,
    }));
  },

  ascend: () => {
    const st = get();
    if (st.selectedSheetZ !== null && st.sheetTransition !== 'closing') {
      st.selectSheet(null);
      return;
    }
    if (st.navStack.length > 0) {
      clearTransitionTimer();
      set((s) => ({ navStack: s.navStack.slice(0, -1), camResetTick: s.camResetTick + 1 }));
    }
  },

  jumpToRoot: () => {
    clearTransitionTimer();
    set((s) => ({
      navStack: [],
      selectedSheetZ: null,
      closingSheetZ: null,
      sheetTransition: 'closed',
      hoveredMacroIdx: -1,
      camResetTick: s.camResetTick + 1,
    }));
  },

  jumpToStackIdx: (idx) => {
    clearTransitionTimer();
    set((s) => ({
      navStack: s.navStack.slice(0, idx + 1),
      selectedSheetZ: null,
      closingSheetZ: null,
      sheetTransition: 'closed',
      camResetTick: s.camResetTick + 1,
    }));
  },

  selectSheet: (z) => {
    const st = get();
    if (z !== null) {
      if (st.sheetTransition === 'open') {
        set({ selectedSheetZ: z, closingSheetZ: null, sheetTransition: 'open' });
        return;
      }
      clearTransitionTimer();
      const myToken = transitionToken;
      set((s) => ({
        selectedSheetZ: z,
        closingSheetZ: null,
        sheetTransition: 'opening',
        voxelEnabled: false,
        hoveredSheetZ: -1,
        camResetTick: s.camResetTick + 1,
      }));
      transitionTimer = window.setTimeout(() => {
        if (transitionToken !== myToken) return;
        transitionTimer = null;
        set({ sheetTransition: 'open' });
      }, 360);
    } else {
      if (st.sheetTransition === 'closed' && st.selectedSheetZ === null) return;
      clearTransitionTimer();
      const myToken = transitionToken;
      const closingZ = st.selectedSheetZ;
      set((s) => ({
        closingSheetZ: closingZ,
        sheetTransition: 'closing',
        hoveredSheetZ: -1,
        camResetTick: s.camResetTick + 1,
      }));
      transitionTimer = window.setTimeout(() => {
        if (transitionToken !== myToken) return;
        transitionTimer = null;
        set({ selectedSheetZ: null, closingSheetZ: null, sheetTransition: 'closed' });
      }, 300);
    }
  },

  openSheetImmediate: (z) => {
    clearTransitionTimer();
    set({
      selectedSheetZ: Math.max(1, z),
      closingSheetZ: null,
      sheetTransition: 'open',
      voxelEnabled: false,
      hoveredSheetZ: -1,
    });
  },

  setHoveredMacroIdx: (idx) => set({ hoveredMacroIdx: idx }),
  setHoveredSheetZ: (z) => set({ hoveredSheetZ: z }),
  triggerCameraReset: () => set((s) => ({ camResetTick: s.camResetTick + 1 })),

  navigateToPos: (pos, opts) => {
    const st = get();
    const maxDim = Math.max(st.getMaxDim(), pos.length);
    const totalLayers = Math.max(1, Math.ceil(maxDim / 3));
    const padded = padPos(pos, totalLayers * 3);
    clearTransitionTimer();

    const stack: NavEntry[] = [];
    for (let layer = totalLayers; layer >= 2; layer--) {
      const base = (layer - 1) * 3;
      stack.push({
        d0: base,
        d1: base + 1,
        d2: base + 2,
        v0: padded[base] ?? 1,
        v1: padded[base + 1] ?? 1,
        v2: padded[base + 2] ?? 1,
      });
    }

    const open2D = opts?.open2D ?? totalLayers === 1;
    if (open2D) {
      set((s) => ({
        navStack: stack,
        selectedSheetZ: padded[2] ?? 1,
        closingSheetZ: null,
        sheetTransition: 'open',
        voxelEnabled: false,
        hoveredMacroIdx: -1,
        hoveredSheetZ: -1,
        camResetTick: s.camResetTick + 1,
      }));
    } else {
      set((s) => ({
        navStack: stack,
        selectedSheetZ: null,
        closingSheetZ: null,
        sheetTransition: 'closed',
        hoveredMacroIdx: -1,
        hoveredSheetZ: padded[2] ?? 1,
        camResetTick: s.camResetTick + 1,
      }));
    }
  },

  batchWriteCells: async (ops) => {
    const res = await engineCall<{
      updated: CellData[];
      deleted: string[];
      dirty: DirtyReport;
      maxDim: number;
      axes: AxisDef[];
      minZCount: number;
      explicitExtents: Record<string, number>;
      history?: HistoryState;
    }>('batch_cells', { ops });
    set((s) => {
      const nextMap = new Map(s.cellsMap);
      for (const dk of res.deleted) nextMap.delete(dk);
      for (const cell of res.updated) nextMap.set(canonicalKey(cell.pos), cell);
      for (const dirtyKey of res.dirty.dirtyCells) {
        const dc = nextMap.get(dirtyKey);
        if (dc) nextMap.set(dirtyKey, { ...dc, dirty: true });
      }
      const dirtyChartSet = new Set(res.dirty.dirtyCharts);
      const nextCharts = s.charts.map((ch) => (dirtyChartSet.has(ch.id) ? { ...ch, dirty: true } : ch));
      const nextRange = computeNumericRange(nextMap);
      const wasFull = s.filterMin <= s.dataRange.min + 1e-6 && s.filterMax >= s.dataRange.max - 1e-6;
      updateNativeTitle({ ...s.meta, maxDim: res.maxDim }, s.currentFilePath, true);
      return {
        cellsMap: nextMap,
        charts: nextCharts,
        axes: res.axes,
        minZCount: res.minZCount,
        explicitExtents: res.explicitExtents,
        meta: { ...s.meta, maxDim: res.maxDim },
        dataRange: nextRange,
        filterMin: wasFull ? nextRange.min : s.filterMin,
        filterMax: wasFull ? nextRange.max : s.filterMax,
        unsavedChanges: true,
        ...(res.history ? res.history : {}),
      };
    });
    return res.dirty;
  },

  styleCells: async (positions, patch, clear = false) => {
    const res = await engineCall<{
      updated: CellData[];
      deleted: string[];
      styles: Record<string, CellStyle>;
      history?: HistoryState;
    }>('style_cells', { positions, patch: patch || {}, clear });
    set((s) => {
      const nextMap = new Map(s.cellsMap);
      for (const dk of res.deleted) nextMap.delete(dk);
      for (const cell of res.updated) nextMap.set(canonicalKey(cell.pos), cell);
      updateNativeTitle(s.meta, s.currentFilePath, true);
      return {
        cellsMap: nextMap,
        styles: res.styles,
        unsavedChanges: true,
        ...(res.history ? res.history : {}),
      };
    });
  },

  styleCellsBatch: async (ops) => {
    if (ops.length === 0) return;
    const res = await engineCall<{
      updated: CellData[];
      deleted: string[];
      styles: Record<string, CellStyle>;
      history?: HistoryState;
    }>('style_cells', { ops });
    set((s) => {
      const nextMap = new Map(s.cellsMap);
      for (const dk of res.deleted) nextMap.delete(dk);
      for (const cell of res.updated) nextMap.set(canonicalKey(cell.pos), cell);
      updateNativeTitle(s.meta, s.currentFilePath, true);
      return {
        cellsMap: nextMap,
        styles: res.styles,
        unsavedChanges: true,
        ...(res.history ? res.history : {}),
      };
    });
  },

  getSheetFreeze: (sheetZ, drawer) => {
    const key = canonicalScopeKey(sheetZ, drawer ?? get().getCurrentDrawerArray());
    return get().frozenPanes[key] ?? { rows: 0, cols: 0 };
  },

  setFreezePane: async (rows, cols) => {
    const st = get();
    const z = st.selectedSheetZ ?? 1;
    const res = await engineCall<{
      frozenPanes: Record<string, FreezePane>;
      history?: HistoryState;
    }>('set_freeze', {
      rows,
      cols,
      contextSheetZ: z,
      contextDrawer: st.getCurrentDrawerArray(),
    });
    set((s) => {
      updateNativeTitle(s.meta, s.currentFilePath, true);
      return {
        frozenPanes: res.frozenPanes,
        unsavedChanges: true,
        ...(res.history ? res.history : {}),
      };
    });
  },

  undo: async () => {
    const st = get();
    const res = await engineCall<{
      ok: boolean;
      label: string | null;
      workbook: WorkbookState;
      history: HistoryState;
    }>('undo');
    if (!res.ok) {
      set(res.history);
      return null;
    }
    const prev = {
      navStack: st.navStack,
      selectedSheetZ: st.selectedSheetZ,
      pinnedSheet: st.pinnedSheet,
      diffMode: st.diffMode,
      filterMin: st.filterMin,
      filterMax: st.filterMax,
      probe: st.probe,
    };
    get().applyWorkbookState(res.workbook, true);
    const maxZ = get().getDimExtent(2);
    const clampedZ = prev.selectedSheetZ !== null ? Math.min(prev.selectedSheetZ, maxZ) : null;
    set({ ...prev, selectedSheetZ: clampedZ, ...res.history });
    return res.label;
  },

  redo: async () => {
    const st = get();
    const res = await engineCall<{
      ok: boolean;
      label: string | null;
      workbook: WorkbookState;
      history: HistoryState;
    }>('redo');
    if (!res.ok) {
      set(res.history);
      return null;
    }
    const prev = {
      navStack: st.navStack,
      selectedSheetZ: st.selectedSheetZ,
      pinnedSheet: st.pinnedSheet,
      diffMode: st.diffMode,
      filterMin: st.filterMin,
      filterMax: st.filterMax,
      probe: st.probe,
    };
    get().applyWorkbookState(res.workbook, true);
    const maxZ = get().getDimExtent(2);
    const clampedZ = prev.selectedSheetZ !== null ? Math.min(prev.selectedSheetZ, maxZ) : null;
    set({ ...prev, selectedSheetZ: clampedZ, ...res.history });
    return res.label;
  },

  evalCells: async (payload) => {
    const st = get();
    const res = await engineCall<{
      updatedCells: CellData[];
      updatedCharts: ChartData[];
      evaluatedKeys: string[];
      cycleKeys: string[];
      conflicts: Array<{ ownerKey: string; targetPos: number[]; targetKey: string }>;
      errors: Record<string, string>;
      stdout: string;
      interrupted: boolean;
      dirty: DirtyReport;
    }>('eval_cells', {
      ...payload,
      contextDrawer: payload.contextDrawer ?? st.getCurrentDrawerArray(),
      contextSheetZ: payload.contextSheetZ ?? (st.selectedSheetZ ?? 1),
    });
    set((s) => {
      const nextMap = new Map(s.cellsMap);
      for (const c of res.updatedCells) nextMap.set(canonicalKey(c.pos), c);
      for (const dk of res.dirty.dirtyCells) {
        const dc = nextMap.get(dk);
        if (dc) nextMap.set(dk, { ...dc, dirty: true });
      }
      const updatedChartMap = new Map(res.updatedCharts.map((ch) => [ch.id, ch]));
      const dirtyChartSet = new Set(res.dirty.dirtyCharts);
      const nextCharts = s.charts.map((ch) => {
        const u = updatedChartMap.get(ch.id);
        if (u) return u;
        return dirtyChartSet.has(ch.id) ? { ...ch, dirty: true } : ch;
      });
      const nextRange = computeNumericRange(nextMap);
      const wasFull = s.filterMin <= s.dataRange.min + 1e-6 && s.filterMax >= s.dataRange.max - 1e-6;
      return {
        cellsMap: nextMap,
        charts: nextCharts,
        kernelProgress: null,
        dataRange: nextRange,
        filterMin: wasFull ? nextRange.min : s.filterMin,
        filterMax: wasFull ? nextRange.max : s.filterMax,
        unsavedChanges: true,
      };
    });
    if (res.stdout) get().appendLog('stdout', res.stdout);
    for (const [k, err] of Object.entries(res.errors)) get().appendLog('error', `[${k}] ${err}`);
    return {
      errors: res.errors,
      cycleKeys: res.cycleKeys,
      conflicts: res.conflicts.length,
      interrupted: res.interrupted,
    };
  },

  loadPreset: async (name) => {
    const res = await engineCall<{ message: string; workbook: WorkbookState }>('load_preset', { name });
    clearTransitionTimer();
    get().applyWorkbookState(res.workbook, name !== 'blank_3d');
    set((s) => ({
      navStack: [],
      selectedSheetZ: null,
      closingSheetZ: null,
      sheetTransition: 'closed',
      camResetTick: s.camResetTick + 1,
    }));
    if (name === 'sample_3d') get().selectSheet(3);
    return res.message;
  },

  updateAxisName: async (index, name, unit) => {
    const res = await engineCall<{ maxDim: number; axes: AxisDef[]; history?: HistoryState }>('update_axes', {
      axes: [{ index, name, unit }],
    });
    set((s) => {
      updateNativeTitle({ ...s.meta, maxDim: res.maxDim }, s.currentFilePath, true);
      return {
        axes: res.axes,
        meta: { ...s.meta, maxDim: res.maxDim },
        unsavedChanges: true,
        ...(res.history ? res.history : {}),
      };
    });
  },

  renameSheetTab: async (z, label) => {
    const curCoords: Array<number | string> = [...(get().axes[2]?.coords ?? [])];
    while (curCoords.length < z) curCoords.push('');
    curCoords[z - 1] = label.trim();
    while (curCoords.length > 0 && String(curCoords[curCoords.length - 1]).trim() === '') {
      curCoords.pop();
    }
    const res = await engineCall<{ maxDim: number; axes: AxisDef[]; history?: HistoryState }>('update_axes', {
      axes: [{ index: 2, coords: curCoords }],
    });
    set((s) => {
      updateNativeTitle({ ...s.meta, maxDim: res.maxDim }, s.currentFilePath, true);
      return {
        axes: res.axes,
        meta: { ...s.meta, maxDim: res.maxDim },
        unsavedChanges: true,
        ...(res.history ? res.history : {}),
      };
    });
  },

  expandDim: async (payload) => {
    const res = await engineCall<{
      maxDim: number;
      minZCount: number;
      explicitExtents: Record<string, number>;
      axes: AxisDef[];
      history?: HistoryState;
    }>('expand_dim', payload);
    set((s) => ({
      axes: res.axes,
      minZCount: res.minZCount,
      explicitExtents: res.explicitExtents,
      meta: { ...s.meta, maxDim: res.maxDim },
      camResetTick: payload.addZSheet ? s.camResetTick : s.camResetTick + 1,
      unsavedChanges: true,
      ...(res.history ? res.history : {}),
    }));
  },

  shiftGrid: async (axis, index, count) => {
    const st = get();
    const z = st.selectedSheetZ ?? 1;
    const res = await engineCall<{ affected: number; workbook: WorkbookState }>('shift_grid', {
      axis,
      index,
      count,
      contextSheetZ: z,
      contextDrawer: st.getCurrentDrawerArray(),
    });
    const prev = {
      navStack: st.navStack,
      selectedSheetZ: st.selectedSheetZ,
      pinnedSheet: st.pinnedSheet,
      diffMode: st.diffMode,
      filterMin: st.filterMin,
      filterMax: st.filterMax,
      probe: st.probe,
    };
    get().applyWorkbookState(res.workbook, true);
    set(prev);
    return res.affected;
  },

  sortSheet: async (col, ascending, hasHeader) => {
    const st = get();
    const z = st.selectedSheetZ ?? 1;
    const res = await engineCall<{ sortedRows: number; workbook: WorkbookState }>('sort_sheet', {
      col,
      ascending,
      hasHeader,
      contextSheetZ: z,
      contextDrawer: st.getCurrentDrawerArray(),
    });
    const prev = {
      navStack: st.navStack,
      selectedSheetZ: st.selectedSheetZ,
      pinnedSheet: st.pinnedSheet,
      diffMode: st.diffMode,
      filterMin: st.filterMin,
      filterMax: st.filterMax,
      probe: st.probe,
    };
    get().applyWorkbookState(res.workbook, true);
    set(prev);
    return res.sortedRows;
  },

  createChart: async (payload) => {
    const st = get();
    const chart = await engineCall<ChartData>('create_chart', {
      title: payload.title,
      code: payload.code,
      contextSheetZ: payload.contextSheetZ ?? (st.selectedSheetZ ?? 1),
      contextDrawer: payload.contextDrawer ?? st.getCurrentDrawerArray(),
      panelState: payload.panelState,
    });
    set((s) => ({ charts: [...s.charts, chart], unsavedChanges: true }));
    if (payload.autoRender) {
      const rendered = await get().renderChart(chart.id);
      if (rendered) return rendered;
    }
    return chart;
  },

  updateChart: async (id, payload) => {
    set((s) => ({
      charts: s.charts.map((ch) =>
        ch.id === id ? { ...ch, ...payload, panelState: payload.panelState ?? ch.panelState } : ch,
      ),
      unsavedChanges: true,
    }));
    const updated = await engineCall<ChartData>('update_chart', { id, ...payload });
    set((s) => ({ charts: s.charts.map((ch) => (ch.id === id ? updated : ch)) }));
  },

  deleteChart: async (id) => {
    await engineCall('delete_chart', { id });
    set((s) => ({ charts: s.charts.filter((ch) => ch.id !== id), unsavedChanges: true }));
  },

  renderChart: async (chartId, opts) => {
    try {
      const res = await engineCall<{ chart: ChartData; dirty: DirtyReport; interrupted: boolean }>(
        'render_chart',
        { chartId, code: opts?.code, format: opts?.format, dpi: opts?.dpi ?? 150 },
      );
      set((s) => ({
        charts: s.charts.map((ch) => (ch.id === chartId ? res.chart : ch)),
        unsavedChanges: true,
      }));
      if (res.chart.stdout) get().appendLog('stdout', res.chart.stdout);
      if (res.chart.lastError) get().appendLog('error', `[Chart ${res.chart.title}] ${res.chart.lastError}`);
      return res.chart;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      get().appendLog('error', `[Chart Render Error] ${msg}`);
      return null;
    }
  },

  upsertMacro: async (payload) => {
    const macro = await engineCall<MacroData>('upsert_macro', payload);
    set((s) => {
      const exists = s.macros.some((m) => m.id === macro.id);
      return {
        macros: exists ? s.macros.map((m) => (m.id === macro.id ? macro : m)) : [...s.macros, macro],
        unsavedChanges: true,
      };
    });
    return macro;
  },

  deleteMacro: async (id) => {
    await engineCall('delete_macro', { id });
    set((s) => ({ macros: s.macros.filter((m) => m.id !== id), unsavedChanges: true }));
  },

  runMacro: async (payload) => {
    const st = get();
    const res = await engineCall<{
      ok: boolean;
      deltaCount: number;
      updatedCells: CellData[];
      deletedKeys: string[];
      axes: AxisDef[];
      maxDim: number;
      minZCount: number;
      explicitExtents: Record<string, number>;
      dirty: DirtyReport;
      stdout: string;
      error?: string | null;
      interrupted: boolean;
      history?: HistoryState;
    }>('run_macro', {
      macroId: payload.macroId,
      code: payload.code,
      contextDrawer: st.getCurrentDrawerArray(),
      contextSheetZ: st.selectedSheetZ ?? 1,
      selection: payload.selection,
    });
    if (res.ok) {
      set((s) => {
        const nextMap = new Map(s.cellsMap);
        for (const dk of res.deletedKeys) nextMap.delete(dk);
        for (const cell of res.updatedCells) nextMap.set(canonicalKey(cell.pos), cell);
        for (const dk of res.dirty.dirtyCells) {
          const dc = nextMap.get(dk);
          if (dc) nextMap.set(dk, { ...dc, dirty: true });
        }
        const dirtyChartSet = new Set(res.dirty.dirtyCharts);
        const nextCharts = s.charts.map((ch) => (dirtyChartSet.has(ch.id) ? { ...ch, dirty: true } : ch));
        const nextRange = computeNumericRange(nextMap);
        const wasFull = s.filterMin <= s.dataRange.min + 1e-6 && s.filterMax >= s.dataRange.max - 1e-6;
        return {
          cellsMap: nextMap,
          charts: nextCharts,
          axes: res.axes,
          minZCount: res.minZCount,
          explicitExtents: res.explicitExtents,
          meta: { ...s.meta, maxDim: res.maxDim },
          dataRange: nextRange,
          filterMin: wasFull ? nextRange.min : s.filterMin,
          filterMax: wasFull ? nextRange.max : s.filterMax,
          unsavedChanges: true,
          ...(res.history ? res.history : {}),
        };
      });
      get().appendLog('info', `Macro finished (${res.deltaCount} changes).`);
    } else if (res.error) {
      get().appendLog('error', res.error);
    }
    return { ok: res.ok, deltaCount: res.deltaCount, error: res.error };
  },

  interruptKernel: async () => {
    await engineCall('interrupt');
    get().appendLog('info', 'Python worker interrupted and restarted.');
  },

  setHeatmapEnabled: (v) => set({ heatmapEnabled: v }),
  setColormap: (c) => set({ colormap: c }),
  setMacroStat: (macroStat) => set({ macroStat }),
  setFilterRange: (min, max) => set({ filterMin: Math.min(min, max), filterMax: Math.max(min, max) }),
  resetFilterRange: () => set((s) => ({ filterMin: s.dataRange.min, filterMax: s.dataRange.max })),
  setVoxelEnabled: (v) => set((s) => ({ voxelEnabled: v, selectedSheetZ: v ? null : s.selectedSheetZ })),
  setProbeEnabled: (v) => set({ probeEnabled: v }),
  setProbe: (p) => set({ probe: p }),
  pinCurrentSheet: () => {
    const st = get();
    if (st.selectedSheetZ === null) return;
    const drawer = st.getCurrentDrawerArray();
    const drawerParts = drawer.map((v, i) => {
      const ax = st.axes[3 + i];
      const coord = ax?.coords?.[v - 1];
      return coord !== undefined && coord !== '' ? `${coord}${ax?.unit || ''}` : `D${4 + i}=${v}`;
    });
    const sheetLabel = getSheetTabLabel(st.axes, st.selectedSheetZ);
    const label = drawerParts.length > 0 ? `[${drawerParts.join(' | ')}] ${sheetLabel}` : sheetLabel;
    set({ pinnedSheet: { drawer, sheetZ: st.selectedSheetZ, label } });
  },
  unpinSheet: () => set({ pinnedSheet: null, diffMode: false }),
  setDiffMode: (v) => set((s) => ({ diffMode: v && Boolean(s.pinnedSheet) })),
  adjustCurrentSheetByDelta: async (delta) => {
    const st = get();
    if (st.selectedSheetZ === null) return;
    const fixed = st.getFixedOuterMap();
    const ops: Array<{ pos: number[]; raw: number }> = [];
    for (const c of st.cellsMap.values()) {
      if (!cellHasData(c) || c.kind !== 'value' || c.pos[2] !== st.selectedSheetZ) continue;
      let match = true;
      for (const [dStr, req] of Object.entries(fixed)) {
        if ((c.pos[Number(dStr)] ?? 1) !== req) {
          match = false;
          break;
        }
      }
      if (!match) continue;
      const v = c.cachedValue ?? c.raw;
      if (typeof v === 'number' && Number.isFinite(v)) {
        const nextVal = Math.round((v + delta) * 10) / 10;
        ops.push({ pos: c.pos, raw: nextVal });
      }
    }
    if (ops.length > 0) await st.batchWriteCells(ops);
  },

  setKernelState: (kernelState) => set({ kernelState }),
  setKernelProgress: (kernelProgress) => set({ kernelProgress }),
  appendLog: (kind, text) =>
    set((s) => {
      const ts = new Date().toTimeString().slice(0, 8);
      return { consoleLogs: [...s.consoleLogs, { id: logSeq++, ts, kind, text }].slice(-200) };
    }),
  clearLogs: () => set({ consoleLogs: [] }),
}));
