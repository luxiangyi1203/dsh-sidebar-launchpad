# Changelog

All notable changes to `dsh-sidebar-launchpad` are documented here.

## 2.1.0 (2026-12-30)

### Changed
- **更名为侧栏启动台 / Sidebar Launchpad**：包名、插件 ID、设置槽位、存储键与导出文件名统一为 `dsh-sidebar-launchpad`；反馈链接改为本仓库 Issues。
- **旧配置自动迁移**：首次加载时从旧键 `dsh-sidebar-grid.config.v1` 读取并写入新键 `dsh-sidebar-launchpad.config.v1`，已有分组、别名与图标不丢。
- **导入按钮可键盘操作**：由 `<label>` 改为真正的 `<button>`，并补上文件读取失败提示。
- **README 与截图**：重写说明，新增网格、Tab、设置面板、右键菜单、编辑插件五张截图与 `screenshots.json`。

### Tests
- 新增 2 条回归（导出下载→恢复默认→导入还原全链路与非法 JSON/数组拒绝、旧存储键迁移），共 37 条。

## 2.0.4 (2026-12-30)

### Added
- **拖拽分组（网格 + Tab）**：拖动插件图标/列表行到未分组插件中心时提示「创建分组」，松手创建新分组（默认命名「组1」「组2」…，跳过已占用编号）；拖到插件组图标/分组行中心时提示「加入分组」并把源插件移入该组（组名保持不变）。仅检测目标中心区域，拖到边缘仍按原逻辑排序；拖到自身、本组或「更多」不触发；网格托盘里的成员同样可拖出建组/并入其他组，拖完不打开插件。
- **插件组右键菜单补全**：与插件右键一致提供「自定义顺序 / 按添加时间排序 / 按点击频率排序 / 按插件名称排序」（单选并标记当前项），分组项为「编辑分组」，新增「解散分组」；不含「移至更多」「插件分组」。
- **编辑插件 / 编辑分组**：原「更改图标」更名为「编辑插件」，弹窗可同时修改插件别名（网格提示、Tab 列表、分组托盘、搜索均生效）与图标；插件组右键为「编辑分组」，可修改组名与图标（空名失焦恢复原名）。
### Changed
- 排序模式文案「固定顺序」统一更名为「自定义顺序」。

### Tests
- 新增 6 条回归（网格拖拽建组/加入/自身与更多忽略/边缘排序、托盘成员拖拽、Tab 列表拖拽建组/加入/自身与更多忽略/边缘排序/整组移动、编辑插件别名全链路与清空恢复、插件组右键菜单与改名、右键菜单切换排序模式），共 35/35 通过。

## 2.0.3 (2026-12-30)

### Fixed
- **网格模式插件组交互失效**：恢复分组格遗漏的事件绑定与 `draggable`，网格分组图标重新支持点击就地展开成员托盘、右键菜单（更改图标 / 解散）、整组拖动排序。
- **分组托盘与键盘焦点**：开关托盘不再重建分组按钮（`openGroupId` 不计入渲染签名）；配置/成员/顺序变化时刷新已打开的托盘，重建后把焦点还给原分组按钮；右键菜单按 Esc 后焦点回到分组按钮。
- **分组成员停用后重新启用永久失效**：`isEnabledPluginCell` 不再用会被清空的 `data-sbg-name` 判断「自己隐藏的格子」，修复分组内成员禁用后重新启用永远被自己的 `hidden` 判为不可用的问题；托盘与计数徽标实时更新。
- **卸载清理残留**：清理时移除 `nav` 内的 `[data-sbg-groups]` 与 `.sbg-group-inline` 托盘，不再残留分组格。
- **回归用例**：新增 8 条网格分组边界用例（托盘开关/成员激活一次/外部点击/Esc/键盘/双击、右键菜单与焦点、整组拖拽与自拖/外拖/刷新持久化、禁用/卸载/重装/启用实时刷新、布局往返与自定义图标、窄屏多成员托盘滚轮滚动、搜索过滤、清理），共 29 条全部通过。

## 2.0.2 (2026-12-30)

### Fixed
- **Tab 列表残留已卸载/已禁用插件**：`effectiveOrder` 现在只输出宿主当前仍可用（`nav` 里存在且可点击）的插件；`fixedOrder` 中积累的历史名字仍保留在配置里（不丢排序），但不再渲染出空图标幽灵行。
- **Tab 模式滚轮失效**：宿主在 `[data-sidebar-scrollport]` 上的滚动接力监听会 `preventDefault()` 并自行滚动宿主视口/工作区，轮不到插件列表的内部滚动器。插件列表与图标网格内的 wheel 事件不再冒泡到该处理器，交还浏览器原生滚动（`overscroll-behavior: contain` 保持不变）。
- **回归用例**：新增「已卸载插件幽灵行」与「模拟宿主滚动接力下滚轮仍生效」两条，共 21 条全部通过。

