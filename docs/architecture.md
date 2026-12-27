# 架构与决策

> 活文档。只记长期模块边界、信任模型与架构决策（ADR）；不写函数名、行号或内部算法。`docs/dev/` 是只读历史快照。本票仅搭建壳与传输证据，不提前交付优化或存储业务。

## 分层

```
宿主界面（main / sidebar.panellist，共享 React）
                ↓ 双语与语义令牌
        client：工作台界面与交互
                ↓ 只经宿主认可的传输通道
shared：语言无关的接口契约和常量
        ↗                    ↖
server：配置与工具入口     评估与历史（后续票）
```

插件运行于宿主内，前端不能直接读写宿主配置或安装目录。业务只有预留名称与配置模式；壳不声称已有保存功能。宿主负责实例、错误隔离与主题。

## ADR-001：配置、隐私与版本边界

- 状态：**契约已定，持久化实现待对应业务票**。
- 设置只放四项顶层可热更新字段：方向、默认模板、最大输入字符数、历史保留。档位与评审模型属于工作台会话偏好。
- 持久化开启时按业务规则保留有限历史；隐私关闭只禁止新写入，不隐式清掉已有数据。写入与淘汰关联记录需要同一条串行边界。
- 输出与确认为新版本属业务行为，当前界面不可代表已实现。
- 没有业务密钥或用户数据写进客户端包。

## ADR-002：双端传输与唯一流式方案

- 状态：**已选定并锁定接口方向：非流式走连接层一元 RPC，流式走连接层受保护路由上的 SSE。** Web 已实测；Desktop 实机未安装、未验证，须在桌面里程碑用真实 Desktop 载体复测。未验证不等于已证明兼容，也不改变当前选型。
- 事实基线：2026-12-27 在 Windows、Node v26.15.1、真实宿主 0.3.0-rc.5 上，以独立临时 `DSH_HOME` 启动标准 HTTP/Connection 服务，经官方 Token 交换取得临时 Cookie 后探测。只发送固定无敏值，进程退出即销毁临时目录。传输原始记录在 [transport-web.json](./evidence/transport-web.json)；另把 pnpm 打出的 tarball 产物装入隔离 profile，经真实浏览器挂载侧栏与主面板，页面 `__DSH_TRANSPORT__` 为 `undefined`，记录在 [host-mount-web.json](./evidence/host-mount-web.json)。
- 非流式：选用 `ctx.connection.rpc`。真实一元调用成功；业务拒绝以 HTTP 200 的失败信封返回；未认证为 401，错误方法为 404，错误信封为 `gateway/bad-request`，释放插件后为 404。调用方必须同时检查传输状态与业务结果，不能把 200 当作成功。
- 流式采用方案：**`ctx.connection.fetch.register` 注册 `/api` 下的 POST 精确路由，以标准 `Response` 流返回 SSE 文本事件。** 真实请求得到 `text/event-stream`、`chunk` 与 `done`；坏载荷 400、超过应用上限 413、未认证 401、跨源 403、篡改 Cookie 401、释放插件后 404。认证、Cookie、同源校验与桥接由宿主连接层负责，应用只处理已鉴权的 `Request`/`Response` 并自行限制载荷。
- 对照方案：`ctx.webServer.register({ auth: 'required' })` 直接在 Web 服务器上挂 SSE，在 Web 上也通过了同一组连通、鉴权与清理探针。但不选它作为业务通道：它绑定 Web HTTP 载体，绕开连接层桥接；`__DSH_TRANSPORT__.streamBaseUrl` 是给 WebSocket 载体提供 Host origin 的钩子，不是通用 SSE 路由契约。Web 页面没有该全局，实际 Web 请求使用文档源与临时 Cookie；Desktop 的静态页才由 boot 注入它，而且 HTTP 传输仍独立选择。Desktop 使用 shell 持有的连接载体，按宿主文档共享的正是连接层 Fetch 处理器，因此“原始 Web 路由 + streamBaseUrl”不构成统一双端方案，也不能把 Web 的原始路由结果算作 Desktop 实测。
- 不选用浏览器直连独立端口、绕过宿主认证、把普通 JSON 冒充实时流，也不另造与宿主连接层平行的 WebSocket。未来业务若需要双向逻辑流，须另立 ADR，不在 SSE 路径上暗混协议。
- 未验项：Desktop 真实壳与 `streamBaseUrl` 在其中的实际取值和鉴权、跨进程所有权、重连与长时间取消、真实背压、并发与吞吐、非 Windows 宿主。当前保留的 `pnpm probe:transport` 明确只复现 Web 宿主服务，未安装 Desktop 时不产出 Desktop 结果；它不冒充可执行的 Desktop 探针。当前证据只证明有限两事件 SSE 与一元调用在真实 Web 宿主中的行为；这些边界不得写成已实测。

## 交付与验证边界

包自足、生产依赖为 0。网站的 React 由官方共享提供行加载，客户端只有一个真实外部 import。可选构建依赖不得成为生产依赖。

四份活文档以行为和接口为锚；生成令牌表与语言资源由自动测试校验。可复现的宿主令牌基线、传输探针与隔离 profile 挂载结果作为小型证据保留；日志、Cookie 与临时 profile 不进入交付。
