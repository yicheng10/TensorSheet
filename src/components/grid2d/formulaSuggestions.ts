export interface FormulaSuggestion {
  id: string;
  label: string;
  insert: string;
  /** Number of characters to move caret left from the end of `insert`. */
  cursorBack: number;
  category: 'agg' | 'math' | 'stats' | 'range' | 'array';
  keywords: string[];
  descEn: string;
  descZh: string;
}

export const FORMULA_SUGGESTIONS: FormulaSuggestion[] = [
  // Aggregations (Excel-familiar)
  {
    id: 'nansum',
    label: 'np.nansum(r("..."))',
    insert: 'np.nansum(r(""))',
    cursorBack: 3,
    category: 'agg',
    keywords: ['sum', 'nansum', 'total', 'add', 'np.nansum'],
    descEn: 'Sum values (ignores blanks/NaN)',
    descZh: '總和（自動忽略空白）',
  },
  {
    id: 'nanmean',
    label: 'np.nanmean(r("..."))',
    insert: 'np.nanmean(r(""))',
    cursorBack: 3,
    category: 'agg',
    keywords: ['mean', 'avg', 'average', 'nanmean', 'np.nanmean'],
    descEn: 'Average / arithmetic mean',
    descZh: '算術平均數（同 AVERAGE）',
  },
  {
    id: 'nanmedian',
    label: 'np.nanmedian(r("..."))',
    insert: 'np.nanmedian(r(""))',
    cursorBack: 3,
    category: 'agg',
    keywords: ['median', 'nanmedian', 'np.nanmedian'],
    descEn: 'Median value',
    descZh: '中位數',
  },
  {
    id: 'nanmax',
    label: 'np.nanmax(r("..."))',
    insert: 'np.nanmax(r(""))',
    cursorBack: 3,
    category: 'agg',
    keywords: ['max', 'nanmax', 'np.nanmax'],
    descEn: 'Maximum value',
    descZh: '最大值',
  },
  {
    id: 'nanmin',
    label: 'np.nanmin(r("..."))',
    insert: 'np.nanmin(r(""))',
    cursorBack: 3,
    category: 'agg',
    keywords: ['min', 'nanmin', 'np.nanmin'],
    descEn: 'Minimum value',
    descZh: '最小值',
  },
  {
    id: 'nanstd',
    label: 'np.nanstd(r("..."))',
    insert: 'np.nanstd(r(""))',
    cursorBack: 3,
    category: 'agg',
    keywords: ['std', 'stdev', 'nanstd', 'np.nanstd'],
    descEn: 'Standard deviation',
    descZh: '標準差',
  },
  {
    id: 'nanvar',
    label: 'np.nanvar(r("..."))',
    insert: 'np.nanvar(r(""))',
    cursorBack: 3,
    category: 'agg',
    keywords: ['var', 'variance', 'nanvar', 'np.nanvar'],
    descEn: 'Variance',
    descZh: '變異數',
  },
  {
    id: 'nanpercentile',
    label: 'np.nanpercentile(r("..."), 90)',
    insert: 'np.nanpercentile(r(""), 90)',
    cursorBack: 7,
    category: 'agg',
    keywords: ['percentile', 'quantile', 'nanpercentile', 'np.nanpercentile'],
    descEn: 'Nth percentile (e.g. 90th)',
    descZh: '百分位數（例如第 90 百分位）',
  },
  {
    id: 'count',
    label: 'np.count_nonzero(~np.isnan(r("...")))',
    insert: 'np.count_nonzero(~np.isnan(r("")))',
    cursorBack: 4,
    category: 'agg',
    keywords: ['count', 'count_nonzero', 'len', 'np.count_nonzero'],
    descEn: 'Count numeric cells',
    descZh: '計算非空白數值格數（同 COUNT）',
  },

  // Range Bridge
  {
    id: 'range',
    label: 'r("A1:D4")',
    insert: 'r("")',
    cursorBack: 2,
    category: 'range',
    keywords: ['r', 'range', 'ref', 'cell'],
    descEn: 'Read cell or 2D range as NumPy array',
    descZh: '讀取儲存格或區間為 NumPy 陣列',
  },
  {
    id: 'range_flat',
    label: 'r("...", flat=True)',
    insert: 'r("", flat=True)',
    cursorBack: 13,
    category: 'range',
    keywords: ['r', 'flat', 'flatten', '1d', 'range'],
    descEn: 'Read range as flattened 1D array',
    descZh: '讀取區間並壓平為一維陣列',
  },
  {
    id: 'range_df',
    label: 'r("...", headers=True)',
    insert: 'r("", headers=True)',
    cursorBack: 16,
    category: 'range',
    keywords: ['df', 'dataframe', 'headers', 'pd', 'table', 'r'],
    descEn: 'Read range as pandas DataFrame',
    descZh: '以首列作欄名讀取為 DataFrame',
  },
  {
    id: 'range_sheet',
    label: 'r("A1#2")',
    insert: 'r("#2")',
    cursorBack: 4,
    category: 'range',
    keywords: ['sheet', 'cross', 'z', 'r'],
    descEn: 'Cross-sheet reference (#Z)',
    descZh: '跨分頁參照（#分頁編號）',
  },

  // Math
  {
    id: 'sqrt',
    label: 'np.sqrt(...)',
    insert: 'np.sqrt()',
    cursorBack: 1,
    category: 'math',
    keywords: ['sqrt', 'root', 'np.sqrt'],
    descEn: 'Square root',
    descZh: '平方根',
  },
  {
    id: 'abs',
    label: 'np.abs(...)',
    insert: 'np.abs()',
    cursorBack: 1,
    category: 'math',
    keywords: ['abs', 'absolute', 'np.abs'],
    descEn: 'Absolute value',
    descZh: '絕對值',
  },
  {
    id: 'round',
    label: 'np.round(..., 2)',
    insert: 'np.round(, 2)',
    cursorBack: 4,
    category: 'math',
    keywords: ['round', 'np.round'],
    descEn: 'Round to N decimal places',
    descZh: '四捨五入至小數第 N 位',
  },
  {
    id: 'log10',
    label: 'np.log10(...)',
    insert: 'np.log10()',
    cursorBack: 1,
    category: 'math',
    keywords: ['log', 'log10', 'np.log10'],
    descEn: 'Base-10 logarithm',
    descZh: '以 10 為底的對數',
  },
  {
    id: 'log',
    label: 'np.log(...)',
    insert: 'np.log()',
    cursorBack: 1,
    category: 'math',
    keywords: ['ln', 'log', 'np.log'],
    descEn: 'Natural logarithm (ln)',
    descZh: '自然對數 (ln)',
  },
  {
    id: 'exp',
    label: 'np.exp(...)',
    insert: 'np.exp()',
    cursorBack: 1,
    category: 'math',
    keywords: ['exp', 'np.exp'],
    descEn: 'Exponential (e^x)',
    descZh: '指數函數 (e^x)',
  },

  // Array / Conditional
  {
    id: 'where',
    label: 'np.where(cond, a, b)',
    insert: 'np.where(r("") > 0, 1, 0)',
    cursorBack: 13,
    category: 'array',
    keywords: ['if', 'where', 'cond', 'np.where'],
    descEn: 'Conditional IF (vectorized)',
    descZh: '條件判斷（同 Excel IF，支援陣列）',
  },
  {
    id: 'cumsum',
    label: 'np.cumsum(r("...", flat=True))',
    insert: 'np.cumsum(r("", flat=True))',
    cursorBack: 14,
    category: 'array',
    keywords: ['cumsum', 'cumulative', 'sum', 'np.cumsum'],
    descEn: 'Cumulative sum (enable Spill for array)',
    descZh: '累加總和（可勾選溢出填滿）',
  },
  {
    id: 'diff',
    label: 'np.diff(r("...", flat=True))',
    insert: 'np.diff(r("", flat=True))',
    cursorBack: 14,
    category: 'array',
    keywords: ['diff', 'delta', 'np.diff'],
    descEn: 'First discrete difference',
    descZh: '相鄰差分（後項減前項）',
  },
  {
    id: 'dot',
    label: 'np.dot(r("..."), r("..."))',
    insert: 'np.dot(r(""), r(""))',
    cursorBack: 10,
    category: 'array',
    keywords: ['dot', 'matmul', 'sumproduct', 'np.dot'],
    descEn: 'Dot product / matrix multiply (SUMPRODUCT)',
    descZh: '內積／矩陣乘法（同 SUMPRODUCT）',
  },

  // SciPy Stats
  {
    id: 'pearsonr',
    label: 'stats.pearsonr(x, y)[0]',
    insert: 'stats.pearsonr(r("", flat=True), r("", flat=True))[0]',
    cursorBack: 35,
    category: 'stats',
    keywords: ['corr', 'correl', 'pearson', 'pearsonr', 'stats.pearsonr'],
    descEn: 'Pearson correlation coefficient',
    descZh: '皮爾森相關係數（同 CORREL）',
  },
  {
    id: 'linregress',
    label: 'stats.linregress(x, y).slope',
    insert: 'stats.linregress(r("", flat=True), r("", flat=True)).slope',
    cursorBack: 38,
    category: 'stats',
    keywords: ['slope', 'linregress', 'linear', 'fit', 'reg', 'stats.linregress'],
    descEn: 'Linear regression slope (SciPy)',
    descZh: '線性迴歸斜率（SciPy）',
  },
];

