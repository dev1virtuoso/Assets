# Shopping MVP · 科技商品購物決策

一個可實際運行的科技商品購物決策 MVP：使用者用自然語言描述需求，系統先判斷購物意圖、抽取受控槽位，再用 **SQLite** 商品資料庫做硬約束過濾與 BM25／向量混合召回，以 **clef-flash** 評分與覆核，最後由 **qwen3.5:9b** 產生有證據支撐的繁體中文推薦。

> **LLM 做理解與決策輔助，SQL 資料庫做商品事實與過濾，檢索結果驅動生成，低信心時先追問。**

![Shopping MVP 首頁](docs/home.png)

## 1. 快速開始

需求：macOS（本機以 Apple Silicon 驗證）、Node.js **22.5+**（使用內建 `node:sqlite`，實測 24.21）、Ollama 0.40+。

```bash
# 1) 模型
ollama pull clef-flash
ollama pull qwen3.5:9b-mlx
ollama pull bge-m3

# 2) 啟動（不需要 npm install，零第三方套件）
cd shopping-mvp
node server.js
# 或 npm start / pnpm start

# 3) 打開瀏覽器
open http://127.0.0.1:8787
```

第一次啟動時會自動建立 `data/shopping.db` 並寫入 42 個商品；之後所有商品查詢都讀 SQLite，不再依賴程式碼中的 seed 陣列。也可以手動操作資料庫：

```bash
node scripts/seed-db.mjs          # 空 DB 才 seed，否則不覆蓋
node scripts/seed-db.mjs --reset  # 清空 products 並重新 seed
```

預設模型：

| 角色 | 模型 | 說明 |
|---|---|---|
| 決策模型 | `clef-flash` | Ollama `/v1/systemone` 的 `noul` / `choice` / `score` |
| 生成模型 | `qwen3.5:9b-mlx` | Qwen 3.5 9B 的 MLX 封裝，本機輸出速度較快 |
| 向量模型 | `bge-m3` | 多語 embedding，只負責向量召回 |

若要嚴格使用未加 MLX 後綴的 `qwen3.5:9b`：

```bash
CHAT_MODEL=qwen3.5:9b node server.js
```

兩者同為 Qwen 3.5 9B；UI 健康狀態會顯示實際載入的模型名稱。

### 環境變數

可參考 `.env.example`；本專案直接讀取 shell 環境變數，不使用 dotenv。

| 變數 | 預設 | 用途 |
|---|---|---|
| `PORT` | `8787` | Web/API 埠 |
| `HOST` | `127.0.0.1` | 監聽位址 |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Ollama 服務 |
| `DECISION_MODEL` | `clef-flash` | clef 模型 |
| `CHAT_MODEL` | `qwen3.5:9b-mlx` | 生成模型 |
| `EMBEDDING_MODEL` | `bge-m3` | 向量模型 |
| `SHOPPING_DB` | `data/shopping.db` | SQLite 檔案路徑 |
| `RERANK_K` | `4` | 進入 clef score 的候選數 |
| `FINAL_K` | `3` | 最終顯示與生成的候選數 |
| `SHOPPING_INTENT_THRESHOLD` | `0.55` | 購物意圖門檻 |
| `ANALYTICS_RETENTION_DAYS` | `180` | 分析事件與 Demo 購買紀錄的保留天數 |
| `INSIGHTS_K_ANONYMITY` | `5` | 商家洞察分組的最小訪客人數（最低強制 3） |
| `PRIVACY_POLICY_VERSION` | `2026-12-21-v1` | 同意紀錄所屬的政策版本 |

## 2. 這個 MVP 包含什麼

