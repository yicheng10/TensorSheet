import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  Code2,
  Crosshair,
  Download,
  LayoutTemplate,
  Move,
  PanelRight,
  Pin,
  PinOff,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { getSheetTabLabel, type ChartData } from '../../types/tensor';
import {
  CHART_PRESETS,
  SIMPLE_CHART_TYPES,
  assignRangeVarInCode,
  buildSimpleChartCode,
  extractFirstRangeFromCode,
  parseSimpleChartConfig,
  type ChartPreset,
  type SimpleChartConfig,
  type SimpleChartType,
} from './chartPresets';

interface ChartWindowProps {
  chart: ChartData;
  docked?: boolean;
}

export function ChartWindow({ chart, docked = false }: ChartWindowProps) {
  const t = useT();
  const workspaceMode = useWorkspaceStore((s) => s.workspaceMode);
  const isStandard = workspaceMode === 'standard';

  const parsedSimple = parseSimpleChartConfig(chart.code);
  const [showCode, setShowCode] = useState(!isStandard && !chart.imageData);
  const [showSimpleSettings, setShowSimpleSettings] = useState(false);
  const [codeDraft, setCodeDraft] = useState(chart.code);
  const [titleDraft, setTitleDraft] = useState(chart.title);
  const [simpleDraft, setSimpleDraft] = useState<SimpleChartConfig>(
    parsedSimple ?? {
      type: 'bar',
      range: extractFirstRangeFromCode(chart.code) || 'A1:B6',
      title: chart.title,
      xLabel: '',
      yLabel: '',
    },
  );
  const [isRendering, setIsRendering] = useState(false);
  const [presetMenuOpen, setPresetMenuOpen] = useState(false);
  const [codeRatio, setCodeRatio] = useState(0.44);
  const [pickVarMode, setPickVarMode] = useState<'cursor' | 'x' | 'y' | 'data' | 'simple' | null>(null);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const codeDraftRef = useRef(chart.code);
  const simpleDraftRef = useRef(simpleDraft);

  const axes = useWorkbookStore((s) => s.axes);
  const updateChart = useWorkbookStore((s) => s.updateChart);
  const renderChart = useWorkbookStore((s) => s.renderChart);
  const deleteChart = useWorkbookStore((s) => s.deleteChart);

  const locale = useWorkspaceStore((s) => s.locale);
  const pickTarget = useWorkspaceStore((s) => s.pickTarget);
  const setPickTarget = useWorkspaceStore((s) => s.setPickTarget);
  const setActiveHighlightCode = useWorkspaceStore((s) => s.setActiveHighlightCode);
  const bringChartToFront = useWorkspaceStore((s) => s.bringChartToFront);
  const activeChartZMap = useWorkspaceStore((s) => s.activeChartZMap);
  const getSelectionRect = useWorkspaceStore((s) => s.getSelectionRect);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const isZh = locale === 'zh-TW';
  codeDraftRef.current = codeDraft;
  simpleDraftRef.current = simpleDraft;

  const hasXVar = /^[ \t]*x[ \t]*=/m.test(codeDraft);
  const hasYVar = /^[ \t]*y[ \t]*=/m.test(codeDraft);
  const hasDataVar = /^[ \t]*data[ \t]*=/m.test(codeDraft);

  const applySimpleConfig = async (nextCfg: SimpleChartConfig) => {
    const nextCode = buildSimpleChartCode(nextCfg);
    const nextTitle = nextCfg.title.trim() || chart.title;
    setSimpleDraft(nextCfg);
    simpleDraftRef.current = nextCfg;
    setTitleDraft(nextTitle);
    setCodeDraft(nextCode);
    codeDraftRef.current = nextCode;
    void updateChart(chart.id, { title: nextTitle });
    setIsRendering(true);
    try {
      await renderChart(chart.id, { code: nextCode, format: 'png', dpi: 150 });
    } finally {
      setIsRendering(false);
    }
  };

  const applyChartPreset = async (preset: ChartPreset) => {
    setPresetMenuOpen(false);
    const rangeStr = extractFirstRangeFromCode(codeDraftRef.current) || getSelectionRect()?.range || null;
    const nextCode = preset.buildCode(rangeStr);
    const nextTitle = `${isZh ? preset.nameZh : preset.nameEn}${rangeStr ? ` (${rangeStr})` : ''}`;
    setCodeDraft(nextCode);
    codeDraftRef.current = nextCode;
    setTitleDraft(nextTitle);
    setActiveHighlightCode(nextCode);
    void updateChart(chart.id, { title: nextTitle });
    setIsRendering(true);
    try {
      await renderChart(chart.id, { code: nextCode, format: chart.format, dpi: 150 });
    } finally {
      setIsRendering(false);
    }
  };

  useEffect(() => {
    setCodeDraft(chart.code);
    codeDraftRef.current = chart.code;
    const nextParsed = parseSimpleChartConfig(chart.code);
    if (nextParsed) {
      setSimpleDraft(nextParsed);
      simpleDraftRef.current = nextParsed;
    }
  }, [chart.code]);
  useEffect(() => setTitleDraft(chart.title), [chart.title]);
  useEffect(() => {
    if (isStandard) setShowCode(false);
  }, [isStandard]);

  const zIndex = activeChartZMap[chart.id] ?? 50;
  const isPickingThis = pickTarget?.kind === 'chart' && pickTarget.chartId === chart.id;

  useEffect(() => {
    if (!isPickingThis) setPickVarMode(null);
  }, [isPickingThis]);

  const insertRangeIntoCode = (rangeStr: string) => {
    const latest = codeDraftRef.current;
    const ta = codeRef.current;
    const token = `r("${rangeStr}")`;
    if (!ta) {
      const nextCode = latest + '\n' + token;
      setCodeDraft(nextCode);
      codeDraftRef.current = nextCode;
      setActiveHighlightCode(nextCode);
      return;
    }
    const start = ta.selectionStart ?? latest.length;
    const end = ta.selectionEnd ?? start;
    const before = latest.slice(0, start);
    const after = latest.slice(end);
    const rOpenMatch = /\br\(\s*(['"]?)([^'")\s]*)$/.exec(before);
    let nextCode: string;
    let nextCaret: number;
    if (rOpenMatch && /^[^)]*\)/.test(after)) {
      const replaceStart = start - rOpenMatch[0].length;
      const closeParenOffset = after.indexOf(')');
      const innerTail = after.slice(0, closeParenOffset + 1);
      const quote = rOpenMatch[1] || '"';
      const replacement = innerTail.includes(',')
        ? `r(${quote}${rangeStr}${quote}${innerTail.slice(innerTail.indexOf(','))}`
        : `r(${quote}${rangeStr}${quote})`;
      nextCode = latest.slice(0, replaceStart) + replacement + after.slice(closeParenOffset + 1);
      nextCaret = replaceStart + replacement.length;
    } else {
      nextCode = before + token + after;
      nextCaret = start + token.length;
    }
    setCodeDraft(nextCode);
    codeDraftRef.current = nextCode;
    setActiveHighlightCode(nextCode);
    window.requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const startPickForVar = (targetVar: 'x' | 'y' | 'data') => {
    if (isPickingThis && pickVarMode === targetVar) {
      setPickTarget(null);
      setPickVarMode(null);
      return;
    }
    const flat = targetVar === 'x' || targetVar === 'y';
    setPickVarMode(targetVar);
    setPickTarget({ kind: 'chart', chartId: chart.id }, (rangeStr: string) => {
      const nextCode = assignRangeVarInCode(codeDraftRef.current, targetVar, rangeStr, flat);
      setCodeDraft(nextCode);
      codeDraftRef.current = nextCode;
      setActiveHighlightCode(nextCode);
      setPickTarget(null);
      setPickVarMode(null);
      showToast(`${targetVar} = r('${rangeStr}'${flat ? ', flat=True' : ''})`);
    });
    setActiveHighlightCode(codeDraftRef.current);
    showToast(`${targetVar.toUpperCase()}: ${t.pickHintChart}`);
  };

  const startPickSimpleRange = () => {
    if (isPickingThis && pickVarMode === 'simple') {
      setPickTarget(null);
      setPickVarMode(null);
      return;
    }
    setPickVarMode('simple');
    setPickTarget({ kind: 'chart', chartId: chart.id }, (rangeStr: string) => {
      const nextCfg: SimpleChartConfig = { ...simpleDraftRef.current, range: rangeStr };
      setPickTarget(null);
      setPickVarMode(null);
      void applySimpleConfig(nextCfg);
    });
    showToast(t.pickHintChartStandard);
  };

  const onCodeSplitDragStart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const bodyEl = bodyRef.current;
    if (!bodyEl) return;
    const rect = bodyEl.getBoundingClientRect();
    const onMove = (me: MouseEvent) => {
      if (rect.height <= 80) return;
      const codePx = rect.bottom - me.clientY;
      const ratio = Math.max(0.18, Math.min(0.82, codePx / rect.height));
      setCodeRatio(ratio);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleRefresh = async (fmt?: 'png' | 'svg') => {
    setIsRendering(true);
    try {
      await renderChart(chart.id, { code: codeDraft, format: fmt ?? chart.format, dpi: 150 });
    } finally {
      setIsRendering(false);
    }
  };

  const handleExport = () => {
    if (!chart.imageData) return;
    const a = document.createElement('a');
    if (chart.format === 'svg') {
      const blob = new Blob([chart.imageData], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = `${chart.title}.svg`;
      a.click();
      URL.revokeObjectURL(url);
    } else {
      a.href = chart.imageData;
      a.download = `${chart.title}.png`;
      a.click();
    }
  };

  const onDragStart = (e: React.MouseEvent) => {
    if (docked) return;
    e.preventDefault();
    bringChartToFront(chart.id);
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = chart.panelState.x;
    const oy = chart.panelState.y;
    const onMove = (me: MouseEvent) => {
      const nx = Math.max(8, Math.min(window.innerWidth - 180, ox + (me.clientX - sx)));
      const ny = Math.max(56, Math.min(window.innerHeight - 100, oy + (me.clientY - sy)));
      useWorkbookStore.setState((s) => ({
        charts: s.charts.map((c) => (c.id === chart.id ? { ...c, panelState: { ...c.panelState, x: nx, y: ny } } : c)),
      }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const latest = useWorkbookStore.getState().charts.find((c) => c.id === chart.id);
      if (latest) void updateChart(chart.id, { panelState: latest.panelState });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const onResizeStart = (e: React.MouseEvent) => {
    if (docked) return;
    e.preventDefault();
    e.stopPropagation();
    bringChartToFront(chart.id);
    const sx = e.clientX;
    const sy = e.clientY;
    const ow = chart.panelState.w;
    const oh = chart.panelState.h;
    const onMove = (me: MouseEvent) => {
      const nw = Math.max(300, Math.min(window.innerWidth - 60, ow + (me.clientX - sx)));
      const nh = Math.max(240, Math.min(window.innerHeight - 80, oh + (me.clientY - sy)));
      useWorkbookStore.setState((s) => ({
        charts: s.charts.map((c) => (c.id === chart.id ? { ...c, panelState: { ...c.panelState, w: nw, h: nh } } : c)),
      }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      const latest = useWorkbookStore.getState().charts.find((c) => c.id === chart.id);
      if (latest) void updateChart(chart.id, { panelState: latest.panelState });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const contextLabel = isStandard
    ? getSheetTabLabel(axes, chart.contextSheetZ, t.sheetDefaultName(chart.contextSheetZ))
    : chart.contextDrawer.length
      ? `${chart.contextDrawer.map((v, i) => `D${i + 4}=${v}`).join(',')}, Z=${chart.contextSheetZ}`
      : `Z=${chart.contextSheetZ}`;

  const isSimpleChart = parsedSimple !== null;

  return (
    <div
      className={
        docked
          ? 'flex flex-col h-full w-full bg-white dark:bg-slate-900'
          : 'fixed paper-panel rounded-2xl overflow-hidden flex flex-col shadow-xl'
      }
      style={
        docked
          ? undefined
          : { left: chart.panelState.x, top: chart.panelState.y, width: chart.panelState.w, height: chart.panelState.h, zIndex }
      }
      onMouseDown={() => !docked && bringChartToFront(chart.id)}
    >
      <div
        className={`px-3 py-2 border-b border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900/90 flex items-center justify-between gap-2 ${docked ? '' : 'cursor-move'}`}
        onMouseDown={onDragStart}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${chart.lastError ? 'bg-red-500' : chart.dirty ? 'bg-orange-500' : 'bg-emerald-500'}`} />
          <input
            type="text"
            value={titleDraft}
            onMouseDown={(e) => e.stopPropagation()}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              const trimmed = titleDraft.trim();
              if (trimmed && trimmed !== chart.title) {
                if (isStandard && isSimpleChart) {
                  void applySimpleConfig({ ...simpleDraftRef.current, title: trimmed });
                } else {
                  void updateChart(chart.id, { title: trimmed });
                }
              }
            }}
            className="text-xs font-semibold text-slate-800 dark:text-slate-100 bg-transparent border-none focus:outline-none focus:bg-white dark:focus:bg-slate-800 focus:ring-1 focus:ring-blue-400 dark:focus:ring-cyan-400 rounded px-1 min-w-0 truncate"
          />
          <span className={`px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-slate-800 text-[10px] text-slate-600 dark:text-cyan-300 shrink-0 ${isStandard ? 'font-sans' : 'font-mono'}`}>
            {contextLabel}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0" onMouseDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRendering}
            className={`p-1 rounded-lg border transition ${chart.dirty ? 'bg-orange-500 text-white border-orange-500' : 'bg-white text-slate-600 border-slate-200 hover:text-blue-700'}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRendering ? 'animate-spin' : ''}`} />
          </button>
          {isStandard ? (
            <button
              type="button"
              onClick={() => setShowSimpleSettings((v) => !v)}
              title={t.chartSettings}
              className={`px-2 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 transition ${
                showSimpleSettings
                  ? 'bg-blue-50 text-blue-700 border-blue-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:text-blue-700'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span className="hidden sm:inline">{t.chartSettings}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowCode((v) => !v)}
              className={`p-1 rounded-lg border transition ${showCode ? 'bg-blue-50 text-blue-700 border-blue-300' : 'bg-white text-slate-600 border-slate-200 hover:text-blue-700'}`}
            >
              <Code2 className="w-3.5 h-3.5" />
            </button>
          )}
          {!docked && (
            <button
              type="button"
              onClick={() => void updateChart(chart.id, { panelState: { ...chart.panelState, pinned: !chart.panelState.pinned } })}
              className={`p-1 rounded-lg border transition ${chart.panelState.pinned ? 'bg-amber-50 text-amber-700 border-amber-300' : 'bg-white text-slate-500 border-slate-200'}`}
            >
              {chart.panelState.pinned ? <Pin className="w-3.5 h-3.5" /> : <PinOff className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              void updateChart(chart.id, {
                panelState: { ...chart.panelState, mode: chart.panelState.mode === 'floating' ? 'docked' : 'floating' },
              })
            }
            className="p-1 rounded-lg bg-white text-slate-600 border border-slate-200 hover:text-blue-700 transition"
          >
            {docked ? <Move className="w-3.5 h-3.5" /> : <PanelRight className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={handleExport}
            title={t.downloadPng}
            className="p-1 rounded-lg bg-white text-slate-600 border border-slate-200 hover:text-blue-700 transition"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void deleteChart(chart.id)}
            className="p-1 rounded-lg bg-white text-slate-400 border border-slate-200 hover:text-red-600 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {chart.dirty && (
        <button
          type="button"
          onClick={() => void handleRefresh()}
          className="px-3 py-1 bg-orange-50 border-b border-orange-200 text-orange-800 text-[11px] font-medium flex items-center justify-center gap-1.5 hover:bg-orange-100 transition"
        >
          <RefreshCw className="w-3 h-3" />
          <span>{t.staleBanner}</span>
        </button>
      )}

      <div ref={bodyRef} className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-slate-950">
        <div className="flex-1 min-h-0 overflow-auto p-2 flex items-center justify-center bg-slate-50/40 dark:bg-slate-950/60">
          {chart.lastError ? (
            <div className="w-full h-full p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[11px] font-mono overflow-auto whitespace-pre-wrap">
              <div className="flex items-center gap-1.5 font-bold mb-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{t.chartError}</span>
              </div>
              {chart.lastError}
            </div>
          ) : chart.imageData ? (
            chart.format === 'svg' ? (
              <div
                className="max-w-full max-h-full [&>svg]:max-w-full [&>svg]:max-h-full [&>svg]:h-auto"
                dangerouslySetInnerHTML={{ __html: chart.imageData }}
              />
            ) : (
              <img src={chart.imageData} alt={chart.title} className="max-w-full max-h-full object-contain rounded" />
            )
          ) : (
            <div className="text-center text-xs text-slate-400 space-y-2">
              <p>{t.notRendered}</p>
              <button
                type="button"
                onClick={() => void handleRefresh()}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-medium hover:bg-blue-700 transition"
              >
                {t.renderChart}
              </button>
            </div>
          )}
        </div>

        {/* Standard Mode: Zero-Code Friendly Chart Settings Drawer */}
        {isStandard && showSimpleSettings && (
          <div className="shrink-0 border-t border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/90 p-3 text-xs space-y-2.5">
            {isSimpleChart ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {t.chartTypeLabel}
                    </span>
                    <select
                      value={simpleDraft.type}
                      onChange={(e) => {
                        const nextType = e.target.value as SimpleChartType;
                        void applySimpleConfig({ ...simpleDraft, type: nextType });
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs"
                    >
                      {SIMPLE_CHART_TYPES.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {isZh ? opt.nameZh : opt.nameEn}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {t.dataRangeLabel}
                    </span>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={simpleDraft.range}
                        onChange={(e) => setSimpleDraft({ ...simpleDraft, range: e.target.value })}
                        className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-800 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={startPickSimpleRange}
                        className={`px-2 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 shrink-0 transition ${
                          isPickingThis && pickVarMode === 'simple'
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                        }`}
                      >
                        <Crosshair className="w-3 h-3" />
                        <span>{isPickingThis && pickVarMode === 'simple' ? t.picking : t.selectDataRange}</span>
                      </button>
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {t.chartTitleField}
                    </span>
                    <input
                      type="text"
                      value={simpleDraft.title}
                      onChange={(e) => setSimpleDraft({ ...simpleDraft, title: e.target.value })}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100"
                    />
                  </label>
                  <label className={`space-y-1 ${simpleDraft.type === 'pie' ? 'opacity-40 pointer-events-none' : ''}`}>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {t.xAxisLabel}
                    </span>
                    <input
                      type="text"
                      value={simpleDraft.xLabel}
                      onChange={(e) => setSimpleDraft({ ...simpleDraft, xLabel: e.target.value })}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100"
                    />
                  </label>
                  <label className={`space-y-1 ${simpleDraft.type === 'pie' ? 'opacity-40 pointer-events-none' : ''}`}>
                    <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                      {t.yAxisLabel}
                    </span>
                    <input
                      type="text"
                      value={simpleDraft.yLabel}
                      onChange={(e) => setSimpleDraft({ ...simpleDraft, yLabel: e.target.value })}
                      className="w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100"
                    />
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isRendering}
                    onClick={() => void applySimpleConfig(simpleDraft)}
                    className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition disabled:opacity-50"
                  >
                    {t.updateChart}
                  </button>
                </div>
              </>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.customChartNotice}</p>
            )}
          </div>
        )}

        {/* Pro Mode: Full Matplotlib Python Script Editor */}
        {!isStandard && showCode && (
          <>
            {/* Draggable horizontal splitter to adjust chart vs. Python code ratio */}
            <div
              onMouseDown={onCodeSplitDragStart}
              title={t.dragResizeCode}
              className="h-2 shrink-0 cursor-row-resize bg-slate-200 dark:bg-slate-800 hover:bg-blue-400/70 dark:hover:bg-cyan-500/60 flex items-center justify-center transition group"
            >
              <div className="w-10 h-0.5 rounded-full bg-slate-400 dark:bg-slate-600 group-hover:bg-white transition" />
            </div>
            <div
              style={{ height: `${Math.round(codeRatio * 100)}%` }}
              className="shrink-0 min-h-[110px] bg-slate-900 text-slate-100 p-2 flex flex-col gap-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-blue-300 font-semibold">Python</span>
                  {hasXVar && (
                    <button
                      type="button"
                      onClick={() => startPickForVar('x')}
                      className={`px-1.5 py-0.5 rounded flex items-center gap-1 border font-mono font-semibold transition ${
                        isPickingThis && pickVarMode === 'x'
                          ? 'bg-amber-500 text-white border-amber-400'
                          : 'bg-slate-800 text-cyan-300 border-slate-600 hover:border-cyan-400'
                      }`}
                    >
                      <Crosshair className="w-2.5 h-2.5" />
                      <span>{isPickingThis && pickVarMode === 'x' ? t.picking : t.pickX}</span>
                    </button>
                  )}
                  {hasYVar && (
                    <button
                      type="button"
                      onClick={() => startPickForVar('y')}
                      className={`px-1.5 py-0.5 rounded flex items-center gap-1 border font-mono font-semibold transition ${
                        isPickingThis && pickVarMode === 'y'
                          ? 'bg-amber-500 text-white border-amber-400'
                          : 'bg-slate-800 text-amber-300 border-slate-600 hover:border-amber-400'
                      }`}
                    >
                      <Crosshair className="w-2.5 h-2.5" />
                      <span>{isPickingThis && pickVarMode === 'y' ? t.picking : t.pickY}</span>
                    </button>
                  )}
                  {!hasXVar && !hasYVar && hasDataVar && (
                    <button
                      type="button"
                      onClick={() => startPickForVar('data')}
                      className={`px-1.5 py-0.5 rounded flex items-center gap-1 border font-mono font-semibold transition ${
                        isPickingThis && pickVarMode === 'data'
                          ? 'bg-amber-500 text-white border-amber-400'
                          : 'bg-slate-800 text-emerald-300 border-slate-600 hover:border-emerald-400'
                      }`}
                    >
                      <Crosshair className="w-2.5 h-2.5" />
                      <span>{isPickingThis && pickVarMode === 'data' ? t.picking : t.pickData}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (isPickingThis && pickVarMode === 'cursor') {
                        setPickTarget(null);
                        setPickVarMode(null);
                      } else {
                        setPickVarMode('cursor');
                        setPickTarget({ kind: 'chart', chartId: chart.id }, insertRangeIntoCode);
                        setActiveHighlightCode(codeDraftRef.current);
                        showToast(t.pickHintChart);
                      }
                    }}
                    className={`px-1.5 py-0.5 rounded flex items-center gap-1 border transition ${
                      isPickingThis && pickVarMode === 'cursor'
                        ? 'bg-amber-500 text-white border-amber-400'
                        : 'bg-slate-800 text-slate-200 border-slate-600 hover:border-blue-400'
                    }`}
                  >
                    <Crosshair className="w-2.5 h-2.5" />
                    <span>{isPickingThis && pickVarMode === 'cursor' ? t.picking : t.pick2DRange}</span>
                  </button>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setPresetMenuOpen((v) => !v)}
                      className="px-1.5 py-0.5 rounded flex items-center gap-1 border bg-slate-800 text-slate-200 border-slate-600 hover:border-cyan-400 transition"
                      title={t.chartPresetsHint}
                    >
                      <LayoutTemplate className="w-2.5 h-2.5" />
                      <span>{t.chartPresets}</span>
                      <ChevronDown className="w-2.5 h-2.5" />
                    </button>
                    {presetMenuOpen && (
                      <div
                        className="absolute left-0 bottom-full mb-1 w-56 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1 z-50 text-[11px]"
                        onMouseLeave={() => setPresetMenuOpen(false)}
                      >
                        {CHART_PRESETS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => void applyChartPreset(preset)}
                            className="w-full text-left px-2.5 py-1.5 hover:bg-slate-800 transition flex flex-col"
                          >
                            <span className="font-semibold text-cyan-300">
                              {isZh ? preset.nameZh : preset.nameEn}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {isZh ? preset.descZh : preset.descEn}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={chart.format}
                    onChange={(e) => void handleRefresh(e.target.value as 'png' | 'svg')}
                    className="bg-slate-800 border border-slate-600 rounded px-1 py-0.5 text-[10px] font-mono text-slate-200"
                  >
                    <option value="png">PNG</option>
                    <option value="svg">SVG</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleRefresh()}
                    className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium"
                  >
                    {t.run} (Ctrl+Enter)
                  </button>
                </div>
              </div>
              <textarea
                ref={codeRef}
                value={codeDraft}
                onChange={(e) => {
                  setCodeDraft(e.target.value);
                  codeDraftRef.current = e.target.value;
                  setActiveHighlightCode(e.target.value);
                }}
                onFocus={() => setActiveHighlightCode(codeDraftRef.current)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void handleRefresh();
                  }
                }}
                className="w-full flex-1 min-h-0 bg-slate-950/80 border border-slate-700 rounded-lg p-2 font-mono text-[11px] leading-relaxed text-slate-100 focus:outline-none focus:border-blue-500 resize-none"
              />
            </div>
          </>
        )}
      </div>

      {!docked && (
        <div onMouseDown={onResizeStart} className="absolute bottom-0 right-0 w-4 h-4 cursor-nwse-resize">
          <div className="absolute bottom-1 right-1 w-2.5 h-2.5 border-r-2 border-b-2 border-slate-400" />
        </div>
      )}
    </div>
  );
}
