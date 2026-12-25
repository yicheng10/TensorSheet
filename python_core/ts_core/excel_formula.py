"""Excel-style zero-code formula compiler & runtime helpers for TensorSheet Standard Mode.

Compiles familiar spreadsheet formulas (e.g. ``=SUM(A1:A10)``, ``=AVERAGE(B2:B20)``,
``=IF(C2>=60, "及格", "不及格")``, ``=A1+B1*0.3``) into safe Python expressions using
TensorSheet's ``r(..., dtype=object)`` bridge and ``_xl_*`` helpers while preserving the
original formula string in ``cell.raw``.
"""

from __future__ import annotations

import datetime
import math
import re
from dataclasses import dataclass
from typing import Any

import numpy as np

A1_TOKEN_RE = re.compile(r"^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$")
SHEET_Z_RE = re.compile(r"^(?:sheet|工作表|z\s*=\s*)\s*(\d+)$", re.IGNORECASE)


def is_py_prefix(raw: Any) -> bool:
    if not isinstance(raw, str):
        return False
    s = raw.strip().lower()
    return s == "=py" or s.startswith("=py ") or s.startswith("=py\n") or s.startswith("=py\t")


def is_excel_formula_raw(raw: Any) -> bool:
    """Return True if raw is an Excel-style formula starting with '=' (and not '=py')."""
    if not isinstance(raw, str):
        return False
    s = raw.strip()
    if len(s) < 2 or not s.startswith("="):
        return False
    if is_py_prefix(s):
        return False
    return True


def _col_to_index(col: str) -> int:
    res = 0
    for ch in col.upper():
        res = res * 26 + (ord(ch) - ord("A") + 1)
    return res


def _index_to_col(idx: int) -> str:
    chars: list[str] = []
    n = max(1, idx)
    while n > 0:
        n, rem = divmod(n - 1, 26)
        chars.append(chr(ord("A") + rem))
    return "".join(reversed(chars))


def _resolve_sheet_name(sheet_name: str, sheet_labels: list[Any] | None = None) -> int | None:
    clean = sheet_name.strip()
    if clean.startswith("'") and clean.endswith("'") and len(clean) >= 2:
        clean = clean[1:-1].replace("''", "'").strip()
    if not clean:
        return None
    if sheet_labels:
        for idx, lbl in enumerate(sheet_labels):
            if str(lbl).strip().casefold() == clean.casefold():
                return idx + 1
    m = SHEET_Z_RE.match(clean)
    if m:
        z = int(m.group(1))
        if z >= 1:
            return z
    if clean.isdigit():
        z = int(clean)
        if z >= 1:
            return z
    return None


@dataclass
class _Token:
    kind: str  # NUM, STR, REF, IDENT, OP, LPAREN, RPAREN, COMMA, EOF
    value: str
    start: int
    end: int


