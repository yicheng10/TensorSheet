"""Stdio JSON-RPC 2.0 daemon connecting Tauri Rust host to the isolated Python worker."""

from __future__ import annotations

import asyncio
import io
import json
import sys
import threading
import uuid
from pathlib import Path
from typing import Any

# Ensure python_core is importable regardless of cwd
CORE_DIR = Path(__file__).resolve().parent
if str(CORE_DIR) not in sys.path:
    sys.path.insert(0, str(CORE_DIR))

from ts_core.dag import extract_static_refs, propagate_dirty, topological_sort_cells
from ts_core.io_handler import (
    export_csv_bytes,
    export_numpy_bytes,
    load_preset,
    open_any_file,
    save_tbook_json_file,
)
from ts_core.schemas import (
    ArrayPreview,
    CellData,
    CellRef,
    CellWriteOp,
    ChartData,
    ChartPanelState,
    MacroData,
)
from ts_core.store import WorkbookStore, canonical_key, canonical_pos, canonical_scope
from ts_core.worker import WorkerManager


def _apply_spill(
    store: WorkbookStore,
    owner_key: str,
    owner_pos: list[int],
    spill_matrix: list[list[Any]],
) -> tuple[list[CellData], list[dict[str, Any]]]:
    conflicts: list[dict[str, Any]] = []
    updated: list[CellData] = []
    store.clear_spilled_from(owner_key)

    base_x, base_y = owner_pos[0], owner_pos[1]
    tail = owner_pos[2:]

    for ry, row in enumerate(spill_matrix):
        for cx, val in enumerate(row):
            if ry == 0 and cx == 0:
                continue
            target_pos = canonical_pos([base_x + cx, base_y + ry, *tail])
            tkey = canonical_key(target_pos)
            existing = store.cells.get(tkey)
            if existing is not None and existing.spilledFrom != owner_key and (
                existing.raw is not None or existing.kind in ("py_formula", "excel_formula")
            ):
                conflicts.append({"ownerKey": owner_key, "targetPos": target_pos, "targetKey": tkey})
                continue
            preserved_style = existing.style if existing else None
            spilled_cell = CellData(
                pos=target_pos,
                kind="value",
                raw=val,
                cachedValue=val,
                cachedType="scalar",
                spilledFrom=owner_key,
                dirty=False,
                style=preserved_style,
            )
            store.cells[tkey] = spilled_cell
            updated.append(spilled_cell)

    return updated, conflicts