## 2.0.1 (2026-12-30)

### Fixed
- **Tab 模式工作区隔离**：修复插件数不超过自适应阈值时，工作区页签下原生插件 nav 仍以 flex 留在页面上的问题（高特异性隐藏规则，涵盖自动恢复列表分支）。
- **Tab 模式「更多」菜单定位**：自适应恢复原生列表时补回 `data-sbg-more` 标记，原生菜单重新锚定在列表底部「更多」行旁，不再落到窗口左上角。
- **Tab 列表可用性**：停用/卸载插件不再产生空图标幽灵行；列表缓存签名纳入图标、语言与「更多」状态，宿主重绘后同步刷新。
- **Tab 列表交互**：整行恢复 pointer 手形（拖拽手柄单独 grab），补齐 Enter/Space 键盘激活；分组展开改为文档流内手风琴，不再遮挡相邻行。
- **拖拽排序**：新增回归覆盖，拖动后进入固定顺序、不误触插件打开。
- **键盘可达性**：设置/分组弹窗补齐可访问名称、初始焦点、Tab 焦点陷阱与 Esc 关闭后焦点归还；右键菜单支持 ↑↓/Home/End 键导航，Esc 关闭后焦点回到触发项。
- **配置与清理**：配置导入/读取统一归一化；禁用、收起窄栏、清理插件时关闭残留浮层和菜单。

### Packaging
- 对齐当前 DSH 基线：`engines.dsh` 与 `peerDependencies["@deepseek-ai/dsh"]` 均声明 `>=0.4.0-rc.1 <0.5.0-0`，`engines.node` 声明 `^24.22.3 || >=26.13.1`。
- 未声明任何 `dsh.capabilities` / `dsh.labels`（不使用宿主权限）。
- 回归用例扩展到 19 条（真实 Edge/Chromium 无头），当前全部通过。

## 2.0.0 (2026-12-23)

### Fixed
- **Language parity (zh ↔ en)**: use a fixed code-point comparator for group ordering and remove `cachedLocale` from plugin list rendering, so the buddy group stays in place when switching to English.
- **Stable plugin identity**: cache canonical plugin names across grid, tab list and group popover; Music/Team and other custom icons no longer fall back to defaults in English; search matches both the stable name and the visible localized label.
- **Config import validation**: normalize imported JSON through the same path as `loadConfig`/`saveConfig`, so malformed field types cannot break `decorate()`.
- **Tab-mode deactivation**: remove injected `.sbg-sidebar-tabs` and `data-sbg-*` layout attributes when the plugin is disabled.
- **Settings gear in tabs mode**: open the settings modal without resetting the layout back to `grid`.
- **Group popover placement**: avoid overlapping the plugin nav; prevent group entries from triggering host navigation.
- **Click counter throttling**: cap click counts at 10000 and coalesce localStorage writes within 1 second.
- **Hidden plugin order preservation**: keep entries temporarily absent from the DOM in `fixedOrder`.
- **Dark theme**: settings modal follows dark theme tokens.

### Packaging
- Ship only `lib/client.js`, `lib/index.js`, manifests, locale files, docs, icons, `README.md`, `CHANGELOG.md` and `LICENSE`; exclude local `.bak-*` backups and measurement scripts.
- Declare `author`, `license`, `repository`, `homepage`, `bugs`, and bounded `engines.dsh`.
- Add a 256×256 PNG icon alongside `icon.svg`.
- Parameterize local alignment debug scripts so they no longer embed machine-specific absolute paths.

### Privacy / permissions
- No declared permissions; Host `inject=[]`, Client `inject=['slots']`; no network requests, telemetry, or third-party SDKs.
- Single localStorage key `dsh-sidebar-grid.config.v1` (plain JSON): UI preferences, installed plugin names/order, click counts, custom icons/group names, collapsed state and active sidebar tab. No session content, credentials, or project files.
- Uninstall does not automatically erase the storage key; "Restore defaults" overwrites it, and full removal requires clearing site data or deleting the key.
- One external link: the feedback URL (`https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/discussions`), opened only on click with `target="_blank" rel="noopener"` and no parameters.