def _tokenize_excel(expr: str) -> list[_Token]:
    tokens: list[_Token] = []
    n = len(expr)
    i = 0

    while i < n:
        ch = expr[i]
        if ch.isspace():
            i += 1
            continue

        # String literal ("..." with "" escaping)
        if ch == '"':
            start = i
            i += 1
            chars: list[str] = []
            while i < n:
                if expr[i] == '"':
                    if i + 1 < n and expr[i + 1] == '"':
                        chars.append('"')
                        i += 2
                    else:
                        i += 1
                        break
                else:
                    chars.append(expr[i])
                    i += 1
            tokens.append(_Token("STR", "".join(chars), start, i))
            continue

        # Quoted sheet reference: 'Sheet Name'!A1[:B2]
        if ch == "'":
            start = i
            i += 1
            while i < n:
                if expr[i] == "'":
                    if i + 1 < n and expr[i + 1] == "'":
                        i += 2
                    else:
                        i += 1
                        break
                else:
                    i += 1
            if i < n and expr[i] == "!":
                i += 1
                ref_m = re.match(r"\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?", expr[i:])
                if ref_m:
                    i += ref_m.end()
                    tokens.append(_Token("REF", expr[start:i], start, i))
                    continue
            raise ValueError(f"Invalid quoted reference near: {expr[start:min(n, start + 24)]!r}")

        # Number literal
        if ch.isdigit() or (ch == "." and i + 1 < n and expr[i + 1].isdigit()):
            start = i
            num_m = re.match(r"(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", expr[i:])
            assert num_m is not None
            i += num_m.end()
            tokens.append(_Token("NUM", expr[start:i], start, i))
            continue

        # Two-char operators
        if expr[i : i + 2] in ("<>", "<=", ">=", "!="):
            tokens.append(_Token("OP", expr[i : i + 2], i, i + 2))
            i += 2
            continue

        # Single-char operators & punctuation
        if ch in "+-*/^%=<>&":
            tokens.append(_Token("OP", ch, i, i + 1))
            i += 1
            continue
        if ch == "(":
            tokens.append(_Token("LPAREN", ch, i, i + 1))
            i += 1
            continue
        if ch == ")":
            tokens.append(_Token("RPAREN", ch, i, i + 1))
            i += 1
            continue
        if ch == ",":
            tokens.append(_Token("COMMA", ch, i, i + 1))
            i += 1
            continue

        # Sheet!A1[:B2] unquoted sheet reference
        sheet_ref_m = re.match(
            r"([A-Za-z0-9_\u4e00-\u9fff]+)!(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)",
            expr[i:],
        )
        if sheet_ref_m:
            start = i
            i += sheet_ref_m.end()
            tokens.append(_Token("REF", expr[start:i], start, i))
            continue

        # A1[:B2][#z] cell/range reference (not immediately followed by '(')
        a1_ref_m = re.match(
            r"(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?(?:#\d+)?)(?![A-Za-z0-9_(])",
            expr[i:],
        )
        if a1_ref_m:
            start = i
            i += a1_ref_m.end()
            tokens.append(_Token("REF", expr[start:i], start, i))
            continue

        # Identifier / function name (supports dots like STDEV.S)
        ident_m = re.match(r"[A-Za-z_][A-Za-z0-9_.]*", expr[i:])
        if ident_m:
            start = i
            i += ident_m.end()
            tokens.append(_Token("IDENT", expr[start:i], start, i))
            continue

        raise ValueError(f"Unexpected character {ch!r} at position {i + 1}")

    tokens.append(_Token("EOF", "", n, n))
    return tokens


def _normalize_ref_for_r(ref_text: str, sheet_labels: list[Any] | None = None) -> tuple[str, bool]:
    """Convert an Excel ref token into (r_arg_string, is_range)."""
    s = ref_text.strip()
    z_override: int | None = None

    if "!" in s:
        sheet_part, addr_part = s.rsplit("!", 1)
        z_override = _resolve_sheet_name(sheet_part, sheet_labels)
        if z_override is None:
            raise ValueError(f"Unknown sheet name: {sheet_part}")
        s = addr_part.strip()
    elif "#" in s:
        addr_part, z_part = s.split("#", 1)
        z_override = int(z_part.strip())
        s = addr_part.strip()

    s_clean = s.replace("$", "").upper()
    is_range = ":" in s_clean
    if z_override is not None:
        return f"{s_clean}#{z_override}", is_range
    return s_clean, is_range