const STARTER_IDS = ['nansum', 'nanmean', 'nanmax', 'nanmin', 'nanstd', 'range', 'where', 'round'];

export interface CompletionMatch {
  tokenStart: number;
  tokenEnd: number;
  prependPyPrefix: boolean;
  items: FormulaSuggestion[];
}

function isInsideQuotes(text: string): boolean {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
  }
  return inSingle || inDouble;
}

export const EXCEL_FORMULA_SUGGESTIONS: FormulaSuggestion[] = [
  {
    id: 'xl_sum',
    label: '=SUM(範圍)',
    insert: 'SUM()',
    cursorBack: 1,
    category: 'agg',
    keywords: ['sum', 'total', 'add', '總和', '加總'],
    descEn: 'Add up numbers in a range (e.g. =SUM(B2:B10))',
    descZh: '計算範圍內數字總和（例：=SUM(B2:B10)）',
  },
  {
    id: 'xl_average',
    label: '=AVERAGE(範圍)',
    insert: 'AVERAGE()',
    cursorBack: 1,
    category: 'agg',
    keywords: ['average', 'avg', 'mean', '平均'],
    descEn: 'Calculate average of numbers',
    descZh: '計算範圍內數字平均值',
  },
  {
    id: 'xl_if',
    label: '=IF(條件, 真值, 假值)',
    insert: 'IF(, "", "")',
    cursorBack: 9,
    category: 'math',
    keywords: ['if', 'cond', '條件', '判斷'],
    descEn: 'Return value based on condition (e.g. =IF(B2>=60, "及格", "不及格"))',
    descZh: '依條件回傳不同結果（例：=IF(B2>=60, "及格", "不及格")）',
  },
  {
    id: 'xl_count',
    label: '=COUNT(範圍)',
    insert: 'COUNT()',
    cursorBack: 1,
    category: 'agg',
    keywords: ['count', '計數', '人數'],
    descEn: 'Count cells containing numbers',
    descZh: '計算包含數字的儲存格個數',
  },
  {
    id: 'xl_counta',
    label: '=COUNTA(範圍)',
    insert: 'COUNTA()',
    cursorBack: 1,
    category: 'agg',
    keywords: ['counta', 'nonempty', '非空白'],
    descEn: 'Count non-empty cells (names, items, numbers)',
    descZh: '計算所有非空白格數（含姓名、項目）',
  },
  {
    id: 'xl_max',
    label: '=MAX(範圍)',
    insert: 'MAX()',
    cursorBack: 1,
    category: 'agg',
    keywords: ['max', '最大', '最高'],
    descEn: 'Find the highest value',
    descZh: '找出範圍內最大值',
  },
  {
    id: 'xl_min',
    label: '=MIN(範圍)',
    insert: 'MIN()',
    cursorBack: 1,
    category: 'agg',
    keywords: ['min', '最小', '最低'],
    descEn: 'Find the lowest value',
    descZh: '找出範圍內最小值',
  },
  {
    id: 'xl_round',
    label: '=ROUND(數值, 位數)',
    insert: 'ROUND(, 1)',
    cursorBack: 4,
    category: 'math',
    keywords: ['round', '四捨五入'],
    descEn: 'Round a number to specified decimal places',
    descZh: '四捨五入至指定小數位數',
  },
  {
    id: 'xl_sumif',
    label: '=SUMIF(條件範圍, "條件", 加總範圍)',
    insert: 'SUMIF(, "", )',
    cursorBack: 7,
    category: 'agg',
    keywords: ['sumif', '分類加總', '條件加總'],
    descEn: 'Sum values that match a category or condition',
    descZh: '依分類或條件加總（例：=SUMIF(A2:A10, "文具", B2:B10)）',
  },
  {
    id: 'xl_countif',
    label: '=COUNTIF(範圍, "條件")',
    insert: 'COUNTIF(, ">=60")',
    cursorBack: 9,
    category: 'agg',
    keywords: ['countif', '條件計數', '及格人數'],
    descEn: 'Count cells matching a condition (e.g. ">=60")',
    descZh: '計算符合條件的個數（例：=COUNTIF(B2:B30, ">=60")）',
  },
  {
    id: 'xl_median',
    label: '=MEDIAN(範圍)',
    insert: 'MEDIAN()',
    cursorBack: 1,
    category: 'stats',
    keywords: ['median', '中位數'],
    descEn: 'Find the middle value (median)',
    descZh: '計算中位數',
  },
  {
    id: 'xl_iferror',
    label: '=IFERROR(公式, 替代值)',
    insert: 'IFERROR(, 0)',
    cursorBack: 4,
    category: 'math',
    keywords: ['iferror', '錯誤處理'],
    descEn: 'Return fallback value when formula has an error',
    descZh: '若公式出錯則顯示指定替代值',
  },
];

