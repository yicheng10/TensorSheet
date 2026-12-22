import { useEffect, useRef, useState } from 'react';
import { Move, PanelBottom, Pin, PinOff, Play, Plus, Save, Square, Terminal, Trash2, X } from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';

const SNIPPETS = [
  { label: 'get_selection', code: "sel = book.get_selection()\nref = sel.get('range') or 'A1:C3'\n" },
  { label: 'get_range', code: "mat = book.get_range('A1:C3')\n" },
  { label: 'set_range', code: "book.set_range('A1', mat)\n" },
  { label: 'get_drawer', code: "cube = book.get_drawer()\n" },
  { label: 'log', code: "book.log('Done:', cube.shape)\n" },
];

export function MacroPanel() {
  const t = useT();
  const macroPanelOpen = useWorkspaceStore((s) => s.macroPanelOpen);
  const macroPanelMode = useWorkspaceStore((s) => s.macroPanelMode);
  const setMacroPanelOpen = useWorkspaceStore((s) => s.setMacroPanelOpen);
  const setMacroPanelMode = useWorkspaceStore((s) => s.setMacroPanelMode);
  const getSelectionRect = useWorkspaceStore((s) => s.getSelectionRect);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const macros = useWorkbookStore((s) => s.macros);
  const consoleLogs = useWorkbookStore((s) => s.consoleLogs);
  const kernelState = useWorkbookStore((s) => s.kernelState);
  const upsertMacro = useWorkbookStore((s) => s.upsertMacro);
  const deleteMacro = useWorkbookStore((s) => s.deleteMacro);
  const runMacro = useWorkbookStore((s) => s.runMacro);
  const interruptKernel = useWorkbookStore((s) => s.interruptKernel);
  const clearLogs = useWorkbookStore((s) => s.clearLogs);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('New Macro');
  const [codeDraft, setCodeDraft] = useState("sel = book.get_selection()\nbook.log('Selection:', sel)\n");
  const [pinnedDraft, setPinnedDraft] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!selectedId && macros.length > 0) {
      const first = macros[0];
      setSelectedId(first.id);
      setNameDraft(first.name);
      setCodeDraft(first.code);
      setPinnedDraft(first.pinnedToToolbar);
    }
  }, [macros, selectedId]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [consoleLogs]);

  if (!macroPanelOpen) return null;

  const selectMacro = (id: string) => {
    const m = macros.find((x) => x.id === id);
    if (!m) return;
    setSelectedId(m.id);
    setNameDraft(m.name);
    setCodeDraft(m.code);
    setPinnedDraft(m.pinnedToToolbar);
  };

  const panelClass =
    macroPanelMode === 'docked'
      ? 'fixed bottom-12 left-1/2 -translate-x-1/2 w-[92vw] max-w-[900px] h-[300px] z-30'
      : 'fixed bottom-16 left-20 w-[680px] max-w-[92vw] h-[420px] z-30';

  return (
    <div className={`${panelClass} paper-panel rounded-2xl overflow-hidden flex flex-col shadow-xl`}>
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900/90 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">{t.macroTitle}</span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
              kernelState === 'busy'
                ? 'bg-amber-100 text-amber-800'
                : kernelState === 'restarting'
                  ? 'bg-red-100 text-red-700'
                  : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {kernelState}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMacroPanelMode(macroPanelMode === 'docked' ? 'floating' : 'docked')}
            className="p-1 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-blue-700"
          >
            {macroPanelMode === 'docked' ? <Move className="w-3.5 h-3.5" /> : <PanelBottom className="w-3.5 h-3.5" />}
          </button>
          <button type="button" onClick={() => setMacroPanelOpen(false)} className="p-1 text-slate-400 hover:text-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex">
        <div className="w-44 border-r border-slate-200 dark:border-slate-700/70 bg-slate-50/70 dark:bg-slate-900/60 flex flex-col">
          <div className="p-2 border-b border-slate-200 dark:border-slate-700/70">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setNameDraft(`Macro_${macros.length + 1}`);
                setCodeDraft("cube = book.get_drawer()\nbook.log('Shape:', cube.shape)\n");
                setPinnedDraft(false);
              }}
              className="w-full py-1 px-2 rounded-lg bg-white dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 text-xs font-medium text-blue-700 dark:text-cyan-300 flex items-center justify-center gap-1"
            >
              <Plus className="w-3 h-3" />
              <span>{t.newMacro}</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
            {macros.map((m) => (
              <div
                key={m.id}
                onClick={() => selectMacro(m.id)}
                className={`px-2 py-1.5 rounded-lg text-xs cursor-pointer flex items-center justify-between gap-1 transition ${
                  selectedId === m.id
                    ? 'bg-blue-50 dark:bg-cyan-500/20 text-blue-800 dark:text-cyan-200 border border-blue-200 dark:border-cyan-500/40 font-medium'
                    : 'hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <span className="truncate">{m.name}</span>
                {m.pinnedToToolbar && <Pin className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />}
              </div>
            ))}
          </div>
        </div>

        <div className="flex-1 min-w-0 flex flex-col">
          <div className="px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-700/70 flex items-center gap-1.5 bg-white dark:bg-slate-900/80">
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-cyan-400"
            />
            <button
              type="button"
              onClick={() => setPinnedDraft((v) => !v)}
              className={`px-2 py-1 rounded-lg border text-[11px] flex items-center gap-1 ${
                pinnedDraft ? 'bg-amber-50 border-amber-300 text-amber-700' : 'bg-white border-slate-200 text-slate-500'
              }`}
            >
              {pinnedDraft ? <Pin className="w-3 h-3" /> : <PinOff className="w-3 h-3" />}
              <span>{t.pin}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void upsertMacro({ id: selectedId ?? undefined, name: nameDraft, pinnedToToolbar: pinnedDraft, code: codeDraft }).then(
                  (saved) => {
                    setSelectedId(saved.id);
                    showToast(`Saved "${saved.name}"`);
                  },
                )
              }
              className="px-2 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] flex items-center gap-1"
            >
              <Save className="w-3 h-3" />
              <span>{t.save}</span>
            </button>
            {selectedId && (
              <button
                type="button"
                onClick={() => {
                  void deleteMacro(selectedId);
                  setSelectedId(null);
                }}
                className="p-1 text-slate-400 hover:text-red-600"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const rect = getSelectionRect();
                void runMacro({
                  code: codeDraft,
                  selection: rect ? { range: rect.range, x1: rect.x1, y1: rect.y1, x2: rect.x2, y2: rect.y2 } : {},
                }).then((res) => showToast(res.ok ? `Done (${res.deltaCount} updates)` : 'Macro error'));
              }}
              disabled={kernelState === 'busy'}
              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-medium flex items-center gap-1"
            >
              <Play className="w-3 h-3" />
              <span>{t.run}</span>
            </button>
            {kernelState === 'busy' && (
              <button
                type="button"
                onClick={() => void interruptKernel()}
                className="px-2 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium flex items-center gap-1"
              >
                <Square className="w-3 h-3" />
                <span>{t.stop}</span>
              </button>
            )}
          </div>

          <div className="px-2.5 py-1 border-b border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-slate-900/70 flex items-center gap-1 overflow-x-auto">
            <span className="text-[10px] font-mono text-slate-400 shrink-0">book SDK:</span>
            {SNIPPETS.map((sn) => (
              <button
                key={sn.label}
                type="button"
                onClick={() => setCodeDraft((d) => `${d}${d.endsWith('\n') || !d ? '' : '\n'}${sn.code}`)}
                className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-blue-300 dark:hover:border-cyan-500/40 font-mono text-[10px] text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-cyan-300 shrink-0"
              >
                {sn.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 flex flex-col">
            <textarea
              value={codeDraft}
              onChange={(e) => setCodeDraft(e.target.value)}
              spellCheck={false}
              className="flex-1 min-h-[110px] p-2.5 bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed focus:outline-none resize-none"
            />
            <div className="h-28 border-t border-slate-700 bg-slate-900 text-slate-200 flex flex-col">
              <div className="px-2.5 py-1 border-b border-slate-800 flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span>{t.consoleOutput}</span>
                <button type="button" onClick={clearLogs} className="hover:text-white">
                  {t.clear}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-2.5 py-1 font-mono text-[11px] space-y-0.5">
                {consoleLogs.length === 0 && <div className="text-slate-500">{t.noOutput}</div>}
                {consoleLogs.map((l) => (
                  <div
                    key={l.id}
                    className={`whitespace-pre-wrap break-all ${
                      l.kind === 'error' ? 'text-red-400' : l.kind === 'info' ? 'text-cyan-300' : 'text-slate-200'
                    }`}
                  >
                    <span className="text-slate-500 mr-1.5">[{l.ts}]</span>
                    {l.text}
                  </div>
                ))}
                <div ref={logEndRef} />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
