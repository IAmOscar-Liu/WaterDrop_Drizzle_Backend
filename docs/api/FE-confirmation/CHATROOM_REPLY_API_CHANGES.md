# 聊天室回覆 API：後台 FE 交接

日期：2026-12-02。實作已完成；本次僅執行 local migration `0129_brainy_talos.sql`。dev/stg 上線前需先部署並完成對應環境遷移。本文件只說明 seller/admin web，不含 App API。

## 發送回覆

`POST /api/admin/chatroom/sync/message/{chatRoomId}` 新增選填 `replyToMessageId`（UUID 或 null），指向同聊天室內已儲存的原訊息。現有 content、attachments、clientMessageId 行為保留；content 可為 null，但仍須有文字或附件。

```json
{
  "content": "回覆內容\n第二行",
  "replyToMessageId": "<original-message-UUID>",
  "clientMessageId": "<new-message-retry-UUID>"
}
```

省略／null 為一般訊息。不要傳入 `replyTo` 物件；摘要由伺服器產生。賣家／員工／平台管理員仍依現有權限存取聊天室，員工以 seller 身分發話。

同一筆訊息重試時，clientMessageId、文字、附件與 replyToMessageId 都須保持不變。改變回覆對象仍沿用相同 retry ID，回傳 `409 CLIENT_MESSAGE_ID_CONFLICT`。重複請求不新增訊息、事件或推播。原訊息不存在或屬於其他房間，回傳 `404 CHAT_REPLY_TARGET_UNAVAILABLE`；不要將失敗回覆自動改為普通訊息重送。

舊版 `POST /api/admin/chatroom/message/{chatRoomId}` 同樣接受 replyToMessageId，但維持原有不去重的發送行為。

## 訊息回應

發送、歷史、聊天室 lastMessage、`message.created` SSE 事件新增兩欄。一般訊息皆為 null：

```json
{
  "replyToMessageId": "<original-message-UUID>",
  "replyTo": {
    "id": "<original-message-UUID>",
    "senderType": "user",
    "contentPreview": "原文摘要\n保留換行",
    "attachmentCount": 1,
    "attachmentKind": "image",
    "available": true
  }
}
```

contentPreview 最多 200 Unicode 字元、不截斷 emoji surrogate pair。attachmentKind 為 image／video／file／null。附件型原訊息沒有文字時，前端顯示圖片／影片／附件標籤。摘要只保留一層，不遞迴顯示原訊息自己的回覆。

原訊息未在目前載入的頁面，回覆仍附有摘要，不需逐頁查詢。read 事件仍只帶原有 id/version/isRead patch，前端合併時須保留已有 quote。舊 SSE replay 事件可能沒有這兩欄，請以 null 處理。原訊息被物理刪除時 FK 會設為 null，不會刪除後續回覆；本次不新增收回／刪訊息功能。

## 點擊引用，跳到原訊息

新增 `GET /api/admin/chatroom/sync/history/{chatRoomId}/around/{messageId}?limit=20`。

limit 選填，預設 20，範圍 1–50。需 Bearer token、聊天室存取權、原訊息屬於相同有效聊天室。回應不會將訊息標記已讀。

```json
{
  "success": true,
  "data": {
    "targetMessageId": "<original-message-UUID>",
    "limit": 20,
    "messages": [],
    "olderCursor": "<opaque-or-null>",
    "newerCursor": "<opaque-or-null>",
    "hasMoreOlder": true,
    "hasMoreNewer": true
  }
}
```

messages 最多 limit 筆，包含目標，以 `(createdAt, id)` 新到舊排序。以原訊息為中心分配前後筆數；任一側不足時可能少於 limit，不會補抓所有中間頁面。

既有 `GET /api/admin/chatroom/sync/history/{chatRoomId}` 新增 `after`，並回傳 olderCursor／newerCursor／hasMoreOlder／hasMoreNewer：

- `before=olderCursor`：取邊界之前最近的一頁。
- `after=newerCursor`：取邊界之後最近的一頁；回傳仍新到舊。
- 不包含 cursor 指向的邊界訊息，避免重複。
- before／after 互斥，皆不可與 page／startAt／endAt 同用；錯誤組合回傳 400。
- cursor 含房間 ID、微秒 timestamp 與 message ID，須原樣傳回，不可自行產生。
- 原本 nextCursor 仍是往舊訊息的 cursor；日期篩選回應 nextCursor、olderCursor、newerCursor 均為 null，繼續使用 page 分頁。
- 一般歷史 limit 仍為 1–100（admin）；預設 20。

前端將歷史上下文與最新 SSE 列表分開存放。點擊原文後高亮該筆並提供「回到最新訊息」。查看舊歷史時不要因新 SSE 抵達就呼叫整房間 read；返回最新列表後再恢復原有已讀邏輯。

## 前端 UI

訊息操作提供回覆。輸入框上方顯示可取消的原文摘要，選取／取消不得清掉已輸入文字或附件。待發送與失敗訊息凍結各自的 reply target，不跟隨目前輸入框選擇。沒有 server ID 的待發送訊息不能成為回覆對象。

使用 multiline textarea 保留貼上／輸入的換行；Enter 發送、Shift+Enter 換行，中文組字期間 Enter 不發送。API content 傳實際換行字元，無需自行雙重 escape。

先上線後端，再啟用前端回覆操作。舊後端可能忽略新 request 欄位；不能只憑前端成功回應就假定回覆已建立。Swagger `/api-docs` 已同步更新。