function rankSuggestionsFromList(list: FormulaSuggestion[], query: string, starterLimit = 8): FormulaSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return list.slice(0, starterLimit);
  }
  const scored: Array<{ item: FormulaSuggestion; score: number }> = [];
  for (const item of list) {
    const lbl = item.label.toLowerCase();
    let best = 999;
    for (const kw of item.keywords) {
      if (kw === q) best = Math.min(best, 0);
      else if (kw.startsWith(q)) best = Math.min(best, 1);
      else if (kw.includes(q)) best = Math.min(best, 3);
    }
    if (lbl.startsWith(q)) best = Math.min(best, 2);
    else if (lbl.includes(q)) best = Math.min(best, 4);
    else if (item.descEn.toLowerCase().includes(q) || item.descZh.includes(q)) best = Math.min(best, 5);

    if (best < 999) scored.push({ item, score: best });
  }
  scored.sort((a, b) => a.score - b.score || a.item.label.length - b.item.label.length);
  return scored.slice(0, 8).map((s) => s.item);
}

function rankSuggestions(query: string): FormulaSuggestion[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return STARTER_IDS.map((id) => FORMULA_SUGGESTIONS.find((s) => s.id === id)!).filter(Boolean);
  }
  return rankSuggestionsFromList(FORMULA_SUGGESTIONS, query);
}

