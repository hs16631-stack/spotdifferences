老師的計謀（大家來找碴）：多人即時版

網址：/ 玩家（手機）　/screen 大螢幕　/host 主持人

部署（GitHub + Render）
1. 把這個資料夾「裡面」的所有檔案上傳到 GitHub repository 最上層
   （打開 repository 首頁要直接看到 server.js、package.json、public、assets、vendor）。
2. Render：New > Web Service > 選該 repository
   Runtime Node / Build: npm install / Start: node server.js / Free
3. Render > Environment 新增 HOST_PIN = 你的主持人密碼（不要寫進程式或上傳到 GitHub）。
   未設定時，伺服器每次啟動會產生隨機密碼並顯示在 Render Logs。

流程：原圖 30 秒 → 標題圖 2 秒 → 找碴 60 秒 → 公布前三名與找碴王頒獎
- 大螢幕第一次打開要點一下畫面，才會有音效並進入全螢幕。
- 計時與換階段都由伺服器控制，主持人頁、大螢幕、手機的倒數來自同一個時鐘。
- QR code 由伺服器依部署網址自動產生（/qr.svg），不需要外部網路服務。

安全設計
- 主持人操作需要密碼（HOST_PIN），密碼只存在 Render 的環境變數，不在程式碼裡。
- 密碼錯誤 10 次會暫時封鎖該 IP；每個 IP 每分鐘有請求上限。
- 玩家點擊在伺服器端判定，答案座標在遊戲結束前不會傳給玩家；第二張圖在標題圖之前無法下載。
- 玩家名字限 12 字，最多 300 位玩家，頁面輸出皆做跳脫處理，並加上安全標頭（CSP 等）。
- 不收集個資，資料只存在伺服器記憶體，重啟即清空。

第三方程式：vendor/QRCode 為 Kazuhiko Arase 的 QRCode for JavaScript（MIT 授權），授權說明見 vendor/QRCode/LICENSE.txt。
