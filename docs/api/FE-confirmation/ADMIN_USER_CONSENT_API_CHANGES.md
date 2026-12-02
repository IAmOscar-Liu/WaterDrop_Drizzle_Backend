# 用戶同意書管理 API：後台前端交接

日期：2026-12-02。後端分支：`feat/user-consent-management`。

本文件僅說明後台 FE。管理端全部使用 `/api/admin/user-consent`，並要求平台管理員的 Bearer access token；賣家、員工無法管理同意書。Swagger 位於 `/api-docs`。

## 環境與網域

開發後台為 `https://dev-admin.waterdropping.com`（VM port 9001），對應 API `https://dev-api.waterdropping.com`（5001）；測試後台為 `https://stg-admin.waterdropping.com`（9002），對應 API `https://stg-api.waterdropping.com`（4010）。BE CORS 已納入兩個後台來源。FE 採同來源 `/api` 代理，登入 Cookie 不需跨環境共用。正式環境尚未啟用。

## 平台管理員登入

新後台專案為同層的 `waterdrop-admin-client`。登入使用 `POST /api/admin/account/admin-login`，JSON body 為 `{ "email": "<admin email>", "password": "<password>" }`（兩欄必填，沿用既有登入驗證規格）。成功回應 `{ "success": true, "data": { "user": { "id": "...", "name": "...", "email": "...", "role": "admin", "status": "active" }, "token": "<access token>" } }`；`user` 其餘欄位同既有登入回應，並設定 HTTP-only refresh Cookie。

僅有效的平台管理員可登入。賣家／員工使用正確帳密仍回傳 `403 ADMIN_ROLE_REQUIRED`，不新增 session，也不設定 Cookie；錯誤帳密回傳 404，欄位驗證失敗回傳 400。既有 `POST /api/admin/account/login` 維持原行為。

前端重新整理時以 `POST /api/admin/account/refresh-token` 續期，再用 `GET /api/admin/account/me` 檢查角色；續期與登出沿用既有 session APIs。Access token 放於記憶體，API 使用 Bearer token。登入成功導向 `/dashboard`。

## 操作流程

1. 取得目前政策與 `policyRevision`。
2. 上傳 HTML，建立不可修改內容的草稿。
3. 預覽並確認內容。
4. 明確按下發布，送出版本 ID 與目前政策 revision。
5. 已啟用強制同意時，發布新版本會要求尚未同意該版的用戶重新同意。

上傳不等於發布。版本標籤不以字串大小排序；目前要求的版本由後端政策指標決定。已發布的舊版不得重新啟用；修正或回復舊內容時，請上傳為新版本後發布。

## API

所有請求附上 `Authorization: Bearer <admin_access_token>`。所有 JSON 成功回應維持 `{ "success": true, "data": ... }`。

| 方法與路徑 | 用途 |
| --- | --- |
| `GET /api/admin/user-consent` | 目前政策、強制同意開關與 revision |
| `GET /api/admin/user-consent/versions?page=1&limit=20&status=draft` | 分頁版本清單；`status` 可省略或為 `draft`、`published`；`limit` 1–100 |
| `POST /api/admin/user-consent/versions` | multipart 上傳草稿 |
| `GET /api/admin/user-consent/versions/{id}` | 單一版本資訊 |
| `GET /api/admin/user-consent/versions/{id}/preview` | 需授權的 HTML 預覽，非 JSON |
| `POST /api/admin/user-consent/versions/{id}/publish` | 發布指定草稿 |
| `PUT /api/admin/user-consent/enforcement` | 啟用／停用強制同意；操作會記錄稽核事件 |

政策回應的 `data`：

```json
{
  "policyRevision": 1,
  "enforcementEnabled": false,
  "currentVersion": {
    "id": "f39c9706-b068-53b4-a11f-e57cb8cafe07",
    "policyKey": "user-consent",
    "version": "2026-12-02.676e689570cf",
    "title": "水滴平台服務條款與會員積點回饋協議",
    "locale": "zh-TW",
    "documentUrl": "https://<existing-r2-public-domain>/consent/local-development/published/<id>/<sha256>.html",
    "documentSha256": "676e689570cf9b069e973a2cebb62e39a6e35ab5bdcedb28e98cee55c0c68b0f",
    "byteSize": 17800,
    "contentType": "text/html; charset=utf-8",
    "createdByAccountId": null,
    "publishedByAccountId": null,
    "createdAt": "<ISO-8601>",
    "publishedAt": "<ISO-8601>"
  }
}
```

