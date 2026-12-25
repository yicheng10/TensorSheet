# TensorSheet

**English** | [繁體中文](./README.zh-TW.md)

**TensorSheet** is a high-efficiency local desktop scientific and engineering spreadsheet powered by **Tauri v2 (Rust + Edge WebView2)** and an isolated **Python scientific engine** (`numpy`, `scipy`, `pandas`, `matplotlib`, `seaborn`). It organizes multi-dimensional data as **recursive 3D drawers** with a fast HTML5 `<canvas>` 2D spreadsheet grid.

---

## Why I Built TensorSheet

In the age of AI, humans probably won't spend much time reading raw data directly in the future—AI will increasingly handle that for us. But before those workflows are fully replaced, I wanted to fill the gap with a tool that fits how humans actually think.

Excel and traditional spreadsheets started to feel limiting in my everyday work. We live in a 3D world, and human intuition naturally tops out at three dimensions. Flattening multi-dimensional data into rows of 2D tabs makes it harder to build a clear mental model.

So TensorSheet starts from a simple idea:

- **See data in 3D**: Organize and navigate large collections of sheets as physical 3D drawers, making retrieval and pattern recognition more intuitive.
- **Tame higher dimensions with recursive space**: When data goes beyond 3D (4D, 5D, 6D, and beyond), nested drawer layers expand recursively so high-dimensional data stays concrete, visual, and easy to navigate.

---

## Why Python Functions & Matplotlib Charts?

- **Functions (Python-first, no reinventing the wheel)**: Python already has a far richer standard and scientific ecosystem than most built-in spreadsheet formula languages. It is also simple and widely learned—often as a first programming language—so anyone comfortable with spreadsheet formulas can easily pick it up instead of learning yet another custom syntax.
- **Charts (Matplotlib built right in)**: Since Python is already bundled as the engine, bringing in Python's plotting stack is a natural fit. Most people who learn Python also pick up Matplotlib along the way, so you can reuse the plotting tools you already know for publication-grade figures.

---

## License & Open-Source Spirit

I originally built TensorSheet because I couldn't find an existing tool that fit my workflow. So **if someone builds a better, improved version on top of this, I'm totally going to yoink it back and use it myself ψ(｀∇´)ψ**

> Licensed under **[GNU GPL-3.0-or-later](./LICENSE)** (Copyleft) — ensuring that distributed forks and improvements stay open source so the original author and the community can actually pull them back in.

### Contributions & Pull Requests

To keep copyright and ownership clean and simple, this repository is **not accepting external Pull Requests** at this time. You are very welcome to **fork this repository** and modify or build upon it under the GPL-3.0 license, or open an Issue to report bugs and share ideas.

---

## Purpose

Traditional spreadsheets flatten multi-dimensional datasets into 2D tabs and restrict you to limited formula syntax or VBA. TensorSheet is designed for engineers and researchers working with lookup tables, experimental sweeps, and scientific arrays:

- **Recursive 3D / N-D drawers**: Start in a pure 3D drawer (`X` columns, `Y` rows, `Z` sheets). Writing coordinates beyond 3D (`4D`, `5D`, `6D`, or higher) automatically expands nested macro drawer layers.
- **High-efficiency local desktop runtime (v2.0)**:
  - **On-demand 3D rendering (`0 FPS` idle)**: Three.js renders only when moving the camera, hovering, or animating transitions — zero wasted GPU/CPU when idle, and completely paused in 2D mode.
  - **HTML5 `<canvas>` virtualized 2D grid**: Scrolls smoothly across `1,000 × 52+` cells in `< 1 ms` per frame with zero DOM table bloat.
  - **Native OS integration**: Double-click `.tsheet` (or legacy `.tbook`) files to launch directly, `Ctrl+S` save-in-place, native Open/Save dialogs, and crisp zero-blur UI.
- **Google Sheets-style editing, tab renaming & cell styling**: Single-click to select and type immediately (CJK / Zhuyin IME safe), click again / double-click / `F2` to edit with caret, double-click any sheet tab (or click its pencil icon) to rename `Z=n` labels synced across 2D/3D views, plus font family, font size, bold/italic, text color, fill color, borders, and alignment persisted in `.tbook.json`.
- **Python-first engine & on-demand refresh**: Run `numpy` / `scipy` / `pandas` formulas with `r("A1:D4")`, plot Matplotlib / Seaborn charts in floating or docked panels, and automate batch tasks with `book` macros. Edits mark dependents stale instead of triggering background recalculations.

---

## Quick Start (v2.0 Tauri Desktop)

### 1. Setup Dependencies

```powershell
# Python scientific core (using uv)
uv sync --directory python_core

# Frontend & Tauri CLI
npm install
```

### 2. Run in Development Mode or Build Native `.exe`

```powershell
# Run desktop app in dev mode
npm run tauri dev

# Build standalone native executable
npx tauri build --no-bundle
```

The release executable is generated at `src-tauri\target\release\tensorsheet.exe`.

> On Windows PowerShell with script execution policies enabled, use `npm.cmd` and `npx.cmd`.