_SUPPORTED_FUNCS: dict[str, str] = {
    "SUM": "_xl_sum",
    "AVERAGE": "_xl_average",
    "AVG": "_xl_average",
    "MEAN": "_xl_average",
    "MIN": "_xl_min",
    "MAX": "_xl_max",
    "COUNT": "_xl_count",
    "COUNTA": "_xl_counta",
    "COUNTBLANK": "_xl_countblank",
    "MEDIAN": "_xl_median",
    "STDEV": "_xl_stdev",
    "STDEV.S": "_xl_stdev",
    "STDEV.P": "_xl_stdevp",
    "STDEVP": "_xl_stdevp",
    "VAR": "_xl_var",
    "VAR.S": "_xl_var",
    "PRODUCT": "_xl_product",
    "ROUND": "_xl_round",
    "ROUNDUP": "_xl_roundup",
    "ROUNDDOWN": "_xl_rounddown",
    "ABS": "_xl_abs",
    "INT": "_xl_int",
    "SQRT": "_xl_sqrt",
    "POWER": "_xl_pow",
    "MOD": "_xl_mod",
    "IF": "_xl_if",
    "IFERROR": "_xl_iferror",
    "AND": "_xl_and",
    "OR": "_xl_or",
    "NOT": "_xl_not",
    "SUMIF": "_xl_sumif",
    "COUNTIF": "_xl_countif",
    "AVERAGEIF": "_xl_averageif",
    "CONCAT": "_xl_concat",
    "CONCATENATE": "_xl_concat",
    "LEN": "_xl_len",
    "LEFT": "_xl_left",
    "RIGHT": "_xl_right",
    "MID": "_xl_mid",
    "UPPER": "_xl_upper",
    "LOWER": "_xl_lower",
    "TRIM": "_xl_trim",
    "PI": "_xl_pi",
    "TODAY": "_xl_today",
}


class _ExcelParser:
    def __init__(self, tokens: list[_Token], sheet_labels: list[Any] | None = None) -> None:
        self.tokens = tokens
        self.pos = 0
        self.sheet_labels = sheet_labels

    def peek(self) -> _Token:
        return self.tokens[self.pos]

    def consume(self, expected_kind: str | None = None) -> _Token:
        tok = self.tokens[self.pos]
        if expected_kind is not None and tok.kind != expected_kind:
            raise ValueError(f"Expected {expected_kind}, got {tok.value or tok.kind}")
        self.pos += 1
        return tok

    def parse(self) -> str:
        code = self.parse_comparison()
        if self.peek().kind != "EOF":
            raise ValueError(f"Unexpected token: {self.peek().value!r}")
        return code

    def parse_comparison(self) -> str:
        left = self.parse_concat()
        while self.peek().kind == "OP" and self.peek().value in ("=", "<>", "!=", "<", "<=", ">", ">="):
            op = self.consume().value
            right = self.parse_concat()
            fn = {
                "=": "_xl_eq",
                "<>": "_xl_neq",
                "!=": "_xl_neq",
                "<": "_xl_lt",
                "<=": "_xl_lte",
                ">": "_xl_gt",
                ">=": "_xl_gte",
            }[op]
            left = f"{fn}({left}, {right})"
        return left

    def parse_concat(self) -> str:
        left = self.parse_additive()
        while self.peek().kind == "OP" and self.peek().value == "&":
            self.consume()
            right = self.parse_additive()
            left = f"_xl_concat({left}, {right})"
        return left

    def parse_additive(self) -> str:
        left = self.parse_multiplicative()
        while self.peek().kind == "OP" and self.peek().value in ("+", "-"):
            op = self.consume().value
            right = self.parse_multiplicative()
            fn = "_xl_add" if op == "+" else "_xl_sub"
            left = f"{fn}({left}, {right})"
        return left

    def parse_multiplicative(self) -> str:
        left = self.parse_power()
        while self.peek().kind == "OP" and self.peek().value in ("*", "/"):
            op = self.consume().value
            right = self.parse_power()
            fn = "_xl_mul" if op == "*" else "_xl_div"
            left = f"{fn}({left}, {right})"
        return left

    def parse_power(self) -> str:
        left = self.parse_unary()
        if self.peek().kind == "OP" and self.peek().value == "^":
            self.consume()
            right = self.parse_power()
            return f"_xl_pow({left}, {right})"
        return left

    def parse_unary(self) -> str:
        if self.peek().kind == "OP" and self.peek().value in ("+", "-"):
            op = self.consume().value
            val = self.parse_unary()
            return f"_xl_neg({val})" if op == "-" else f"_xl_pos({val})"
        return self.parse_postfix()

    def parse_postfix(self) -> str:
        node = self.parse_primary()
        while self.peek().kind == "OP" and self.peek().value == "%":
            self.consume()
            node = f"_xl_pct({node})"
        return node

    def parse_primary(self) -> str:
        tok = self.peek()

        if tok.kind == "NUM":
            self.consume()
            return tok.value

        if tok.kind == "STR":
            self.consume()
            return repr(tok.value)

        if tok.kind == "LPAREN":
            self.consume("LPAREN")
            inner = self.parse_comparison()
            self.consume("RPAREN")
            return f"({inner})"

        if tok.kind == "REF":
            self.consume()
            r_arg, is_range = _normalize_ref_for_r(tok.value, self.sheet_labels)
            if is_range:
                return f"r({r_arg!r}, dtype=object)"
            return f"r({r_arg!r}, dtype=object)"

        if tok.kind == "IDENT":
            ident = self.consume().value
            upper = ident.upper()
            if self.peek().kind == "LPAREN":
                self.consume("LPAREN")
                args: list[str] = []
                if self.peek().kind != "RPAREN":
                    args.append(self.parse_comparison())
                    while self.peek().kind == "COMMA":
                        self.consume("COMMA")
                        args.append(self.parse_comparison())
                self.consume("RPAREN")

                if upper == "IF":
                    if len(args) == 2:
                        return f"({args[1]} if _xl_truthy({args[0]}) else False)"
                    if len(args) == 3:
                        return f"({args[1]} if _xl_truthy({args[0]}) else {args[2]})"
                    raise ValueError("IF() requires 2 or 3 arguments")

                if upper == "IFERROR":
                    if len(args) != 2:
                        raise ValueError("IFERROR() requires 2 arguments")
                    return f"_xl_iferror(lambda: ({args[0]}), lambda: ({args[1]}))"

                fn_name = _SUPPORTED_FUNCS.get(upper)
                if not fn_name:
                    raise ValueError(f"Unsupported function: {ident}()")
                return f"{fn_name}({', '.join(args)})"

            if upper == "TRUE":
                return "True"
            if upper == "FALSE":
                return "False"
            raise ValueError(f"Unknown identifier: {ident!r}")

        raise ValueError(f"Unexpected token: {tok.value or tok.kind}")