尚未初始化時 `currentVersion` 為 null。草稿的 `documentUrl` 與 `publishedAt` 為 null；草稿加密金鑰及儲存物件 key 不會回傳。系統匯入的操作者 ID 為 null；後續管理端操作記錄實際管理員 ID。

清單回應的 `data` 為 `{ versions, page, limit, total, totalPages }`。上傳與單筆查詢回傳單一版本；發布及開關變更回傳政策。

## 上傳規格

使用 `multipart/form-data`，三個必填欄位：

| 欄位 | 規格 |
| --- | --- |
| `file` | UTF-8 `.html`，1 byte–2 MiB，完整 HTML/body 文件 |
| `version` | 1–80 字元，限英數、`.`、`_`、`-`；同一政策內唯一 |
| `title` | 去除前後空白後 1–200 字元 |

HTML 由平台管理員提供，非一般用戶上傳。文件需自包含；iframe、object、embed、form、base、外部資源元素及 meta refresh 會被拒絕。同意書僅需文字與 CSS；script 標籤、行內事件處理器與 javascript: URL 均會被拒絕。閱讀完成偵測由 Flutter 注入，不需要把 JavaScript 寫入 HTML。內容不可覆寫；上傳錯誤時請建立新版本。

上傳階段只將加密草稿存入既有 R2 bucket 的 `consent/` 目錄；發布前驗證內容 SHA-256，再建立公開的固定 HTML URL。FE 不需要 Cloudflare 憑證，也不應自行組合儲存 key 或直接覆寫文件。

## 預覽

以帶 Bearer token 的 fetch 取得 HTML，放入不允許腳本與同源權限的 sandboxed iframe。直接開新分頁不會自動附加 access token。後端預覽附帶 `Cache-Control: no-store` 與 sandbox CSP，停用文件腳本。預覽不會產生用戶同意紀錄。

## 發布與強制同意

發布 body：

```json
{ "expectedPolicyRevision": 1 }
```

成功後 revision 增加。對已是目前版本的重送為冪等；不重複發布或增加 revision。其他過期 revision 回傳 `409 CONSENT_POLICY_CHANGED`，請重新取得政策，再讓管理員確認操作。

啟用或停用 body：

```json
{ "enabled": true, "expectedPolicyRevision": 2 }
```

必須先發布版本才能啟用。修改開關時需送最新 revision；同值更新不增加 revision。停用不會刪除文件或同意紀錄。

目前 local 已發布初始版本，並於 2026-12-02 依要求啟用 App 測試：**`enforcementEnabled: true`**（啟用當時 revision 2；之後發布純文字／CSS 版本，目前 `policyRevision: 3`）。Oscar Lo 尚未同意目前版本，因此需要重新同意。其他環境未變更；正式啟用前需完成對應客戶端發布與版本相容處理。

## 錯誤處理

| HTTP／code | FE 處理 |
| --- | --- |
| `400 VALIDATION_FAILED` | 檢查檔案、必要欄位、UUID 與 revision 型別 |
| `401` | 依既有登入流程處理 |
| `403` | 僅平台管理員可管理 |
| `404` | 版本不存在 |
| `409 CONSENT_VERSION_EXISTS` | 版本標籤已存在，請使用新標籤 |
| `409 CONSENT_POLICY_CHANGED` | 政策已變更，重新載入後確認 |
| `409 CONSENT_VERSION_PUBLISHED` | 歷史已發布版本不能重新啟用，請建立新版本 |
| `409 CONSENT_OBJECT_CONFLICT` | 儲存物件內容衝突，不可覆寫 |
| `413` | 超過 2 MiB |
| `503 CONSENT_UNAVAILABLE` | 文件完整性或儲存設定異常，保留目前政策並顯示重試 |

其他儲存服務或資料庫異常依既有 `5xx` 錯誤契約處理。不要直接解析錯誤 message；使用 code、fieldErrors 與 requestId。

## 環境狀態

沿用 `waterdrop-storage-dev`（local/development）與 `waterdrop-storage-stg`（stg），在既有 images/videos 旁新增 `consent/`。只套用 local migration；development/stg 僅完成 HTML 物件上傳，未遷移或註冊其資料庫。部署後端至其他環境前需另行產生並套用該環境 migration。

## 舊欄位移除

用戶回應不再包含 `termsAcceptedAt`（包含聊天室巢狀用戶資料）。`users.terms_accepted_at` 已由後續 local migration 移除；版本化同意紀錄完整保留於 `user_consent_acceptances`，其 `acceptedAt` 是該版本的同意時間。舊 `POST /api/auth/terms-accepted-at` 已移除；同意流程僅使用版本化合約。