- **SQLite 商品層**：`data/shopping.db` 的 `products` 表，42 個科技商品；商品表結構與範例 SQL 見 [`data/schema.sql`](data/schema.sql)。
- **全部商品都是科技類**：筆電、手機、耳機、智慧手錶、平板，共 5 類。
- **真實科技品牌與型號**：Apple、ASUS、Acer、Dell、Lenovo、HP、MSI、Razer、Microsoft、Samsung、Google、Sony、Xiaomi、Bose、Sennheiser、Anker、Marshall、Garmin、Amazfit。沒有虛構的品牌或商店名；程式只自稱 Shopping MVP。
- **購物意圖判定**：clef-flash `noul`，低信心先確認，非購物走導引；純回饋／情緒訊息（例如「我不喜歡這」「太貴了」）由規則判定為 `feedback`，不進入購物流程。
- **需求槽位抽取**：qwen3.5:9b 以 JSON Schema 抽取品類、預算、數量、產地、受控偏好、場景、對象、顏色、排除條件；clef-flash `choice` 對品類、產地、對象、主要場景做受控分類。
- **規則校驗**：只保留使用者明確提到的偏好、場景、必要功能與目標對象（例如「商務筆電」不會被當成「商務人士」），避免模型過度推論。
- **澄清策略**：缺品類、或只有品類而沒有預算／用途／偏好時先追問；chips 可直接點選。
- **硬約束過濾**：品類、庫存、預算上下限、產地、必要功能、指定顏色、排除材質／產地／品牌／顏色；全部先於向量檢索。
- **混合召回**：BM25（中文 unigram＋bigram、英文詞）＋ bge-m3 向量，以 RRF 融合；向量有磁碟快取。
- **clef-flash 重排**：對輕便、效能、長續航、螢幕素質、相機、性價比、商務感、耐用、外觀、安靜、舒適、大容量、送禮等 rubric 評分；加權彙總。
- **硬約束覆核**：最終候選再由 clef-flash `noul` 覆核；規則過濾仍是權威。
- **證據化生成 + guard**：只能引用最終候選的價格、庫存、促銷、規格與 clef 評分；會擋掉候選以外的品牌／商品、金額／庫存、錯誤的候選數量（例如只有 2 款卻說「三款」）、候選多於 1 款時聲稱「唯一符合」、近似選項語句等。
- **無完全匹配**：不硬推。明確說明沒有完全符合的商品，顯示最接近選項與未符合的條件，並提供放寬建議。
- **Qwen 完整輸出**：聊天輸入框上方有可收合的「Qwen 完整輸出」面板，預設收起；展開可看每回的需求抽取完整 JSON、生成內容與原始輸出，即使 guard 退回模板也看得到 Qwen 當回真正的原始輸出。
- **多輪**：session 保存最近 20 則訊息與上一輪結構化需求；追問回覆、追加或放寬條件會合併成新的完整需求。
- **可觀察性**：每個決策有 trace（意圖、槽位、硬條件、計數、clef 評分、覆核、Qwen 原始輸出、模型耗時、降級紀錄），寫入 `data/logs/traces.ndjson`。
- **自願式第一方分析**：首次載入有明確的同意橫幅；未同意時不寫入分析事件。「隱私」中心可撤回同意、自填性別／年齡層／國家地區、查看自己的觀看與 Demo 購買紀錄、下載匯出檔及刪除分析資料。
- **隱私優先的商家洞察**：只顯示已同意訪客的聚合統計（熱門商品、品類、轉換、自填人口統計、IP 粗略地區）；沒有個別訪客明細，人口與地區分組低於 K 門檻會被隱藏。原始 IP 不落盤，國籍不由 IP 推斷。
- **離線評估**：`data/eval_set.jsonl` 240 筆合成標註案例，量測意圖、槽位 F1、模式、Recall@3、Top-1、NDCG@3、硬約束滿足率與延遲；UI「離線評估」讀取報告。

## 3. 系統流程

```text
使用者訊息
   │
   ▼
[1] 購物意圖判定  clef-flash noul
   │  非購物 ──► 導引（不呼叫生成模型）
   ▼
[2] 需求槽位
   ├─ qwen3.5:9b：JSON Schema 自由文字抽取
   └─ clef-flash choice：品類／產地／對象／場景
   │  受控詞表＋規則校驗（目標對象、場景、必要功能、產地）
   ▼
[3] 澄清決策  缺品類／需求過寬 ──► 追問＋quick replies
   ▼
[4] SQLite 商品讀取
   │  products 表 → in-memory corpus
   ├─ 硬約束過濾（JS 規則，使用 SQL 載入的同一批商品）
   └─ BM25 + bge-m3 向量召回（RRF）
   ▼
[5] clef-flash score 重排
   ▼
[6] clef-flash noul 硬約束覆核
   ▼
[7] qwen3.5:9b 生成 → guard → 證據化模板（如需要）
   ▼
推薦卡／追問／近似選項；Qwen 原始輸出可展開查看
```

## 4. SQLite 商品資料層

`src/database.js` 提供 `ProductRepository`：