class EngineDaemon:
    def __init__(self, send_fn) -> None:
        self.store = WorkbookStore()
        self.worker = WorkerManager()
        self._send = send_fn
        self.worker.set_event_callback(lambda data: self._send({"event": "kernel", "data": data}))

    def _emit_kernel(self, data: dict[str, Any]) -> None:
        self._send({"event": "kernel", "data": data})

    def _state_json(self) -> dict[str, Any]:
        return self.store.to_state(include_runtime_path=True).model_dump(mode="json")

    async def handle(self, method: str, params: dict[str, Any]) -> Any:
        if method == "get_workbook":
            return self._state_json()

        if method == "new_workbook":
            self.store.reset_blank_3d(title=str(params.get("title") or "Untitled_TensorSheet"))
            return self._state_json()

        if method == "open_file":
            path = str(params["path"])
            ctx_z = int(params.get("contextSheetZ", 1))
            ctx_drawer = list(params.get("contextDrawer", []))
            msg, count = open_any_file(self.store, path, ctx_z, ctx_drawer)
            return {"message": msg, "importedCount": count, "workbook": self._state_json()}

        if method == "save_file":
            path = params.get("path") or self.store.current_file_path
            if not path:
                raise ValueError("No file path specified for save_file")
            if params.get("title"):
                self.store.meta.title = str(params["title"])
            saved = save_tbook_json_file(self.store, str(path))
            return {"ok": True, "path": str(saved), "workbook": self._state_json()}

        if method == "export_file":
            path = Path(str(params["path"])).resolve()
            path.parent.mkdir(parents=True, exist_ok=True)
            fmt = str(params.get("format", "json")).lower()
            mode = str(params.get("mode", "coo"))
            ctx_z = int(params.get("contextSheetZ", 1))
            ctx_drawer = list(params.get("contextDrawer", []))
            if fmt == "json":
                payload = self.store.to_state(include_runtime_path=False).model_dump(mode="json", exclude_none=True)
                path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            elif fmt == "csv":
                path.write_bytes(export_csv_bytes(self.store, mode=mode, context_z=ctx_z, context_drawer=ctx_drawer))
            elif fmt == "npy":
                path.write_bytes(export_numpy_bytes(self.store, mode=mode, context_drawer=ctx_drawer))
            else:
                raise ValueError(f"Unsupported export format: {fmt}")
            return {"ok": True, "path": str(path)}

        if method == "load_preset":
            msg = load_preset(self.store, str(params["name"]))
            return {"message": msg, "workbook": self._state_json()}

        if method == "update_axes":
            snap = self.store.begin_history_snapshot()
            for item in params.get("axes", []):
                idx = int(item["index"])
                if idx < 0:
                    continue
                self.store.ensure_axes(idx + 1)
                ax = self.store.axes[idx]
                if item.get("name") is not None:
                    ax.name = str(item["name"]).strip() or f"D{idx + 1}"
                if item.get("unit") is not None:
                    ax.unit = str(item["unit"])
                if item.get("coords") is not None:
                    ax.coords = list(item["coords"])
            max_dim = self.store.get_max_dim()
            self.store.commit_history_snapshot("Update axes", snap)
            return {
                "maxDim": max_dim,
                "axes": [a.model_dump() for a in self.store.axes[:max_dim]],
                "history": self.store.history_state(),
            }

        if method == "expand_dim":
            snap = self.store.begin_history_snapshot()
            if params.get("addZSheet"):
                self.store.min_z_count = self.store.get_dim_extent(2) + 1
                label = "Add sheet"
            elif params.get("dimIndex") is not None:
                d = max(0, int(params["dimIndex"]))
                min_size = params.get("minSize")
                target = int(min_size) if min_size is not None else (self.store.get_dim_extent(d) + 1)
                if d == 2:
                    self.store.min_z_count = max(self.store.min_z_count, target)
                else:
                    self.store.min_dim = max(self.store.min_dim, d + 1)
                    self.store.explicit_extents[d] = max(self.store.explicit_extents.get(d, 1), target)
                    self.store.ensure_axes(d + 1)
                label = "Expand dimensions"
            else:
                label = "Expand dimensions"
            max_dim = self.store.get_max_dim()
            self.store.commit_history_snapshot(label, snap)
            return {
                "maxDim": max_dim,
                "minZCount": self.store.min_z_count,
                "explicitExtents": {str(k): v for k, v in self.store.explicit_extents.items()},
                "axes": [a.model_dump() for a in self.store.axes[:max_dim]],
                "history": self.store.history_state(),
            }

        if method == "batch_cells":
            snap = self.store.begin_history_snapshot()
            all_updated: list[CellData] = []
            all_deleted: list[str] = []
            changed_positions: list[list[int]] = []
            for raw_op in params.get("ops", []):
                op = CellWriteOp.model_validate(raw_op)
                upd, dels, chg = self.store.set_cell_op(op)
                all_updated.extend(upd)
                all_deleted.extend(dels)
                changed_positions.extend(chg)
            dirty_info = propagate_dirty(self.store, changed_positions)
            max_dim = self.store.get_max_dim()
            label = str(params.get("historyLabel") or "Edit cells")
            self.store.commit_history_snapshot(label, snap)
            return {
                "updated": [c.model_dump(mode="json") for c in all_updated],
                "deleted": list(dict.fromkeys(all_deleted)),
                "dirty": dirty_info,
                "maxDim": max_dim,
                "axes": [a.model_dump() for a in self.store.axes[:max_dim]],
                "minZCount": self.store.min_z_count,
                "explicitExtents": {str(k): v for k, v in self.store.explicit_extents.items()},
                "history": self.store.history_state(),
            }

        if method == "style_cells":
            snap = self.store.begin_history_snapshot()
            updated_map: dict[str, CellData] = {}
            deleted_set: set[str] = set()
            ops_list = params.get("ops")
            if isinstance(ops_list, list):
                for item in ops_list:
                    if not isinstance(item, dict):
                        continue
                    upd, dels = self.store.apply_style_ops(
                        item.get("positions", []),
                        patch=item.get("patch") or {},
                        clear=bool(item.get("clear", False)),
                    )
                    for dk in dels:
                        updated_map.pop(dk, None)
                        deleted_set.add(dk)
                    for cell in upd:
                        ck = canonical_key(cell.pos)
                        deleted_set.discard(ck)
                        updated_map[ck] = cell
            else:
                positions = params.get("positions", [])
                patch = params.get("patch") or {}
                clear = bool(params.get("clear", False))
                upd, dels = self.store.apply_style_ops(positions, patch=patch, clear=clear)
                for dk in dels:
                    deleted_set.add(dk)
                for cell in upd:
                    updated_map[canonical_key(cell.pos)] = cell
            self.store.commit_history_snapshot("Format cells", snap)
            return {
                "updated": [c.model_dump(mode="json") for c in updated_map.values()],
                "deleted": list(deleted_set),
                "styles": {k: v.model_dump(mode="json") for k, v in self.store.styles.items()},
                "history": self.store.history_state(),
            }

        if method == "shift_grid":
            snap = self.store.begin_history_snapshot()
            axis = str(params.get("axis", ""))
            index = int(params.get("index", 1))
            count = int(params.get("count", 1))
            ctx_z = int(params.get("contextSheetZ", 1))
            ctx_drawer = list(params.get("contextDrawer", []))
            affected = self.store.shift_grid(axis, index, count, ctx_z, ctx_drawer)
            self.store.commit_history_snapshot(f"{'Insert' if count > 0 else 'Delete'} {axis}", snap)
            return {
                "affected": affected,
                "workbook": self._state_json(),
                "history": self.store.history_state(),
            }

        if method == "sort_sheet":
            snap = self.store.begin_history_snapshot()
            col = int(params.get("col", 1))
            ascending = bool(params.get("ascending", True))
            has_header = bool(params.get("hasHeader", True))
            ctx_z = int(params.get("contextSheetZ", 1))
            ctx_drawer = list(params.get("contextDrawer", []))
            sorted_rows = self.store.sort_sheet(col, ascending, has_header, ctx_z, ctx_drawer)
            self.store.commit_history_snapshot("Sort sheet", snap)
            return {
                "sortedRows": sorted_rows,
                "workbook": self._state_json(),
                "history": self.store.history_state(),
            }

        if method == "set_freeze":
            snap = self.store.begin_history_snapshot()
            rows = int(params.get("rows", 0))
            cols = int(params.get("cols", 0))
            ctx_z = int(params.get("contextSheetZ", 1))
            ctx_drawer = list(params.get("contextDrawer", []))
            fp = self.store.set_freeze_pane(rows, cols, ctx_z, ctx_drawer)
            self.store.commit_history_snapshot("Freeze panes", snap)
            return {
                "frozenPanes": {k: v.model_dump(mode="json") for k, v in fp.items()},
                "history": self.store.history_state(),
            }

        if method == "undo":
            label = self.store.undo()
            return {
                "ok": label is not None,
                "label": label,
                "workbook": self._state_json(),
                "history": self.store.history_state(),
            }

        if method == "redo":
            label = self.store.redo()
            return {
                "ok": label is not None,
                "label": label,
                "workbook": self._state_json(),
                "history": self.store.history_state(),
            }

        if method == "eval_cells":
            return await self._eval_cells(params)

        if method == "create_chart":
            chart_id = params.get("id") or f"chart_{uuid.uuid4().hex[:8]}"
            ctx_drawer = list(params.get("contextDrawer", []))
            ctx_z = int(params.get("contextSheetZ", 1))
            code = str(params.get("code", ""))
            ps_raw = params.get("panelState")
            panel = (
                ChartPanelState.model_validate(ps_raw)
                if ps_raw
                else ChartPanelState(
                    mode="floating",
                    x=110 + (len(self.store.charts) * 28) % 160,
                    y=84 + (len(self.store.charts) * 24) % 120,
                    w=520,
                    h=390,
                    pinned=True,
                )
            )
            chart = ChartData(
                id=chart_id,
                title=str(params.get("title", "New Chart")),
                contextDrawer=ctx_drawer,
                contextSheetZ=ctx_z,
                code=code,
                refs=extract_static_refs(code, ctx_z, ctx_drawer),
                dirty=True,
                panelState=panel,
                format=params.get("format", "png"),
            )
            self.store.charts[chart_id] = chart
            return chart.model_dump(mode="json")

        if method == "update_chart":
            cid = str(params["id"])
            chart = self.store.charts.get(cid)
            if not chart:
                raise ValueError(f"Chart not found: {cid}")
            if params.get("title") is not None:
                chart.title = str(params["title"])
            if params.get("contextDrawer") is not None:
                chart.contextDrawer = list(params["contextDrawer"])
            if params.get("contextSheetZ") is not None:
                chart.contextSheetZ = int(params["contextSheetZ"])
            if params.get("code") is not None and params["code"] != chart.code:
                chart.code = str(params["code"])
                chart.refs = extract_static_refs(chart.code, chart.contextSheetZ, chart.contextDrawer)
                chart.dirty = True
            if params.get("format") is not None:
                chart.format = params["format"]
            if params.get("panelState") is not None:
                chart.panelState = ChartPanelState.model_validate(params["panelState"])
            return chart.model_dump(mode="json")

        if method == "delete_chart":
            cid = str(params["id"])
            removed = self.store.charts.pop(cid, None) is not None
            return {"ok": removed}

        if method == "render_chart":
            cid = str(params["chartId"])
            chart = self.store.charts.get(cid)
            if not chart:
                raise ValueError(f"Chart not found: {cid}")
            if params.get("code") is not None:
                chart.code = str(params["code"])
            if params.get("format") is not None:
                chart.format = params["format"]
            if params.get("contextDrawer") is not None:
                chart.contextDrawer = list(params["contextDrawer"])
            if params.get("contextSheetZ") is not None:
                chart.contextSheetZ = int(params["contextSheetZ"])

            snapshot = self.store.snapshot_for_worker()
            res = await self.worker.execute({
                "cmd": "render_chart",
                "code": chart.code,
                "format": chart.format,
                "dpi": int(params.get("dpi", 150)),
                "width": params.get("width"),
                "height": params.get("height"),
                "snapshot": snapshot,
                "contextSheetZ": chart.contextSheetZ,
                "contextDrawer": chart.contextDrawer,
            })
            refs_raw = res.get("refs", [])
            if isinstance(refs_raw, list) and refs_raw:
                chart.refs = [CellRef.model_validate(r) for r in refs_raw]
            chart.stdout = res.get("stdout", "")
            if res.get("interrupted"):
                chart.lastError = res.get("error", "Execution interrupted by user")
                return {"chart": chart.model_dump(mode="json"), "dirty": {"dirtyCells": [], "dirtyCharts": []}, "interrupted": True}
            if res.get("ok"):
                chart.imageData = res.get("imageData")
                chart.lastError = None
                chart.dirty = False
            else:
                chart.lastError = res.get("error", "Chart render failed")
            return {"chart": chart.model_dump(mode="json"), "dirty": {"dirtyCells": [], "dirtyCharts": []}, "interrupted": False}

        if method == "upsert_macro":
            mid = params.get("id") or f"macro_{uuid.uuid4().hex[:8]}"
            macro = MacroData(
                id=str(mid),
                name=str(params.get("name", "")).strip() or "Untitled Macro",
                pinnedToToolbar=bool(params.get("pinnedToToolbar", False)),
                code=str(params.get("code", "")),
            )
            self.store.macros[macro.id] = macro
            return macro.model_dump(mode="json")

        if method == "delete_macro":
            mid = str(params["id"])
            return {"ok": self.store.macros.pop(mid, None) is not None}

        if method == "run_macro":
            return await self._run_macro(params)

        if method == "kernel_health":
            return await self.worker.health()

        if method == "interrupt":
            return self.worker.interrupt()

        raise ValueError(f"Unknown RPC method: {method!r}")

    async def _eval_cells(self, params: dict[str, Any]) -> dict[str, Any]:
        scope = str(params.get("scope", "single"))
        force = bool(params.get("force", False))
        include_charts = bool(params.get("includeCharts", False))
        ctx_drawer = list(params.get("contextDrawer", []))
        ctx_z = int(params.get("contextSheetZ", 1))
        positions = params.get("positions", [])

        target_keys: set[str] = set()
        if scope in ("single", "cells"):
            for pos in positions:
                k = canonical_key(pos)
                c = self.store.cells.get(k)
                if c and c.kind in ("py_formula", "excel_formula") and (force or scope == "single" or c.dirty):
                    target_keys.add(k)
        elif scope == "sheet":
            req_scope = canonical_scope([ctx_z, *ctx_drawer])
            for k, c in self.store.cells.items():
                if (
                    c.kind in ("py_formula", "excel_formula")
                    and canonical_scope(c.pos[2:]) == req_scope
                    and (force or c.dirty)
                ):
                    target_keys.add(k)
        elif scope == "workbook":
            for k, c in self.store.cells.items():
                if c.kind in ("py_formula", "excel_formula") and (force or c.dirty):
                    target_keys.add(k)

        ordered_keys, cycle_keys = topological_sort_cells(self.store, target_keys)
        updated_cells_map: dict[str, CellData] = {}
        updated_charts: list[ChartData] = []
        conflicts: list[dict[str, Any]] = []
        errors: dict[str, str] = {}
        stdout_parts: list[str] = []
        interrupted = False

        for ck in sorted(cycle_keys):
            cell = self.store.cells.get(ck)
            if cell:
                cell.cachedType = "error"
                cell.cachedValue = "#CYCLE_ERR"
                cell.lastError = "Circular reference detected; cannot topologically sort."
                cell.dirty = True
                updated_cells_map[ck] = cell
                errors[ck] = cell.lastError

        charts_to_refresh: list[ChartData] = []
        if include_charts or scope in ("sheet", "workbook"):
            if scope == "sheet":
                req_scope = canonical_scope([ctx_z, *ctx_drawer])
                for ch in self.store.charts.values():
                    if canonical_scope([ch.contextSheetZ, *ch.contextDrawer]) == req_scope and (force or ch.dirty):
                        charts_to_refresh.append(ch)
            elif scope == "workbook":
                for ch in self.store.charts.values():
                    if force or ch.dirty:
                        charts_to_refresh.append(ch)

        total_steps = len(ordered_keys) + len(charts_to_refresh)
        current_step = 0

        for key in ordered_keys:
            cell = self.store.cells.get(key)
            if not cell or cell.kind not in ("py_formula", "excel_formula"):
                continue
            current_step += 1
            self._emit_kernel({"type": "progress", "taskId": key, "current": current_step, "total": total_steps})
            snapshot = self.store.snapshot_for_worker()
            res = await self.worker.execute({
                "cmd": "eval_cell",
                "formulaKind": cell.kind,
                "code": str(cell.raw),
                "snapshot": snapshot,
                "contextSheetZ": cell.pos[2],
                "contextDrawer": cell.pos[3:],
            })
            if res.get("stdout"):
                stdout_parts.append(res["stdout"])
            refs_raw = res.get("refs", [])
            if isinstance(refs_raw, list) and refs_raw:
                cell.refs = [CellRef.model_validate(r) for r in refs_raw]
            if res.get("interrupted"):
                interrupted = True
                cell.lastError = res.get("error", "Execution interrupted by user")
                cell.dirty = True
                updated_cells_map[key] = cell
                errors[key] = cell.lastError
                break
            if res.get("ok"):
                cell.cachedType = res.get("cachedType", "scalar")
                cell.cachedValue = res.get("cachedValue")
                prev = res.get("cachedPreview")
                cell.cachedPreview = ArrayPreview.model_validate(prev) if prev else None
                cell.dirty = False
                cell.lastError = None
                updated_cells_map[key] = cell
                spill_matrix = res.get("spillMatrix")
                if cell.spill and isinstance(spill_matrix, list) and spill_matrix:
                    spilled_cells, cell_conflicts = _apply_spill(self.store, key, cell.pos, spill_matrix)
                    for sc in spilled_cells:
                        updated_cells_map[canonical_key(sc.pos)] = sc
                    conflicts.extend(cell_conflicts)
                elif not cell.spill:
                    self.store.clear_spilled_from(key)
            else:
                cell.cachedType = "error"
                cell.cachedValue = res.get("cachedValue") or (
                    "#FORMULA_ERR" if cell.kind == "excel_formula" else "#PY_ERR"
                )
                cell.cachedPreview = None
                cell.lastError = res.get("error", "Formula evaluation error")
                cell.dirty = False
                updated_cells_map[key] = cell
                errors[key] = cell.lastError

        if not interrupted:
            for ch in charts_to_refresh:
                current_step += 1
                self._emit_kernel({"type": "progress", "taskId": ch.id, "current": current_step, "total": total_steps})
                res = await self.worker.execute({
                    "cmd": "render_chart",
                    "code": ch.code,
                    "format": ch.format,
                    "dpi": 150,
                    "snapshot": self.store.snapshot_for_worker(),
                    "contextSheetZ": ch.contextSheetZ,
                    "contextDrawer": ch.contextDrawer,
                })
                refs_raw = res.get("refs", [])
                if isinstance(refs_raw, list) and refs_raw:
                    ch.refs = [CellRef.model_validate(r) for r in refs_raw]
                ch.stdout = res.get("stdout", "")
                if res.get("interrupted"):
                    interrupted = True
                    ch.lastError = res.get("error", "Execution interrupted by user")
                    updated_charts.append(ch)
                    break
                if res.get("ok"):
                    ch.imageData = res.get("imageData")
                    ch.lastError = None
                    ch.dirty = False
                else:
                    ch.lastError = res.get("error", "Chart render error")
                updated_charts.append(ch)

        downstream_positions = [
            updated_cells_map[k].pos for k in ordered_keys if k in updated_cells_map and not updated_cells_map[k].lastError
        ]
        dirty_info: dict[str, list[str]] = {"dirtyCells": [], "dirtyCharts": []}
        if downstream_positions and scope in ("single", "cells"):
            raw_dirty = propagate_dirty(self.store, downstream_positions)
            dirty_info = {
                "dirtyCells": [k for k in raw_dirty["dirtyCells"] if k not in set(ordered_keys)],
                "dirtyCharts": raw_dirty["dirtyCharts"],
            }

        return {
            "updatedCells": [c.model_dump(mode="json") for c in updated_cells_map.values()],
            "updatedCharts": [c.model_dump(mode="json") for c in updated_charts],
            "evaluatedKeys": ordered_keys,
            "cycleKeys": sorted(cycle_keys),
            "conflicts": conflicts,
            "errors": errors,
            "stdout": "".join(stdout_parts),
            "interrupted": interrupted,
            "dirty": dirty_info,
        }

    async def _run_macro(self, params: dict[str, Any]) -> dict[str, Any]:
        code = params.get("code")
        mid = params.get("macroId")
        if mid:
            macro = self.store.macros.get(str(mid))
            if not macro:
                raise ValueError(f"Macro not found: {mid}")
            if code is None:
                code = macro.code
        if not code:
            raise ValueError("No macro code provided.")

        ctx_drawer = list(params.get("contextDrawer", []))
        ctx_z = int(params.get("contextSheetZ", 1))
        res = await self.worker.execute({
            "cmd": "run_macro",
            "code": str(code),
            "snapshot": self.store.snapshot_for_worker(),
            "contextSheetZ": ctx_z,
            "contextDrawer": ctx_drawer,
            "selection": params.get("selection"),
        })

        max_dim = self.store.get_max_dim()
        base_meta = {
            "axes": [a.model_dump() for a in self.store.axes[:max_dim]],
            "maxDim": max_dim,
            "minZCount": self.store.min_z_count,
            "explicitExtents": {str(k): v for k, v in self.store.explicit_extents.items()},
        }
        if res.get("interrupted"):
            return {
                "ok": False,
                "deltaCount": 0,
                "updatedCells": [],
                "deletedKeys": [],
                **base_meta,
                "dirty": {"dirtyCells": [], "dirtyCharts": []},
                "stdout": res.get("stdout", ""),
                "error": res.get("error", "Execution interrupted by user"),
                "interrupted": True,
            }
        if not res.get("ok"):
            return {
                "ok": False,
                "deltaCount": 0,
                "updatedCells": [],
                "deletedKeys": [],
                **base_meta,
                "dirty": {"dirtyCells": [], "dirtyCharts": []},
                "stdout": res.get("stdout", ""),
                "error": res.get("error", "Macro execution error"),
                "interrupted": False,
            }

        cell_deltas = res.get("cellDeltas", [])
        axis_deltas = res.get("axisDeltas", {})
        updated_cells: list[CellData] = []
        deleted_keys: list[str] = []
        changed_positions: list[list[int]] = []

        snap = self.store.begin_history_snapshot() if (cell_deltas or axis_deltas) else None

        for delta in cell_deltas:
            pos = delta.get("pos")
            if not isinstance(pos, list):
                continue
            upd, dels, chg = self.store.set_cell_op(CellWriteOp(pos=pos, raw=delta.get("raw")))
            updated_cells.extend(upd)
            deleted_keys.extend(dels)
            changed_positions.extend(chg)

        for dim_str, name in axis_deltas.items():
            try:
                dim_idx = int(dim_str)
            except ValueError:
                continue
            self.store.ensure_axes(dim_idx + 1)
            self.store.axes[dim_idx].name = str(name)

        dirty_info = propagate_dirty(self.store, changed_positions)
        max_dim = self.store.get_max_dim()
        if snap is not None:
            macro_name = self.store.macros[str(mid)].name if (mid and str(mid) in self.store.macros) else "Script"
            self.store.commit_history_snapshot(f"Macro: {macro_name}", snap)
        return {
            "ok": True,
            "deltaCount": len(cell_deltas) + len(axis_deltas),
            "updatedCells": [c.model_dump(mode="json") for c in updated_cells],
            "deletedKeys": list(dict.fromkeys(deleted_keys)),
            "axes": [a.model_dump() for a in self.store.axes[:max_dim]],
            "maxDim": max_dim,
            "minZCount": self.store.min_z_count,
            "explicitExtents": {str(k): v for k, v in self.store.explicit_extents.items()},
            "dirty": dirty_info,
            "stdout": res.get("stdout", ""),
            "error": None,
            "interrupted": False,
            "history": self.store.history_state(),
        }