def excel_to_python(raw: str, sheet_labels: list[Any] | None = None) -> str:
    """Compile an Excel-style formula (leading '=') into a safe Python expression."""
    s = raw.strip()
    if s.startswith("="):
        s = s[1:].strip()
    if not s:
        return "None"
    tokens = _tokenize_excel(s)
    parser = _ExcelParser(tokens, sheet_labels=sheet_labels)
    return parser.parse()


def _shift_a1_part(part: str, axis: str, index: int, count: int) -> str:
    m = A1_TOKEN_RE.match(part.strip())
    if not m:
        return part
    abs_c, col_str, abs_r, row_str = m.group(1), m.group(2), m.group(3), m.group(4)
    c_idx = _col_to_index(col_str)
    r_idx = int(row_str)
    if axis == "col" and c_idx >= index:
        c_idx = max(1, c_idx + count)
    elif axis == "row" and r_idx >= index:
        r_idx = max(1, r_idx + count)
    return f"{abs_c}{_index_to_col(c_idx)}{abs_r}{r_idx}"


def shift_excel_formula_refs(
    formula: str,
    axis: str,
    index: int,
    count: int,
    context_z: int,
    sheet_labels: list[Any] | None = None,
) -> str:
    """Shift A1 references on the active sheet inside an Excel formula without touching string literals."""
    s = formula.strip()
    if not s.startswith("="):
        return formula
    body = s[1:]
    try:
        tokens = _tokenize_excel(body)
    except ValueError:
        return formula

    out_parts: list[str] = ["="]
    cursor = 0
    for tok in tokens:
        if tok.kind == "EOF":
            break
        out_parts.append(body[cursor : tok.start])
        if tok.kind == "REF":
            ref_val = tok.value
            prefix = ""
            suffix = ""
            addr = ref_val
            target_z: int | None = None

            if "!" in ref_val:
                sp, ap = ref_val.rsplit("!", 1)
                prefix = f"{sp}!"
                addr = ap
                target_z = _resolve_sheet_name(sp, sheet_labels)
            elif "#" in ref_val:
                ap, zp = ref_val.split("#", 1)
                addr = ap
                suffix = f"#{zp}"
                target_z = int(zp.strip()) if zp.strip().isdigit() else None

            if target_z is not None and target_z != context_z:
                out_parts.append(ref_val)
            else:
                if ":" in addr:
                    left, right = addr.split(":", 1)
                    out_parts.append(
                        f"{prefix}{_shift_a1_part(left, axis, index, count)}:{_shift_a1_part(right, axis, index, count)}{suffix}"
                    )
                else:
                    out_parts.append(f"{prefix}{_shift_a1_part(addr, axis, index, count)}{suffix}")
        else:
            out_parts.append(body[tok.start : tok.end])
        cursor = tok.end
    out_parts.append(body[cursor:])
    return "".join(out_parts)


