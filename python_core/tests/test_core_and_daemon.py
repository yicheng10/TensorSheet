"""Tests for framework-agnostic python_core (COO, styling, DAG, I/O, stdio JSON-RPC daemon)."""

from __future__ import annotations

import json
import subprocess
import sys
import threading
import time
from pathlib import Path

import numpy as np
import pytest

from ts_core.dag import propagate_dirty, topological_sort_cells
from ts_core.io_handler import load_preset, open_any_file, save_tbook_json_file
from ts_core.schemas import CellWriteOp
from ts_core.store import WorkbookStore, canonical_key, cell_has_data

CORE_DIR = Path(__file__).resolve().parents[1]
DAEMON_SCRIPT = CORE_DIR / "engine_daemon.py"
ROOT_SAMPLES = CORE_DIR.parent / "samples"


def test_styles_dedup_preserve_and_gc(tmp_path: Path):
    store = WorkbookStore()
    upd, dels = store.apply_style_ops(
        [[1, 1, 1], [2, 1, 1]],
        patch={"bold": True, "fill": "#fef3c7", "border": {"top": True, "bottom": True, "color": "#1e293b"}},
    )
    assert len(upd) == 2
    assert dels == []
    # Deduplicated into a single style entry
    assert len(store.styles) == 1
    sk = upd[0].style
    assert sk is not None
    assert upd[1].style == sk
    # Style-only empty cells must NOT inflate extent or count as data
    assert cell_has_data(store.get_cell([1, 1, 1])) is False

    # Write value to A1, then clear it — style MUST survive
    store.set_cell_op(CellWriteOp(pos=[1, 1, 1], raw=42))
    assert cell_has_data(store.get_cell([1, 1, 1])) is True
    store.set_cell_op(CellWriteOp(pos=[1, 1, 1], raw=None))
    c_a1 = store.get_cell([1, 1, 1])
    assert c_a1 is not None and c_a1.raw is None and c_a1.style == sk

    # Round-trip save/load preserves styles using .tsheet single extension
    out_file = tmp_path / "styled.tsheet"
    save_tbook_json_file(store, out_file)
    assert store.current_file_path == str(out_file.resolve())

    store2 = WorkbookStore()
    open_any_file(store2, out_file)
    assert sk in store2.styles
    assert store2.get_cell([1, 1, 1]).style == sk
    assert store2.styles[sk].bold is True
    assert store2.styles[sk].fill == "#fef3c7"

    # Clearing styles deletes empty style-only cells and GCs unused style entries
    _, dels2 = store2.apply_style_ops([[1, 1, 1], [2, 1, 1]], clear=True)
    assert set(dels2) == {"1,1,1", "2,1,1"}
    assert store2.styles == {}


