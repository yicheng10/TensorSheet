"""Static/dynamic reference parsing, Dirty Flag propagation, and DAG topological sort."""

from __future__ import annotations

import ast
from collections import deque
from typing import TYPE_CHECKING

from ts_core.schemas import CellRef
from ts_core.store import (
    canonical_key,
    canonical_pos,
    canonical_scope,
    format_range,
    parse_range,
)

if TYPE_CHECKING:
    from ts_core.store import WorkbookStore


def _parse_outer_dim_key(key: str) -> int | None:
    s = key.strip().lower()
    if s.startswith("d") and s[1:].isdigit():
        dim_num = int(s[1:])
        if dim_num >= 1:
            return dim_num - 1
    return None


def _resolve_scope_from_kwargs(
    context_z: int,
    context_drawer: list[int],
    sheet_z_from_ref: int | None,
    kw_z: int | None,
    kw_outer: dict[str, int] | list[int] | None,
    kw_dims: dict[int, int],
) -> list[int]:
    z = kw_z if kw_z is not None else (sheet_z_from_ref if sheet_z_from_ref is not None else context_z)
    outer = [max(1, int(v)) for v in context_drawer]

    if isinstance(kw_outer, dict):
        for k, v in kw_outer.items():
            idx = _parse_outer_dim_key(str(k))
            if idx is not None and idx >= 3:
                o_idx = idx - 3
                while len(outer) <= o_idx:
                    outer.append(1)
                outer[o_idx] = max(1, int(v))
    elif isinstance(kw_outer, (list, tuple)):
        outer = [max(1, int(v)) for v in kw_outer]

    for dim_idx, val in kw_dims.items():
        if dim_idx == 2:
            z = max(1, int(val))
        elif dim_idx >= 3:
            o_idx = dim_idx - 3
            while len(outer) <= o_idx:
                outer.append(1)
            outer[o_idx] = max(1, int(val))

    return canonical_scope([max(1, int(z)), *outer])


def _literal_int(node: ast.AST) -> int | None:
    try:
        v = ast.literal_eval(node)
        if isinstance(v, int) and not isinstance(v, bool):
            return v
    except (ValueError, SyntaxError):
        pass
    return None


def extract_static_refs(code: str, context_z: int, context_drawer: list[int]) -> list[CellRef]:
    if not code or "r(" not in code:
        return []
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return []

    seen: set[tuple[tuple[int, ...], str]] = set()
    refs: list[CellRef] = []

    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        if not (isinstance(node.func, ast.Name) and node.func.id == "r"):
            continue
        if not node.args:
            continue
        try:
            ref_str = ast.literal_eval(node.args[0])
        except (ValueError, SyntaxError):
            continue
        if not isinstance(ref_str, str):
            continue
        try:
            x1, y1, x2, y2, sheet_z = parse_range(ref_str)
        except ValueError:
            continue

        kw_z: int | None = None
        kw_outer: dict[str, int] | list[int] | None = None
        kw_dims: dict[int, int] = {}
        for kw in node.keywords:
            if kw.arg == "z":
                kw_z = _literal_int(kw.value)
            elif kw.arg == "outer":
                try:
                    ov = ast.literal_eval(kw.value)
                    if isinstance(ov, (dict, list, tuple)):
                        kw_outer = ov  # type: ignore[assignment]
                except (ValueError, SyntaxError):
                    pass
            elif kw.arg:
                dim_idx = _parse_outer_dim_key(kw.arg)
                if dim_idx is not None:
                    iv = _literal_int(kw.value)
                    if iv is not None:
                        kw_dims[dim_idx] = iv

        scope = _resolve_scope_from_kwargs(context_z, context_drawer, sheet_z, kw_z, kw_outer, kw_dims)
        rng = format_range(x1, y1, x2, y2)
        sig = (tuple(scope), rng)
        if sig not in seen:
            seen.add(sig)
            refs.append(CellRef(scope=scope, range=rng))

    return refs


def pos_in_ref(pos: list[int], ref: CellRef) -> bool:
    cpos = canonical_pos(pos)
    x, y = cpos[0], cpos[1]
    pos_scope = canonical_scope(cpos[2:])
    ref_scope = canonical_scope(ref.scope)
    if pos_scope != ref_scope:
        return False
    try:
        x1, y1, x2, y2, _ = parse_range(ref.range)
    except ValueError:
        return False
    return (x1 <= x <= x2) and (y1 <= y <= y2)


def propagate_dirty(store: WorkbookStore, changed_positions: list[list[int]]) -> dict[str, list[str]]:
    if not changed_positions:
        return {"dirtyCells": [], "dirtyCharts": []}

    queue: deque[list[int]] = deque()
    visited_pos: set[str] = set()
    for p in changed_positions:
        cp = canonical_pos(p)
        k = canonical_key(cp)
        if k not in visited_pos:
            visited_pos.add(k)
            queue.append(cp)

    dirty_cells: list[str] = []
    dirty_charts_set: set[str] = set()
    all_impacted_positions: list[list[int]] = list(queue)

    formula_items = [
        (k, c) for k, c in store.cells.items() if c.kind in ("py_formula", "excel_formula") and c.refs
    ]

    while queue:
        cur_pos = queue.popleft()
        for idx, (fkey, fcell) in enumerate(formula_items):
            if any(pos_in_ref(cur_pos, ref) for ref in fcell.refs):
                if not fcell.dirty:
                    fcell = fcell.model_copy(update={"dirty": True})
                    store.cells[fkey] = fcell
                    formula_items[idx] = (fkey, fcell)
                if fkey not in dirty_cells:
                    dirty_cells.append(fkey)
                fpos_key = canonical_key(fcell.pos)
                if fpos_key not in visited_pos:
                    visited_pos.add(fpos_key)
                    queue.append(fcell.pos)
                    all_impacted_positions.append(fcell.pos)

    for chart_id, chart in store.charts.items():
        if not chart.refs:
            continue
        if any(pos_in_ref(p, ref) for p in all_impacted_positions for ref in chart.refs):
            chart.dirty = True
            dirty_charts_set.add(chart_id)

    return {
        "dirtyCells": dirty_cells,
        "dirtyCharts": sorted(dirty_charts_set),
    }


def topological_sort_cells(
    store: WorkbookStore,
    target_keys: set[str],
) -> tuple[list[str], set[str]]:
    if not target_keys:
        return [], set()

    adj: dict[str, set[str]] = {k: set() for k in target_keys}
    indeg: dict[str, int] = {k: 0 for k in target_keys}
    target_positions = {k: store.cells[k].pos for k in target_keys if k in store.cells}

    for k in target_keys:
        cell = store.cells.get(k)
        if not cell or not cell.refs:
            continue
        for up_key, up_pos in target_positions.items():
            if up_key == k:
                if any(pos_in_ref(up_pos, ref) for ref in cell.refs):
                    if k not in adj[k]:
                        adj[k].add(k)
                        indeg[k] += 1
                continue
            if any(pos_in_ref(up_pos, ref) for ref in cell.refs):
                if k not in adj[up_key]:
                    adj[up_key].add(k)
                    indeg[k] += 1

    q: deque[str] = deque(sorted(k for k in target_keys if indeg[k] == 0))
    ordered: list[str] = []

    while q:
        u = q.popleft()
        ordered.append(u)
        for v in sorted(adj[u]):
            indeg[v] -= 1
            if indeg[v] == 0:
                q.append(v)

    cycle_keys = {k for k in target_keys if k not in set(ordered)}
    return ordered, cycle_keys
