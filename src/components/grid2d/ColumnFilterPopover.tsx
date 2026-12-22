import { useMemo, useState } from 'react';
import { ArrowDownAZ, ArrowUpZA, Search, X } from 'lucide-react';
import { useT } from '../../i18n/translations';
import { indexToCol } from '../../types/tensor';

export type FilterConditionOp =
  | 'none'
  | 'contains'
  | 'non_empty'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'eq'
  | 'between';

export interface ColumnFilterRule {
  allowedValues?: string[]; // undefined means all values allowed
  op: FilterConditionOp;
  v1: string;
  v2: string;
}

export const BLANK_TOKEN = '__TS_BLANK__';

export function matchesColumnFilter(
  rawVal: unknown,
  displayStr: string,
  rule: ColumnFilterRule | undefined,
): boolean {
  if (!rule) return true;
  const isBlank = rawVal === null || rawVal === undefined || displayStr.trim() === '';
  const token = isBlank ? BLANK_TOKEN : displayStr;

  if (rule.allowedValues !== undefined && !rule.allowedValues.includes(token)) {
    return false;
  }

  if (rule.op === 'none') return true;
  if (rule.op === 'non_empty') return !isBlank;
  if (rule.op === 'contains') {
    if (!rule.v1.trim()) return true;
    return !isBlank && displayStr.toLowerCase().includes(rule.v1.trim().toLowerCase());
  }

  const num = typeof rawVal === 'number' ? rawVal : Number(displayStr);
  const a = Number(rule.v1);
  if (!Number.isFinite(a)) return true;

  if (rule.op === 'eq') {
    if (Number.isFinite(num) && !isBlank) return num === a;
    return displayStr.toLowerCase() === rule.v1.trim().toLowerCase();
  }
  if (isBlank || !Number.isFinite(num)) return false;
  if (rule.op === 'gt') return num > a;
  if (rule.op === 'gte') return num >= a;
  if (rule.op === 'lt') return num < a;
  if (rule.op === 'lte') return num <= a;
  if (rule.op === 'between') {
    const b = Number(rule.v2);
    if (!Number.isFinite(b)) return num >= a;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    return num >= lo && num <= hi;
  }
  return true;
}

interface ColumnFilterPopoverProps {
  col: number;
  x: number;
  y: number;
  uniqueValues: string[]; // uses BLANK_TOKEN for empty cells
  currentRule: ColumnFilterRule | undefined;
  hasHeader: boolean;
  onToggleHeader: (v: boolean) => void;
  onSort: (col: number, ascending: boolean) => void;
  onApply: (col: number, rule: ColumnFilterRule | undefined) => void;
  onClose: () => void;
}

