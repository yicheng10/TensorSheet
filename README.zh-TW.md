# TensorSheet

[English](./README.md) | **繁體中文**

**TensorSheet** 是一款高效能本地端科學／工程試算表桌面軟體，採用 **Tauri v2（Rust + Edge WebView2）** 搭配獨立隔離的 **Python 科學計算核心**（`numpy`、`scipy`、`pandas`、`matplotlib`、`seaborn`）。以「**遞迴 3D 抽屜**」組織多維資料，並以高速 HTML5 `<canvas>` 虛擬化表格提供流暢的 2D 編輯體驗。

---

## 為什麼我開發了 TensorSheet？

在 AI 時代，人類親自逐行閱讀大量原始資料的時間，未來只會越來越少——很多整理與判讀工作終究會交給 AI 代勞。但在這些任務完全被 AI 取代之前，我仍想先填補這個空缺：打造一個更符合人類直覺的資料檢視與整理工具。

日常使用中，Excel 與傳統試算表對我來說已經不太夠用。人類生活在三維空間裡，大腦最自然能掌握的也是最多到三維的結構；傳統表格把多維資料硬壓平在一個個 2D 分頁裡，反而讓人更難建立整體感。

因此 TensorSheet 的出發點很單純：

- **用三維的方式去「看」資料**：把原本散落的二維表格收進 3D 抽屜，更直覺地整理與檢索大量資料。
- **用遞迴的資料空間承接高維度**：當資料超過 3 維（4D、5D、6D 甚至更高）時，透過巢狀抽屜一層層展開，讓抽象的高維資料變得具體、可視化、容易定位。

---

## 為什麼選擇 Python 函數與 Matplotlib 圖表？

- **函數（Python 優先，不重新造輪子）**：Python 本身的功能就已經非常齊全，遠比大多數試算表軟體的內建公式語法強大。而且 Python 語法簡單，許多人的第一個程式語言就是從 Python 開始的——只要會寫試算表函數的人，大多都能很快上手用 Python 撰寫公式，沒必要再發明或重造一套公式語言。
- **圖表（順帶內建 Matplotlib）**：既然核心已經內建了 Python，乾脆把 Python 的繪圖生態也一起裝進來。大多數人學 Python 時通常也會順帶接觸 Matplotlib，直接沿用熟悉的繪圖方式就能產出研究／工程級圖表。

---

## 授權與開源態度

這個軟體本來就是因為我找不到現成的工具，寫來自己用的；所以**如果有人在這個軟體的基礎上寫出了更好用的改進版，我就會把它幹來用 ψ(｀∇´)ψ**

> 本專案採用 **[GNU GPL-3.0-or-later](./LICENSE)** 授權（Copyleft），確保任何公開散佈的衍生改進版也必須維持開源，這樣原作者和社群才能真正共享所有改進。

### 貢獻與 Pull Request 政策

為了維持專案著作權與所有權的單純性，本儲存庫**目前不接受外部 Pull Request**。非常歡迎在遵守 GPL-3.0 授權的前提下**自行 Fork 本專案進行修改或延伸開發**，也歡迎透過 Issue 回報問題或分享想法。

---

## 軟體用途

傳統試算表將資料壓平在 2D 分頁中且受限於公式語法。TensorSheet 專為需要處理多維查表（LUT）、實驗掃描與科學張量的工程師與研究人員設計：

- **遞迴 3D／高維抽屜**：預設為純 3D 抽屜（`X` 欄、`Y` 列、`Z` 分頁）。寫入超過 3 維的座標（`4D`、`5D`、`6D` 或更高）時，自動展開巢狀宏觀抽屜空間。
- **高效能本機桌面架構（v2.0）**：
  - **3D 按需渲染（靜止 0 FPS）**：Three.js 僅在旋轉視角、懸停或轉場動畫時繪製，靜止時零 GPU/CPU 消耗，進入全視窗 2D 編輯時完全暫停並隱藏。
  - **HTML5 `<canvas>` 虛擬化 2D 表格**：預設 `1,000 × 52` 格（可自動擴展），僅繪製可視區域，單幀耗時 `< 1 ms`。
  - **原生桌面體驗**：支援雙擊 `.tsheet`（相容舊 `.tbook`）開檔、`Ctrl+S` 原地存檔、原生檔案對話框，以及移除高負載毛玻璃模糊後的清晰介面。