```js
const repo = new ProductRepository();
repo.init();                 // 建 schema、空 DB 自動 seed、載入 products
repo.count();                // 42
repo.countsByCategory();     // { laptop: 10, smartphone: 10, ... }
repo.query({ category: 'laptop', maxPrice: 40000, inStockOnly: true });
```

`products` 表（完整 DDL 在 [`schema.sql`](data/schema.sql)）：

| 欄位 | 說明 |
|---|---|
| `id`, `name`, `brand`, `category` | 商品識別、真實型號、品牌、科技品類 |
| `price`, `original_price`, `stock`, `promo` | 金額（TWD）、庫存、促銷 |
| `origin` | 生產地（供產地硬條件／排除條件） |
| `materials_json`, `material_label` | 材質 id 陣列與展示文字 |
| `colors_json`, `features_json`, `target_users_json`, `use_cases_json`, `styles_json` | 受控標籤欄位，以 JSON 儲存 |
| `rating`, `review_count`, `warranty_months`, `weight_g` | 品質與規格事實 |
| `specs_json`, `description` | 額外結構化規格與說明 |
| `created_at`, `updated_at` | 稽核時間 |

- `data/schema.sql` 是 schema 的單一來源，`database.js` 啟動時直接讀取它。
- 可透過一般 SQL 修改商品；重啟服務後重新載入。`/api/catalog` 也提供簡單的 SQL 篩選查詢。
- 目前 42 筆商品的 BM25 與向量索引建在記憶體中（由 SQLite 載入）；若規模變大，可把 BM25 換成 SQLite FTS5（關鍵詞）、向量換成外部向量索引；商品儲存層與 API 不需改。
- seed 陣列只在資料庫不存在時使用；實際執行時的商品來源是 SQLite。

### 新增／修改商品

```sql
-- 直接修改庫存
UPDATE products SET stock = 9 WHERE id = 'laptop-03';

-- 新增商品（欄位可依 schema 填寫）
INSERT INTO products (id, name, brand, category, price, stock, origin, features_json, description)
VALUES ('laptop-11', 'My New Laptop', 'ASUS', 'laptop', 41900, 8, '台灣', '["quick_charge"]', '...');
```

或修改 `src/catalog.js` 後執行 `node scripts/seed-db.mjs --reset`。

## 5. 受控詞表與商品事實

定義在 [`src/vocab.js`](src/vocab.js)：

- 品類：`laptop` 筆電、`smartphone` 手機、`headphones` 耳機、`smartwatch` 智慧手錶、`tablet` 平板。
- 必要功能：`waterproof`、`noise_cancelling`、`quick_charge`、`stylus`、`cellular`、`discrete_gpu`、`touchscreen`。
- 軟偏好：`lightweight`、`performance`、`battery`、`display`、`camera`、`value`、`business`、`durable`、`style`、`quiet`、`comfortable`、`large_storage`、`gift`。
- 場景：`work`、`study`、`gaming`、`creative`、`travel`、`commute`、`calls`、`fitness`、`home`、`outdoor`、`photography`。
- 對象：學生、上班族、商務人士、創作者、遊戲玩家、運動愛好者、旅行者、兒童、長者。
- 材質：鋁合金、鈦金屬、玻璃、塑膠、不鏽鋼、皮革、織布、矽膠、陶瓷、碳纖維。
- 產地：台灣、日本、中國、德國、美國、越南、韓國、印度、馬來西亞、泰國、墨西哥、義大利。
- 顏色：黑、灰、白、藍、綠、米、棕、粉、紅、銀、黃、紫、金。

所有品牌與型號都是真實消費科技品牌／型號，**用於 demo 目錄**；價格、庫存、評分、促銷是示意資料，不是即時報價或官方資料。商品圖片為程式繪製的 SVG 圖示。

## 6. 關鍵實作

### 6.1 意圖、槽位與校驗