# ---------------------------------------------------------------------------
# Runtime helpers injected into worker_proc.py
# ---------------------------------------------------------------------------


def _iter_values(args: tuple[Any, ...]) -> list[Any]:
    out: list[Any] = []
    for a in args:
        if isinstance(a, np.ndarray):
            out.extend(a.ravel().tolist())
        elif isinstance(a, (list, tuple)):
            out.extend(_iter_values(tuple(a)))
        else:
            out.append(a)
    return out


def _to_float_or_none(v: Any) -> float | None:
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float, np.integer, np.floating)):
        f = float(v)
        return f if math.isfinite(f) else None
    if isinstance(v, str):
        s = v.strip()
        if not s:
            return None
        try:
            f = float(s)
            return f if math.isfinite(f) else None
        except ValueError:
            return None
    return None


def _to_num_for_op(v: Any) -> float:
    if v is None or (isinstance(v, str) and v.strip() == ""):
        return 0.0
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if isinstance(v, (int, float, np.integer, np.floating)):
        f = float(v)
        return 0.0 if math.isnan(f) else f
    if isinstance(v, str):
        return float(v.strip())
    raise ValueError(f"Cannot convert {v!r} to number")


def _clean_num(val: float) -> int | float:
    if math.isfinite(val) and abs(val - round(val)) < 1e-12 and abs(val) < 1e15:
        return int(round(val))
    return val


def _xl_truthy(v: Any) -> bool:
    if v is None:
        return False
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float, np.integer, np.floating)):
        f = float(v)
        return not math.isnan(f) and f != 0.0
    if isinstance(v, str):
        s = v.strip().lower()
        if s in ("", "false", "0"):
            return False
        return True
    return bool(v)


def _xl_add(a: Any, b: Any) -> int | float:
    return _clean_num(_to_num_for_op(a) + _to_num_for_op(b))


def _xl_sub(a: Any, b: Any) -> int | float:
    return _clean_num(_to_num_for_op(a) - _to_num_for_op(b))


def _xl_mul(a: Any, b: Any) -> int | float:
    return _clean_num(_to_num_for_op(a) * _to_num_for_op(b))


def _xl_div(a: Any, b: Any) -> int | float:
    denom = _to_num_for_op(b)
    if denom == 0.0:
        raise ZeroDivisionError("#DIV/0!")
    return _clean_num(_to_num_for_op(a) / denom)


def _xl_pow(a: Any, b: Any) -> int | float:
    return _clean_num(_to_num_for_op(a) ** _to_num_for_op(b))


