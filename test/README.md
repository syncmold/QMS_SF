# QMS_SF 測試環境

給 PR 1（QMS ⇄ MHR 串接）試用，**不碰正式 Supabase**。

| 項目 | 內容 |
| --- | --- |
| 測試 Supabase | `qms-sf-test`（ref `rjxdicfvzmefzsuwhcwu`，東京，免費方案） |
| 建表＋假資料（新專案） | 依序執行 `TEST_00_schema.sql` → `../sql/QMS_MHR_01_bridge.sql` → `../sql/QMS_SF_*.sql`（照編號）→ `TEST_02_seed.sql`（可重複執行；要帶 `psql -v test_pwd="$QMS_TEST_PW"`） |
| 舊測試庫升級（261209 前建的） | `TEST_03_upgrade_vendors.sql` → `../sql/QMS_MHR_01_bridge.sql`（可重複執行，不動既有資料） |
| 測試版網頁 | `bash test/build-test.sh` → `dist-test/index.html`（正式 `index.html` 不改） |

## 本機開發（不碰蘇州的資料）

```bash
bash test/local.sh
```

啟動這台電腦自己的資料庫、產生「本機開發」版網頁，在 http://localhost:8790 打開；看資料表用 http://localhost:54323。改了程式跑 `bash test/local.sh build` 再重新整理；`reset` 清空重建；`stop` 停止。

- 需要：WSL（或 Linux）裡的 Docker，和 Supabase CLI（`~/.local/bin/supabase`）。帳號要在 `docker` 群組裡。第一次啟動會下載映像檔。
- 登入用下面的 `@test.local` 帳號，密碼自動產生在 `.env.local`（不進版控）。本機不接正式 QMS 的登入，工號登不進去。
- 本機版連到雲端、或蘇州版連到本機，`build-test.sh` 都會直接失敗。

## 登入

- **正式帳號**：工號或 Email＋SyncHub 密碼。網頁交給測試專案的 `oms-login` 後端
  （`supabase/functions/oms-login`，verify_jwt=false），由它問正式 QMS 的代驗後端 `qms-sso-login-v3`：
  密碼對不對、OMS 有沒有授權 QMS。不准進就顯示跟正式 QMS 一樣的原因；連不上一律擋下。
- **權限以正式 QMS 為準**：每次登入都把本人在正式 `qms_profiles` 的廠區、角色、跨廠範圍覆蓋到測試庫，
  在測試庫手改這些人的權限，下次登入會被蓋掉。要試別的角色請用下面的測試帳號。
- 對正式 QMS 只做登入、讀自己的權限、登出那張通行證，不寫 QMS 資料表（代驗後端自己的登入紀錄照常產生）。
- 正式 QMS 的供應商帳號與 `admin@id` 不經這條路，測試環境用不了正式密碼。

## 測試帳號（請用 Email 登入）

| 帳號 | 身分 | 看得到的 MHR 資料 |
| --- | --- | --- |
| `sf.qc@test.local` | 蘇州 SF 品檢（輸入：填表，不能匯入標準） | 只有 SF |
| `sf.lead@test.local` | 蘇州 SF 主管（刪除權限：可匯入標準、審核、核准） | 只有 SF |
| `sf.view@test.local` | 蘇州 SF 查詢 | 只有 SF |
| `gt.qc@test.local` | 觀音 GT 品檢 | 只有 GT（用來驗證廠區隔離） |
| `admin@id.syncmold.com.tw` | QMS 管理員 | 全部 |

密碼不在這個 repo。本機設環境變數 `QMS_TEST_PW`（四個測試帳號共用，向專案負責人索取）。
輪替時只改環境變數和測試 Supabase 裡的帳號，不要寫回任何檔案。

建帳號或重灌假資料時，讓種子檔從 psql 變數讀這個密碼：

```bash
psql "$TEST_DB_URL" -v test_pwd="$QMS_TEST_PW" -f test/TEST_02_seed.sql
```

`test/sf-report-test.js`（填五張報告）、`test/signoff-live-test.js`（簽核）、`test/std-live-test.js`（修改、刪除檢驗標準）、`test/audit-live-test.js`（匯入時存原檔、稽核紀錄）和 `test/form-no-live-test.js`（同時送出不撞單號）真的登入本機資料庫，先跑 `bash test/local.sh`。五支都讀 `QMS_TEST_PW`，沒設就會停；值在 `.env.local`。

## 假資料

- SF 工單：SF-WO-261201（兩個料號）、SF-WO-261205、SF-WO-261208
- SF 待驗單（pending）：PI-SF-0001 ～ PI-SF-0004；PI-SF-0005 已結案
- SF 出貨單：SF-SH-261210-01、SF-SH-261210-02、SF-SH-261212-01
- SF 料號規格：SF-HG-1001、SF-HG-1002、SF-BK-2001
- GT 對照組：GT-WO-261203、PI-GT-0001、GT-SH-261211-01

## 測試環境的假設（正式上線前要再確認）

- MHR 表只建了串接用到的欄位；廠區對照在 `mhr_vendors`：SF＝「富鴻齊(蘇州)」、GT＝「敬得(觀音)」（kind='in'），另有一家委外廠 OUT1（kind='out'，不對應任何 QMS 廠區）。
- 管理員：`account_type = 'admin'`，或個人帳號 `qms_role = 'admin'`（「⚫ 全部」）。
- 檢驗紀錄的權限是「登入就能讀寫」，比正式環境寬鬆；設定頁管的廠區、供應商、人員名單和帳號資料 `qms_profiles` 只有系統管理員名單 `qms_sf_sysadmins` 上的人能改（2026-12-21 起，名單只能用 SQL 改；`admin@id` 測試帳號不在上面，要用它測設定頁得先加進去）。報告的簽核只能用 `qms_sf_sign()`（`sql/QMS_SF_06_signoff.sql`），規則測在 `test/permission-db-test.js` 的「簽核」、畫面在 `test/signoff-ui-test.js`。改權限要跑 `test/permission-db-test.js`；MHR 表跟正式一樣只能經 `qms_v_mhr_*` 檢視表讀。
- 設定頁的「不看角色的名單」要先執行 `sql/QMS_SF_11_name_lists.sql`（只新增一支讀取用的函式），沒執行會顯示「讀不到名單」。發布到 `main` 之前，雲端測試庫要先執行。
- 稽核紀錄（2026-12-28 起，`sql/QMS_SF_09_audit_log.sql`）：只有 `qms_sf_sysadmins` 上的人看得到，網頁和資料庫都擋。匯入的原檔放在不公開的 Storage 空間 `qms-sf-source`，檔名是內容的 SHA-256；沒有原檔就存不進標準。更早匯入的沒有原檔。規則測在 `test/audit-log-cases.js`（由 `permission-db-test.js` 執行），畫面在 `test/audit-ui-test.js`。
- 紀錄上了鎖，連 SQL 也改不了、刪不掉，實測留下的紀錄也一樣。本機要清就 `bash test/local.sh reset`；雲端測試庫要清，照 `QMS_SF_09_audit_log.sql` 開頭寫的做，做完要鎖回去。
- 12/28 以前建的本機資料庫沒有 Storage：先 `bash test/local.sh stop` 再 `bash test/local.sh`，並執行一次 `sql/QMS_SF_09_audit_log.sql`；或直接 `reset`。
- 人員管理（admin-users 後端）在測試環境不能用。
