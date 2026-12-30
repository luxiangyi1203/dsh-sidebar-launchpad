# 侧栏启动台 · Sidebar Launchpad

`dsh-sidebar-launchpad` 是给 DeepSeek Harness（DSH）用的侧栏入口整理插件：把侧栏顶部那一竖排插件收成图标网格或 Tab 列表，支持拖拽分组、自定义图标和别名。

A sidebar launcher for DeepSeek Harness: turn the plugin list into an icon grid or a tab list, with drag-to-group, custom icons and aliases.

## 为什么做这个

DSH 自带的侧栏把每个插件都列成一行。我装到十几个插件之后，侧栏大半屏都是插件，工作区被挤到下面，每次找会话还得先滚一段。官方布局没有折叠和分组入口，于是写了这个插件：不替换官方侧栏，只在插件区上做整理，图钉和「更多」菜单都按原来的方式留着。

## 现在能做什么

- 图标网格 / Tab 列表两种排法；插件少于阈值时自动退回官方列表（可关）。
- 拖拽排序：拖动图标或 Tab 行的拖动柄调整顺序；右键可按添加时间、点击频率或名称排。
- 拖拽分组：把插件拖到另一个插件的中心，新建分组（默认「组1」「组2」…）；拖到已有分组上，加入该组；拖到边缘还是排序。分组里的成员也可以再拖出去。
- 右键菜单：「编辑插件」改图标和别名；「编辑分组」改分组名称和图标；分组可「解散分组」。
- 保留官方图钉，支持侧栏折叠成窄条时自动让位。
- 三档密度、搜索过滤、折叠插件区、深色/浅色主题。
- 配置导出 / 导入（JSON），换电脑或换 profile 时直接带走。

插件组、插件别名和图标只影响显示，不改宿主里的插件本身；所有配置存在浏览器 `localStorage`，不上传。

## 界面截图

### 网格模式

![网格模式：分组图标与展开后的成员托盘](docs/screenshots/01-grid.png)

点一下分组图标，会在原地展开成员图标（上图是「创作工具」展开后的样子）。按住图标拖到另一个图标或分组上，拖动过程中会提示「创建分组」或「加入分组」。

### Tab 模式

![Tab 模式：插件区与分组](docs/screenshots/02-tabs.png)

分组行点一下展开成员。右侧的小点是拖动柄，用它拖拽排序或分组，不会误触插件打开。插件区和工作区也可切成两个整屏页签。

### 设置面板

![设置面板：布局、密度、阈值、导入导出](docs/screenshots/03-settings.png)

点侧栏插件区右上角的齿轮打开；在支持槽位的 DSH 版本里，也可以从「设置 → 插件」进入。

### 右键菜单

![插件右键菜单](docs/screenshots/04-context-menu.png)

插件菜单包含「移至更多」「编辑插件」、四种排序方式和「插件分组…」。插件组右键菜单是「编辑分组」、四种排序方式和「解散分组」，不含「移至更多」「插件分组」。

### 编辑插件

![编辑插件：别名输入框与图标选择](docs/screenshots/05-edit-plugin.png)

可同时修改插件别名（网格提示、Tab 列表、分组托盘和搜索都会用它）和图标（内置描边字形、Emoji 或单个字符）。清空别名即恢复默认名；自定义图标也会保留。分组右键的「编辑分组」是同样的界面。

## 安装

DSH 插件通过 profile 管理。用 DSH 自带的命令从 GitHub 安装到对应 profile（例如桌面版 `desktop`）：

```bash
dsh plugin --profile desktop add github:luxiangyi1203/dsh-sidebar-launchpad
```

装完**重启 DeepSeek Harness** 生效。上架插件市场后，也可以在市场里直接搜索「侧栏启动台 / Sidebar Launchpad」安装。

离线或想手动安装时，把仓库下载/克隆到本地，再指到本地目录：

```bash
git clone https://github.com/luxiangyi1203/dsh-sidebar-launchpad.git
dsh plugin --profile desktop add ./dsh-sidebar-launchpad
```

安装后如果没看到网格，先确认插件已启用，再重载页面。`engines.dsh` 要求 DSH `>=0.4.0-rc.1 <0.5.0-0`、Node `^24.22.3 || >=26.13.1`。

## 使用与升级

- 配置保存在浏览器 `localStorage` 的 `dsh-sidebar-launchpad.config.v1` 里。升级插件版本不会清掉它；卸载插件也不会自动删除。
- 最早叫 `dsh-sidebar-grid` 时存的旧配置会在第一次加载时自动迁移过来，不用手动处理。
- 换电脑、换 profile 时，在设置面板点「导出配置」得到一个 JSON，到新环境「导入配置」即可。导出内容就是当前配置；格式不对的文件会被拒绝并提示，不会破坏现有配置。
- 「恢复默认」只恢复默认值，不删除存储键。想彻底清掉配置，可以在恢复默认后清站点数据，或手动删除上面那个存储键。

## 兼容性

- 当前在 DSH `0.4.0-rc.2`、Node `24.22.3` 的桌面版上日常使用。
- 仓库自带 37 条浏览器回归用例（`tests/regression.cjs`，无头 Edge/Chromium），覆盖布局、分组、拖拽、右键菜单、导入导出、窄屏滚动和清理逻辑。
- 只在桌面端验证过；其他平台或 DSH 版本遇到问题欢迎提 issue。

## 权限与隐私

- Host 半边 `inject=[]`，Client 半边只申请 `slots`。不访问文件系统、子进程、环境变量或凭据。
- 没有 `fetch` / XHR / WebSocket 请求，没有遥测和第三方 SDK。
- 唯一持久化是浏览器 `localStorage` 里的界面配置（布局、密度、排序、点击计数、自定义图标、分组名、别名、折叠态）；不保存会话内容、凭据或项目文件。
- 设置面板里的「反馈与建议」是唯一外部链接，点击后在新标签页打开本仓库的 Issues 页面。

## 反馈

用着不顺手、发现 bug，或者想要某个功能，直接到 [Issues](https://github.com/luxiangyi1203/dsh-sidebar-launchpad/issues) 提，或者开 PR。提问题时带上 DSH 版本、操作系统版本和复现步骤，能附一张截图就更好了。

## 致谢

- 感谢 DeepSeek Harness 提供的插件机制、客户端槽位和样式变量，这个插件不需要改官方文件就能工作。
- 感谢 [awesome-dsh-plugin](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin) 社区整理和收录 DSH 插件。
- 感谢所有提反馈、提 PR 的人。

## 许可

MIT，见 [LICENSE](LICENSE)。变更记录见 [CHANGELOG.md](CHANGELOG.md)。
