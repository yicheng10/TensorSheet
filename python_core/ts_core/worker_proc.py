"""Standalone isolated Python scientific worker subprocess (JSON lines over stdin/stdout).

Eliminates multiprocessing.spawn / WinError 5 DuplicateHandle issues on Windows completely.
"""

from __future__ import annotations

import contextlib
import json
import math
import sys
import threading
import traceback
import uuid
from pathlib import Path
from typing import Any

# Ensure python_core is importable regardless of cwd
CORE_DIR = Path(__file__).resolve().parents[1]
if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))


def _json_safe_scalar(val: Any, np_mod: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, (np_mod.bool_, bool)):
        return bool(val)
    if isinstance(val, (np_mod.integer, int)):
        return int(val)
    if isinstance(val, (np_mod.floating, float)):
        f = float(val)
        return None if (math.isnan(f) or math.isinf(f)) else f
    if isinstance(val, str):
        return val
    return str(val)


def _serialize_formula_result(result: Any, np_mod: Any, pd_mod: Any) -> dict[str, Any]:
    if isinstance(result, pd_mod.DataFrame):
        shape = [int(result.shape[0]), int(result.shape[1])]
        cols = [str(c) for c in result.columns.tolist()]
        rows = [[_json_safe_scalar(v, np_mod) for v in row] for row in result.head(200).to_numpy().tolist()]
        spill_matrix = [[_json_safe_scalar(v, np_mod) for v in row] for row in result.to_numpy().tolist()]
        return {
            "cachedType": "dataframe",
            "cachedValue": f"<DataFrame {shape[0]}x{shape[1]}>",
            "cachedPreview": {"shape": shape, "columns": cols, "rows": rows},
            "spillMatrix": spill_matrix,
        }

    if isinstance(result, pd_mod.Series):
        arr = result.to_numpy()
        shape = [int(arr.shape[0])]
        rows = [[_json_safe_scalar(v, np_mod)] for v in arr[:200].tolist()]
        spill_matrix = [[_json_safe_scalar(v, np_mod)] for v in arr.tolist()]
        return {
            "cachedType": "array",
            "cachedValue": f"<Series {shape[0]}>",
            "cachedPreview": {"shape": shape, "columns": [str(result.name or "value")], "rows": rows},
            "spillMatrix": spill_matrix,
        }

    if isinstance(result, np_mod.ndarray):
        shape = [int(s) for s in result.shape]
        if result.ndim == 0:
            return {
                "cachedType": "scalar",
                "cachedValue": _json_safe_scalar(result.item(), np_mod),
                "cachedPreview": None,
                "spillMatrix": None,
            }
        if result.ndim == 1:
            rows = [[_json_safe_scalar(v, np_mod) for v in result[:200].tolist()]]
            spill_matrix = [[_json_safe_scalar(v, np_mod) for v in result.tolist()]]
            return {
                "cachedType": "array",
                "cachedValue": f"<array {shape[0]}>",
                "cachedPreview": {"shape": shape, "columns": None, "rows": rows},
                "spillMatrix": spill_matrix,
            }
        mat = result if result.ndim == 2 else result.reshape(result.shape[0], -1)
        rows = [[_json_safe_scalar(v, np_mod) for v in row] for row in mat[:200, :50].tolist()]
        spill_matrix = [[_json_safe_scalar(v, np_mod) for v in row] for row in mat.tolist()]
        shape_label = "x".join(str(s) for s in shape)
        return {
            "cachedType": "array",
            "cachedValue": f"<array {shape_label}>",
            "cachedPreview": {"shape": shape, "columns": None, "rows": rows},
            "spillMatrix": spill_matrix,
        }

    if isinstance(result, (list, tuple)):
        try:
            arr = np_mod.array(result, dtype=object)
            if arr.ndim == 1:
                rows = [[_json_safe_scalar(v, np_mod) for v in arr[:200].tolist()]]
                spill_matrix = [[_json_safe_scalar(v, np_mod) for v in arr.tolist()]]
                return {
                    "cachedType": "array",
                    "cachedValue": f"<array {arr.shape[0]}>",
                    "cachedPreview": {"shape": [int(arr.shape[0])], "columns": None, "rows": rows},
                    "spillMatrix": spill_matrix,
                }
            if arr.ndim >= 2:
                mat = arr if arr.ndim == 2 else arr.reshape(arr.shape[0], -1)
                rows = [[_json_safe_scalar(v, np_mod) for v in row] for row in mat[:200, :50].tolist()]
                spill_matrix = [[_json_safe_scalar(v, np_mod) for v in row] for row in mat.tolist()]
                shape_label = "x".join(str(s) for s in arr.shape)
                return {
                    "cachedType": "array",
                    "cachedValue": f"<array {shape_label}>",
                    "cachedPreview": {"shape": [int(s) for s in arr.shape], "columns": None, "rows": rows},
                    "spillMatrix": spill_matrix,
                }
        except Exception:
            pass

    return {
        "cachedType": "scalar",
        "cachedValue": _json_safe_scalar(result, np_mod),
        "cachedPreview": None,
        "spillMatrix": None,
    }


