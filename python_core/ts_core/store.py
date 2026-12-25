"""Sparse COO N-dimensional tensor store with canonical coordinates and cell style deduplication."""

from __future__ import annotations

from dataclasses import dataclass
import hashlib
import json
import math
import re
from typing import Any

from ts_core.excel_formula import (
    excel_to_python,
    is_excel_formula_raw,
    shift_excel_formula_refs,
)
from ts_core.schemas import (
    AxisDef,
    CellBorder,
    CellData,
    CellStyle,
    CellWriteOp,
    ChartData,
    FreezePane,
    MacroData,
    WorkbookMeta,
    WorkbookState,
    utc_now_iso,
)

DEFAULT_GRID_X = 6
DEFAULT_GRID_Y = 6
DEFAULT_Z_COUNT = 3
MAX_HISTORY = 100

A1_RE = re.compile(r"^\$?([A-Za-z]+)\$?(\d+)$")


def col_to_index(col: str) -> int:
    """Convert Excel column letters (A, B, ..., Z, AA) to 1-based index."""
    result = 0
    for ch in col.upper():
        if not ("A" <= ch <= "Z"):
            raise ValueError(f"Invalid column letter: {col!r}")
        result = result * 26 + (ord(ch) - ord("A") + 1)
    return result


def index_to_col(idx: int) -> str:
    """Convert 1-based column index to Excel column letters."""
    if idx < 1:
        raise ValueError(f"Column index must be >= 1, got {idx}")
    chars: list[str] = []
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        chars.append(chr(ord("A") + rem))
    return "".join(reversed(chars))


def parse_a1(cell_str: str) -> tuple[int, int]:
    """Parse 'B2' -> (x=2, y=2) 1-based."""
    m = A1_RE.match(cell_str.strip())
    if not m:
        raise ValueError(f"Invalid cell address: {cell_str!r}")
    x = col_to_index(m.group(1))
    y = int(m.group(2))
    if y < 1:
        raise ValueError(f"Row index must be >= 1: {cell_str!r}")
    return x, y


def parse_range(ref: str) -> tuple[int, int, int, int, int | None]:
    """Parse 'B2', 'A1:C5', or 'A1:C5#2' -> (x1, y1, x2, y2, sheet_z | None)."""
    raw = ref.strip()
    sheet_z: int | None = None
    if "#" in raw:
        raw, z_part = raw.split("#", 1)
        z_str = z_part.strip()
        if not z_str.isdigit() or int(z_str) < 1:
            raise ValueError(f"Invalid sheet index in ref: {ref!r}")
        sheet_z = int(z_str)

    if ":" in raw:
        left, right = raw.split(":", 1)
        x1, y1 = parse_a1(left)
        x2, y2 = parse_a1(right)
        if x1 > x2:
            x1, x2 = x2, x1
        if y1 > y2:
            y1, y2 = y2, y1
        return x1, y1, x2, y2, sheet_z
    x, y = parse_a1(raw)
    return x, y, x, y, sheet_z


def format_range(x1: int, y1: int, x2: int, y2: int) -> str:
    if x1 == x2 and y1 == y2:
        return f"{index_to_col(x1)}{y1}"
    return f"{index_to_col(x1)}{y1}:{index_to_col(x2)}{y2}"


def canonical_pos(pos: list[int]) -> list[int]:
    """Normalize 1-based coordinate: pad to length 3, trim trailing 1s after dim 3."""
    clean = [max(1, int(round(v))) for v in pos]
    while len(clean) < 3:
        clean.append(1)
    while len(clean) > 3 and clean[-1] == 1:
        clean.pop()
    return clean


def canonical_key(pos: list[int]) -> str:
    return ",".join(str(v) for v in canonical_pos(pos))


def canonical_scope(scope: list[int]) -> list[int]:
    """Normalize scope [z, d4, d5, ...]: ensure at least [z], trim trailing 1s after z."""
    clean = [max(1, int(round(v))) for v in scope]
    if not clean:
        return [1]
    while len(clean) > 1 and clean[-1] == 1:
        clean.pop()
    return clean


def canonical_scope_key(z: int, drawer: list[int] | None = None) -> str:
    return ",".join(str(v) for v in canonical_scope([z, *(drawer or [])]))


@dataclass
class HistoryEntry:
    label: str
    cells_before: dict[str, CellData | None]
    cells_after: dict[str, CellData | None]
    styles_before: dict[str, CellStyle] | None
    styles_after: dict[str, CellStyle] | None
    chart_dirty_before: dict[str, bool]
    chart_dirty_after: dict[str, bool]
    meta_before: dict[str, Any] | None
    meta_after: dict[str, Any] | None


