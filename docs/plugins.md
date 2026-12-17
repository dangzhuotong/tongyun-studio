# Studio 内置插件契约 · Host API 1

Studio 是开发现场。Files / Dev / API / Database / Git / Agent 以受信任内置插件注册，仍复用同一个 Rust 核心；不另造全局派单、排程或数据库治理系统。

## 宿主与插件

| 宿主负责 | 插件负责 |
| --- | --- |
| 项目登记、选中项目、检查摘要、目录扫描与导入 | 文件、运行、接口、SQLite、Git、Agent 快照面板 |
| 注册表、导航生成、项目配置、权限校验、错误边界 | 清单中声明的权限及操作 |
| ServiceManager、状态、停止、日志、退出清理 | 发起运行、重启、独立安装等操作 |
| Tauri 命令代理、Agent HTTP、上下文摘要 | 按需加载界面，通过桥接请求宿主 |

`src/plugins/builtins.json` 是前后端共用的唯一清单源，Rust 用 include_str 编译嵌入。每项包含稳定 id、名称、版本、source=builtin、hostApiVersion=1、权限、操作映射及导航信息。`registry.ts` 显式绑定本地面板加载器，拒绝重复标识、不兼容版本及缺失加载器。不加载网络脚本或磁盘第三方插件。

## 项目配置

配置位于桌面应用配置目录中，与 workspace.json 并列的 plugins.json。根版本为 1，按项目 ID 保存覆盖值；缺少覆盖值时六个插件与其声明权限默认启用，兼容已有项目。切换项目不会沿用上一项目设置。卸载面板不停止服务，不删除项目文件。

读写使用 WorkspaceStore 锁、临时文件及原子替换。损坏、超过 2 MiB 或未知版本配置报错，保留原文件；读取失败时插件操作关闭，界面允许重新读取。浏览器空工作区预览不伪造本地配置保存。

桌面管理命令：get_project_plugin_settings、set_project_plugin_enabled、set_project_plugin_permission。变更限于已登记项目和清单中的插件／权限；Agent HTTP 不提供修改授权的接口。

## 权限与调用

前端插件操作统一调用 invoke_plugin，携带 projectId、pluginId、operation 和 arguments。宿主检查项目、启停状态、权限与操作声明；arguments.id 如存在必须与 projectId 一致。原插件操作不再直接暴露为可调用的 Tauri handler。

| 插件 | 权限范围 |
| --- | --- |
| files | files.read、files.write |
| dev | dev.start（命令、启动、重启及其自动安装流程）、dev.configure、dev.install（手动安装入口） |
| api | http.send、files.read、files.write |
| database | sqlite.read，沿用原只读 SQLite 和限额 |
| git | git.read、git.stage、git.commit、git.branch、git.sync |
| agent | agent.snapshot、agent.export |

各插件授权互相独立：API 读取接口文件使用 api 身份，停用 Files 不连带破坏 API 文件加载；Agent 只可读取 .tongyun/agent-session.json 与 .agent/session.json，只可写出 .tongyun/audit-trail.md。原项目目录安全检查仍生效。

这是受信任代码的功能策略，不是进程沙箱或第三方代码身份认证。内置 JS 处于同一来源，开发命令可以执行任意用户命令；dev.start 包含项目既有自动安装行为，git.stage 中的丢弃改动仍有写入效果。撤销权限只阻止后续入口，不撤回已接受的请求或已启动的任务。未来若开放不受信任插件，需要独立进程、最小化 IPC、身份与资源隔离设计。

## 生命周期与服务安全

面板通过 React.lazy 按需加载；切换项目按项目键重建，旧异步配置和快照回执忽略。加载期间阻止面板操作与 Agent 快照轮询。组件出错由插件错误边界展示恢复入口，重试创建新加载器，不让整个工作台失效。

停用当前插件后回到概览并隐藏其导航入口。Dev 停用不自动终止用户进程；ServiceManager 归宿主管理，状态、停止和日志保持可用。分组启动会检查组内所有项目的 dev.start，任一项目被拒绝则不启动该组；分组停止仍可用。

## Agent 按需发现

GET /api/projects/:id/plugins 返回内置插件状态和当前允许操作；`?plugin=git` 可只读某一插件。停用插件的 operations 为空，撤销权限的操作从结果中删除。未知过滤返回 404。

HTTP 启动、重启、安装、运行配置修改和分组启动复用持久化策略；状态、停止和日志仍保留。现有 loopback、CSRF 与 DNS rebinding 防护不变。此发现接口列出宿主操作名，不表示每项都有 HTTP 执行端点；Git、文件等仍由桌面代理执行。

桌面生成的 AI 项目上下文只附已启用插件及授权摘要，并提示按需请求单个插件，避免每轮装载完整契约。它不等于接通任务调度或交付入库 API。

## 扩展与验收

1. 在共用清单增加插件与所需权限、操作，确定版本兼容。
2. 在类型和注册表绑定本地加载器，复用 PluginPanel 公共上下文。
3. 在 Rust invoke_plugin 增加经参数校验的分发，不新增绕过代理的直接 handler。
4. 为项目隔离、权限拒绝、错误恢复、切换后的旧回执及真实操作补测。
5. 运行 npm run check、cargo test -p studio-core、cargo check -p tongyun-studio，并记录真实 UI 验证范围。

本轮验证记录见 [HTML 交付](deliveries/studio-builtin-plugins-20261029.html)。桌面原生窗口的点击保存、重启后回读和完整跨面板操作仍需在桌面环境验收；单测、核心集成测试与浏览器空工作区预览分别记录，不混为一项。