- `noul` state 包含最近對話、當前訊息、是否正在等待澄清與上一輪需求摘要。
- 意圖 < 0.32 → 非購物；0.32–0.55 → 先確認；≥ 0.55 → 進入流程。
- **不因「正在等待澄清」而降低門檻**：17% 就是未達 55%，不會被當成購物意圖。純回饋／情緒訊息（例如「我不喜歡這」「我不喜歡你」「太貴了」「不要這款」）由確定性規則判定為 `feedback`，即使 noul 給出高分也不進入購物流程；但「我不喜歡黑色，想要白色」這類帶有明確新條件的句子仍會進入購物流程。
- 品類缺失 → 先問品類；只有品類、沒有預算／用途／偏好 → 先問預算與用途。
- qwen 的自由槽位抽取後，由受控詞表與確定性 parser 做高風險校驗：目標對象、場景、軟偏好、必要功能、正／反產地；避免「商務筆電→商務人士」、「送人→商務人士」、「要中國製被同時放進 not_origin」等錯誤。
- 意圖或模型失敗時有降級：關鍵詞規則、確定性 parser、模板回答。

### 6.2 查詢與召回

- 中文分詞：連續漢字片段產生 unigram 與 bigram；英文用詞。
- BM25：`k1=1.5, b=0.75`；額外加入各品類別名（例如 `筆電 / 筆記型電腦 / laptop`）。
- bge-m3 向量：商品向量快取在 `data/cache/embeddings.json`，查詢向量即時計算。
- RRF 融合（`k=60`）；向量不可用時退回純 BM25 並標示降級。

### 6.3 重排與覆核

- `RERANK_K=4`，最多 3 個候選進最終卡片。
- 評分只針對明確提到的軟偏好、場景、風格與對象；重複概念只算一次。
- 最終候選由 clef-flash `noul` 做第二層硬約束覆核；規則過濾仍是權威。
- 可選 `node scripts/precompute-scores.mjs` 把 clef 分數離線快取；未命中時仍即時呼叫 clef，完整預熱在 M2 Max 上很慢，所以不預設附完整快取。

### 6.4 Qwen 完整輸出

- 回應的 `qwen` 欄位保存：
  - `extraction.raw`：qwen 需求抽取的完整原始 JSON；
  - `generation.raw`：qwen 生成回應的完整原始內容；
  - `generation.answer`、`generation.guard`、`generation.usedFallback` 等中繼資料。
- 歷史紀錄也會包含 `decision.qwen`，方便事後追查 guard 退回的原因。
- UI 的「Qwen 完整輸出」面板在聊天輸入框正上方，標題列右側有箭嘴；**預設收起**，點擊展開。面板會同時顯示需求抽取 JSON 與推薦生成內容／原始輸出；guard 退回模板時，仍會顯示 Qwen 這回真正的原始輸出，不會被模板覆蓋。
- 面板位於 composer 上方，不會取代商品卡或最終回答；最終回答仍以證據 guard 的結果為準。

### 6.5 生成與 guard

- 生成 JSON：`{ "answer": "..." }`；system prompt 限制只能引用 `final_candidates`。
- `guardAnswer` 檢查：
  - 候選以外的品牌或商品名稱；
  - 候選、預算與原價以外的金額；
  - 候選以外的庫存件數；
  - 聲稱的「幾款」數量大於實際候選數；
  - 候選多於 1 款時聲稱「唯一符合／只有一款符合」；
  - `no_match` 時未如實揭露，或把近似品說成「都符合硬條件」；
  - `recommend` 時誤用「沒有完全符合／尚未符合／最接近的選項」。
- 失敗時退回 `fallbackAnswer`，仍只包含最終候選與 clef 分數。
- 生成 prompt 的 evidence 包含 `candidate_count`，降低 Qwen 多算候選數的機率。

## 7. Web UI

- **選物對話**：hero 科技範例、對話氣泡、快速回覆、商品卡、可展開完整證據、Qwen 完整輸出面板、輸入框。
- **決策透視**（右側）：意圖、約束 chips、檢索漏斗、最終候選、九階段狀態、耗時、原始決策 JSON。
- **決策紀錄**：本機 trace、平均／P95 延遲、模式統計、商品與決策 JSON（含 Qwen 原始輸出）。
- **離線評估**：最新報告指標、分類別表現、方法與限制。
- **隱私**：右上角「隱私」開啟同意與個人資料中心；首次載入的同意橫幅可選擇「只保留必要功能」或「允許分析」。
- **商家洞察**：新的導覽頁，顯示同意訪客的聚合事件、熱門商品、品類、轉換率、自填人口統計與 IP 粗略地區；不含個人明細。商品卡有「記錄購買（Demo）」按鈕，只在同意分析後出現。
- 響應式：<1060px 收起右側面板；<820px 單欄；商品卡手機單欄。

![Shopping MVP 推薦結果](docs/chat.png)

