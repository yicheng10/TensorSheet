"""r() range bridge and WorkbookAPI (`book` SDK) for the isolated Python worker."""

from __future__ import annotations

import math
import re
from typing import Any

import numpy as np
import pandas as pd

A1_RE = re.compile(r"^\$?([A-Za-z]+)\$?(\d+)$")


def _col_to_index(col: str) -> int:
    result = 0
    for ch in col.upper():
        result = result * 26 + (ord(ch) - ord("A") + 1)
    return result


def _index_to_col(idx: int) -> str:
    chars: list[str] = []
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        chars.append(chr(ord("A") + rem))
    return "".join(reversed(chars))


def _parse_a1(cell_str: str) -> tuple[int, int]:
    m = A1_RE.match(cell_str.strip())
    if not m:
        raise ValueError(f"Invalid cell address: {cell_str!r}")
    return _col_to_index(m.group(1)), int(m.group(2))


def _parse_range(ref: str) -> tuple[int, int, int, int, int | None]:
    raw = ref.strip()
    sheet_z: int | None = None
    if "#" in raw:
        raw, z_part = raw.split("#", 1)
        sheet_z = int(z_part.strip())
    if ":" in raw:
        left, right = raw.split(":", 1)
        x1, y1 = _parse_a1(left)
        x2, y2 = _parse_a1(right)
        if x1 > x2:
            x1, x2 = x2, x1
        if y1 > y2:
            y1, y2 = y2, y1
        return x1, y1, x2, y2, sheet_z
    x, y = _parse_a1(raw)
    return x, y, x, y, sheet_z


def _format_range(x1: int, y1: int, x2: int, y2: int) -> str:
    if x1 == x2 and y1 == y2:
        return f"{_index_to_col(x1)}{y1}"
    return f"{_index_to_col(x1)}{y1}:{_index_to_col(x2)}{y2}"


def _canonical_pos(pos: list[int]) -> list[int]:
    clean = [max(1, int(round(v))) for v in pos]
    while len(clean) < 3:
        clean.append(1)
    while len(clean) > 3 and clean[-1] == 1:
        clean.pop()
    return clean


def _canonical_key(pos: list[int]) -> str:
    return ",".join(str(v) for v in _canonical_pos(pos))


def _canonical_scope(scope: list[int]) -> list[int]:
    clean = [max(1, int(round(v))) for v in scope]
    if not clean:
        return [1]
    while len(clean) > 1 and clean[-1] == 1:
        clean.pop()
    return clean


def _parse_outer_dim_key(key: str) -> int | None:
    s = key.strip().lower()
    if s.startswith("d") and s[1:].isdigit():
        num = int(s[1:])
        if num >= 1:
            return num - 1
    return None


def _resolve_scope(
    context_z: int,
    context_drawer: list[int],
    sheet_z_from_ref: int | None,
    z: int | None,
    outer: dict[str, int] | list[int] | tuple[int, ...] | None,
    outer_kwargs: dict[str, Any],
) -> tuple[int, list[int]]:
    eff_z = z if z is not None else (sheet_z_from_ref if sheet_z_from_ref is not None else context_z)
    eff_outer = [max(1, int(v)) for v in context_drawer]

    if isinstance(outer, dict):
        for k, v in outer.items():
            idx = _parse_outer_dim_key(str(k))
            if idx is not None and idx >= 3:
                o_idx = idx - 3
                while len(eff_outer) <= o_idx:
                    eff_outer.append(1)
                eff_outer[o_idx] = max(1, int(v))
    elif isinstance(outer, (list, tuple)):
        eff_outer = [max(1, int(v)) for v in outer]

    for k, v in outer_kwargs.items():
        idx = _parse_outer_dim_key(k)
        if idx is None:
            raise TypeError(f"Unexpected keyword argument: {k!r}")
        if idx == 2:
            eff_z = max(1, int(v))
        elif idx >= 3:
            o_idx = idx - 3
            while len(eff_outer) <= o_idx:
                eff_outer.append(1)
            eff_outer[o_idx] = max(1, int(v))

    scope = _canonical_scope([max(1, int(eff_z)), *eff_outer])
    return scope[0], scope[1:]


class ReferenceTracker:
    def __init__(self) -> None:
        self._seen: set[tuple[tuple[int, ...], str]] = set()
        self.refs: list[dict[str, Any]] = []

    def record(self, scope: list[int], range_str: str) -> None:
        cs = _canonical_scope(scope)
        sig = (tuple(cs), range_str)
        if sig not in self._seen:
            self._seen.add(sig)
            self.refs.append({"scope": cs, "range": range_str})