- **Google 試算表操作手感、頁籤重新命名與儲存格樣式**：單擊即打字覆寫（支援 Windows 注音／CJK IME）、再點／雙擊／`F2` 游標編輯；雙擊底部 `Z` 分頁頁籤（或點擊作用中頁籤的鉛筆圖示）即可自訂名稱並同步更新 2D／3D 視圖；另支援字形、字級、粗斜體、字色、底色、框線與對齊方式（保存於 `.tbook.json`）。
- **Python 優先與按需刷新**：以 `r("A1:D4")` 撰寫公式與 Matplotlib／Seaborn 圖表，並用 `book` SDK 撰寫巨集；修改數據只標記過期，不會自動重算。

---

## 快速啟動（v2.0 Tauri 桌面版）

### 1. 安裝依賴

```powershell
# Python 科學核心（uv）
uv sync --directory python_core

# 前端與 Tauri CLI
npm install
```

### 2. 開發模式啟動或編譯原生 `.exe`

```powershell
# 啟動桌面開發模式
npm run tauri dev

# 編譯獨立原生執行檔
npx tauri build --no-bundle
```

編譯完成後的執行檔位於 `src-tauri\target\release\tensorsheet.exe`。

> 若 Windows PowerShell 執行原則阻擋 `.ps1`，請改用 `npm.cmd` 與 `npx.cmd`。

### 3. 設定雙擊 `.tsheet` / `.tbook` 直接開啟（選用）

執行使用者層級註冊腳本（不需系統管理員權限）：

```powershell
powershell -ExecutionPolicy Bypass -File .\register_file_association.ps1
```

---

## 簡單釋例

### 1. 稀疏 COO 座標寫入（自動升維）

在頂部 **COO** 列輸入 1-based 座標 `[d1, d2, d3, ...] = 數值`：

```text
[2, 1, 3] = 55.9              # 3D 抽屜：B 欄 (2)、第 1 列、第 3 頁 (Z=3)
[2, 1, 3, 4] = 55.9           # 4D：自動展開為 1D 抽屜列
[2, 1, 3, 2, 1, 1, 2] = 99.5  # 7D：遞迴展開第 3 層抽屜空間
```

### 2. Python 儲存格公式（`r()` 區間橋接）

將公式列切換為 `=py`（或儲存格開頭輸入 `=py `），並可直接拖曳框選 2D 表格插入 `r("...")`：

```python
# 計算當前分頁 A1:D4 的平均值
np.nanmean(r("A1:D4"))

# 跨分頁參照（Z=2）
r("A1#2") + r("D1")

# 將第一列作為欄位名稱，回傳 pandas.DataFrame
r("A1:C6", headers=True)
```

### 3. Matplotlib 圖表（浮動／停靠面板）

框選區間後點擊 **繪製選區**（或點擊 **+ 圖表**）：

```python
data = r("A1:D4")
fig, ax = plt.subplots(figsize=(5.6, 3.6), dpi=150)
im = ax.imshow(data, cmap="viridis", aspect="auto")
ax.set_xlabel("轉速 (RPM)")
ax.set_ylabel("扭力 (Nm)")
ax.set_title("渦輪效率熱力圖 (%)")
fig.colorbar(im, ax=ax, label="%")
fig
```

### 4. Python 巨集（`book` SDK）

開啟 **巨集面板** 即可執行跨分頁／抽屜批次腳本，Console 會即時顯示輸出：