Qwen 完整輸出面板預設收起，展開後可查看抽取 JSON、生成文字與原始輸出：

![Qwen 完整輸出](docs/qwen.png)

## 8. 隱私、同意與商家洞察

這一層的目標是讓商家能從**已同意訪客**的第一方行為資料得到決策依據，而不是建立規避使用者的追蹤。設計與使用者權利完整說明見 [`PRIVACY.md`](PRIVACY.md)。

### 8.1 會收集什麼、不收集什麼

| 資料 | 收集方式 | 是否可選 |
|---|---|---|
| 商品曝光（`product_impression`） | 同意後，助理回傳商品卡時由前端送往 `/api/analytics/events` | 只有同意分析才會記錄 |
| 商品查看（`product_view`） | 同意後，點開「查看完整證據」時記錄；同一張卡只記一次 | 只有同意分析才會記錄 |
| Demo 購買（`analytics_purchases`） | 同意後，按「記錄購買（Demo）」；伺服器由 SQLite 商品價格計算金額 | 只有同意分析才會出現按鈕 |
| 性別、年齡層、國家／地區 | **可選自填**，在「隱私」中心儲存 | 不填也不會影響使用 |
| IP 粗略地區 | 同意時由 edge header 推估（`cf-ipcountry`、`x-vercel-ip-country`、`cloudfront-viewer-country`、`x-country-code`），本機／私人網路記為 `local`，無法解析記為 `unknown` | 只有同意分析才會記錄 |
| 同意紀錄 | 每次允許／撤回寫入 `analytics_consent_log`（決策、時間、政策版本） | 撤回後記錄 `analytics=false` |

**明確不收集／不推斷：**

- 不把原始 IP 寫入 SQLite、log 檔或回應；也不呼叫外部 IP geolocation API。IP 只能用來推估非常粗略的網路地區，**不等於國籍**，因此本專案不從 IP 推斷國籍、族裔或語言。
- 不用名字、頭像或瀏覽行為推測性別、年齡、國籍；這些欄位只有使用者自填才有值。
- 不把原始對話文字、原始 IP 或個別訪客 ID 放進商家洞察。分析事件只有 `product_impression` 和 `product_view` 與商品 id；不記錄聊天內容。

### 8.2 同意流程

- 首次載入時，預設沒有任何分析同意；底部橫幅提供「只保留必要功能」與「允許分析」兩個同級選項，沒有預先勾選。
- 第一次選「只保留必要功能」時，瀏覽器只在 localStorage 記住選擇與訪客 id，**不向伺服器送出分析紀錄**。之後仍可從「隱私」重新允許。
- 只有伺服器收到 `POST /api/analytics/consent {analytics:true}` 後，事件與 Demo 購買 API 才會寫入資料。
- 「撤回分析同意」會停止寫入未來事件、立即清除已保存的 IP 粗略地區；先前已寫入的事件／購買仍會保留，直到使用者按「刪除我的分析資料」或保留期到期。撤回同意的訪客不會出現在商家洞察中。
- 使用者可以在「隱私」查看自己的最近觀看與 Demo 購買紀錄、自填資料、匯出 JSON，或刪除全部分析資料。

![隱私與個人資料中心](docs/privacy.png)

### 8.3 使用者資料權利與端點

| 權利 | 端點 |
|---|---|
| 查看同意狀態與自己的分析資料 | `GET /api/privacy/me?visitorId=...` |
| 下載自己的分析資料（JSON） | `GET /api/privacy/export?visitorId=...` |
| 刪除自己的分析資料 | `DELETE /api/privacy/me?visitorId=...` |
| 查看可選自填欄位與政策版本 | `GET /api/privacy/options` |
| 儲存自填資料 | `POST /api/privacy/profile` |

`visitorId` 是瀏覽器產生的隨機 UUID，只作為 pseudonymous key，不是帳號，也不是登入憑證。**目前的刪除功能只刪除分析資料**（事件、Demo 購買、自填資料、IP 粗略地區、同意紀錄）；本機的對話 session 與 `data/logs/traces.ndjson` 決策日誌屬於另一個服務運作紀錄，沒有和 `visitorId` 關聯，因此不會被此端點刪除。上線前應把這兩類資料的保存期限與刪除流程一起整合，見限制章節。

### 8.4 商家洞察

`GET /api/insights?days=30` 回傳：

