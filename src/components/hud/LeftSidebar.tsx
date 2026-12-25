import { useState } from 'react';
import { ChevronDown, ChevronLeft, Download, FilePlus2, Search, Settings, Upload } from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { cellHasData } from '../../types/tensor';
import { computeTrilinearProbe } from '../scene3d/OptInOverlays';
import { VisualQueryPanel } from './VisualQueryPanel';

export function LeftSidebar() {
  const t = useT();
  const [activeTab, setActiveTab] = useState<'data' | 'visual' | 'query'>('data');
  const [cooText, setCooText] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const leftCollapsed = useWorkspaceStore((s) => s.leftCollapsed);
  const toggleLeftCollapsed = useWorkspaceStore((s) => s.toggleLeftCollapsed);
  const openSettings = useWorkspaceStore((s) => s.openSettings);
  const showToast = useWorkspaceStore((s) => s.showToast);
  const searchHighlightKeys = useWorkspaceStore((s) => s.searchHighlightKeys);

  const cellsMap = useWorkbookStore((s) => s.cellsMap);
  const axes = useWorkbookStore((s) => s.axes);
  const sheetTransition = useWorkbookStore((s) => s.sheetTransition);
  const kernelHealth = useWorkbookStore((s) => s.kernelHealth);
  const getMaxDim = useWorkbookStore((s) => s.getMaxDim);
  const getCurrentLayer = useWorkbookStore((s) => s.getCurrentLayer);
  const getDimExtent = useWorkbookStore((s) => s.getDimExtent);
  const buildFullPos = useWorkbookStore((s) => s.buildFullPos);
  const getCell = useWorkbookStore((s) => s.getCell);
  const newWorkbook = useWorkbookStore((s) => s.newWorkbook);
  const openFileNative = useWorkbookStore((s) => s.openFileNative);
  const exportFileNative = useWorkbookStore((s) => s.exportFileNative);
  const updateAxisName = useWorkbookStore((s) => s.updateAxisName);
  const expandDim = useWorkbookStore((s) => s.expandDim);
  const batchWriteCells = useWorkbookStore((s) => s.batchWriteCells);
  const navigateToPos = useWorkbookStore((s) => s.navigateToPos);
  const heatmapEnabled = useWorkbookStore((s) => s.heatmapEnabled);
  const voxelEnabled = useWorkbookStore((s) => s.voxelEnabled);
  const probeEnabled = useWorkbookStore((s) => s.probeEnabled);
  const probe = useWorkbookStore((s) => s.probe);
  const setHeatmapEnabled = useWorkbookStore((s) => s.setHeatmapEnabled);
  const setVoxelEnabled = useWorkbookStore((s) => s.setVoxelEnabled);
  const setProbeEnabled = useWorkbookStore((s) => s.setProbeEnabled);
  const setProbe = useWorkbookStore((s) => s.setProbe);

  const maxDim = getMaxDim();
  const curLayer = getCurrentLayer();
  const ext0 = Math.max(2, getDimExtent(0));
  const ext1 = Math.max(2, getDimExtent(1));
  const zMax = Math.max(2, getDimExtent(2));

  const formatAxisShort = (dimIdx: number): string => {
    const tag = `D${dimIdx + 1}`;
    const name = axes[dimIdx]?.name?.trim();
    if (!name) return tag;
    return name.toUpperCase().startsWith(tag) ? name : `${tag} · ${name}`;
  };

  let dataCellCount = 0;
  for (const c of cellsMap.values()) {
    if (cellHasData(c)) dataCellCount++;
  }

  const probeVal3D = probeEnabled
    ? computeTrilinearProbe(probe, getDimExtent(0), getDimExtent(1), getDimExtent(2), (x, y, z) =>
        getCell(buildFullPos(x, y, z)),
      )
    : null;

  const handleBatchCoo = async () => {
    const ops: Array<{ pos: number[]; raw: unknown }> = [];
    for (const line of cooText.split('\n')) {
      const m = /\[([^\]]+)\]\s*(?:=|,)\s*(.+)/.exec(line.trim());
      if (!m) continue;
      const pos = m[1].split(',').map((s) => parseInt(s.trim(), 10));
      if (pos.some(Number.isNaN) || pos.length === 0) continue;
      ops.push({ pos, raw: m[2].trim() });
    }
    if (ops.length === 0) {
      showToast(t.cooFormatErr);
      return;
    }
    await batchWriteCells(ops);
    navigateToPos(ops[ops.length - 1].pos);
    showToast(`Wrote ${ops.length} cells`);
  };

  const hideForFullscreen2D = sheetTransition === 'opening' || sheetTransition === 'open';

  return (
    <aside
      className={`fixed top-16 left-3 bottom-12 z-20 w-72 sm:w-80 flex flex-col transition-all duration-300 pointer-events-none ${
        hideForFullscreen2D ? 'opacity-0 -translate-x-4' : leftCollapsed ? '-translate-x-[calc(100%+12px)]' : ''
      }`}
    >
      <button
        type="button"
        onClick={toggleLeftCollapsed}
        className={`${hideForFullscreen2D ? 'pointer-events-none' : 'pointer-events-auto'} absolute -right-7 top-3 w-7 h-10 rounded-r-xl paper-panel border-l-0 flex items-center justify-center text-slate-500 dark:text-slate-300 hover:text-blue-600 dark:hover:text-cyan-300 transition`}
      >
        <ChevronLeft className={`w-4 h-4 transition-transform ${leftCollapsed ? 'rotate-180' : ''}`} />
      </button>

      <div className={`${hideForFullscreen2D ? 'pointer-events-none' : 'pointer-events-auto'} flex-1 flex flex-col rounded-2xl paper-panel overflow-hidden text-xs`}>
        <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900/70 p-1 gap-1">
          <button
            type="button"
            onClick={() => setActiveTab('data')}
            className={`py-1.5 rounded-lg transition truncate px-1 ${
              activeTab === 'data'
                ? 'bg-white dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 font-semibold shadow-sm border border-slate-200 dark:border-cyan-500/40'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
            }`}
          >
            {t.tabData}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('query')}
            className={`py-1.5 rounded-lg transition flex items-center justify-center gap-1 px-1 ${
              activeTab === 'query'
                ? 'bg-white dark:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-semibold shadow-sm border border-slate-200 dark:border-amber-500/40'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
            }`}
          >
            <Search className="w-3 h-3 shrink-0" />
            <span className="truncate">{t.tabQuery}</span>
            {searchHighlightKeys.size > 0 && (
              <span className="px-1 rounded-full bg-amber-500 text-white text-[9px] font-mono leading-tight">
                {searchHighlightKeys.size}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('visual')}
            className={`py-1.5 rounded-lg transition truncate px-1 ${
              activeTab === 'visual'
                ? 'bg-white dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 font-semibold shadow-sm border border-slate-200 dark:border-cyan-500/40'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 font-medium'
            }`}
          >
            {t.tabVisual}
          </button>
        </div>

        {activeTab === 'query' ? (
          <VisualQueryPanel />
        ) : activeTab === 'data' ? (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            <section className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-700/60">
              <div className="flex items-center justify-between">
                <h2 className="font-semibold text-slate-800 dark:text-slate-200">{t.fileIO}</h2>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                  {dataCellCount} {t.cellsUnit}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => void newWorkbook().then(() => showToast(t.presetBlank))}
                  className="py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-200 font-medium flex items-center justify-center gap-1 transition"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>{t.newBlank}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openFileNative()
                      .then((msg) => msg && showToast(msg))
                      .catch((e) => showToast(String(e)))
                  }
                  className="py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-cyan-200 font-medium flex items-center justify-center gap-1 transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t.open}</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(['json', 'csv', 'npy'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() =>
                      void exportFileNative(fmt)
                        .then((p) => p && showToast(t.savedTo(p)))
                        .catch((e) => showToast(String(e)))
                    }
                    className="py-1 rounded-lg bg-white dark:bg-slate-900/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-mono text-[10px] uppercase flex items-center justify-center gap-0.5"
                  >
                    <Download className="w-2.5 h-2.5" />
                    {fmt}
                  </button>
                ))}
              </div>
            </section>

            {curLayer >= 2 && (
              <section className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-700/60">
                <h2 className="font-semibold text-slate-800 dark:text-slate-200">{t.addOuterDim}</h2>
                <div className="grid grid-cols-3 gap-1.5">
                  {[3, 4, 5].map((dimIdx) => (
                    <button
                      key={dimIdx}
                      type="button"
                      onClick={() => void expandDim({ dimIndex: dimIdx })}
                      className="py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition"
                    >
                      + D{dimIdx + 1}
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Collapsible Advanced Tools (Axis Names & Batch COO Input) */}
            <section className="pb-3 border-b border-slate-200 dark:border-slate-700/60">
              <button
                type="button"
                onClick={() => setAdvancedOpen((v) => !v)}
                className="w-full py-1.5 px-2 rounded-lg bg-slate-50 dark:bg-slate-900/70 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700/70 flex items-center justify-between text-slate-700 dark:text-slate-200 font-semibold transition"
              >
                <span>{t.advancedTools}</span>
                <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${advancedOpen ? 'rotate-180' : ''}`} />
              </button>
              {advancedOpen && (
                <div className="pt-3 space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="font-semibold text-slate-800 dark:text-slate-200">{t.axesTitle}</h2>
                    <div className="space-y-1.5">
                      {Array.from({ length: maxDim }, (_, i) => (
                        <div key={i} className="flex items-center gap-1.5">
                          <span className="w-7 font-mono text-[10px] font-bold text-slate-500 dark:text-cyan-400">D{i + 1}</span>
                          <input
                            type="text"
                            defaultValue={axes[i]?.name || `D${i + 1}`}
                            key={`${i}-${axes[i]?.name}`}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                            onBlur={(e) => {
                              const val = e.target.value.trim();
                              if (val && val !== axes[i]?.name) void updateAxisName(i, val);
                            }}
                            className="flex-1 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-cyan-400"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2 pt-3 border-t border-slate-200/70 dark:border-slate-700/50">
                    <h2 className="font-semibold text-slate-800 dark:text-slate-200">{t.batchCoo}</h2>
                    <textarea
                      rows={3}
                      value={cooText}
                      onChange={(e) => setCooText(e.target.value)}
                      placeholder={'[2, 1, 3, 4] = 55.9\n[2, 2, 3, 4], 61.2'}
                      className="w-full p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-cyan-400 resize-y"
                    />
                    <button
                      type="button"
                      onClick={() => void handleBatchCoo()}
                      className="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 dark:bg-cyan-600 dark:hover:bg-cyan-500 text-white font-medium transition"
                    >
                      {t.batchWrite}
                    </button>
                  </div>
                </div>
              )}
            </section>

            <section className="text-[10px] font-mono text-slate-500 dark:text-slate-400 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200">{t.pythonEngine}</span>
                <span className={kernelHealth?.alive ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'}>
                  {kernelHealth?.alive ? `● Python ${kernelHealth.python}` : `○ ${t.disconnected}`}
                </span>
              </div>
              {kernelHealth?.packages && Object.keys(kernelHealth.packages).length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {Object.entries(kernelHealth.packages).map(([k, v]) => (
                    <span key={k} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      {k} {v}
                    </span>
                  ))}
                </div>
              )}
              {kernelHealth?.cjkFont && <div className="text-slate-400 dark:text-slate-500">CJK Font: {kernelHealth.cjkFont}</div>}
            </section>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            <section className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/70 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong className="text-slate-800 dark:text-cyan-300">{t.visualNoteTitle}</strong>
              {t.visualNoteBody}
            </section>

            {/* Quick Heatmap Toggle */}
            <section className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-700/60">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{t.heatmap}</span>
                <input
                  type="checkbox"
                  checked={heatmapEnabled}
                  onChange={(e) => setHeatmapEnabled(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600 dark:accent-cyan-400 cursor-pointer"
                />
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.macroColorHint}</p>
            </section>

            {/* Quick 3D Voxel Mode Toggle */}
            <section className="space-y-1.5 pb-3 border-b border-slate-200 dark:border-slate-700/60">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{t.voxelMode}</span>
                <input
                  type="checkbox"
                  checked={voxelEnabled}
                  onChange={(e) => setVoxelEnabled(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600 dark:accent-cyan-400 cursor-pointer"
                />
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.voxelDesc}</p>
            </section>

            {/* Basic 3D Trilinear Probe (D1–D3 ONLY; 6D probe deferred to extension) */}
            <section className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-700/60">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="font-semibold text-slate-800 dark:text-slate-200">{t.probeMode}</span>
                <input
                  type="checkbox"
                  checked={probeEnabled}
                  onChange={(e) => setProbeEnabled(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600 dark:accent-amber-400 cursor-pointer"
                />
              </label>
              <div className={`space-y-2 ${probeEnabled ? '' : 'opacity-40 pointer-events-none'}`}>
                <div className="p-2 rounded-xl bg-blue-50/70 dark:bg-slate-900/90 border border-blue-200 dark:border-cyan-500/35 flex items-center justify-between">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">{t.probeResult}</span>
                  <span className="font-mono text-sm font-bold text-blue-700 dark:text-cyan-300">
                    {probeVal3D !== null ? probeVal3D.toFixed(2) : t.noNumeric}
                  </span>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="truncate pr-2">{formatAxisShort(0)}</span>
                    <span className="font-mono text-blue-700 dark:text-cyan-300">{probe.x.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={ext0}
                    step={0.1}
                    value={Math.max(1, Math.min(ext0, probe.x))}
                    onChange={(e) => setProbe({ ...probe, x: Number(e.target.value) })}
                    className="ts-slider w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="truncate pr-2">{formatAxisShort(1)}</span>
                    <span className="font-mono text-blue-700 dark:text-cyan-300">{probe.y.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={ext1}
                    step={0.1}
                    value={Math.max(1, Math.min(ext1, probe.y))}
                    onChange={(e) => setProbe({ ...probe, y: Number(e.target.value) })}
                    className="ts-slider w-full"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="truncate pr-2">{formatAxisShort(2)}</span>
                    <span className="font-mono text-blue-700 dark:text-cyan-300">{probe.z.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={zMax}
                    step={0.1}
                    value={Math.max(1, Math.min(zMax, probe.z))}
                    onChange={(e) => setProbe({ ...probe, z: Number(e.target.value) })}
                    className="ts-slider w-full"
                  />
                </div>
              </div>
            </section>

            {/* Shortcut link to unified Settings -> Visualization */}
            <button
              type="button"
              onClick={() => openSettings('visual')}
              className="w-full py-2 px-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-slate-700 dark:text-cyan-300 font-medium flex items-center justify-center gap-1.5 transition"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>{t.moreVisualSettings}</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
