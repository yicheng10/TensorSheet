import { useEffect, useMemo, useState } from 'react';
import { Box, Crosshair, Search, Sparkles, X } from 'lucide-react';
import { useT } from '../../i18n/translations';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import {
  canonicalKey,
  canonicalScopeKey,
  cellHasData,
  formatCellDisplay,
  getSheetTabLabel,
  indexToCol,
  isFormulaKind,
  type CellData,
} from '../../types/tensor';

type QueryScope = 'all' | 'drawer' | 'sheet';
type QueryKind = 'numeric' | 'stats' | 'text';
type NumericOp = 'gt' | 'gte' | 'lt' | 'lte' | 'eq' | 'between';
type StatMode = 'top' | 'bottom' | 'outliers';
type TextMode = 'contains' | 'formulas' | 'errors';

interface MatchItem {
  key: string;
  cell: CellData;
  numVal: number | null;
  display: string;
  addr: string;
  sheetLabel: string;
  outerLabel: string;
}

export function VisualQueryPanel() {
  const t = useT();
  const [scope, setScope] = useState<QueryScope>('all');
  const [kind, setKind] = useState<QueryKind>('numeric');
  const [numOp, setNumOp] = useState<NumericOp>('gt');
  const [numValA, setNumValA] = useState('');
  const [numValB, setNumValB] = useState('');
  const [statMode, setStatMode] = useState<StatMode>('top');
  const [statParam, setStatParam] = useState('10');
  const [textMode, setTextMode] = useState<TextMode>('contains');
  const [keyword, setKeyword] = useState('');

  const cellsMap = useWorkbookStore((s) => s.cellsMap);
  const axes = useWorkbookStore((s) => s.axes);
  const selectedSheetZ = useWorkbookStore((s) => s.selectedSheetZ);
  const getCurrentDrawerArray = useWorkbookStore((s) => s.getCurrentDrawerArray);
  const navigateToPos = useWorkbookStore((s) => s.navigateToPos);

  const searchHighlightEnabled = useWorkspaceStore((s) => s.searchHighlightEnabled);
  const setSearchHighlightEnabled = useWorkspaceStore((s) => s.setSearchHighlightEnabled);
  const setSearchHighlights = useWorkspaceStore((s) => s.setSearchHighlights);
  const clearSearchHighlights = useWorkspaceStore((s) => s.clearSearchHighlights);
  const setSelection = useWorkspaceStore((s) => s.setSelection);

  const curDrawer = getCurrentDrawerArray();
  const curSheetZ = selectedSheetZ ?? 1;

  const isQueryActive = useMemo(() => {
    if (kind === 'numeric') {
      if (numOp === 'between') return numValA.trim() !== '' && numValB.trim() !== '';
      return numValA.trim() !== '';
    }
    if (kind === 'stats') {
      const p = Number(statParam);
      return Number.isFinite(p) && p > 0;
    }
    if (textMode === 'contains') return keyword.trim().length > 0;
    return true;
  }, [kind, numOp, numValA, numValB, statParam, textMode, keyword]);

  const { matches, numericStats } = useMemo(() => {
    if (!isQueryActive) {
      return {
        matches: [] as MatchItem[],
        numericStats: null as { min: number; max: number; mean: number } | null,
      };
    }

    const scopedCells: Array<{ key: string; cell: CellData; numVal: number | null; display: string }> = [];
    for (const [k, cell] of cellsMap.entries()) {
      if (!cellHasData(cell)) continue;
      if (scope === 'drawer' || scope === 'sheet') {
        let drawerMatch = true;
        for (let i = 0; i < Math.max(curDrawer.length, cell.pos.length - 3); i++) {
          if ((cell.pos[3 + i] ?? 1) !== (curDrawer[i] ?? 1)) {
            drawerMatch = false;
            break;
          }
        }
        if (!drawerMatch) continue;
        if (scope === 'sheet' && (cell.pos[2] ?? 1) !== curSheetZ) continue;
      }

      const rawVal = isFormulaKind(cell.kind) ? cell.cachedValue : (cell.cachedValue ?? cell.raw);
      const numVal = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
      scopedCells.push({
        key: k,
        cell,
        numVal,
        display: formatCellDisplay(cell),
      });
    }

    let matchedRaw: typeof scopedCells = [];

    if (kind === 'numeric') {
      const a = Number(numValA);
      const b = Number(numValB);
      if (Number.isFinite(a) && (numOp !== 'between' || Number.isFinite(b))) {
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        matchedRaw = scopedCells.filter((item) => {
          if (item.numVal === null) return false;
          const v = item.numVal;
          switch (numOp) {
            case 'gt': return v > a;
            case 'gte': return v >= a;
            case 'lt': return v < a;
            case 'lte': return v <= a;
            case 'eq': return Math.abs(v - a) <= 1e-9;
            case 'between': return v >= lo && v <= hi;
          }
        });
        matchedRaw.sort((x, y) => (y.numVal ?? 0) - (x.numVal ?? 0));
      }
    } else if (kind === 'stats') {
      const numOnly = scopedCells.filter((item) => item.numVal !== null);
      const p = Number(statParam);
      if (numOnly.length > 0 && Number.isFinite(p) && p > 0) {
        if (statMode === 'top') {
          matchedRaw = [...numOnly].sort((a, b) => (b.numVal ?? 0) - (a.numVal ?? 0)).slice(0, Math.max(1, Math.round(p)));
        } else if (statMode === 'bottom') {
          matchedRaw = [...numOnly].sort((a, b) => (a.numVal ?? 0) - (b.numVal ?? 0)).slice(0, Math.max(1, Math.round(p)));
        } else {
          const mean = numOnly.reduce((acc, it) => acc + (it.numVal ?? 0), 0) / numOnly.length;
          const variance =
            numOnly.reduce((acc, it) => acc + ((it.numVal ?? 0) - mean) ** 2, 0) / numOnly.length;
          const std = Math.sqrt(variance);
          if (std > 1e-12) {
            matchedRaw = numOnly
              .filter((it) => Math.abs((it.numVal ?? 0) - mean) > p * std)
              .sort((a, b) => Math.abs((b.numVal ?? 0) - mean) - Math.abs((a.numVal ?? 0) - mean));
          }
        }
      }
    } else {
      if (textMode === 'formulas') {
        matchedRaw = scopedCells.filter((it) => isFormulaKind(it.cell.kind));
      } else if (textMode === 'errors') {
        matchedRaw = scopedCells.filter(
          (it) => it.cell.cachedType === 'error' || Boolean(it.cell.lastError) || (isFormulaKind(it.cell.kind) && it.cell.dirty),
        );
      } else {
        const kw = keyword.trim().toLowerCase();
        if (kw) {
          matchedRaw = scopedCells.filter((it) => {
            const rawStr = it.cell.raw === null || it.cell.raw === undefined ? '' : String(it.cell.raw);
            return it.display.toLowerCase().includes(kw) || rawStr.toLowerCase().includes(kw);
          });
        }
      }
    }

    let nCount = 0;
    let nSum = 0;
    let nMin = Infinity;
    let nMax = -Infinity;

    const resultList: MatchItem[] = matchedRaw.map((it) => {
      if (it.numVal !== null) {
        nCount++;
        nSum += it.numVal;
        if (it.numVal < nMin) nMin = it.numVal;
        if (it.numVal > nMax) nMax = it.numVal;
      }
      const x = it.cell.pos[0] ?? 1;
      const y = it.cell.pos[1] ?? 1;
      const z = it.cell.pos[2] ?? 1;
      const outerParts: string[] = [];
      for (let d = 3; d < it.cell.pos.length; d++) {
        const v = it.cell.pos[d] ?? 1;
        outerParts.push(`${axes[d]?.name || `D${d + 1}`}:${v}`);
      }
      return {
        key: it.key,
        cell: it.cell,
        numVal: it.numVal,
        display: it.display,
        addr: `${indexToCol(x)}${y}`,
        sheetLabel: getSheetTabLabel(axes, z),
        outerLabel: outerParts.join(', '),
      };
    });

    return {
      matches: resultList,
      numericStats: nCount > 0 ? { min: nMin, max: nMax, mean: nSum / nCount } : null,
    };
  }, [isQueryActive, cellsMap, scope, curDrawer, curSheetZ, kind, numOp, numValA, numValB, statMode, statParam, textMode, keyword, axes]);

  // Sync matched cell keys & scopes to workspace store for 3D / 2D highlighting
  useEffect(() => {
    if (!isQueryActive || matches.length === 0) {
      clearSearchHighlights();
      return;
    }
    const cellKeys = new Set<string>();
    const scopes = new Set<string>();
    for (const m of matches) {
      cellKeys.add(canonicalKey(m.cell.pos));
      scopes.add(canonicalScopeKey(m.cell.pos[2] ?? 1, m.cell.pos.slice(3)));
    }
    setSearchHighlights(cellKeys, scopes);
  }, [isQueryActive, matches, setSearchHighlights, clearSearchHighlights]);

  const handleClear = () => {
    setNumValA('');
    setNumValB('');
    setKeyword('');
    if (kind === 'stats') setKind('numeric');
    if (kind === 'text' && textMode !== 'contains') setTextMode('contains');
    clearSearchHighlights();
  };

  const handleJump = (item: MatchItem, open2D: boolean) => {
    const x = item.cell.pos[0] ?? 1;
    const y = item.cell.pos[1] ?? 1;
    navigateToPos(item.cell.pos, { open2D });
    setSelection({ x, y }, { x, y });
  };

  return (
    <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
      <section className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/70 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed flex items-start gap-2">
        <Sparkles className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400 shrink-0 mt-0.5" />
        <span>{t.queryHint}</span>
      </section>

      {/* Scope Selector */}
      <section className="space-y-1.5">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {t.queryScopeLabel}
        </div>
        <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
          {(
            [
              { id: 'all' as QueryScope, label: t.queryScopeAll },
              { id: 'drawer' as QueryScope, label: t.queryScopeDrawer },
              { id: 'sheet' as QueryScope, label: t.queryScopeSheet },
            ] as const
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setScope(s.id)}
              className={`py-1 px-1 rounded-md text-[10px] font-semibold transition truncate ${
                scope === s.id
                  ? 'bg-white dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </section>

      {/* Query Kind Tabs */}
      <section className="space-y-2 pb-3 border-b border-slate-200 dark:border-slate-700/60">
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'numeric' as QueryKind, label: t.queryKindNumeric },
              { id: 'stats' as QueryKind, label: t.queryKindStats },
              { id: 'text' as QueryKind, label: t.queryKindText },
            ] as const
          ).map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKind(k.id)}
              className={`py-1 px-1.5 rounded-lg border text-[10px] font-semibold transition truncate ${
                kind === k.id
                  ? 'bg-blue-600 dark:bg-cyan-600 text-white border-blue-600 dark:border-cyan-400'
                  : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {kind === 'numeric' && (
          <div className="space-y-2">
            <select
              value={numOp}
              onChange={(e) => setNumOp(e.target.value as NumericOp)}
              className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="gt">{t.queryOpGt}</option>
              <option value="gte">{t.queryOpGte}</option>
              <option value="lt">{t.queryOpLt}</option>
              <option value="lte">{t.queryOpLte}</option>
              <option value="eq">{t.queryOpEq}</option>
              <option value="between">{t.queryOpBetween}</option>
            </select>
            {numOp === 'between' ? (
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  step="any"
                  value={numValA}
                  onChange={(e) => setNumValA(e.target.value)}
                  placeholder={t.queryMinPlaceholder}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-cyan-400"
                />
                <input
                  type="number"
                  step="any"
                  value={numValB}
                  onChange={(e) => setNumValB(e.target.value)}
                  placeholder={t.queryMaxPlaceholder}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-cyan-400"
                />
              </div>
            ) : (
              <input
                type="number"
                step="any"
                value={numValA}
                onChange={(e) => setNumValA(e.target.value)}
                placeholder={t.queryValuePlaceholder}
                className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-cyan-400"
              />
            )}
          </div>
        )}

        {kind === 'stats' && (
          <div className="space-y-2">
            <select
              value={statMode}
              onChange={(e) => {
                const next = e.target.value as StatMode;
                setStatMode(next);
                if (next === 'outliers' && Number(statParam) > 5) setStatParam('2');
                if (next !== 'outliers' && Number(statParam) < 3) setStatParam('10');
              }}
              className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="top">{t.queryStatTop}</option>
              <option value="bottom">{t.queryStatBottom}</option>
              <option value="outliers">{t.queryStatOutliers}</option>
            </select>
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {statMode === 'outliers' ? 'k (σ):' : 'K:'}
              </span>
              <input
                type="number"
                min={statMode === 'outliers' ? 0.5 : 1}
                step={statMode === 'outliers' ? 0.5 : 1}
                value={statParam}
                onChange={(e) => setStatParam(e.target.value)}
                className="flex-1 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-800 dark:text-slate-100"
              />
            </div>
          </div>
        )}

        {kind === 'text' && (
          <div className="space-y-2">
            <select
              value={textMode}
              onChange={(e) => setTextMode(e.target.value as TextMode)}
              className="w-full px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100"
            >
              <option value="contains">{t.queryTextContains}</option>
              <option value="formulas">{t.queryTextFormulas}</option>
              <option value="errors">{t.queryTextErrors}</option>
            </select>
            {textMode === 'contains' && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder={t.queryKeywordPlaceholder}
                  className="w-full pl-8 pr-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-blue-500 dark:focus:border-cyan-400"
                />
              </div>
            )}
          </div>
        )}

        {/* Highlight toggle + clear */}
        <div className="flex items-center justify-between pt-1">
          <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={searchHighlightEnabled}
              onChange={(e) => setSearchHighlightEnabled(e.target.checked)}
              className="rounded accent-amber-500"
            />
            <span>{t.queryHighlightSpatial}</span>
          </label>
          {isQueryActive && (
            <button
              type="button"
              onClick={handleClear}
              className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-500/20 text-slate-500 dark:text-slate-300 hover:text-red-600 text-[10px] font-medium flex items-center gap-0.5 transition"
            >
              <X className="w-3 h-3" />
              <span>{t.queryClear}</span>
            </button>
          )}
        </div>
      </section>

      {/* Results Summary & Jump List */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-800 dark:text-amber-300">
            {isQueryActive ? t.queryMatchedCount(matches.length) : t.queryMatchedCount(0)}
          </span>
          {numericStats && (
            <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
              μ={numericStats.mean.toFixed(1)} · [{numericStats.min.toFixed(1)}, {numericStats.max.toFixed(1)}]
            </span>
          )}
        </div>

        {!isQueryActive || matches.length === 0 ? (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-200 dark:border-slate-700 text-center text-[11px] text-slate-400">
            {t.queryNoMatches}
          </div>
        ) : (
          <div className="space-y-1 max-h-[300px] overflow-y-auto pr-0.5">
            {matches.slice(0, 120).map((item) => (
              <div
                key={item.key}
                className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700/80 hover:border-amber-400 dark:hover:border-amber-400/70 flex items-center justify-between gap-2 transition group"
              >
                <button
                  type="button"
                  onClick={() => handleJump(item, true)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="px-1 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-mono text-[10px] font-bold shrink-0">
                      {item.addr}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {item.sheetLabel}
                      {item.outerLabel ? ` · ${item.outerLabel}` : ''}
                    </span>
                  </div>
                  <div className="font-mono text-xs font-bold text-slate-800 dark:text-cyan-200 truncate mt-0.5">
                    {item.display}
                  </div>
                </button>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleJump(item, false)}
                    title={t.queryFocus3D}
                    className="p-1 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-300 hover:border-amber-400 transition"
                  >
                    <Box className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleJump(item, true)}
                    title={t.queryJump2D}
                    className="p-1 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-cyan-300 hover:border-cyan-400 transition"
                  >
                    <Crosshair className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