```python
sel = book.get_selection()
ref = sel.get("range") or "A1:D4"
mat = book.get_range(ref)

mn, mx = np.nanmin(mat), np.nanmax(mat)
if mx > mn:
    book.set_range(ref.split(":")[0], np.round((mat - mn) / (mx - mn) * 100, 2))
    book.log(f"已正規化區間 {ref}，原範圍 [{mn:.2f}, {mx:.2f}]")
```

---

## 預設格式與範例檔

預設原生格式為 **`.tsheet`（UTF-8 JSON，Schema v2.0，向下相容 `.tbook` / `.tbook.json` v1.0）**，單一檔案保存維度軸、稀疏 COO 儲存格、共用 `styles` 樣式字典、Python 公式、圖表與巨集。另支援匯入／匯出 **`.csv`** 與 **`.npy` / `.npz`**。

[`examples/`](./examples) 內含以下範例活頁簿（可透過 `開啟` 按鈕或雙擊直接開啟）：
- `examples/blank_3d.tsheet`：空白 3D 活頁簿
- `examples/sample_3d.tsheet`：3D 寫入範例（`[2, 1, 3] = 55.9`）
- `examples/sample_4d.tsheet`：4D 自動展開抽屜列範例（`[2, 1, 3, 4] = 55.9`）
- `examples/pressure_temp_5d_wall.tsheet`：5D 抽屜牆範例（`Pressure × Ambient Temp`）
- `examples/turbine_6d_lut.tsheet`：6D 渦輪效率查表範例（含公式、圖表與巨集）
- `examples/tensordrawer_6d_turbine.tsheet`：完整 `2×2×2×5×6×6`（1,440 格）TensorDrawer 6D 渦輪效率場
- `examples/sample_7d_recursion.tsheet`：7D 遞迴第 3 層抽屜範例（`[2, 1, 3, 2, 1, 1, 2] = 99.5`）

---

## 快捷鍵

| 快捷鍵 | 功能 |
| :--- | :--- |
| `Ctrl+O` | 開啟 `.tbook.json`、`.csv`、`.npy`、`.npz` |
| `Ctrl+S` / `Ctrl+Shift+S` | 原地存檔 / 另存新檔 |
| `Ctrl+Z` / `Ctrl+Y` (`Ctrl+Shift+Z`) | 復原 / 重做（支援批次修改與巨集整批復原） |
| `Ctrl+B` / `Ctrl+I` | 切換選取儲存格粗體 / 斜體 |
| `Ctrl+Enter` | 執行當前 Python 公式或圖表程式碼 |
| `Enter` / `Tab` | 提交編輯並往下／往右移動（`Shift` 為反向） |
| `F2` | 進入選定儲存格游標編輯模式 |
| `F9` / `Shift+F9` / `Ctrl+Shift+F9` | 刷新本頁 / 全部過期節點 / 強制重算全部 |
| `ESC` | 取消編輯／退出拾取模式／返回 3D 抽屜／返回上層 |
| `Ctrl+C` / `Ctrl+V` | 與 Excel / LibreOffice Calc 互通 TSV 區塊 |

---

## 執行後端測試

```powershell
uv run --directory python_core pytest -v
```

---

## 安全性與免責聲明

- **不可信任檔案警示**：TensorSheet 活頁簿（`.tsheet` / `.tbook` / `.tbook.json`）可內嵌可執行的 Python 公式、Matplotlib 繪圖腳本與巨集。雖然單純開啟檔案不會自動執行程式碼，但**按下刷新（`F9`）、渲染圖表或執行巨集時，會在本機 Python 環境中直接執行該程式碼**（風險等級等同於 Excel 啟用 VBA 巨集）。**請僅針對可信任來源的檔案執行刷新與巨集。**
- **免責聲明**：本軟體依「**現況（AS IS）**」提供，不提供任何明示或暗示的擔保（包含但不限於計算精確度、資料完整性或特定用途適用性）。進行重要資料處理或執行批次巨集前，請務必自行備份原始檔案。
