# QMS 品質管理系統
信錦集團品質管理系統(IQC/IPQC/FQC/OQC/CPK)。
正式網址:https://qms.syncmold.com.tw/

## 這個 repo

蘇州版 QMS 的原始碼＋測試站。

測試檔裡的料號、工單、客戶、廠商都是假的；真的資料只放資料庫，不要寫進這個 repo。

- `index.html`：正式設定的 QMS 原始碼。**不要直接拿去當測試站**，它連的是正式資料庫。
- 蘇州用的測試站 https://syncmold.github.io/QMS_SF/ ＝ `main`（GitHub Pages，測試通過後由 workflow `publish` 發布）。
- 開發站 https://qms-sf-test.vercel.app ＝ `develop`（Vercel，推上去就更新）。
- 兩個站都用 `test/build-site.sh` 產生（`test/build-test.sh` 把連線換成測試 Supabase），只發布 `dist-test/`，連同一個測試資料庫。
- 登入、測試帳號、測試庫說明：`test/README.md`