def pad_pos(pos: list[int], target_dim: int) -> list[int]:
    out = [max(1, int(round(v))) for v in pos]
    while len(out) < target_dim:
        out.append(1)
    return out


def coerce_value(raw: Any) -> tuple[Any, bool]:
    """Coerce raw input to number when possible; return (val, is_numeric)."""
    if isinstance(raw, bool):
        return raw, False
    if isinstance(raw, int):
        return raw, True
    if isinstance(raw, float):
        if math.isnan(raw) or math.isinf(raw):
            return None, False
        return raw, True
    if isinstance(raw, str):
        s = raw.strip()
        if s == "":
            return None, False
        try:
            if any(c in s for c in (".", "e", "E")):
                f = float(s)
                if math.isfinite(f):
                    return f, True
            else:
                return int(s), True
        except ValueError:
            pass
        return raw, False
    return raw, False


def strip_py_prefix(raw: str) -> str:
    s = raw.strip()
    if s.lower().startswith("=py"):
        rest = s[3:]
        if rest.startswith(" ") or rest.startswith("\t"):
            rest = rest[1:]
        return rest.strip()
    return raw


_R_CALL_SHIFT_RE = re.compile(r"(\br\(\s*['\"])([^'\"]+)(['\"])")


def _shift_a1_token(token: str, axis: str, index: int, count: int) -> str:
    m = A1_RE.match(token.strip())
    if not m:
        return token
    col_str, row_str = m.group(1), m.group(2)
    abs_col = token.strip().startswith("$")
    abs_row = "$" in token.strip()[1:]
    c_idx = col_to_index(col_str)
    r_idx = int(row_str)
    if axis == "col" and c_idx >= index:
        c_idx = max(1, c_idx + count)
    elif axis == "row" and r_idx >= index:
        r_idx = max(1, r_idx + count)
    return f"{'$' if abs_col else ''}{index_to_col(c_idx)}{'$' if abs_row else ''}{r_idx}"


def shift_formula_refs(code: str, axis: str, index: int, count: int, context_z: int) -> str:
    """Shift A1 references inside r('...') calls for the current sheet."""
    if not code or "r(" not in code:
        return code

    def _repl(match: re.Match[str]) -> str:
        prefix, ref_body, suffix = match.group(1), match.group(2), match.group(3)
        z_suffix = ""
        addr_part = ref_body.strip()
        if "#" in addr_part:
            addr_part, z_part = addr_part.split("#", 1)
            z_part_s = z_part.strip()
            if z_part_s.isdigit() and int(z_part_s) != context_z:
                return match.group(0)
            z_suffix = f"#{z_part}"
        if ":" in addr_part:
            left, right = addr_part.split(":", 1)
            nl = _shift_a1_token(left, axis, index, count)
            nr = _shift_a1_token(right, axis, index, count)
            return f"{prefix}{nl}:{nr}{z_suffix}{suffix}"
        nt = _shift_a1_token(addr_part, axis, index, count)
        return f"{prefix}{nt}{z_suffix}{suffix}"

    return _R_CALL_SHIFT_RE.sub(_repl, code)


def is_py_formula_raw(raw: Any) -> bool:
    if not isinstance(raw, str):
        return False
    s = raw.strip().lower()
    return s.startswith("=py ") or s.startswith("=py\n") or s.startswith("=py\t")


def is_formula_kind(kind: str | None) -> bool:
    return kind in ("py_formula", "excel_formula")


def cell_has_data(cell: CellData | None) -> bool:
    """Return True if cell contains a value or formula (ignoring style-only empty cells)."""
    if cell is None:
        return False
    if is_formula_kind(cell.kind):
        return True
    return cell.raw is not None


def _style_hash(style: CellStyle) -> str:
    payload = json.dumps(style.model_dump(exclude_none=True), sort_keys=True, ensure_ascii=False)
    digest = hashlib.sha1(payload.encode("utf-8")).hexdigest()[:8]
    return f"s_{digest}"


def _merge_style(base: CellStyle | None, patch: dict[str, Any]) -> CellStyle:
    data = base.model_dump() if base else CellStyle().model_dump()
    for key, val in patch.items():
        if key == "border":
            if val is None:
                data["border"] = None
            elif isinstance(val, dict):
                cur_border = data.get("border") or CellBorder().model_dump()
                cur_border.update(val)
                b_obj = CellBorder.model_validate(cur_border)
                if not (b_obj.top or b_obj.right or b_obj.bottom or b_obj.left):
                    data["border"] = None
                else:
                    data["border"] = b_obj.model_dump()
        elif key in data:
            data[key] = val
    return CellStyle.model_validate(data)