- 同意且活躍的訪客數、商品曝光、商品查看、Demo 購買訂單／件數／金額、查看→購買轉換率。
- 熱門商品（曝光、查看、購買、營收）與品類表現。
- 自填性別、年齡層、國家／地區分佈。
- IP 粗略地區分佈（標示「不是國籍」）。

所有查詢都只納入目前 `analytics_consent=1` 的訪客；沒有任何個別 visitor row、原始 IP 或 trace。人口統計與 IP 地區分組使用 **k-anonymity**：少於 `INSIGHTS_K_ANONYMITY`（預設 5，最低 3）位訪客的分組不顯示，只顯示「已隱藏 N 個小樣本分組」。熱門商品是聚合的商品層級數字，不含訪客 id。

目前是 local MVP：`/api/insights` 尚未加上商家帳號／SSO 授權，僅適合本機展示；上線前必須加上獨立的商家身分驗證與最小權限。可選的自填資料是使用者主動提供，設計上不把敏感資料用來做自動化歧視或價格剝削。

![商家洞察](docs/insights.png)

*截圖以驗證用的示範訪客資料呈現；已於驗證後清除，不會留在目前資料庫。*

## 9. 離線評估

資料集：`data/eval_set.jsonl`，由 `scripts/build-eval.mjs` 以固定 seed 產生 **240 筆合成標註案例**：

- 37 筆非購物（問候、售後、客服、閒聊）
- 18 筆需要澄清（只有品類）
- 58 筆無完全匹配
- 127 筆可推薦

標註由同一個受控詞表、SQLite 商品資料與硬過濾規則推導，適合回歸測試，**不是**人工標註的線上基準。評估預設不生成文案（`generateAnswer=false`），聚焦理解、過濾、召回與排序；加 `--generate` 可檢查生成與 guard。

```bash
node scripts/build-eval.mjs

# 抽樣（分層）
node scripts/evaluate.mjs --limit 16 --stratified

# 全量（240 筆，會很久）
node scripts/evaluate.mjs

# 同時檢查生成與 guard
node scripts/evaluate.mjs --limit 16 --stratified --generate
```

報告存到 `data/eval-report.json`（UI 讀取），逐案細節在 `data/eval-results.json`。

| 指標 | 定義 |
|---|---|
| Intent accuracy | 以意圖機率 ≥ 0.55 預測有購物意圖，與標註比對 |
| Slot F1 | 核心槽位（品類、預算、產地、對象、必要條件、軟偏好、場景、顏色、排除材質／產地／品牌／顏色）微平均 |
| Mode accuracy | recommend / no_match / clarify / no_intent 是否完全一致 |
| Clarify accuracy | 標註為 clarify 的案例中確實先追問的比例 |
| Recall@3 / Top-1 | 前 3 名／第 1 名落在標註硬過濾合格集合的比例 |
| NDCG@3 | 二元相關性的 NDCG@3 |
| Hard satisfaction | 回傳的 exact 商品滿足標註硬約束的比例 |
| Avg latency | 每筆端到端耗時平均（不含 UI） |

最近一次執行（16/240 筆分層抽樣，關閉生成）：9 筆 recommend、4 筆 no_match、2 筆非購物、1 筆 clarify；資料庫為 `data/shopping.db`。

| 指標 | 結果 |
|---|---|
| Intent accuracy | 100% |
| Slot F1 | 100%（precision 100% / recall 100%） |
| Mode accuracy | 100% |
| Clarify accuracy | 100% |
| Recall@3 / Top-1 / NDCG@3 | 100% / 100% / 1.000 |
| Hard satisfaction | 100% |
| 平均／P95 延遲 | 41.5 s／82.8 s（不含生成） |

這是小樣本、合成標註的工程驗證，不能外推成線上效果。這一輪也抓到並修正了一個實際問題：模型把「智慧手錶」的「智慧」誤判成風格 `tech`，導致原本應該先追問的案例直接推薦；現在風格欄位改由明確關鍵詞校驗。

![離線評估](docs/eval.png)

正式決策仍需全量重跑、人工覆核與 A/B 測試；這個小型抽樣只用於工程驗證。

## 10. 測試

```bash
node --test tests/*.test.mjs
```

