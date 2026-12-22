import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ChartWindow } from './ChartWindow';

export function ChartPanelManager() {
  const t = useT();
  const charts = useWorkbookStore((s) => s.charts);
  const selectedSheetZ = useWorkbookStore((s) => s.selectedSheetZ);
  const activeDockTab = useWorkspaceStore((s) => s.activeDockTab);
  const setActiveDockTab = useWorkspaceStore((s) => s.setActiveDockTab);
  const dockRightCollapsed = useWorkspaceStore((s) => s.dockRightCollapsed);
  const setDockRightCollapsed = useWorkspaceStore((s) => s.setDockRightCollapsed);

  const floatingCharts = charts.filter((ch) => ch.panelState.mode === 'floating');
  const dockedCharts = charts.filter((ch) => ch.panelState.mode === 'docked');
  const currentDocked = dockedCharts.find((ch) => ch.id === activeDockTab) ?? dockedCharts[0] ?? null;

  return (
    <>
      {floatingCharts.map((ch) => {
        if (!ch.panelState.pinned && ch.contextSheetZ !== selectedSheetZ) return null;
        return <ChartWindow key={ch.id} chart={ch} />;
      })}

      {dockedCharts.length > 0 && (
        <aside
          className={`fixed top-16 right-3 bottom-12 z-20 flex flex-col transition-all duration-200 ${
            dockRightCollapsed ? 'w-10' : 'w-[420px] max-w-[44vw]'
          }`}
        >
          <div className="flex-1 flex flex-col paper-panel rounded-2xl overflow-hidden">
            {dockRightCollapsed ? (
              <button
                type="button"
                onClick={() => setDockRightCollapsed(false)}
                className="flex-1 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300"
              >
                <ChevronLeft className="w-4 h-4" />
                <span className="text-[11px] font-medium [writing-mode:vertical-rl]">
                  {t.chart} ({dockedCharts.length})
                </span>
              </button>
            ) : (
              <>
                <div className="flex items-center border-b border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900/80 px-1.5 pt-1.5 gap-1">
                  <div className="flex-1 flex items-center gap-1 overflow-x-auto pb-1">
                    {dockedCharts.map((ch) => {
                      const active = currentDocked?.id === ch.id;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => setActiveDockTab(ch.id)}
                          className={`px-2 py-1 rounded-t-lg text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap border border-b-0 transition ${
                            active
                              ? 'bg-white dark:bg-slate-950 text-blue-700 dark:text-cyan-300 border-slate-200 dark:border-slate-700'
                              : 'bg-transparent text-slate-500 dark:text-slate-400 border-transparent hover:text-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              ch.lastError ? 'bg-red-500' : ch.dirty ? 'bg-orange-500' : 'bg-emerald-500'
                            }`}
                          />
                          <span className="truncate max-w-[130px]">{ch.title}</span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => setDockRightCollapsed(true)}
                    className="p-1 text-slate-400 hover:text-slate-700 shrink-0 mb-1"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 min-h-0">{currentDocked && <ChartWindow chart={currentDocked} docked />}</div>
              </>
            )}
          </div>
        </aside>
      )}
    </>
  );
}