/**
 * Compute formula autocomplete suggestions at `caretPos`.
 * - In Standard Mode: suggests familiar Excel functions (`=SUM(...)`, `=AVERAGE(...)`, `=IF(...)`).
 * - In Pro Mode: supports both `=py ...` Python scientific formulas and Excel functions.
 */
export function getFormulaCompletions(
  draft: string,
  caretPos: number,
  isPyMode: boolean,
  mode: 'standard' | 'pro' = 'pro',
): CompletionMatch | null {
  const safeCaret = Math.max(0, Math.min(draft.length, caretPos));
  const before = draft.slice(0, safeCaret);
  if (isInsideQuotes(before)) return null;

  // Standard Mode: Excel-only autocomplete whenever formula starts with "="
  if (mode === 'standard') {
    if (!before.trimStart().startsWith('=')) return null;
    const eqIdx = before.indexOf('=');
    const exprBefore = before.slice(eqIdx + 1);
    if (exprBefore.trim() === '') {
      return {
        tokenStart: eqIdx + 1,
        tokenEnd: safeCaret,
        prependPyPrefix: false,
        items: rankSuggestionsFromList(EXCEL_FORMULA_SUGGESTIONS, ''),
      };
    }
    const tokMatch = /([A-Za-z_\u4e00-\u9fff][A-Za-z0-9_.\u4e00-\u9fff]*)$/.exec(exprBefore);
    if (!tokMatch) return null;
    const token = tokMatch[1];
    // Don't pop up suggestions when user is typing a pure cell address like A1 or B12
    if (/^[A-Za-z]{1,2}\d+$/.test(token)) return null;
    const items = rankSuggestionsFromList(EXCEL_FORMULA_SUGGESTIONS, token);
    if (items.length === 0) return null;
    return {
      tokenStart: safeCaret - token.length,
      tokenEnd: safeCaret,
      prependPyPrefix: false,
      items,
    };
  }

  const pyPrefixMatch = /^\s*=py(?:\s+|$)/i.exec(before);

  // Case 1: User typed "=" in non-py mode without "=py " yet (e.g. "=", "=p", "=py", "=s", "=sum")
  if (!isPyMode && !pyPrefixMatch) {
    const eqMatch = /^\s*=([A-Za-z_.]*)$/.exec(before);
    if (!eqMatch) return null;
    const rawQuery = eqMatch[1] || '';
    const qLower = rawQuery.toLowerCase();
    const isTypingPy = qLower === '' || 'py'.startsWith(qLower);
    const pyStarter: FormulaSuggestion = {
      id: '__py_prefix__',
      label: '=py ...',
      insert: '',
      cursorBack: 0,
      category: 'range',
      keywords: ['py'],
      descEn: 'Start Python formula mode',
      descZh: '進入 Python 公式模式',
    };
    const matches = isTypingPy ? rankSuggestions('') : rankSuggestions(rawQuery);
    const items = isTypingPy ? [pyStarter, ...matches.slice(0, 7)] : matches;
    if (items.length === 0) return null;
    return {
      tokenStart: 0,
      tokenEnd: safeCaret,
      prependPyPrefix: true,
      items,
    };
  }

  // Case 2: Inside =py mode (or after "=py ")
  // Check if user just typed "=py" without a trailing space yet
  if (pyPrefixMatch && !/\s$/.test(pyPrefixMatch[0]) && safeCaret === pyPrefixMatch[0].length) {
    const items = rankSuggestions('');
    return {
      tokenStart: 0,
      tokenEnd: safeCaret,
      prependPyPrefix: true,
      items,
    };
  }

  const exprStart = pyPrefixMatch ? pyPrefixMatch[0].length : 0;
  const exprBefore = before.slice(exprStart);

  // Right after "=py " (or empty py formula bar when focused with prefix) -> show top starters
  if (exprBefore.trim() === '') {
    if (!pyPrefixMatch && !isPyMode) return null;
    if (!pyPrefixMatch) return null;
    return {
      tokenStart: safeCaret,
      tokenEnd: safeCaret,
      prependPyPrefix: false,
      items: rankSuggestions(''),
    };
  }

  // Extract trailing identifier / dotted token right before caret
  const tokMatch = /([A-Za-z_][A-Za-z0-9_.]*)$/.exec(exprBefore);
  if (!tokMatch) return null;
  const token = tokMatch[1];
  const tokenStart = safeCaret - token.length;
  const items = rankSuggestions(token);
  if (items.length === 0) return null;

  return {
    tokenStart,
    tokenEnd: safeCaret,
    prependPyPrefix: false,
    items,
  };
}

export function applyFormulaCompletion(
  draft: string,
  match: CompletionMatch,
  item: FormulaSuggestion,
): { nextDraft: string; nextCaret: number } {
  const prefix = match.prependPyPrefix ? '=py ' : '';
  const inserted = prefix + item.insert;
  const nextDraft = draft.slice(0, match.tokenStart) + inserted + draft.slice(match.tokenEnd);
  const nextCaret = Math.max(0, match.tokenStart + inserted.length - item.cursorBack);
  return { nextDraft, nextCaret };
}