export function ColumnFilterPopover({
  col,
  x,
  y,
  uniqueValues,
  currentRule,
  hasHeader,
  onToggleHeader,
  onSort,
  onApply,
  onClose,
}: ColumnFilterPopoverProps) {
  const t = useT();
  const [search, setSearch] = useState('');
  const [op, setOp] = useState<FilterConditionOp>(currentRule?.op ?? 'none');
  const [v1, setV1] = useState(currentRule?.v1 ?? '');
  const [v2, setV2] = useState(currentRule?.v2 ?? '');
  const [selectedSet, setSelectedSet] = useState<Set<string>>(() => {
    if (currentRule?.allowedValues !== undefined) return new Set(currentRule.allowedValues);
    return new Set(uniqueValues);
  });

  const filteredUnique = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return uniqueValues;
    return uniqueValues.filter((val) => {
      const label = val === BLANK_TOKEN ? t.blankLabel : val;
      return label.toLowerCase().includes(q);
    });
  }, [uniqueValues, search, t.blankLabel]);

  const toggleVal = (val: string) => {
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(val)) next.delete(val);
      else next.add(val);
      return next;
    });
  };

  const handleApply = () => {
    const allSelected = selectedSet.size >= uniqueValues.length;
    if (allSelected && op === 'none') {
      onApply(col, undefined);
    } else {
      onApply(col, {
        allowedValues: allSelected ? undefined : Array.from(selectedSet),
        op,
        v1,
        v2,
      });
    }
    onClose();
  };

  const left = Math.min(Math.max(8, x), window.innerWidth - 280);
  const top = Math.min(Math.max(60, y), window.innerHeight - 430);

  return (
    <div
      className="fixed z-50 w-64 paper-panel rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 text-xs flex flex-col overflow-hidden"
      style={{ left, top }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex items-center justify-between">
        <span className="font-mono font-bold text-slate-800 dark:text-cyan-300">
          {indexToCol(col)} ({t.autoFilter})
        </span>
        <button type="button" onClick={onClose} className="p-0.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-2.5 space-y-2.5">
        {/* Quick Sort */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => {
              onSort(col, true);
              onClose();
            }}
            className="py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 transition"
          >
            <ArrowDownAZ className="w-3.5 h-3.5" />
            <span>{t.sortAsc}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSort(col, false);
              onClose();
            }}
            className="py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-cyan-500/20 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1 transition"
          >
            <ArrowUpZA className="w-3.5 h-3.5" />
            <span>{t.sortDesc}</span>
          </button>
        </div>

        <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={hasHeader}
            onChange={(e) => onToggleHeader(e.target.checked)}
            className="rounded accent-blue-600 dark:accent-cyan-400"
          />
          <span>{t.headerRow}</span>
        </label>

        {/* Condition Filter */}
        <div className="space-y-1 pt-1.5 border-t border-slate-200 dark:border-slate-700">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{t.filterCondition}</div>
          <select
            value={op}
            onChange={(e) => setOp(e.target.value as FilterConditionOp)}
            className="w-full px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[11px]"
          >
            <option value="none">{t.condNone}</option>
            <option value="contains">{t.condContains}</option>
            <option value="non_empty">{t.condNonEmpty}</option>
            <option value="gt">&gt;</option>
            <option value="gte">&gt;=</option>
            <option value="lt">&lt;</option>
            <option value="lte">&lt;=</option>
            <option value="eq">=</option>
            <option value="between">{t.condBetween}</option>
          </select>
          {op !== 'none' && op !== 'non_empty' && (
            <div className="flex gap-1.5">
              <input
                type="text"
                value={v1}
                onChange={(e) => setV1(e.target.value)}
                placeholder={op === 'between' ? 'Min' : 'Value'}
                className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-800 dark:text-slate-100"
              />
              {op === 'between' && (
                <input
                  type="text"
                  value={v2}
                  onChange={(e) => setV2(e.target.value)}
                  placeholder="Max"
                  className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-800 dark:text-slate-100"
                />
              )}
            </div>
          )}
        </div>

        {/* Checklist Filter */}
        <div className="space-y-1.5 pt-1.5 border-t border-slate-200 dark:border-slate-700">
          <div className="relative">
            <Search className="w-3 h-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchValues}
              className="w-full pl-6 pr-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center gap-2 text-[10px]">
            <button
              type="button"
              onClick={() => setSelectedSet(new Set(uniqueValues))}
              className="text-blue-600 dark:text-cyan-400 hover:underline"
            >
              {t.selectAll}
            </button>
            <button
              type="button"
              onClick={() => setSelectedSet(new Set())}
              className="text-slate-500 dark:text-slate-400 hover:underline"
            >
              {t.clearAll}
            </button>
          </div>
          <div className="max-h-36 overflow-y-auto space-y-0.5 border border-slate-200 dark:border-slate-700 rounded-lg p-1.5 bg-white dark:bg-slate-950">
            {filteredUnique.map((val) => {
              const label = val === BLANK_TOKEN ? t.blankLabel : val;
              return (
                <label
                  key={val}
                  className="flex items-center gap-1.5 px-1 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer text-[11px]"
                >
                  <input
                    type="checkbox"
                    checked={selectedSet.has(val)}
                    onChange={() => toggleVal(val)}
                    className="rounded accent-blue-600 dark:accent-cyan-400"
                  />
                  <span className={`truncate font-mono ${val === BLANK_TOKEN ? 'italic text-slate-400' : 'text-slate-800 dark:text-slate-200'}`}>
                    {label}
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => {
              onApply(col, undefined);
              onClose();
            }}
            className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-[11px]"
          >
            {t.clearColFilter}
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="px-3 py-1 rounded-lg bg-blue-600 dark:bg-cyan-600 hover:bg-blue-700 dark:hover:bg-cyan-500 text-white font-semibold text-[11px]"
          >
            {t.apply}
          </button>
        </div>
      </div>
    </div>
  );
}
