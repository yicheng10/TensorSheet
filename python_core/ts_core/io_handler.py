"""Direct disk file I/O handlers for .tbook.json, CSV, NumPy .npy/.npz, and built-in presets."""

from __future__ import annotations

import csv
import io
import json
import math
from pathlib import Path
from typing import Any

import numpy as np

from ts_core.schemas import AxisDef, CellWriteOp
from ts_core.store import WorkbookStore

SAMPLES_DIR = Path(__file__).resolve().parents[2] / "samples"


def load_tbook_json_file(store: WorkbookStore, path: str | Path) -> Path:
    p = Path(path).resolve()
    with p.open("r", encoding="utf-8") as f:
        data = json.load(f)
    store.load_from_dict(data, file_path=str(p))
    return p


def save_tbook_json_file(store: WorkbookStore, path: str | Path) -> Path:
    p = Path(path).resolve()
    p.parent.mkdir(parents=True, exist_ok=True)
    if not store.meta.title or store.meta.title == "Untitled_TensorSheet":
        lname = p.name.lower()
        if lname.endswith(".tbook.json"):
            stem = p.name[:-11]
        elif lname.endswith(".tsheet"):
            stem = p.name[:-7]
        elif lname.endswith(".tbook"):
            stem = p.name[:-6]
        else:
            stem = p.stem
        if stem:
            store.meta.title = stem
    payload = store.to_state(include_runtime_path=False).model_dump(mode="json", exclude_none=True)
    with p.open("w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
    store.current_file_path = str(p)
    return p


def import_csv_bytes(
    store: WorkbookStore,
    raw_bytes: bytes,
    context_z: int = 1,
    context_drawer: list[int] | None = None,
) -> int:
    text = raw_bytes.decode("utf-8-sig", errors="replace")
    reader = csv.reader(io.StringIO(text))
    rows = [r for r in reader if any(c.strip() != "" for c in r)]
    if not rows:
        return 0

    header = [h.strip().lower() for h in rows[0]]
    outer = list(context_drawer) if context_drawer else []
    count = 0

    dim_cols: list[tuple[int, int]] = []
    val_col: int | None = None
    for idx, col_name in enumerate(header):
        if col_name.startswith("d") and col_name[1:].isdigit():
            dim_cols.append((idx, int(col_name[1:])))
        elif col_name in ("val", "value", "raw"):
            val_col = idx

    if len(dim_cols) >= 2 and val_col is not None:
        dim_cols.sort(key=lambda t: t[1])
        max_dim_num = max(d for _, d in dim_cols)
        for row in rows[1:]:
            if val_col >= len(row):
                continue
            pos = [1] * max(3, max_dim_num)
            ok = True
            for ci, dn in dim_cols:
                if ci >= len(row):
                    ok = False
                    break
                try:
                    pos[dn - 1] = max(1, int(float(row[ci].strip())))
                except ValueError:
                    ok = False
                    break
            if not ok:
                continue
            store.set_cell_op(CellWriteOp(pos=pos, raw=row[val_col].strip()))
            count += 1
        return count

    for ry, row in enumerate(rows, start=1):
        for cx, cell_str in enumerate(row, start=1):
            s = cell_str.strip()
            if s == "":
                continue
            store.set_cell_op(CellWriteOp(pos=[cx, ry, context_z, *outer], raw=s))
            count += 1
    return count


def export_csv_bytes(
    store: WorkbookStore,
    mode: str = "coo",
    context_z: int = 1,
    context_drawer: list[int] | None = None,
) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    outer = list(context_drawer) if context_drawer else []

    if mode == "sheet":
        nx = store.get_dim_extent(0)
        ny = store.get_dim_extent(1)
        for y in range(1, ny + 1):
            row_out: list[Any] = []
            for x in range(1, nx + 1):
                val = store.get_numeric_or_scalar_value([x, y, context_z, *outer])
                row_out.append("" if val is None else val)
            writer.writerow(row_out)
    else:
        max_dim = store.get_max_dim()
        header = [f"d{i + 1}" for i in range(max_dim)] + ["kind", "raw", "value"]
        writer.writerow(header)
        for cell in store.cells.values():
            if cell.raw is None and cell.kind not in ("py_formula", "excel_formula"):
                continue
            pos_padded = cell.pos + [1] * (max_dim - len(cell.pos))
            writer.writerow(pos_padded + [cell.kind, cell.raw, cell.cachedValue])

    return buf.getvalue().encode("utf-8-sig")


def _ingest_ndarray(
    store: WorkbookStore,
    arr: np.ndarray,
    context_z: int,
    context_drawer: list[int],
) -> int:
    count = 0
    if arr.ndim == 0:
        v = arr.item()
        if not (isinstance(v, float) and math.isnan(v)):
            store.set_cell_op(
                CellWriteOp(
                    pos=[1, 1, context_z, *context_drawer],
                    raw=float(v) if isinstance(v, (np.floating, float)) else v,
                )
            )
            count = 1
    elif arr.ndim == 1:
        for ix in range(arr.shape[0]):
            v = arr[ix].item()
            if isinstance(v, float) and math.isnan(v):
                continue
            store.set_cell_op(CellWriteOp(pos=[ix + 1, 1, context_z, *context_drawer], raw=v))
            count += 1
    elif arr.ndim == 2:
        ny, nx = arr.shape
        for iy in range(ny):
            for ix in range(nx):
                v = arr[iy, ix].item()
                if isinstance(v, float) and math.isnan(v):
                    continue
                store.set_cell_op(CellWriteOp(pos=[ix + 1, iy + 1, context_z, *context_drawer], raw=v))
                count += 1
    elif arr.ndim == 3:
        nz, ny, nx = arr.shape
        for iz in range(nz):
            for iy in range(ny):
                for ix in range(nx):
                    v = arr[iz, iy, ix].item()
                    if isinstance(v, float) and math.isnan(v):
                        continue
                    store.set_cell_op(CellWriteOp(pos=[ix + 1, iy + 1, iz + 1, *context_drawer], raw=v))
                    count += 1
    else:
        for idx in np.ndindex(arr.shape):
            v = arr[idx].item()
            if isinstance(v, float) and math.isnan(v):
                continue
            z = idx[-3] + 1
            y = idx[-2] + 1
            x = idx[-1] + 1
            outer = [i + 1 for i in reversed(idx[:-3])]
            store.set_cell_op(CellWriteOp(pos=[x, y, z, *outer], raw=v))
            count += 1
    return count


def import_numpy_bytes(
    store: WorkbookStore,
    raw_bytes: bytes,
    filename: str,
    context_z: int = 1,
    context_drawer: list[int] | None = None,
) -> int:
    outer = list(context_drawer) if context_drawer else []
    bio = io.BytesIO(raw_bytes)
    if filename.lower().endswith(".npz"):
        data = np.load(bio, allow_pickle=False)
        total = 0
        for i, key in enumerate(data.files):
            arr = data[key]
            if arr.ndim == 2:
                total += _ingest_ndarray(store, arr, context_z + i, outer)
            else:
                total += _ingest_ndarray(store, arr, context_z, outer)
        return total
    arr = np.load(bio, allow_pickle=False)
    return _ingest_ndarray(store, arr, context_z, outer)


def export_numpy_bytes(
    store: WorkbookStore,
    mode: str = "drawer",
    context_drawer: list[int] | None = None,
) -> bytes:
    outer = list(context_drawer) if context_drawer else []
    if mode == "drawer":
        nx = store.get_dim_extent(0)
        ny = store.get_dim_extent(1)
        nz = store.get_dim_extent(2)
        cube = np.full((nz, ny, nx), np.nan, dtype=float)
        for iz in range(1, nz + 1):
            for iy in range(1, ny + 1):
                for ix in range(1, nx + 1):
                    v = store.get_numeric_or_scalar_value([ix, iy, iz, *outer])
                    if v is not None:
                        try:
                            cube[iz - 1, iy - 1, ix - 1] = float(v)
                        except (ValueError, TypeError):
                            pass
        out = io.BytesIO()
        np.save(out, cube)
        return out.getvalue()

    max_dim = store.get_max_dim()
    extents = [store.get_dim_extent(d) for d in range(max_dim)]
    shape = tuple(reversed(extents[3:])) + (extents[2], extents[1], extents[0])
    arr = np.full(shape, np.nan, dtype=float)
    for cell in store.cells.values():
        v = store.get_numeric_or_scalar_value(cell.pos)
        if v is None:
            continue
        try:
            fv = float(v)
        except (ValueError, TypeError):
            continue
        padded = cell.pos + [1] * (max_dim - len(cell.pos))
        idx = tuple(padded[d] - 1 for d in reversed(range(3, max_dim))) + (
            padded[2] - 1,
            padded[1] - 1,
            padded[0] - 1,
        )
        arr[idx] = fv
    out = io.BytesIO()
    np.save(out, arr)
    return out.getvalue()


def open_any_file(
    store: WorkbookStore,
    path: str | Path,
    context_z: int = 1,
    context_drawer: list[int] | None = None,
) -> tuple[str, int]:
    """Open .tsheet / .tbook.json / .tbook / .json / .csv / .npy / .npz from disk."""
    p = Path(path).resolve()
    if not p.exists():
        raise FileNotFoundError(f"File not found: {p}")
    lower = p.name.lower()
    if lower.endswith(".tsheet") or lower.endswith(".json") or lower.endswith(".tbook"):
        load_tbook_json_file(store, p)
        return f"Loaded {p.name}", len(store.cells)
    raw_bytes = p.read_bytes()
    if lower.endswith(".csv"):
        n = import_csv_bytes(store, raw_bytes, context_z, context_drawer)
        return f"Imported {n} cells from {p.name}", n
    if lower.endswith(".npy") or lower.endswith(".npz"):
        n = import_numpy_bytes(store, raw_bytes, p.name, context_z, context_drawer)
        return f"Imported {n} values from {p.name}", n
    raise ValueError(f"Unsupported file format: {p.name}")


def load_preset(store: WorkbookStore, name: str) -> str:
    if name == "blank_3d":
        store.reset_blank_3d(title="Untitled_TensorSheet")
        return "Created blank 3D workbook"

    if name == "sample_3d":
        store.set_cell_op(CellWriteOp(pos=[2, 1, 3], raw=55.9))
        return "Wrote 3D sample [2, 1, 3] = 55.9"

    if name == "sample_4d":
        store.set_cell_op(CellWriteOp(pos=[2, 1, 3, 4], raw=55.9))
        return "Expanded 4D drawer row for [2, 1, 3, 4] = 55.9"

    if name == "sample_5d_wall":
        store.reset_blank_3d(title="Pressure_Temp_5D_Wall")
        store.axes = [
            AxisDef(id="d1", name="X (Col)"),
            AxisDef(id="d2", name="Y (Row)"),
            AxisDef(id="d3", name="Z (Sheet)"),
            AxisDef(id="d4", name="Pressure", unit="bar"),
            AxisDef(id="d5", name="Ambient Temp", unit="°C"),
        ]
        store.min_dim = 5
        for d4 in range(1, 4):
            for d5 in range(1, 3):
                store.set_cell_op(CellWriteOp(pos=[2, 2, 1, d4, d5], raw=round(70 + d4 * 4.5 + d5 * 3.2, 1)))
                store.set_cell_op(CellWriteOp(pos=[3, 3, 2, d4, d5], raw=round(78 + d4 * 3.1 - d5 * 2.0, 1)))
        return "Loaded 5D drawer wall (3×2)"

    if name == "sample_6d_lut":
        sample_path = SAMPLES_DIR / "turbine_6d_lut.tbook.json"
        if sample_path.exists():
            load_tbook_json_file(store, sample_path)
            store.current_file_path = None  # Don't overwrite bundled sample on Ctrl+S
            return "Loaded 6D Turbine LUT sample"
        store.reset_blank_3d(title="Turbine_6D_LUT")
        store.axes = [
            AxisDef(id="d1", name="RPM", unit="RPM"),
            AxisDef(id="d2", name="Torque", unit="Nm"),
            AxisDef(id="d3", name="Coolant", unit="°C"),
            AxisDef(id="d4", name="Pressure", unit="bar"),
            AxisDef(id="d5", name="Ambient", unit="°C"),
            AxisDef(id="d6", name="Blade Angle", unit="°"),
        ]
        store.min_dim = 6
        for d4 in range(1, 3):
            for d5 in range(1, 3):
                for d6 in range(1, 3):
                    for z in range(1, 4):
                        for y in range(1, 5):
                            for x in range(1, 5):
                                val = 68 + math.sin(x * 0.7 + d4) * 10 + math.cos(y * 0.6 + d5) * 8 + z * 2.2 + d6 * 1.5
                                store.set_cell_op(CellWriteOp(pos=[x, y, z, d4, d5, d6], raw=round(val, 1)))
        return "Loaded generated 6D LUT sample"

    if name == "sample_7d_rec":
        store.set_cell_op(CellWriteOp(pos=[2, 1, 3, 2, 1, 1, 2], raw=99.5))
        return "Expanded recursive 3rd macro layer for [2, 1, 3, 2, 1, 1, 2] = 99.5"

    raise ValueError(f"Unknown preset: {name!r}")