def _xl_neg(a: Any) -> int | float:
    return _clean_num(-_to_num_for_op(a))


def _xl_pos(a: Any) -> int | float:
    return _clean_num(+_to_num_for_op(a))


def _xl_pct(a: Any) -> int | float:
    return _clean_num(_to_num_for_op(a) / 100.0)


def _xl_str(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, float) and math.isnan(v):
        return ""
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    return str(v)


def _xl_concat(*args: Any) -> str:
    return "".join(_xl_str(v) for v in _iter_values(args))


def _xl_cmp_pair(a: Any, b: Any) -> tuple[Any, Any]:
    fa = _to_float_or_none(a)
    fb = _to_float_or_none(b)
    if fa is not None and fb is not None:
        return fa, fb
    if a is None and fb is not None:
        return 0.0, fb
    if b is None and fa is not None:
        return fa, 0.0
    return _xl_str(a).casefold(), _xl_str(b).casefold()


def _xl_eq(a: Any, b: Any) -> bool:
    ca, cb = _xl_cmp_pair(a, b)
    return ca == cb


def _xl_neq(a: Any, b: Any) -> bool:
    return not _xl_eq(a, b)


def _xl_lt(a: Any, b: Any) -> bool:
    ca, cb = _xl_cmp_pair(a, b)
    return ca < cb


def _xl_lte(a: Any, b: Any) -> bool:
    ca, cb = _xl_cmp_pair(a, b)
    return ca <= cb


def _xl_gt(a: Any, b: Any) -> bool:
    ca, cb = _xl_cmp_pair(a, b)
    return ca > cb


def _xl_gte(a: Any, b: Any) -> bool:
    ca, cb = _xl_cmp_pair(a, b)
    return ca >= cb


def _extract_numbers(args: tuple[Any, ...]) -> list[float]:
    nums: list[float] = []
    for v in _iter_values(args):
        f = _to_float_or_none(v)
        if f is not None:
            nums.append(f)
    return nums


def _xl_sum(*args: Any) -> int | float:
    return _clean_num(sum(_extract_numbers(args)))


def _xl_average(*args: Any) -> int | float:
    nums = _extract_numbers(args)
    if not nums:
        raise ZeroDivisionError("#DIV/0!")
    return _clean_num(sum(nums) / len(nums))


def _xl_min(*args: Any) -> int | float:
    nums = _extract_numbers(args)
    return _clean_num(min(nums)) if nums else 0


def _xl_max(*args: Any) -> int | float:
    nums = _extract_numbers(args)
    return _clean_num(max(nums)) if nums else 0


def _xl_count(*args: Any) -> int:
    return len(_extract_numbers(args))


def _xl_counta(*args: Any) -> int:
    cnt = 0
    for v in _iter_values(args):
        if v is None:
            continue
        if isinstance(v, float) and math.isnan(v):
            continue
        if isinstance(v, str) and v == "":
            continue
        cnt += 1
    return cnt


def _xl_countblank(*args: Any) -> int:
    vals = _iter_values(args)
    return len(vals) - _xl_counta(*args)


def _xl_median(*args: Any) -> int | float:
    nums = _extract_numbers(args)
    if not nums:
        raise ValueError("#NUM!")
    return _clean_num(float(np.median(nums)))


def _xl_stdev(*args: Any) -> float:
    nums = _extract_numbers(args)
    if len(nums) < 2:
        raise ZeroDivisionError("#DIV/0!")
    return float(np.std(nums, ddof=1))


def _xl_stdevp(*args: Any) -> float:
    nums = _extract_numbers(args)
    if not nums:
        raise ZeroDivisionError("#DIV/0!")
    return float(np.std(nums, ddof=0))


def _xl_var(*args: Any) -> float:
    nums = _extract_numbers(args)
    if len(nums) < 2:
        raise ZeroDivisionError("#DIV/0!")
    return float(np.var(nums, ddof=1))