單元測試不需要 Ollama：目前 **20 項**，涵蓋中文分詞、BM25、SQLite repository 的 seed／SQL 查詢、硬過濾、近似選項原因、確定性 parser、正規化、回答 guard（含候選數量）、意圖門檻／回饋規則、fallback，以及分析同意、撤回、購買、匯出／刪除、k-anonymity 與 IP 粗略地區 helper。

手動／Playwright 煙霧測試（需要 Ollama 模型）：科技筆電推薦、Qwen 面板收合與展開、追問後補預算、非購物訊息、無完全匹配＋放寬條件、決策紀錄與評估頁；另外驗證了同意橫幅允許／拒絕、拒絕後零分析請求、Privacy 中心自填資料、商品曝光／查看、Demo 購買、匯出／刪除、k-anonymity 隱藏與商家洞察頁。

## 11. 專案結構

```text
shopping-mvp/
├── server.js                  # HTTP、SSE、靜態檔、SQLite 商品／分析／隱私 API、trace API
├── data/
│   ├── schema.sql             # products + analytics_* 表 DDL
│   ├── shopping.db            # SQLite 商品資料庫（首次啟動自動 seed）
│   ├── eval_set.jsonl         # 240 筆標註案例
│   ├── eval-report.json       # 最近一次評估
│   ├── eval-results.json      # 逐案細節
│   ├── logs/traces.ndjson     # 執行時產生
│   └── sessions/              # 執行時產生
├── src/
│   ├── config.js
│   ├── vocab.js               # 科技商品受控詞表
│   ├── catalog.js             # seed 商品定義（42 筆）
│   ├── database.js            # SQLite ProductRepository
│   ├── analytics.js           # 同意、事件、購買、匯出／刪除、聚合洞察（AnalyticsRepository）
│   ├── ollama.js              # /v1/systemone、/api/chat、/api/embed
│   ├── retrieval.js           # BM25、DenseIndex、RRF
│   ├── slots.js               # qwen schema + clef choice + 規則校驗
│   ├── filters.js             # 硬過濾、近似匹配
│   ├── scoring.js             # clef score / noul 覆核
│   ├── generation.js          # qwen 生成、guard、fallback
│   ├── sessions.js
│   └── pipeline.js
├── public/                    # index.html / app.js / styles.css
├── scripts/
│   ├── seed-db.mjs            # 建立／重置 SQLite（--reset）
│   ├── build-eval.mjs
│   ├── evaluate.mjs
│   ├── precompute-scores.mjs  # 可選 clef 分數快取
│   └── warm-embeddings.mjs
├── tests/core.test.mjs
├── tests/intent.test.mjs
├── tests/analytics.test.mjs
├── PRIVACY.md                 # 隱私與資料處理說明
├── docs/
└── README.md
```

## 12. API

| Method | Path | 說明 |
|---|---|---|
| GET | `/api/health` | Ollama、模型狀態、SQLite 統計、embedding index 狀態 |
| GET | `/api/catalog` | 查詢 SQLite 商品；支援 `category`、`brand`、`maxPrice`、`inStock=1`、`limit` |
| POST | `/api/chat` | 同步 JSON；body `{ message, sessionId? }` |
| POST | `/api/chat/stream` | SSE；`progress`、`result`、`error` |
| GET | `/api/traces?limit=25` | 最近決策與統計 |
| GET | `/api/eval` | 最近評估報告 |
| GET | `/api/privacy/options` | 政策版本、可自填欄位選項、K 門檻與保留天數 |
| POST | `/api/analytics/consent` | `{visitorId, analytics}`；寫入同意決定與粗略地區 |
| POST | `/api/analytics/events` | 批次商品曝光／查看事件；未同意時回 `accepted: 0` |
| POST | `/api/analytics/purchases` | Demo 購買；需同意，價格由 SQLite 商品表決定 |
| POST | `/api/privacy/profile` | 自填性別、年齡層、國家／地區；需同意 |
| GET | `/api/privacy/me?visitorId=...` | 自己的同意狀態、聚合計數與最近觀看／購買紀錄 |
| GET | `/api/privacy/export?visitorId=...` | 下載自己的分析資料 JSON |
| DELETE | `/api/privacy/me?visitorId=...` | 刪除分析資料（不含對話 session／trace） |
| GET | `/api/insights?days=30` | 商家聚合洞察；低於 K 門檻的人口／地區分組隱藏 |

SSE 範例：

