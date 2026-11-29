# 台灣街景猜猜看

免費的台灣版 GeoGuessr：經典 / 縣市連勝（單選縣市時為鄉鎮連勝）/ 派對 / 對決，可移動或 NMPZ，可限時。
街景使用 Google 街景嵌入，不需要任何 API key 或信用卡。

## 本機試玩
在這個資料夾執行：
    python -m http.server 8000
然後開 http://localhost:8000 （直接雙擊 index.html 會讓連線功能失效）

## 上線給朋友玩（Netlify，免費）
1. 到 https://app.netlify.com/drop ，把整個資料夾拖進去
2. 把網址傳給朋友。多人模式按「複製邀請」會附上 ?room=房間碼

## 出題方式
js/bank.js 有約 3,600 個預先取樣的出題點，全部在 22 縣市市區/聚落的道路上（OpenStreetMap 道路資料），
所以不會出在山裡，開局不需要等待查詢。遇到畫面全黑（極少數沒有街景的點）可按 ⏭ 換一題。

## 檔案
- js/core.js  出題與計分
- js/ui.js    介面與單人模式
- js/net.js   多人連線：Firebase 即時資料庫為主線路，三台公開 MQTT 伺服器為備援；房主出題計分，支援斷線重連
- js/firebase-config.js  Firebase 專案設定（公開資訊，不是密碼）
- js/data.js  22 縣市、368 鄉鎮市區邊界與熱點
- js/bank.js  出題點（© OpenStreetMap contributors, ODbL）
- vendor/     Leaflet、MQTT.js、Firebase（app + database compat）
- _to_delete/ 舊版 Mapillary 用的檔案，可以直接刪掉