### 3. Enable Double-Click Opening for `.tsheet` / `.tbook` (Optional)

Run the per-user registry script (no administrator rights required):

```powershell
powershell -ExecutionPolicy Bypass -File .\register_file_association.ps1
```

---

## Simple Examples

### 1. Sparse COO Coordinates (Auto-Expanding Dimensions)

Enter 1-based coordinates `[d1, d2, d3, ...] = value` in the top **COO** bar:

```text
[2, 1, 3] = 55.9              # 3D drawer: column B (2), row 1, sheet Z=3
[2, 1, 3, 4] = 55.9           # 4D: automatically expands to a 1D drawer row
[2, 1, 3, 2, 1, 1, 2] = 99.5  # 7D: recursively adds a 3rd drawer layer
```

### 2. Python Cell Formula (`r()` Range Bridge)

Toggle `=py` in the formula bar (or prefix a cell with `=py `) and drag-select cells to insert `r("...")`:

```python
# Mean of A1:D4 on the current sheet
np.nanmean(r("A1:D4"))

# Cross-sheet reference (Z=2)
r("A1#2") + r("D1")

# Return a pandas DataFrame using row 1 as headers
r("A1:C6", headers=True)
```

### 3. Matplotlib Chart (Floating / Docked Panel)

Select a range and click **Plot Selection** (or click **+ Chart**):

```python
data = r("A1:D4")
fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)
im = ax.imshow(data, cmap="viridis", aspect="auto")
ax.set_xlabel("RPM")
ax.set_ylabel("Torque (Nm)")
ax.set_title("Efficiency Map (%)")
fig.colorbar(im, ax=ax, label="%")
fig
```

### 4. Python Macro (`book` SDK)

Open **Macros** to run batch scripts with live console output:

```python
sel = book.get_selection()
ref = sel.get("range") or "A1:D4"
mat = book.get_range(ref)

mn, mx = np.nanmin(mat), np.nanmax(mat)
if mx > mn:
    book.set_range(ref.split(":")[0], np.round((mat - mn) / (mx - mn) * 100, 2))
    book.log(f"Normalized {ref} from [{mn:.2f}, {mx:.2f}]")
```

---

## Native Format & Sample Files

TensorSheet uses **`.tsheet` (UTF-8 JSON, Schema v2.0, backward-compatible with `.tbook` / `.tbook.json` v1.0)** storing axes, sparse COO cells, reusable `styles`, Python formulas, charts, and macros. Import/export also supports **`.csv`** and **`.npy` / `.npz`**.

Example workbooks in [`examples/`](./examples):
- `examples/blank_3d.tsheet` — empty 3D drawer workbook
- `examples/sample_3d.tsheet` — minimal 3D example (`[2, 1, 3] = 55.9`)
- `examples/sample_4d.tsheet` — 4D auto-expanded drawer row (`[2, 1, 3, 4] = 55.9`)
- `examples/pressure_temp_5d_wall.tsheet` — 5D drawer wall (`Pressure × Ambient Temp`)
- `examples/turbine_6d_lut.tsheet` — 6D turbine efficiency lookup table with formulas, chart, and macros
- `examples/tensordrawer_6d_turbine.tsheet` — full `2×2×2×5×6×6` (1,440-cell) TensorDrawer 6D turbine efficiency field
- `examples/sample_7d_recursion.tsheet` — 7D recursive 3rd macro layer (`[2, 1, 3, 2, 1, 1, 2] = 99.5`)

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+O` | Open `.tbook.json`, `.csv`, `.npy`, or `.npz` |
| `Ctrl+S` / `Ctrl+Shift+S` | Save in place / Save As |
| `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | Undo / Redo (supports batch & macro transactions) |
| `Ctrl+B` / `Ctrl+I` | Toggle Bold / Italic on selected cells |
| `Ctrl+Enter` | Evaluate active Python formula or chart script |
| `Enter` / `Tab` | Commit edit and move down / right (`Shift` reverses) |
| `F2` | Enter caret edit mode on the selected cell |
| `F9` / `Shift+F9` / `Ctrl+Shift+F9` | Refresh sheet / workbook (dirty) / force all |
| `ESC` | Cancel edit / exit pick mode / return to 3D drawer / ascend |
| `Ctrl+C` / `Ctrl+V` | Copy / paste TSV blocks with Excel or LibreOffice Calc |

---

## Tests

```powershell
uv run --directory python_core pytest -v
```

---

## Security & Disclaimer

- **Untrusted Workbooks Warning**: TensorSheet workbooks (`.tsheet` / `.tbook` / `.tbook.json`) can embed executable Python formulas, Matplotlib chart scripts, and macros. Although TensorSheet never auto-executes scripts merely on file open, **refreshing formulas (`F9`), rendering charts, or running macros executes Python code directly in your local Python environment** (comparable to enabling VBA macros in Excel). **Only refresh or run scripts in workbooks from sources you trust.**
- **No Warranty**: This software is provided **"AS IS"**, without warranty of any kind, express or implied, including but not limited to accuracy of calculations, data integrity, or fitness for a particular purpose. Always back up important data before editing or running batch macros.