```bash
curl -N http://127.0.0.1:8787/api/chat/stream \
  -H 'Content-Type: application/json' \
  -d '{"message":"預算 40,000 元以內，想找一台輕便的商務筆電，不要中國製","sessionId":"demo-session-0001"}'
```

最後的 `event: result` 內含 `products`、`decision`、`qwen`。`qwen.extraction.raw` 與 `qwen.generation.raw` 就是 Qwen 這一回的完整原始輸出，UI 的「Qwen 完整輸出」面板直接使用這兩個欄位。

## 13. 已知限制與下一步

- **延遲**：本機 9B 等級模型是真實成本。在 M2 Max 64GB 上一則完整推薦常見數十秒到兩分鐘，模型剛載入或同時有其他模型佔用 GPU 時更久。UI 有 SSE 階段進度，但最終文案不是 token streaming；Qwen 原始輸出在完成後才顯示。
- **商品資料**：42 筆 seed 商品以真實品牌／型號作為 demo；價格、促銷、庫存、評分為示意資料。上線應在每次請求即時查官方 API／ERP，而不是使用靜態 DB 快照。
- **SQLite 規模**：目前硬過濾、BM25 與向量都在載入後的記憶體資料上運作；數萬筆以上可把 BM25 換成 SQLite FTS5、向量換成獨立向量索引，或把硬過濾下推到 SQL（schema 與 repository 已提供基礎）。
- **沒有尺寸／容量硬槽位**：容量與尺寸目前是 `specs` 文字，沒有進入硬過濾；可再加 `storage_gb`、`screen_size` 等欄位。
- **品牌僅支援排除**：沒有「只要某品牌」槽位；`not_brand` 可自由輸入，正面品牌偏好未建模。
- **生成 guard 保守**：Qwen 偶爾會多算候選數或誤用近似語句，會退回模板；原始輸出可在 Qwen 面板查看。這保障正確性，但部分回覆會較制式。
- **合成評估集**：240 筆標註適合回歸，不是人工標註的線上基準；小樣本結果不能外推。
- **無帳號／購物車／結帳**：本 MVP 聚焦「理解 → 推薦 → 解釋」；「記錄購買（Demo）」只寫入分析用購買紀錄，不會扣庫存、收款或建立訂單。
- **商家頁尚未有獨立授權**：`/api/insights` 與隱私 API 沒有商家帳號、SSO 或角色權限；任何能連到這個 local 服務的人都可以讀取聚合洞察。上線前必須加上商家身分驗證、存取日誌與最小權限。
- **刪除範圍**：`DELETE /api/privacy/me` 刪除分析事件、Demo 購買、自填資料、IP 粗略地區與同意紀錄；對話 session 與 trace 日誌目前分開保存，沒有和 `visitorId` 關聯，因此不會一併刪除。要把「刪除我的資料」做成完整的資料主體權利流程，需把這兩類紀錄也納入。
- **IP 推測地區的限制**：目前只信任部署環境的 edge country header；直接連線且沒有 header 的公網 IP 會被記為 `unknown`，本機則為 `local`。沒有接外部 GeoIP API；若未來要接，必須先做隱私影響評估與供應商盡職調查，且不能把結果叫「國籍」。
- **法規遵循不是自動的**：同意橫幅、撤回、匯出與刪除是隱私工程基礎，不構成法律意見。上線前仍需依實際營運地區（例如台灣個人資料保護法、香港 PDPO、GDPR 等）補齊隱私政策、資料處理者合約、保存期限、跨境傳輸與客服流程。
- **Node 版本**：需要 Node 22.5+ 才有內建 `node:sqlite`；若環境較舊，可把 repository 換成 `better-sqlite3` 等相容驅動。

## 14. 設計取捨回顧

1. 商品事實存 SQLite，LLM 不作為唯一檢索層；品牌與價格由資料庫提供。
2. 硬約束先由資料庫／規則過濾，否定條件規則化。
3. 混合召回（BM25 + 向量），而不是只靠 LLM 或只靠向量。
4. clef 做意圖、分類、評分、覆核；qwen 做抽取與生成。
5. 低信心先追問，無完全匹配就誠實說。
6. 生成前後都有證據 guard；Qwen 的真實原始輸出不被隱藏，放在可展開面板中。
7. 每個決策都可追溯、可評估、可重跑。

---

MIT License。商品品牌與型號為其各自權利人的商標，本專案與品牌方無關；所有價格與庫存資料僅為 demo。