def _convert_cell(val: Any, dtype: type) -> Any:
    if val is None or (isinstance(val, str) and val.strip() == ""):
        if dtype in (float, np.float64, np.float32):
            return np.nan
        return None
    if dtype is object or dtype is str:
        return val if dtype is object else str(val)
    if dtype in (float, np.float64, np.float32):
        try:
            f = float(val)
            return f if math.isfinite(f) else np.nan
        except (ValueError, TypeError):
            return np.nan
    try:
        return dtype(val)
    except (ValueError, TypeError):
        return np.nan


def make_r_func(
    snapshot: dict[str, Any],
    context_z: int,
    context_drawer: list[int],
    tracker: ReferenceTracker,
):
    cells_values: dict[str, Any] = snapshot.get("cells_values", {})

    def r(
        ref: str,
        *,
        headers: bool = False,
        flat: bool = False,
        dropna: bool = False,
        dtype: type = float,
        z: int | None = None,
        outer: dict[str, int] | list[int] | None = None,
        **outer_kwargs: Any,
    ) -> Any:
        x1, y1, x2, y2, sheet_z = _parse_range(ref)
        eff_z, eff_outer = _resolve_scope(context_z, context_drawer, sheet_z, z, outer, outer_kwargs)
        rng_str = _format_range(x1, y1, x2, y2)
        tracker.record([eff_z, *eff_outer], rng_str)

        if x1 == x2 and y1 == y2 and not headers and not flat:
            key = _canonical_key([x1, y1, eff_z, *eff_outer])
            raw = cells_values.get(key)
            return _convert_cell(raw, dtype)

        rows: list[list[Any]] = []
        raw_dtype = object if headers else dtype
        for y in range(y1, y2 + 1):
            row_vals: list[Any] = []
            for x in range(x1, x2 + 1):
                key = _canonical_key([x, y, eff_z, *eff_outer])
                val = cells_values.get(key)
                row_vals.append(_convert_cell(val, raw_dtype))
            rows.append(row_vals)

        if headers:
            if len(rows) == 0:
                return pd.DataFrame()
            raw_headers = rows[0]
            cols = [
                str(h) if h is not None and not (isinstance(h, float) and math.isnan(h)) else _index_to_col(x1 + i)
                for i, h in enumerate(raw_headers)
            ]
            df = pd.DataFrame(rows[1:], columns=cols)
            for col in df.columns:
                if dtype in (float, np.float64, np.float32):
                    converted = pd.to_numeric(df[col], errors="coerce")
                    if converted.notna().any() or df[col].isna().all():
                        df[col] = converted
            if dropna:
                df = df.dropna().reset_index(drop=True)
            return df

        if flat:
            arr = np.array(rows, dtype=dtype if dtype != str else object).ravel()
            if dtype in (float, np.float64, np.float32):
                arr = arr.astype(float)
                arr = arr[~np.isnan(arr)]
            elif dropna:
                arr = np.array([v for v in arr if v is not None], dtype=object)
            return arr

        return np.array(rows, dtype=dtype)

    return r


