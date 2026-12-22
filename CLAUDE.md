# Claude Code

兩條長期分支：`develop` 是開發版（Vercel），`main` 是給蘇州用的測試站（GitHub Pages）。

- 平常從 `develop` 開分支，PR 併回 `develop`。不要直接推 `develop` 或 `main`。
- 要給蘇州更新時，開 `develop` → `main` 的 PR，用 merge commit 併（不要 squash，否則兩條會分岔）。`main` 有分支保護，CI 綠了才能併。
- 開發用這台電腦自己的資料庫：`bash test/local.sh`（見 `test/README.md`）。雲端測試庫 `qms-sf-test` 是蘇州在用的，不要拿來試東西。
- 改資料庫結構：先在本機庫驗證，再套到雲端庫；套用時 `main` 上的舊版也要還能用。

- 併進 main 之前要綠：workflow `test` 的 job `pages`，以及 workflow `secret-scan` 的 job `secret-scan`。
- `main` 上的 `test` 通過後，workflow `publish` 才發布到 GitHub Pages，並當場檢查。job 不可以改名叫 `pages`，會和必過檢查撞名。
- 併進 develop 之後，workflow `deploy-check` 的 job `deploy-check` 會檢查 Vercel（push 到 develop）；每天兩個站都查。它不在 PR 上跑；不要把它設成 PR 的必過檢查，否則 PR 會一直等。

不要把密碼、token、service-role key 寫進任何會進版控的檔（文件、seed SQL、測試都算）。用環境變數或 GitHub secret。程式裡只允許 `sb_publishable_` 公開金鑰。

不要再複製整頁 HTML 當版本快照。發版和退版都用 git tag。唯一留檔的對照快照在 `archive/`。
