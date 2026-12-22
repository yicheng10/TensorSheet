import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { getColormapGradientCSS } from '../scene3d/helpers';

export function ColorbarHUD() {
  const t = useT();
  const heatmapEnabled = useWorkbookStore((s) => s.heatmapEnabled);
  const sheetTransition = useWorkbookStore((s) => s.sheetTransition);
  const colormap = useWorkbookStore((s) => s.colormap);
  const dataRange = useWorkbookStore((s) => s.dataRange);
  const filterMin = useWorkbookStore((s) => s.filterMin);
  const filterMax = useWorkbookStore((s) => s.filterMax);
  const showColorbar = useWorkspaceStore((s) => s.showColorbar);

  if (!heatmapEnabled || !showColorbar || sheetTransition === 'open') return null;

  const mid = (dataRange.min + dataRange.max) / 2;
  const isFiltered = filterMin > dataRange.min + 1e-6 || filterMax < dataRange.max - 1e-6;

  return (
    <div className="fixed bottom-12 right-3 z-10 px-3 py-2 rounded-xl paper-panel text-[11px] font-mono pointer-events-none">
      <div className="flex items-center justify-between gap-4 mb-1 text-slate-600 dark:text-slate-300">
        <span>{t.colorbarTitle}</span>
        <span className="text-blue-600 dark:text-cyan-400 font-bold uppercase">{colormap}</span>
      </div>
      <div
        className="w-44 h-2.5 rounded-full border border-slate-300 dark:border-slate-700"
        style={{ background: getColormapGradientCSS(colormap) }}
      />
      <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400 mt-1">
        <span>{dataRange.min.toFixed(1)}</span>
        <span>{mid.toFixed(1)}</span>
        <span>{dataRange.max.toFixed(1)}</span>
      </div>
      {isFiltered && (
        <div className="text-[10px] text-blue-600 dark:text-amber-300 mt-0.5 text-right">
          Filter: {filterMin.toFixed(1)} – {filterMax.toFixed(1)}
        </div>
      )}
    </div>
  );
}
