import { useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  Compass,
  Download,
  FilePlus2,
  FolderOpen,
  LineChart,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  Square,
  Table2,
  Terminal,
  Undo2,
} from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore, type WorkspaceMode } from '../../store/useWorkspaceStore';
import { getSheetHeaderLabel } from '../../types/tensor';
import { buildSimpleChartCode, SIMPLE_CHART_TYPES, type SimpleChartType } from '../charts/chartPresets';

export function TopToolbar() {
  const t = useT();
  const [refreshMenuOpen, setRefreshMenuOpen] = useState(false);
  const [simpleChartMenuOpen, setSimpleChartMenuOpen] = useState(false);

  const meta = useWorkbookStore((s) => s.meta);
  const currentFilePath = useWorkbookStore((s) => s.currentFilePath);
  const unsavedChanges = useWorkbookStore((s) => s.unsavedChanges);
  const canUndo = useWorkbookStore((s) => s.canUndo);
  const canRedo = useWorkbookStore((s) => s.canRedo);
  const undoLabel = useWorkbookStore((s) => s.undoLabel);
  const redoLabel = useWorkbookStore((s) => s.redoLabel);
  const axes = useWorkbookStore((s) => s.axes);
  const navStack = useWorkbookStore((s) => s.navStack);
  const selectedSheetZ = useWorkbookStore((s) => s.selectedSheetZ);
  const sheetTransition = useWorkbookStore((s) => s.sheetTransition);
  const heatmapEnabled = useWorkbookStore((s) => s.heatmapEnabled);
  const macroStat = useWorkbookStore((s) => s.macroStat);
  const voxelEnabled = useWorkbookStore((s) => s.voxelEnabled);
  const kernelState = useWorkbookStore((s) => s.kernelState);
  const kernelProgress = useWorkbookStore((s) => s.kernelProgress);
  const macros = useWorkbookStore((s) => s.macros);
  const cellsMap = useWorkbookStore((s) => s.cellsMap);
  const charts = useWorkbookStore((s) => s.charts);

  const getMaxDim = useWorkbookStore((s) => s.getMaxDim);
  const getTotalLayers = useWorkbookStore((s) => s.getTotalLayers);
  const getCurrentLayer = useWorkbookStore((s) => s.getCurrentLayer);
  const getDimExtent = useWorkbookStore((s) => s.getDimExtent);
  const getDirtyCount = useWorkbookStore((s) => s.getDirtyCount);
  const jumpToRoot = useWorkbookStore((s) => s.jumpToRoot);
  const jumpToStackIdx = useWorkbookStore((s) => s.jumpToStackIdx);
  const selectSheet = useWorkbookStore((s) => s.selectSheet);
  const openSheetImmediate = useWorkbookStore((s) => s.openSheetImmediate);
  const expandDim = useWorkbookStore((s) => s.expandDim);
  const evalCells = useWorkbookStore((s) => s.evalCells);
  const interruptKernel = useWorkbookStore((s) => s.interruptKernel);
  const triggerCameraReset = useWorkbookStore((s) => s.triggerCameraReset);
  const createChart = useWorkbookStore((s) => s.createChart);
  const runMacro = useWorkbookStore((s) => s.runMacro);
  const newWorkbook = useWorkbookStore((s) => s.newWorkbook);
  const openFileNative = useWorkbookStore((s) => s.openFileNative);
  const saveFileNative = useWorkbookStore((s) => s.saveFileNative);
  const exportFileNative = useWorkbookStore((s) => s.exportFileNative);
  const undo = useWorkbookStore((s) => s.undo);
  const redo = useWorkbookStore((s) => s.redo);
  const setMacroStat = useWorkbookStore((s) => s.setMacroStat);
  const setVoxelEnabled = useWorkbookStore((s) => s.setVoxelEnabled);

  const workspaceMode = useWorkspaceStore((s) => s.workspaceMode);
  const setWorkspaceMode = useWorkspaceStore((s) => s.setWorkspaceMode);
  const locale = useWorkspaceStore((s) => s.locale);
  const theme = useWorkspaceStore((s) => s.theme);
  const openSettings = useWorkspaceStore((s) => s.openSettings);
  const setMacroPanelOpen = useWorkspaceStore((s) => s.setMacroPanelOpen);
  const macroPanelOpen = useWorkspaceStore((s) => s.macroPanelOpen);
  const getSelectionRect = useWorkspaceStore((s) => s.getSelectionRect);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const isStandard = workspaceMode === 'standard';
  const isDark = theme === 'cad';
  const isZh = locale === 'zh-TW';
  const maxDim = getMaxDim();
  const totalLayers = getTotalLayers();
  const curLayer = getCurrentLayer();
  const dirtyCount = getDirtyCount();
  void cellsMap;
  void charts;

  const displayName = currentFilePath
    ? currentFilePath.split(/[\\/]/).pop() || meta.title
    : meta.title;

  const handleSwitchMode = (target: WorkspaceMode) => {
    if (target === workspaceMode) return;
    setWorkspaceMode(target);
    if (target === 'standard') {
      openSheetImmediate(selectedSheetZ ?? 1);
      showToast(t.switchedToStandard);
    } else {
      selectSheet(null);
      showToast(t.switchedToPro);
    }
  };

  const handleCreateSimpleChart = async (chartType: SimpleChartType) => {
    setSimpleChartMenuOpen(false);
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
    await createChart({
      title,
      code,
      contextSheetZ: selectedSheetZ ?? 1,
      autoRender: true,
    });
  };

  const handleRefresh = async (scope: 'sheet' | 'workbook', force = false) => {
    setRefreshMenuOpen(false);
    const res = await evalCells({ scope, force, includeCharts: true });
    if (res.interrupted) showToast('Interrupted');
    else if (res.cycleKeys.length > 0) showToast(`Cycle: ${res.cycleKeys.join(', ')}`);
    else if (Object.keys(res.errors).length > 0) showToast(`${Object.keys(res.errors).length} error(s)`);
    else showToast(force ? 'Recalculated all' : scope === 'sheet' ? 'Sheet refreshed' : 'Workbook refreshed');
  };

  const pinnedMacros = macros.filter((m) => m.pinnedToToolbar);

  return (
    <header className="fixed top-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
      {/* Left: Brand + Mode Switcher + (Pro: Breadcrumb) */}
      <div className="pointer-events-auto flex items-center gap-2 px-3 py-1.5 rounded-xl paper-panel max-w-full overflow-x-auto">
        <div className="flex items-center gap-2 pr-2 border-r border-slate-200 dark:border-slate-700/80 shrink-0">
          <div
            className={`w-2.5 h-2.5 rounded-sm ${
              isDark ? 'bg-cyan-400 shadow-[0_0_10px_#22d3ee]' : 'bg-blue-600'
            }`}
          />
          <span className="font-bold tracking-tight text-sm text-slate-900 dark:text-slate-100">
            TensorSheet
          </span>
          {!isStandard && (
            <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-cyan-500/15 border border-slate-200 dark:border-cyan-500/40 font-mono text-[10px] font-semibold text-slate-600 dark:text-cyan-300">
              {maxDim}D
            </span>
          )}
          <span
            className="hidden lg:inline text-[11px] font-mono text-slate-500 dark:text-slate-400 max-w-[140px] truncate"
            title={currentFilePath || displayName}
          >
            {unsavedChanges ? '● ' : ''}
            {displayName}
          </span>
        </div>

        {/* Prominent Dual-Mode Segmented Switcher */}
        <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px] shrink-0">
          <button
            type="button"
            onClick={() => handleSwitchMode('standard')}
            title={t.modeStandardDesc}
            className={`px-2.5 py-0.5 rounded-md font-semibold flex items-center gap-1.5 transition ${
              isStandard
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Table2 className="w-3.5 h-3.5" />
            <span>{t.modeStandard}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchMode('pro')}
            title={t.modeProDesc}
            className={`px-2.5 py-0.5 rounded-md font-semibold flex items-center gap-1.5 transition ${
              !isStandard
                ? 'bg-blue-600 dark:bg-cyan-500/25 text-white dark:text-cyan-200 dark:border dark:border-cyan-400/50 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{t.modePro}</span>
          </button>
        </div>

        {/* Recursive Breadcrumb (Pro Mode Only) */}
        {!isStandard && (
          <nav className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap pl-1 border-l border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={jumpToRoot}
              className={
                navStack.length === 0 && selectedSheetZ === null
                  ? 'text-blue-700 dark:text-cyan-300 font-semibold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-cyan-300'
              }
            >
              {totalLayers === 1 ? t.drawer3d : `${totalLayers * 3}D ${t.drawerSpace}`}
            </button>
            {navStack.map((entry, idx) => {
              const labelParts = [`${axes[entry.d0]?.name || `D${entry.d0 + 1}`}:${entry.v0}`];
              if (getDimExtent(entry.d1) > 1) labelParts.push(`${axes[entry.d1]?.name || `D${entry.d1 + 1}`}:${entry.v1}`);
              if (getDimExtent(entry.d2) > 1) labelParts.push(`${axes[entry.d2]?.name || `D${entry.d2 + 1}`}:${entry.v2}`);
              const isLast = idx === navStack.length - 1 && selectedSheetZ === null;
              return (
                <span key={idx} className="flex items-center gap-1.5">
                  <span className="text-slate-300 dark:text-slate-600">/</span>
                  <button
                    type="button"
                    onClick={() => jumpToStackIdx(idx)}
                    className={`font-mono ${
                      isLast
                        ? 'text-blue-700 dark:text-cyan-300 font-semibold'
                        : 'text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-cyan-300'
                    }`}
                  >
                    [{labelParts.join(', ')}]
                  </button>
                </span>
              );
            })}
            {selectedSheetZ !== null && curLayer === 1 && (
              <span className="flex items-center gap-1.5">
                <span className="text-slate-300 dark:text-slate-600">/</span>
                <span className="text-blue-700 dark:text-amber-300 font-semibold font-mono">
                  {getSheetHeaderLabel(axes, selectedSheetZ)}
                </span>
              </span>
            )}
          </nav>
        )}
      </div>

      {/* Right Action Bar */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
        {isStandard ? (
          <>
            {/* Standard Mode: Clean Everyday Spreadsheet Actions */}
            <button
              type="button"
              onClick={() =>
                void newWorkbook().then(() => {
                  openSheetImmediate(1);
                  showToast(t.newWorkbookFriendly);
                })
              }
              className="px-2 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 flex items-center gap-1"
            >
              <FilePlus2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t.newWorkbookFriendly}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void openFileNative()
                  .then((msg) => msg && showToast(msg))
                  .catch((e) => showToast(String(e)))
              }
              className="px-2 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 flex items-center gap-1"
              title="Ctrl+O"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t.open}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void saveFileNative(false)
                  .then((p) => p && showToast(t.savedTo(p)))
                  .catch((e) => showToast(String(e)))
              }
              className={`px-2 py-1.5 rounded-xl paper-panel text-xs font-medium flex items-center gap-1 ${
                unsavedChanges
                  ? 'text-blue-700 dark:text-amber-300 border-blue-300 dark:border-amber-500/50'
                  : 'text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300'
              }`}
              title="Ctrl+S"
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t.save}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void exportFileNative('csv')
                  .then((p) => p && showToast(t.savedTo(p)))
                  .catch((e) => showToast(String(e)))
              }
              className="px-2 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{t.exportCsv}</span>
            </button>

            {/* Undo / Redo */}
            <div className="flex items-center rounded-xl paper-panel overflow-hidden">
              <button
                type="button"
                disabled={!canUndo}
                onClick={() =>
                  void undo().then((label) => {
                    if (label) showToast(t.undoneToast(label));
                  })
                }
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 disabled:opacity-35 disabled:cursor-not-allowed transition"
                title={`${t.undo}${undoLabel ? `: ${undoLabel}` : ''} (Ctrl+Z)`}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={() =>
                  void redo().then((label) => {
                    if (label) showToast(t.redoneToast(label));
                  })
                }
                className="p-1.5 border-l border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 disabled:opacity-35 disabled:cursor-not-allowed transition"
                title={`${t.redo}${redoLabel ? `: ${redoLabel}` : ''} (Ctrl+Y)`}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Code-Free Insert Chart Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setSimpleChartMenuOpen((v) => !v)}
                className="px-2.5 py-1.5 rounded-xl paper-panel text-xs font-medium text-blue-700 dark:text-cyan-300 hover:bg-blue-50 dark:hover:bg-cyan-500/15 flex items-center gap-1"
              >
                <BarChart3 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.insertChart}</span>
                <ChevronDown className="w-3 h-3" />
              </button>
              {simpleChartMenuOpen && (
                <div
                  className="absolute right-0 mt-1 w-64 rounded-xl paper-panel p-1 z-50 text-xs shadow-xl"
                  onMouseLeave={() => setSimpleChartMenuOpen(false)}
                >
                  {SIMPLE_CHART_TYPES.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void handleCreateSimpleChart(opt.id)}
                      className="w-full text-left px-3 py-2 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 flex flex-col transition"
                    >
                      <span className="font-semibold text-slate-800 dark:text-cyan-300">
                        {isZh ? opt.nameZh : opt.nameEn}
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        {isZh ? opt.descZh : opt.descEn}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => openSettings('general')}
              className="px-2.5 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 flex items-center gap-1"
              title={t.settings}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.settings}</span>
            </button>
          </>
        ) : (
          <>
            {/* Pro Mode: Full Science & Engineering Controls */}
            {curLayer >= 2 && heatmapEnabled && (
              <div className="flex items-center rounded-xl paper-panel p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMacroStat('mean')}
                  className={`px-2 py-1 rounded-lg font-medium transition ${
                    macroStat === 'mean'
                      ? 'bg-blue-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:border dark:border-cyan-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.macroStatMean}
                </button>
                <button
                  type="button"
                  onClick={() => setMacroStat('max')}
                  className={`px-2 py-1 rounded-lg font-medium transition ${
                    macroStat === 'max'
                      ? 'bg-blue-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:border dark:border-cyan-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.macroStatMax}
                </button>
              </div>
            )}

            {curLayer === 1 && sheetTransition !== 'open' && (
              <div className="flex items-center rounded-xl paper-panel p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setVoxelEnabled(false)}
                  className={`px-2 py-1 rounded-lg font-medium transition ${
                    !voxelEnabled
                      ? 'bg-blue-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:border dark:border-cyan-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.modeFolder}
                </button>
                <button
                  type="button"
                  onClick={() => setVoxelEnabled(true)}
                  className={`px-2 py-1 rounded-lg font-medium transition ${
                    voxelEnabled
                      ? 'bg-blue-600 text-white dark:bg-cyan-500/20 dark:text-cyan-300 dark:border dark:border-cyan-500/40'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.modeVoxel}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                void openFileNative()
                  .then((msg) => msg && showToast(msg))
                  .catch((e) => showToast(String(e)))
              }
              className="px-2 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 flex items-center gap-1"
              title="Ctrl+O"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t.open}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void saveFileNative(false)
                  .then((p) => p && showToast(t.savedTo(p)))
                  .catch((e) => showToast(String(e)))
              }
              className={`px-2 py-1.5 rounded-xl paper-panel text-xs font-medium flex items-center gap-1 ${
                unsavedChanges
                  ? 'text-blue-700 dark:text-amber-300 border-blue-300 dark:border-amber-500/50'
                  : 'text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300'
              }`}
              title="Ctrl+S"
            >
              <Save className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t.save}</span>
            </button>

            <div className="flex items-center rounded-xl paper-panel overflow-hidden">
              <button
                type="button"
                disabled={!canUndo}
                onClick={() =>
                  void undo().then((label) => {
                    if (label) showToast(t.undoneToast(label));
                  })
                }
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 disabled:opacity-35 disabled:cursor-not-allowed transition"
                title={`${t.undo}${undoLabel ? `: ${undoLabel}` : ''} (Ctrl+Z)`}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={() =>
                  void redo().then((label) => {
                    if (label) showToast(t.redoneToast(label));
                  })
                }
                className="p-1.5 border-l border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 disabled:opacity-35 disabled:cursor-not-allowed transition"
                title={`${t.redo}${redoLabel ? `: ${redoLabel}` : ''} (Ctrl+Y)`}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {kernelState === 'busy' && (
              <button
                type="button"
                onClick={() => void interruptKernel()}
                className="px-2.5 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1 shadow"
              >
                <Square className="w-3 h-3" />
                <span>
                  {t.stop}
                  {kernelProgress ? ` (${kernelProgress.current}/${kernelProgress.total})` : ''}
                </span>
              </button>
            )}

            {/* Layered Refresh */}
            <div className="relative">
              <div className="flex items-center rounded-xl paper-panel overflow-hidden">
                <button
                  type="button"
                  onClick={() => void handleRefresh('workbook', false)}
                  className={`px-2 py-1.5 text-xs font-semibold flex items-center gap-1 transition ${
                    dirtyCount > 0
                      ? 'text-orange-700 dark:text-amber-300 bg-orange-50 dark:bg-amber-500/20 hover:bg-orange-100 dark:hover:bg-amber-500/30'
                      : 'text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300'
                  }`}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${kernelState === 'busy' ? 'animate-spin' : ''}`} />
                  <span>
                    {t.refresh}
                    {dirtyCount > 0 ? ` (${dirtyCount})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setRefreshMenuOpen((v) => !v)}
                  className="px-1 py-1.5 border-l border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-cyan-300"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
              {refreshMenuOpen && (
                <div
                  className="absolute right-0 mt-1 w-52 rounded-xl paper-panel p-1 z-50 text-xs shadow-xl"
                  onMouseLeave={() => setRefreshMenuOpen(false)}
                >
                  <button
                    type="button"
                    onClick={() => void handleRefresh('sheet', false)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 flex justify-between"
                  >
                    <span>{t.refreshSheet}</span>
                    <kbd className="font-mono text-[10px] text-slate-400">F9</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRefresh('workbook', false)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-blue-50 dark:hover:bg-slate-800 flex justify-between"
                  >
                    <span>{t.refreshAll}</span>
                    <kbd className="font-mono text-[10px] text-slate-400">Shift+F9</kbd>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRefresh('workbook', true)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-orange-50 dark:hover:bg-amber-500/20 text-orange-700 dark:text-amber-300 flex justify-between"
                  >
                    <span>{t.forceRecalc}</span>
                    <kbd className="font-mono text-[10px] text-orange-400">Ctrl+Shift+F9</kbd>
                  </button>
                </div>
              )}
            </div>

            {pinnedMacros.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  const rect = getSelectionRect();
                  void runMacro({
                    macroId: m.id,
                    selection: rect ? { range: rect.range, x1: rect.x1, y1: rect.y1, x2: rect.x2, y2: rect.y2 } : {},
                  }).then((r) => showToast(r.ok ? `Ran "${m.name}"` : 'Macro error'));
                }}
                className="px-2 py-1.5 rounded-xl paper-panel text-xs font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-500/15 flex items-center gap-1"
              >
                <Play className="w-3 h-3" />
                <span className="max-w-[96px] truncate">{m.name}</span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                const rect = getSelectionRect();
                const rng = rect ? rect.range : 'A1:D4';
                void createChart({
                  title: `Chart (${rng})`,
                  code: `data = r('${rng}')\nfig, ax = plt.subplots(figsize=(5.5, 3.6), dpi=150)\nim = ax.imshow(data, cmap='turbo', aspect='auto')\nax.set_title('${rng}')\nfig.colorbar(im, ax=ax)\nfig`,
                  autoRender: true,
                });
              }}
              className="px-2 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 flex items-center gap-1"
            >
              <LineChart className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">+ {t.chart}</span>
            </button>

            <button
              type="button"
              onClick={() => setMacroPanelOpen(!macroPanelOpen)}
              className={`px-2 py-1.5 rounded-xl paper-panel text-xs font-medium flex items-center gap-1 ${
                macroPanelOpen
                  ? 'text-blue-700 dark:text-cyan-300 border-blue-300 dark:border-cyan-500/50 bg-blue-50 dark:bg-cyan-500/15'
                  : 'text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{t.macros}</span>
            </button>

            {maxDim < 4 && (
              <button
                type="button"
                onClick={() =>
                  void expandDim({ dimIndex: 3, minSize: 2 }).then(() => {
                    jumpToRoot();
                    showToast('Expanded to 4D–6D macro drawers');
                  })
                }
                className="px-2 py-1.5 rounded-xl paper-panel text-xs font-semibold text-blue-700 dark:text-cyan-300 hover:bg-blue-50 dark:hover:bg-cyan-500/15 border-blue-200 dark:border-cyan-500/40"
              >
                {t.expand6d}
              </button>
            )}

            {curLayer === 1 && (
              <button
                type="button"
                onClick={() => void expandDim({ addZSheet: true }).then(() => showToast(t.sheetAdded))}
                className="px-2 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300"
              >
                {t.addSheet}
              </button>
            )}

            <button
              type="button"
              onClick={() => openSettings('general')}
              className="px-2.5 py-1.5 rounded-xl paper-panel text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-300 flex items-center gap-1"
              title={t.settings}
            >
              <Settings className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t.settings}</span>
            </button>

            <button
              type="button"
              onClick={triggerCameraReset}
              className="p-1.5 rounded-xl paper-panel text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300"
              title={t.resetView}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
