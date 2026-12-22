"""Matplotlib / Seaborn Agg rendering engine with automatic CJK font support."""

from __future__ import annotations

import ast
import base64
import io
from typing import Any

import matplotlib

matplotlib.use("Agg")

import matplotlib.font_manager as fm
import matplotlib.pyplot as plt
from matplotlib.axes import Axes
from matplotlib.figure import Figure
import seaborn as sns

CJK_FONT_CANDIDATES = [
    "Microsoft JhengHei",
    "PingFang TC",
    "Noto Sans CJK TC",
    "Noto Sans TC",
    "Heiti TC",
    "Microsoft YaHei",
    "SimHei",
    "WenQuanYi Zen Hei",
    "DejaVu Sans",
]

_DETECTED_CJK_FONT: str | None = None


def detect_cjk_font() -> str:
    global _DETECTED_CJK_FONT
    if _DETECTED_CJK_FONT is not None:
        return _DETECTED_CJK_FONT
    available = {f.name for f in fm.fontManager.ttflist}
    for candidate in CJK_FONT_CANDIDATES:
        if candidate in available:
            _DETECTED_CJK_FONT = candidate
            return candidate
    _DETECTED_CJK_FONT = "DejaVu Sans"
    return _DETECTED_CJK_FONT


def apply_cjk_font() -> str:
    chosen = detect_cjk_font()
    ordered = [chosen] + [f for f in CJK_FONT_CANDIDATES if f != chosen]
    plt.rcParams["font.family"] = "sans-serif"
    plt.rcParams["font.sans-serif"] = ordered
    plt.rcParams["axes.unicode_minus"] = False
    return chosen


def install_seaborn_font_wrapper() -> None:
    orig_set_theme = sns.set_theme
    orig_set_style = sns.set_style

    if not getattr(orig_set_theme, "_ts_wrapped", False):
        def _wrapped_set_theme(*args: Any, **kwargs: Any) -> Any:
            res = orig_set_theme(*args, **kwargs)
            apply_cjk_font()
            return res

        _wrapped_set_theme._ts_wrapped = True  # type: ignore[attr-defined]
        sns.set_theme = _wrapped_set_theme  # type: ignore[assignment]

    if not getattr(orig_set_style, "_ts_wrapped", False):
        def _wrapped_set_style(*args: Any, **kwargs: Any) -> Any:
            res = orig_set_style(*args, **kwargs)
            apply_cjk_font()
            return res

        _wrapped_set_style._ts_wrapped = True  # type: ignore[attr-defined]
        sns.set_style = _wrapped_set_style  # type: ignore[assignment]


def _extract_figure(obj: Any) -> Figure | None:
    if isinstance(obj, Figure):
        return obj
    if isinstance(obj, Axes):
        return obj.figure
    fig_attr = getattr(obj, "figure", None)
    if isinstance(fig_attr, Figure):
        return fig_attr
    fig_attr2 = getattr(obj, "fig", None)
    if isinstance(fig_attr2, Figure):
        return fig_attr2
    return None


def exec_jupyter_style(code: str, env: dict[str, Any]) -> Any:
    tree = ast.parse(code, filename="<tensorsheet>", mode="exec")
    if not tree.body:
        return None
    last = tree.body[-1]
    if isinstance(last, ast.Expr):
        body_mod = ast.Module(body=tree.body[:-1], type_ignores=[])
        expr_mod = ast.Expression(body=last.value)
        if body_mod.body:
            exec(compile(body_mod, "<tensorsheet>", "exec"), env, env)
        return eval(compile(expr_mod, "<tensorsheet>", "eval"), env, env)
    exec(compile(tree, "<tensorsheet>", "exec"), env, env)
    return None


def encode_figure(fig: Figure, fmt: str = "png", dpi: int = 150) -> str:
    buf = io.BytesIO()
    fmt_clean = "svg" if fmt.lower() == "svg" else "png"
    fig.savefig(buf, format=fmt_clean, dpi=dpi, bbox_inches="tight", facecolor=fig.get_facecolor())
    buf.seek(0)
    if fmt_clean == "svg":
        return buf.getvalue().decode("utf-8")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def execute_chart_code(
    code: str,
    env: dict[str, Any],
    fmt: str = "png",
    dpi: int = 150,
    width: float | None = None,
    height: float | None = None,
) -> str:
    apply_cjk_font()
    plt.close("all")

    captured_figs: list[Figure] = []
    orig_show = plt.show

    def _capture_show(*args: Any, **kwargs: Any) -> None:
        for num in plt.get_fignums():
            f = plt.figure(num)
            if f not in captured_figs:
                captured_figs.append(f)

    plt.show = _capture_show  # type: ignore[assignment]
    env["apply_cjk_font"] = apply_cjk_font
    env["plt"] = plt
    env["sns"] = sns

    try:
        result = exec_jupyter_style(code, env)
        fig = _extract_figure(result)
        if fig is None and captured_figs:
            fig = captured_figs[-1]
        if fig is None:
            fignums = plt.get_fignums()
            if fignums:
                fig = plt.figure(fignums[-1])
        if fig is None:
            raise ValueError(
                "Chart script did not return a Matplotlib Figure or call plt.show(). "
                "End your script with `fig` or call `plt.show()`."
            )
        if width and height and width > 1 and height > 1:
            fig.set_size_inches(float(width), float(height), forward=False)
        return encode_figure(fig, fmt=fmt, dpi=dpi)
    finally:
        plt.show = orig_show  # type: ignore[assignment]
        plt.close("all")