def test_shift_grid_and_sort_sheet():
    store = WorkbookStore()
    # Header row + 3 data rows on Z=1, plus untouched cell on Z=2
    store.set_cell_op(CellWriteOp(pos=[1, 1, 1], raw="Name"))
    store.set_cell_op(CellWriteOp(pos=[2, 1, 1], raw="Score"))
    store.set_cell_op(CellWriteOp(pos=[1, 2, 1], raw="Alice"))
    store.set_cell_op(CellWriteOp(pos=[2, 2, 1], raw=70))
    store.set_cell_op(CellWriteOp(pos=[1, 3, 1], raw="Bob"))
    store.set_cell_op(CellWriteOp(pos=[2, 3, 1], raw=95))
    store.set_cell_op(CellWriteOp(pos=[1, 4, 1], raw="Cara"))
    store.set_cell_op(CellWriteOp(pos=[2, 4, 1], raw=None))
    store.set_cell_op(CellWriteOp(pos=[3, 2, 1], raw="np.sum(r('B2:B3'))", kind="py_formula"))
    store.apply_style_ops([[2, 3, 1]], patch={"bold": True})
    bob_style = store.get_cell([2, 3, 1]).style
    # Sheet Z=2 must NOT be affected by shifts/sorts on Z=1
    store.set_cell_op(CellWriteOp(pos=[2, 2, 2], raw=123))

    # Insert 1 row at row 2 on Z=1
    affected = store.shift_grid("row", 2, 1, 1, [])
    assert affected > 0
    assert store.get_cell([1, 1, 1]).raw == "Name"
    assert store.get_cell([1, 2, 1]) is None
    assert store.get_cell([1, 3, 1]).raw == "Alice"
    assert store.get_cell([2, 4, 1]).raw == 95
    assert store.get_cell([2, 4, 1]).style == bob_style
    formula_cell = store.get_cell([3, 3, 1])
    assert formula_cell is not None and "B3:B4" in str(formula_cell.raw)
    assert formula_cell.dirty is True
    assert store.get_cell([2, 2, 2]).raw == 123

    # Delete the inserted blank row 2
    store.shift_grid("row", 2, -1, 1, [])
    assert store.get_cell([1, 2, 1]).raw == "Alice"
    assert store.get_cell([2, 3, 1]).raw == 95
    assert store.get_cell([3, 2, 1]) is not None and "B2:B3" in str(store.get_cell([3, 2, 1]).raw)

    # Sort descending by column 2 (Score), keeping row 1 header pinned and blanks at bottom
    sorted_n = store.sort_sheet(2, ascending=False, has_header=True, context_z=1, context_drawer=[])
    assert sorted_n >= 2
    assert store.get_cell([1, 1, 1]).raw == "Name"
    assert store.get_cell([1, 2, 1]).raw == "Bob"
    assert store.get_cell([2, 2, 1]).raw == 95
    assert store.get_cell([2, 2, 1]).style == bob_style
    assert store.get_cell([1, 3, 1]).raw == "Alice"
    assert store.get_cell([2, 3, 1]).raw == 70
    assert store.get_cell([2, 2, 2]).raw == 123


def test_undo_redo_transactions_and_freeze_panes(tmp_path: Path):
    store = WorkbookStore()

    # 1. Single & batch cell edits + formula dirty flag immutability on undo/redo
    snap = store.begin_history_snapshot()
    store.set_cell_op(CellWriteOp(pos=[1, 1, 1], raw=10))
    store.set_cell_op(CellWriteOp(pos=[2, 1, 1], raw="r('A1') * 2", kind="py_formula"))
    # Pretend formula was already evaluated (clean)
    fcell = store.get_cell([2, 1, 1])
    assert fcell is not None
    store.cells[canonical_key([2, 1, 1])] = fcell.model_copy(update={"dirty": False, "cachedValue": 20, "cachedType": "scalar"})
    assert store.commit_history_snapshot("Seed A1 & B1", snap) is True

    # Edit A1 -> propagate_dirty marks B1 dirty (immutably!)
    snap = store.begin_history_snapshot()
    _, _, chg = store.set_cell_op(CellWriteOp(pos=[1, 1, 1], raw=25))
    dirty = propagate_dirty(store, chg)
    assert "2,1,1" in dirty["dirtyCells"]
    assert store.get_cell([2, 1, 1]).dirty is True
    assert store.commit_history_snapshot("Edit A1", snap) is True

    assert store.undo() == "Edit A1"
    assert store.get_cell([1, 1, 1]).raw == 10
    assert store.get_cell([2, 1, 1]).dirty is False  # immutably restored!

    assert store.redo() == "Edit A1"
    assert store.get_cell([1, 1, 1]).raw == 25
    assert store.get_cell([2, 1, 1]).dirty is True

    # 2. Style immutability & undo/redo
    snap = store.begin_history_snapshot()
    store.apply_style_ops([[1, 1, 1]], patch={"bold": True, "fill": "#dbeafe"})
    assert store.commit_history_snapshot("Style A1", snap) is True
    styled_key = store.get_cell([1, 1, 1]).style
    assert styled_key is not None

    snap = store.begin_history_snapshot()
    store.apply_style_ops([[1, 1, 1]], clear=True)
    assert store.commit_history_snapshot("Clear Style A1", snap) is True
    assert store.get_cell([1, 1, 1]).style is None

    assert store.undo() == "Clear Style A1"
    assert store.get_cell([1, 1, 1]).style == styled_key
    assert store.styles[styled_key].bold is True

    # 3. Shift grid & sort sheet undo/redo
    snap = store.begin_history_snapshot()
    store.shift_grid("row", 1, 1, 1, [])
    assert store.commit_history_snapshot("Insert row", snap) is True
    assert store.get_cell([1, 1, 1]) is None
    assert store.get_cell([1, 2, 1]).raw == 25
    assert store.undo() == "Insert row"
    assert store.get_cell([1, 1, 1]).raw == 25

    snap = store.begin_history_snapshot()
    store.set_cell_op(CellWriteOp(pos=[1, 2, 1], raw=5))
    store.commit_history_snapshot("Add A2", snap)
    snap = store.begin_history_snapshot()
    store.sort_sheet(1, ascending=True, has_header=False, context_z=1, context_drawer=[])
    assert store.commit_history_snapshot("Sort sheet", snap) is True
    assert store.get_cell([1, 1, 1]).raw == 5
    assert store.undo() == "Sort sheet"
    assert store.get_cell([1, 1, 1]).raw == 25

    # 4. Freeze panes undo/redo & .tsheet persistence (without runtime history fields)
    snap = store.begin_history_snapshot()
    store.set_freeze_pane(rows=2, cols=1, context_z=1, context_drawer=[])
    assert store.commit_history_snapshot("Freeze panes", snap) is True
    assert store.frozen_panes["1"].rows == 2 and store.frozen_panes["1"].cols == 1

    out_file = tmp_path / "freeze_test.tsheet"
    save_tbook_json_file(store, out_file)
    saved_json = json.loads(out_file.read_text(encoding="utf-8"))
    assert saved_json["frozenPanes"]["1"] == {"rows": 2, "cols": 1}
    assert "canUndo" not in saved_json
    assert "canRedo" not in saved_json
    assert "undoLabel" not in saved_json
    assert "redoLabel" not in saved_json

    store2 = WorkbookStore()
    open_any_file(store2, out_file)
    assert store2.frozen_panes["1"].rows == 2 and store2.frozen_panes["1"].cols == 1
    assert store2.history_state()["canUndo"] is False

    assert store.undo() == "Freeze panes"
    assert "1" not in store.frozen_panes
    assert store.redo() == "Freeze panes"
    assert store.frozen_panes["1"].rows == 2 and store.frozen_panes["1"].cols == 1


