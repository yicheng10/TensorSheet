import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowLeft,
  ArrowUpZA,
  BarChart3,
  ChevronDown,
  Columns3,
  Compass,
  Filter,
  FilterX,
  LayoutTemplate,
  LineChart,
  Pencil,
  Pin,
  Plus,
  Snowflake,
} from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore, type GridCoord } from '../../store/useWorkspaceStore';
import {
  canonicalKey,
  cellHasData,
  formatCellDisplay,
  formatRangeA1,
  getSheetCustomLabel,
  getSheetHeaderLabel,
  getSheetTabLabel,
  indexToCol,
  isExcelFormulaRaw,
  isFormulaKind,
  isPyFormulaRaw,
  type CellData,
} from '../../types/tensor';
import {
  buildSimpleChartCode,
  CHART_PRESETS,
  SIMPLE_CHART_TYPES,
  type ChartPreset,
  type SimpleChartType,
} from '../charts/chartPresets';
import { diffToRGB, valueToRGB } from '../scene3d/helpers';
import {
  BLANK_TOKEN,
  ColumnFilterPopover,
  matchesColumnFilter,
  type ColumnFilterRule,
} from './ColumnFilterPopover';
import { FormulaBar } from './FormulaBar';
import {
  applyFormulaCompletion,
  getFormulaCompletions,
  type FormulaSuggestion,
} from './formulaSuggestions';
import { StyleToolbar } from './StyleToolbar';
import { TextToColumnsModal, type TextToColumnsRow } from './TextToColumnsModal';

const HEADER_W = 54;
const HEADER_H = 28;
const COL_W = 92;
const ROW_H = 28;
const BASE_COLS = 52; // A..AZ
const BASE_ROWS = 1000;

function getEditableCellString(cell: CellData | undefined): string {
  if (!cellHasData(cell) || !cell) return '';
  if (cell.kind === 'py_formula') {
    const s = String(cell.raw ?? '');
    return s.trim().toLowerCase().startsWith('=py') ? s : `=py ${s}`;
  }
  if (cell.kind === 'excel_formula') {
    const s = String(cell.raw ?? '');
    return s.trim().startsWith('=') ? s : `=${s}`;
  }
  return cell.raw === null || cell.raw === undefined ? '' : String(cell.raw);
}

/**
 * High-efficiency HTML5 <canvas> virtualized 2D spreadsheet (FB-001, FB-003, FB-004, FB-006).
 * - Renders only visible cells in <1ms regardless of grid size (1,000 × 52+ default).
 * - Supports full per-cell styling (font, size, bold, italic, color, fill, border, align).
 * - Uses a single persistent <input data-grid-anchor="true"> for Google Sheets direct typing & CJK IME.
 */
