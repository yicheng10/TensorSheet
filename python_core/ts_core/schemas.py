"""Pydantic v2 data models for TensorSheet v2.0 (.tbook.json with cell styling)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


class AxisDef(BaseModel):
    id: str
    name: str
    unit: str = ""
    coords: list[float | int | str] = Field(default_factory=list)


class CellBorder(BaseModel):
    top: bool = False
    right: bool = False
    bottom: bool = False
    left: bool = False
    color: str = "#334155"
    width: int = 1


class CellStyle(BaseModel):
    """Reusable cell formatting definition (FB-006)."""

    fontFamily: str | None = None
    fontSize: int | None = None
    bold: bool = False
    italic: bool = False
    color: str | None = None
    fill: str | None = None
    align: Literal["left", "center", "right"] | None = None
    border: CellBorder | None = None

    def is_empty(self) -> bool:
        has_border = bool(
            self.border
            and (self.border.top or self.border.right or self.border.bottom or self.border.left)
        )
        return not (
            self.fontFamily
            or self.fontSize
            or self.bold
            or self.italic
            or self.color
            or self.fill
            or self.align
            or has_border
        )


class CellRef(BaseModel):
    """Reference scope: [z, d4, d5, ...] with trailing 1s after z trimmed."""

    scope: list[int] = Field(default_factory=lambda: [1])
    range: str  # e.g. "A1:C4" or "B2"


class ArrayPreview(BaseModel):
    shape: list[int]
    columns: list[str] | None = None
    rows: list[list[Any]]


class CellData(BaseModel):
    pos: list[int]
    kind: Literal["value", "py_formula", "excel_formula"] = "value"
    raw: Any = None
    cachedValue: Any = None
    cachedType: Literal["scalar", "array", "dataframe", "error"] | None = None
    cachedPreview: ArrayPreview | None = None
    spill: bool = False
    spilledFrom: str | None = None
    refs: list[CellRef] = Field(default_factory=list)
    dirty: bool = False
    lastError: str | None = None
    style: str | None = None


class ChartPanelState(BaseModel):
    mode: Literal["floating", "docked"] = "floating"
    dockArea: Literal["right", "bottom"] = "right"
    x: int = 120
    y: int = 90
    w: int = 520
    h: int = 380
    pinned: bool = True
    minimized: bool = False


class ChartData(BaseModel):
    id: str
    title: str
    contextDrawer: list[int] = Field(default_factory=list)
    contextSheetZ: int = 1
    code: str
    refs: list[CellRef] = Field(default_factory=list)
    dirty: bool = False
    panelState: ChartPanelState = Field(default_factory=ChartPanelState)
    format: Literal["png", "svg"] = "png"
    imageData: str | None = None
    stdout: str = ""
    lastError: str | None = None


class MacroData(BaseModel):
    id: str
    name: str
    pinnedToToolbar: bool = False
    code: str


class FreezePane(BaseModel):
    rows: int = 0
    cols: int = 0


class WorkbookMeta(BaseModel):
    title: str = "Untitled_TensorSheet"
    createdAt: str = Field(default_factory=utc_now_iso)
    maxDim: int = 3


class WorkbookState(BaseModel):
    schemaVersion: str = "2.0"
    meta: WorkbookMeta = Field(default_factory=WorkbookMeta)
    axes: list[AxisDef] = Field(default_factory=list)
    explicitExtents: dict[str, int] = Field(default_factory=dict)
    minZCount: int = 3
    frozenPanes: dict[str, FreezePane] = Field(default_factory=dict)
    styles: dict[str, CellStyle] = Field(default_factory=dict)
    cells: list[CellData] = Field(default_factory=list)
    charts: list[ChartData] = Field(default_factory=list)
    macros: list[MacroData] = Field(default_factory=list)
    currentFilePath: str | None = None
    canUndo: bool | None = None
    canRedo: bool | None = None
    undoLabel: str | None = None
    redoLabel: str | None = None


class CellWriteOp(BaseModel):
    pos: list[int]
    raw: Any = None
    kind: Literal["value", "py_formula", "excel_formula"] | None = None
    spill: bool | None = None


class DirtyReport(BaseModel):
    dirtyCells: list[str] = Field(default_factory=list)
    dirtyCharts: list[str] = Field(default_factory=list)
