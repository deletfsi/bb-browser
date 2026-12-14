# 在 ChatGPT 里使用 bb-browser

本分支基于上游 `bb-browser-v0.11.6`。个人 ChatGPT 插件连接独立的 OpenAI Secure MCP Tunnel。Windows 上的官方客户端启动 `dist/chatgpt.js`，再由这个入口访问已授权的本机 bb-browser 服务。它只接受指定的 B 站读取操作。代码改动不会自动从 GitHub 同步到运行中的进程。

## 先改哪个文件

| 要修改的行为 | 入口 |
| --- | --- |
| 字幕轨道选择、时间戳、分页和错误提示 | [subtitle.js](sites/bilibili/subtitle.js) |
| 增加 B 站功能，校验参数，修改 GPT 所见工具 | [chatgpt.ts](../packages/mcp/src/chatgpt.ts) |
| 修改登录态和页面范围 | 另行审查本机浏览器服务的授权范围。当前入口只使用 www.bilibili.com |
| 测试工具列表、参数校验和字幕翻页 | [check.mjs](check.mjs) |
| 构建独立入口 | [tsup.config.ts](../tsup.config.ts) |

## 在现有电脑上开发

在仓库根目录用 PowerShell 执行以下命令。已安装依赖时可以跳过第一行。

```powershell
pnpm.cmd install --frozen-lockfile --ignore-scripts
pnpm.cmd build
$env:BB_BROWSER_HOME = Join-Path $env:LOCALAPPDATA 'BiliMCP-ChatGPT\bb-browser\profile\.bb-browser'
node.exe chatgpt/check.mjs
node.exe chatgpt/check.mjs --live BV1sM4y1x7of
```

普通测试通过标准输入输出做 MCP 握手，不发出视频请求。加上 `--live` 后会读取指定视频第一分 P 的前两页字幕，每页两条，核对轨道和时间戳。请事先打开已经授权的 Chrome。若没有 B 站标签页，第一次实际查询会尝试在后台打开 B 站首页。

仓库带有自定义字幕适配器。其余九个适配器来自这台电脑上已安装的本地目录 `$env:BB_BROWSER_HOME\sites\bilibili`。新机器需要自行准备信任的适配器、仅允许 B 站的本机服务和隧道配置。单独克隆本仓库即可编译并离线检查字幕工具。实际读取要求本地 bb-browser 已在 127.0.0.1 上运行，且 `BB_BROWSER_HOME` 指向其运行目录。

## 加一个功能

1. 在 `chatgpt/sites/bilibili/` 添加一个 JS 文件。参考字幕示例，写入 @meta 和一个异步函数。名称和文件路径保持一致，域名固定为 `www.bilibili.com`，只读标记设为 true。
2. 在 `packages/mcp/src/chatgpt.ts` 的 `routes` 中增加同名条目，逐项声明 Zod 校验规则。键名、顺序和必选性要与 @meta 中的 args 一致。参数为字符串，目前最多四项。未登记的文件不会对 GPT 开放。
3. 只改已有 JS 逻辑时，下次调用会重新读文件。改动 TypeScript 时先执行 `pnpm.cmd build`，再重启专用连接。改动名称或参数后，在 ChatGPT 插件详情中刷新工具并重新测试。不要在运行中的构建目录直接编辑生成文件。
4. 依次调用 `site_list`、`site_info`、`site_run` 检查功能是否可见并验证输出。用 `pnpm.cmd test`、`pnpm.cmd lint` 和 `pnpm.cmd --filter @bb-browser/mcp exec tsc --noEmit` 检查项目。

### 示例

给 `site_run` 传入以下参数，读取第 1 分 P 从第 0 条开始的 20 条字幕。

```json
{"name":"bilibili/subtitle","args":["BV1sM4y1x7of","1","0","20"]}
```

继续读取时用返回的 nextOffset 更新第三个参数，直到其为 null。跨页核对 trackHash、分 P 和总条数。单页最多 120 条。视频没有可访问字幕时会返回原因，不会自动做语音转写。

## 连接和权限

- 在 [ChatGPT 插件](https://chatgpt.com/plugins) 添加自定义 MCP 服务器，选择个人工作区的专用隧道。当前 stdio 入口没有单独的 OAuth 流程。创建并安装后，用 @bb-browser 选择它。
- 仅对接 `dist/chatgpt.js`。通用的 `dist/mcp.js` 提供更广的浏览器操作权限。这里的插件只公开 site_list、site_search、site_info 和 site_run。
- 适配器会使用浏览器已有的登录状态。添加或替换适配器前应检查其访问的网站、返回字段和读写行为。readOnly 是声明，不能隔离不受信任的代码。
- 请将本机运行目录放在 Git 仓库之外。不要提交浏览器配置、Cookie、用户信息、日志、daemon.json、隧道编号和任何密钥。已授权的 Windows 本机启动程序将隧道运行凭据与插件进程隔开。
- [OpenAI 隧道说明](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [ChatGPT 自定义 MCP 说明](https://developers.openai.com/api/docs/guides/custom-mcp-server)