def main() -> None:
    # Reserve raw UTF-8 stdout strictly for JSON-RPC lines; redirect accidental prints to stderr
    raw_out = sys.stdout.buffer
    raw_in = sys.stdin.buffer
    sys.stdout = sys.stderr

    write_lock = threading.Lock()

    def send_json(obj: dict[str, Any]) -> None:
        data = (json.dumps(obj, ensure_ascii=False) + "\n").encode("utf-8")
        with write_lock:
            raw_out.write(data)
            raw_out.flush()

    daemon = EngineDaemon(send_json)
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)

    stop_event = asyncio.Event()

    async def dispatch(req: dict[str, Any]) -> None:
        req_id = req.get("id")
        method = str(req.get("method", ""))
        params = req.get("params") or {}
        if method == "shutdown":
            send_json({"id": req_id, "ok": True, "result": {"ok": True}})
            stop_event.set()
            return
        try:
            res = await daemon.handle(method, params)
            send_json({"id": req_id, "ok": True, "result": res})
        except Exception as exc:
            send_json({"id": req_id, "ok": False, "error": str(exc)})

    def reader_thread() -> None:
        while True:
            raw_line = raw_in.readline()
            if not raw_line:
                break
            s = raw_line.decode("utf-8", errors="replace").strip()
            if not s:
                continue
            try:
                req = json.loads(s)
            except json.JSONDecodeError as exc:
                send_json({"id": None, "ok": False, "error": f"Invalid JSON: {exc}"})
                continue
            # Interrupt runs immediately without waiting for any busy async task
            if req.get("method") == "interrupt":
                try:
                    res = daemon.worker.interrupt()
                    send_json({"id": req.get("id"), "ok": True, "result": res})
                except Exception as exc:
                    send_json({"id": req.get("id"), "ok": False, "error": str(exc)})
                continue
            asyncio.run_coroutine_threadsafe(dispatch(req), loop)
        loop.call_soon_threadsafe(stop_event.set)

    # Pre-start the isolated worker so scientific stack warms up in the background
    daemon.worker.start()

    rt = threading.Thread(target=reader_thread, daemon=True, name="daemon-stdin-reader")
    rt.start()

    # Announce readiness to Rust host
    send_json({"event": "ready", "data": {"version": "2.0.0"}})

    try:
        loop.run_until_complete(stop_event.wait())
    finally:
        daemon.worker.shutdown()
        loop.close()


if __name__ == "__main__":
    import multiprocessing as mp

    mp.freeze_support()
    main()