def _xl_product(*args: Any) -> int | float:
    nums = _extract_numbers(args)
    if not nums:
        return 0
    prod = 1.0
    for x in nums:
        prod *= x
    return _clean_num(prod)


def _xl_round(val: Any, digits: Any = 0) -> int | float:
    d = int(_to_num_for_op(digits))
    n = _to_num_for_op(val)
    factor = 10 ** d
    shifted = n * factor
    res = (math.floor(shifted + 0.5) if shifted >= 0 else math.ceil(shifted - 0.5)) / factor
    return _clean_num(res) if d <= 0 else res


def _xl_roundup(val: Any, digits: Any = 0) -> int | float:
    d = int(_to_num_for_op(digits))
    n = _to_num_for_op(val)
    factor = 10 ** d
    shifted = n * factor
    res = (math.ceil(shifted) if shifted >= 0 else math.floor(shifted)) / factor
    return _clean_num(res) if d <= 0 else res


def _xl_rounddown(val: Any, digits: Any = 0) -> int | float:
    d = int(_to_num_for_op(digits))
    n = _to_num_for_op(val)
    factor = 10 ** d
    shifted = n * factor
    res = (math.floor(shifted) if shifted >= 0 else math.ceil(shifted)) / factor
    return _clean_num(res) if d <= 0 else res


def _xl_abs(val: Any) -> int | float:
    return _clean_num(abs(_to_num_for_op(val)))


def _xl_int(val: Any) -> int:
    return math.floor(_to_num_for_op(val))


def _xl_sqrt(val: Any) -> int | float:
    n = _to_num_for_op(val)
    if n < 0:
        raise ValueError("#NUM!")
    return _clean_num(math.sqrt(n))


def _xl_mod(a: Any, b: Any) -> int | float:
    denom = _to_num_for_op(b)
    if denom == 0.0:
        raise ZeroDivisionError("#DIV/0!")
    return _clean_num(_to_num_for_op(a) % denom)


def _xl_iferror(expr_fn: Any, fallback_fn: Any) -> Any:
    try:
        return expr_fn()
    except Exception:
        return fallback_fn()


def _xl_and(*args: Any) -> bool:
    vals = _iter_values(args)
    return all(_xl_truthy(v) for v in vals) if vals else False


def _xl_or(*args: Any) -> bool:
    vals = _iter_values(args)
    return any(_xl_truthy(v) for v in vals)


def _xl_not(val: Any) -> bool:
    return not _xl_truthy(val)


def _matches_criteria(val: Any, criteria: Any) -> bool:
    if isinstance(criteria, str):
        s = criteria.strip()
        for op_str, op_fn in (
            (">=", _xl_gte),
            ("<=", _xl_lte),
            ("<>", _xl_neq),
            ("!=", _xl_neq),
            (">", _xl_gt),
            ("<", _xl_lt),
            ("=", _xl_eq),
        ):
            if s.startswith(op_str):
                rhs_str = s[len(op_str) :].strip()
                rhs_num = _to_float_or_none(rhs_str)
                rhs: Any = rhs_num if rhs_num is not None else rhs_str
                if op_str in (">", ">=", "<", "<=") and _to_float_or_none(val) is None:
                    return False
                return op_fn(val, rhs)
        return _xl_eq(val, criteria)
    return _xl_eq(val, criteria)


def _xl_countif(rng: Any, criteria: Any) -> int:
    return sum(1 for v in _iter_values((rng,)) if _matches_criteria(v, criteria))


def _xl_sumif(rng: Any, criteria: Any, sum_rng: Any = None) -> int | float:
    cond_vals = _iter_values((rng,))
    sum_vals = _iter_values((sum_rng,)) if sum_rng is not None else cond_vals
    total = 0.0
    for c_val, s_val in zip(cond_vals, sum_vals):
        if _matches_criteria(c_val, criteria):
            f = _to_float_or_none(s_val)
            if f is not None:
                total += f
    return _clean_num(total)


