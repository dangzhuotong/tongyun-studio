# Studio API 调试与 Agent 测试

桌面 API 面板、现有 Agent HTTP 和无界面命令共用 `studio-core::api_transport`。不启动 GUI、不开浏览器、不注册后台服务。断言、提取和链式执行复用前端 `apiRunner.ts` / `apiEnv.ts`，不执行集合脚本。

## HTTP / SSE / WebSocket

API 面板可选择协议。SSE 支持 GET/POST、UTF-8、多行 data、event、id；WebSocket 支持 ws/wss、自定义握手头、文本发送、文本接收及二进制 base64 展示。停止、切换请求/项目或离开面板会取消流；最长连接 300 秒，不自动重连。HTTP 可取消，默认总超时 15 秒。

传输默认校验系统 TLS，直连目标，不读系统代理，无隐式重定向。正文上限 1 MiB，HTTP 响应上限 4 MiB；截断或读取失败作为传输失败，不能进入断言/提取。流每条消息 1 MiB，保留末尾 256 条且总量有界。轮询 `dropped` 明确提示较早事件已移出缓冲。最多 32 个活动会话、64 个保留会话，已结束会话保留至 5 分钟或容量淘汰，调用者应及时轮询。WebSocket 不能覆盖协议保留握手头。

## 集合导入

粘贴 Postman v2.1 JSON 或 Bruno `.bru` 后先预览，再确认写入当前项目 `.tongyun/api-collections.json`。Postman 保留文件夹、禁用字段、继承的 Bearer/Basic/API Key、原始正文与 urlencoded；Bruno 保留 HTTP、查询参数、请求头、Bearer/Basic、JSON/text/XML。未支持的鉴权/正文请求明确跳过或拒绝；脚本、测试及集合变量给出警告，不执行、不自动改环境。现有 cURL、`.http/.rest` 入口保持可用。收藏 JSON 保留协议、断言、提取规则；`.http` 只表示 HTTP 文本，不承载流协议及测试规则。

## 共享测试策略

每个请求发送时捕获环境和规则；只有完整 2xx、全部启用断言通过、全部启用提取规则成功时整批更新运行变量。运行变量按环境隔离，同一环境跨 Tab 可用；切换项目时清空，不持久化。支持状态码、时延、响应头、JSON 字段和正文包含断言。JSON 字段支持原有点号/数组下标，以及 `/data/token` 形式 JSON Pointer。重复响应头不任取第一值提取；重复或非法变量名失败。保留现有 JSON 标量文本比较与对象序列化语义，未声称精确大整数断言。

## 无界面链式测试

先安装本仓已有 Node 依赖与 Rust 工具链；不会安装全局程序。命令在 Studio 仓根执行：

```sh
node scripts/api-test.mjs --help
node scripts/api-test.mjs --request /private/suite.json --dry-run
node scripts/api-test.mjs --request /private/suite.json
# 已有 Studio 桌面 Agent 服务时可显式复用其真实地址：
node scripts/api-test.mjs --request /private/suite.json --agent-url http://127.0.0.1:9100
```

默认通过 Cargo 构建/调用本仓 `studio-api` 无界面传输程序，不启动项目服务。输出 JSON，成功退出 0，配置/传输失败退出 2，断言/提取失败退出 4；失败时停止后续请求。输出包括原始响应和显式提取值，应存私有文件，不贴公开报告。

```json
{
  "variables": {"base": "http://127.0.0.1:8080"},
  "requests": [
    {
      "method": "POST", "url": "{{base}}/login", "headers": [], "body": "{}",
      "assertions": [{"id":"s","kind":"status","enabled":true,"name":"","expected":"200"}],
      "extractRules": [{"id":"t","enabled":true,"variable":"token","source":"body","path":"/token"}]
    },
    {
      "method": "GET", "url": "{{base}}/me", "headers": [["Authorization","Bearer {{token}}"]],
      "assertions": [{"id":"s","kind":"status","enabled":true,"name":"","expected":"200"}]
    }
  ]
}
```

Dry run 只验证本地输入与变量依赖，使用占位符模拟前序声明的提取值；不证明目标可达、凭据有效或断言会通过。CLI 不读桌面 Cookie、钥匙串或环境文件，不改输入文件。

## Agent HTTP / Hub 复用

沿用 Studio 启动时已有 loopback Agent 服务及 Host/Origin 防护，不新增端口、不注册 Hub 工具：

| 方法 | 路径 | 输入/结果 |
| --- | --- | --- |
| POST | `/api/requests/run` | `ApiRequest` → `{ok,response}`；仅传输，调用方使用共享策略判定断言 |
| POST | `/api/streams` | `ApiRequest` → `{ok,id}`，支持 http/sse/websocket |
| GET | `/api/streams/:id?after=N` | `{ok,snapshot:{events,done,dropped}}`，sequence 严格递增 |
| POST | `/api/streams/:id/send` | `{"text":"hello"}`，WebSocket 文本发送 |
| POST | `/api/streams/:id/stop` | 无正文，取消握手/读取/流 |

`ApiRequest` 字段：`method` 默认 GET、`url` 必填、`headers` 为二元组数组、`body` 可选、`protocol` 默认 http、`timeoutMs` 默认 15000（1..300000）。未知字段拒绝。HTTP `response` 为 `status,statusText,headers,body,latencyMs`，重复响应头保留。

Hub/其他 Agent 可使用既有本地代理能力调用这些路径；本次未向 Hub 服务注册新工具，也未假定远程网络可直接访问 loopback。

单独构建原始传输命令：

```sh
cargo build -p studio-core --bin studio-api
./target/debug/studio-api --dry-run < /private/transport.json
./target/debug/studio-api < /private/transport.json
```

输入 `{ "request": {"protocol":"websocket","url":"ws://127.0.0.1:8080","timeoutMs":5000}, "messages":["hello"], "maxEvents":1 }`。HTTP 输出单个 JSON；流输出 NDJSON 事件，达到消息数后停止。流错误退出 2。没有隐式读取桌面状态。

## 当前仍有差异

未实现 CurlGo 的持久 Cookie Jar、multipart 文件上传面板、草稿/最近历史的跨重启恢复、独立 API 机密保险库、全局请求头与可视化 API Key 选择器（API Key 可通过现有 Headers/Params 输入）。本次未实现 OpenAPI/Swagger；CurlGo 本次核对的公开源码也未提供此导入，不能将其列为已验证竞品差距。详见专项对照报告。