def test_stdio_daemon_rpc_charts_macro_and_interrupt(tmp_path: Path):
    proc = subprocess.Popen(
        [sys.executable, "-u", str(DAEMON_SCRIPT)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        cwd=str(CORE_DIR),
    )
    assert proc.stdin is not None and proc.stdout is not None

    events: list[dict] = []
    responses: dict[int, dict] = {}
    cond = threading.Condition()
    stop_flag = False

    def reader():
        nonlocal stop_flag
        for line in proc.stdout:  # type: ignore[union-attr]
            s = line.strip()
            if not s:
                continue
            msg = json.loads(s)
            with cond:
                if "event" in msg:
                    events.append(msg)
                elif "id" in msg:
                    responses[msg["id"]] = msg
                cond.notify_all()
        with cond:
            stop_flag = True
            cond.notify_all()

    rt = threading.Thread(target=reader, daemon=True)
    rt.start()

    seq = 0

    def rpc(method: str, params: dict | None = None, timeout: float = 60.0) -> dict:
        nonlocal seq
        seq += 1
        rid = seq
        line = json.dumps({"id": rid, "method": method, "params": params or {}})
        proc.stdin.write(line + "\n")  # type: ignore[union-attr]
        proc.stdin.flush()  # type: ignore[union-attr]
        deadline = time.monotonic() + timeout
        with cond:
            while rid not in responses and not stop_flag and time.monotonic() < deadline:
                cond.wait(timeout=0.2)
            assert rid in responses, f"Timeout waiting for RPC {method}"
            resp = responses.pop(rid)
        assert resp["ok"] is True, f"RPC {method} failed: {resp}"
        return resp["result"]

    def rpc_async(method: str, params: dict | None = None) -> int:
        nonlocal seq
        seq += 1
        rid = seq
        line = json.dumps({"id": rid, "method": method, "params": params or {}})
        proc.stdin.write(line + "\n")  # type: ignore[union-attr]
        proc.stdin.flush()  # type: ignore[union-attr]
        return rid

    try:
        # Wait for ready event
        with cond:
            deadline = time.monotonic() + 10
            while not any(e.get("event") == "ready" for e in events) and time.monotonic() < deadline:
                cond.wait(timeout=0.2)
            assert any(e.get("event") == "ready" for e in events)

        health = rpc("kernel_health", timeout=60.0)
        assert health["alive"] is True
        assert "numpy" in health["packages"]
        assert "matplotlib" in health["packages"]

        # Open bundled 6D turbine sample
        opened = rpc("open_file", {"path": str(ROOT_SAMPLES / "turbine_6d_lut.tbook.json")})
        assert opened["workbook"]["meta"]["maxDim"] == 6

        # Evaluate formula cell
        ev = rpc("eval_cells", {"scope": "workbook", "force": False})
        assert "5,3,1" in ev["evaluatedKeys"]
        assert ev["errors"] == {}

        # Render chart PNG
        ch = rpc("render_chart", {"chartId": "chart_eff_01", "format": "png"})
        assert ch["chart"]["imageData"].startswith("data:image/png;base64,")

        # Run macro
        mac = rpc("run_macro", {"macroId": "macro_peak_report", "contextDrawer": [1, 1, 1], "contextSheetZ": 1})
        assert mac["ok"] is True
        assert "93.40%" in mac["stdout"]

        # Style cells, rename Z sheet tabs via partial update_axes, & save
        orig_z_name = opened["workbook"]["axes"][2]["name"]
        ax_res = rpc("update_axes", {"axes": [{"index": 2, "coords": ["Summary", "Experiment A"]}]})
        assert ax_res["axes"][2]["name"] == orig_z_name
        assert ax_res["axes"][2]["coords"] == ["Summary", "Experiment A"]

        st_res = rpc("style_cells", {"positions": [[1, 1, 1]], "patch": {"bold": True, "color": "#dc2626"}})
        assert len(st_res["styles"]) == 1
        save_path = tmp_path / "daemon_out.tbook.json"
        saved = rpc("save_file", {"path": str(save_path)})
        assert saved["ok"] is True and save_path.exists()

        reopened = rpc("open_file", {"path": str(save_path)})
        assert reopened["workbook"]["axes"][2]["name"] == orig_z_name
        assert reopened["workbook"]["axes"][2]["coords"] == ["Summary", "Experiment A"]

        # Undo / Redo RPC tests: batch_cells, atomic style ops, macro, set_freeze
        b_res = rpc("batch_cells", {"ops": [{"pos": [1, 10, 1], "raw": 123}], "historyLabel": "Test Edit"})
        assert b_res["history"]["canUndo"] is True
        assert b_res["history"]["undoLabel"] == "Test Edit"
        u_res = rpc("undo")
        assert u_res["ok"] is True and u_res["label"] == "Test Edit"
        assert not any(c["pos"] == [1, 10, 1] for c in u_res["workbook"]["cells"])
        r_res = rpc("redo")
        assert r_res["ok"] is True and r_res["label"] == "Test Edit"
        assert any(c["pos"] == [1, 10, 1] and c["raw"] == 123 for c in r_res["workbook"]["cells"])

        # Atomic multi-op style_cells -> single undo
        sb = rpc(
            "style_cells",
            {
                "ops": [
                    {"positions": [[1, 10, 1]], "patch": {"border": {"top": True, "left": True}}},
                    {"positions": [[2, 10, 1]], "patch": {"border": {"top": True, "right": True}}},
                ]
            },
        )
        assert sb["history"]["undoLabel"] == "Format cells"
        assert len(sb["updated"]) == 2
        su = rpc("undo")
        assert su["ok"] is True and su["label"] == "Format cells"

        # Mutating macro -> single atomic undo
        mac_w = rpc(
            "run_macro",
            {
                "code": "book.set_cell([3, 10, 1], 111)\nbook.set_cell([4, 10, 1], 222)",
                "contextSheetZ": 1,
                "contextDrawer": [1, 1, 1],
            },
        )
        assert mac_w["ok"] is True and mac_w["deltaCount"] == 2
        assert mac_w["history"]["canUndo"] is True
        mu = rpc("undo")
        assert mu["ok"] is True and mu["label"].startswith("Macro:")
        assert not any(c["pos"] in ([3, 10, 1], [4, 10, 1]) for c in mu["workbook"]["cells"])

        # Freeze panes RPC -> undo -> redo
        fz = rpc("set_freeze", {"rows": 1, "cols": 2, "contextSheetZ": 1, "contextDrawer": []})
        assert fz["frozenPanes"]["1"] == {"rows": 1, "cols": 2}
        fzu = rpc("undo")
        assert fzu["ok"] is True and "1" not in fzu["workbook"]["frozenPanes"]
        fzr = rpc("redo")
        assert fzr["ok"] is True and fzr["workbook"]["frozenPanes"]["1"] == {"rows": 1, "cols": 2}

        # Concurrent interrupt test on infinite loop!
        rpc("batch_cells", {"ops": [{"pos": [6, 1, 1], "raw": "while True:\n    pass", "kind": "py_formula"}]})
        inf_rid = rpc_async("eval_cells", {"scope": "single", "positions": [[6, 1, 1]]})
        time.sleep(0.6)
        intr = rpc("interrupt", timeout=10.0)
        assert intr["restarted"] is True

        with cond:
            deadline = time.monotonic() + 10
            while inf_rid not in responses and time.monotonic() < deadline:
                cond.wait(timeout=0.2)
            assert inf_rid in responses
            assert responses.pop(inf_rid)["result"]["interrupted"] is True

        # Verify fresh worker immediately evaluates next expression
        rpc("batch_cells", {"ops": [{"pos": [6, 2, 1], "raw": "21 * 2", "kind": "py_formula"}]})
        rec = rpc("eval_cells", {"scope": "single", "positions": [[6, 2, 1]]}, timeout=60.0)
        assert rec["updatedCells"][0]["cachedValue"] == 42

        rpc("shutdown", timeout=5.0)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()


def test_excel_formula_compiler_shift_and_daemon() -> None:
    """Verify zero-code Excel formulas: parsing, DAG refs, row/col shifting, save/load, and daemon eval."""
    from ts_core.excel_formula import excel_to_python, is_excel_formula_raw, shift_excel_formula_refs
    from ts_core.dag import propagate_dirty

    assert is_excel_formula_raw("=SUM(A1:A10)") is True
    assert is_excel_formula_raw("=A1+B1") is True
    assert is_excel_formula_raw("=py np.sum(r('A1:A10'))") is False
    assert is_excel_formula_raw("plain text") is False

    py_code = excel_to_python('=IF(AVERAGE(B2:B5)>=60, "及格", "不及格")')
    assert "_xl_average(r('B2:B5', dtype=object))" in py_code
    assert '"及格"' in py_code or "'及格'" in py_code

    # Row insertion shifts Excel formula refs while keeping string literals untouched
    shifted = shift_excel_formula_refs('=SUM(B2:B5) + IF(B2>=60, 1, 0)', "row", 2, 1, 1)
    assert shifted == '=SUM(B3:B6) + IF(B3>=60, 1, 0)'

    # Store-level recognition, DAG propagation, shift_grid, and round-trip load
    store = WorkbookStore()
    store.set_cell_op(CellWriteOp(pos=[1, 1, 1], raw="姓名"))
    store.set_cell_op(CellWriteOp(pos=[2, 1, 1], raw="國文"))
    store.set_cell_op(CellWriteOp(pos=[1, 2, 1], raw="小明"))
    store.set_cell_op(CellWriteOp(pos=[2, 2, 1], raw=80))
    store.set_cell_op(CellWriteOp(pos=[1, 3, 1], raw="小華"))
    store.set_cell_op(CellWriteOp(pos=[2, 3, 1], raw=50))
    store.set_cell_op(CellWriteOp(pos=[2, 4, 1], raw="=SUM(B2:B3)"))
    sum_cell = store.get_cell([2, 4, 1])
    assert sum_cell is not None and sum_cell.kind == "excel_formula"
    assert sum_cell.raw == "=SUM(B2:B3)"
    assert any(ref.range == "B2:B3" for ref in sum_cell.refs)

    # Editing B2 marks B4 dirty via DAG
    sum_cell.dirty = False
    dirty_info = propagate_dirty(store, [[2, 2, 1]])
    assert "2,4,1" in dirty_info["dirtyCells"]

    # Insert row above row 2 shifts formula in B4 -> B5 with B3:B4
    store.shift_grid("row", 2, 1, 1, [])
    moved_sum = store.get_cell([2, 5, 1])
    assert moved_sum is not None and moved_sum.raw == "=SUM(B3:B4)"

    # Round-trip serialization preserves excel_formula kind and raw
    state_dict = store.to_state().model_dump(mode="json")
    store2 = WorkbookStore()
    store2.load_from_dict(state_dict)
    reloaded = store2.get_cell([2, 5, 1])
    assert reloaded is not None and reloaded.kind == "excel_formula" and reloaded.raw == "=SUM(B3:B4)"

    # Live daemon evaluation of Excel formulas (teacher & accounting scenarios)
    proc = subprocess.Popen(
        [sys.executable, "-u", str(DAEMON_SCRIPT)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        cwd=str(DAEMON_SCRIPT.parent),
    )
    assert proc.stdin is not None and proc.stdout is not None

    def rpc(method: str, params: dict | None = None, req_id: int = 1) -> dict:
        assert proc.stdin is not None and proc.stdout is not None
        line = json.dumps({"id": req_id, "method": method, "params": params or {}}) + "\n"
        proc.stdin.write(line.encode("utf-8"))
        proc.stdin.flush()
        while True:
            raw = proc.stdout.readline()
            assert raw, "daemon exited unexpectedly"
            msg = json.loads(raw.decode("utf-8"))
            if msg.get("id") == req_id:
                assert msg.get("error") is None, f"RPC error: {msg}"
                return msg["result"]

    try:
        rpc(
            "batch_cells",
            {
                "ops": [
                    {"pos": [1, 1, 1], "raw": "文具"},
                    {"pos": [2, 1, 1], "raw": 120},
                    {"pos": [1, 2, 1], "raw": "餐費"},
                    {"pos": [2, 2, 1], "raw": 250},
                    {"pos": [1, 3, 1], "raw": "文具"},
                    {"pos": [2, 3, 1], "raw": 80},
                    {"pos": [2, 4, 1], "raw": "=SUM(B1:B3)"},
                    {"pos": [2, 5, 1], "raw": "=ROUND(AVERAGE(B1:B3), 1)"},
                    {"pos": [2, 6, 1], "raw": '=SUMIF(A1:A3, "文具", B1:B3)'},
                    {"pos": [2, 7, 1], "raw": '=COUNTIF(B1:B3, ">=100")'},
                    {"pos": [2, 8, 1], "raw": '=IF(B4>=400, "超支", "正常")'},
                    {"pos": [2, 9, 1], "raw": "=B1/0"},
                    {"pos": [2, 10, 1], "raw": '=IFERROR(B1/0, 0)'},
                ]
            },
            req_id=1,
        )
        ev = rpc("eval_cells", {"scope": "sheet", "contextSheetZ": 1, "contextDrawer": []}, req_id=2)
        by_pos = {tuple(c["pos"]): c for c in ev["updatedCells"]}
        assert by_pos[(2, 4, 1)]["cachedValue"] == 450
        assert by_pos[(2, 5, 1)]["cachedValue"] == 150.0
        assert by_pos[(2, 6, 1)]["cachedValue"] == 200
        assert by_pos[(2, 7, 1)]["cachedValue"] == 2
        assert by_pos[(2, 8, 1)]["cachedValue"] == "超支"
        assert by_pos[(2, 9, 1)]["cachedValue"] == "#DIV/0!"
        assert by_pos[(2, 10, 1)]["cachedValue"] == 0
        rpc("shutdown", req_id=3)
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

