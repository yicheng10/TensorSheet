import { useEffect } from 'react';
import { X } from 'lucide-react';
import { getStartupFile, listenKernelEvents } from './ipc/tauriClient';
import { useT } from './i18n/translations';
import { ChartPanelManager } from './components/charts/ChartPanelManager';
import { CanvasGrid2D } from './components/grid2d/CanvasGrid2D';
import { ColorbarHUD } from './components/hud/ColorbarHUD';
import { LeftSidebar } from './components/hud/LeftSidebar';
import { SettingsModal } from './components/hud/SettingsModal';
import { TopToolbar } from './components/hud/TopToolbar';
import { MacroPanel } from './components/macros/MacroPanel';
import { TensorViewport } from './components/scene3d/TensorViewport';
import { useWorkbookStore } from './store/useWorkbookStore';
import { useWorkspaceStore } from './store/useWorkspaceStore';

export default function App() {
  const t = useT();
  const fetchWorkbook = useWorkbookStore((s) => s.fetchWorkbook);
  const fetchKernelHealth = useWorkbookStore((s) => s.fetchKernelHealth);
  const openFilePath = useWorkbookStore((s) => s.openFilePath);
  const openFileNative = useWorkbookStore((s) => s.openFileNative);
  const saveFileNative = useWorkbookStore((s) => s.saveFileNative);
  const undo = useWorkbookStore((s) => s.undo);
  const redo = useWorkbookStore((s) => s.redo);
  const setKernelState = useWorkbookStore((s) => s.setKernelState);
  const setKernelProgress = useWorkbookStore((s) => s.setKernelProgress);
  const appendLog = useWorkbookStore((s) => s.appendLog);
  const evalCells = useWorkbookStore((s) => s.evalCells);
  const ascend = useWorkbookStore((s) => s.ascend);
  const openSheetImmediate = useWorkbookStore((s) => s.openSheetImmediate);
  const loaded = useWorkbookStore((s) => s.loaded);
  const selectedSheetZ = useWorkbookStore((s) => s.selectedSheetZ);

  const workspaceMode = useWorkspaceStore((s) => s.workspaceMode);
  const inspectorModal = useWorkspaceStore((s) => s.inspectorModal);
  const setInspectorModal = useWorkspaceStore((s) => s.setInspectorModal);
  const toastMessage = useWorkspaceStore((s) => s.toastMessage);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const isStandard = workspaceMode === 'standard';

  // Ensure Standard Mode opens directly into Sheet 1 whenever loaded or after file open/new
  useEffect(() => {
    if (isStandard && loaded && selectedSheetZ === null) {
      openSheetImmediate(1);
    }
  }, [isStandard, loaded, selectedSheetZ, openSheetImmediate]);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let active = true;

    (async () => {
      try {
        unlisten = await listenKernelEvents((evt) => {
          if (evt.type === 'status' && evt.state) {
            setKernelState(evt.state);
            if (evt.state === 'idle') setKernelProgress(null);
          } else if (evt.type === 'stdout' && evt.text) {
            appendLog('stdout', evt.text);
          } else if (evt.type === 'progress' && evt.current !== undefined && evt.total !== undefined) {
            setKernelProgress({ current: evt.current, total: evt.total });
          }
        });
      } catch {
        // running outside Tauri during dev check
      }

      try {
        const startupPath = await getStartupFile();
        if (startupPath && active) {
          const msg = await openFilePath(startupPath);
          showToast(msg);
        } else if (active) {
          await fetchWorkbook();
        }
      } catch (e) {
        if (active) showToast(`Engine startup: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (active) void fetchKernelHealth();
    })();

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [fetchWorkbook, fetchKernelHealth, openFilePath, setKernelState, setKernelProgress, appendLog, showToast]);

  // Global keyboard shortcuts: Ctrl+O, Ctrl+S, Ctrl+Shift+S, Ctrl+Z, Ctrl+Y, Ctrl+Shift+Z, F9, Shift+F9, Ctrl+Shift+F9, ESC
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' || key === 'y') {
          const ws = useWorkspaceStore.getState();
          const activeEl = document.activeElement as HTMLElement | null;
          const isGridAnchor = activeEl?.getAttribute('data-grid-anchor') === 'true';
          const inTextField =
            activeEl &&
            (activeEl.tagName === 'TEXTAREA' ||
              (activeEl.tagName === 'INPUT' && !isGridAnchor) ||
              activeEl.isContentEditable);
          if (!ws.editingCell && !inTextField) {
            e.preventDefault();
            if (key === 'y' || (key === 'z' && e.shiftKey)) {
              void redo().then((label) => {
                if (label) showToast(t.redoneToast(label));
              });
            } else {
              void undo().then((label) => {
                if (label) showToast(t.undoneToast(label));
              });
            }
            return;
          }
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveFileNative(e.shiftKey)
          .then((p) => p && showToast(t.savedTo(p)))
          .catch((err) => showToast(String(err)));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void openFileNative()
          .then((msg) => msg && showToast(msg))
          .catch((err) => showToast(String(err)));
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        if (e.ctrlKey && e.shiftKey) {
          void evalCells({ scope: 'workbook', force: true, includeCharts: true }).then(() =>
            showToast('Recalculated entire workbook'),
          );
        } else if (e.shiftKey) {
          void evalCells({ scope: 'workbook', force: false, includeCharts: true }).then(() =>
            showToast('Refreshed all stale nodes'),
          );
        } else {
          void evalCells({ scope: 'sheet', force: false, includeCharts: true }).then(() =>
            showToast('Sheet refreshed'),
          );
        }
        return;
      }
      if (e.key === 'Escape') {
        const ws = useWorkspaceStore.getState();
        if (ws.settingsOpen) { ws.closeSettings(); return; }
        if (ws.inspectorModal) { ws.setInspectorModal(null); return; }
        if (ws.pickTarget) { ws.setPickTarget(null); return; }
        if (ws.editingCell) { ws.setEditingCell(null); return; }
        const activeEl = document.activeElement;
        const isGridAnchor = activeEl?.getAttribute('data-grid-anchor') === 'true';
        if (!isGridAnchor && (activeEl?.tagName === 'INPUT' || activeEl?.tagName === 'TEXTAREA')) {
          (activeEl as HTMLElement).blur();
          return;
        }
        // Standard Mode stays inside the 2D sheet instead of escaping to 3D space
        if (ws.workspaceMode === 'pro') {
          ascend();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [evalCells, ascend, openFileNative, saveFileNative, undo, redo, showToast, t]);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#f4f6f9] dark:bg-[#090d16] transition-colors duration-200">
      {!isStandard && <TensorViewport />}
      <TopToolbar />
      {!isStandard && <LeftSidebar />}
      {!isStandard && <ColorbarHUD />}
      <CanvasGrid2D />
      <ChartPanelManager />
      {!isStandard && <MacroPanel />}
      <SettingsModal />

      {toastMessage && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-cyan-500/40 text-white text-xs font-medium shadow-xl pointer-events-none">
          {toastMessage}
        </div>
      )}

      {inspectorModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 dark:bg-slate-950/60 flex items-center justify-center p-6"
          onClick={() => setInspectorModal(null)}
        >
          <div
            className="paper-panel rounded-2xl max-w-4xl max-h-[80vh] w-full flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/80 flex items-center justify-between">
              <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">{inspectorModal.title}</span>
              <button type="button" onClick={() => setInspectorModal(null)} className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 bg-white dark:bg-[#0c1220]">
              <table className="w-full border-collapse font-mono text-xs">
                {inspectorModal.preview.columns && (
                  <thead>
                    <tr>
                      <th className="p-1.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-400 w-10">#</th>
                      {inspectorModal.preview.columns.map((c, idx) => (
                        <th key={idx} className="p-1.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-blue-700 dark:text-cyan-300">{c}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {inspectorModal.preview.rows.map((row, rIdx) => (
                    <tr key={rIdx}>
                      <th className="p-1.5 border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-400 w-10">{rIdx}</th>
                      {row.map((val, cIdx) => (
                        <td key={cIdx} className="p-1.5 border border-slate-200 dark:border-slate-700 text-right text-slate-800 dark:text-slate-100">
                          {val === null || val === undefined ? 'NaN' : String(val)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {isStandard ? (
        <footer className="fixed bottom-2.5 left-1/2 -translate-x-1/2 z-10 px-4 py-1.5 rounded-full paper-panel text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-3 whitespace-nowrap max-w-[95vw] overflow-x-auto">
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">{t.standardHintDoubleClick}</kbd> {t.standardHintEditCell}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">Ctrl+S</kbd> {t.hintSave}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">Ctrl+Z</kbd> {t.hintUndo}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">Ctrl+C / V</kbd> {t.standardHintCopyPaste}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span className="text-emerald-700 dark:text-emerald-400 font-medium">{t.standardHintAutoCalc}</span>
        </footer>
      ) : (
        <footer className="fixed bottom-2.5 left-1/2 -translate-x-1/2 z-10 px-4 py-1.5 rounded-full paper-panel text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-3 whitespace-nowrap max-w-[95vw] overflow-x-auto">
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">{t.hintDrag}</kbd> {t.hintOrbit}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">{t.hintClick}</kbd> {t.hintDive}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">Ctrl+S</kbd> {t.hintSave}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">Ctrl+Z</kbd> {t.hintUndo}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">F9</kbd> {t.hintRefresh}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">Shift+F9</kbd> {t.hintRefreshAll}</span>
          <span className="text-slate-300 dark:text-slate-600">|</span>
          <span><kbd className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-cyan-300 font-mono text-[10px]">ESC</kbd> {t.hintEsc}</span>
        </footer>
      )}
    </div>
  );
}