def _xl_averageif(rng: Any, criteria: Any, avg_rng: Any = None) -> int | float:
    cond_vals = _iter_values((rng,))
    avg_vals = _iter_values((avg_rng,)) if avg_rng is not None else cond_vals
    matched: list[float] = []
    for c_val, a_val in zip(cond_vals, avg_vals):
        if _matches_criteria(c_val, criteria):
            f = _to_float_or_none(a_val)
            if f is not None:
                matched.append(f)
    if not matched:
        raise ZeroDivisionError("#DIV/0!")
    return _clean_num(sum(matched) / len(matched))


def _xl_len(val: Any) -> int:
    return len(_xl_str(val))


def _xl_left(val: Any, count: Any = 1) -> str:
    return _xl_str(val)[: max(0, int(_to_num_for_op(count)))]


def _xl_right(val: Any, count: Any = 1) -> str:
    n = max(0, int(_to_num_for_op(count)))
    s = _xl_str(val)
    return s[-n:] if n > 0 else ""


def _xl_mid(val: Any, start: Any, count: Any) -> str:
    s = _xl_str(val)
    st = max(1, int(_to_num_for_op(start))) - 1
    cnt = max(0, int(_to_num_for_op(count)))
    return s[st : st + cnt]


def _xl_upper(val: Any) -> str:
    return _xl_str(val).upper()


def _xl_lower(val: Any) -> str:
    return _xl_str(val).lower()


def _xl_trim(val: Any) -> str:
    return " ".join(_xl_str(val).split())


def _xl_pi() -> float:
    return math.pi


def _xl_today() -> str:
    return datetime.date.today().isoformat()


EXCEL_HELPERS: dict[str, Any] = {
    "_xl_truthy": _xl_truthy,
    "_xl_add": _xl_add,
    "_xl_sub": _xl_sub,
    "_xl_mul": _xl_mul,
    "_xl_div": _xl_div,
    "_xl_pow": _xl_pow,
    "_xl_neg": _xl_neg,
    "_xl_pos": _xl_pos,
    "_xl_pct": _xl_pct,
    "_xl_concat": _xl_concat,
    "_xl_eq": _xl_eq,
    "_xl_neq": _xl_neq,
    "_xl_lt": _xl_lt,
    "_xl_lte": _xl_lte,
    "_xl_gt": _xl_gt,
    "_xl_gte": _xl_gte,
    "_xl_sum": _xl_sum,
    "_xl_average": _xl_average,
    "_xl_min": _xl_min,
    "_xl_max": _xl_max,
    "_xl_count": _xl_count,
    "_xl_counta": _xl_counta,
    "_xl_countblank": _xl_countblank,
    "_xl_median": _xl_median,
    "_xl_stdev": _xl_stdev,
    "_xl_stdevp": _xl_stdevp,
    "_xl_var": _xl_var,
    "_xl_product": _xl_product,
    "_xl_round": _xl_round,
    "_xl_roundup": _xl_roundup,
    "_xl_rounddown": _xl_rounddown,
    "_xl_abs": _xl_abs,
    "_xl_int": _xl_int,
    "_xl_sqrt": _xl_sqrt,
    "_xl_mod": _xl_mod,
    "_xl_iferror": _xl_iferror,
    "_xl_and": _xl_and,
    "_xl_or": _xl_or,
    "_xl_not": _xl_not,
    "_xl_sumif": _xl_sumif,
    "_xl_countif": _xl_countif,
    "_xl_averageif": _xl_averageif,
    "_xl_len": _xl_len,
    "_xl_left": _xl_left,
    "_xl_right": _xl_right,
    "_xl_mid": _xl_mid,
    "_xl_upper": _xl_upper,
    "_xl_lower": _xl_lower,
    "_xl_trim": _xl_trim,
    "_xl_pi": _xl_pi,
    "_xl_today": _xl_today,
}
