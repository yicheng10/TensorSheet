import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Crosshair, Play } from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { indexToCol, isExcelFormulaRaw, isFormulaKind, isPyFormulaRaw } from '../../types/tensor';
import {
  applyFormulaCompletion,
  getFormulaCompletions,
  type FormulaSuggestion,
} from './formulaSuggestions';

interface FormulaBarProps {
  sheetZ: number;
}

export function FormulaBar({ sheetZ }: FormulaBarProps) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [isPyMode, setIsPyMode] = useState(false);
  const [spill, setSpill] = useState(false);
  const [showErrorPop, setShowErrorPop] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [caretPos, setCaretPos] = useState(0);
  const [suggIdx, setSuggIdx] = useState(0);
  const [suggDismissed, setSuggDismissed] = useState(false);
  const [suggUserMoved, setSuggUserMoved] = useState(false);

  const workspaceMode = useWorkspaceStore((s) => s.workspaceMode);
  const locale = useWorkspaceStore((s) => s.locale);
  const anchor = useWorkspaceStore((s) => s.anchor);
  const pickTarget = useWorkspaceStore((s) => s.pickTarget);
  const setPickTarget = useWorkspaceStore((s) => s.setPickTarget);
  const setActiveHighlightCode = useWorkspaceStore((s) => s.setActiveHighlightCode);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const buildFullPos = useWorkbookStore((s) => s.buildFullPos);
  const getCell = useWorkbookStore((s) => s.getCell);
  const batchWriteCells = useWorkbookStore((s) => s.batchWriteCells);
  const evalCells = useWorkbookStore((s) => s.evalCells);

  const isStandard = workspaceMode === 'standard';
  const activeX = anchor?.x ?? 1;
  const activeY = anchor?.y ?? 1;
  const activeAddr = `${indexToCol(activeX)}${activeY}`;
  const activePos = buildFullPos(activeX, activeY, sheetZ);
  const activeCell = getCell(activePos);

  useEffect(() => {
    setShowErrorPop(false);
    if (!activeCell || (activeCell.raw === null && !isFormulaKind(activeCell.kind))) {
      setDraft('');
      setIsPyMode(false);
      setSpill(false);
      return;
    }
    if (activeCell.kind === 'py_formula') {
      setIsPyMode(!isStandard);
      setSpill(Boolean(activeCell.spill));
      setDraft(String(activeCell.raw ?? ''));
    } else if (activeCell.kind === 'excel_formula') {
      setIsPyMode(false);
      setSpill(false);
      setDraft(String(activeCell.raw ?? ''));
    } else {
      setIsPyMode(false);
      setSpill(false);
      setDraft(activeCell.raw === null || activeCell.raw === undefined ? '' : String(activeCell.raw));
    }
  }, [activeX, activeY, sheetZ, activeCell?.raw, activeCell?.kind, activeCell?.spill, isStandard]);

  useEffect(() => {
    if (document.activeElement === inputRef.current || pickTarget?.kind === 'formula') {
      if (isPyMode || isPyFormulaRaw(draft) || isExcelFormulaRaw(draft)) {
        setActiveHighlightCode(draft);
      } else {
        setActiveHighlightCode('');
      }
    }
  }, [draft, isPyMode, pickTarget, setActiveHighlightCode]);

  const insertRangeAtCursor = (rangeStr: string) => {
    const inp = inputRef.current;
    const useExcelStyle = isStandard || (!isPyMode && isExcelFormulaRaw(draft));

    if (useExcelStyle) {
      const start = inp?.selectionStart ?? draft.length;
      const end = inp?.selectionEnd ?? start;
      const before = draft.slice(0, start);
      const after = draft.slice(end);
      const needsEq = !draft.trimStart().startsWith('=');
      const prefix = needsEq ? '=' : '';
      const nextDraft = prefix + before + rangeStr + after;
      const nextCaret = prefix.length + start + rangeStr.length;
      setDraft(nextDraft);
      setActiveHighlightCode(nextDraft);
      window.requestAnimationFrame(() => {
        if (inp) {
          inp.focus();
          inp.setSelectionRange(nextCaret, nextCaret);
        }
      });
      return;
    }

    const token = `r("${rangeStr}")`;
    if (!inp) {
      setDraft((d) => d + token);
      return;
    }
    const start = inp.selectionStart ?? draft.length;
    const end = inp.selectionEnd ?? start;
    const before = draft.slice(0, start);
    const after = draft.slice(end);
    const rOpenMatch = /\br\(\s*(['"]?)([^'")\s]*)$/.exec(before);
    let nextDraft: string;
    let nextCaret: number;
    if (rOpenMatch && /^[^)]*\)/.test(after)) {
      const replaceStart = start - rOpenMatch[0].length;
      const closeParenOffset = after.indexOf(')');
      const innerTail = after.slice(0, closeParenOffset + 1);
      const quote = rOpenMatch[1] || '"';
      const replacement = innerTail.includes(',')
        ? `r(${quote}${rangeStr}${quote}${innerTail.slice(innerTail.indexOf(','))}`
        : `r(${quote}${rangeStr}${quote})`;
      nextDraft = draft.slice(0, replaceStart) + replacement + after.slice(closeParenOffset + 1);
      nextCaret = replaceStart + replacement.length;
    } else {
      nextDraft = before + token + after;
      nextCaret = start + token.length;
    }
    setIsPyMode(true);
    setDraft(nextDraft);
    setActiveHighlightCode(nextDraft);
    window.requestAnimationFrame(() => {
      inp.focus();
      inp.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const commitCell = async (runEval: boolean) => {
    const trimmed = draft.trim();
    const treatAsPy = !isStandard && (isPyMode || isPyFormulaRaw(trimmed));
    const treatAsExcel = !treatAsPy && isExcelFormulaRaw(trimmed);
    const kind =
      trimmed === ''
        ? undefined
        : treatAsPy
          ? 'py_formula'
          : treatAsExcel
            ? 'excel_formula'
            : 'value';

    try {
      const dirty = await batchWriteCells([
        {
          pos: activePos,
          raw: trimmed === '' ? null : draft,
          kind,
          spill: treatAsPy ? spill : false,
        },
      ]);

      if (isStandard) {
        if (treatAsExcel || dirty.dirtyCells.length > 0 || dirty.dirtyCharts.length > 0) {
          const res = await evalCells({
            scope: 'sheet',
            force: false,
            includeCharts: dirty.dirtyCharts.length > 0,
          });
          if (Object.keys(res.errors).length > 0 && treatAsExcel) {
            showToast('#FORMULA_ERR');
          }
        }
      } else if ((runEval || treatAsExcel) && (treatAsPy || treatAsExcel) && trimmed !== '') {
        const res = await evalCells({ scope: 'single', positions: [activePos] });
        if (Object.keys(res.errors).length > 0) {
          showToast(treatAsExcel ? '#FORMULA_ERR' : '#PY_ERR');
        } else if (res.conflicts > 0) {
          showToast(`Spill conflict: ${res.conflicts} cell(s) preserved`);
        } else {
          showToast(`Evaluated ${activeAddr}`);
        }
      }
      if (pickTarget?.kind === 'formula') setPickTarget(null);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const isPickingFormula = pickTarget?.kind === 'formula';
  const isZh = locale === 'zh-TW';
  const isFormulaHighlight = isPyMode || isExcelFormulaRaw(draft);

  const completion = useMemo(() => {
    if (!isInputFocused || suggDismissed) return null;
    return getFormulaCompletions(draft, caretPos, isPyMode, workspaceMode);
  }, [isInputFocused, suggDismissed, draft, caretPos, isPyMode, workspaceMode]);

  useEffect(() => {
    setSuggIdx(0);
    setSuggUserMoved(false);
  }, [draft, caretPos]);

  const acceptSuggestion = (item: FormulaSuggestion) => {
    if (!completion) return;
    const { nextDraft, nextCaret } = applyFormulaCompletion(draft, completion, item);
    if (!isStandard) setIsPyMode(true);
    setDraft(nextDraft);
    setCaretPos(nextCaret);
    setActiveHighlightCode(nextDraft);
    setSuggUserMoved(false);
    setSuggDismissed(item.id !== '__py_prefix__');
    window.requestAnimationFrame(() => {
      const inp = inputRef.current;
      if (inp) {
        inp.focus();
        inp.setSelectionRange(nextCaret, nextCaret);
      }
      if (isStandard) {
        if (/[A-Za-z]\(\s*$/.test(nextDraft.slice(0, nextCaret))) {
          setPickTarget({ kind: 'formula' }, insertRangeAtCursor);
        }
      } else if (/\br\(\s*['"]?[^'")\s]*$/.test(nextDraft.slice(0, nextCaret))) {
        setPickTarget({ kind: 'formula' }, insertRangeAtCursor);
      }
    });
  };

  return (
    <div className="relative px-3 py-1.5 border-b border-slate-200 dark:border-slate-700/70 bg-white dark:bg-slate-900/80 space-y-1">
      <div className="flex items-center gap-1.5">
        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-bold text-slate-700 dark:text-cyan-300 shrink-0 min-w-[42px] text-center">
          {activeAddr}
        </span>
        {isStandard ? (
          <span className="px-1.5 py-0.5 rounded font-serif italic text-[11px] font-bold text-slate-500 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0 select-none">
            fx
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setIsPyMode((v) => !v)}
            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold border transition shrink-0 ${
              isPyMode
                ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
                : 'bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:text-blue-700 dark:hover:text-cyan-300'
            }`}
          >
            {isPyMode ? '=py' : 'fx'}
          </button>
        )}
        <input
          ref={inputRef}
          type="text"
          value={draft}
          placeholder={
            isStandard
              ? t.standardValuePlaceholder
              : isPyMode
                ? t.formulaPlaceholder
                : t.valuePlaceholder
          }
          onChange={(e) => {
            const val = e.target.value;
            const pos = e.target.selectionStart ?? val.length;
            setDraft(val);
            setCaretPos(pos);
            setSuggDismissed(false);
            if (!isStandard && isPyFormulaRaw(val)) setIsPyMode(true);
          }}
          onFocus={(e) => {
            setIsInputFocused(true);
            setCaretPos(e.currentTarget.selectionStart ?? draft.length);
            if (isPyMode || isPyFormulaRaw(draft) || isExcelFormulaRaw(draft)) {
              setActiveHighlightCode(draft);
            }
          }}
          onBlur={() => {
            setIsInputFocused(false);
            setSuggDismissed(false);
          }}
          onClick={(e) => {
            setCaretPos(e.currentTarget.selectionStart ?? draft.length);
          }}
          onKeyUp={(e) => {
            const pos = e.currentTarget.selectionStart ?? draft.length;
            setCaretPos(pos);
            if (!isStandard && isPyMode) {
              if (/\br\(\s*['"]?[^'")\s]*$/.test(draft.slice(0, pos))) {
                setPickTarget({ kind: 'formula' }, insertRangeAtCursor);
              }
            }
          }}
          onKeyDown={(e) => {
            if (completion && completion.items.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSuggIdx((i) => (i + 1) % completion.items.length);
                setSuggUserMoved(true);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSuggIdx((i) => (i - 1 + completion.items.length) % completion.items.length);
                setSuggUserMoved(true);
                return;
              }
              if (e.key === 'Tab') {
                e.preventDefault();
                acceptSuggestion(completion.items[suggIdx % completion.items.length]);
                return;
              }
              if (e.key === 'Enter' && suggUserMoved) {
                e.preventDefault();
                acceptSuggestion(completion.items[suggIdx % completion.items.length]);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setSuggDismissed(true);
                return;
              }
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              void commitCell(isStandard || e.ctrlKey || e.metaKey || isPyMode || isExcelFormulaRaw(draft));
            } else if (e.key === 'Escape' && isPickingFormula) {
              setPickTarget(null);
            }
          }}
          className={`flex-1 min-w-0 px-2 py-1 rounded-lg border font-mono text-xs focus:outline-none transition ${
            isFormulaHighlight
              ? 'bg-blue-50/50 dark:bg-cyan-950/40 border-blue-300 dark:border-cyan-500/50 text-blue-950 dark:text-cyan-100 focus:border-blue-600 dark:focus:border-cyan-400'
              : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:border-blue-500 dark:focus:border-cyan-400'
          }`}
        />
        <button
          type="button"
          onClick={() => {
            if (isPickingFormula) setPickTarget(null);
            else {
              if (!isStandard && !isExcelFormulaRaw(draft)) setIsPyMode(true);
              setPickTarget({ kind: 'formula' }, insertRangeAtCursor);
              setActiveHighlightCode(draft);
              showToast(isStandard ? t.pickHintFormulaStandard : t.pickHintFormula);
            }
          }}
          className={`p-1.5 rounded-lg border transition shrink-0 ${
            isPickingFormula
              ? 'bg-amber-500 text-white border-amber-500'
              : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:text-blue-600 dark:hover:text-cyan-300 hover:border-blue-300 dark:hover:border-cyan-500/40'
          }`}
          title={isStandard ? t.pickHintFormulaStandard : t.pickRangeTooltip}
        >
          <Crosshair className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void commitCell(true)}
          className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 dark:bg-cyan-600 dark:hover:bg-cyan-500 text-white text-[11px] font-medium flex items-center gap-1 shrink-0 transition"
        >
          <Play className="w-3 h-3" />
          <span>{t.apply}</span>
        </button>
      </div>

      {(!isStandard || isPickingFormula || activeCell?.lastError) && (
        <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            {!isStandard && (
              <label className={`inline-flex items-center gap-1 cursor-pointer ${isPyMode ? 'text-slate-700 dark:text-slate-200' : 'opacity-40 pointer-events-none'}`}>
                <input
                  type="checkbox"
                  checked={spill}
                  onChange={(e) => {
                    setSpill(e.target.checked);
                    if (activeCell?.kind === 'py_formula') {
                      void batchWriteCells([{ pos: activePos, raw: activeCell.raw, kind: 'py_formula', spill: e.target.checked }]);
                    }
                  }}
                  className="rounded border-slate-300 text-blue-600"
                />
                <span>{t.spillLabel}</span>
              </label>
            )}
            {!isStandard && isFormulaKind(activeCell?.kind) && activeCell?.dirty && (
              <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-700 font-medium border border-orange-200">
                {t.staleHint}
              </span>
            )}
            {isPickingFormula && (
              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium border border-amber-300">
                {t.pickingLabel}
              </span>
            )}
          </div>

          {activeCell?.lastError && (
            <button
              type="button"
              onClick={() => setShowErrorPop((v) => !v)}
              className="flex items-center gap-1 text-red-600 hover:underline font-mono font-semibold"
            >
              <AlertTriangle className="w-3 h-3" />
              <span>{isStandard ? String(activeCell.cachedValue || '#FORMULA_ERR') : t.viewTraceback}</span>
            </button>
          )}
        </div>
      )}

      {completion && completion.items.length > 0 && (
        <div className="absolute left-14 right-20 max-w-lg top-10 z-50 paper-panel rounded-xl border border-blue-300 dark:border-cyan-500/50 shadow-2xl overflow-hidden text-xs">
          <div className="max-h-60 overflow-y-auto py-1">
            {completion.items.map((item, idx) => {
              const active = idx === suggIdx % completion.items.length;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    acceptSuggestion(item);
                  }}
                  onMouseEnter={() => setSuggIdx(idx)}
                  className={`w-full text-left px-3 py-1.5 flex items-center justify-between gap-3 transition ${
                    active
                      ? 'bg-blue-600 text-white dark:bg-cyan-500/25 dark:text-cyan-100'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="font-mono font-semibold text-[11px] truncate">{item.label}</span>
                  <span
                    className={`text-[10px] shrink-0 truncate max-w-[48%] ${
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

      {showErrorPop && activeCell?.lastError && (
        <div className="absolute left-2 right-2 top-full mt-1 z-50 p-3 rounded-xl bg-slate-900 text-red-200 text-[11px] font-mono shadow-xl max-h-56 overflow-auto whitespace-pre-wrap border border-red-500/40">
          {activeCell.lastError}
        </div>
      )}
    </div>
  );
}
