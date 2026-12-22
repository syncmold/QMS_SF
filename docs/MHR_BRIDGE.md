# QMS ⇄ MHR 串接通道 v1

蘇州版 QMS 的第一步：QMS 從 MHR 帶入單據資料，送出後把檢驗單號與判定回寫 MHR。蘇州還沒導入 MHR 時，QMS 照常手動填寫，不受影響。

**目前狀態（2026-12-17 使用者決定）**：填表頁和工作台的「Oracle 工單號」已打開，報告裡打工單號也會帶。只查工單（`qms_v_mhr_orders`），待驗單和出貨單從工作台的清單帶。開關是 `index.html` 的 `MHR_BRIDGE.open`，關掉就反灰。QMS 沒有直接連 Oracle：路徑是 Oracle → 橋樑 → `mhr_orders` → 檢視表；測試庫目前放的是 Oracle 測試區匯出的 14 張工單。線別來自 `mhr_orders.line`（`sql/QMS_MHR_02_order_line.sql`）。

**工單類別（2026-12-21）**：打工單號會一起帶出 Oracle 的工單類別（`CLASS_CODE`、`CLASS_DESC`，例：`NST_FG_AS` 成品裝配量產製令單）。MHR 取用 ERP 工單時存在 `mhr_orders.erp`（jsonb）的 `classCode`、`classDesc`，檢視表多兩欄 `class_code`、`class_desc`（`sql/QMS_MHR_03_order_class.sql`）。畫面上接在「已綁定 工單 …」後面、輸入時的候選清單也顯示；報告存在 `header.sf.mhr.woClass`／`woClassDesc`，Excel 最後一頁「補充欄位」列出。手動開的工單、待驗單沒有類別。目前只帶出和記錄，還沒有用它篩檢驗項目。

## 資料流

| 方向 | MHR 來源 | QMS 用在 | 檢視表／函式 |
| --- | --- | --- | --- |
| MHR → QMS | 待驗單 mhr_pending_insp | IPQC 首檢、巡檢、FQC 帶入料號、工單、線別、班別、製程、模具、生產數（帶進 AQL 批量） | `qms_v_mhr_pending_insp` |
| MHR → QMS | 工單 mhr_orders（含 ERP 指令單） | 用工單號帶入料號、客戶、線別、工單類別 | `qms_v_mhr_orders` |
| MHR → QMS | 出貨單 mhr_shipments | OQC 帶入客戶、SO、出貨數量（帶進 AQL 批量） | `qms_v_mhr_shipments` |
| MHR → QMS | 機種、機台、模具 | 客戶、機種、線別；之後做下拉選單 | `qms_v_mhr_products`、`qms_v_mhr_machines`、`qms_v_mhr_molds` |
| QMS → MHR | 檢驗單號、判定 | 待驗單 `qms_no`（MHR 視為已驗），出貨單 `oqc_no`、`oqc_result`、`oqc_src='qms'` | `qms_mhr_writeback()` |

## 權限與安全

- 檢視表只給有 QMS 權限的內部帳號，且只看自己廠區（`qms_profiles.site_code` 對 MHR 廠區主檔 `mhr_vendors.code`，MHR 資料存的是 `mhr_vendors.short`）。QMS 管理員看全部；供應商與未登入一律看不到。
- 回寫只能寫上表那幾個欄位。待驗單已結案、作廢或已有單號的不覆蓋；出貨單已有人工 OQC 判定的不覆蓋。每次回寫都記在 `qms_mhr_bridge_log`。
- QMS 判定對應：PASS、ALERT → 合格；REJECT → 不合格。

## 部署順序

1. 另開一個測試用 Supabase 專案，複製 QMS 與 MHR 的表結構（不要複製正式資料），執行 `sql/QMS_MHR_01_bridge.sql`。
2. 把 QMS 測試頁與 MHR-test 的 `SUPABASE_URL`／金鑰指向測試專案，跑一次：MHR 打待驗單 → QMS 帶入 → 送出 → MHR 看到 QMS 單號。
3. 驗收通過後，由負責人審過 SQL 再套用到正式專案。**不要直接在正式專案執行。**

## 降級行為

| 狀況 | QMS 畫面 |
| --- | --- |
| 檢視表未部署、網路或權限問題 | 按「帶入」時提示「讀不到工單資料，請手動填寫」；工作台清單說明原因，填表照常 |
| 查不到工單 | 提示「查無工單」，照常手動填寫 |
| 回寫失敗 | 檢驗單照樣存檔，右下角提示到 MHR 手動填 QMS 單號 |
| IQC 或供應商帳號 | 不顯示 Oracle 工單號 |

## 已知限制

- SQL 依 MHR v128-10 前端程式的欄位對應撰寫，已在本機 PostgreSQL 16 以模擬表驗證語法與權限；正式表欄位要在測試專案再比對一次。
- 管理員判斷依 QMS 程式：`account_type='admin'`（虛擬管理員）或 `qms_role='admin'`（個人帳號勾「全部」）。
- ERP 工單不帶客戶，客戶要靠 MHR 機種主檔；PPID 兩邊都還沒有。

## 正式表欄位核對（唯讀）

在正式專案的 SQL Editor 執行以下查詢，只讀系統目錄（表結構），不讀任何資料列、不做任何修改。把結果與 `sql/QMS_MHR_01_bridge.sql` 用到的欄位比對。

```sql
select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name in ('qms_profiles','mhr_vendors','mhr_orders','mhr_products','mhr_machines',
                     'mhr_molds','mhr_pending_insp','mhr_shipments')
order by table_name, ordinal_position;

select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid in ('public.qms_profiles'::regclass, 'public.mhr_shipments'::regclass,
                   'public.mhr_pending_insp'::regclass)
  and contype in ('c','p','u');
```