export function CanvasGrid2D() {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const anchorInputRef = useRef<HTMLInputElement>(null);

  const [inlineDraft, setInlineDraft] = useState('');
  const [inlineCaret, setInlineCaret] = useState(0);
  const [inlineSuggIdx, setInlineSuggIdx] = useState(0);
  const [inlineSuggDismissed, setInlineSuggDismissed] = useState(false);
  const [inlineSuggMoved, setInlineSuggMoved] = useState(false);
  const [editingTabZ, setEditingTabZ] = useState<number | null>(null);
  const [tabDraft, setTabDraft] = useState('');
  const [entered, setEntered] = useState(false);
  const [viewportSize, setViewportSize] = useState({ w: 960, h: 520 });
  const [scrollPos, setScrollPos] = useState({ left: 0, top: 0 });
  // Excel-style Sort / AutoFilter / Text to Columns / Row & Col context menu
  const [autoFilterEnabled, setAutoFilterEnabled] = useState(false);
  const [filterHasHeader, setFilterHasHeader] = useState(true);
  const [columnFilters, setColumnFilters] = useState<Record<number, ColumnFilterRule>>({});
  const [filterPopover, setFilterPopover] = useState<{ col: number; x: number; y: number } | null>(null);
  const [ttcModal, setTtcModal] = useState<{ sourceCol: number; rows: TextToColumnsRow[] } | null>(null);
  const [headerMenu, setHeaderMenu] = useState<{
    kind: 'row' | 'col';
    index: number;
    x: number;
    y: number;
  } | null>(null);
  const [freezeMenuOpen, setFreezeMenuOpen] = useState(false);
  const [chartPresetOpen, setChartPresetOpen] = useState(false);

  const committingRef = useRef(false);
  const cancelEditRef = useRef(false);
  const tabRenameCancelRef = useRef(false);
  const isComposingRef = useRef(false);
  const mouseDownCoordRef = useRef<GridCoord | null>(null);
  const wasAnchorSelectedOnDownRef = useRef(false);
  const draggedBeyondCellRef = useRef(false);

  const selectedSheetZ = useWorkbookStore((s) => s.selectedSheetZ);
  const sheetTransition = useWorkbookStore((s) => s.sheetTransition);
  const charts = useWorkbookStore((s) => s.charts);
  const axes = useWorkbookStore((s) => s.axes);
  const cellsMap = useWorkbookStore((s) => s.cellsMap);
  const styles = useWorkbookStore((s) => s.styles);
  const getCurrentLayer = useWorkbookStore((s) => s.getCurrentLayer);
  const getMaxDim = useWorkbookStore((s) => s.getMaxDim);
  const getDimExtent = useWorkbookStore((s) => s.getDimExtent);
  const getFixedOuterMap = useWorkbookStore((s) => s.getFixedOuterMap);
  const buildFullPos = useWorkbookStore((s) => s.buildFullPos);
  const selectSheet = useWorkbookStore((s) => s.selectSheet);
  const expandDim = useWorkbookStore((s) => s.expandDim);
  const renameSheetTab = useWorkbookStore((s) => s.renameSheetTab);
  const shiftGrid = useWorkbookStore((s) => s.shiftGrid);
  const sortSheet = useWorkbookStore((s) => s.sortSheet);
  const frozenPanes = useWorkbookStore((s) => s.frozenPanes);
  const getSheetFreeze = useWorkbookStore((s) => s.getSheetFreeze);
  const setFreezePane = useWorkbookStore((s) => s.setFreezePane);
  const batchWriteCells = useWorkbookStore((s) => s.batchWriteCells);
  const styleCells = useWorkbookStore((s) => s.styleCells);
  const evalCells = useWorkbookStore((s) => s.evalCells);
  const createChart = useWorkbookStore((s) => s.createChart);
  const heatmapEnabled = useWorkbookStore((s) => s.heatmapEnabled);
  const colormap = useWorkbookStore((s) => s.colormap);
  const dataRange = useWorkbookStore((s) => s.dataRange);
  const filterMin = useWorkbookStore((s) => s.filterMin);
  const filterMax = useWorkbookStore((s) => s.filterMax);
  const pinnedSheet = useWorkbookStore((s) => s.pinnedSheet);
  const diffMode = useWorkbookStore((s) => s.diffMode);
  const pinCurrentSheet = useWorkbookStore((s) => s.pinCurrentSheet);
  const unpinSheet = useWorkbookStore((s) => s.unpinSheet);
  const setDiffMode = useWorkbookStore((s) => s.setDiffMode);
  const getPinnedCellNumeric = useWorkbookStore((s) => s.getPinnedCellNumeric);
  const getSheetStats = useWorkbookStore((s) => s.getSheetStats);
  const adjustCurrentSheetByDelta = useWorkbookStore((s) => s.adjustCurrentSheetByDelta);

  const workspaceMode = useWorkspaceStore((s) => s.workspaceMode);
  const setWorkspaceMode = useWorkspaceStore((s) => s.setWorkspaceMode);
  const searchHighlightKeys = useWorkspaceStore((s) => s.searchHighlightKeys);
  const searchHighlightEnabled = useWorkspaceStore((s) => s.searchHighlightEnabled);
  const locale = useWorkspaceStore((s) => s.locale);
  const theme = useWorkspaceStore((s) => s.theme);
  const gridFont = useWorkspaceStore((s) => s.gridFont);
  const isStandard = workspaceMode === 'standard';
  const isDark = theme === 'cad';
  const isZh = locale === 'zh-TW';

  const anchor = useWorkspaceStore((s) => s.anchor);
  const focus = useWorkspaceStore((s) => s.focus);
  const isDragging = useWorkspaceStore((s) => s.isDragging);
  const editingCell = useWorkspaceStore((s) => s.editingCell);
  const editMode = useWorkspaceStore((s) => s.editMode);
  const dockRightCollapsed = useWorkspaceStore((s) => s.dockRightCollapsed);
  const pickTarget = useWorkspaceStore((s) => s.pickTarget);
  const parsedHighlights = useWorkspaceStore((s) => s.parsedHighlights);
  const setSelection = useWorkspaceStore((s) => s.setSelection);
  const setIsDragging = useWorkspaceStore((s) => s.setIsDragging);
  const setEditingCell = useWorkspaceStore((s) => s.setEditingCell);
  const getSelectionRect = useWorkspaceStore((s) => s.getSelectionRect);
  const insertPickedRange = useWorkspaceStore((s) => s.insertPickedRange);
  const setInspectorModal = useWorkspaceStore((s) => s.setInspectorModal);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const isOpen = selectedSheetZ !== null && getCurrentLayer() === 1;
  const totalCols = Math.max(BASE_COLS, getDimExtent(0) + 10);
  const totalRows = Math.max(BASE_ROWS, getDimExtent(1) + 50);
  const zCount = getDimExtent(2);
  const hasDockedCharts = charts.some((ch) => ch.panelState.mode === 'docked');
  const rightOffset = hasDockedCharts ? (dockRightCollapsed ? 56 : 440) : 12;

  const activeFilterEntries = useMemo(() => Object.entries(columnFilters), [columnFilters]);
  const hasActiveFilters = activeFilterEntries.length > 0;

  // Clear filters & menus when switching sheets
  useEffect(() => {
    setColumnFilters({});
    setFilterPopover(null);
    setHeaderMenu(null);
    setFreezeMenuOpen(false);
    setChartPresetOpen(false);
  }, [selectedSheetZ]);

  // Dismiss header context menu & popovers on outside click or Escape
  useEffect(() => {
    if (!headerMenu && !freezeMenuOpen && !chartPresetOpen) return;
    const onDismiss = () => {
      setHeaderMenu(null);
      setFreezeMenuOpen(false);
      setChartPresetOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setHeaderMenu(null);
        setFreezeMenuOpen(false);
        setChartPresetOpen(false);
      }
    };
    window.addEventListener('mousedown', onDismiss);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDismiss);
      window.removeEventListener('keydown', onKey);
    };
  }, [headerMenu, freezeMenuOpen, chartPresetOpen]);

  // Compute non-destructive view row mapping when column filters are active
  const { visibleRows, filterStats } = useMemo(() => {
    if (!hasActiveFilters || selectedSheetZ === null) {
      return { visibleRows: null as number[] | null, filterStats: null as { shown: number; total: number } | null };
    }
    const fixed = getFixedOuterMap();
    let maxDataRow = 0;
    for (const c of cellsMap.values()) {
      if (!cellHasData(c) || c.pos[2] !== selectedSheetZ) continue;
      let match = true;
      for (const [dStr, req] of Object.entries(fixed)) {
        if ((c.pos[Number(dStr)] ?? 1) !== req) {
          match = false;
          break;
        }
      }
      if (match && c.pos[1] > maxDataRow) maxDataRow = c.pos[1];
    }
    const startData = filterHasHeader ? 2 : 1;
    const out: number[] = [];
    if (filterHasHeader) out.push(1);
    let shownData = 0;
    let totalData = 0;
    for (let y = startData; y <= maxDataRow; y++) {
      totalData++;
      let pass = true;
      for (const [colStr, rule] of activeFilterEntries) {
        const colIdx = Number(colStr);
        const cell = cellsMap.get(canonicalKey(buildFullPos(colIdx, y, selectedSheetZ)));
        const rawVal = cellHasData(cell) && cell
          ? isFormulaKind(cell.kind)
            ? cell.cachedValue
            : (cell.cachedValue ?? cell.raw)
          : null;
        const disp = formatCellDisplay(cell);
        if (!matchesColumnFilter(rawVal, disp, rule)) {
          pass = false;
          break;
        }
      }
      if (pass) {
        out.push(y);
        shownData++;
      }
    }
    // Keep trailing blank rows accessible below filtered dataset
    for (let y = maxDataRow + 1; y <= Math.min(totalRows, maxDataRow + 40); y++) {
      out.push(y);
    }
    return { visibleRows: out, filterStats: { shown: shownData, total: totalData } };
  }, [hasActiveFilters, activeFilterEntries, filterHasHeader, selectedSheetZ, cellsMap, totalRows, getFixedOuterMap, buildFullPos]);

  const actualToVisualMap = useMemo(() => {
    if (!visibleRows) return null;
    const m = new Map<number, number>();
    visibleRows.forEach((ay, idx) => m.set(ay, idx + 1));
    return m;
  }, [visibleRows]);

  const displayRowCount = visibleRows ? visibleRows.length : totalRows;
  const visualToActualY = useCallback(
    (vy: number): number => (visibleRows ? (visibleRows[vy - 1] ?? vy) : vy),
    [visibleRows],
  );
  const actualToVisualY = useCallback(
    (ay: number): number | null => (actualToVisualMap ? (actualToVisualMap.get(ay) ?? null) : ay),
    [actualToVisualMap],
  );

  // Per-sheet freeze panes clamped so at least 1 scrollable row & col remain visible
  void frozenPanes;
  const sheetFreeze = selectedSheetZ !== null ? getSheetFreeze(selectedSheetZ) : { rows: 0, cols: 0 };
  const maxFreezeCols = Math.max(0, Math.floor((viewportSize.w - HEADER_W - COL_W) / COL_W));
  const maxFreezeRows = Math.max(0, Math.floor((viewportSize.h - HEADER_H - ROW_H) / ROW_H));
  const effFreezeCols = Math.min(sheetFreeze.cols, Math.max(0, totalCols - 1), maxFreezeCols);
  const effFreezeRows = Math.min(sheetFreeze.rows, Math.max(0, displayRowCount - 1), maxFreezeRows);
  const frozenW = effFreezeCols * COL_W;
  const frozenH = effFreezeRows * ROW_H;
  const splitX = HEADER_W + frozenW;
  const splitY = HEADER_H + frozenH;

  // Transition timing synced with 3D pull-out animation
  useEffect(() => {
    if (sheetTransition === 'opening') {
      setEntered(false);
      const timer = window.setTimeout(() => setEntered(true), 100);
      return () => window.clearTimeout(timer);
    }
    if (sheetTransition === 'open') setEntered(true);
    else setEntered(false);
  }, [sheetTransition]);

  useEffect(() => {
    if (!isOpen) setEditingTabZ(null);
  }, [isOpen]);

  const startTabRename = useCallback(
    (z: number) => {
      tabRenameCancelRef.current = false;
      setTabDraft(getSheetCustomLabel(axes, z));
      setEditingTabZ(z);
    },
    [axes],
  );

  const commitTabRename = useCallback(
    async (z: number, value: string) => {
      if (tabRenameCancelRef.current) {
        tabRenameCancelRef.current = false;
        setEditingTabZ(null);
        return;
      }
      setEditingTabZ(null);
      await renameSheetTab(z, value);
      const nextAxes = useWorkbookStore.getState().axes;
      showToast(t.sheetRenamed(getSheetTabLabel(nextAxes, z)));
    },
    [renameSheetTab, showToast, t],
  );

  // Measure scroll viewport with ResizeObserver
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !isOpen) return;
    const syncSize = () => {
      setViewportSize({ w: el.clientWidth, h: el.clientHeight });
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen, rightOffset]);

  const selRect = useMemo(() => {
    if (!anchor) return null;
    const f = focus ?? anchor;
    return {
      x1: Math.min(anchor.x, f.x),
      x2: Math.max(anchor.x, f.x),
      y1: Math.min(anchor.y, f.y),
      y2: Math.max(anchor.y, f.y),
      range: formatRangeA1(anchor.x, anchor.y, f.x, f.y),
    };
  }, [anchor, focus]);

  const selectionSummary = useMemo(() => {
    if (!selRect || selectedSheetZ === null) return { total: 0, numeric: 0, sum: 0, avg: null as number | null };
    const total = (selRect.x2 - selRect.x1 + 1) * (selRect.y2 - selRect.y1 + 1);
    let numeric = 0;
    let sum = 0;
    // Fast sparse scan when selection is large
    if (total > 2000) {
      for (const c of cellsMap.values()) {
        if (!cellHasData(c) || c.pos[2] !== selectedSheetZ) continue;
        if (c.pos[0] >= selRect.x1 && c.pos[0] <= selRect.x2 && c.pos[1] >= selRect.y1 && c.pos[1] <= selRect.y2) {
          const val = isFormulaKind(c.kind) ? c.cachedValue : (c.cachedValue ?? c.raw);
          if (typeof val === 'number' && Number.isFinite(val)) {
            numeric++;
            sum += val;
          }
        }
      }
    } else {
      for (let y = selRect.y1; y <= selRect.y2; y++) {
        for (let x = selRect.x1; x <= selRect.x2; x++) {
          const cell = cellsMap.get(canonicalKey(buildFullPos(x, y, selectedSheetZ)));
          if (!cellHasData(cell) || !cell) continue;
          const val = isFormulaKind(cell.kind) ? cell.cachedValue : (cell.cachedValue ?? cell.raw);
          if (typeof val === 'number' && Number.isFinite(val)) {
            numeric++;
            sum += val;
          }
        }
      }
    }
    return { total, numeric, sum, avg: numeric > 0 ? sum / numeric : null };
  }, [selRect, selectedSheetZ, cellsMap, buildFullPos]);

  const focusAnchorInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      const inp = anchorInputRef.current;
      if (!inp || useWorkspaceStore.getState().pickTarget) return;
      inp.focus({ preventScroll: true });
    });
  }, []);

  const ensureCellVisible = useCallback((x: number, y: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const vy = actualToVisualY(y) ?? y;
    const cellLeft = (x - 1) * COL_W;
    const cellRight = cellLeft + COL_W;
    const cellTop = (vy - 1) * ROW_H;
    const cellBottom = cellTop + ROW_H;
    const visW = el.clientWidth - HEADER_W;
    const visH = el.clientHeight - HEADER_H;

    let nextLeft = el.scrollLeft;
    let nextTop = el.scrollTop;
    if (x > effFreezeCols) {
      if (cellLeft < el.scrollLeft + frozenW) nextLeft = cellLeft - frozenW;
      else if (cellRight > el.scrollLeft + visW) nextLeft = cellRight - visW;
    }
    if (vy > effFreezeRows) {
      if (cellTop < el.scrollTop + frozenH) nextTop = cellTop - frozenH;
      else if (cellBottom > el.scrollTop + visH) nextTop = cellBottom - visH;
    }
    if (nextLeft !== el.scrollLeft || nextTop !== el.scrollTop) {
      el.scrollTo({ left: nextLeft, top: nextTop });
    }
  }, [actualToVisualY, effFreezeCols, effFreezeRows, frozenW, frozenH]);

  useEffect(() => {
    if (!isOpen || !anchor || pickTarget) return;
    const active = document.activeElement;
    const inExternal =
      active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active !== anchorInputRef.current));
    if (inExternal) return;
    focusAnchorInput();
  }, [isOpen, anchor?.x, anchor?.y, selectedSheetZ, pickTarget, focusAnchorInput]);

  useEffect(() => {
    if (!editingCell || editMode !== 'caret') return;
    window.requestAnimationFrame(() => {
      const inp = anchorInputRef.current;
      if (!inp) return;
      inp.focus({ preventScroll: true });
      const len = inp.value.length;
      inp.setSelectionRange(len, len);
    });
  }, [editingCell?.x, editingCell?.y, editMode]);

  // Global mouseup for drag selection & second-click caret edit
  useEffect(() => {
    const onUp = () => {
      const st = useWorkspaceStore.getState();
      if (st.isDragging) {
        st.setIsDragging(false);
        if (st.pickTarget) {
          const rect = st.getSelectionRect();
          if (rect) st.insertPickedRange(rect.range);
        } else if (
          wasAnchorSelectedOnDownRef.current &&
          !draggedBeyondCellRef.current &&
          mouseDownCoordRef.current &&
          !st.editingCell &&
          selectedSheetZ !== null
        ) {
          const coord = mouseDownCoordRef.current;
          const wb = useWorkbookStore.getState();
          const cell = wb.cellsMap.get(canonicalKey(wb.buildFullPos(coord.x, coord.y, selectedSheetZ)));
          const isArrayLike =
            cell?.kind === 'py_formula' &&
            (cell.cachedType === 'array' || cell.cachedType === 'dataframe') &&
            cell.cachedPreview;
          if (!isArrayLike) {
            cancelEditRef.current = false;
            committingRef.current = false;
            setInlineDraft(getEditableCellString(cell));
            st.setEditingCell(coord, 'caret');
          }
        } else if (!st.editingCell) {
          focusAnchorInput();
        }
      }
      mouseDownCoordRef.current = null;
      wasAnchorSelectedOnDownRef.current = false;
      draggedBeyondCellRef.current = false;
    };
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  }, [selectedSheetZ, focusAnchorInput]);

  // -------------------------------------------------------------------------
  // Canvas 2D Virtual Renderer (< 1 ms per frame)
  // -------------------------------------------------------------------------
  useEffect(() => {
    if (!isOpen || selectedSheetZ === null) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = Math.max(100, viewportSize.w);
    const H = Math.max(100, viewportSize.h);
    if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear crisp sheet background (Dark CAD or Paper Light)
    ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
    ctx.fillRect(0, 0, W, H);

    const sLeft = scrollPos.left;
    const sTop = scrollPos.top;

    const firstCol = Math.max(1, Math.floor(sLeft / COL_W) + 1);
    const lastCol = Math.min(totalCols, Math.ceil((sLeft + W - HEADER_W) / COL_W) + 1);
    const firstVisRow = Math.max(1, Math.floor(sTop / ROW_H) + 1);
    const lastVisRow = Math.min(displayRowCount, Math.ceil((sTop + H - HEADER_H) / ROW_H) + 1);

    const drawCellQuadrant = (
      cStart: number,
      cEnd: number,
      rStart: number,
      rEnd: number,
      offX: number,
      offY: number,
      clipX: number,
      clipY: number,
      clipW: number,
      clipH: number,
    ) => {
      if (clipW <= 0 || clipH <= 0) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX, clipY, clipW, clipH);
      ctx.clip();

      ctx.fillStyle = isDark ? '#0f172a' : '#ffffff';
      ctx.fillRect(clipX, clipY, clipW, clipH);

      const borderQueue: Array<{
        x: number;
        y: number;
        top: boolean;
        right: boolean;
        bottom: boolean;
        left: boolean;
        color: string;
        width: number;
      }> = [];

      if (cStart <= cEnd && rStart <= rEnd) {
        for (let vry = rStart; vry <= rEnd; vry++) {
          const ry = visualToActualY(vry);
          const py = HEADER_H + (vry - 1) * ROW_H + offY;
          for (let cx = cStart; cx <= cEnd; cx++) {
            const px = HEADER_W + (cx - 1) * COL_W + offX;
            const cellKey = canonicalKey(buildFullPos(cx, ry, selectedSheetZ));
            const cell = cellsMap.get(cellKey);
            const style = cell?.style ? styles[cell.style] : undefined;
            const hasData = cellHasData(cell);
            const rawVal = hasData && cell
              ? isFormulaKind(cell.kind)
                ? cell.cachedValue
                : (cell.cachedValue ?? cell.raw)
              : undefined;
            const hasNum = typeof rawVal === 'number';

            // Background fill (Diff > Heatmap > Style fill) — Diff/Heatmap are Pro Mode only
            const isDiffActive = !isStandard && diffMode && Boolean(pinnedSheet);
            const isHeatmapActive = !isStandard && heatmapEnabled;
            let diffVal: number | null = null;
            if (isDiffActive && hasNum) {
              const refVal = getPinnedCellNumeric(cx, ry);
              if (refVal !== null) {
                diffVal = rawVal - refVal;
                const rgb = diffToRGB(diffVal);
                ctx.fillStyle = `rgb(${rgb.r},${rgb.g},${rgb.b})`;
                ctx.fillRect(px, py, COL_W, ROW_H);
              }
            } else if (isHeatmapActive && hasNum) {
              const inRange = rawVal >= filterMin && rawVal <= filterMax;
              const rgb = valueToRGB(rawVal, colormap, dataRange.min, dataRange.max);
              ctx.fillStyle = inRange
                ? `rgba(${rgb.r},${rgb.g},${rgb.b},${isDark ? 0.85 : 0.92})`
                : `rgba(${rgb.r},${rgb.g},${rgb.b},0.14)`;
              ctx.fillRect(px, py, COL_W, ROW_H);
            } else if (style?.fill) {
              ctx.fillStyle = style.fill;
              ctx.fillRect(px, py, COL_W, ROW_H);
            }

            // Default subtle gridline
            ctx.strokeStyle = isDark ? '#1e293b' : '#e2e8f0';
            ctx.lineWidth = 1;
            ctx.strokeRect(px + 0.5, py + 0.5, COL_W, ROW_H);

            // Pro Mode Visual Query match highlight
            if (!isStandard && searchHighlightEnabled && searchHighlightKeys.has(cellKey)) {
              ctx.fillStyle = isDark ? 'rgba(251, 191, 36, 0.22)' : 'rgba(245, 158, 11, 0.22)';
              ctx.fillRect(px + 1, py + 1, COL_W - 2, ROW_H - 2);
              ctx.strokeStyle = isDark ? '#fbbf24' : '#d97706';
              ctx.lineWidth = 1.75;
              ctx.strokeRect(px + 1.5, py + 1.5, COL_W - 3, ROW_H - 3);
            }

            // Selection tint
            if (selRect && cx >= selRect.x1 && cx <= selRect.x2 && ry >= selRect.y1 && ry <= selRect.y2) {
              ctx.fillStyle = pickTarget
                ? 'rgba(245, 158, 11, 0.18)'
                : isDark
                  ? 'rgba(34, 211, 238, 0.16)'
                  : 'rgba(37, 99, 235, 0.10)';
              ctx.fillRect(px, py, COL_W, ROW_H);
            }

            // Dirty triangle (Pro Mode manual refresh indicator)
            if (!isStandard && isFormulaKind(cell?.kind) && cell?.dirty) {
              ctx.fillStyle = '#f97316';
              ctx.beginPath();
              ctx.moveTo(px + COL_W - 9, py + 1);
              ctx.lineTo(px + COL_W - 1, py + 1);
              ctx.lineTo(px + COL_W - 1, py + 9);
              ctx.closePath();
              ctx.fill();
            }

            // Queue custom cell borders to draw crisp on top of gridlines
            if (style?.border && (style.border.top || style.border.right || style.border.bottom || style.border.left)) {
              borderQueue.push({
                x: px,
                y: py,
                top: style.border.top,
                right: style.border.right,
                bottom: style.border.bottom,
                left: style.border.left,
                color: style.border.color || '#334155',
                width: style.border.width || 1,
              });
            }

            // Cell value / badge text
            if (hasData && cell) {
              const text =
                diffVal !== null
                  ? `${diffVal > 0 ? '+' : ''}${diffVal.toFixed(1)}`
                  : formatCellDisplay(cell);
              if (text) {
                const isErr = cell.cachedType === 'error';
                const isArrayLike = cell.cachedType === 'array' || cell.cachedType === 'dataframe';
                const fSize = style?.fontSize || (isArrayLike ? 10 : 12);
                const fFam = style?.fontFamily || gridFont;
                const fWeight = style?.bold || isErr || diffVal !== null ? '700' : isArrayLike ? '600' : '400';
                const fStyle = style?.italic ? 'italic' : 'normal';
                ctx.font = `${fStyle} ${fWeight} ${fSize}px ${fFam}`;

                if (isErr) {
                  ctx.fillStyle = isDark ? '#f87171' : '#dc2626';
                } else if (diffVal !== null) {
                  ctx.fillStyle = '#ffffff';
                } else if (isHeatmapActive && hasNum) {
                  ctx.fillStyle = rawVal >= filterMin && rawVal <= filterMax ? '#ffffff' : isDark ? 'rgba(148,163,184,0.4)' : '#94a3b8';
                } else if (style?.color) {
                  ctx.fillStyle = style.color;
                } else if (cell.kind === 'py_formula' || isArrayLike) {
                  ctx.fillStyle = isDark ? '#38bdf8' : '#1d4ed8';
                } else {
                  ctx.fillStyle = isDark ? '#f1f5f9' : '#0f172a';
                }

                const align = style?.align || (hasNum ? 'right' : isArrayLike || isErr ? 'center' : 'left');
                ctx.textAlign = align;
                ctx.textBaseline = 'middle';
                const tx =
                  align === 'left' ? px + 6 : align === 'right' ? px + COL_W - 6 : px + COL_W / 2;

                ctx.save();
                ctx.beginPath();
                ctx.rect(px + 2, py + 1, COL_W - 4, ROW_H - 2);
                ctx.clip();
                if ((diffVal !== null || (isHeatmapActive && hasNum && rawVal >= filterMin && rawVal <= filterMax))) {
                  ctx.shadowColor = 'rgba(0,0,0,0.75)';
                  ctx.shadowBlur = 3;
                }
                ctx.fillText(text, tx, py + ROW_H / 2 + 0.5);
                ctx.shadowBlur = 0;
                ctx.restore();
              }
            }
          }
        }
      }

      // Draw custom borders
      for (const b of borderQueue) {
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width;
        ctx.beginPath();
        if (b.top) {
          ctx.moveTo(b.x, b.y + 0.5);
          ctx.lineTo(b.x + COL_W, b.y + 0.5);
        }
        if (b.bottom) {
          ctx.moveTo(b.x, b.y + ROW_H - 0.5);
          ctx.lineTo(b.x + COL_W, b.y + ROW_H - 0.5);
        }
        if (b.left) {
          ctx.moveTo(b.x + 0.5, b.y);
          ctx.lineTo(b.x + 0.5, b.y + ROW_H);
        }
        if (b.right) {
          ctx.moveTo(b.x + COL_W - 0.5, b.y);
          ctx.lineTo(b.x + COL_W - 0.5, b.y + ROW_H);
        }
        ctx.stroke();
      }

      // Colored dashed r("...") reference highlights
      for (const h of parsedHighlights) {
        const tz: number = h.sheetZ ?? selectedSheetZ;
        if (tz !== selectedSheetZ) continue;
        const vy1 = actualToVisualY(h.y1);
        const vy2 = actualToVisualY(h.y2);
        if (vy1 === null || vy2 === null) continue;
        const hx = HEADER_W + (h.x1 - 1) * COL_W + offX;
        const hy = HEADER_H + (vy1 - 1) * ROW_H + offY;
        const hw = (h.x2 - h.x1 + 1) * COL_W;
        const hh = (vy2 - vy1 + 1) * ROW_H;
        ctx.fillStyle = `${h.color}18`;
        ctx.fillRect(hx, hy, hw, hh);
        ctx.strokeStyle = h.color;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(hx + 1, hy + 1, hw - 2, hh - 2);
        ctx.setLineDash([]);
      }

      // Active selection outline & anchor cell border
      if (selRect) {
        const sv1 = actualToVisualY(selRect.y1);
        const sv2 = actualToVisualY(selRect.y2);
        if (sv1 !== null && sv2 !== null) {
          const sx = HEADER_W + (selRect.x1 - 1) * COL_W + offX;
          const sy = HEADER_H + (sv1 - 1) * ROW_H + offY;
          const sw = (selRect.x2 - selRect.x1 + 1) * COL_W;
          const sh = (sv2 - sv1 + 1) * ROW_H;
          ctx.strokeStyle = pickTarget ? '#f59e0b' : isDark ? '#22d3ee' : '#2563eb';
          ctx.lineWidth = 2;
          ctx.strokeRect(sx + 1, sy + 1, sw - 2, sh - 2);
        }
      }
      if (anchor) {
        const av = actualToVisualY(anchor.y);
        if (av !== null) {
          const ax = HEADER_W + (anchor.x - 1) * COL_W + offX;
          const ay = HEADER_H + (av - 1) * ROW_H + offY;
          ctx.strokeStyle = isDark ? '#22d3ee' : '#1d4ed8';
          ctx.lineWidth = 2;
          ctx.strokeRect(ax + 1, ay + 1, COL_W - 2, ROW_H - 2);
        }
      }

      ctx.restore();
    };

    // Render 4 quadrants in z-order (scrollable → frozen rows → frozen cols → frozen corner)
    const scrollColStart = Math.max(effFreezeCols + 1, firstCol);
    const scrollRowStart = Math.max(effFreezeRows + 1, firstVisRow);
    drawCellQuadrant(scrollColStart, lastCol, scrollRowStart, lastVisRow, -sLeft, -sTop, splitX, splitY, W - splitX, H - splitY);
    if (effFreezeRows > 0) {
      drawCellQuadrant(scrollColStart, lastCol, 1, effFreezeRows, -sLeft, 0, splitX, HEADER_H, W - splitX, frozenH);
    }
    if (effFreezeCols > 0) {
      drawCellQuadrant(1, effFreezeCols, scrollRowStart, lastVisRow, 0, -sTop, HEADER_W, splitY, frozenW, H - splitY);
    }
    if (effFreezeRows > 0 && effFreezeCols > 0) {
      drawCellQuadrant(1, effFreezeCols, 1, effFreezeRows, 0, 0, HEADER_W, HEADER_H, frozenW, frozenH);
    }

    // 4. Sticky Column Headers (scrollable + frozen segments)
    const drawColHeaderSegment = (cStart: number, cEnd: number, offX: number, clipX: number, clipW: number) => {
      if (clipW <= 0 || cStart > cEnd) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX, 0, clipW, HEADER_H);
      ctx.clip();
      ctx.fillStyle = isDark ? '#0b1220' : '#f8fafc';
      ctx.fillRect(clipX, 0, clipW, HEADER_H);
      ctx.font = `700 11px ${gridFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let cx = cStart; cx <= cEnd; cx++) {
        const px = HEADER_W + (cx - 1) * COL_W + offX;
        const activeCol = Boolean(selRect && cx >= selRect.x1 && cx <= selRect.x2);
        const hasColFilter = Boolean(columnFilters[cx]);
        if (activeCol) {
          ctx.fillStyle = isDark ? 'rgba(34, 211, 238, 0.2)' : '#dbeafe';
          ctx.fillRect(px, 0, COL_W, HEADER_H);
        }
        ctx.strokeStyle = isDark ? '#1e293b' : '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, 0.5, COL_W, HEADER_H - 0.5);
        ctx.fillStyle = activeCol ? (isDark ? '#22d3ee' : '#1d4ed8') : isDark ? '#38bdf8' : '#334155';
        const coord = axes[0]?.coords?.[cx - 1];
        const colLabel =
          coord !== undefined && coord !== null && String(coord) !== ''
            ? `${indexToCol(cx)} · ${coord}`
            : indexToCol(cx);
        const textRightPad = autoFilterEnabled ? 18 : 6;
        ctx.fillText(colLabel, px + (COL_W - (autoFilterEnabled ? 12 : 0)) / 2, HEADER_H / 2 + 0.5, COL_W - textRightPad);

        if (autoFilterEnabled) {
          ctx.fillStyle = hasColFilter ? '#f59e0b' : isDark ? '#64748b' : '#94a3b8';
          const tx = px + COL_W - 11;
          const ty = HEADER_H / 2 - 2;
          ctx.beginPath();
          ctx.moveTo(tx - 4, ty);
          ctx.lineTo(tx + 4, ty);
          ctx.lineTo(tx, ty + 5);
          ctx.closePath();
          ctx.fill();
        }
      }
      ctx.restore();
    };
    drawColHeaderSegment(scrollColStart, lastCol, -sLeft, splitX, W - splitX);
    if (effFreezeCols > 0) {
      drawColHeaderSegment(1, effFreezeCols, 0, HEADER_W, frozenW);
    }

    // 5. Sticky Row Headers (scrollable + frozen segments)
    const drawRowHeaderSegment = (rStart: number, rEnd: number, offY: number, clipY: number, clipH: number) => {
      if (clipH <= 0 || rStart > rEnd) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, clipY, HEADER_W, clipH);
      ctx.clip();
      ctx.fillStyle = isDark ? '#0b1220' : '#f8fafc';
      ctx.fillRect(0, clipY, HEADER_W, clipH);
      ctx.font = `700 11px ${gridFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let vry = rStart; vry <= rEnd; vry++) {
        const ry = visualToActualY(vry);
        const py = HEADER_H + (vry - 1) * ROW_H + offY;
        const activeRow = Boolean(selRect && ry >= selRect.y1 && ry <= selRect.y2);
        if (activeRow) {
          ctx.fillStyle = isDark ? 'rgba(245, 158, 11, 0.2)' : '#dbeafe';
          ctx.fillRect(0, py, HEADER_W, ROW_H);
        }
        ctx.strokeStyle = isDark ? '#1e293b' : '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.strokeRect(0.5, py + 0.5, HEADER_W - 0.5, ROW_H);
        ctx.fillStyle = activeRow
          ? isDark
            ? '#fbbf24'
            : '#1d4ed8'
          : hasActiveFilters
            ? isDark
              ? '#38bdf8'
              : '#2563eb'
            : isDark
              ? '#f59e0b'
              : '#64748b';
        const rCoord = axes[1]?.coords?.[ry - 1];
        const rowLabel =
          rCoord !== undefined && rCoord !== null && String(rCoord) !== ''
            ? `${ry}:${rCoord}`
            : String(ry);
        ctx.fillText(rowLabel, HEADER_W / 2, py + ROW_H / 2 + 0.5, HEADER_W - 6);
      }
      ctx.restore();
    };
    drawRowHeaderSegment(scrollRowStart, lastVisRow, -sTop, splitY, H - splitY);
    if (effFreezeRows > 0) {
      drawRowHeaderSegment(1, effFreezeRows, 0, HEADER_H, frozenH);
    }

    // Freeze Divider Lines
    if (effFreezeRows > 0 || effFreezeCols > 0) {
      ctx.save();
      ctx.strokeStyle = isDark ? '#38bdf8' : '#2563eb';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (effFreezeRows > 0) {
        ctx.moveTo(0, splitY);
        ctx.lineTo(W, splitY);
      }
      if (effFreezeCols > 0) {
        ctx.moveTo(splitX, 0);
        ctx.lineTo(splitX, H);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Corner box
    ctx.fillStyle = isDark ? '#090d16' : '#f1f5f9';
    ctx.fillRect(0, 0, HEADER_W, HEADER_H);
    ctx.strokeStyle = isDark ? '#1e293b' : '#cbd5e1';
    ctx.strokeRect(0.5, 0.5, HEADER_W - 0.5, HEADER_H - 0.5);
  }, [
    isOpen,
    isStandard,
    isDark,
    searchHighlightKeys,
    searchHighlightEnabled,
    gridFont,
    axes,
    selectedSheetZ,
    viewportSize,
    scrollPos,
    totalCols,
    displayRowCount,
    visualToActualY,
    actualToVisualY,
    frozenPanes,
    effFreezeCols,
    effFreezeRows,
    frozenW,
    frozenH,
    splitX,
    splitY,
    autoFilterEnabled,
    columnFilters,
    hasActiveFilters,
    cellsMap,
    styles,
    selRect,
    anchor,
    pickTarget,
    parsedHighlights,
    heatmapEnabled,
    colormap,
    dataRange,
    filterMin,
    filterMax,
    pinnedSheet,
    diffMode,
    getPinnedCellNumeric,
    buildFullPos,
  ]);

  if (!isOpen || selectedSheetZ === null) return null;

  const fixed = getFixedOuterMap();
  const fixedKeys = Object.keys(fixed).map(Number).sort((a, b) => a - b);
  const pathSub = fixedKeys.length
    ? fixedKeys.map((d) => `${axes[d]?.name || `D${d + 1}`}: ${fixed[d]}`).join(' | ')
    : t.drawer3d;

  const colFromLocalX = (lx: number, scrollLeft: number): number | null => {
    if (lx < HEADER_W) return null;
    if (effFreezeCols > 0 && lx < splitX) {
      return Math.max(1, Math.min(effFreezeCols, Math.floor((lx - HEADER_W) / COL_W) + 1));
    }
    return Math.max(effFreezeCols + 1, Math.min(totalCols, Math.floor((lx - HEADER_W + scrollLeft) / COL_W) + 1));
  };

  const visRowFromLocalY = (ly: number, scrollTop: number): number | null => {
    if (ly < HEADER_H) return null;
    if (effFreezeRows > 0 && ly < splitY) {
      return Math.max(1, Math.min(effFreezeRows, Math.floor((ly - HEADER_H) / ROW_H) + 1));
    }
    return Math.max(effFreezeRows + 1, Math.min(displayRowCount, Math.floor((ly - HEADER_H + scrollTop) / ROW_H) + 1));
  };

  const applyFreeze = (rows: number, cols: number) => {
    setFreezeMenuOpen(false);
    void setFreezePane(rows, cols).then(() => {
      showToast(rows === 0 && cols === 0 ? t.unfrozenToast : t.frozenToast(rows, cols));
    });
  };

  const coordFromClient = (clientX: number, clientY: number): GridCoord | null => {
    const el = scrollRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const cx = colFromLocalX(clientX - rect.left, el.scrollLeft);
    const vry = visRowFromLocalY(clientY - rect.top, el.scrollTop);
    if (cx === null || vry === null) return null;
    return { x: cx, y: visualToActualY(vry) };
  };

  const openTextToColumns = (colOverride?: number) => {
    const srcCol = colOverride ?? anchor?.x ?? 1;
    const fixed = getFixedOuterMap();
    const rowsOut: TextToColumnsRow[] = [];
    const selHasMultiRows = selRect && selRect.y2 > selRect.y1 && colOverride === undefined;
    if (selHasMultiRows && selRect) {
      for (let y = selRect.y1; y <= selRect.y2; y++) {
        const cell = cellsMap.get(canonicalKey(buildFullPos(srcCol, y, selectedSheetZ)));
        if (cellHasData(cell) && cell) {
          rowsOut.push({ rowY: y, text: String(isFormulaKind(cell.kind) ? (cell.cachedValue ?? '') : (cell.raw ?? '')) });
        }
      }
    } else {
      for (const c of cellsMap.values()) {
        if (!cellHasData(c) || c.pos[2] !== selectedSheetZ || c.pos[0] !== srcCol) continue;
        let match = true;
        for (const [dStr, req] of Object.entries(fixed)) {
          if ((c.pos[Number(dStr)] ?? 1) !== req) {
            match = false;
            break;
          }
        }
        if (match) {
          rowsOut.push({ rowY: c.pos[1], text: String(isFormulaKind(c.kind) ? (c.cachedValue ?? '') : (c.raw ?? '')) });
        }
      }
      rowsOut.sort((a, b) => a.rowY - b.rowY);
    }
    setTtcModal({ sourceCol: srcCol, rows: rowsOut });
  };

  const handleSortColumn = (col: number, ascending: boolean) => {
    void sortSheet(col, ascending, filterHasHeader).then(() => {
      showToast(t.sortedToast(indexToCol(col), ascending));
    });
  };

  const handleShiftGrid = (axis: 'row' | 'col', index: number, count: number, label: string) => {
    void shiftGrid(axis, index, count).then(() => {
      if (isStandard) {
        void evalCells({ scope: 'sheet', force: false, includeCharts: true });
      }
      showToast(t.shiftedToast(label));
    });
  };

  const getUniqueValuesForCol = (col: number): string[] => {
    const fixed = getFixedOuterMap();
    const set = new Set<string>();
    const startY = filterHasHeader ? 2 : 1;
    let maxRow = 0;
    for (const c of cellsMap.values()) {
      if (!cellHasData(c) || c.pos[2] !== selectedSheetZ) continue;
      let match = true;
      for (const [dStr, req] of Object.entries(fixed)) {
        if ((c.pos[Number(dStr)] ?? 1) !== req) {
          match = false;
          break;
        }
      }
      if (match && c.pos[1] > maxRow) maxRow = c.pos[1];
    }
    for (let y = startY; y <= maxRow; y++) {
      const cell = cellsMap.get(canonicalKey(buildFullPos(col, y, selectedSheetZ)));
      const disp = formatCellDisplay(cell);
      set.add(disp.trim() === '' ? BLANK_TOKEN : disp);
    }
    return Array.from(set).sort((a, b) => {
      if (a === BLANK_TOKEN) return 1;
      if (b === BLANK_TOKEN) return -1;
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.localeCompare(b);
    });
  };

  const commitInlineEdit = async (x: number, y: number, raw: string) => {
    if (committingRef.current || cancelEditRef.current) {
      cancelEditRef.current = false;
      return;
    }
    committingRef.current = true;
    setEditingCell(null);
    setInlineDraft('');
    const pos = buildFullPos(x, y, selectedSheetZ);
    const trimmed = raw.trim();
    const isPy = !isStandard && isPyFormulaRaw(trimmed);
    const isExcel = !isPy && isExcelFormulaRaw(trimmed);
    const kind =
      trimmed === ''
        ? undefined
        : isPy
          ? 'py_formula'
          : isExcel
            ? 'excel_formula'
            : 'value';
    try {
      const dirty = await batchWriteCells([
        {
          pos,
          raw: trimmed === '' ? null : raw,
          kind,
        },
      ]);
      if (isStandard) {
        if (isExcel || dirty.dirtyCells.length > 0 || dirty.dirtyCharts.length > 0) {
          await evalCells({ scope: 'sheet', force: false, includeCharts: dirty.dirtyCharts.length > 0 });
        }
      } else if (isPy || isExcel) {
        await evalCells({ scope: 'single', positions: [pos] });
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    } finally {
      committingRef.current = false;
    }
  };

  const enterCaretEdit = (x: number, y: number) => {
    if (pickTarget) return;
    const cell = cellsMap.get(canonicalKey(buildFullPos(x, y, selectedSheetZ)));
    if (cell?.kind === 'py_formula' && (cell.cachedType === 'array' || cell.cachedType === 'dataframe') && cell.cachedPreview) {
      setInspectorModal({ title: `${indexToCol(x)}${y} — ${cell.cachedValue}`, preview: cell.cachedPreview });
      return;
    }
    cancelEditRef.current = false;
    committingRef.current = false;
    setInlineDraft(getEditableCellString(cell));
    setEditingCell({ x, y }, 'caret');
  };

  const moveSelection = (dx: number, dy: number, extend = false) => {
    const cur = extend ? (focus ?? anchor ?? { x: 1, y: 1 }) : (anchor ?? { x: 1, y: 1 });
    const nx = Math.max(1, Math.min(totalCols, cur.x + dx));
    let ny = cur.y;
    if (dy !== 0) {
      if (visibleRows) {
        const curVy = actualToVisualY(cur.y) ?? 1;
        const nextVy = Math.max(1, Math.min(displayRowCount, curVy + dy));
        ny = visualToActualY(nextVy);
      } else {
        ny = Math.max(1, Math.min(totalRows, cur.y + dy));
      }
    }
    if (extend && anchor) setSelection(anchor, { x: nx, y: ny });
    else setSelection({ x: nx, y: ny }, { x: nx, y: ny });
    ensureCellVisible(nx, ny);
    if (!extend) focusAnchorInput();
  };

  const handleCopyTSV = () => {
    const rect = getSelectionRect();
    if (!rect) return;
    const lines: string[] = [];
    for (let y = rect.y1; y <= rect.y2; y++) {
      const colsOut: string[] = [];
      for (let x = rect.x1; x <= rect.x2; x++) {
        colsOut.push(formatCellDisplay(cellsMap.get(canonicalKey(buildFullPos(x, y, selectedSheetZ)))));
      }
      lines.push(colsOut.join('\t'));
    }
    void navigator.clipboard?.writeText(lines.join('\n'));
    showToast(t.copiedRange(rect.range));
  };

  const handlePasteTSV = (text: string) => {
    if (!anchor || !text) return;
    const lines = text.replace(/\r/g, '').split('\n');
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    const ops: Array<{ pos: number[]; raw: unknown }> = [];
    lines.forEach((line, ry) => {
      line.split('\t').forEach((val, cx) => {
        ops.push({
          pos: buildFullPos(anchor.x + cx, anchor.y + ry, selectedSheetZ),
          raw: val.trim() === '' ? null : val,
        });
      });
    });
    if (ops.length > 0) {
      void batchWriteCells(ops).then((dirty) => {
        if (isStandard && (dirty.dirtyCells.length > 0 || dirty.dirtyCharts.length > 0)) {
          void evalCells({ scope: 'sheet', force: false, includeCharts: dirty.dirtyCharts.length > 0 });
          showToast(t.pastedCells(ops.length, 0));
        } else {
          showToast(t.pastedCells(ops.length, dirty.dirtyCells.length + dirty.dirtyCharts.length));
        }
      });
    }
  };

  const handleDeleteSelection = () => {
    const rect = getSelectionRect();
    if (!rect) return;
    const ops: Array<{ pos: number[]; raw: null }> = [];
    for (let y = rect.y1; y <= rect.y2; y++) {
      for (let x = rect.x1; x <= rect.x2; x++) {
        ops.push({ pos: buildFullPos(x, y, selectedSheetZ), raw: null });
      }
    }
    void batchWriteCells(ops).then((dirty) => {
      if (isStandard && (dirty.dirtyCells.length > 0 || dirty.dirtyCharts.length > 0)) {
        void evalCells({ scope: 'sheet', force: false, includeCharts: dirty.dirtyCharts.length > 0 });
      }
      showToast(t.clearedRange(rect.range));
    });
  };

  const handleToggleStyle = (key: 'bold' | 'italic') => {
    if (!anchor) return;
    const f = focus ?? anchor;
    const x1 = Math.min(anchor.x, f.x);
    const x2 = Math.max(anchor.x, f.x);
    const y1 = Math.min(anchor.y, f.y);
    const y2 = Math.max(anchor.y, f.y);
    const curCell = cellsMap.get(canonicalKey(buildFullPos(anchor.x, anchor.y, selectedSheetZ)));
    const curVal = Boolean(curCell?.style && styles[curCell.style]?.[key]);
    const positions: number[][] = [];
    for (let y = y1; y <= y2; y++) {
      for (let x = x1; x <= x2; x++) positions.push(buildFullPos(x, y, selectedSheetZ));
    }
    void styleCells(positions, { [key]: !curVal });
  };

  const handlePlotSelection = async () => {
    const rect = getSelectionRect();
    const rangeStr = rect ? rect.range : 'A1:D4';
    const is1D = rect && (rect.y1 === rect.y2 || rect.x1 === rect.x2);
    const code = is1D
      ? `y = r('${rangeStr}', flat=True)\nfig, ax = plt.subplots(figsize=(5.5, 3.6), dpi=150)\nax.plot(range(1, len(y)+1), y, marker='o', linewidth=2)\nax.set_title('${rangeStr}')\nax.grid(True, alpha=0.3)\nfig`
      : `data = r('${rangeStr}')\nfig, ax = plt.subplots(figsize=(5.6, 3.7), dpi=150)\nim = ax.imshow(data, cmap='viridis', aspect='auto')\nax.set_title('${rangeStr}')\nfig.colorbar(im, ax=ax)\nfig`;
    await createChart({ title: `Chart (${rangeStr})`, code, autoRender: true });
  };

  const handlePlotPreset = async (preset: ChartPreset) => {
    setChartPresetOpen(false);
    const rect = getSelectionRect();
    const isMultiCell = Boolean(rect && (rect.x2 > rect.x1 || rect.y2 > rect.y1));
    const rangeArg = isMultiCell && rect ? rect.range : null;
    const title = `${isZh ? preset.nameZh : preset.nameEn}${rangeArg ? ` (${rangeArg})` : ''}`;
    await createChart({ title, code: preset.buildCode(rangeArg), autoRender: true });
  };

  const handlePlotSimpleChart = async (chartType: SimpleChartType) => {
    setChartPresetOpen(false);
    const rect = getSelectionRect();
    const rng = rect ? rect.range : 'A1:B6';
    const opt = SIMPLE_CHART_TYPES.find((c) => c.id === chartType) ?? SIMPLE_CHART_TYPES[0];
    const title = isZh ? opt.nameZh : opt.nameEn;
    const code = buildSimpleChartCode({
      type: chartType,
      range: rng,
      title,
      xLabel: '',
      yLabel: '',
    });
    await createChart({ title, code, contextSheetZ: selectedSheetZ, autoRender: true });
  };

  const animClass =
    sheetTransition === 'closing'
      ? 'opacity-0 scale-90 pointer-events-none transition-all duration-200 ease-in'
      : entered
        ? 'opacity-100 scale-100 transition-all duration-300 ease-out'
        : 'opacity-0 scale-90 pointer-events-none transition-all duration-300 ease-out';

  const anchorVisY = anchor ? actualToVisualY(anchor.y) : null;
  const anchorLeft = anchor
    ? HEADER_W + (anchor.x - 1) * COL_W + (anchor.x <= effFreezeCols ? scrollPos.left : 0)
    : -9999;
  const anchorTop = anchorVisY !== null
    ? HEADER_H + (anchorVisY - 1) * ROW_H + (anchorVisY <= effFreezeRows ? scrollPos.top : 0)
    : -9999;
  const isEditing = Boolean(editingCell && anchor && editingCell.x === anchor.x && editingCell.y === anchor.y);

  const inlineCompletion =
    isEditing && !inlineSuggDismissed && inlineDraft.trimStart().startsWith('=')
      ? getFormulaCompletions(inlineDraft, inlineCaret, false, workspaceMode)
      : null;

  const acceptInlineSuggestion = (item: FormulaSuggestion) => {
    if (!inlineCompletion) return;
    const { nextDraft, nextCaret } = applyFormulaCompletion(inlineDraft, inlineCompletion, item);
    setInlineDraft(nextDraft);
    setInlineCaret(nextCaret);
    setInlineSuggIdx(0);
    setInlineSuggMoved(false);
    setInlineSuggDismissed(item.id !== '__py_prefix__');
    window.requestAnimationFrame(() => {
      const inp = anchorInputRef.current;
      if (inp) {
        inp.focus({ preventScroll: true });
        inp.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  const inlinePopupCoords = (() => {
    if (!inlineCompletion || !scrollRef.current || !anchor || anchorVisY === null) return null;
    const rect = scrollRef.current.getBoundingClientRect();
    const cellScreenX = rect.left + anchorLeft - scrollPos.left;
    const cellScreenY = rect.top + anchorTop - scrollPos.top;
    const popW = 360;
    const popH = 260;
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, cellScreenX));
    const placeAbove = cellScreenY + ROW_H + popH > window.innerHeight - 16;
    const top = placeAbove ? Math.max(12, cellScreenY - popH - 4) : cellScreenY + ROW_H + 2;
    return { left, top, width: popW };
  })();

  return (
    <aside
      style={{ right: rightOffset }}
      className={`fixed top-16 left-3 bottom-12 z-20 flex flex-col paper-panel rounded-2xl overflow-hidden outline-none origin-center ${animClass}`}
      onCopy={(e) => {
        if (editingCell) return;
        const active = document.activeElement;
        if (active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active !== anchorInputRef.current))) {
          return;
        }
        e.preventDefault();
        handleCopyTSV();
      }}
      onPaste={(e) => {
        if (editingCell) return;
        const active = document.activeElement;
        if (active && (active.tagName === 'TEXTAREA' || (active.tagName === 'INPUT' && active !== anchorInputRef.current))) {
          return;
        }
        e.preventDefault();
        handlePasteTSV(e.clipboardData.getData('text/plain'));
      }}
    >
      {/* Header */}
      {isStandard ? (
        getMaxDim() > 3 && (
          <div className="px-4 py-1.5 border-b border-blue-200 dark:border-cyan-500/35 bg-blue-50/80 dark:bg-cyan-500/10 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-blue-800 dark:text-cyan-200 font-medium">
              {t.highDimBanner(getMaxDim())}
            </span>
            <button
              type="button"
              onClick={() => {
                setWorkspaceMode('pro');
                selectSheet(null);
                showToast(t.switchedToPro);
              }}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 dark:bg-cyan-600 dark:hover:bg-cyan-500 text-white text-[11px] font-semibold flex items-center gap-1 transition"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{t.switchToProBtn}</span>
            </button>
          </div>
        )
      ) : (
        <>
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-900/75">
            <div className="min-w-0 flex items-center gap-3">
              <button
                type="button"
                onClick={() => selectSheet(null)}
                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-200 flex items-center gap-1.5 shrink-0 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t.backTo3D}</span>
              </button>
              <div className="min-w-0 flex items-center gap-2">
                <span
                  onDoubleClick={() => startTabRename(selectedSheetZ)}
                  title={t.renameSheetHint}
                  className="px-2 py-0.5 rounded bg-blue-50 dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 font-mono text-[11px] font-bold border border-blue-200 dark:border-cyan-500/40 cursor-pointer hover:border-blue-400 transition"
                >
                  {getSheetHeaderLabel(axes, selectedSheetZ)}
                </span>
                <h3 className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">{t.sheetEditor}</h3>
                {sheetTransition === 'open' && (
                  <span className="hidden sm:inline-flex px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35 font-mono text-[10px]">
                    {t.paused3D}
                  </span>
                )}
                <span className="hidden lg:inline text-[10px] font-mono text-slate-400 truncate">· {pathSub}</span>
              </div>
            </div>
            {/* Quick adjust + Pin & Diff controls */}
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => void adjustCurrentSheetByDelta(-2)}
                className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 font-mono text-slate-700 dark:text-slate-200 transition"
              >
                -2
              </button>
              <button
                type="button"
                onClick={() => void adjustCurrentSheetByDelta(2)}
                className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 font-mono text-slate-700 dark:text-slate-200 transition"
              >
                +2
              </button>
              <button
                type="button"
                onClick={() => {
                  pinCurrentSheet();
                  showToast(t.pinnedToast);
                }}
                className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-500/20 border border-slate-200 dark:border-slate-700 hover:border-amber-300 dark:hover:border-amber-500/50 text-slate-700 dark:text-slate-200 hover:text-amber-700 dark:hover:text-amber-300 font-medium flex items-center gap-1 transition"
              >
                <Pin className="w-3 h-3" />
                <span>{t.pinSheet}</span>
              </button>
              {pinnedSheet && (
                <button
                  type="button"
                  onClick={() => setDiffMode(!diffMode)}
                  className={`px-2 py-0.5 rounded-lg border font-medium transition ${
                    diffMode
                      ? 'bg-amber-500/25 border-amber-400 text-amber-800 dark:text-amber-200 font-semibold'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-amber-400'
                  }`}
                >
                  {t.diffMode}
                </button>
              )}
            </div>
          </div>

          {/* Pinned Banner */}
          {pinnedSheet && (
            <div className="px-4 py-1 bg-amber-50 dark:bg-amber-500/15 border-b border-amber-200 dark:border-amber-500/35 text-[11px] font-mono text-amber-800 dark:text-amber-200 flex items-center justify-between">
              <span className="truncate">
                {t.pinnedPrefix}: {pinnedSheet.label}
              </span>
              <button
                type="button"
                onClick={unpinSheet}
                className="text-amber-700 dark:text-amber-300 hover:underline font-sans font-semibold shrink-0 ml-2"
              >
                {t.unpin}
              </button>
            </div>
          )}
        </>
      )}

      {/* Formula Bar */}
      <FormulaBar sheetZ={selectedSheetZ} />

      {/* Styling Toolbar (FB-006) */}
      <StyleToolbar sheetZ={selectedSheetZ} />

      {/* Compact Data Tools Bar (Sort / Filter / Text to Columns / +Row / +Col) */}
      <div className="px-3 py-1 border-b border-slate-200 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              const next = !autoFilterEnabled;
              setAutoFilterEnabled(next);
              if (!next) {
                setColumnFilters({});
                setFilterPopover(null);
              }
            }}
            className={`px-2 py-0.5 rounded border flex items-center gap-1 font-medium transition ${
              autoFilterEnabled
                ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-cyan-400'
            }`}
          >
            <Filter className="w-3 h-3" />
            <span>{t.autoFilter}</span>
          </button>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => setColumnFilters({})}
              className="px-2 py-0.5 rounded border bg-amber-50 dark:bg-amber-500/20 border-amber-300 dark:border-amber-500/50 text-amber-800 dark:text-amber-200 flex items-center gap-1"
            >
              <FilterX className="w-3 h-3" />
              <span>{t.clearFilters}</span>
            </button>
          )}
          {filterStats && (
            <span className="font-mono text-[10px] text-amber-700 dark:text-amber-300 px-1">
              {t.filteredRows(filterStats.shown, filterStats.total)}
            </span>
          )}

          <div className="w-px h-3.5 bg-slate-300 dark:bg-slate-700 mx-0.5" />

          <button
            type="button"
            onClick={() => handleSortColumn(anchor?.x ?? 1, true)}
            className="px-2 py-0.5 rounded border bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-cyan-400 flex items-center gap-1"
          >
            <ArrowDownAZ className="w-3 h-3" />
            <span>{t.sortAsc}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSortColumn(anchor?.x ?? 1, false)}
            className="px-2 py-0.5 rounded border bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-cyan-400 flex items-center gap-1"
          >
            <ArrowUpZA className="w-3 h-3" />
            <span>{t.sortDesc}</span>
          </button>

          <label className="hidden md:flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-300 px-1 cursor-pointer">
            <input
              type="checkbox"
              checked={filterHasHeader}
              onChange={(e) => setFilterHasHeader(e.target.checked)}
              className="rounded accent-blue-600 dark:accent-cyan-400"
            />
            <span>{t.headerRow}</span>
          </label>

          <div className="w-px h-3.5 bg-slate-300 dark:bg-slate-700 mx-0.5" />

          <button
            type="button"
            onClick={() => openTextToColumns()}
            className="px-2 py-0.5 rounded border bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-cyan-400 flex items-center gap-1"
          >
            <Columns3 className="w-3 h-3" />
            <span>{t.textToCols}</span>
          </button>

          {/* Freeze Panes Dropdown */}
          <div className="relative" onMouseDown={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setFreezeMenuOpen((v) => !v)}
              className={`px-2 py-0.5 rounded border flex items-center gap-1 font-medium transition ${
                sheetFreeze.rows > 0 || sheetFreeze.cols > 0
                  ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-cyan-400'
              }`}
            >
              <Snowflake className="w-3 h-3" />
              <span>
                {sheetFreeze.rows > 0 || sheetFreeze.cols > 0
                  ? t.frozenBadge(sheetFreeze.rows, sheetFreeze.cols)
                  : t.freezePanes}
              </span>
            </button>
            {freezeMenuOpen && (
              <div className="fixed sm:absolute left-0 sm:left-auto mt-1 w-56 paper-panel rounded-xl py-1 shadow-2xl border border-slate-200 dark:border-slate-700 z-50 text-xs">
                <button
                  type="button"
                  onClick={() => applyFreeze(1, 0)}
                  className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  {t.freezeTopRow}
                </button>
                <button
                  type="button"
                  onClick={() => applyFreeze(0, 1)}
                  className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  {t.freezeFirstCol}
                </button>
                {anchor && (anchor.x > 1 || anchor.y > 1) && (
                  <button
                    type="button"
                    onClick={() => applyFreeze(Math.max(0, anchor.y - 1), Math.max(0, anchor.x - 1))}
                    className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    {t.freezeAtCell(
                      `${indexToCol(anchor.x)}${anchor.y}`,
                      Math.max(0, anchor.y - 1),
                      Math.max(0, anchor.x - 1),
                    )}
                  </button>
                )}
                {(sheetFreeze.rows > 0 || sheetFreeze.cols > 0) && (
                  <>
                    <div className="my-1 border-t border-slate-200 dark:border-slate-700" />
                    <button
                      type="button"
                      onClick={() => applyFreeze(0, 0)}
                      className="w-full text-left px-3 py-1.5 hover:bg-amber-50 dark:hover:bg-amber-500/20 text-amber-700 dark:text-amber-300"
                    >
                      {t.unfreezeAll}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => handleShiftGrid('row', anchor?.y ?? 1, 1, `${t.insertRowAbove} (${anchor?.y ?? 1})`)}
            className="px-2 py-0.5 rounded border bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-cyan-400"
          >
            {t.addRowShort}
          </button>
          <button
            type="button"
            onClick={() => handleShiftGrid('col', anchor?.x ?? 1, 1, `${t.insertColLeft} (${indexToCol(anchor?.x ?? 1)})`)}
            className="px-2 py-0.5 rounded border bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-cyan-400"
          >
            {t.addColShort}
          </button>
        </div>
      </div>

      {/* Virtualized Canvas Grid Scroll Container */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 relative overflow-auto bg-white dark:bg-[#0f172a] select-none cursor-cell"
        onScroll={(e) => {
          const el = e.currentTarget;
          setScrollPos({ left: el.scrollLeft, top: el.scrollTop });
        }}
        onContextMenu={(e) => {
          const el = scrollRef.current;
          if (!el) return;
          const rect = el.getBoundingClientRect();
          const lx = e.clientX - rect.left;
          const ly = e.clientY - rect.top;
          if (ly < HEADER_H && lx >= HEADER_W) {
            const col = colFromLocalX(lx, el.scrollLeft);
            if (col !== null) {
              e.preventDefault();
              setHeaderMenu({ kind: 'col', index: col, x: e.clientX, y: e.clientY });
            }
          } else if (lx < HEADER_W && ly >= HEADER_H) {
            const vry = visRowFromLocalY(ly, el.scrollTop);
            if (vry !== null) {
              e.preventDefault();
              setHeaderMenu({ kind: 'row', index: visualToActualY(vry), x: e.clientX, y: e.clientY });
            }
          }
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          if (filterPopover) setFilterPopover(null);
          if (freezeMenuOpen) setFreezeMenuOpen(false);
          const el = scrollRef.current;
          if (el) {
            const rect = el.getBoundingClientRect();
            const lx = e.clientX - rect.left;
            const ly = e.clientY - rect.top;
            if (ly < HEADER_H && lx >= HEADER_W && autoFilterEnabled) {
              const col = colFromLocalX(lx, el.scrollLeft);
              if (col !== null) {
                setFilterPopover({ col, x: e.clientX, y: rect.top + HEADER_H + 2 });
                return;
              }
            }
          }
          const coord = coordFromClient(e.clientX, e.clientY);
          if (!coord) return;
          if (pickTarget) {
            e.preventDefault();
            if (e.shiftKey && anchor) setSelection(anchor, coord);
            else {
              setSelection(coord, coord);
              setIsDragging(true);
            }
            return;
          }
          if (editingCell && (editingCell.x !== coord.x || editingCell.y !== coord.y)) {
            void commitInlineEdit(editingCell.x, editingCell.y, inlineDraft);
          }
          if (editingCell && editingCell.x === coord.x && editingCell.y === coord.y) return;

          const wasSole =
            Boolean(anchor && anchor.x === coord.x && anchor.y === coord.y) &&
            Boolean(focus && focus.x === coord.x && focus.y === coord.y);
          wasAnchorSelectedOnDownRef.current = wasSole;
          mouseDownCoordRef.current = coord;
          draggedBeyondCellRef.current = false;

          e.preventDefault();
          if (e.shiftKey && anchor) {
            setSelection(anchor, coord);
          } else {
            setSelection(coord, coord);
            setIsDragging(true);
          }
          focusAnchorInput();
        }}
        onMouseMove={(e) => {
          if (!isDragging || !anchor) return;
          const coord = coordFromClient(e.clientX, e.clientY);
          if (!coord) return;
          if (coord.x !== anchor.x || coord.y !== anchor.y) draggedBeyondCellRef.current = true;
          setSelection(anchor, coord);
        }}
        onDoubleClick={(e) => {
          if (pickTarget) return;
          const coord = coordFromClient(e.clientX, e.clientY);
          if (!coord) return;
          wasAnchorSelectedOnDownRef.current = false;
          enterCaretEdit(coord.x, coord.y);
        }}
      >
        {/* Sticky HiDPI Canvas viewport */}
        <canvas
          ref={canvasRef}
          className="sticky top-0 left-0 block pointer-events-none"
        />

        {/* Virtual scroll spacer defining full 1000 × 52 scrollable dimensions */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: HEADER_W + totalCols * COL_W,
            height: HEADER_H + displayRowCount * ROW_H,
            pointerEvents: 'none',
          }}
        >
          {/* Single persistent anchor <input> for Google Sheets direct typing & Windows CJK IME */}
          {anchor && !pickTarget && (
            <input
              ref={anchorInputRef}
              data-grid-anchor="true"
              type="text"
              value={isEditing ? inlineDraft : ''}
              style={{
                position: 'absolute',
                left: anchorLeft,
                top: anchorTop,
                width: COL_W,
                height: ROW_H,
                fontFamily: gridFont,
              }}
              onCompositionStart={() => {
                isComposingRef.current = true;
                if (!isEditing) {
                  cancelEditRef.current = false;
                  committingRef.current = false;
                  setInlineDraft('');
                  setEditingCell(anchor, 'replace');
                }
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                setInlineDraft(e.currentTarget.value);
              }}
              onChange={(e) => {
                const v = e.target.value;
                const pos = e.target.selectionStart ?? v.length;
                setInlineCaret(pos);
                setInlineSuggIdx(0);
                setInlineSuggMoved(false);
                setInlineSuggDismissed(false);
                if (!isEditing) {
                  cancelEditRef.current = false;
                  committingRef.current = false;
                  setInlineDraft(v);
                  setEditingCell(anchor, 'replace');
                } else {
                  setInlineDraft(v);
                }
              }}
              onKeyUp={(e) => {
                if (isEditing) {
                  setInlineCaret(e.currentTarget.selectionStart ?? inlineDraft.length);
                }
              }}
              onClick={(e) => {
                if (isEditing) {
                  setInlineCaret(e.currentTarget.selectionStart ?? inlineDraft.length);
                }
              }}
              onBlur={() => {
                setInlineSuggDismissed(false);
                if (isEditing && !isComposingRef.current) {
                  void commitInlineEdit(anchor.x, anchor.y, inlineDraft);
                }
              }}
              onKeyDown={(e) => {
                if (isComposingRef.current || e.nativeEvent.isComposing) return;

                if (isEditing && inlineCompletion && inlineCompletion.items.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setInlineSuggIdx((i) => (i + 1) % inlineCompletion.items.length);
                    setInlineSuggMoved(true);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setInlineSuggIdx((i) => (i - 1 + inlineCompletion.items.length) % inlineCompletion.items.length);
                    setInlineSuggMoved(true);
                    return;
                  }
                  if (e.key === 'Tab') {
                    e.preventDefault();
                    acceptInlineSuggestion(inlineCompletion.items[inlineSuggIdx % inlineCompletion.items.length]);
                    return;
                  }
                  if (e.key === 'Enter' && inlineSuggMoved) {
                    e.preventDefault();
                    acceptInlineSuggestion(inlineCompletion.items[inlineSuggIdx % inlineCompletion.items.length]);
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    setInlineSuggDismissed(true);
                    return;
                  }
                }

                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !isEditing) {
                  e.preventDefault();
                  handleToggleStyle('bold');
                  return;
                }
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i' && !isEditing) {
                  e.preventDefault();
                  handleToggleStyle('italic');
                  return;
                }

                if (!isEditing) {
                  if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.preventDefault();
                    handleDeleteSelection();
                    return;
                  }
                  if (e.key === 'F2' || e.key === 'Enter') {
                    e.preventDefault();
                    enterCaretEdit(anchor.x, anchor.y);
                    return;
                  }
                  if (e.key === 'ArrowUp') { e.preventDefault(); moveSelection(0, -1, e.shiftKey); return; }
                  if (e.key === 'ArrowDown') { e.preventDefault(); moveSelection(0, 1, e.shiftKey); return; }
                  if (e.key === 'ArrowLeft') { e.preventDefault(); moveSelection(-1, 0, e.shiftKey); return; }
                  if (e.key === 'ArrowRight') { e.preventDefault(); moveSelection(1, 0, e.shiftKey); return; }
                  if (e.key === 'Tab') { e.preventDefault(); moveSelection(e.shiftKey ? -1 : 1, 0, false); return; }
                  return;
                }

                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  cancelEditRef.current = true;
                  setEditingCell(null);
                  setInlineDraft('');
                  focusAnchorInput();
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commitInlineEdit(anchor.x, anchor.y, inlineDraft);
                  moveSelection(0, e.shiftKey ? -1 : 1, false);
                  return;
                }
                if (e.key === 'Tab') {
                  e.preventDefault();
                  void commitInlineEdit(anchor.x, anchor.y, inlineDraft);
                  moveSelection(e.shiftKey ? -1 : 1, 0, false);
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  void commitInlineEdit(anchor.x, anchor.y, inlineDraft);
                  moveSelection(0, -1, false);
                  return;
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  void commitInlineEdit(anchor.x, anchor.y, inlineDraft);
                  moveSelection(0, 1, false);
                  return;
                }
                if (editMode === 'replace' && e.key === 'ArrowLeft') {
                  e.preventDefault();
                  void commitInlineEdit(anchor.x, anchor.y, inlineDraft);
                  moveSelection(-1, 0, false);
                  return;
                }
                if (editMode === 'replace' && e.key === 'ArrowRight') {
                  e.preventDefault();
                  void commitInlineEdit(anchor.x, anchor.y, inlineDraft);
                  moveSelection(1, 0, false);
                  return;
                }
              }}
              className={`px-1.5 font-mono text-xs focus:outline-none ${
                isEditing
                  ? 'opacity-100 bg-white text-slate-900 ring-2 ring-inset ring-blue-600 pointer-events-auto cursor-text'
                  : 'opacity-0 pointer-events-none'
              }`}
            />
          )}
        </div>
      </div>

      {/* Footer with Google Sheets-style Sheet Tabs & Stats */}
      <div className="px-3 py-1.5 border-t border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900/75 flex items-center justify-between gap-3 text-[11px] font-mono text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-1 overflow-x-auto min-w-0">
          {Array.from({ length: zCount }, (_, i) => {
            const z = i + 1;
            const active = z === selectedSheetZ;
            const friendlyFallback = isStandard ? t.sheetDefaultName(z) : undefined;
            const tabLabel = getSheetTabLabel(axes, z, friendlyFallback);
            if (editingTabZ === z) {
              return (
                <input
                  key={z}
                  type="text"
                  autoFocus
                  value={tabDraft}
                  placeholder={isStandard ? t.sheetDefaultName(z) : `Z=${z}`}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setTabDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      void commitTabRename(z, e.currentTarget.value);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      tabRenameCancelRef.current = true;
                      setEditingTabZ(null);
                    }
                  }}
                  onBlur={(e) => {
                    void commitTabRename(z, e.currentTarget.value);
                  }}
                  className="w-24 px-2 py-0.5 rounded-md border border-blue-500 dark:border-cyan-400 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-blue-400/50 shrink-0"
                />
              );
            }
            return (
              <button
                key={z}
                type="button"
                onClick={() => selectSheet(z)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  startTabRename(z);
                }}
                title={isStandard ? t.renameSheetHintFriendly : `${t.renameSheetHint} (Z=${z})`}
                className={`px-2.5 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 flex items-center gap-1 transition ${
                  isStandard ? 'font-sans' : 'font-mono'
                } ${
                  active
                    ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-cyan-500/20 hover:text-blue-700 dark:hover:text-cyan-200'
                }`}
              >
                <span>{tabLabel}</span>
                {active && (
                  <span
                    role="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation();
                      startTabRename(z);
                    }}
                    title={isStandard ? t.renameSheetHintFriendly : t.renameSheetHint}
                    className="opacity-75 hover:opacity-100 p-0.5 rounded hover:bg-blue-500/40"
                  >
                    <Pencil className="w-2.5 h-2.5" />
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() =>
              void expandDim({ addZSheet: true }).then(() =>
                showToast(isStandard ? t.sheetAddedFriendly : t.sheetAdded),
              )
            }
            className="px-1.5 py-0.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/50 text-slate-500 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300 shrink-0"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {isStandard ? (
            <>
              {selectionSummary.numeric >= 2 && (
                <span className="hidden md:inline-flex items-center gap-2.5 text-slate-600 dark:text-slate-300 border-r border-slate-300 dark:border-slate-700 pr-2.5 font-sans">
                  <span>
                    {t.selectionSum}:{' '}
                    <strong className="font-mono text-blue-700 dark:text-cyan-300">
                      {Number.isInteger(selectionSummary.sum) ? selectionSummary.sum : selectionSummary.sum.toFixed(2)}
                    </strong>
                  </span>
                  {selectionSummary.avg !== null && (
                    <span>
                      {t.selectionAvg}:{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-300">
                        {selectionSummary.avg.toFixed(2)}
                      </strong>
                    </span>
                  )}
                </span>
              )}
              <span className="font-bold text-blue-700 dark:text-cyan-300">{selRect?.range || '--'}</span>
              <span className="hidden xl:inline font-sans">
                {t.cellsCount}: {selectionSummary.total}
              </span>

              {/* Standard Mode Friendly Chart Picker */}
              <div className="relative shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setChartPresetOpen((v) => !v)}
                  className={`px-2.5 py-1 rounded-lg border font-sans font-medium flex items-center gap-1 transition ${
                    chartPresetOpen
                      ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
                      : 'bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-blue-700 dark:text-cyan-300'
                  }`}
                >
                  <BarChart3 className="w-3 h-3" />
                  <span>{t.insertChart}</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {chartPresetOpen && (
                  <div className="absolute right-0 bottom-full mb-1.5 w-60 paper-panel rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xl py-1 z-50 font-sans">
                    <div className="px-3 py-1 border-b border-slate-200 dark:border-slate-700/70 text-[10px] text-slate-400">
                      {t.dataRangeLabel}: {selRect?.range || 'A1:B6'}
                    </div>
                    <div className="py-0.5">
                      {SIMPLE_CHART_TYPES.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void handlePlotSimpleChart(opt.id)}
                          className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 transition flex flex-col"
                        >
                          <span className="text-xs font-semibold text-slate-800 dark:text-cyan-300">
                            {isZh ? opt.nameZh : opt.nameEn}
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            {isZh ? opt.descZh : opt.descEn}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {(() => {
                const st = getSheetStats(selectedSheetZ);
                if (st.mean === null || st.max === null || st.min === null) return null;
                return (
                  <span className="hidden lg:inline-flex items-center gap-2 text-slate-500 dark:text-slate-400 border-r border-slate-300 dark:border-slate-700 pr-2.5">
                    <span>{t.sheetMean}: <strong className="text-blue-700 dark:text-cyan-300">{st.mean.toFixed(1)}</strong></span>
                    <span>{t.sheetMax}: <strong className="text-amber-600 dark:text-amber-300">{st.max.toFixed(1)}</strong></span>
                    <span>{t.sheetMin}: <strong className="text-slate-700 dark:text-slate-200">{st.min.toFixed(1)}</strong></span>
                  </span>
                );
              })()}
              <span className="font-bold text-blue-700 dark:text-cyan-300">{selRect?.range || '--'}</span>
              <span className="hidden xl:inline">
                {t.cellsCount}: {selectionSummary.total}
              </span>
              <span className="hidden xl:inline">
                {t.numericCount}: {selectionSummary.numeric}
              </span>
              <button
                type="button"
                onClick={() => void handlePlotSelection()}
                className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-blue-700 dark:text-cyan-300 font-sans font-medium flex items-center gap-1 shrink-0 transition"
              >
                <LineChart className="w-3 h-3" />
                <span>{t.plotSelection}</span>
              </button>

              {/* Chart Presets Popover (8 curated Matplotlib templates) */}
              <div className="relative shrink-0" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  onClick={() => setChartPresetOpen((v) => !v)}
                  title={t.chartPresetsHint}
                  className={`px-2 py-1 rounded-lg border font-sans font-medium flex items-center gap-1 transition ${
                    chartPresetOpen
                      ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
                      : 'bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <LayoutTemplate className="w-3 h-3" />
                  <span>{t.chartPresets}</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                {chartPresetOpen && (
                  <div className="absolute right-0 bottom-full mb-1.5 w-60 paper-panel rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xl py-1 z-50 font-sans">
                    <div className="px-3 py-1 border-b border-slate-200 dark:border-slate-700/70 text-[10px] text-slate-400">
                      {t.chartPresetsHint} ({selRect?.range || 'A1:D4'})
                    </div>
                    <div className="max-h-72 overflow-y-auto py-0.5">
                      {CHART_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => void handlePlotPreset(preset)}
                          className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 transition flex flex-col"
                        >
                          <span className="text-xs font-semibold text-slate-800 dark:text-cyan-300">
                            {isZh ? preset.nameZh : preset.nameEn}
                          </span>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            {isZh ? preset.descZh : preset.descEn}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Inline Cell Formula Autocomplete Popover */}
      {inlineCompletion && inlinePopupCoords && inlineCompletion.items.length > 0 && (
        <div
          className="fixed z-50 paper-panel rounded-xl border border-blue-300 dark:border-cyan-500/50 shadow-2xl overflow-hidden text-xs"
          style={{
            left: inlinePopupCoords.left,
            top: inlinePopupCoords.top,
            width: inlinePopupCoords.width,
          }}
        >
          <div className="max-h-56 overflow-y-auto py-1">
            {inlineCompletion.items.map((item, idx) => {
              const active = idx === inlineSuggIdx % inlineCompletion.items.length;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    acceptInlineSuggestion(item);
                  }}
                  onMouseEnter={() => setInlineSuggIdx(idx)}
                  className={`w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 transition ${
                    active
                      ? 'bg-blue-600 text-white dark:bg-cyan-500/25 dark:text-cyan-100'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="font-mono font-semibold text-[11px] truncate">{item.label}</span>
                  <span
                    className={`text-[10px] shrink-0 truncate max-w-[46%] ${
                      active ? 'text-blue-100 dark:text-cyan-300' : 'text-slate-400 dark:text-slate-400'
                    }`}
                  >
                    {isZh ? item.descZh : item.descEn}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="px-3 py-1 border-t border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900/90 text-[10px] text-slate-400 font-mono">
            {t.formulaSuggHint}
          </div>
        </div>
      )}
      {/* Column Filter Popover */}
      {filterPopover && (
        <ColumnFilterPopover
          col={filterPopover.col}
          x={filterPopover.x}
          y={filterPopover.y}
          uniqueValues={getUniqueValuesForCol(filterPopover.col)}
          currentRule={columnFilters[filterPopover.col]}
          hasHeader={filterHasHeader}
          onToggleHeader={setFilterHasHeader}
          onSort={handleSortColumn}
          onApply={(col, rule) => {
            setColumnFilters((prev) => {
              const next = { ...prev };
              if (!rule) delete next[col];
              else next[col] = rule;
              return next;
            });
          }}
          onClose={() => setFilterPopover(null)}
        />
      )}

      {/* Row / Column Header Context Menu */}
      {headerMenu && (
        <div
          className="fixed z-50 w-48 paper-panel rounded-xl py-1 shadow-2xl border border-slate-200 dark:border-slate-700 text-xs"
          style={{
            left: Math.min(headerMenu.x, window.innerWidth - 200),
            top: Math.min(headerMenu.y, window.innerHeight - 240),
          }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          {headerMenu.kind === 'row' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  handleShiftGrid('row', headerMenu.index, 1, `${t.insertRowAbove} (${headerMenu.index})`);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.insertRowAbove}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleShiftGrid('row', headerMenu.index + 1, 1, `${t.insertRowBelow} (${headerMenu.index})`);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.insertRowBelow}
              </button>
              <div className="my-1 border-t border-slate-200 dark:border-slate-700" />
              <button
                type="button"
                onClick={() => {
                  handleShiftGrid('row', headerMenu.index, -1, `${t.deleteRow} (${headerMenu.index})`);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-red-50 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400"
              >
                {t.deleteRow}
              </button>
              <div className="my-1 border-t border-slate-200 dark:border-slate-700" />
              <button
                type="button"
                onClick={() => {
                  applyFreeze(headerMenu.index, sheetFreeze.cols);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.freezeUpToRow(headerMenu.index)}
              </button>
              {(sheetFreeze.rows > 0 || sheetFreeze.cols > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    applyFreeze(0, 0);
                    setHeaderMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-amber-50 dark:hover:bg-amber-500/20 text-amber-700 dark:text-amber-300"
                >
                  {t.unfreezeAll}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  handleShiftGrid('col', headerMenu.index, 1, `${t.insertColLeft} (${indexToCol(headerMenu.index)})`);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.insertColLeft}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleShiftGrid('col', headerMenu.index + 1, 1, `${t.insertColRight} (${indexToCol(headerMenu.index)})`);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.insertColRight}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleShiftGrid('col', headerMenu.index, -1, `${t.deleteCol} (${indexToCol(headerMenu.index)})`);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-red-50 dark:hover:bg-red-500/20 text-red-600 dark:text-red-400"
              >
                {t.deleteCol}
              </button>
              <div className="my-1 border-t border-slate-200 dark:border-slate-700" />
              <button
                type="button"
                onClick={() => {
                  handleSortColumn(headerMenu.index, true);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.sortAsc}
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSortColumn(headerMenu.index, false);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.sortDesc}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoFilterEnabled(true);
                  setFilterPopover({ col: headerMenu.index, x: headerMenu.x, y: headerMenu.y });
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.filterColMenu}
              </button>
              <button
                type="button"
                onClick={() => {
                  openTextToColumns(headerMenu.index);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.textToCols}
              </button>
              <div className="my-1 border-t border-slate-200 dark:border-slate-700" />
              <button
                type="button"
                onClick={() => {
                  applyFreeze(sheetFreeze.rows, headerMenu.index);
                  setHeaderMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-blue-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              >
                {t.freezeUpToCol(indexToCol(headerMenu.index))}
              </button>
              {(sheetFreeze.rows > 0 || sheetFreeze.cols > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    applyFreeze(0, 0);
                    setHeaderMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-amber-50 dark:hover:bg-amber-500/20 text-amber-700 dark:text-amber-300"
                >
                  {t.unfreezeAll}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Text to Columns Modal */}
      {ttcModal && (
        <TextToColumnsModal
          sourceCol={ttcModal.sourceCol}
          rows={ttcModal.rows}
          onApply={async (destCol, results) => {
            const ops: Array<{ pos: number[]; raw: unknown }> = [];
            for (const r of results) {
              r.parts.forEach((val, idx) => {
                ops.push({
                  pos: buildFullPos(destCol + idx, r.rowY, selectedSheetZ),
                  raw: val,
                });
              });
            }
            if (ops.length > 0) {
              await batchWriteCells(ops);
              showToast(t.ttcDone(ops.length));
            }
          }}
          onClose={() => setTtcModal(null)}
        />
      )}
    </aside>
  );
}