class WorkbookStore:
    """In-memory sparse COO workbook container with cell styling support."""

    def __init__(self) -> None:
        self.meta: WorkbookMeta = WorkbookMeta()
        self.axes: list[AxisDef] = []
        self.cells: dict[str, CellData] = {}
        self.styles: dict[str, CellStyle] = {}
        self.charts: dict[str, ChartData] = {}
        self.macros: dict[str, MacroData] = {}
        self.explicit_extents: dict[int, int] = {}
        self.frozen_panes: dict[str, FreezePane] = {}
        self.min_dim: int = 3
        self.min_z_count: int = DEFAULT_Z_COUNT
        self.current_file_path: str | None = None
        self._undo_stack: list[HistoryEntry] = []
        self._redo_stack: list[HistoryEntry] = []
        self.reset_blank_3d()

    def reset_blank_3d(self, title: str = "Untitled_TensorSheet") -> None:
        self.meta = WorkbookMeta(title=title, createdAt=utc_now_iso(), maxDim=3)
        self.axes = [
            AxisDef(id="d1", name="X (Col)"),
            AxisDef(id="d2", name="Y (Row)"),
            AxisDef(id="d3", name="Z (Sheet)"),
        ]
        self.cells = {}
        self.styles = {}
        self.charts = {}
        self.macros = {}
        self.explicit_extents = {}
        self.frozen_panes = {}
        self.min_dim = 3
        self.min_z_count = DEFAULT_Z_COUNT
        self.current_file_path = None
        self._undo_stack = []
        self._redo_stack = []

    def ensure_axes(self, n: int) -> None:
        while len(self.axes) < n:
            idx = len(self.axes) + 1
            self.axes.append(AxisDef(id=f"d{idx}", name=f"D{idx}"))

    def get_max_dim(self) -> int:
        m = self.min_dim
        for cell in self.cells.values():
            if len(cell.pos) > m:
                m = len(cell.pos)
        for dim_idx in self.explicit_extents:
            if dim_idx + 1 > m:
                m = dim_idx + 1
        self.ensure_axes(m)
        self.meta.maxDim = m
        return m

    def get_dim_extent(self, dim_idx: int) -> int:
        max_v = 1
        if dim_idx == 0:
            max_v = DEFAULT_GRID_X
        elif dim_idx == 1:
            max_v = DEFAULT_GRID_Y
        elif dim_idx == 2:
            max_v = self.min_z_count

        if dim_idx in self.explicit_extents:
            max_v = max(max_v, self.explicit_extents[dim_idx])

        for cell in self.cells.values():
            if not cell_has_data(cell):
                continue
            v = cell.pos[dim_idx] if dim_idx < len(cell.pos) else 1
            if v > max_v:
                max_v = v
        return max_v

    def _sheet_labels(self) -> list[Any] | None:
        if len(self.axes) > 2 and self.axes[2].coords:
            return list(self.axes[2].coords)
        return None

    def get_cell(self, pos: list[int]) -> CellData | None:
        return self.cells.get(canonical_key(pos))

    def get_numeric_or_scalar_value(self, pos: list[int]) -> Any:
        cell = self.get_cell(pos)
        if not cell_has_data(cell):
            return None
        assert cell is not None
        if is_formula_kind(cell.kind):
            if cell.cachedType == "scalar":
                return cell.cachedValue
            return None
        return cell.cachedValue if cell.cachedValue is not None else cell.raw

    def clear_spilled_from(self, owner_key: str) -> list[str]:
        removed: list[str] = []
        for k in list(self.cells.keys()):
            cell = self.cells[k]
            if cell.spilledFrom == owner_key:
                if cell.style:
                    self.cells[k] = CellData(
                        pos=cell.pos,
                        kind="value",
                        raw=None,
                        cachedValue=None,
                        style=cell.style,
                    )
                else:
                    del self.cells[k]
                    removed.append(k)
        return removed

    def register_style(self, style: CellStyle | None) -> str | None:
        if style is None or style.is_empty():
            return None
        key = _style_hash(style)
        self.styles[key] = style
        return key

    def gc_unused_styles(self) -> None:
        used = {cell.style for cell in self.cells.values() if cell.style}
        self.styles = {k: v for k, v in self.styles.items() if k in used}

    def set_freeze_pane(
        self,
        rows: int,
        cols: int,
        context_z: int,
        context_drawer: list[int] | None = None,
    ) -> dict[str, FreezePane]:
        r = max(0, min(50, int(rows)))
        c = max(0, min(50, int(cols)))
        skey = canonical_scope_key(context_z, context_drawer)
        if r == 0 and c == 0:
            self.frozen_panes.pop(skey, None)
        else:
            self.frozen_panes[skey] = FreezePane(rows=r, cols=c)
        return dict(self.frozen_panes)

    def _capture_meta(self) -> dict[str, Any]:
        return {
            "axes": [a.model_copy(deep=True) for a in self.axes],
            "min_dim": self.min_dim,
            "min_z_count": self.min_z_count,
            "explicit_extents": dict(self.explicit_extents),
            "frozen_panes": {k: v.model_copy(deep=True) for k, v in self.frozen_panes.items()},
        }

    def _apply_meta(self, snap: dict[str, Any]) -> None:
        self.axes = [a.model_copy(deep=True) for a in snap["axes"]]
        self.min_dim = int(snap["min_dim"])
        self.min_z_count = int(snap["min_z_count"])
        self.explicit_extents = dict(snap["explicit_extents"])
        self.frozen_panes = {k: v.model_copy(deep=True) for k, v in snap["frozen_panes"].items()}
        self.get_max_dim()

    def begin_history_snapshot(self) -> dict[str, Any]:
        return {
            "cells": dict(self.cells),
            "styles": dict(self.styles),
            "chart_dirty": {cid: ch.dirty for cid, ch in self.charts.items()},
            "meta": self._capture_meta(),
        }

    def commit_history_snapshot(self, label: str, snap: dict[str, Any]) -> bool:
        before_cells: dict[str, CellData] = snap["cells"]
        cells_before: dict[str, CellData | None] = {}
        cells_after: dict[str, CellData | None] = {}
        for k in before_cells.keys() | self.cells.keys():
            b = before_cells.get(k)
            a = self.cells.get(k)
            if b is not a:
                cells_before[k] = b
                cells_after[k] = a

        before_styles: dict[str, CellStyle] = snap["styles"]
        styles_changed = before_styles != self.styles
        styles_before = before_styles if styles_changed else None
        styles_after = dict(self.styles) if styles_changed else None

        before_chart_dirty: dict[str, bool] = snap["chart_dirty"]
        chart_dirty_before: dict[str, bool] = {}
        chart_dirty_after: dict[str, bool] = {}
        for cid, ch in self.charts.items():
            if cid in before_chart_dirty and before_chart_dirty[cid] != ch.dirty:
                chart_dirty_before[cid] = before_chart_dirty[cid]
                chart_dirty_after[cid] = ch.dirty

        meta_before_raw: dict[str, Any] = snap["meta"]
        meta_after_raw = self._capture_meta()
        meta_changed = meta_before_raw != meta_after_raw
        meta_before = meta_before_raw if meta_changed else None
        meta_after = meta_after_raw if meta_changed else None

        if not (cells_before or styles_changed or chart_dirty_before or meta_changed):
            return False

        entry = HistoryEntry(
            label=label,
            cells_before=cells_before,
            cells_after=cells_after,
            styles_before=styles_before,
            styles_after=styles_after,
            chart_dirty_before=chart_dirty_before,
            chart_dirty_after=chart_dirty_after,
            meta_before=meta_before,
            meta_after=meta_after,
        )
        self._undo_stack.append(entry)
        if len(self._undo_stack) > MAX_HISTORY:
            del self._undo_stack[0 : len(self._undo_stack) - MAX_HISTORY]
        self._redo_stack.clear()
        return True

    def undo(self) -> str | None:
        if not self._undo_stack:
            return None
        entry = self._undo_stack.pop()
        for k, cell in entry.cells_before.items():
            if cell is None:
                self.cells.pop(k, None)
            else:
                self.cells[k] = cell
        if entry.styles_before is not None:
            self.styles = dict(entry.styles_before)
        for cid, was_dirty in entry.chart_dirty_before.items():
            if cid in self.charts:
                self.charts[cid].dirty = was_dirty
        if entry.meta_before is not None:
            self._apply_meta(entry.meta_before)
        self.gc_unused_styles()
        self.get_max_dim()
        self._redo_stack.append(entry)
        return entry.label

    def redo(self) -> str | None:
        if not self._redo_stack:
            return None
        entry = self._redo_stack.pop()
        for k, cell in entry.cells_after.items():
            if cell is None:
                self.cells.pop(k, None)
            else:
                self.cells[k] = cell
        if entry.styles_after is not None:
            self.styles = dict(entry.styles_after)
        for cid, is_dirty in entry.chart_dirty_after.items():
            if cid in self.charts:
                self.charts[cid].dirty = is_dirty
        if entry.meta_after is not None:
            self._apply_meta(entry.meta_after)
        self.gc_unused_styles()
        self.get_max_dim()
        self._undo_stack.append(entry)
        return entry.label

    def history_state(self) -> dict[str, Any]:
        return {
            "canUndo": len(self._undo_stack) > 0,
            "canRedo": len(self._redo_stack) > 0,
            "undoLabel": self._undo_stack[-1].label if self._undo_stack else None,
            "redoLabel": self._redo_stack[-1].label if self._redo_stack else None,
        }

    def apply_style_ops(
        self,
        positions: list[list[int]],
        patch: dict[str, Any] | None = None,
        clear: bool = False,
    ) -> tuple[list[CellData], list[str]]:
        """Apply or clear formatting on positions without disturbing cell data."""
        updated: list[CellData] = []
        deleted: list[str] = []

        for pos in positions:
            cpos = canonical_pos(pos)
            key = canonical_key(cpos)
            existing = self.cells.get(key)

            if clear:
                if existing is None:
                    continue
                if cell_has_data(existing):
                    cleared_cell = existing.model_copy(update={"style": None})
                    self.cells[key] = cleared_cell
                    updated.append(cleared_cell)
                else:
                    del self.cells[key]
                    deleted.append(key)
                continue

            base_style = self.styles.get(existing.style) if (existing and existing.style) else None
            merged = _merge_style(base_style, patch or {})
            style_key = self.register_style(merged)

            if existing is None:
                if style_key is not None:
                    cell = CellData(pos=cpos, kind="value", raw=None, cachedValue=None, style=style_key)
                    self.cells[key] = cell
                    updated.append(cell)
            else:
                if style_key is None and not cell_has_data(existing):
                    del self.cells[key]
                    deleted.append(key)
                else:
                    updated_cell = existing.model_copy(update={"style": style_key})
                    self.cells[key] = updated_cell
                    updated.append(updated_cell)

        self.gc_unused_styles()
        return updated, deleted

    def set_cell_op(self, op: CellWriteOp) -> tuple[list[CellData], list[str], list[list[int]]]:
        """Apply a single cell write/delete op, preserving cell style on clear."""
        cpos = canonical_pos(op.pos)
        key = canonical_key(cpos)
        updated: list[CellData] = []
        deleted: list[str] = []
        changed_positions: list[list[int]] = []

        if len(cpos) > self.min_dim:
            self.min_dim = len(cpos)
            self.ensure_axes(self.min_dim)
        if len(op.pos) > self.min_dim:
            self.min_dim = len(op.pos)
            self.ensure_axes(self.min_dim)

        existing = self.cells.get(key)
        preserved_style = existing.style if existing else None

        raw = op.raw
        if raw is None or (isinstance(raw, str) and raw.strip() == ""):
            if existing is not None:
                had_data = cell_has_data(existing)
                if is_formula_kind(existing.kind):
                    deleted.extend(self.clear_spilled_from(key))
                if preserved_style:
                    cleared = CellData(
                        pos=cpos,
                        kind="value",
                        raw=None,
                        cachedValue=None,
                        style=preserved_style,
                    )
                    self.cells[key] = cleared
                    updated.append(cleared)
                else:
                    del self.cells[key]
                    deleted.append(key)
                if had_data:
                    changed_positions.append(cpos)
            return updated, deleted, changed_positions

        is_py = op.kind == "py_formula" or (op.kind is None and is_py_formula_raw(raw))
        is_excel = not is_py and (
            op.kind == "excel_formula" or (op.kind is None and is_excel_formula_raw(raw))
        )

        if is_py or is_excel:
            if is_py:
                code = strip_py_prefix(str(raw)) if isinstance(raw, str) else str(raw)
                formula_kind = "py_formula"
                spill = op.spill if op.spill is not None else (existing.spill if existing else False)
                ref_source_code = code
            else:
                code = str(raw).strip()
                if not code.startswith("="):
                    code = f"={code}"
                formula_kind = "excel_formula"
                spill = False
                try:
                    ref_source_code = excel_to_python(code, sheet_labels=self._sheet_labels())
                except ValueError:
                    ref_source_code = ""
            cell = CellData(
                pos=cpos,
                kind=formula_kind,
                raw=code,
                cachedValue=existing.cachedValue if existing else None,
                cachedType=existing.cachedType if existing else None,
                cachedPreview=existing.cachedPreview if existing else None,
                spill=spill,
                spilledFrom=None,
                refs=existing.refs if existing else [],
                dirty=True,
                lastError=None,
                style=preserved_style,
            )
            from ts_core.dag import extract_static_refs

            static_refs = extract_static_refs(ref_source_code, cpos[2], cpos[3:])
            if static_refs:
                cell.refs = static_refs
            self.cells[key] = cell
            updated.append(cell)
            changed_positions.append(cpos)
        else:
            if existing and is_formula_kind(existing.kind):
                deleted.extend(self.clear_spilled_from(key))
            val, _ = coerce_value(raw)
            cell = CellData(
                pos=cpos,
                kind="value",
                raw=val,
                cachedValue=val,
                cachedType="scalar",
                cachedPreview=None,
                spill=False,
                spilledFrom=None,
                refs=[],
                dirty=False,
                lastError=None,
                style=preserved_style,
            )
            self.cells[key] = cell
            updated.append(cell)
            changed_positions.append(cpos)

        self.get_max_dim()
        return updated, deleted, changed_positions

    def shift_grid(
        self,
        axis: str,
        index: int,
        count: int,
        context_z: int,
        context_drawer: list[int],
    ) -> int:
        """Insert (count > 0) or delete (count < 0) rows or columns on the active sheet only."""
        if axis not in ("row", "col"):
            raise ValueError(f"Invalid axis: {axis!r}")
        if index < 1:
            raise ValueError(f"Index must be >= 1, got {index}")
        if count == 0:
            return 0

        dim = 0 if axis == "col" else 1
        target_scope = canonical_scope([context_z, *context_drawer])
        from ts_core.dag import extract_static_refs

        new_cells: dict[str, CellData] = {}
        key_remap: dict[str, str] = {}
        affected = 0

        for old_key, cell in list(self.cells.items()):
            if canonical_scope(cell.pos[2:]) != target_scope:
                new_cells[old_key] = cell
                continue

            coord = cell.pos[dim]
            if count > 0:
                if coord >= index:
                    new_pos = list(cell.pos)
                    new_pos[dim] = coord + count
                    new_pos = canonical_pos(new_pos)
                    nk = canonical_key(new_pos)
                    key_remap[old_key] = nk
                    cell = cell.model_copy(update={"pos": new_pos})
                    affected += 1
                new_cells[canonical_key(cell.pos)] = cell
            else:
                del_end = index + abs(count)
                if index <= coord < del_end:
                    affected += 1
                    continue
                if coord >= del_end:
                    new_pos = list(cell.pos)
                    new_pos[dim] = max(1, coord + count)
                    new_pos = canonical_pos(new_pos)
                    nk = canonical_key(new_pos)
                    key_remap[old_key] = nk
                    cell = cell.model_copy(update={"pos": new_pos})
                    affected += 1
                new_cells[canonical_key(cell.pos)] = cell

        # Update spilledFrom references and shift Python formula r("...") references on the active sheet
        final_cells: dict[str, CellData] = {}
        for k, cell in new_cells.items():
            if canonical_scope(cell.pos[2:]) == target_scope:
                if cell.spilledFrom and cell.spilledFrom in key_remap:
                    cell = cell.model_copy(update={"spilledFrom": key_remap[cell.spilledFrom]})
                if cell.kind == "py_formula" and isinstance(cell.raw, str):
                    shifted_code = shift_formula_refs(cell.raw, axis, index, count, context_z)
                    if shifted_code != cell.raw:
                        refs = extract_static_refs(shifted_code, context_z, context_drawer)
                        cell = cell.model_copy(update={"raw": shifted_code, "refs": refs, "dirty": True})
                    else:
                        cell = cell.model_copy(update={"dirty": True})
                elif cell.kind == "excel_formula" and isinstance(cell.raw, str):
                    sheet_labels = self._sheet_labels()
                    shifted_xl = shift_excel_formula_refs(
                        cell.raw, axis, index, count, context_z, sheet_labels=sheet_labels
                    )
                    if shifted_xl != cell.raw:
                        try:
                            py_equiv = excel_to_python(shifted_xl, sheet_labels=sheet_labels)
                            refs = extract_static_refs(py_equiv, context_z, context_drawer)
                        except ValueError:
                            refs = []
                        cell = cell.model_copy(update={"raw": shifted_xl, "refs": refs, "dirty": True})
                    else:
                        cell = cell.model_copy(update={"dirty": True})
            final_cells[k] = cell

        self.cells = final_cells
        self.gc_unused_styles()
        return affected

    def sort_sheet(
        self,
        col: int,
        ascending: bool,
        has_header: bool,
        context_z: int,
        context_drawer: list[int],
    ) -> int:
        """Physically sort populated rows on the active sheet (Excel-style, blanks always at bottom)."""
        if col < 1:
            raise ValueError(f"Column must be >= 1, got {col}")
        target_scope = canonical_scope([context_z, *context_drawer])
        start_row = 2 if has_header else 1

        sheet_rows: dict[int, list[CellData]] = {}
        other_cells: dict[str, CellData] = {}
        header_cells: list[CellData] = []
        max_row = 0

        for k, cell in self.cells.items():
            if canonical_scope(cell.pos[2:]) != target_scope:
                other_cells[k] = cell
                continue
            y = cell.pos[1]
            if y < start_row:
                header_cells.append(cell)
                continue
            if cell_has_data(cell) and y > max_row:
                max_row = y
            sheet_rows.setdefault(y, []).append(cell)

        if max_row < start_row:
            return 0

        def _row_sort_val(row_cells: list[CellData]) -> tuple[bool, int, Any]:
            target_cell = next((c for c in row_cells if c.pos[0] == col), None)
            if target_cell is None or not cell_has_data(target_cell):
                return (True, 2, "")
            if is_formula_kind(target_cell.kind):
                val = target_cell.cachedValue
            else:
                val = target_cell.cachedValue if target_cell.cachedValue is not None else target_cell.raw
            if val is None or (isinstance(val, str) and val.strip() == ""):
                return (True, 2, "")
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                return (False, 0, float(val))
            return (False, 1, str(val).casefold())

        non_blank: list[tuple[int, Any, list[CellData]]] = []
        blank_rows: list[list[CellData]] = []

        for y in range(start_row, max_row + 1):
            row_cells = sheet_rows.get(y, [])
            is_blank, type_rank, key_val = _row_sort_val(row_cells)
            if is_blank:
                blank_rows.append(row_cells)
            else:
                non_blank.append((type_rank, key_val, row_cells))

        num_rows = [r for r in non_blank if r[0] == 0]
        str_rows = [r for r in non_blank if r[0] == 1]
        num_rows.sort(key=lambda item: item[1], reverse=not ascending)
        str_rows.sort(key=lambda item: item[1], reverse=not ascending)
        ordered = [r[2] for r in (num_rows + str_rows if ascending else str_rows + num_rows)] + blank_rows

        final_cells = dict(other_cells)
        for c in header_cells:
            final_cells[canonical_key(c.pos)] = c

        # Preserve any sparse rows strictly below max_row (style-only cells)
        for y, row_cells in sheet_rows.items():
            if y > max_row:
                for c in row_cells:
                    final_cells[canonical_key(c.pos)] = c

        for idx, row_cells in enumerate(ordered):
            new_y = start_row + idx
            for c in row_cells:
                new_pos = list(c.pos)
                new_pos[1] = new_y
                new_pos = canonical_pos(new_pos)
                updated = c.model_copy(
                    update={
                        "pos": new_pos,
                        "dirty": True if is_formula_kind(c.kind) else c.dirty,
                    }
                )
                final_cells[canonical_key(new_pos)] = updated

        self.cells = final_cells
        self.gc_unused_styles()
        return len(ordered)

    def to_state(self, include_runtime_path: bool = True) -> WorkbookState:
        self.gc_unused_styles()
        max_dim = self.get_max_dim()
        runtime_history = self.history_state() if include_runtime_path else {}
        return WorkbookState(
            schemaVersion="2.0",
            meta=self.meta.model_copy(update={"maxDim": max_dim}),
            axes=self.axes[:max_dim],
            explicitExtents={str(k): v for k, v in self.explicit_extents.items()},
            minZCount=self.min_z_count,
            frozenPanes={k: v.model_copy(deep=True) for k, v in self.frozen_panes.items()},
            styles=dict(self.styles),
            cells=list(self.cells.values()),
            charts=list(self.charts.values()),
            macros=list(self.macros.values()),
            currentFilePath=self.current_file_path if include_runtime_path else None,
            **runtime_history,
        )

    def load_from_dict(self, data: dict[str, Any], file_path: str | None = None) -> None:
        """Load .tbook.json v1.0, v2.0 (with styles), or legacy V2 HTML prototype JSON."""
        schema_ver = str(data.get("schemaVersion", "1.0"))
        self.reset_blank_3d()
        self.current_file_path = file_path

        if "meta" in data and isinstance(data["meta"], dict):
            meta_dict = data["meta"]
            self.meta = WorkbookMeta(
                title=meta_dict.get("title", "Loaded_Workbook"),
                createdAt=meta_dict.get("createdAt", utc_now_iso()),
                maxDim=max(3, int(meta_dict.get("maxDim", 3))),
            )
            self.min_dim = max(3, self.meta.maxDim)

        axes_raw = data.get("axes")
        if isinstance(axes_raw, list) and axes_raw:
            parsed_axes: list[AxisDef] = []
            for i, a in enumerate(axes_raw):
                if isinstance(a, dict):
                    parsed_axes.append(
                        AxisDef(
                            id=str(a.get("id", f"d{i + 1}")),
                            name=str(a.get("name", f"D{i + 1}")),
                            unit=str(a.get("unit", "")),
                            coords=list(a.get("coords", [])),
                        )
                    )
            self.axes = parsed_axes
            self.min_dim = max(self.min_dim, len(self.axes))

        if isinstance(data.get("minZCount"), int):
            self.min_z_count = max(1, data["minZCount"])

        ext_raw = data.get("explicitExtents")
        if isinstance(ext_raw, dict):
            for k, v in ext_raw.items():
                try:
                    self.explicit_extents[int(k)] = max(1, int(v))
                except (ValueError, TypeError):
                    pass

        frozen_raw = data.get("frozenPanes")
        if isinstance(frozen_raw, dict):
            for fk, fv in frozen_raw.items():
                if isinstance(fv, dict):
                    try:
                        fp = FreezePane.model_validate(fv)
                        if fp.rows > 0 or fp.cols > 0:
                            self.frozen_panes[str(fk)] = fp
                    except Exception:
                        pass

        styles_raw = data.get("styles")
        if isinstance(styles_raw, dict):
            for sk, sv in styles_raw.items():
                if isinstance(sv, dict):
                    self.styles[str(sk)] = CellStyle.model_validate(sv)

        cells_raw = data.get("cells", [])
        if isinstance(cells_raw, list):
            for item in cells_raw:
                if not isinstance(item, dict) or not isinstance(item.get("pos"), list):
                    continue
                pos = canonical_pos(item["pos"])
                key = canonical_key(pos)
                if len(item["pos"]) > self.min_dim:
                    self.min_dim = len(item["pos"])
                style_ref = item.get("style")
                if isinstance(style_ref, dict):
                    style_ref = self.register_style(CellStyle.model_validate(style_ref))
                if schema_ver == "2" or ("val" in item and "raw" not in item):
                    val, _ = coerce_value(item.get("val"))
                    self.cells[key] = CellData(
                        pos=pos,
                        kind="value",
                        raw=val,
                        cachedValue=val,
                        cachedType="scalar",
                        dirty=False,
                        style=style_ref if isinstance(style_ref, str) else None,
                    )
                else:
                    raw_val = item.get("raw")
                    kind = item.get("kind", "value")
                    if is_formula_kind(kind):
                        cell = CellData.model_validate({**item, "pos": pos, "style": style_ref})
                        if not cell.refs and isinstance(cell.raw, str):
                            from ts_core.dag import extract_static_refs

                            if kind == "excel_formula":
                                try:
                                    py_equiv = excel_to_python(cell.raw, sheet_labels=self._sheet_labels())
                                except ValueError:
                                    py_equiv = ""
                                cell.refs = extract_static_refs(py_equiv, pos[2], pos[3:])
                            else:
                                cell.refs = extract_static_refs(cell.raw, pos[2], pos[3:])
                        self.cells[key] = cell
                    else:
                        val, _ = coerce_value(raw_val)
                        cached = item.get("cachedValue", val)
                        self.cells[key] = CellData(
                            pos=pos,
                            kind="value",
                            raw=val,
                            cachedValue=cached,
                            cachedType=item.get("cachedType", "scalar") if val is not None else None,
                            dirty=bool(item.get("dirty", False)),
                            style=style_ref if isinstance(style_ref, str) else None,
                        )

        charts_raw = data.get("charts", [])
        if isinstance(charts_raw, list):
            for ch in charts_raw:
                if isinstance(ch, dict) and ch.get("id"):
                    chart = ChartData.model_validate(ch)
                    if not chart.refs and chart.code:
                        from ts_core.dag import extract_static_refs

                        chart.refs = extract_static_refs(
                            chart.code, chart.contextSheetZ, chart.contextDrawer
                        )
                    self.charts[chart.id] = chart

        macros_raw = data.get("macros", [])
        if isinstance(macros_raw, list):
            for m in macros_raw:
                if isinstance(m, dict) and m.get("id"):
                    macro = MacroData.model_validate(m)
                    self.macros[macro.id] = macro

        self.gc_unused_styles()
        self.ensure_axes(self.get_max_dim())

    def snapshot_for_worker(self) -> dict[str, Any]:
        """Serialize compact read-only snapshot for multiprocessing worker."""
        max_dim = self.get_max_dim()
        cells_values: dict[str, Any] = {}
        for k, cell in self.cells.items():
            if not cell_has_data(cell):
                continue
            if is_formula_kind(cell.kind):
                if cell.cachedType == "scalar" and cell.cachedValue is not None:
                    cells_values[k] = cell.cachedValue
            else:
                cells_values[k] = cell.cachedValue if cell.cachedValue is not None else cell.raw
        return {
            "cells_values": cells_values,
            "axes": [a.model_dump() for a in self.axes[:max_dim]],
            "max_dim": max_dim,
            "min_z_count": self.min_z_count,
            "explicit_extents": dict(self.explicit_extents),
        }