def main() -> None:
    raw_out = sys.stdout.buffer
    raw_in = sys.stdin.buffer
    sys.stdout = sys.stderr
    write_lock = threading.Lock()

    def send(obj: dict[str, Any]) -> None:
        data = (json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8")
        with write_lock:
            raw_out.write(data)
            raw_out.flush()

    class _StreamEmitter:
        def __init__(self, task_id: str) -> None:
            self._task_id = task_id
            self.buffer: list[str] = []

        def write(self, text: str) -> int:
            if not text:
                return 0
            self.buffer.append(text)
            send({"type": "stdout", "taskId": self._task_id, "text": text})
            return len(text)

        def flush(self) -> None:
            pass

    import numpy as np
    import pandas as pd
    import scipy as sp
    from scipy import stats
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    import seaborn as sns

    from ts_core.bridge import ReferenceTracker, WorkbookAPI, make_r_func
    from ts_core.excel_formula import EXCEL_HELPERS, excel_to_python
    from ts_core.plotter import (
        apply_cjk_font,
        exec_jupyter_style,
        execute_chart_code,
        install_seaborn_font_wrapper,
    )

    cjk_font = apply_cjk_font()
    install_seaborn_font_wrapper()

    versions = {
        "python": sys.version.split()[0],
        "numpy": np.__version__,
        "scipy": sp.__version__,
        "pandas": pd.__version__,
        "matplotlib": matplotlib.__version__,
        "seaborn": sns.__version__,
        "cjkFont": cjk_font,
    }

    while True:
        raw_line = raw_in.readline()
        if not raw_line:
            break
        s = raw_line.decode("utf-8", errors="replace").strip()
        if not s:
            continue
        try:
            task = json.loads(s)
        except json.JSONDecodeError:
            continue
        if not isinstance(task, dict) or task.get("cmd") == "shutdown":
            break

        task_id = str(task.get("taskId", uuid.uuid4().hex))
        cmd = task.get("cmd")

        if cmd == "health":
            send({"type": "result", "taskId": task_id, "ok": True, "versions": versions})
            continue

        emitter = _StreamEmitter(task_id)
        tracker = ReferenceTracker()
        formula_kind = str(task.get("formulaKind", "py_formula"))
        try:
            if cmd == "eval_cell":
                code = str(task.get("code", ""))
                snapshot = task["snapshot"]
                ctx_z = int(task.get("contextSheetZ", 1))
                ctx_drawer = list(task.get("contextDrawer", []))
                r_fn = make_r_func(snapshot, ctx_z, ctx_drawer, tracker)
                env: dict[str, Any] = {
                    "__builtins__": __builtins__,
                    "np": np,
                    "pd": pd,
                    "sp": sp,
                    "stats": stats,
                    "math": math,
                    "r": r_fn,
                }
                if formula_kind == "excel_formula":
                    axes_snap = snapshot.get("axes", [])
                    sheet_labels = axes_snap[2].get("coords", []) if len(axes_snap) > 2 and isinstance(axes_snap[2], dict) else None
                    code = excel_to_python(code, sheet_labels=sheet_labels)
                    env.update(EXCEL_HELPERS)
                with contextlib.redirect_stdout(emitter):
                    result = exec_jupyter_style(code, env)
                payload = _serialize_formula_result(result, np, pd)
                send({
                    "type": "result",
                    "taskId": task_id,
                    "ok": True,
                    **payload,
                    "refs": tracker.refs,
                    "stdout": "".join(emitter.buffer),
                    "error": None,
                })

            elif cmd == "render_chart":
                code = str(task.get("code", ""))
                snapshot = task["snapshot"]
                ctx_z = int(task.get("contextSheetZ", 1))
                ctx_drawer = list(task.get("contextDrawer", []))
                fmt = str(task.get("format", "png"))
                dpi = int(task.get("dpi", 150))
                width = task.get("width")
                height = task.get("height")
                r_fn = make_r_func(snapshot, ctx_z, ctx_drawer, tracker)
                env = {
                    "__builtins__": __builtins__,
                    "np": np,
                    "pd": pd,
                    "sp": sp,
                    "stats": stats,
                    "math": math,
                    "plt": plt,
                    "sns": sns,
                    "r": r_fn,
                    "apply_cjk_font": apply_cjk_font,
                }
                with contextlib.redirect_stdout(emitter):
                    image_data = execute_chart_code(code, env, fmt=fmt, dpi=dpi, width=width, height=height)
                send({
                    "type": "result",
                    "taskId": task_id,
                    "ok": True,
                    "imageData": image_data,
                    "format": fmt,
                    "refs": tracker.refs,
                    "stdout": "".join(emitter.buffer),
                    "error": None,
                })

            elif cmd == "run_macro":
                code = str(task.get("code", ""))
                snapshot = task["snapshot"]
                ctx_z = int(task.get("contextSheetZ", 1))
                ctx_drawer = list(task.get("contextDrawer", []))
                selection = task.get("selection")
                r_fn = make_r_func(snapshot, ctx_z, ctx_drawer, tracker)
                book = WorkbookAPI(snapshot, ctx_z, ctx_drawer, selection, emitter.write)
                env = {
                    "__builtins__": __builtins__,
                    "np": np,
                    "pd": pd,
                    "sp": sp,
                    "stats": stats,
                    "math": math,
                    "plt": plt,
                    "sns": sns,
                    "r": r_fn,
                    "book": book,
                }
                with contextlib.redirect_stdout(emitter):
                    exec_jupyter_style(code, env)
                send({
                    "type": "result",
                    "taskId": task_id,
                    "ok": True,
                    "cellDeltas": list(book.cell_deltas.values()),
                    "axisDeltas": {str(k): v for k, v in book.axis_deltas.items()},
                    "stdout": "".join(emitter.buffer),
                    "error": None,
                })
            else:
                send({"type": "result", "taskId": task_id, "ok": False, "error": f"Unknown cmd: {cmd!r}"})

        except BaseException as exc:
            tb = traceback.format_exc()
            err_msg = str(exc)
            if formula_kind == "excel_formula":
                badge = err_msg if err_msg.startswith("#") and len(err_msg) <= 16 else "#FORMULA_ERR"
            else:
                badge = "#PY_ERR"
            send({
                "type": "result",
                "taskId": task_id,
                "ok": False,
                "cachedType": "error",
                "cachedValue": badge,
                "cachedPreview": None,
                "spillMatrix": None,
                "refs": tracker.refs,
                "stdout": "".join(emitter.buffer),
                "error": err_msg if formula_kind == "excel_formula" else (tb if tb else err_msg),
            })


if __name__ == "__main__":
    main()