class WorkbookAPI:
    """`book` SDK exposed to Python macros inside the isolated worker."""

    def __init__(
        self,
        snapshot: dict[str, Any],
        context_z: int,
        context_drawer: list[int],
        selection: dict[str, Any] | None,
        log_fn,
    ) -> None:
        self._cells: dict[str, Any] = dict(snapshot.get("cells_values", {}))
        self._axes: list[dict[str, Any]] = [dict(a) for a in snapshot.get("axes", [])]
        self._max_dim: int = int(snapshot.get("max_dim", 3))
        self._min_z_count: int = int(snapshot.get("min_z_count", 3))
        self._explicit_extents: dict[int, int] = dict(snapshot.get("explicit_extents", {}))
        self._context_z = context_z
        self._context_drawer = list(context_drawer)
        self._selection = selection
        self._log_fn = log_fn

        self.cell_deltas: dict[str, dict[str, Any]] = {}
        self.axis_deltas: dict[int, str] = {}

    def _to_json_scalar(self, val: Any) -> Any:
        if val is None:
            return None
        if isinstance(val, (np.floating, float)):
            f = float(val)
            return None if (math.isnan(f) or math.isinf(f)) else f
        if isinstance(val, (np.integer, int)):
            return int(val)
        if isinstance(val, (np.bool_, bool)):
            return bool(val)
        if isinstance(val, str):
            return val
        return str(val)

    def _get_extent(self, dim_idx: int) -> int:
        max_v = 6 if dim_idx in (0, 1) else (self._min_z_count if dim_idx == 2 else 1)
        if dim_idx in self._explicit_extents:
            max_v = max(max_v, self._explicit_extents[dim_idx])
        for k in self._cells:
            parts = k.split(",")
            if dim_idx < len(parts):
                v = int(parts[dim_idx])
                if v > max_v:
                    max_v = v
        return max_v

    def get_cell(self, pos: list[int]) -> Any:
        return self._cells.get(_canonical_key(pos))

    def set_cell(self, pos: list[int], val: Any) -> None:
        cpos = _canonical_pos(pos)
        key = _canonical_key(cpos)
        jval = self._to_json_scalar(val)
        if jval is None or (isinstance(jval, str) and jval.strip() == ""):
            self._cells.pop(key, None)
            self.cell_deltas[key] = {"pos": cpos, "raw": None}
        else:
            self._cells[key] = jval
            self.cell_deltas[key] = {"pos": cpos, "raw": jval}
        if len(pos) > self._max_dim:
            self._max_dim = len(pos)

    def get_range(
        self,
        ref: str,
        z: int | None = None,
        outer: dict[str, int] | list[int] | None = None,
        headers: bool = False,
        **outer_kwargs: Any,
    ) -> np.ndarray | pd.DataFrame:
        tracker = ReferenceTracker()
        snap = {"cells_values": self._cells}
        r_fn = make_r_func(snap, self._context_z, self._context_drawer, tracker)
        res = r_fn(ref, headers=headers, z=z, outer=outer, **outer_kwargs)
        if isinstance(res, (np.ndarray, pd.DataFrame)):
            return res
        return np.array([[res]], dtype=float)

    def set_range(
        self,
        start_cell: str,
        data: np.ndarray | pd.DataFrame | list[Any],
        z: int | None = None,
        outer: dict[str, int] | list[int] | None = None,
        **outer_kwargs: Any,
    ) -> None:
        x0, y0 = _parse_a1(start_cell)
        eff_z, eff_outer = _resolve_scope(self._context_z, self._context_drawer, None, z, outer, outer_kwargs)

        if isinstance(data, pd.DataFrame):
            arr = data.to_numpy()
        elif isinstance(data, np.ndarray):
            arr = data
        else:
            arr = np.array(data, dtype=object)

        if arr.ndim == 0:
            self.set_cell([x0, y0, eff_z, *eff_outer], arr.item())
        elif arr.ndim == 1:
            for i, v in enumerate(arr):
                self.set_cell([x0 + i, y0, eff_z, *eff_outer], v)
        else:
            for r_idx in range(arr.shape[0]):
                for c_idx in range(arr.shape[1]):
                    self.set_cell([x0 + c_idx, y0 + r_idx, eff_z, *eff_outer], arr[r_idx, c_idx])

    def get_drawer(
        self,
        outer: dict[str, int] | list[int] | None = None,
        **outer_kwargs: Any,
    ) -> np.ndarray:
        _, eff_outer = _resolve_scope(self._context_z, self._context_drawer, None, self._context_z, outer, outer_kwargs)
        nx = self._get_extent(0)
        ny = self._get_extent(1)
        nz = self._get_extent(2)
        cube = np.full((nz, ny, nx), np.nan, dtype=float)
        for iz in range(1, nz + 1):
            for iy in range(1, ny + 1):
                for ix in range(1, nx + 1):
                    v = self._cells.get(_canonical_key([ix, iy, iz, *eff_outer]))
                    if v is not None:
                        try:
                            cube[iz - 1, iy - 1, ix - 1] = float(v)
                        except (ValueError, TypeError):
                            pass
        return cube

    def set_sheet(
        self,
        z: int,
        data: np.ndarray | pd.DataFrame | list[Any],
        outer: dict[str, int] | list[int] | None = None,
        **outer_kwargs: Any,
    ) -> None:
        self.set_range("A1", data, z=z, outer=outer, **outer_kwargs)

    def get_selection(self) -> dict[str, Any]:
        return dict(self._selection) if self._selection else {}

    def list_axes(self) -> list[dict[str, Any]]:
        return [dict(a) for a in self._axes]

    def set_axis_name(self, dim_index: int, name: str) -> None:
        idx = int(dim_index)
        if idx < 0:
            raise ValueError("dim_index must be >= 0 (0-based)")
        while len(self._axes) <= idx:
            self._axes.append({"id": f"d{len(self._axes) + 1}", "name": f"D{len(self._axes) + 1}", "unit": "", "coords": []})
        self._axes[idx]["name"] = str(name)
        self.axis_deltas[idx] = str(name)

    def log(self, *args: Any) -> None:
        self._log_fn(" ".join(str(a) for a in args) + "\n")
