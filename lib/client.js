// dsh-sidebar-launchpad v2.1.0 · 浏览器半边
//
// 把侧边栏顶部那一竖排插件行排成图标网格（或 Tab 条），省出工作区空间。
// v2 改造：
//   1. 搜索框 + 齿轮独占一行，与图标区等宽，随侧边栏宽度伸缩；
//   2. 分隔线 + 右端极简收起/展开箭头，搜索框与齿轮不折叠；
//   3. 图标区原生拖动排序（桌面快捷方式手感），拖动后进入「自定义顺序」；拖到图标/组图标中心可创建/加入分组；
//   4. 图标右键菜单：移至更多 / 编辑插件 / 自定义顺序 / 按添加时间 / 按点击频率 / 按插件名称 / 插件分组；
//   5. 编辑插件弹窗：改图标（默认描边图标 + Emoji 两个页签 + 自由输入 + 实时预览 + 恢复默认）与插件别名；
//   6. 图钉角标钉在图标自身右上角；
//   7. 设置面板只保留：布局方式（图标网格 / Tab 切换）、布局原则、布局自适应（少于 X 个恢复列表）；
//   9. 插件分组：第一级展示未分组插件与插件组图标，点击组图标进入第二级（组成员）。
//
// 作用域锁在展开态才有的 [data-sidebar-scrollport] 下，折叠成窄条（rail）时自动不生效。
// 不用 CSS Modules 哈希类名，只靠 JS 给元素打 data-sbg-* 标记供 CSS 选择。
// 全部弹窗/菜单用原生 DOM 构建，不依赖 ReactDOM。

window.__ModuleLoader__.load({
  id: 'dsh-sidebar-launchpad',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const useRef = React.useRef
    const useEffect = React.useEffect

    const STYLE_ID = 'dsh-sidebar-launchpad-style'
    const MODAL_STYLE_ID = 'dsh-sidebar-launchpad-modal-style'
    const STORAGE_KEY = 'dsh-sidebar-launchpad.config.v1'
    const LEGACY_STORAGE_KEYS = ['dsh-sidebar-grid.config.v1']
    const EVENT = 'sbg:config-changed'
    const FEEDBACK_URL = 'https://github.com/luxiangyi1203/dsh-sidebar-launchpad/issues'

    const DENSITY = {
      compact: { cell: 38, icon: 34, font: 18, textFont: 14, radius: 8 },
      normal: { cell: 46, icon: 42, font: 20, textFont: 15, radius: 9 },
      spacious: { cell: 56, icon: 50, font: 22, textFont: 17, radius: 10 },
    }

    const DEFAULT = {
      enabled: true,
      layout: 'grid',
      sidebarTab: 'plugins',
      density: 'compact',
      autoThreshold: true,
      threshold: 8,
      sortMode: 'fixed',
      fixedOrder: [],
      clickCounts: {},
      iconOverrides: {},
      aliases: {},
      groups: [],
      collapsed: false,
    }

    const SORT_MODES = ['fixed', 'added', 'freq', 'name']

    // ---------- 工具 ----------
    function isZh() {
      return (typeof document !== 'undefined' && document.documentElement && (document.documentElement.lang || '').toLowerCase().startsWith('zh'))
        || (typeof navigator !== 'undefined' && (navigator.language || '').toLowerCase().startsWith('zh'))
    }

    // P0-1：配置归一化唯一入口；loadConfig 与 saveConfig 共用，
    // 保证导入配置 / 外部事件写入与本地读取具备同等的类型校验与容错。
    function normalizeConfig(parsed) {
      try {
        // 只接受普通对象。数组、Date、null、原始值全部按空配置处理，且只输出已知字段，
        // 避免损坏或手改的配置把原型属性、重复组、非字符串成员带进渲染路径。
        const src = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
        const clean = { ...DEFAULT, fixedOrder: [], clickCounts: {}, iconOverrides: {}, aliases: {}, groups: [] }
        const strings = (raw) => (Array.isArray(raw) ? raw : [])
          .filter(v => typeof v === 'string').map(v => v.trim()).filter(Boolean)
        const uniqueStrings = (raw) => Array.from(new Set(strings(raw)))
        clean.enabled = src.enabled !== false
        clean.layout = src.layout === 'tabs' ? 'tabs' : 'grid'
        clean.sidebarTab = src.sidebarTab === 'workspace' ? 'workspace' : 'plugins'
        clean.density = DENSITY[src.density] ? src.density : DEFAULT.density
        clean.autoThreshold = src.autoThreshold !== false
        const threshold = Number(src.threshold)
        clean.threshold = Number.isFinite(threshold) ? Math.min(50, Math.max(1, Math.trunc(threshold))) : DEFAULT.threshold
        clean.sortMode = SORT_MODES.includes(src.sortMode) ? src.sortMode : DEFAULT.sortMode
        const fixed = uniqueStrings(src.fixedOrder)
        clean.fixedOrder = fixed.length ? fixed : uniqueStrings(src.sortOrder)
        clean.collapsed = src.collapsed === true
        if (src.clickCounts && typeof src.clickCounts === 'object' && !Array.isArray(src.clickCounts)) {
          for (const [key, value] of Object.entries(src.clickCounts)) {
            if (key && typeof value === 'number' && Number.isFinite(value) && value >= 0) clean.clickCounts[key] = value
          }
        }
        if (src.iconOverrides && typeof src.iconOverrides === 'object' && !Array.isArray(src.iconOverrides)) {
          for (const [key, value] of Object.entries(src.iconOverrides)) {
            if (key && typeof value === 'string') clean.iconOverrides[key] = value.trim().slice(0, 64)
          }
        }
        if (src.aliases && typeof src.aliases === 'object' && !Array.isArray(src.aliases)) {
          for (const [key, value] of Object.entries(src.aliases)) {
            if (key && typeof value === 'string') {
              const trimmed = value.trim().slice(0, 40)
              if (trimmed) clean.aliases[key] = trimmed
            }
          }
        }
        const ids = new Set()
        const grouped = new Set()
        if (Array.isArray(src.groups)) {
          for (const group of src.groups) {
            if (!group || typeof group !== 'object' || Array.isArray(group) || typeof group.id !== 'string') continue
            const id = group.id.trim()
            if (!id || ids.has(id)) continue
            ids.add(id)
            const members = uniqueStrings(group.members).filter(name => !grouped.has(name))
            for (const name of members) grouped.add(name)
            clean.groups.push({
              id,
              name: (typeof group.name === 'string' ? group.name.trim() : '').slice(0, 40),
              icon: typeof group.icon === 'string' ? group.icon.trim().slice(0, 64) : '',
              members,
            })
          }
        }
        return clean
      } catch {
        return { ...DEFAULT, fixedOrder: [], clickCounts: {}, iconOverrides: {}, aliases: {}, groups: [] }
      }
    }

    function loadConfig() {
      try {
        let raw = localStorage.getItem(STORAGE_KEY)
        let legacy = false
        if (!raw) {
          for (const key of LEGACY_STORAGE_KEYS) {
            raw = localStorage.getItem(key)
            if (raw) { legacy = true; break }
          }
        }
        if (!raw) return normalizeConfig(null)
        const clean = normalizeConfig(JSON.parse(raw))
        // 改名前的配置按旧 key 兜底读取，并顺手迁到新 key，避免用户升级后分组消失。
        if (legacy) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(clean)) } catch { /* 隐私模式忽略 */ } }
        return clean
      } catch {
        return normalizeConfig(null)
      }
    }

    let config = loadConfig()

    function saveConfig(next) {
      // R10：仅保存语言无关的用户配置；不写入任何 locale/文案字段。
      // P0-1：导入/外部写入必须走与 loadConfig 相同的规范化，避免错误类型字段
      // （如 groups: "x"）绕过校验导致 decorate() 抛 TypeError、插件整体失效。
      const clean = normalizeConfig(next)
      delete clean.locale
      delete clean.lang
      config = clean
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(config)) } catch { /* 隐私模式忽略 */ }
      window.dispatchEvent(new CustomEvent(EVENT, { detail: config }))
    }

    // ---------- i18n ----------
    const I18N = {
      zh: {
        sidebarGrid: '侧栏启动台',
        layout: '插件区布局方式', layoutGrid: '图标网格', layoutTabs: 'Tab 切换',
        sidebarTabPlugins: '插件区', sidebarTabWorkspace: '工作区',
        tablist: '侧栏整屏分区',
        principle: '布局原则', compact: '紧凑', normal: '标准', spacious: '宽松',
        autoThreshold: '布局自适应', lessThan: '少于', autoRestore: '个图标时，自动恢复为插件列表样式', threshold: '阈值',
        searchPlaceholder: '筛选插件…', openSettings: '侧栏启动台设置', close: '关闭',
        expandGrid: '展开插件区', collapseGrid: '收起插件区',
        more: '更多', expandGroup: '展开分组', collapseGroup: '收起分组',
        reset: '恢复默认', resetDone: '已恢复默认', saved: '已保存',
        export: '导出配置', import: '导入配置', importFail: '导入失败：格式不正确', feedback: '反馈与建议',
    moveToMore: '移至更多', changeIcon: '编辑插件', editPlugin: '编辑插件', editGroup: '编辑分组', pluginAlias: '插件别名',
        sortFixed: '自定义顺序', sortAdded: '按添加时间排序', sortFreq: '按点击频率排序', sortName: '按插件名称排序',
        group: '插件分组…',
        changeIconTitle: '更改图标', tabDefault: '默认图标', tabEmoji: 'Emoji',
        customInput: '自定义输入', customPlaceholder: '输入 emoji 或字符…', customHint: '选择或输入后即时生效；留空恢复默认。',
        searchIcons: '搜索图标…',
        invalidIcon: '请输入一个 emoji 或单个字符', restoreDefault: '恢复默认图标',
        groupTitle: '插件分组', groupHint: '把功能相近的插件放进同一个组，点击组图标即可展开成员。',
        groupAssign: '将该插件加入：', noGroup: '不分组', newGroupPlaceholder: '新建分组名称…',
        createJoin: '创建并加入', createGroup: '新建分组', existingGroups: '已有分组', dissolve: '解散',
        manageGroup: '管理分组', groupName: '分组名称', back: '返回', emptyGroups: '还没有分组',
        groupDefault: '插件组', pluginLabel: '当前插件', moreTip: '移至更多',
        emptyPlugins: '没有可用插件', noSearchResults: '没有匹配的插件', emptyGroup: '这个分组还没有可用插件',
        dragReorder: '拖动排序', confirmDissolve: '再次点击确认解散', groupExpanded: '展开的分组',
        dissolveGroup: '解散分组', dropCreateGroup: '创建分组', dropJoinGroup: '加入分组', groupPrefix: '组',
        addedToGroup: '已加入分组',
        pluginStatus: '插件状态', pluginOn: '已启用', pluginActive: '当前使用', pluginGrouped: '已分组',
      },
      en: {
        sidebarGrid: 'Sidebar Launchpad',
        layout: 'Plugin area layout', layoutGrid: 'Icon grid', layoutTabs: 'Tabs',
        sidebarTabPlugins: 'Plugins', sidebarTabWorkspace: 'Workspace',
        tablist: 'Sidebar full-height tabs',
        principle: 'Layout density', compact: 'Compact', normal: 'Normal', spacious: 'Spacious',
        autoThreshold: 'Adaptive layout', lessThan: 'Show the plugin list when fewer than', autoRestore: 'icons', threshold: 'Threshold',
        searchPlaceholder: 'Filter plugins…', openSettings: 'Sidebar Launchpad settings', close: 'Close',
        expandGrid: 'Expand plugin area', collapseGrid: 'Collapse plugin area',
        more: 'More', expandGroup: 'Expand group', collapseGroup: 'Collapse group',
        reset: 'Reset defaults', resetDone: 'Defaults restored', saved: 'Saved',
        export: 'Export', import: 'Import', importFail: 'Import failed: invalid format', feedback: 'Feedback',
    moveToMore: 'Move to More', changeIcon: 'Edit plugin', editPlugin: 'Edit plugin', editGroup: 'Edit group', pluginAlias: 'Plugin alias',
        sortFixed: 'Custom order', sortAdded: 'By date added', sortFreq: 'By click frequency', sortName: 'By plugin name',
        group: 'Plugin group…',
        changeIconTitle: 'Change icon', tabDefault: 'Default icons', tabEmoji: 'Emoji',
        customInput: 'Custom input', customPlaceholder: 'Type an emoji or character…', customHint: 'Changes apply instantly; leave empty to restore the default.',
        searchIcons: 'Search icons…',
        invalidIcon: 'Please enter one emoji or character', restoreDefault: 'Restore default icon',
        groupTitle: 'Plugin groups', groupHint: 'Put related plugins in one group; click the group icon to reveal its members.',
        groupAssign: 'Put this plugin in:', noGroup: 'No group', newGroupPlaceholder: 'New group name…',
        createJoin: 'Create & join', createGroup: 'New group', existingGroups: 'Groups', dissolve: 'Dissolve',
        manageGroup: 'Manage group', groupName: 'Group name', back: 'Back', emptyGroups: 'No groups yet',
        groupDefault: 'Plugin groups', pluginLabel: 'Plugin', moreTip: 'Move to More',
        emptyPlugins: 'No available plugins', noSearchResults: 'No matching plugins', emptyGroup: 'No available plugins in this group',
        dragReorder: 'Drag to reorder', confirmDissolve: 'Click again to dissolve', groupExpanded: 'Expanded group',
        dissolveGroup: 'Dissolve group', dropCreateGroup: 'Create group', dropJoinGroup: 'Join group', groupPrefix: 'Group ',
        addedToGroup: 'Added to group',
        pluginStatus: 'Plugin status', pluginOn: 'Enabled', pluginActive: 'In use', pluginGrouped: 'Grouped',
      },
    }

    // R10：语言无关状态与文案渲染解耦——
    // 1) config（fixedOrder / iconOverrides / groups / clickCounts 等）是唯一数据源，
    //    只由 saveConfig 持久化到语言无关的 STORAGE_KEY，语言切换不会重写它；
    // 2) 缓存当前语言，宿主 documentElement.lang 变化时仅重渲染文案（t() 与 i18n 节点），
    //    不触发 saveConfig、不重排 fixedOrder、不重建自定义图标。
    let cachedLocale = null
    function currentLocale() {
      const lang = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang)
        || (typeof navigator !== 'undefined' && navigator.language)
        || ''
      return String(lang).toLowerCase().startsWith('zh') ? 'zh' : 'en'
    }
    function isZh() {
      if (cachedLocale === null) cachedLocale = currentLocale()
      return cachedLocale === 'zh'
    }
    function t(key) {
      const dict = isZh() ? I18N.zh : I18N.en
      return dict[key] !== undefined ? dict[key] : I18N.en[key]
    }

    // 文案节点用 data-sbg-i18n / data-sbg-i18n-attr 标记，语言切换时原地替换文案。
    function setI18nAttr(node, attr, key) {
      if (!node) return
      const v = t(key)
      if (node.getAttribute(attr) !== v) node.setAttribute(attr, v)
    }
    function setI18nText(node, key) {
      if (!node) return
      const v = t(key)
      node.setAttribute('data-sbg-i18n', key)
      if (node.textContent !== v) node.textContent = v
    }
    function refreshI18n() {
      cachedLocale = currentLocale()
      for (const node of document.querySelectorAll('[data-sbg-i18n]')) {
        setI18nText(node, node.getAttribute('data-sbg-i18n'))
      }
      for (const node of document.querySelectorAll('[data-sbg-i18n-attr]')) {
        for (const pair of node.getAttribute('data-sbg-i18n-attr').split(';')) {
          const [attr, key] = pair.split(':')
          if (attr && key) setI18nAttr(node, attr, key)
        }
      }
      // 列表「更多」行与打开的弹窗在渲染时缓存了文案，语言变化时同步刷新。
      for (const node of document.querySelectorAll('[data-sbg-plugin-list-more]')) {
        setI18nAttr(node, 'title', 'more')
        setI18nAttr(node, 'aria-label', 'more')
        setI18nText(node.querySelector('.sbg-plugin-list-name'), 'more')
      }
      if (modalState && modalState.titleKey) {
        const titleEl = modalState.backdrop.querySelector('.sbg-modal-title')
        if (titleEl) setI18nText(titleEl, modalState.titleKey)
      }
    }

    // ---------- 图标候选（默认描边字形 + Emoji） ----------
    const GLYPHS = [
      { id: 'chat', inner: '<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/>' },
      { id: 'folder', inner: '<path d="M2 4.5h4.2l1.3 1.5H14v6.5H2z"/>' },
      { id: 'gear', inner: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/>' },
      { id: 'calendar', inner: '<rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4"/>' },
      { id: 'search', inner: '<circle cx="7" cy="7" r="4"/><path d="M10 10l4 4"/>' },
      { id: 'globe', inner: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12"/>' },
      { id: 'star', inner: '<path d="M8 2l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.8 4.2 13.8l.7-4.3-3.1-3 4.3-.6z"/>' },
      { id: 'chart', inner: '<path d="M2.5 2v11.5H14M5 11V7.5M8 11V5M11 11V3.5"/>' },
      { id: 'book', inner: '<path d="M8 4c-2-1.2-4-1.2-6-.6v9c2-.6 4-.6 6 .6 2-1.2 4-1.2 6-.6v-9c-2-.6-4-.6-6 .6zM8 4v9"/>' },
      { id: 'lock', inner: '<rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2"/>' },
      { id: 'music', inner: '<path d="M6 12V4l7-1.5v8M6 12a1.8 1.8 0 11-3.5.5M13 10.5a1.8 1.8 0 11-3.5.5"/>' },
      { id: 'image', inner: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="5.5" cy="6.5" r="1"/><path d="M2.5 12l3.5-3 2.5 2 2-1.5 3 2.5"/>' },
      { id: 'video', inner: '<rect x="2" y="4" width="8.5" height="8" rx="1.5"/><path d="M10.5 7l3.5-2v6l-3.5-2z"/>' },
      { id: 'clock', inner: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.5 1.5"/>' },
      { id: 'heart', inner: '<path d="M8 13.5S2 10 2 5.8A3 3 0 018 4a3 3 0 016 1.8C14 10 8 13.5 8 13.5z"/>' },
      { id: 'bell', inner: '<path d="M4 11V7a4 4 0 018 0v4l1.5 1.5h-11zM6.5 13a1.5 1.5 0 003 0"/>' },
      { id: 'puzzle', inner: '<path d="M3 3h3.5a1.5 1.5 0 113 0H13v3.5a1.5 1.5 0 110 3V13H9.5a1.5 1.5 0 10-3 0H3V9.5a1.5 1.5 0 110-3z"/>' },
      { id: 'code', inner: '<path d="M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5M9 3l-2 10"/>' },
      { id: 'cloud', inner: '<path d="M4.5 12.5h7a2.8 2.8 0 00.4-5.6A4 4 0 004 6.5a3 3 0 00.5 6z"/>' },
      { id: 'mail', inner: '<rect x="1.8" y="3.5" width="12.4" height="9" rx="1.5"/><path d="M2.5 4.5L8 9l5.5-4.5"/>' },
      { id: 'users', inner: '<circle cx="6" cy="6" r="2.2"/><path d="M2 13a4 4 0 018 0M10.5 4a2 2 0 010 4M11 8.5a3.5 3.5 0 013 4.5"/>' },
      { id: 'link', inner: '<path d="M6.5 9.5l3-3M5 7L3.5 8.5a2.5 2.5 0 003.5 3.5L8.5 10.5M11 9l1.5-1.5A2.5 2.5 0 009 4L7.5 5.5"/>' },
      { id: 'pin', inner: '<path d="M9.5 2l4.5 4.5-1.8.6-2.2 2.2.4 2.6-1.2 1.2L6.5 9.5 3 13"/>' },
      { id: 'spark', inner: '<path d="M8 1.8l1.5 4.2 4.2 1.5-4.2 1.5L8 13.2l-1.5-4.2L2.3 7.5l4.2-1.5z"/>' },
      // —— 扩展候选（同一 16×16 描边体系）——
      { id: 'home', inner: '<path d="M2 7.5 8 2l6 5.5"/><path d="M3.5 6.5V14h9V6.5"/><path d="M6.5 14V9.5h3V14"/>' },
      { id: 'grid', inner: '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>' },
      { id: 'list', inner: '<path d="M5.5 4h8M5.5 8h8M5.5 12h8"/><circle cx="2.6" cy="4" r=".9"/><circle cx="2.6" cy="8" r=".9"/><circle cx="2.6" cy="12" r=".9"/>' },
      { id: 'layers', inner: '<path d="M8 2 2 5.2 8 8.4l6-3.2z"/><path d="M2 8l6 3.2L14 8"/><path d="M2 10.8 8 14l6-3.2"/>' },
      { id: 'package', inner: '<path d="M8 1.8 14 5v6L8 14.2 2 11V5z"/><path d="M2 5l6 3.2L14 5"/><path d="M8 8.2v6"/>' },
      { id: 'briefcase', inner: '<rect x="2" y="5" width="12" height="8.5" rx="1.5"/><path d="M5.5 5V3.6h5V5"/><path d="M2 8.5h12"/>' },
      { id: 'cart', inner: '<path d="M1.8 2.5H3l1.5 7.3h7.6l1.4-5.3H4.2"/><circle cx="5.5" cy="12.3" r="1.1"/><circle cx="11" cy="12.3" r="1.1"/>' },
      { id: 'tag', inner: '<path d="M2 2h5.5l6.5 6.5-5.5 5.5L2 7.5z"/><circle cx="5" cy="5" r="1"/>' },
      { id: 'bookmark', inner: '<path d="M4 2h8v12l-4-3-4 3z"/>' },
      { id: 'flag', inner: '<path d="M3.5 2v12"/><path d="M3.5 3h8l-1.8 2.5L11.5 8h-8"/>' },
      { id: 'check', inner: '<path d="M2.5 8.5 6 12l7.5-8"/>' },
      { id: 'check-circle', inner: '<circle cx="8" cy="8" r="6"/><path d="M5.2 8.2 7.2 10l3.6-4"/>' },
      { id: 'x', inner: '<path d="M4 4l8 8M12 4l-8 8"/>' },
      { id: 'plus', inner: '<path d="M8 3v10M3 8h10"/>' },
      { id: 'minus', inner: '<path d="M3 8h10"/>' },
      { id: 'edit', inner: '<path d="M11 2.5l2.5 2.5-8 8L2.5 14l1-3z"/><path d="M9.5 4l2.5 2.5"/>' },
      { id: 'trash', inner: '<path d="M3 4.5h10M6 4.5V3h4v1.5M4.3 4.5l.6 9h6.2l.6-9"/><path d="M6.5 6.5v5M9.5 6.5v5"/>' },
      { id: 'copy', inner: '<rect x="5" y="5" width="9" height="9" rx="1.5"/><path d="M11 5V3.5A1.5 1.5 0 009.5 2H3.5A1.5 1.5 0 002 3.5v6A1.5 1.5 0 003.5 11H5"/>' },
      { id: 'clipboard', inner: '<rect x="3" y="3" width="10" height="11" rx="1.5"/><rect x="5.5" y="1.8" width="5" height="2.6" rx=".8"/><path d="M5.5 8h5M5.5 10.5h5"/>' },
      { id: 'download', inner: '<path d="M8 2v8M4.8 7.2 8 10.5l3.2-3.3M2.5 13h11"/>' },
      { id: 'upload', inner: '<path d="M8 10.5V2M4.8 5.2 8 2l3.2 3.2M2.5 13h11"/>' },
      { id: 'share', inner: '<circle cx="12" cy="3.5" r="1.8"/><circle cx="4" cy="8" r="1.8"/><circle cx="12" cy="12.5" r="1.8"/><path d="M5.6 7l4.8-2.5M5.6 9l4.8 2.5"/>' },
      { id: 'external', inner: '<path d="M9 2h5v5"/><path d="M14 2 8 8"/><path d="M12 9v3.5A1.5 1.5 0 0110.5 14h-7A1.5 1.5 0 012 12.5v-7A1.5 1.5 0 013.5 4H7"/>' },
      { id: 'refresh', inner: '<path d="M13.5 8a5.5 5.5 0 10-1.8 4"/><path d="M13.8 2.8v3.4h-3.4"/>' },
      { id: 'play', inner: '<path d="M4.5 2.8 13 8l-8.5 5.2z"/>' },
      { id: 'pause', inner: '<path d="M5 3v10M11 3v10"/>' },
      { id: 'volume', inner: '<path d="M2.5 6v4h2.8L9 13V3L5.3 6z"/><path d="M11.5 5.5a3.2 3.2 0 010 5M13.3 3.8a6 6 0 010 8.4"/>' },
      { id: 'mic', inner: '<rect x="6" y="2" width="4" height="8" rx="2"/><path d="M3.5 8a4.5 4.5 0 009 0M8 12.5V14M5.5 14h5"/>' },
      { id: 'camera', inner: '<path d="M2 5h2.4l1-1.7h5.2L11.6 5H14v8.5H2z"/><circle cx="8" cy="9" r="2.6"/>' },
      { id: 'headphone', inner: '<path d="M2.5 9a5.5 5.5 0 0111 0"/><rect x="2" y="8.5" width="2.6" height="5" rx="1"/><rect x="11.4" y="8.5" width="2.6" height="5" rx="1"/>' },
      { id: 'monitor', inner: '<rect x="1.8" y="2.5" width="12.4" height="8.5" rx="1.5"/><path d="M8 11v2.8M5 13.8h6"/>' },
      { id: 'laptop', inner: '<rect x="3" y="3" width="10" height="7" rx="1"/><path d="M1.5 12.5h13l-1-2.5h-11z"/>' },
      { id: 'phone', inner: '<rect x="4.5" y="1.8" width="7" height="12.4" rx="1.6"/><path d="M7 12.2h2"/>' },
      { id: 'tablet', inner: '<rect x="3" y="1.8" width="10" height="12.4" rx="1.8"/><circle cx="8" cy="12.2" r=".7"/>' },
      { id: 'wifi', inner: '<path d="M1.8 5.5a9.2 9.2 0 0112.4 0M4.2 8a5.8 5.8 0 017.6 0M6.4 10.3a2.6 2.6 0 013.2 0"/><circle cx="8" cy="12.6" r=".8"/>' },
      { id: 'server', inner: '<rect x="2.5" y="2.2" width="11" height="4.6" rx="1.2"/><rect x="2.5" y="9.2" width="11" height="4.6" rx="1.2"/><path d="M5 4.5h.01M5 11.5h.01M8 4.5h4M8 11.5h4"/>' },
      { id: 'database', inner: '<ellipse cx="8" cy="3.5" rx="5.5" ry="2.2"/><path d="M2.5 3.5v9c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2v-9"/><path d="M2.5 8c0 1.2 2.5 2.2 5.5 2.2s5.5-1 5.5-2.2"/>' },
      { id: 'terminal', inner: '<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.6"/><path d="M4.5 6.2 6.8 8l-2.3 1.8M8.2 10h3"/>' },
      { id: 'git', inner: '<circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="8" r="1.6"/><path d="M4 5.1v5.8M4 8c0-2 1.5-3 3-3h2.8"/>' },
      { id: 'bug', inner: '<rect x="5" y="5" width="6" height="7" rx="3"/><path d="M5 8H2.5M11 8h2.5M5.5 6 3.5 4.2M10.5 6l2-1.8M5.5 10.5 3.5 12M10.5 10.5l2 1.5M6 3.5 8 3l2 .5"/>' },
      { id: 'shield', inner: '<path d="M8 1.8 13 3.8v4.4c0 3.2-2.1 5.2-5 6-2.9-.8-5-2.8-5-6V3.8z"/>' },
      { id: 'key', inner: '<circle cx="5" cy="11" r="2.6"/><path d="M6.9 9.1 13 3M10.5 5.5l2 2M12.2 3.8l1.6 1.6"/>' },
      { id: 'filter', inner: '<path d="M2 3h12L9.5 8.2V13l-3-1.5V8.2z"/>' },
      { id: 'sort', inner: '<path d="M5 2.5v11M2.5 5 5 2.5 7.5 5M11 13.5v-11M8.5 11l2.5 2.5L13.5 11"/>' },
      { id: 'menu', inner: '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/>' },
      { id: 'ellipsis', inner: '<circle cx="3.5" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.5" cy="8" r="1"/>' },
      { id: 'arrow-up', inner: '<path d="M8 13V3M4 7l4-4 4 4"/>' },
      { id: 'arrow-down', inner: '<path d="M8 3v10M4 9l4 4 4-4"/>' },
      { id: 'arrow-left', inner: '<path d="M13 8H3M7 4 3 8l4 4"/>' },
      { id: 'arrow-right', inner: '<path d="M3 8h10M9 4l4 4-4 4"/>' },
      { id: 'sun', inner: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M3.4 12.6l1.4-1.4M11.2 4.8l1.4-1.4"/>' },
      { id: 'moon', inner: '<path d="M13 10.2A5.5 5.5 0 015.8 3 5.5 5.5 0 1013 10.2z"/>' },
      { id: 'rain', inner: '<path d="M4.2 11h7.3a2.6 2.6 0 00.4-5.2A3.8 3.8 0 004.2 6 2.6 2.6 0 004.2 11z"/><path d="M5 12.5l-.6 1.8M8 12.5l-.6 1.8M11 12.5l-.6 1.8"/>' },
      { id: 'snow', inner: '<path d="M8 2v12M3 5l10 6M13 5 3 11"/>' },
      { id: 'wind', inner: '<path d="M2 5.5h6.5a2 2 0 10-2-2M2 8.5h10a2 2 0 11-2 2M2 11.5h5"/>' },
      { id: 'leaf', inner: '<path d="M13.5 2.5C6 2.5 2.5 6 2.5 10.5c0 2 1.5 3 3 3 4.5 0 8-3.5 8-11z"/><path d="M2.5 13.5 9 7"/>' },
      { id: 'fire', inner: '<path d="M8 1.8c.5 2.6-2.5 3.4-2.5 6.6a2.5 2.5 0 005 0c0-1.2-.6-2.1-1.3-2.9-.3 1.2-1.4 1-1.2-3.7z"/>' },
      { id: 'coffee', inner: '<path d="M2.5 5.5h9V10a3 3 0 01-3 3H5.5a3 3 0 01-3-3z"/><path d="M11.5 6.5H13a1.8 1.8 0 010 3.5h-1.5"/><path d="M4 2.2c0 .8.8 1 .8 1.8M7 2.2c0 .8.8 1 .8 1.8"/>' },
      { id: 'gift', inner: '<rect x="2" y="6" width="12" height="8" rx="1"/><path d="M2 8.5h12M8 6v8"/><path d="M8 6C6.5 3 3 3 4 4.8 4.5 6 8 6 8 6zM8 6c1.5-3 5-3 4-1.2C11.5 6 8 6 8 6z"/>' },
      { id: 'wallet', inner: '<rect x="2" y="4" width="12" height="9" rx="1.6"/><path d="M2 6.8h12"/><circle cx="11" cy="9.5" r=".9"/>' },
      { id: 'card', inner: '<rect x="1.8" y="3.5" width="12.4" height="9" rx="1.6"/><path d="M1.8 6.5h12.4M4 9.5h3"/>' },
      { id: 'receipt', inner: '<path d="M3.5 2h9v12l-1.5-1-1.5 1-2-1-2 1-1 1-1-1z"/><path d="M6 5.5h5M6 8h5M6 10h3"/>' },
      { id: 'trend', inner: '<path d="M2 11.5 6 7l2.5 2L14 3.5"/><path d="M10 3.5h4v4"/>' },
      { id: 'pie', inner: '<path d="M8 2a6 6 0 106 6H8z"/><path d="M9.5 1.8A5.2 5.2 0 0114.2 6.5H9.5z"/>' },
      { id: 'activity', inner: '<path d="M1.5 8h3l1.8-4.5L9 12.5 10.8 8h3.7"/>' },
      { id: 'target', inner: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="3"/><circle cx="8" cy="8" r=".6"/>' },
      { id: 'trophy', inner: '<path d="M4.5 2.5h7V7a3.5 3.5 0 01-7 0z"/><path d="M4.5 4H2.2v1.2A2 2 0 014.5 7M11.5 4h2.3v1.2A2 2 0 0011.5 7M8 10.5V13M5.5 13.5h5"/>' },
      { id: 'rocket', inner: '<path d="M8 1.8c2.5 1.8 3.5 4.4 3.5 7.2l-1.8 1.8H6.3l-1.8-1.8c0-2.8 1-5.4 3.5-7.2z"/><circle cx="8" cy="6.2" r="1.2"/><path d="M6.3 10.8 4 13.5M9.7 10.8 12 13.5M8 10.8v2.7"/>' },
      { id: 'bulb', inner: '<path d="M8 1.8a4 4 0 00-2.5 7.1c.6.5.8 1 .8 1.8h3.4c0-.8.2-1.3.8-1.8A4 4 0 008 1.8z"/><path d="M6.2 12.6h3.6M6.8 14.2h2.4"/>' },
      { id: 'palette', inner: '<path d="M8 1.8a6.2 6.2 0 000 12.4c1.3 0 1.8-1 1.2-2-.5-1 .1-2 1.3-2h1.3A3.2 3.2 0 0014.2 7 6.2 6.2 0 008 1.8z"/><circle cx="4.6" cy="7.2" r=".7"/><circle cx="7.2" cy="4.4" r=".7"/><circle cx="10.4" cy="6" r=".7"/>' },
      { id: 'book-open', inner: '<path d="M2 3.5c2 0 4 .3 6 1.4 2-1.1 4-1.4 6-1.4v9c-2 0-4 .3-6 1.4-2-1.1-4-1.4-6-1.4z"/><path d="M8 4.9v9"/>' },
      { id: 'graduation', inner: '<path d="M1.5 6 8 2.5 14.5 6 8 9.5z"/><path d="M4 7.8v3.4c1.4 1.2 2.8 1.6 4 1.6s2.6-.4 4-1.6V7.8M14 6v4"/>' },
      { id: 'translate', inner: '<path d="M2 3h6M5 2v1.5M3 3c.3 2.5 2 4.5 4 5.5M7 3c-.5 2.5-2 4.5-4.5 5.5"/><path d="M8.5 13.5l2.8-6.5 2.8 6.5M9.5 11.5h3.6"/>' },
      { id: 'compass', inner: '<circle cx="8" cy="8" r="6"/><path d="M10.6 5.4 9.2 9.2 5.4 10.6 6.8 6.8z"/>' },
      { id: 'map', inner: '<path d="M1.8 4 5.5 2.5 10.5 4.5 14.2 3v9L10.5 13.5 5.5 11.5 1.8 13z"/><path d="M5.5 2.5v9M10.5 4.5v9"/>' },
      { id: 'plane', inner: '<path d="M8 1.8c.9 0 1.5 1 1.5 2.4v2.4l4.5 2.6v1.6L9.5 9.4v2.8l2 1.4v1.2L8 14l-3.5.8v-1.2l2-1.4V9.4L2 10.8V9.2l4.5-2.6V4.2C6.5 2.8 7.1 1.8 8 1.8z"/>' },
      { id: 'car', inner: '<path d="M2 10.5V8l1.7-3.5h8.6L14 8v2.5"/><path d="M1.8 10.5h12.4v2.3h-2V11H3.8v1.8h-2z"/><path d="M4.5 8h7"/>' },
      { id: 'eye', inner: '<path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="2.2"/>' },
      { id: 'eye-off', inner: '<path d="M2 2l12 12M6.3 4.1A7.5 7.5 0 018 3.5c4 0 6.5 4.5 6.5 4.5a11 11 0 01-2 2.4M4 5.1A11.5 11.5 0 001.5 8S4 12.5 8 12.5c.9 0 1.8-.2 2.5-.6"/>' },
      { id: 'smile', inner: '<circle cx="8" cy="8" r="6"/><path d="M5.3 9.5a3.3 3.3 0 005.4 0"/><circle cx="6" cy="6.5" r=".6"/><circle cx="10" cy="6.5" r=".6"/>' },
      { id: 'cpu', inner: '<rect x="4" y="4" width="8" height="8" rx="1.2"/><rect x="6.3" y="6.3" width="3.4" height="3.4" rx=".5"/><path d="M6 1.8v2.2M10 1.8v2.2M6 12v2.2M10 12v2.2M1.8 6H4M1.8 10H4M12 6h2.2M12 10h2.2"/>' },
      { id: 'battery', inner: '<rect x="1.8" y="4.5" width="10.4" height="7" rx="1.5"/><path d="M13.8 7v2"/><path d="M4 6.5h2.2v3H4z"/>' },
      { id: 'plug', inner: '<path d="M6 1.8v3.4M10 1.8v3.4M3.8 5.2h8.4v2.6a4.2 4.2 0 01-8.4 0z"/><path d="M8 12v2.4"/>' },
      { id: 'medical', inner: '<rect x="2" y="4" width="12" height="9.5" rx="2"/><path d="M8 6.5v4.5M5.8 8.7h4.4M5.5 4V2.5h5V4"/>' },
      { id: 'heart-pulse', inner: '<path d="M8 13.5S2 10 2 5.8A3 3 0 018 4a3 3 0 016 1.8C14 10 8 13.5 8 13.5z"/><path d="M4.2 8h2l1-1.8 1.4 3 1-1.2h2"/>' },
      { id: 'fitness', inner: '<path d="M4.5 5.5v5M2.5 6.5v3M11.5 5.5v5M13.5 6.5v3M4.5 8h7"/>' },
      { id: 'qr', inner: '<path d="M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2z"/><path d="M10 10h1.5v1.5H10zM12.5 12.5H14V14h-1.5zM7 2v2M7 6v3M2 7h2M10 7h2"/>' },
      { id: 'scan', inner: '<path d="M2 5.5V3a1 1 0 011-1h2.5M9.5 2H12a1 1 0 011 1v2.5M14 10.5V13a1 1 0 01-1 1h-2.5M6.5 14H4a1 1 0 01-1-1v-2.5M2 8h12"/>' },
      { id: 'folder-plus', inner: '<path d="M2 4.5h4.2l1.3 1.5H14v6.5H2z"/><path d="M8 7.5v3.5M6.2 9.2h3.6"/>' },
      { id: 'star-line', inner: '<path d="M8 2l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.8 4.2 13.8l.7-4.3-3.1-3 4.3-.6z"/>' },
      { id: 'bolt', inner: '<path d="M9 1.8 3 9h4l-1 5.2L13 7H9z"/>' },
      { id: 'puzzle-piece', inner: '<path d="M2.5 3h3.8a1.6 1.6 0 113 0h3.2v8.5h-3.2a1.6 1.6 0 11-3 0H2.5z"/>' },
      { id: 'box', inner: '<path d="M2 4.5 8 2l6 2.5v7L8 14l-6-2.5z"/><path d="M2 4.5 8 7l6-2.5M8 7v7"/>' },
      { id: 'kanban', inner: '<rect x="2" y="2" width="3.4" height="9" rx="1"/><rect x="6.3" y="2" width="3.4" height="12" rx="1"/><rect x="10.6" y="2" width="3.4" height="6" rx="1"/>' },
      { id: 'calendar-plus', inner: '<rect x="2" y="3" width="12" height="11" rx="1.5"/><path d="M2 6.5h12M5.5 1.8v2.4M10.5 1.8v2.4M8 8.5v4M6 10.5h4"/>' },
    ]

    const EMOJI = [...new Set([
      '🚀', '✨', '🔥', '⭐', '🌟', '💡', '📦', '📁', '📂', '🗂️', '🧩', '🛠️',
      '⚙️', '🔧', '🔨', '🧪', '🧬', '🔬', '📊', '📈', '📉', '🗺️', '🌐', '🧭',
      '🏠', '🏢', '🏗️', '🧱', '🌱', '🌳', '🍀', '🌸', '🌈', '☀️', '🌙', '⚡',
      '❄️', '💧', '🌊', '🎯', '🎨', '🎵', '🎮', '🏆', '🥇', '💎', '🔑', '🔒',
      '🔓', '📌', '📎', '🔖', '🧠', '🤖', '👾', '🐙', '🐳', '🦊', '🐼', '🦄',
      '🍎', '🍋', '🍇', '🍩', '☕', '🧊',
      // —— 常用补充 ——
      '✅', '❌', '❗', '❓', '⚠️', 'ℹ️', '💯', '🔔', '🔕', '🔍', '🔎', '📢',
      '📣', '💬', '💭', '📝', '✏️', '🖊️', '📓', '📔', '📚', '📖', '📰', '📋',
      '📌', '📅', '📆', '⏰', '⏱️', '🕒', '⏳', '🔄', '🔁', '🔂', '⏩', '⏸️',
      '▶️', '⏹️', '⏺️', '🔀', '🔀', '🆕', '🆓', '🆗', '🆙', '🆒', '🆘', '🔰',
      '💻', '🖥️', '⌨️', '🖱️', '🖨️', '📱', '📞', '☎️', '📠', '📺', '📻', '🎙️',
      '🎧', '🎤', '📷', '📸', '📹', '🎥', '📼', '💿', '📀', '🧮', '💾', '💽',
      '🛰️', '📡', '🔋', '🔌', '🖲️', '🕹️', '🧲', '🧰', '🧲', '🪛', '🪚', '🔧',
      '🧪', '⚗️', '🧫', '🧬', '🩺', '💉', '💊', '🩹', '🩼', '🛡️', '⚔️', '🗡️',
      '🔫', '💣', '🧨', '🪓', '⛏️', '🛠️', '🗜️', '⚖️', '🔗', '⛓️', '🧷', '🔩',
      '🔐', '🔏', '🔑', '🗝️', '🧿', '🪬', '🛑', '🚧', '🚦', '🚥', '🛤️', '🛣️',
      '🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚',
      '🚛', '🚜', '🛵', '🏍️', '🛴', '🚲', '🛺', '✈️', '🛫', '🛬', '🚁', '🚀',
      '🛸', '🚢', '⛴️', '🛳️', '⛵', '🚤', '🛶', '⚓', '🚂', '🚆', '🚇', '🚊',
      '🏠', '🏡', '🏘️', '🏚️', '🏗️', '🏭', '🏬', '🏣', '🏤', '🏥', '🏦', '🏨',
      '🏪', '🏫', '🏩', '💒', '🏛️', '⛪', '🕌', '🛕', '🕍', '⛩️', '🕋', '🏕️',
      '🏖️', '🏝️', '🌋', '⛰️', '🏔️', '🗻', '🏟️', '🎡', '🎢', '🎠', '⛲', '⛱️',
      '🌍', '🌎', '🌏', '🌐', '🗺️', '🧭', '📍', '📌', '🚩', '🎌', '🏁', '🏴',
      '☀️', '🌤️', '⛅', '🌥️', '☁️', '🌦️', '🌧️', '⛈️', '🌩️', '🌨️', '🌪️', '🌫️',
      '🌈', '❄️', '🔥', '💧', '🌊', '🌙', '⭐', '🌟', '✨', '💫', '☄️', '🪐',
      '💪', '👏', '🙌', '👌', '👍', '👎', '🤝', '🙏', '💯', '👀', '🧑‍💻', '🧑‍🎨',
      '🧑‍🔬', '🧑‍🏫', '🧑‍💼', '🧑‍🔧', '🧙', '🦸', '🦹', '🧝', '🧟', '👻', '👾', '🤖',
      '🐰', '🐱', '🐶', '🐼', '🦊', '🐻', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸',
      '🐵', '🐔', '🐧', '🐦', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝',
      '🐞', '🦋', '🐌', '🐢', '🐍', '🐙', '🦑', '🦐', '🦀', '🐡', '🐠', '🐟',
      '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🦓', '🦒', '🐘', '🦏', '🐫', '🐑',
      '🌵', '🎄', '🌲', '🌴', '🌳', '🌱', '🌿', '☘️', '🍀', '🍁', '🍂', '🌷',
      '🌸', '🌺', '🌻', '🌼', '🍄', '🌾', '💐', '🪴', '🎍', '🎋', '🎈', '🎉',
      '🎊', '🎁', '🎀', '🎂', '🍰', '🧁', '🍭', '🍬', '🍫', '🍿', '🍕', '🍔',
      '🍟', '🌮', '🍣', '🍜', '🍝', '🍱', '🥗', '🍎', '🍊', '🍋', '🍉', '🍇',
      '🍓', '🫐', '🍒', '🥝', '🍍', '🥝', '🍩', '🍪', '☕', '🍵', '🧋', '🥤',
      '🍺', '🍻', '🥂', '🍷', '🍸', '🍹', '⚽', '🏀', '🏈', '⚾', '🎾', '🏐',
      '🏉', '🎱', '🏓', '🏸', '🥊', '🥋', '⛳', '⛸️', '🎿', '🛷', '🥌', '🎯',
      '🎣', '🤿', '🎽', '🎿', '🛹', '🛼', '🥇', '🥈', '🥉', '🏆', '🏅', '🎖️',
      '🎨', '🖼️', '🎭', '🎬', '🎤', '🎧', '🎼', '🎹', '🥁', '🎷', '🎺', '🎸',
      '🪕', '🎻', '🎲', '♟️', '🎰', '🧩', '🎮', '🕹️', '🃏', '🀄', '🎴', '🎟️',
      '🎫', '🎪', '🎢', '🎡', '🎠', '🎁', '💎', '💍', '👑', '👒', '🎩', '🧢',
      '👓', '🕶️', '🥽', '💼', '👜', '👝', '🎒', '🧳', '☂️', '🌂', '💄', '💋',
      '💌', '💘', '💝', '💖', '💗', '💓', '💞', '💕', '❣️', '💔', '❤️', '🧡',
      '💚', '💙', '💜', '🖤', '🤍', '🤎', '💤', '💢', '💥', '💫', '💦', '💨',
    ])]

    function glyphById(id) {
      for (const g of GLYPHS) if (g.id === id) return g
      return null
    }

    function glyphSvg(id, size) {
      const g = glyphById(id)
      if (!g) return ''
      const s = size || 16
      return `<svg viewBox="0 0 16 16" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g.inner}</svg>`
    }

    function iconIsGlyph(value) {
      return typeof value === 'string' && value.startsWith('svg:') && glyphById(value.slice(4)) !== null
    }

    // 把图标值（svg:<id> / 任意 emoji 或字符 / 空）画进一个 span
    function fillIconSpan(span, value, fallbackHtml) {
      span.innerHTML = ''
      if (!value) {
        if (fallbackHtml) span.innerHTML = fallbackHtml
        return
      }
      if (iconIsGlyph(value)) {
        span.innerHTML = glyphSvg(value.slice(4))
        return
      }
      span.textContent = value
    }

    // R11：克隆官方 SVG 时把其内部 id（mask / clipPath / 渐变 / use 目标等）
    // 重写成每个副本独有的 id。否则列表项、分组浮窗里的副本会与原 nav 中的
    // 原件以及彼此共用同一 id：引用会解析到第一个同名节点（Tab 列表态下原
    // nav 被隐藏），带 mask 的图标（如上下文洞察）因此退化成整块黑块。
    let iconCloneSeq = 0
    function officialIconCloneHtml(node) {
      const clone = node.cloneNode(true)
      if (!(clone instanceof Element)) return ''
      const ids = new Map()
      for (const el of [clone, ...clone.querySelectorAll('[id]')]) {
        if (!el.hasAttribute('id')) continue
        const old = el.getAttribute('id')
        if (!old || ids.has(old)) continue
        const id = `sbg-ic-${++iconCloneSeq}`
        ids.set(old, id)
        el.setAttribute('id', id)
      }
      if (ids.size) {
        // url(#id) 资源引用与 href="#id" 片段引用同步改指新 id。
        const rewrite = (value) => value
          .replace(/url\(\s*#([^)\s]+)\s*\)/g, (m, id) => ids.has(id) ? `url(#${ids.get(id)})` : m)
          .replace(/^#(.+)$/, (m, id) => ids.has(id) ? `#${ids.get(id)}` : m)
        for (const el of [clone, ...clone.querySelectorAll('*')]) {
          for (const attr of [...el.attributes]) {
            if (!attr.value.includes('#')) continue
            const next = rewrite(attr.value)
            if (next !== attr.value) attr.value = next
          }
        }
      }
      return clone.outerHTML
    }

    // 取一个图标按钮里「官方原始图标」的 HTML（用于选择器默认预览 / 分组回退）。
    // 不能直接 btn.querySelector('svg')：自定义图标也是 svg（甚至 emoji 让查询为空），
    // 而且图片型官方图标（<img>，如音乐插件）根本不是 svg。
    function originalIconHtml(btn) {
      if (!btn) return ''
      for (const node of btn.querySelectorAll('svg, img')) {
        if (node.closest('[data-sbg-el]')) continue
        // 跳过官方 trailing 徽章/内容区里的节点
        const owner = node.closest('[class*="panelTrailing"]')
        if (owner) continue
        // R11：回退官方图标时返回带独立 id 的副本，避免 mask 引用失效成黑块。
        return officialIconCloneHtml(node)
      }
      return ''
    }

    // L5.3/R14：自定义插件图标的统一取值——只认 iconOverrides 自有键并去除首尾空白；
    // 不改写、不删除用户已保存的自定义图标，Tab 分组列表 / 浮窗与网格共用同一份配置。
    function customPluginIcon(name) {
      if (!name || !config || !config.iconOverrides || typeof config.iconOverrides !== 'object') return ''
      if (!Object.prototype.hasOwnProperty.call(config.iconOverrides, name)) return ''
      const raw = config.iconOverrides[name]
      return typeof raw === 'string' ? raw.trim() : ''
    }

    // L5.3/R14：把自定义插件图标（svg:<id> 内置描边字形 / emoji / 字符）画进任意图标槽；
    // 有自定义时优先画自定义、不再渲染官方回退；没有自定义时才回退官方原始图标。
    // data-sbg-custom-icon 标记供列表自定义图标样式命中（svg 或 text）。
    function fillCustomPluginIcon(span, name, liveBtn) {
      const custom = customPluginIcon(name)
      if (custom) span.setAttribute('data-sbg-custom-icon', iconIsGlyph(custom) ? 'svg' : 'text')
      else span.removeAttribute('data-sbg-custom-icon')
      fillIconSpan(span, custom, custom ? '' : originalIconHtml(liveBtn))
      return span
    }

    // L5.3/R14：Tab 单列插件条目的图标槽（分组区块 / 组浮窗的成员行复用同一解析）。
    // 自定义图标优先，官方图标回退；图标缺失时保留空槽，不影响名称与整行点击。
    function renderPluginListIcon(name, liveBtn, className) {
      return fillCustomPluginIcon(el('span', {
        class: className || 'sbg-plugin-list-icon',
        'data-sbg-icon-name': name,
      }), name, liveBtn)
    }
    // ---------- 内联 UI 图标 ----------
    const UI = {
      gear: '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="2.1"/><path d="M8 1.6v1.5M8 12.9v1.5M1.6 8h1.5M12.9 8h1.5M3.5 3.5l1 1M11.5 11.5l1 1M3.5 12.5l1-1M11.5 4.5l1-1"/></svg>',
      chevronUp: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 7.5 6 4l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      chevronDown: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      chevronLeft: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M7.5 2.5 4 6l3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      close: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
      check: '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.2 6.3l2.6 2.6 5-5.4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
      grip: '<svg viewBox="0 0 12 12" aria-hidden="true"><g fill="currentColor"><circle cx="3.5" cy="2.5" r="1"/><circle cx="8.5" cy="2.5" r="1"/><circle cx="3.5" cy="6" r="1"/><circle cx="8.5" cy="6" r="1"/><circle cx="3.5" cy="9.5" r="1"/><circle cx="8.5" cy="9.5" r="1"/></g></svg>',
    }

    // ---------- DOM 小工具 ----------
    function el(tag, attrs, ...children) {
      const node = document.createElement(tag)
      if (attrs) {
        for (const [k, v] of Object.entries(attrs)) {
          if (v === undefined || v === null || v === false) continue
          if (k === 'class') node.className = v
          else if (k === 'text') node.textContent = v
          else if (k === 'html') node.innerHTML = v
          else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v)
          else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v)
          else node.setAttribute(k, v === true ? '' : String(v))
        }
      }
      for (const c of children.flat()) {
        if (c === null || c === undefined || c === false) continue
        node.append(typeof c === 'string' ? document.createTextNode(c) : c)
      }
      return node
    }

    // ---------- 布局 CSS ----------
    function buildCss() {
      const d = DENSITY[config.density] || DENSITY.compact
      // R9：优先复用宿主明暗主题令牌；宿主未提供时回退到浅色安全值
      const surface = 'var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-primary, #fff)))'
      const subtle = 'var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-secondary, rgba(0,0,0,.05)))'
      const hover = 'var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.06))'
      const accent = 'var(--dsw-alias-state-business-primary, #4d6bfe)'
      const line = 'var(--dsw-alias-border-l2, rgba(0,0,0,.12))'
      return `
/* ===== 宿主 grid 行模板：row1 顶距 · row2 工具条 · row3 分组条 · row4 图标区 · row5 间隔 · row6 分隔线 · row7 工作区 ===== */
[data-sidebar-scrollport] {
  grid-template-rows: 8px max-content max-content max-content 2px max-content max-content !important;
}
/* L1.2/R2：tabs 模式独立行模板——row1 顶距 · row2 两级 Tab · row3 插件工具条 ·
   row4 唯一弹性内容行(1fr) · row5 间隔 · row6/row7 归零。
   工作区与插件区内容都只占用 row4 这一条弹性行，二者互相 display:none，不共享/争抢尺寸。 */
[data-sidebar-scrollport][data-sbg-layout='tabs'] {
  grid-template-rows: 8px max-content max-content minmax(0, 1fr) 2px 0 0 !important;
  align-content: stretch !important;
  min-height: 0 !important;
}
/* L1.2/R2：插件 Tab 的整屏容器——插件列表占满 row4（Tab 条与工具条以下的全部侧栏高度）。
   高度锁定为所在网格区 100%，内容超出时仅容器内部纵向滚动，绝不撑高侧栏或挤压工作区。 */
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-plugin-list]:not([hidden]) {
  grid-column: 2 !important;
  grid-row: 4 !important;
  align-self: stretch !important;
  justify-self: stretch !important;
  width: 100% !important;
  min-width: 0 !important;
  height: 100% !important;
  max-height: 100% !important;
  min-height: 0 !important;
  box-sizing: border-box !important;
  overflow-x: hidden !important;
  overflow-y: auto !important;
  overscroll-behavior: contain !important;
  scrollbar-gutter: stable !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-plugin-list] > * {
  flex: 0 0 auto !important;
}
/* L1.2/R2：工作区 Tab 激活时插件列表整块退出布局（display:none），不残留、不占高度 */
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='workspace'] > [data-sbg-plugin-list] {
  display: none !important;
}
[data-sidebar-scrollport]::after { grid-row: 5 !important; }
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs {
  grid-column: 2 !important;
  grid-row: 2 !important;
  display: flex !important;
  gap: 4px !important;
  padding: 2px 6px !important;
  min-width: 0 !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs[hidden] { display: none !important; }
[data-sidebar-scrollport] .sbg-sidebar-tabs { display: none !important; }
[data-sidebar-scrollport] .sbg-sidebar-tab {
  flex: 1 1 0 !important;
  min-width: 0 !important;
  cursor: pointer !important;
  border: 0 !important;
  background: transparent !important;
  color: var(--dsw-alias-label-secondary, #888) !important;
  font-size: 12px !important;
  padding: 5px 0 !important;
  border-radius: 5px !important;
}
[data-sidebar-scrollport] .sbg-sidebar-tab.active,
[data-sidebar-scrollport] .sbg-sidebar-tab[aria-selected='true'] {
  color: var(--dsw-alias-state-business-primary, #4d6bfe) !important;
  background: ${hover} !important;
  font-weight: 600 !important;
}
/* L1.3/R2：双整屏 Tab 入口交互态——两枚等宽入口互斥选中（aria-selected 单一状态），
   悬停与键盘焦点可见；标签单行省略，不撑破侧栏宽度，Tab 条永远可点不遮挡。 */
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs {
  grid-column: 2 !important;
  grid-row: 2 !important;
  display: flex !important;
  flex: 0 0 auto !important;
  gap: 4px !important;
  padding: 2px 6px !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
  position: relative !important;
  z-index: 5 !important;
  pointer-events: auto !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs .sbg-sidebar-tab {
  appearance: none !important;
  flex: 1 1 0 !important;
  min-width: 0 !important;
  height: 26px !important;
  box-sizing: border-box !important;
  font-family: inherit !important;
  font-size: 12px !important;
  line-height: 1.4 !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  cursor: pointer !important;
  transition: background-color .12s ease, color .12s ease !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs .sbg-sidebar-tab:hover {
  background: ${hover} !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs .sbg-sidebar-tab[aria-selected='true']:hover {
  color: var(--dsw-alias-state-business-primary, #4d6bfe) !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs .sbg-sidebar-tab:focus-visible {
  outline: 2px solid ${accent} !important;
  outline-offset: -2px !important;
}
/* Tabs 模式：插件区 / 工作区列表互斥，各占整个侧栏 */
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > :not([data-sbg-tools]):not([data-sbg-divider]):not([data-sbg-groups]):not([data-sbg-plugin-list]):not(nav):not(.sbg-sidebar-tabs) { display: none !important; }
/* L2.1/R3：插件 Tab 顶部筛选与设置栏——紧贴「工作区 / 插件」整屏 Tab，
   独占 row3：筛选框弹性占满剩余宽度，设置按钮固定 26×26 且始终可点；
   该栏独立于 row4 的插件列表，不随列表滚动、不压盖 Tab 入口，工作区 Tab 下整栏退出布局。 */
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-tools] {
  grid-column: 2 !important;
  grid-row: 3 !important;
  display: flex !important;
  align-items: center !important;
  flex: 0 0 auto !important;
  gap: 4px !important;
  width: 100% !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
  padding: 2px 0 4px !important;
  position: relative !important;
  z-index: 4 !important;
  pointer-events: auto !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-tools] > input[data-sbg-search] {
  flex: 1 1 auto !important;
  width: auto !important;
  min-width: 0 !important;
  height: 26px !important;
  pointer-events: auto !important;
  cursor: text !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-tools] > button[data-sbg-gear] {
  flex: 0 0 26px !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 26px !important;
  height: 26px !important;
  padding: 0 !important;
  pointer-events: auto !important;
  cursor: pointer !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-tools] > input[data-sbg-search]:focus-visible,
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-tools] > button[data-sbg-gear]:focus-visible {
  outline: 2px solid ${accent} !important;
  outline-offset: -2px !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > nav { grid-row: 4 !important; }
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='workspace'] > nav:not([data-sbg-more-proxy]),
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='workspace'] > [data-sbg-groups],
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='workspace'] > [data-sbg-divider],
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='workspace'] > [data-sbg-tools],
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='workspace'] > [data-sbg-plugin-list] {
  display: none !important;
}
[data-sidebar-scrollport][data-sbg-layout='tabs'][data-sbg-sidebar-tab='workspace'] > :not([data-sbg-tools]):not([data-sbg-divider]):not([data-sbg-groups]):not([data-sbg-plugin-list]):not(nav):not(.sbg-sidebar-tabs) {
  grid-column: 2 !important;
  grid-row: 3 / -1 !important;
  align-self: stretch !important;
  min-width: 0 !important;
  min-height: 0 !important;
  height: 100% !important;
  max-height: 100% !important;
  box-sizing: border-box !important;
  overflow-y: auto !important;
  overscroll-behavior: contain !important;
}
/* ===== R1: 工作区保活——Tab 列表模式只改变插件区展示 =====
   工作区由宿主挂载原工作空间、文件夹、任务与对话列表；本插件不再按启发式规则
   把工作区条目标记成“工作区专属插件”，也不隐藏、迁移、克隆或替换工作区内的任何
   条目（原按插件属性隐藏工作区子项的规则已整段移除，避免宿主工作区列表被清空）。 */
/* L2.1/R9：两级 Tab 入口恒置最上层且保持可点击，任何插件/工具条不得覆盖 */
[data-sidebar-scrollport][data-sbg-layout='tabs'] > .sbg-sidebar-tabs { grid-row: 2 !important; position: relative !important; z-index: 5 !important; }
[data-sidebar-scrollport] > nav,
[data-sidebar-scrollport] > nav[data-sbg-grid] {
  grid-column: 2 !important;
  grid-row: 4 !important;
  min-width: 0 !important;
}
[data-sidebar-scrollport] [hidden] { display: none !important; }
[data-sidebar-scrollport][data-sbg-collapsed] > nav { display: none !important; }

/* ===== 图标区（网格 / Tab 条） ===== */
[data-sidebar-scrollport] nav[data-sbg-grid] {
  display: grid !important;
  grid-template-columns: repeat(auto-fill, minmax(${d.cell}px, 1fr)) !important;
  gap: 2px !important;
  padding: 2px 0 !important;
  margin-bottom: 0 !important;
  flex-direction: unset !important;
  flex: none !important;
  overflow: visible !important;
}
/* 桌面图标网格：数量极多时在本区内滚动，不再把所有插件一路向下摊开。 */
[data-sidebar-scrollport] nav[data-sbg-grid][data-sbg-layout='grid'] {
  max-height: min(45vh, 280px) !important;
  overflow-x: hidden !important;
  overflow-y: auto !important;
  overscroll-behavior: contain !important;
  scrollbar-gutter: stable !important;
}
[data-sidebar-scrollport] nav[data-sbg-grid][data-sbg-layout='tabs'] {
  display: flex !important;
  flex-direction: row !important;
  flex-wrap: nowrap !important;
  overflow-x: auto !important;
  overflow-y: hidden !important;
  scrollbar-width: none !important;
  gap: 2px !important;
}
[data-sidebar-scrollport] nav[data-sbg-grid][data-sbg-layout='tabs']::-webkit-scrollbar { display: none !important; }
[data-sidebar-scrollport] nav[data-sbg-grid][data-sbg-layout='tabs'] [data-sbg-cell] { flex: 0 0 ${d.cell}px !important; }
[data-sidebar-scrollport] nav[data-sbg-grid][data-sbg-collapsed] { display: none !important; }

[data-sidebar-scrollport] [data-sbg-cell] {
  display: flex !important;
  position: relative !important;
  align-items: flex-start !important;
  justify-content: center !important;
  min-height: ${d.icon}px !important;
  min-width: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  border-inline-width: 0 !important;
  border-radius: ${d.radius}px !important;
  background: none !important;
  order: var(--sbg-order, 0) !important;
  user-select: none !important;
  -webkit-user-select: none !important;
}
[data-sidebar-scrollport] [data-sbg-cell] > * { min-width: 0 !important; }
[data-sidebar-scrollport] [data-sbg-cell][hidden] { display: none !important; }
[data-sidebar-scrollport] nav[data-sbg-grid] > [hidden] { display: none !important; }
[data-sidebar-scrollport] [data-sbg-cell] > :first-child {
  display: flex !important;
  flex: 1 1 auto !important;
  width: 100% !important;
  justify-content: center !important;
}
[data-sidebar-scrollport] [data-sbg-icon] {
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 100% !important;
  height: ${d.icon}px !important;
  min-height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  gap: 0 !important;
  border: none !important;
  border-inline-width: 0 !important;
  border-radius: ${d.radius}px !important;
  background: transparent !important;
  box-sizing: border-box !important;
  position: relative !important;
  cursor: pointer !important;
}
[data-sidebar-scrollport] [data-sbg-icon] svg {
  width: ${d.font}px !important;
  height: ${d.font}px !important;
}
[data-sidebar-scrollport] [data-sbg-icon]:hover { background-color: ${hover} !important; }
[data-sidebar-scrollport] [data-sbg-cell][data-sbg-active] [data-sbg-icon],
[data-sidebar-scrollport] [data-sbg-cell]:has([aria-current='page']) [data-sbg-icon] { background-color: ${hover} !important; }

/* 标签文字（列表态由官方样式接管） */
[data-sidebar-scrollport] [data-sbg-grid] [data-sbg-label] { display: none !important; }

/* 关键修复：网格态下，图标按钮里除「真正的图标节点」和自定义字形外，
   其余直接子元素一律隐藏。宿主的 .panelTrailing 带 margin-left:auto，
   只要它还参与布局，就会把官方图标顶到左边；而 override 按钮里它已被隐藏，
   所以改过图标的会居中、没改的会左对齐。统一隐藏后，所有图标都按同一套
   flex 居中规则渲染，与原图钉角标位置完全一致。 */
[data-sidebar-scrollport] [data-sbg-grid] [data-sbg-icon] > :not([data-sbg-glyph]):not([data-sbg-el]) { display: none !important; }

/* 「更多」按钮：彻底干掉可见文字。font-size:0 覆盖裸文本节点，
   非图标子元素 display:none 覆盖被 span/div 包裹的「更多」。
   svg/img 用显式 width/height，不受 font-size:0 影响。 */
[data-sidebar-scrollport] [data-sbg-more] [data-sbg-icon] { font-size: 0 !important; }
[data-sidebar-scrollport] [data-sbg-more] [data-sbg-icon] > :not(svg):not(img):not([data-sbg-el]) { display: none !important; }

/* 图钉角标：贴在图标视觉右上角，而不是贴合整格右上角 */
[data-sidebar-scrollport] [data-sbg-pin] {
  position: absolute !important;
  top: calc(50% - ${d.font / 2}px - 5px) !important;
  right: calc(50% - ${d.font / 2}px - 7px) !important;
  width: 15px !important;
  height: 15px !important;
  min-width: 0 !important;
  min-height: 0 !important;
  padding: 0 !important;
  margin: 0 !important;
  border: 0 !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  opacity: 0 !important;
  transition: opacity .12s ease;
  z-index: 3 !important;
  border-radius: 50% !important;
  background: ${surface} !important;
  color: var(--dsw-alias-label-caption, currentColor) !important;
  box-shadow: 0 0 0 1px var(--dsw-alias-border-l2, rgba(0,0,0,.08)) !important;
  cursor: pointer !important;
}
[data-sidebar-scrollport] [data-sbg-pin] svg { width: 10px !important; height: 10px !important; }
[data-sidebar-scrollport] [data-sbg-cell]:hover [data-sbg-pin],
[data-sidebar-scrollport] [data-sbg-pin]:focus-visible { opacity: 1 !important; }

/* 自定义图标（描边字形 / emoji / 字符） */
[data-sidebar-scrollport] [data-sbg-el] { display: none !important; }
/* 官方图标节点整块隐藏。 */
[data-sidebar-scrollport] [data-sbg-hidden] { display: none !important; }
/* 关键：override 按钮里，只有 [data-sbg-el] 参与布局，其余直接/间接子节点
   一律 display:none，杜绝宿主 wrapper 的 padding 把字形挤偏。 */
[data-sidebar-scrollport] [data-sbg-override] > :not([data-sbg-el]) { display: none !important; }
/* 自定义字形作为按钮直接子元素，铺满按钮居中 */
[data-sidebar-scrollport] [data-sbg-override] { font-size: 0 !important; }
/* 自定义图标铺满按钮居中：按钮本身是 data-sbg-icon（position:relative;width:100%），
   不依赖父级 flex，也不依赖 transform 的百分比参照。 */
/* 自定义字形：铺满按钮、内联居中。作为按钮直接子元素，继承按钮的 flex 居中。 */
[data-sidebar-scrollport] [data-sbg-override] [data-sbg-el] {
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  line-height: 1 !important;
  pointer-events: none !important;
  margin: 0 !important;
  padding: 0 !important;
  white-space: nowrap !important;
  width: 100% !important;
  height: ${d.icon}px !important;
}
[data-sidebar-scrollport] [data-sbg-override='svg'] [data-sbg-el] {
  font-size: ${d.font}px !important;
}
[data-sidebar-scrollport] [data-sbg-override='text'] [data-sbg-el] {
  font-family: inherit !important;
  font-size: ${d.textFont}px !important;
  font-weight: 400 !important;
  font-style: normal !important;
  letter-spacing: 0 !important;
  color: var(--dsw-alias-label-secondary, currentColor) !important;
}
[data-sidebar-scrollport] [data-sbg-override] [data-sbg-el] svg {
  display: block !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  stroke: currentColor;
}

/* ===== L5.3/R14：自定义插件图标在 Tab 单列 / 分组条目中保留并生效 ===== */
/* 自定义优先：带 data-sbg-custom-icon 的图标槽内只承载自定义字形（内置描边 svg 或 emoji / 字符），
   与官方回退图标共用同一图标盒尺寸与居中规则；分组列表重绘只重建行节点，不修改 iconOverrides。 */
[data-sidebar-scrollport] [data-sbg-plugin-list-item] .sbg-plugin-list-icon[data-sbg-custom-icon] {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  flex: 0 0 ${d.font}px !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  margin: 0 !important;
  padding: 0 !important;
  font-family: inherit !important;
  font-size: ${d.font}px !important;
  font-weight: 400 !important;
  font-style: normal !important;
  line-height: 1 !important;
  color: inherit !important;
  overflow: hidden !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list-item] .sbg-plugin-list-icon[data-sbg-custom-icon] > svg {
  display: block !important;
  flex: 0 0 auto !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  max-width: 100% !important;
  max-height: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  stroke: currentColor !important;
  pointer-events: none !important;
}
/* 拖动排序 */
[data-sidebar-scrollport] [data-sbg-dragging] { opacity: .4 !important; }
[data-sidebar-scrollport] [data-sbg-cell][data-sbg-drop]::before,
[data-sidebar-scrollport] [data-sbg-cell][data-sbg-drop]::after {
  content: '' !important;
  position: absolute !important;
  top: 2px !important;
  bottom: 2px !important;
  width: 2px !important;
  border-radius: 1px !important;
  background: ${accent} !important;
  z-index: 4 !important;
  pointer-events: none !important;
  display: none !important;
}
[data-sidebar-scrollport] [data-sbg-cell][data-sbg-drop='before']::before { display: block !important; left: -2px !important; }
[data-sidebar-scrollport] [data-sbg-cell][data-sbg-drop='after']::after { display: block !important; right: -2px !important; }
/* 分组格（图标网格）同样可拖动排序并显示插入位竖线。 */
[data-sidebar-scrollport] [data-sbg-groupcell] { cursor: grab !important; }
[data-sidebar-scrollport] [data-sbg-groupcell][data-sbg-drop]::before,
[data-sidebar-scrollport] [data-sbg-groupcell][data-sbg-drop]::after {
  content: '' !important;
  position: absolute !important;
  top: 2px !important;
  bottom: 2px !important;
  width: 2px !important;
  border-radius: 1px !important;
  background: ${accent} !important;
  z-index: 4 !important;
  pointer-events: none !important;
  display: none !important;
}
[data-sidebar-scrollport] [data-sbg-groupcell][data-sbg-drop='before']::before { display: block !important; left: -2px !important; }
[data-sidebar-scrollport] [data-sbg-groupcell][data-sbg-drop='after']::after { display: block !important; right: -2px !important; }
/* 拖拽分组悬停反馈：中心区重合时虚线框高亮目标（网格格、分组格、Tab 行通用）。 */
[data-sidebar-scrollport] [data-sbg-group-drop] {
  outline: 2px dashed ${accent} !important;
  outline-offset: -2px !important;
  border-radius: ${d.radius}px !important;
}

/* ===== 工具条（搜索框 + 齿轮，等宽一行） ===== */
[data-sidebar-scrollport] > [data-sbg-tools] {
  grid-column: 2 !important;
  grid-row: 2 !important;
  display: flex !important;
  align-items: center !important;
  gap: 4px !important;
  width: 100% !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
  padding: 2px 0 4px !important;
}
[data-sidebar-scrollport] [data-sbg-tools] input[data-sbg-search] {
  flex: 1 1 auto !important;
  width: auto !important;
  min-width: 0 !important;
  height: 26px !important;
  box-sizing: border-box !important;
  margin: 0 !important;
  padding: 0 8px !important;
  border-radius: 6px !important;
  border: .5px solid ${line} !important;
  background: ${subtle} !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
  font-size: 12px !important;
  font-family: inherit !important;
  outline: none !important;
  box-shadow: none !important;
}
[data-sidebar-scrollport] [data-sbg-tools] input[data-sbg-search]::placeholder { color: var(--dsw-alias-label-caption, #888) !important; }
[data-sidebar-scrollport] [data-sbg-tools] input[data-sbg-search]:focus { border-color: ${accent} !important; }
[data-sidebar-scrollport] [data-sbg-tools] button[data-sbg-gear] {
  flex: 0 0 auto !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 26px !important;
  height: 26px !important;
  min-width: 26px !important;
  padding: 0 !important;
  margin: 0 !important;
  border-radius: 6px !important;
  border: .5px solid ${line} !important;
  background: ${subtle} !important;
  color: var(--dsw-alias-label-secondary, inherit) !important;
  cursor: pointer !important;
  box-sizing: border-box !important;
}
[data-sidebar-scrollport] [data-sbg-tools] button[data-sbg-gear]:hover { background: ${hover} !important; }
[data-sidebar-scrollport] [data-sbg-tools] button[data-sbg-gear] svg { width: 14px !important; height: 14px !important; }

/* ===== L4.1/R9：插件列表沿用官方插件列表（SidebarRoot.module.css .panelList/.panelRow/.panelGlyph/.panelTitle）视觉与图标资源 ===== */
/* 列表出现时隐藏网格图标区、分组条与折叠分隔线，避免压盖 / 重复展示。 */
/* 列表出现时隐藏网格图标区、分组条与折叠分隔线，避免压盖 / 重复展示。 */
[data-sidebar-scrollport][data-sbg-plugin-list][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > nav:not([data-sbg-more-proxy]),
[data-sidebar-scrollport][data-sbg-plugin-list][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-groups],
[data-sidebar-scrollport][data-sbg-plugin-list][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > [data-sbg-divider] { display: none !important; }
/* 「更多」仍由官方按钮和官方 Menu 负责。这里把官方 nav 缩成与列表更多行完全重合的
   透明布局代理：按钮仍可见于布局与 anchor-name 定位，但不接收指针，列表自己处理点击。 */
[data-sidebar-scrollport][data-sbg-plugin-list][data-sbg-layout='tabs'][data-sbg-sidebar-tab='plugins'] > nav[data-sbg-more-proxy] {
  display: flex !important;
  position: fixed !important;
  z-index: -1 !important;
  flex-direction: column !important;
  align-items: stretch !important;
  gap: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  overflow: visible !important;
  opacity: 0 !important;
  pointer-events: none !important;
  visibility: visible !important;
}
[data-sidebar-scrollport] > nav[data-sbg-more-proxy] > :not([data-sbg-more]) { display: none !important; }
[data-sidebar-scrollport] > nav[data-sbg-more-proxy] > [data-sbg-more] { display: flex !important; width: 100% !important; min-width: 0 !important; }
[data-sidebar-scrollport] [data-sbg-unavailable] { display: none !important; }
/* 容器对齐官方宽栏 .panelList：纵向栈、行距 2px、底部 8px、贴边留白由宿主变量给。 */
[data-sidebar-scrollport] > [data-sbg-plugin-list] {
  grid-column: 2 !important;
  grid-row: 4 !important;
  display: flex !important;
  flex-direction: column !important;
  align-items: stretch !important;
  gap: 2px !important;
  min-width: 0 !important;
  overflow-y: auto !important;
  margin: 0 0 8px !important;
  padding: 0 !important;
  box-sizing: border-box !important;
}
[data-sidebar-scrollport] > [data-sbg-plugin-list][hidden] { display: none !important; }
/* 行对齐官方宽栏 .panelRow：最小高 32px，padding 5px (12px - 3px)，3px 透明边内缩 + 圆角 paint，
   gap 6px，22px 行高继承 14px 主文字色；hover 用官方交互底色，focus-visible 用官方焦点环。 */
[data-sidebar-scrollport] [data-sbg-plugin-list-item] {
  display: flex !important;
  align-items: center !important;
  gap: var(--dsh-sidebar-label-gap, 6px) !important;
  width: 100% !important;
  min-width: 0 !important;
  min-height: 32px !important;
  margin: 0 !important;
  padding: 5px calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px)) !important;
  box-sizing: border-box !important;
  border: none !important;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent !important;
  border-radius: var(--dsw-radius-md, 10px) !important;
  background: transparent !important;
  background-clip: padding-box !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
  font: inherit !important;
  line-height: 22px !important;
  text-align: left !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list-item]:hover { background-color: var(--dsw-alias-interactive-bg-hover, ${hover}) !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list-item]:focus-visible {
  outline: var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, ${accent})) !important;
  outline-offset: -2px !important;
}
/* 图标来自宿主官方插件按钮原始 svg/img（自定义图标优先），官方宽栏尺寸 16px；
   固定图标盒为 16×16，svg/img 不随密度缩放、不被拉伸（object-fit: contain）。 */
[data-sidebar-scrollport] .sbg-plugin-list-icon {
  flex: 0 0 16px !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 16px !important;
  height: 16px !important;
  font-size: 16px !important;
  line-height: 1 !important;
  color: inherit !important;
  overflow: hidden !important;
}
[data-sidebar-scrollport] .sbg-plugin-list-icon svg,
[data-sidebar-scrollport] .sbg-plugin-list-icon img {
  display: block !important;
  flex: 0 0 auto !important;
  width: 16px !important;
  height: 16px !important;
  max-width: 16px !important;
  max-height: 16px !important;
  object-fit: contain !important;
}
/* 名称对齐官方 .panelTitle：可收缩、单行省略，继承行文字体和颜色。 */
[data-sidebar-scrollport] .sbg-plugin-list-name {
  flex: 1 1 auto !important;
  min-width: 0 !important;
  color: inherit !important;
  font: inherit !important;
  line-height: 22px !important;
  text-align: left !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  white-space: nowrap !important;
}

/* L5.1/R13：分组区块——分组入口行与缩进成员行，沿用单列列表同款图标盒、行距与悬停色。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group {
  display: flex !important;
  align-items: center !important;
  gap: var(--dsh-sidebar-label-gap, 6px) !important;
  width: 100% !important;
  min-width: 0 !important;
  box-sizing: border-box !important;
  min-height: 32px !important;
  margin: 0 !important;
  padding: 5px calc(var(--dsh-sidebar-row-padding, 12px) - var(--dsh-sidebar-paint-inset, 3px)) !important;
  border: 0 !important;
  border-inline: var(--dsh-sidebar-paint-inset, 3px) solid transparent !important;
  border-radius: var(--dsw-radius-md, 10px) !important;
  background: transparent !important;
  background-clip: padding-box !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
  font-family: inherit !important;
  font: inherit !important;
  font-size: inherit !important;
  line-height: 22px !important;
  text-align: left !important;
  cursor: pointer !important;
  pointer-events: auto !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group:hover,
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group[aria-expanded='true'] { background: ${hover} !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group:focus-visible {
  outline: 2px solid ${accent} !important;
  outline-offset: -2px !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group-icon {
  flex: 0 0 ${d.font}px !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  font-size: ${d.font}px !important;
  line-height: 1 !important;
  color: inherit !important;
  overflow: hidden !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group-icon svg { display: block !important; width: ${d.font}px !important; height: ${d.font}px !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group-name {
  flex: 1 1 auto !important;
  min-width: 0 !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  white-space: nowrap !important;
  color: inherit !important;
  font: inherit !important;
  font-weight: 600 !important;
  line-height: 22px !important;
  text-align: left !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group-count {
  flex: 0 0 auto !important;
  min-width: 16px !important;
  margin-left: auto !important;
  padding: 0 2px !important;
  border-radius: 0 !important;
  background: transparent !important;
  color: var(--dsw-alias-label-tertiary, #888) !important;
  font-size: 12px !important;
  font-weight: 400 !important;
  line-height: 22px !important;
  text-align: center !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-group-member] { padding-left: 22px !important; }

/* ===== 2026-12-21：Tab 列表分组可收起（默认收起、可展开）；组行落在组内首项位置；列表可拖动排序；尾部有「更多」行 ===== */
/* 分组行的展开/收起箭头：收起朝下，展开旋转 180°。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group-chevron {
  flex: 0 0 auto !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 14px !important;
  height: 14px !important;
  color: var(--dsw-alias-label-tertiary, #8a8a8a) !important;
  transition: transform .12s ease !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group-chevron svg { width: 12px !important; height: 12px !important; display: block !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group[aria-expanded='true'] .sbg-plugin-list-group-chevron { transform: rotate(180deg) !important; }
/* 整行是打开动作，保持手形；只有右侧专用把手承担拖动，避免「能拖」覆盖「能点」的指针语义。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-list-drag-handle {
  flex: 0 0 18px !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  align-self: stretch !important;
  width: 18px !important;
  min-height: 22px !important;
  margin: -5px -4px -5px 0 !important;
  color: var(--dsw-alias-label-tertiary, #888) !important;
  cursor: grab !important;
  opacity: .48 !important;
  touch-action: none !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-list-drag-handle:hover { opacity: .95 !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-list-drag-handle:active { cursor: grabbing !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-list-drag-handle svg { display: block !important; width: 12px !important; height: 12px !important; pointer-events: none !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-dragging] { opacity: .4 !important; }
/* 插入位指示：行顶部 / 底部 2px 主题色线。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-list-drop] { position: relative !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-list-drop='before'] { box-shadow: inset 0 2px 0 0 ${accent} !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-list-drop='after'] { box-shadow: inset 0 -2px 0 0 ${accent} !important; }
/* 列表尾部的「更多」行：与插件行同款官方行样式，图标沿用官方加号图标资源。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-plugin-list-more] { cursor: pointer !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-plugin-list-more] .sbg-plugin-list-name { color: var(--dsw-alias-label-primary, inherit) !important; }
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-empty {
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  min-height: 56px !important;
  padding: 10px 12px !important;
  box-sizing: border-box !important;
  color: var(--dsw-alias-label-caption, #777) !important;
  font-size: 12px !important;
  line-height: 1.5 !important;
  text-align: center !important;
}

/* ===== 插件组（第一级） ===== */
/* 分组入口直接挂在图标区 nav 内：容器 display:contents 让每个分组格
   成为图标网格的真正单元格，不再单独占据 grid-row:3 压在图标区上方。 */
[data-sidebar-scrollport] nav[data-sbg-grid] [data-sbg-groups] { display: contents !important; }

/* ===== L4.2/R10：图标尺寸一致 + 图文垂直对齐 ===== */
/* 图标槽统一为「当前密度图标字号 × 当前密度图标字号」的正方形盒（compact 18 / normal 20 / spacious 22），
   盒内水平垂直居中绘制，锁定宽高上下限、字号与行高，避免官方 svg / img、自定义 emoji 或自定义字形尺寸不一。 */
[data-sidebar-scrollport] [data-sbg-plugin-list-item] .sbg-plugin-list-icon {
  flex: 0 0 ${d.font}px !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  box-sizing: border-box !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  min-width: ${d.font}px !important;
  max-width: ${d.font}px !important;
  min-height: ${d.font}px !important;
  max-height: ${d.font}px !important;
  padding: 0 !important;
  margin: 0 !important;
  font-size: ${d.font}px !important;
  line-height: 1 !important;
  vertical-align: middle !important;
  overflow: hidden !important;
}
/* 官方 svg / 图片图标：一律按同一正方形绘制，保持纵横比，不溢出图标槽。 */
[data-sidebar-scrollport] [data-sbg-plugin-list-item] .sbg-plugin-list-icon > svg,
[data-sidebar-scrollport] [data-sbg-plugin-list-item] .sbg-plugin-list-icon > img {
  display: block !important;
  flex: 0 0 auto !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  min-width: 0 !important;
  max-width: ${d.font}px !important;
  max-height: ${d.font}px !important;
  margin: 0 !important;
  padding: 0 !important;
  object-fit: contain !important;
  vertical-align: middle !important;
}
/* 行容器与名称共用同一垂直中线：图标盒与单行文字行高一致，均由 align-items:center 居中，
   消除图标偏上 / 偏下与文字错位。 */
[data-sidebar-scrollport] [data-sbg-plugin-list-item] {
  align-items: center !important;
  line-height: 1 !important;
}
[data-sidebar-scrollport] [data-sbg-plugin-list-item] .sbg-plugin-list-name {
  display: block !important;
  align-self: center !important;
  margin: 0 !important;
  padding: 0 !important;
  line-height: ${d.font}px !important;
  vertical-align: middle !important;
}
[data-sidebar-scrollport] nav[data-sbg-grid] [data-sbg-groups][hidden] { display: none !important; }
[data-sidebar-scrollport] nav[data-sbg-grid][data-sbg-layout='tabs'] [data-sbg-groups] { display: contents !important; }
[data-sidebar-scrollport] [data-sbg-groupcell] {
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  position: relative !important;
  min-width: 0 !important;
}
/* 分组格占据「组内首项」的排序位置：--sbg-order 由 renderGroups 以组内最早成员在
   生效顺序里的索引写入；组内没有可用成员时回落为 90000（排在插件之后）。 */
[data-sidebar-scrollport] [data-sbg-groupcell] { order: var(--sbg-order, 90000) !important; flex: 0 0 ${d.cell}px !important; }
[data-sidebar-scrollport] nav[data-sbg-grid][data-sbg-layout='tabs'] [data-sbg-groupcell] { flex: 0 0 ${d.cell}px !important; }
[data-sidebar-scrollport] [data-sbg-groupbtn] {
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  position: relative !important;
  width: 100% !important;
  height: ${d.icon}px !important;
  padding: 0 !important;
  margin: 0 !important;
  border: none !important;
  border-radius: ${d.radius}px !important;
  background: transparent !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
  cursor: pointer !important;
  font-size: ${d.font}px !important;
  line-height: 1 !important;
}
[data-sidebar-scrollport] [data-sbg-groupbtn]:hover { background: ${hover} !important; }
[data-sidebar-scrollport] [data-sbg-groupbtn] .sbg-group-icon { display: inline-flex !important; align-items: center !important; justify-content: center !important; }
[data-sidebar-scrollport] [data-sbg-groupbtn] .sbg-group-icon svg { width: ${d.font}px !important; height: ${d.font}px !important; }
[data-sidebar-scrollport] [data-sbg-groupbtn] .sbg-group-count {
  position: absolute !important;
  right: 2px !important;
  bottom: 1px !important;
  font-size: 9px !important;
  line-height: 1 !important;
  padding: 1px 3px !important;
  border-radius: 4px !important;
  background: ${subtle} !important;
  opacity: .82 !important;
}

/* ===== L5.2/R12：插件 Tab 单列列表里各分组标题旁的组图标恢复可见 ===== */
/* 组图标槽（L5.1 分组入口行内 .sbg-plugin-list-group-icon）：与插件行图标槽同源，
   固定为当前密度字号的正方形盒，水平垂直居中绘制；禁止被弹性布局压缩成 0 宽、
   禁止被隐藏或被兄弟文本的省略规则裁掉，确保分组标题左侧的组图标始终占位可见。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group > .sbg-plugin-list-group-icon {
  display: inline-flex !important;
  visibility: visible !important;
  opacity: 1 !important;
  flex: 0 0 ${d.font}px !important;
  align-items: center !important;
  justify-content: center !important;
  box-sizing: border-box !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  min-width: ${d.font}px !important;
  max-width: ${d.font}px !important;
  min-height: ${d.font}px !important;
  max-height: ${d.font}px !important;
  margin: 0 !important;
  padding: 0 !important;
  color: inherit !important;
  font-family: inherit !important;
  font-size: ${d.font}px !important;
  font-style: normal !important;
  font-weight: 400 !important;
  line-height: 1 !important;
  text-align: center !important;
  vertical-align: middle !important;
  overflow: hidden !important;
}
/* 组图标内容：默认回退的文件夹描边 svg（groupIconFallback）与自定义 svg:<id> 字形、
   图片型组图标一律按同一盒尺寸绘制，保持纵横比、不拉伸不溢出、不拦截点击/右键。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group > .sbg-plugin-list-group-icon > svg,
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group > .sbg-plugin-list-group-icon > img {
  display: block !important;
  flex: 0 0 auto !important;
  width: ${d.font}px !important;
  height: ${d.font}px !important;
  min-width: 0 !important;
  max-width: 100% !important;
  max-height: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  object-fit: contain !important;
  stroke: currentColor !important;
  vertical-align: middle !important;
  pointer-events: none !important;
}
/* 组图标为 emoji / 自定义字符时同样按密度字号单行居中，不换行、不撑高标题行。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] .sbg-plugin-list-group > .sbg-plugin-list-group-icon:not(:has(> svg)):not(:has(> img)) {
  white-space: nowrap !important;
  text-indent: 0 !important;
  letter-spacing: 0 !important;
}

/* ===== 分组就地展开：位于图标网格内部的普通网格项，推高后续内容，永不以 fixed 浮层覆盖 ===== */
[data-sidebar-scrollport] nav[data-sbg-grid] > .sbg-group-inline {
  grid-column: 1 / -1 !important;
  order: 100001 !important;
  display: flex !important;
  flex-wrap: wrap !important;
  align-items: center !important;
  gap: 2px !important;
  min-width: 0 !important;
  max-height: min(45vh, 260px) !important;
  overflow: auto !important;
  box-sizing: border-box !important;
  margin: 4px 3px 2px !important;
  padding: 5px !important;
  border: .5px solid ${line} !important;
  border-radius: ${d.radius}px !important;
  background: ${subtle} !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
  box-shadow: none !important;
}
[data-sidebar-scrollport] nav[data-sbg-grid] > .sbg-group-inline > .sbg-group-inline-item {
  flex: 0 0 ${d.cell}px !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: ${d.cell}px !important;
  height: ${d.icon}px !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  border-radius: ${d.radius}px !important;
  background: transparent !important;
  color: var(--dsw-alias-label-primary, inherit) !important;
  cursor: grab !important;
  font-size: ${d.font}px !important;
  line-height: 1 !important;
}
[data-sidebar-scrollport] nav[data-sbg-grid] > .sbg-group-inline > .sbg-group-inline-item:hover,
[data-sidebar-scrollport] nav[data-sbg-grid] > .sbg-group-inline > .sbg-group-inline-item:focus-visible { background: ${hover} !important; }
[data-sidebar-scrollport] nav[data-sbg-grid] > .sbg-group-inline > .sbg-group-inline-item svg { display: block !important; width: ${d.font}px !important; height: ${d.font}px !important; }
[data-sidebar-scrollport] nav[data-sbg-grid] > .sbg-group-inline > .sbg-group-inline-empty {
  flex: 1 1 100% !important;
  padding: 8px !important;
  color: var(--dsw-alias-label-caption, #777) !important;
  font-size: 12px !important;
  text-align: center !important;
}

/* L5.4/R15：插件 Tab 单列列表内的分组入口（分组行 / 分组按钮）可点可悬停，
   与普通插件行一样具备整行命中区；点击分组行只原地展开 / 收起，不创建浮层。 */
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-grouprow],
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-groupbtn] {
  pointer-events: auto !important;
  cursor: pointer !important;
}

/* ===== 分隔线 + 右端收起/展开箭头（工具条不参与折叠） ===== */
[data-sidebar-scrollport] > [data-sbg-divider] {
  grid-column: 2 !important;
  grid-row: 6 !important;
  display: flex !important;
  align-items: center !important;
  gap: 6px !important;
  margin: 2px 0 8px !important;
  min-width: 0 !important;
}
[data-sidebar-scrollport] [data-sbg-divider] .sbg-divider-line {
  flex: 1 1 auto !important;
  height: 1px !important;
  background: ${line} !important;
}
[data-sidebar-scrollport] [data-sbg-divider] button {
  flex: 0 0 auto !important;
  display: flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 18px !important;
  height: 18px !important;
  padding: 0 !important;
  margin: 0 !important;
  border: 0 !important;
  background: none !important;
  cursor: pointer !important;
  border-radius: 4px !important;
  color: var(--dsw-alias-label-secondary, currentColor) !important;
}
[data-sidebar-scrollport] [data-sbg-divider] button:hover { background: ${hover} !important; }
[data-sidebar-scrollport] [data-sbg-divider] button svg { width: 12px !important; height: 12px !important; }

/* ===== 工作区（官方 regionArea 等其余直接子元素） ===== */
[data-sidebar-scrollport] > div:not([data-sbg-tools]):not([data-sbg-divider]):not([data-sbg-groups]):not([data-sbg-plugin-list]):not(.sbg-sidebar-tabs) {
  grid-column: 2 !important;
  grid-row: 7 !important;
  min-width: 0 !important;
}

/* ===== L3.3/R7：插件行整行命中区——图标 / 名称 / 行内空白处点击均触发原插件动作 ===== */
[data-sidebar-scrollport] [data-sbg-plugin-list] [data-sbg-plugin-list-item] {
  pointer-events: auto !important;
  cursor: pointer !important;
  -webkit-user-select: none !important;
  user-select: none !important;
}
`
    }

    function ensureStyle() {
      const css = buildCss()
      let style = document.getElementById(STYLE_ID)
      if (!style) {
        style = document.createElement('style')
        style.id = STYLE_ID
        document.head.appendChild(style)
      }
      if (style.textContent !== css) style.textContent = css
    }

    // ---------- 弹窗 / 菜单 CSS ----------
    function buildModalCss() {
      return `
/* R9：设置/图标/分组弹窗与菜单遵循宿主明暗主题；宿主未注入令牌时按系统配色回退 */
#dsh-sidebar-launchpad-modal,
.sbg-menu,
#dsh-sidebar-launchpad-toast {
  --sbg-surface: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-primary, #fff)));
  --sbg-surface-raised: var(--dsw-alias-button-elevated-fill, var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-elevated, #fff)));
  --sbg-surface-subtle: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-secondary, rgba(0,0,0,.05)));
  --sbg-fg: var(--dsw-alias-label-primary, #1b1b1b);
  --sbg-fg-muted: var(--dsw-alias-label-secondary, #61666b);
  --sbg-on-primary: var(--dsw-alias-label-primary-inverted, #fff);
  --sbg-line: var(--dsw-alias-border-l2, rgba(0,0,0,.12));
  --sbg-hover: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.06));
  --sbg-accent: var(--dsw-alias-state-business-primary, #4d6bfe);
  --sbg-success: var(--dsw-alias-state-success-primary, #2e9e5b);
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  #dsh-sidebar-launchpad-modal,
  .sbg-menu,
  #dsh-sidebar-launchpad-toast {
    --sbg-surface: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-primary, #1e2126)));
    --sbg-surface-raised: var(--dsw-alias-button-elevated-fill, var(--dsw-alias-bg-layer-3, var(--dsw-alias-bg-elevated, #2b2f36)));
    --sbg-surface-subtle: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-secondary, rgba(255,255,255,.08)));
    --sbg-fg: var(--dsw-alias-label-primary, #f9fafb);
    --sbg-fg-muted: var(--dsw-alias-label-secondary, #cfd3d6);
    --sbg-on-primary: var(--dsw-alias-label-primary-inverted, #fff);
    --sbg-line: var(--dsw-alias-border-l2, rgba(255,255,255,.16));
    --sbg-hover: var(--dsw-alias-interactive-bg-hover, rgba(255,255,255,.1));
    --sbg-accent: var(--dsw-alias-state-business-primary, #6b8aff);
    --sbg-success: var(--dsw-alias-state-success-primary, #5cd68a);
    color-scheme: dark;
  }
}
#dsh-sidebar-launchpad-modal { position: fixed; inset: 0; z-index: 99990; background: rgba(0,0,0,.38); display: flex; align-items: center; justify-content: center; font-family: inherit; }
#dsh-sidebar-launchpad-modal .sbg-modal-panel { background: var(--sbg-surface); color: var(--sbg-fg); border-radius: 14px; width: 430px; max-width: 92vw; max-height: 86vh; display: flex; flex-direction: column; box-shadow: 0 16px 48px rgba(0,0,0,.28); border: .5px solid var(--sbg-line); overflow: hidden; }
#dsh-sidebar-launchpad-modal .sbg-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 14px 16px 10px; flex: 0 0 auto; }
#dsh-sidebar-launchpad-modal .sbg-modal-title { font-size: 14px; font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#dsh-sidebar-launchpad-modal .sbg-modal-x { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border: none; background: transparent; color: inherit; border-radius: 6px; cursor: pointer; padding: 0; }
#dsh-sidebar-launchpad-modal .sbg-modal-x:hover { background: var(--sbg-hover); }
#dsh-sidebar-launchpad-modal .sbg-modal-x svg { width: 12px; height: 12px; }
#dsh-sidebar-launchpad-modal .sbg-modal-body { overflow: auto; padding: 0 16px 16px; font-size: 13px; }
#dsh-sidebar-launchpad-modal .sbg-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 9px 0; border-bottom: .5px solid var(--sbg-line); }
#dsh-sidebar-launchpad-modal .sbg-row-label { font-size: 13px; }
#dsh-sidebar-launchpad-modal .sbg-seg { display: inline-flex; padding: 2px; gap: 2px; border-radius: 8px; background: var(--sbg-surface-subtle); }
#dsh-sidebar-launchpad-modal .sbg-seg button { border: none; background: transparent; color: inherit; font-size: 12px; padding: 4px 10px; border-radius: 6px; cursor: pointer; white-space: nowrap; opacity: .72; font-family: inherit; }
#dsh-sidebar-launchpad-modal .sbg-seg button[aria-pressed='true'] { background: var(--sbg-surface-raised); color: var(--sbg-fg); opacity: 1; font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.14); }
#dsh-sidebar-launchpad-modal .sbg-sub { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; font-size: 12px; opacity: .78; padding: 8px 0 10px; border-bottom: .5px solid var(--sbg-line); }
#dsh-sidebar-launchpad-modal input[type='number'] { width: 52px; height: 26px; box-sizing: border-box; padding: 0 4px; border-radius: 6px; border: .5px solid var(--sbg-line); background: var(--sbg-surface-subtle); color: var(--sbg-fg); font-size: 12px; text-align: center; font-family: inherit; }
#dsh-sidebar-launchpad-modal input[type='text'] { height: 28px; box-sizing: border-box; padding: 0 8px; border-radius: 6px; border: .5px solid var(--sbg-line); background: var(--sbg-surface-subtle); color: var(--sbg-fg); font-size: 12px; font-family: inherit; min-width: 0; }
#dsh-sidebar-launchpad-modal .sbg-btn { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 28px; padding: 0 10px; border-radius: 6px; border: .5px solid var(--sbg-line); background: var(--sbg-surface-subtle); color: var(--sbg-fg); font-size: 12px; cursor: pointer; font-family: inherit; box-sizing: border-box; white-space: nowrap; }
#dsh-sidebar-launchpad-modal .sbg-btn:hover { background: var(--sbg-hover); }
#dsh-sidebar-launchpad-modal .sbg-btn.sbg-primary { background: var(--sbg-accent); border-color: transparent; color: var(--sbg-on-primary); }
#dsh-sidebar-launchpad-modal .sbg-foot { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-top: 14px; }
#dsh-sidebar-launchpad-modal .sbg-foot a { color: var(--sbg-accent); text-decoration: none; font-size: 12px; margin-left: auto; }
#dsh-sidebar-launchpad-modal .sbg-foot a:hover { text-decoration: underline; }
#dsh-sidebar-launchpad-modal .sbg-toast { font-size: 12px; color: var(--sbg-success); }
#dsh-sidebar-launchpad-modal .sbg-preview { display: flex; align-items: center; gap: 10px; padding: 2px 0 12px; }
#dsh-sidebar-launchpad-modal .sbg-preview-box { width: 44px; height: 44px; border-radius: 10px; display: flex; align-items: center; justify-content: center; background: var(--sbg-surface-subtle); font-size: 22px; line-height: 1; }
#dsh-sidebar-launchpad-modal .sbg-preview-box svg { width: 22px; height: 22px; }
#dsh-sidebar-launchpad-modal .sbg-preview-name { font-size: 12px; opacity: .72; }
#dsh-sidebar-launchpad-modal .sbg-tabs { display: flex; gap: 4px; padding: 2px; border-radius: 8px; background: var(--sbg-surface-subtle); margin-bottom: 10px; width: fit-content; }
#dsh-sidebar-launchpad-modal .sbg-tabs button { border: none; background: transparent; color: inherit; padding: 4px 12px; border-radius: 6px; font-size: 12px; cursor: pointer; opacity: .72; font-family: inherit; }
#dsh-sidebar-launchpad-modal .sbg-tabs button[aria-selected='true'] { background: var(--sbg-surface-raised); color: var(--sbg-fg); opacity: 1; font-weight: 600; box-shadow: 0 1px 3px rgba(0,0,0,.14); }
#dsh-sidebar-launchpad-modal .sbg-icon-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(42px, 1fr)); gap: 4px; max-height: 252px; overflow: auto; padding: 2px; }
#dsh-sidebar-launchpad-modal .sbg-icon-filter { width: 100%; margin: 0 0 8px; }
#dsh-sidebar-launchpad-modal .sbg-icon-cell { display: flex; align-items: center; justify-content: center; height: 42px; border-radius: 8px; border: 1.5px solid transparent; background: transparent; color: inherit; cursor: pointer; font-size: 20px; line-height: 1; padding: 0; }
#dsh-sidebar-launchpad-modal .sbg-icon-cell:hover { background: var(--sbg-hover); }
#dsh-sidebar-launchpad-modal .sbg-icon-cell[aria-selected='true'] { border-color: var(--sbg-accent); background: var(--sbg-hover); }
#dsh-sidebar-launchpad-modal .sbg-icon-cell svg { width: 20px; height: 20px; }
#dsh-sidebar-launchpad-modal .sbg-custom-row { display: flex; align-items: center; gap: 8px; padding-top: 12px; }
#dsh-sidebar-launchpad-modal .sbg-custom-row input { flex: 1 1 auto; }
#dsh-sidebar-launchpad-modal .sbg-hint { font-size: 11px; opacity: .62; padding-top: 6px; }
#dsh-sidebar-launchpad-modal .sbg-radio { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 8px; cursor: pointer; font-size: 13px; }
#dsh-sidebar-launchpad-modal .sbg-radio:hover { background: var(--sbg-hover); }
#dsh-sidebar-launchpad-modal .sbg-radio-ic { display: inline-flex; width: 22px; height: 22px; align-items: center; justify-content: center; font-size: 16px; line-height: 1; flex: 0 0 auto; }
#dsh-sidebar-launchpad-modal .sbg-radio-ic svg { width: 18px; height: 18px; }
#dsh-sidebar-launchpad-modal .sbg-radio-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#dsh-sidebar-launchpad-modal .sbg-radio-count { font-size: 11px; opacity: .55; flex: 0 0 auto; }
#dsh-sidebar-launchpad-modal .sbg-sec-title { font-size: 12px; font-weight: 600; padding: 14px 0 6px; opacity: .85; }
#dsh-sidebar-launchpad-modal .sbg-newgroup { display: flex; gap: 8px; }
#dsh-sidebar-launchpad-modal .sbg-newgroup input { flex: 1 1 auto; }
#dsh-sidebar-launchpad-modal .sbg-grow { display: flex; align-items: center; gap: 6px; padding: 5px 0; border-bottom: .5px solid var(--sbg-line); }
#dsh-sidebar-launchpad-modal .sbg-grow .sbg-gicon { width: 28px; height: 28px; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; border-radius: 6px; border: .5px solid var(--dsw-alias-border-l2, rgba(0,0,0,.18)); background: transparent; color: inherit; cursor: pointer; font-size: 15px; line-height: 1; padding: 0; }
#dsh-sidebar-launchpad-modal .sbg-grow .sbg-gicon svg { width: 16px; height: 16px; }
#dsh-sidebar-launchpad-modal .sbg-grow input { flex: 1 1 auto; }
#dsh-sidebar-launchpad-modal .sbg-empty { font-size: 12px; opacity: .55; padding: 6px 0; }
.sbg-menu { position: fixed; z-index: 99995; min-width: 190px; padding: 4px; border-radius: 10px; background: var(--sbg-surface); color: var(--sbg-fg); border: .5px solid var(--sbg-line); box-shadow: 0 8px 28px rgba(0,0,0,.2); font-size: 12.5px; font-family: inherit; }
.sbg-menu-item { display: flex; align-items: center; gap: 6px; width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 6px; border: none; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; white-space: nowrap; }
.sbg-menu-item:hover:not(:disabled) { background: var(--sbg-hover); }
.sbg-menu-item:disabled { opacity: .38; cursor: default; }
.sbg-menu-check { width: 14px; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; font-size: 11px; }
.sbg-menu-check svg { width: 11px; height: 11px; }
.sbg-menu-sep { height: .5px; margin: 4px 6px; background: var(--sbg-line); }
#dsh-sidebar-launchpad-toast {
  position: fixed !important;
  left: 50% !important;
  bottom: 36px !important;
  transform: translate(-50%, 12px) !important;
  z-index: 99999 !important;
  padding: 9px 18px !important;
  border-radius: 8px !important;
  background: var(--sbg-surface) !important;
  color: var(--sbg-fg) !important;
  border: .5px solid var(--sbg-line) !important;
  box-shadow: 0 8px 28px rgba(0,0,0,.2) !important;
  font-size: 13px !important;
  font-family: inherit !important;
  line-height: 1.2 !important;
  opacity: 0 !important;
  pointer-events: none !important;
  transition: opacity .18s ease, transform .18s ease !important;
}
#dsh-sidebar-launchpad-toast.sbg-toast-show { transform: translate(-50%, 0) !important; opacity: 1 !important; }
#dsh-sidebar-launchpad-modal input[type='checkbox'],
#dsh-sidebar-launchpad-modal input[type='radio'] { accent-color: var(--sbg-accent); }
#dsh-sidebar-launchpad-modal input:focus-visible,
#dsh-sidebar-launchpad-modal button:focus-visible,
#dsh-sidebar-launchpad-modal a:focus-visible,
.sbg-menu-item:focus-visible { outline: 2px solid var(--sbg-accent); outline-offset: 1px; }
#dsh-sidebar-launchpad-modal input:disabled { opacity: .45; cursor: not-allowed; }
#dsh-sidebar-launchpad-modal .sbg-modal-x,
#dsh-sidebar-launchpad-modal .sbg-seg button,
#dsh-sidebar-launchpad-modal .sbg-tabs button,
#dsh-sidebar-launchpad-modal .sbg-icon-cell { color: var(--sbg-fg); }
#dsh-sidebar-launchpad-modal .sbg-sub,
#dsh-sidebar-launchpad-modal .sbg-preview-name,
#dsh-sidebar-launchpad-modal .sbg-hint,
#dsh-sidebar-launchpad-modal .sbg-radio-count,
#dsh-sidebar-launchpad-modal .sbg-sec-title,
#dsh-sidebar-launchpad-modal .sbg-empty,
#dsh-sidebar-launchpad-modal .sbg-radio-name,
#dsh-sidebar-launchpad-modal .sbg-row-label { color: var(--sbg-fg-muted); opacity: 1; }
#dsh-sidebar-launchpad-modal .sbg-preview-name-input { width: 170px; max-width: 58%; height: 28px; opacity: 1; font-size: 12px; color: var(--sbg-fg); }
.sbg-dnd-hint {
  position: fixed;
  z-index: 99996;
  transform: translate(-50%, -100%);
  padding: 3px 8px;
  border-radius: 6px;
  background: var(--sbg-accent, #4d6bfe);
  color: #fff;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 4px 14px rgba(0, 0, 0, .25);
  font-family: inherit;
}
.sbg-dnd-hint[data-sbg-hint-side='below'] { transform: translate(-50%, 0); }
.sbg-dnd-hint[hidden] { display: none; }
`
    }

    function ensureModalStyle() {
      const css = buildModalCss()
      let s = document.getElementById(MODAL_STYLE_ID)
      if (!s) {
        s = document.createElement('style')
        s.id = MODAL_STYLE_ID
        document.head.appendChild(s)
      }
      if (s.textContent !== css) s.textContent = css
    }

    // ---------- 运行态 ----------
    let searchTerm = ''
    let openGroupId = null
    let observer = null
    let resizeHandler = null
    let boundNav = null
    let boundGroups = null
    let dragState = null
    let lastGridDragAt = 0
    let dragHintEl = null
    let menuEl = null
    let menuReturnFocus = null
    let modalState = null
    let modalReturnFocus = null
    let docListeners = null
    // 2026-12-21：Tab 单列列表里用户手动展开过的分组 id（默认全部收起；纯会话态，不写入配置）。
    const tabExpandedGroups = new Set()
    let listDragState = null
    let listDropMark = null
    let lastListDragAt = 0
    let resizeObserver = null
    let observedHost = null
    // L1.3/R2：侧栏两个整屏 Tab 的合法取值；当前选中项只存在 config.sidebarTab（localStorage 持久化）。
    const TAB_AREAS = ['plugins', 'workspace']
    // 每个 Tab 自己的滚动位置：面板 display:none 后浏览器会清零 scrollTop，切换前保存、显示后恢复。
    const tabScroll = { plugins: 0, workspace: 0 }

    const NAV_EVENTS = {
      click: (e) => {
        const icon = e.target instanceof Element ? e.target.closest('[data-sbg-icon]') : null
        if (!icon || !boundNav || !boundNav.contains(icon)) return
        const cell = icon.closest('[data-sbg-cell]')
        if (!cell || cell.hasAttribute('data-sbg-more')) return
        const name = cell.dataset.sbgName
        if (!name) return
        // P1：点击计数设上限并节流写盘（freq 排序最多只需相对次数），
        // 避免每次点击都触发全量重装饰与 localStorage 写入。
        const capped = Math.min(10000, (config.clickCounts[name] || 0) + 1)
        if (capped === (config.clickCounts[name] || 0)) return
        const next = { ...config.clickCounts, [name]: capped }
        config = { ...config, clickCounts: next }
        if (clickThrottleTimer !== null) return
        clickThrottleTimer = setTimeout(() => {
          clickThrottleTimer = null
          saveConfig({ ...config, clickCounts: { ...config.clickCounts } })
        }, 1000)
      },
      contextmenu: (e) => {
        const cell = e.target instanceof Element ? e.target.closest('[data-sbg-cell]') : null
        if (!cell || !cell.hasAttribute('data-sbg-cell') || cell.hasAttribute('data-sbg-more') || !cell.dataset.sbgName) return
        e.preventDefault()
        e.stopPropagation()
        openContextMenu(cell.dataset.sbgName, e.clientX, e.clientY)
      },
      dragstart: (e) => {
        if (!(e.target instanceof Element)) return
        // 成员托盘里的图标也能作为「子图标」拖到别的图标/分组上重新归组。
        const trayItem = e.target.closest('.sbg-group-inline-item')
        if (trayItem && boundNav && boundNav.contains(trayItem)) {
          const name = trayItem.getAttribute('data-name')
          if (!name) return
          dragState = { name }
          trayItem.setAttribute('data-sbg-dragging', '')
          try {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', name)
          } catch { /* 忽略 */ }
          return
        }
        const groupCell = e.target.closest('[data-sbg-groupcell]')
        const cell = groupCell || e.target.closest('[data-sbg-cell]')
        if (!cell || !boundNav || !boundNav.contains(cell)) return
        if (!groupCell && (cell.hasAttribute('data-sbg-more') || !cell.dataset.sbgName)) return
        const name = navDragName(cell)
        if (!name) return
        dragState = groupCell ? { name, groupId: groupCell.getAttribute('data-sbg-group-id') } : { name }
        cell.setAttribute('data-sbg-dragging', '')
        try {
          e.dataTransfer.effectAllowed = 'move'
          e.dataTransfer.setData('text/plain', name)
        } catch { /* 忽略 */ }
      },
      dragover: (e) => {
        if (!dragState || !boundNav) return
        e.preventDefault()
        try { e.dataTransfer.dropEffect = 'move' } catch { /* 忽略 */ }
        if (!(e.target instanceof Element)) return
        const groupCell = e.target.closest('[data-sbg-groupcell]')
        const cell = groupCell || e.target.closest('[data-sbg-cell]')
        if (!cell || !boundNav.contains(cell)) return
        if (!groupCell && (cell.hasAttribute('data-sbg-more') || !cell.dataset.sbgName)) return
        // 拖到成员自己所在的组图标上：不分组、也不重排（托盘重绘后原节点会失效）。
        if (groupCell) {
          const g = config.groups.find(x => x.id === groupCell.getAttribute('data-sbg-group-id'))
          if (g && (g.members || []).includes(dragState.name)) { clearDropMarks(); return }
        }
        const intent = gridGroupingIntent(dragState, cell, e)
        if (intent) {
          clearDropMarks()
          cell.setAttribute('data-sbg-group-drop', intent.kind)
          showDragHint(intent.kind === 'join' ? t('dropJoinGroup') : t('dropCreateGroup'), cell)
          return
        }
        const over = navDragName(cell)
        if (!over) { clearDropMarks(); return }
        if (over === dragState.name) { clearDropMarks(); return }
        const order = effectiveOrder(officialNamesFromDom(boundNav))
        const from = order.indexOf(dragState.name)
        const to = order.indexOf(over)
        if (from < 0 || to < 0) return
        const pos = from < to ? 'after' : 'before'
        if (cell.getAttribute('data-sbg-drop') !== pos || cell.hasAttribute('data-sbg-group-drop')) {
          clearDropMarks()
          cell.setAttribute('data-sbg-drop', pos)
        } else {
          hideDragHint()
        }
      },
      dragleave: (e) => {
        if (!boundNav) return
        if (!(e.relatedTarget instanceof Node) || !boundNav.contains(e.relatedTarget)) clearDropMarks()
      },
      drop: (e) => {
        if (!dragState) return
        e.preventDefault()
        if (!(e.target instanceof Element)) { clearDragState(); dragState = null; lastGridDragAt = Date.now(); return }
        const groupCell = e.target.closest('[data-sbg-groupcell]')
        const cell = groupCell || e.target.closest('[data-sbg-cell]')
        const state = dragState
        if (groupCell && boundNav && !state.groupId) {
          const g = config.groups.find(x => x.id === groupCell.getAttribute('data-sbg-group-id'))
          if (g && (g.members || []).includes(state.name)) {
            clearDragState(); dragState = null; lastGridDragAt = Date.now(); return
          }
        }
        const intent = cell && boundNav ? gridGroupingIntent(state, cell, e) : null
        const pos = cell ? cell.getAttribute('data-sbg-drop') : null
        const target = cell ? navDragName(cell) : null
        const name = state.name
        const groupId = state.groupId
        clearDropMarks()
        dragState = null
        lastGridDragAt = Date.now()
        if (!boundNav || !cell) return
        if (intent) { applyGroupingIntent(name, intent); return }
        if (!target || !pos) return
        if (groupId) { commitGroupMove(groupId, target, pos); return }
        if (target === name) return
        commitMove(name, target, pos)
      },
      dragend: () => {
        clearDragState()
        dragState = null
        lastGridDragAt = Date.now()
      },
    }
    let clickThrottleTimer = null

    function bindNav(nav) {
      if (boundNav === nav) return
      if (boundNav) for (const [type, fn] of Object.entries(NAV_EVENTS)) boundNav.removeEventListener(type, fn)
      boundNav = nav
      for (const [type, fn] of Object.entries(NAV_EVENTS)) nav.addEventListener(type, fn)
    }

    function clearDropMarks() {
      hideDragHint()
      const host = document.querySelector('[data-sidebar-scrollport]')
      const scope = host || boundNav
      if (!scope) return
      for (const c of scope.querySelectorAll('[data-sbg-drop], [data-sbg-group-drop]')) {
        c.removeAttribute('data-sbg-drop')
        c.removeAttribute('data-sbg-group-drop')
      }
    }

    function clearDragState() {
      clearDropMarks()
      if (!boundNav) return
      for (const c of boundNav.querySelectorAll('[data-sbg-dragging]')) c.removeAttribute('data-sbg-dragging')
    }

    // ---------- 拖拽分组（网格 / Tab 列表共用） ----------
    function groupOfPlugin(name) {
      if (!name) return null
      for (const g of config.groups) if ((g.members || []).includes(name)) return g
      return null
    }

    // 自动分组：搬空的旧组随之消失，不留看不见的空壳组。
    function joinAutoGroup(pluginName, groupId) {
      const dest = config.groups.find(g => g.id === groupId)
      if (!dest || !pluginName || (dest.members || []).includes(pluginName)) return false
      const groups = config.groups
        .map(g => ({ ...g, members: (g.members || []).filter(m => m !== pluginName) }))
        .filter(g => g.members.length > 0)
      const target = groups.find(g => g.id === groupId)
      if (!target) return false
      target.members.push(pluginName)
      saveConfig({ ...config, groups })
      return true
    }

    function createAutoGroup(pluginName, targetName) {
      if (!pluginName || !targetName || pluginName === targetName) return false
      const targetGroup = groupOfPlugin(targetName)
      if (targetGroup) return joinAutoGroup(pluginName, targetGroup.id)
      const groups = config.groups
        .map(g => ({ ...g, members: (g.members || []).filter(m => m !== pluginName && m !== targetName) }))
        .filter(g => g.members.length > 0)
      const used = new Set(groups.map(g => String(g.name || '').trim().toLowerCase()))
      const prefix = t('groupPrefix')
      let name = ''
      for (let i = 1; i < 10000; i++) {
        const candidate = prefix + i
        if (!used.has(candidate.toLowerCase())) { name = candidate; break }
      }
      if (!name) name = prefix + Date.now().toString(36)
      let id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      while (config.groups.some(g => g.id === id)) id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      groups.push({ id, name, icon: '', members: [targetName, pluginName] })
      saveConfig({ ...config, groups })
      return true
    }

    // 指针落在目标中心区（20%–80%）才算「重合」分组；外圈仍按原逻辑排序。
    function centerOverlap(target, e) {
      if (!target) return false
      const r = target.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) return false
      const nx = (e.clientX - r.left) / r.width
      const ny = (e.clientY - r.top) / r.height
      return nx >= 0.2 && nx <= 0.8 && ny >= 0.2 && ny <= 0.8
    }

    function gridGroupingIntent(state, cell, e) {
      if (!state || state.groupId || !cell || !centerOverlap(cell, e)) return null
      if (cell.hasAttribute('data-sbg-groupcell')) {
        const gid = cell.getAttribute('data-sbg-group-id')
        const g = config.groups.find(x => x.id === gid)
        if (!g || (g.members || []).includes(state.name)) return null
        return { kind: 'join', groupId: gid }
      }
      const name = cell.dataset.sbgName
      if (!name || name === state.name || cell.hasAttribute('data-sbg-more')) return null
      const tg = groupOfPlugin(name)
      if (tg) {
        if ((tg.members || []).includes(state.name)) return null
        return { kind: 'join', groupId: tg.id }
      }
      return { kind: 'create', targetName: name }
    }

    function listGroupingIntent(state, row, e) {
      if (!state || state.kind !== 'plugin' || !row || !centerOverlap(row, e)) return null
      if (row.hasAttribute('data-sbg-grouprow')) {
        const gid = row.getAttribute('data-group-id')
        const g = config.groups.find(x => x.id === gid)
        if (!g || (g.members || []).includes(state.name)) return null
        return { kind: 'join', groupId: gid }
      }
      if (row.hasAttribute('data-sbg-plugin-list-more')) return null
      const name = row.getAttribute('data-name')
      if (!name || name === state.name) return null
      const tg = groupOfPlugin(name)
      if (tg) {
        if ((tg.members || []).includes(state.name)) return null
        return { kind: 'join', groupId: tg.id }
      }
      return { kind: 'create', targetName: name }
    }

    function isSelfGroupRow(state, row) {
      if (!state || state.kind !== 'plugin' || !row || !row.hasAttribute('data-sbg-grouprow')) return false
      const g = config.groups.find(x => x.id === row.getAttribute('data-group-id'))
      return !!g && (g.members || []).includes(state.name)
    }

    function applyGroupingIntent(name, intent) {
      if (!intent || !name) return false
      if (intent.kind === 'join') return joinAutoGroup(name, intent.groupId)
      if (intent.kind === 'create') return createAutoGroup(name, intent.targetName)
      return false
    }

    function showDragHint(text, anchorEl) {
      if (!anchorEl) return
      if (!dragHintEl) {
        dragHintEl = el('div', { class: 'sbg-dnd-hint', role: 'status', 'aria-live': 'polite' })
        document.body.appendChild(dragHintEl)
      }
      if (dragHintEl.textContent !== text) dragHintEl.textContent = text
      dragHintEl.hidden = false
      const r = anchorEl.getBoundingClientRect()
      const w = dragHintEl.offsetWidth || 72
      const vw = window.innerWidth || 0
      const x = Math.max(8 + w / 2, Math.min(r.left + r.width / 2, vw - 8 - w / 2))
      const below = r.top - 8 < 36
      dragHintEl.style.left = x + 'px'
      dragHintEl.style.top = (below ? r.bottom + 8 : r.top - 8) + 'px'
      dragHintEl.setAttribute('data-sbg-hint-side', below ? 'below' : 'above')
    }

    function hideDragHint() {
      if (dragHintEl) dragHintEl.hidden = true
    }

    // ---------- 排序 ----------
    function normalizeOrder(list, official) {
      const out = []
      if (!Array.isArray(list)) list = []
      // P1：保留当前暂时不在 DOM 中的固定位次，避免拖动排序时静默丢到末尾。
      for (const n of list || []) if (typeof n === 'string' && !out.includes(n)) out.push(n)
      for (const n of official) if (!out.includes(n)) out.push(n)
      return out
    }

    function effectiveOrder(official) {
      // fixedOrder 会累积历次出现过、后来已禁用/卸载的插件名；渲染只认宿主当前仍可用的插件。
      const live = new Set(official)
      const fixed = normalizeOrder(config.fixedOrder, official).filter(n => live.has(n))
      if (config.sortMode === 'added') return official.slice()
      // R2：排序键完全语言无关（固定码位比较），英文与中文的插件/插件组顺序一致。
      if (config.sortMode === 'name') return official.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      if (config.sortMode === 'freq') {
        const pos = new Map()
        fixed.forEach((n, i) => pos.set(n, i))
        return official.slice().sort((a, b) => ((config.clickCounts[b] || 0) - (config.clickCounts[a] || 0)) || ((pos.get(a) ?? 1e6) - (pos.get(b) ?? 1e6)))
      }
      return fixed
    }

    function officialNamesFromDom(nav) {
      const names = []
      for (const c of cellsOf(nav)) {
        if (c.hasAttribute('data-sbg-more') || c.hasAttribute('data-sbg-groupcell')) continue
        const n = c.dataset.sbgName
        if (n && !names.includes(n)) names.push(n)
      }
      if (names.length) return names
      return classifyCells(nav).filter(x => x.kind === 'plugin').map(x => x.name).filter(Boolean)
    }

    function setSortMode(mode) {
      if (!SORT_MODES.includes(mode) || mode === config.sortMode) return
      if (mode === 'fixed') {
        const nav = document.querySelector('[data-sidebar-scrollport] nav')
        const official = nav ? officialNamesFromDom(nav) : []
        saveConfig({ ...config, sortMode: 'fixed', fixedOrder: normalizeOrder(config.fixedOrder, official) })
      } else {
        saveConfig({ ...config, sortMode: mode })
      }
    }

    // 2026-12-21：分组在「生效顺序」里的落点 = 组内第一个在顺序里的成员。
    function groupFirstMember(order, g) {
      if (!g) return null
      const mem = g.members || []
      for (const n of order) if (mem.includes(n)) return n
      return null
    }

    function navGroupFirstMember(g) {
      const nav = boundNav || document.querySelector('[data-sidebar-scrollport] nav')
      if (!nav) return null
      return groupFirstMember(effectiveOrder(officialNamesFromDom(nav)), g)
    }

    // 图标网格里一个可拖动格子的「代表名」：普通插件格是插件名；分组格是组内首成员名。
    function navDragName(cell) {
      if (!(cell instanceof Element)) return null
      if (cell.hasAttribute('data-sbg-groupcell')) {
        const gid = cell.getAttribute('data-sbg-group-id')
        const g = config.groups.find(x => x.id === gid)
        return g ? navGroupFirstMember(g) : null
      }
      return cell.dataset.sbgName || null
    }

    // 列表 / 网格里拖动分组：把整组成员作为一个连续块搬到目标 before/after。
    function commitGroupMove(groupId, overName, pos) {
      const nav = boundNav || document.querySelector('[data-sidebar-scrollport] nav')
      const g = config.groups.find(x => x.id === groupId)
      if (!nav || !g) return
      const order = effectiveOrder(officialNamesFromDom(nav))
      const members = order.filter(n => (g.members || []).includes(n))
      if (!members.length) return
      const rest = order.filter(n => !members.includes(n))
      let idx = rest.indexOf(overName)
      if (idx < 0) return
      if (pos === 'after') idx += 1
      rest.splice(idx, 0, ...members)
      saveConfig({ ...config, sortMode: 'fixed', fixedOrder: rest })
    }

    function commitMove(dragName, overName, pos) {
      const nav = boundNav || document.querySelector('[data-sidebar-scrollport] nav')
      if (!nav) return
      const order = effectiveOrder(officialNamesFromDom(nav))
      const from = order.indexOf(dragName)
      const to = order.indexOf(overName)
      if (from < 0 || to < 0 || from === to) return
      const next = order.slice()
      next.splice(from, 1)
      let idx = next.indexOf(overName)
      if (idx < 0) return
      if (pos === 'after') idx += 1
      next.splice(idx, 0, dragName)
      saveConfig({ ...config, sortMode: 'fixed', fixedOrder: next })
    }

    // ---------- DOM 标记 ----------
    function isWide() {
      const host = document.querySelector('[data-sidebar-scrollport]')
      return host !== null && host.clientWidth > 200
    }

    function cellsOf(nav) {
      // 不再只认 div/li：真实宿主的格子外层标签可能不同，甚至按钮本身就是直子。
      // data-sbg-groups 容器用 display:contents 把分组格提升为网格单元格，
      // 但它本身不是插件格，必须排除，否则会被误判为「更多」按钮。
      return Array.from(nav.children).filter(el => el instanceof HTMLElement
        && !el.hasAttribute('data-sbg-groups') && !el.hasAttribute('data-sbg-group-inline'))
    }

    function labelOf(button) {
      return button.getAttribute('aria-label') || button.getAttribute('title') || ''
    }

    // R3：宿主在语言切换时会把插件按钮的 aria-label/title 换成当前语言的名称，
    // 而 iconOverrides / fixedOrder / groups 保存的是用户设置图标时使用的名称。
    // 记录每个按钮首次出现时的稳定名称（默认中文基线，如「音乐」「团队」），
    // 语言切换后继续用稳定键查配置，避免自定义图标回退为官方默认图标。
    const pluginNameByButton = new WeakMap()
    const pluginNameByCell = new WeakMap()
    const LOCALIZED_BASELINES = {
      '音乐': 'Music', '团队': 'Team', '任务': 'Tasks', '插件': 'Plugins',
      '插件市场': 'Plugin Market', '自媒体': 'Creator', '资料库': 'Library',
      '上下文': 'Context', '演示文稿': 'Presentation', '工作台': 'Workbench',
      '智聊': 'Chat', '专家技能': 'Expert Skills', '个人工作台': 'Personal Workbench',
      '免费搜索': 'Free Search', '归藏设计': 'Guizang Design',
    }
    function stablePluginName(cell, button, localizedName) {
      const known = (cell ? pluginNameByCell.get(cell) : null) || pluginNameByButton.get(button)
      if (known) return known
      // P0-3：稳定键需同时覆盖 fixedOrder / iconOverrides / groups[].members，
      // 否则首次安装就在英文环境时，切回中文后排序与分组键全部失配。
      const keys = new Set()
      if (config && Array.isArray(config.fixedOrder)) for (const k of config.fixedOrder) keys.add(k)
      if (config && Array.isArray(config.groups)) for (const g of config.groups) for (const k of (g && g.members) || []) keys.add(k)
      if (config && config.iconOverrides && typeof config.iconOverrides === 'object') for (const k of Object.keys(config.iconOverrides)) keys.add(k)
      if (config && config.aliases && typeof config.aliases === 'object') for (const k of Object.keys(config.aliases)) keys.add(k)
      const needle = String(localizedName || '').toLowerCase()
      for (const key of keys) {
        if (typeof key === 'string' && key.toLowerCase() === needle) return key
      }
      // 反向：当界面文案已本地化为英文时，通过已知本地化映射回中文基线键
      // （仅在尚无缓存、且配置键为中文基线时生效）。
      if (typeof localizedName === 'string' && localizedName) {
        for (const [zh, en] of Object.entries(LOCALIZED_BASELINES)) {
          if (en.toLowerCase() === needle && keys.has(zh)) return zh
        }
      }
      return localizedName
    }
    function canonicalPluginName(cell, button, localizedName) {
      const stable = stablePluginName(cell, button, localizedName)
      if (!stable) return localizedName
      if (cell) pluginNameByCell.set(cell, stable)
      if (button) pluginNameByButton.set(button, stable)
      return stable
    }
    function configIconValue(name) {
      const overrides = config && config.iconOverrides
      if (!overrides || typeof overrides !== 'object') return ''
      if (Object.prototype.hasOwnProperty.call(overrides, name)) return overrides[name] || ''
      const lower = String(name).toLowerCase()
      for (const key of Object.keys(overrides)) {
        if (key.toLowerCase() === lower) return overrides[key] || ''
      }
      return ''
    }
    // 插件别名：语言无关的稳定键（同 iconOverrides 的大小写兜底），空串/与默认名相同即视为无别名。
    function pluginAlias(name) {
      const aliases = config && config.aliases
      if (!aliases || typeof aliases !== 'object' || !name) return ''
      if (Object.prototype.hasOwnProperty.call(aliases, name)) return aliases[name] || ''
      const lower = String(name).toLowerCase()
      for (const key of Object.keys(aliases)) {
        if (key.toLowerCase() === lower) return aliases[key] || ''
      }
      return ''
    }
    function setPluginAlias(name, value) {
      if (!name) return
      const next = { ...config.aliases }
      for (const key of Object.keys(next)) {
        if (key.toLowerCase() === String(name).toLowerCase()) delete next[key]
      }
      const clean = String(value == null ? '' : value).trim().slice(0, 40)
      if (clean) next[name] = clean
      saveConfig({ ...config, aliases: next })
    }
    function localizedPluginLabel(name) {
      const nav = document.querySelector('[data-sidebar-scrollport] nav')
      const live = nav ? availablePlugins(nav).find(p => p.name === name) : null
      const btn = live ? (live.iconBtn || live.cell.querySelector('button')) : null
      return (btn && labelOf(btn)) || name
    }
    // 结构无关地找「更多」按钮：优先文本信号（用户确认文字可见），
    // 再退回 aria-haspopup 任意值。cell 自身可能就是按钮。
    function findMoreButton(cell) {
      const candidates = []
      if (cell instanceof HTMLButtonElement) candidates.push(cell)
      for (const b of cell.querySelectorAll('button')) candidates.push(b)
      for (const b of candidates) {
        if (/更多|more/i.test((labelOf(b) + ' ' + (b.textContent || '')).trim())) return b
      }
      for (const b of candidates) if (b.hasAttribute('aria-haspopup')) return b
      return null
    }

    // 不修改 DOM 地识别 nav 里的行
    function classifyCells(nav) {
      const out = []
      for (const cell of cellsOf(nav)) {
        if (cell.hasAttribute('data-sbg-groupcell')) continue
        const moreBtn = findMoreButton(cell)
        if (moreBtn) { out.push({ cell, kind: 'more', moreBtn }); continue }
        let iconBtn = null
        let pinBtn = null
        let labelSpans = []
        const buttons = []
        if (cell instanceof HTMLButtonElement) buttons.push(cell)
        for (const b of cell.querySelectorAll('button')) buttons.push(b)
        for (const button of buttons) {
          const spans = []
          for (const span of button.querySelectorAll('span')) {
            if (span.hasAttribute('data-sbg-el') || span.closest('[data-sbg-el]')) continue
            if (span.querySelector('button, svg, [data-sbg-el]') !== null) continue
            if (span.textContent.trim() === '') continue
            spans.push(span)
          }
          if (spans.length > 0) {
            if (!iconBtn) { iconBtn = button; labelSpans = spans }
          } else if (button.querySelector('svg') !== null) {
            if (!pinBtn) pinBtn = button
          }
        }
        if (iconBtn) {
          const name = canonicalPluginName(cell, iconBtn, labelOf(iconBtn))
          if (name) out.push({ cell, kind: 'plugin', iconBtn, pinBtn, labelSpans, name })
          else out.push({ cell, kind: 'other' })
        } else {
          out.push({ cell, kind: 'other' })
        }
      }
      return out
    }

    function clearMarks(nav) {
      nav.removeAttribute('data-sbg-grid')
      nav.removeAttribute('data-sbg-layout')
      nav.removeAttribute('data-sbg-names')
      nav.removeAttribute('data-sbg-collapsed')
      for (const cell of cellsOf(nav)) {
        for (const a of ['data-sbg-cell', 'data-sbg-more', 'data-sbg-active', 'data-sbg-drop', 'data-sbg-group-drop', 'data-sbg-dragging', 'data-sbg-unavailable']) cell.removeAttribute(a)
        cell.removeAttribute('draggable')
        cell.style.removeProperty('--sbg-order')
        cell.style.removeProperty('display')
        delete cell.dataset.sbgName
      }
      for (const node of nav.querySelectorAll('[data-sbg-icon],[data-sbg-label],[data-sbg-pin],[data-sbg-override],[data-sbg-hidden],[data-sbg-glyph]')) {
        for (const a of ['data-sbg-icon', 'data-sbg-label', 'data-sbg-pin', 'data-sbg-override', 'data-sbg-hidden', 'data-sbg-glyph']) node.removeAttribute(a)
      }
      for (const span of nav.querySelectorAll('[data-sbg-el]')) span.removeAttribute('data-sbg-sig')
    }

    // 列表态（自动恢复时）仍支持搜索过滤
    function filterList(nav, term) {
      const grouped = new Set()
      for (const g of config.groups) for (const m of g.members || []) grouped.add(m)
      for (const c of cellsOf(nav)) {
        const btn = c.querySelector('button')
        const stable = c.dataset.sbgName || (btn ? canonicalPluginName(c, btn, labelOf(btn)) : '')
        const localized = btn ? labelOf(btn).toLowerCase() : ''
        const name = stable.toLowerCase()
        const isGrouped = Boolean(stable) && grouped.has(stable)
        // P0-3：搜索按「稳定名 + 当前界面文案」双口径命中，英文界面输入 Music/Team 也能搜到。
        const hit = !term || !name || name.includes(term) || localized.includes(term)
        c.style.display = (!isGrouped && hit) ? '' : 'none'
      }
    }

    function tagNav(nav) {
      const classified = classifyCells(nav)
      const plugins = classified.filter(c => c.kind === 'plugin')
      const official = plugins.map(p => p.name)
      const order = effectiveOrder(official)
      const idx = new Map()
      order.forEach((n, i) => { if (!idx.has(n)) idx.set(n, i) })
      const memberGroup = new Map()
      for (const g of config.groups) for (const m of g.members || []) memberGroup.set(m, g.id)

      for (const c of classified) {
        const cell = c.cell
        if (c.kind === 'more') {
          cell.setAttribute('data-sbg-cell', '')
          cell.setAttribute('data-sbg-more', '')
          cell.removeAttribute('draggable')
          cell.removeAttribute('data-sbg-drop')
          cell.removeAttribute('data-sbg-active')
          delete cell.dataset.sbgName
          cell.style.setProperty('--sbg-order', '100000')
          // 隐藏「更多」的所有文字标签：不限 span，也不信任「是否换行」的文本，
          // 只要是不含 svg/img 的文本载体就隐藏，避免出现「更」「更多」残影。
          for (const node of cell.querySelectorAll('span, div, p, label, strong, em')) {
            if (node.hasAttribute('data-sbg-el') || node.closest('[data-sbg-el]')) continue
            if (node.querySelector('svg, img, button') !== null) continue
            if (node.textContent.trim() !== '') node.setAttribute('data-sbg-label', '')
          }
          // 让「更多」走和自定义图标完全相同的渲染路径：把官方 svg 克隆进一个
          // 作为按钮「直接子元素」的 [data-sbg-el]，并套用 data-sbg-override。
          // 这样它和普通插件共用同一条 CSS 居中规则，重心必然一致；宿主原本
          // 把 svg 放在带 padding 的内层 wrapper 里，正是右移 ~13px 的根因。
          const moreBtn = c.moreBtn || cell.querySelector('button')
          if (moreBtn) {
            const officialSvg = moreBtn.querySelector('svg:not([data-sbg-el] *)')
            moreBtn.setAttribute('data-sbg-icon', '')
            moreBtn.setAttribute('data-sbg-override', 'svg')
            moreBtn.style.removeProperty('padding')
            let span = moreBtn.querySelector(':scope > [data-sbg-el]')
            for (const old of moreBtn.querySelectorAll('[data-sbg-el]')) if (old !== span) old.remove()
            if (!span) {
              span = document.createElement('span')
              span.setAttribute('data-sbg-el', '')
              moreBtn.appendChild(span)
            }
            if (officialSvg && !span.querySelector('svg')) span.appendChild(officialSvg.cloneNode(true))
            // 文字标签（含裸 <span>更多</span>）统一打标隐藏
            for (const node of moreBtn.querySelectorAll('span, div, p, label, strong, em')) {
              if (node.closest('[data-sbg-el]') || node === span) continue
              node.setAttribute('data-sbg-label', '')
            }
          }
          if (searchTerm) cell.style.display = 'none'
          else cell.style.removeProperty('display')
          continue
        }
        if (c.kind !== 'plugin') continue
        const { iconBtn, pinBtn, labelSpans, name } = c
        // 宿主对停用/卸载插件会留下无按钮、无图标的残格，或保留 disabled 占位。
        // 网格与 Tab 必须用同一份「真实可用」判据，不把没有可点击图标与名称的残格当作插件。
        if (!isUsablePluginCell(c)) {
          cell.setAttribute('data-sbg-unavailable', '')
          cell.removeAttribute('data-sbg-more')
          cell.removeAttribute('draggable')
          cell.removeAttribute('data-sbg-active')
          cell.removeAttribute('data-sbg-drop')
          delete cell.dataset.sbgName
          continue
        }
        cell.setAttribute('data-sbg-cell', '')
        cell.removeAttribute('data-sbg-more')
        cell.setAttribute('draggable', 'true')
        cell.dataset.sbgName = name
        iconBtn.setAttribute('data-sbg-icon', '')
        if (pinBtn) pinBtn.setAttribute('data-sbg-pin', '')
        for (const span of labelSpans) span.setAttribute('data-sbg-label', '')
        // 只保留真正的图标节点参与布局：宿主 .panelTrailing 的 margin-left:auto
        // 会把图标推到左边，必须排除；图钉是兄弟按钮，不受影响。
        for (const child of iconBtn.children) {
          if (child.hasAttribute('data-sbg-el')) continue
          if (child.matches('svg, img') || (child.querySelector('svg, img') && child.textContent.trim() === '')) child.setAttribute('data-sbg-glyph', '')
          else child.setAttribute('data-sbg-label', '')
        }
        if (cell.querySelector('[aria-current="page"]') !== null) cell.setAttribute('data-sbg-active', '')
        else cell.removeAttribute('data-sbg-active')

        // 自定义图标
        const ov = configIconValue(name)
        if (ov) {
          iconBtn.setAttribute('data-sbg-override', iconIsGlyph(ov) ? 'svg' : 'text')
          // 关键：自定义字形必须是按钮的「直接子元素」，而不是塞进宿主内层 wrapper。
          // 宿主内层 wrapper 自带 padding/间距，插入其中会继承它的偏移（右移 ~13-18px）。
          // 作为直接子元素后，按钮自身的 flex 居中会把字形放在与官方图标完全相同的位置。
          // 宿主原有的一切非 [data-sbg-el] 子元素用 data-sbg-hidden 隐藏（占不占布局都不可见）。
          let span = iconBtn.querySelector(':scope > [data-sbg-el]')
          for (const old of iconBtn.querySelectorAll('[data-sbg-el]')) if (old !== span) old.remove()
          if (!span) {
            span = document.createElement('span')
            span.setAttribute('data-sbg-el', '')
            span.style.cssText = 'pointer-events:none;'
            iconBtn.appendChild(span)
          }
          // 隐藏官方原始图标（svg/img 及其 wrapper），只保留自定义字形可见
          for (const node of iconBtn.querySelectorAll('svg, img')) {
            if (node.closest('[data-sbg-el]')) continue
            node.setAttribute('data-sbg-hidden', '')
          }
          if (span.getAttribute('data-sbg-sig') !== ov) {
            span.setAttribute('data-sbg-sig', ov)
            fillIconSpan(span, ov, '')
          }
        } else {
          iconBtn.removeAttribute('data-sbg-override')
          for (const node of iconBtn.querySelectorAll('[data-sbg-hidden]')) node.removeAttribute('data-sbg-hidden')
          // 恢复默认时移除自定义图标节点，避免残留 / 干扰默认图标预览
          for (const span of iconBtn.querySelectorAll('[data-sbg-el]')) span.remove()
        }
        const titleText = pluginAlias(name) || name
        if (name && iconBtn.getAttribute('title') !== titleText) iconBtn.setAttribute('title', titleText)

        const orderIdx = idx.has(name) ? idx.get(name) : 90000
        cell.style.setProperty('--sbg-order', String(orderIdx))
        let hidden = false
        if (searchTerm && !matchesSearch(name, labelOf(iconBtn), searchTerm)) hidden = true
        // 单列插件 Tab：成员要在所属分组区块里照常显示（隐藏原网格不影响列表），
        // 只有网格视图才需要把已分组插件从原位置隐藏，避免重复。
        if (memberGroup.has(name) && config.layout !== 'tabs') hidden = true
        if (hidden) { cell.hidden = true; cell.style.removeProperty('display') }
        else { cell.hidden = false; cell.style.removeProperty('display') }
      }

      nav.setAttribute('data-sbg-grid', '')
      nav.setAttribute('data-sbg-layout', config.layout === 'tabs' ? 'tabs' : 'grid')
      nav.removeAttribute('data-sbg-names')
      if (config.collapsed) nav.setAttribute('data-sbg-collapsed', '')
      else nav.removeAttribute('data-sbg-collapsed')
      return { plugins, official, order }
    }

    // R5：筛选框输入实时生效——统一写入 searchTerm，关闭已打开的分组 / 浮窗，
    // 先就地按名称显隐单列插件条目（不等下一帧），再同步网格 / 分组 / 浮窗的过滤状态。
    function applySearchFilter(input) {
      searchTerm = (input && input.value ? input.value : '').trim().toLowerCase()
      closeGroupPopover()
      const host = document.querySelector('[data-sidebar-scrollport]')
      const box = host ? host.querySelector(':scope > [data-sbg-plugin-list]') : null
      if (box && config.layout === 'tabs' && (config.sidebarTab || 'plugins') === 'plugins') {
        for (const item of box.querySelectorAll(':scope > [data-sbg-plugin-list-item]')) {
          const name = (item.getAttribute('data-name') || '').toLowerCase()
          const localized = (item.getAttribute('data-localized-name') || '').toLowerCase()
          const hit = !searchTerm || name.includes(searchTerm) || localized.includes(searchTerm)
          item.hidden = !hit
          if (hit) item.style.removeProperty('display')
          else item.style.setProperty('display', 'none', 'important')
        }
      }
      decorate()
    }

    // P0-3：统一搜索匹配——稳定名与当前界面文案任一命中即通过。
    function matchesSearch(name, localizedName, term) {
      if (!term) return true
      const n = String(name || '').toLowerCase()
      const l = String(localizedName || '').toLowerCase()
      const a = pluginAlias(name).toLowerCase()
      return n.includes(term) || l.includes(term) || (!!a && a.includes(term))
    }

    // ---------- 工具条 / 分隔线 / 分组容器 / 文件夹容器 ----------
    // 设置按钮（齿轮）永远只负责打开设置面板；布局（图标网格 / Tab 切换）只由用户在
    // 设置面板里显式选择后才改变。点击齿轮本身不得自动切换模式（修复：Tab 模式下
    // 点一下齿轮就悄悄切回图标网格的 bug）。切换前收起临时浮层并清空筛选词。
    function onGearClick(e) {
      if (e) { e.preventDefault(); e.stopPropagation() }
      if (config.layout === 'tabs') {
        closeGroupPopover()
        closeContextMenu()
        const input = document.querySelector('[data-sbg-search]')
        if (input) {
          input.value = ''
          applySearchFilter(input)
        } else {
          searchTerm = ''
        }
      }
      openSettingsModal()
    }

    function ensureTools(nav) {
      const host = nav.parentElement
      if (!host) return null
      let tools = host.querySelector(':scope > [data-sbg-tools]')
      if (!tools) {
        tools = el('div', { 'data-sbg-tools': '' })
        tools.hidden = true
        nav.insertAdjacentElement('beforebegin', tools)
      }
      let input = tools.querySelector('[data-sbg-search]')
      if (!input) {
        input = el('input', { type: 'text', 'data-sbg-search': '', spellcheck: 'false', autocomplete: 'off' })
        const runFilter = () => applySearchFilter(input)
        input.addEventListener('input', runFilter)
        input.addEventListener('search', runFilter)
        input.addEventListener('compositionend', runFilter)
        // 输入框内的指针 / 按键事件不再冒泡给宿主侧栏：避免宿主全局监听抢焦点、拦截按键。
        input.addEventListener('keydown', (e) => { e.stopPropagation() })
        input.addEventListener('pointerdown', (e) => { e.stopPropagation() })
        input.addEventListener('mousedown', (e) => { e.stopPropagation() })
        input.addEventListener('click', (e) => { e.stopPropagation() })
        tools.insertBefore(input, tools.firstChild)
      }
      if (!tools.hasAttribute('data-sbg-tools-bound')) {
        tools.setAttribute('data-sbg-tools-bound', '')
        // R5：点在筛选栏空白处也把焦点交给输入框，保证「可点击聚焦」。
        tools.addEventListener('pointerdown', (e) => {
          if (e.target !== tools) return
          e.preventDefault()
          e.stopPropagation()
          input.focus()
        })
      }
      let gear = tools.querySelector('[data-sbg-gear]')
      if (!gear) {
        gear = el('button', { type: 'button', 'data-sbg-gear': '', html: UI.gear })
        tools.appendChild(gear)
      }
      // 每次装饰都重新赋值 onclick（幂等，不累积监听）：齿轮始终只打开设置面板。
      gear.onclick = onGearClick
      gear.setAttribute('data-sbg-i18n-attr', 'title:openSettings;aria-label:openSettings')
      setI18nAttr(gear, 'title', 'openSettings')
      setI18nAttr(gear, 'aria-label', 'openSettings')
      gear.removeAttribute('data-sbg-back-grid')
      if (tools.lastElementChild !== gear) tools.appendChild(gear)
      return tools
    }

    function syncTools(tools) {
      if (!tools) return
      const input = tools.querySelector('[data-sbg-search]')
      if (input) {
        input.setAttribute('data-sbg-i18n-attr', 'placeholder:searchPlaceholder;aria-label:searchPlaceholder')
        setI18nAttr(input, 'placeholder', 'searchPlaceholder')
        setI18nAttr(input, 'aria-label', 'searchPlaceholder')
        input.setAttribute('role', 'searchbox')
        // R5：输入框必须始终可编辑、可聚焦，不受宿主属性或残留状态影响。
        if (input.readOnly) input.readOnly = false
        if (input.disabled) input.disabled = false
        if (input.getAttribute('aria-hidden') === 'true') input.removeAttribute('aria-hidden')
        if (input.hasAttribute('tabindex') && Number(input.getAttribute('tabindex')) < 0) input.removeAttribute('tabindex')
        if (document.activeElement !== input) input.value = searchTerm
      }
    }

    function ensureDivider(nav) {
      const host = nav.parentElement
      if (!host) return null
      let divider = host.querySelector(':scope > [data-sbg-divider]')
      if (!divider) {
        divider = el('div', { 'data-sbg-divider': '', hidden: true })
        divider.appendChild(el('span', { class: 'sbg-divider-line' }))
        const btn = el('button', { type: 'button', 'data-sbg-toggle': '' })
        btn.addEventListener('click', () => { saveConfig({ ...config, collapsed: !config.collapsed }) })
        divider.appendChild(btn)
        host.appendChild(divider)
      }
      return divider
    }

    function updateToggle(divider) {
      const btn = divider.querySelector('[data-sbg-toggle]')
      if (!btn) return
      // 只在图标状态真正变化时写 innerHTML：每次写 innerHTML 都会替换子节点，
      // 触发全局 MutationObserver，导致 decorate -> mutation -> rAF -> decorate 的自激循环。
      const glyph = config.collapsed ? 'down' : 'up'
      if (btn.getAttribute('data-sbg-glyph') !== glyph) {
        btn.setAttribute('data-sbg-glyph', glyph)
        btn.innerHTML = config.collapsed ? UI.chevronDown : UI.chevronUp
      }
      btn.setAttribute('data-sbg-i18n-attr', 'title:' + (config.collapsed ? 'expandGrid' : 'collapseGrid') + ';aria-label:' + (config.collapsed ? 'expandGrid' : 'collapseGrid'))
      btn.title = config.collapsed ? t('expandGrid') : t('collapseGrid')
      btn.setAttribute('aria-label', btn.title)
      btn.setAttribute('aria-expanded', String(!config.collapsed))
    }

    function ensureGroups(nav) {
      let grp = nav.querySelector(':scope > [data-sbg-groups]')
      if (!grp) {
        grp = el('div', { 'data-sbg-groups': '', hidden: true })
        // 放进 nav：CSS display:contents 让分组格成为图标网格的单元格。
        nav.appendChild(grp)
      }
      return grp
    }

    function groupIconFallback() {
      return glyphSvg('folder')
    }

    function renderGroups(nav, grp) {
      const names = availablePlugins(nav).map(p => p.name)
      const order = effectiveOrder(names)
      const visible = config.groups.map(g => {
        const members = (g.members || []).filter(n => order.includes(n))
        if (!members.length) return null
        const first = groupFirstMember(order, { ...g, members })
        return { g, members, index: first ? Math.max(0, order.indexOf(first)) : 90000 }
      }).filter(Boolean)
      const ords = visible.map(v => v.index)
      if (openGroupId && !visible.some(v => v.g.id === openGroupId)) closeGroupPopover()
      // 展开态由 toggleGroupPopover/closeGroupPopover 直接改按钮属性，不进签名：
      // 否则开关托盘会重建分组按钮，键盘焦点与右键菜单的回焦目标都会变成游离节点。
      const sig = JSON.stringify([config.density, config.layout, visible.map(v => [v.g.id, v.g.name, v.g.icon, v.members, v.index]), searchTerm, order])
      if (grp.getAttribute('data-sbg-sig') === sig) return
      grp.setAttribute('data-sbg-sig', sig)
      // 重绘会替换按钮节点：键盘/点击焦点若在某个分组按钮上，重建后还给同一个分组。
      const focusedGroupId = document.activeElement instanceof Element && grp.contains(document.activeElement)
        ? (document.activeElement.closest('[data-sbg-groupbtn]')?.dataset.groupId || null) : null
      grp.innerHTML = ''
      const tabs = config.layout === 'tabs'
      grp.setAttribute('data-sbg-layout', tabs ? 'tabs' : 'grid')
      visible.forEach(({ g, index }, gi) => {
        if (searchTerm) {
          const hit = g.name.toLowerCase().includes(searchTerm) || order.some(m => (g.members || []).includes(m)
            && matchesSearch(m, labelOf(nav.querySelector(`[data-sbg-name="${CSS.escape(m)}"] button`)), searchTerm))
          if (!hit) return
        }
        const cell = el('div', { 'data-sbg-groupcell': '', 'data-sbg-group-id': g.id, 'data-sbg-group-tabs': tabs ? '' : undefined })
        cell.setAttribute('draggable', 'true')
        // 组格落在组内首项成员的生效位置（而不是永远 -1000 钉在最前面）。
        cell.style.setProperty('--sbg-order', String(index))
        const btn = el('button', {
          type: 'button', 'data-sbg-groupbtn': '', 'data-group-id': g.id,
          'aria-label': g.name, title: g.name, 'aria-haspopup': 'menu', 'aria-expanded': String(openGroupId === g.id),
        })
        const ic = el('span', { class: 'sbg-group-icon' })
        fillIconSpan(ic, g.icon, groupIconFallback())
        btn.append(ic, el('span', { class: 'sbg-group-count', text: String(order.filter(n => (g.members || []).includes(n)).length) }))
        cell.appendChild(btn)
        grp.appendChild(cell)
      })
      if (focusedGroupId) {
        const btn = grp.querySelector(`[data-sbg-groupbtn][data-group-id="${CSS.escape(focusedGroupId)}"]`)
        if (btn) btn.focus({ preventScroll: true })
      }
      // 成员被禁用/卸载/重装或顺序变化时同步刷新已打开的托盘，避免显示失效成员。
      if (openGroupId && config.layout === 'grid') {
        const id = openGroupId
        const anchor = grp.querySelector(`[data-sbg-groupbtn][data-group-id="${CSS.escape(id)}"]`)
        closeGroupPopover()
        if (anchor) toggleGroupPopover(id, anchor)
      }
    }

    // 网格分组格的点击 / 右键委托：grp 节点跨重绘复用，只需绑定一次。
    // 点击原地展开成员托盘（toggleGroupPopover），右键打开分组菜单（换图标 / 解散）。
    function bindGroups(grp) {
      if (boundGroups === grp) return
      boundGroups = grp
      grp.addEventListener('click', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-sbg-groupbtn]') : null
        if (!btn) return
        e.preventDefault()
        e.stopPropagation()
        e.stopImmediatePropagation()
        toggleGroupPopover(btn.dataset.groupId, btn)
      })
      grp.addEventListener('contextmenu', (e) => {
        const btn = e.target instanceof Element ? e.target.closest('[data-sbg-groupbtn]') : null
        if (!btn) return
        e.preventDefault()
        e.stopPropagation()
        closeGroupPopover()
        openGroupMenu(btn.dataset.groupId, e.clientX, e.clientY)
      })
    }

    // R4：仅列出系统已启用的插件。宿主侧边栏本来只为已启用插件挂载格子；
    // 这里再做一层统一判定：停用 / 不可用（disabled、aria-disabled、data-disabled、
    // data-enabled="false"、宿主隐藏）的格子一律剔除，不进入列表数据源。
    function isEnabledPluginCell(p) {
      const cellEl = p.cell
      if (!cellEl || cellEl.hasAttribute('data-sbg-disabled')) return false
      // 分组/筛选会把我们自己的格子设为 hidden；不能把它误判成宿主停用。
      // data-sbg-name 在插件停用时会被清掉（重启用后由下一轮装饰恢复）；
      // 判断「是不是我们自己的格子」只看 data-sbg-cell，否则分组成员停用再启用会被自己的 hidden 永久判死。
      const ownHidden = cellEl.hasAttribute('data-sbg-cell')
      if (cellEl.hidden && !ownHidden) return false
      if (cellEl.hasAttribute('data-disabled') || cellEl.getAttribute('data-enabled') === 'false') return false
      const btn = p.iconBtn || cellEl.querySelector('button')
      if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return false
      if (btn.hasAttribute('data-disabled') || btn.getAttribute('data-enabled') === 'false') return false
      const hiddenEl = btn.closest('[hidden]')
      if (hiddenEl && !(ownHidden && hiddenEl === cellEl)) return false
      if (btn.closest('[data-disabled]')) return false
      return true
    }

    // 与宿主原生侧栏的实际能力对齐：一个可用插件必须以可点击按钮、可访问名称及
    // 官方可渲染图标（svg/img）同时存在为条件。disabled/aria-disabled 的按钮即使
    // DOM 仍在、内部图标已被宿主移除，也只能是「不可用插件」，不参与计数/列表/分组。
    function isUsablePluginCell(p) {
      if (!p || p.kind !== 'plugin' || !isEnabledPluginCell(p)) return false
      const btn = p.iconBtn || p.cell.querySelector('button')
      if (!btn || btn.closest('[inert]') || btn.getAttribute('aria-hidden') === 'true') return false
      if (!p.name || !labelOf(btn)) return false
      return Boolean(originalIconHtml(btn))
    }

    function availablePlugins(nav) {
      return classifyCells(nav).filter(c => c.kind === 'plugin' && isUsablePluginCell(c))
    }

    // L5.1/R13 + L4.1/R9：插件区 Tab 单列列表按现有 config.groups 数据渲染分组区块：
    // 每个分组先渲染入口行（沿用网格同一份 id、名称、图标，可点击/右键），
    // 再缩进列出该组现有插件成员；未分组插件仍按生效顺序在前，已分组成员不重复显示。
    // 每行同时带 data-sbg-plugin-list-item（用于官方行样式 / 命中区 / 筛选）。
    function renderPluginList(host, nav) {
      const tabsMode = config.layout === 'tabs'
      const pluginsTab = (config.sidebarTab || 'plugins') === 'plugins'
      const list = host.querySelector(':scope > [data-sbg-plugin-list]')
      if (!tabsMode || !pluginsTab) {
        host.removeAttribute('data-sbg-plugin-list')
        if (list) list.hidden = true
        clearNativeMoreProxy(nav)
        return null
      }
      const classified = classifyCells(nav)
      const plugins = classified.filter(c => c.kind === 'plugin' && isUsablePluginCell(c))
      const names = effectiveOrder(plugins.map(p => p.name))
      const available = new Set(names)
      const groups = config.groups.map(g => ({ g, members: names.filter(n => (g.members || []).includes(n)) }))
        .filter(entry => entry.members.length > 0)
      const expandedGroups = new Set(Array.from(tabExpandedGroups).filter(id => groups.some(entry => entry.g.id === id)))
      const groupByMember = new Map()
      for (const g of config.groups) for (const m of g.members || []) if (!groupByMember.has(m)) groupByMember.set(m, g)
      if (searchTerm) {
        for (const { g, members } of groups) {
          const groupHit = (g.name || '').toLowerCase().includes(searchTerm)
          const memberHit = members.some(n => {
            const p = plugins.find(item => item.name === n)
            return p && matchesSearch(n, labelOf(p.iconBtn || p.cell.querySelector('button')), searchTerm)
          })
          if (groupHit || memberHit) expandedGroups.add(g.id)
        }
      }
      const moreInfo = classified.find(c => c.kind === 'more')
      const moreBtn = moreInfo ? (moreInfo.moreBtn || moreInfo.cell.querySelector('button')) : null
      // autoThreshold 的早退分支会先 clearMarks，这里补回原生「更多」代理所需的标记，
      // 否则代理 CSS 会把所有 cell 隐藏，菜单锚点退回到 (0,0)。
      const moreCell = moreBtn ? moreBtn.closest('nav > *') : null
      if (moreCell) moreCell.setAttribute('data-sbg-more', '')
      const iconState = plugins.map(p => {
        const btn = p.iconBtn || p.cell.querySelector('button')
        return [p.name, labelOf(btn), customPluginIcon(p.name), Boolean(originalIconHtml(btn))]
      })
      const sig = JSON.stringify([names, iconState, config.iconOverrides, config.aliases, config.groups, searchTerm,
        Array.from(expandedGroups).sort(), Boolean(moreBtn), currentLocale()])
      let box = list
      if (!box) {
        box = el('div', { 'data-sbg-plugin-list': '' })
        host.appendChild(box)
      }
      const wasHidden = !list || list.hidden
      if (box.getAttribute('data-sbg-sig') === sig) {
        host.setAttribute('data-sbg-plugin-list', '')
        box.hidden = false
        if (wasHidden) box.scrollTop = tabScroll.plugins || 0
        syncNativeMoreProxy(host, nav, box, moreBtn)
        return box
      }
      const prevScroll = box.scrollTop
      box.setAttribute('data-sbg-sig', sig)
      box.innerHTML = ''
      const byName = new Map(plugins.map(p => [p.name, p]))
      const groupFirstOrder = new Map(groups.map(entry => [entry.g.id, entry.members[0]]))
      const rowButtonAttrs = () => ({ role: 'button', tabindex: '0' })
      const appendRow = (name, groupId) => {
        const cell = byName.get(name)
        const liveBtn = cell ? (cell.iconBtn || cell.cell.querySelector('button')) : null
        const localized = liveBtn ? labelOf(liveBtn) : ''
        const alias = pluginAlias(name)
        const attrs = { class: 'sbg-plugin-list-item', 'data-sbg-plugin-list-item': name, 'data-name': name, 'data-localized-name': [localized, alias].filter(Boolean).join(' '), ...rowButtonAttrs() }
        if (groupId !== undefined) attrs['data-sbg-group-member'] = groupId
        const item = el('div', attrs)
        const ic = renderPluginListIcon(name, liveBtn)
        const nm = el('span', { class: 'sbg-plugin-list-name', text: alias || localized || name })
        const handle = el('span', {
          class: 'sbg-list-drag-handle', draggable: 'true', title: t('dragReorder'), 'aria-hidden': 'true', html: UI.grip,
        })
        item.append(ic, nm, handle)
        box.appendChild(item)
      }
      const appendGroupRow = (g, members) => {
        const groupName = g.name || ''
        const expanded = expandedGroups.has(g.id)
        const row = el('div', {
          class: 'sbg-plugin-list-group', 'data-sbg-grouprow': '', 'data-group-id': g.id,
          'aria-label': groupName, title: groupName, 'aria-expanded': String(expanded), ...rowButtonAttrs(),
        })
        const chev = el('span', { class: 'sbg-plugin-list-group-chevron', 'aria-hidden': 'true', html: UI.chevronDown })
        const gic = el('span', { class: 'sbg-plugin-list-group-icon' })
        fillIconSpan(gic, g.icon, groupIconFallback())
        row.append(
          gic,
          el('span', { class: 'sbg-plugin-list-group-name', text: groupName }),
          el('span', { class: 'sbg-plugin-list-group-count', text: String(members.length) }),
          chev,
          el('span', { class: 'sbg-list-drag-handle', draggable: 'true', title: t('dragReorder'), 'aria-hidden': 'true', html: UI.grip }),
        )
        box.appendChild(row)
      }
      const emittedGroups = new Set()
      let renderedRows = 0
      for (const name of names) {
        const g = groupByMember.get(name)
        if (!g) {
          const liveBtn = byName.get(name)?.iconBtn || byName.get(name)?.cell.querySelector('button')
          if (searchTerm && !matchesSearch(name, labelOf(liveBtn), searchTerm)) continue
          appendRow(name)
          renderedRows++
          continue
        }
        if (emittedGroups.has(g.id)) continue
        if (groupFirstOrder.get(g.id) !== name) continue
        const allMembers = groups.find(entry => entry.g.id === g.id)?.members || []
        const groupHit = !!searchTerm && (g.name || '').toLowerCase().includes(searchTerm)
        const shown = searchTerm && !groupHit
          ? allMembers.filter(n => matchesSearch(n, labelOf(byName.get(n)?.iconBtn || byName.get(n)?.cell.querySelector('button')), searchTerm))
          : allMembers
        if (searchTerm && !groupHit && shown.length === 0) continue
        emittedGroups.add(g.id)
        appendGroupRow(g, allMembers)
        renderedRows++
        if (expandedGroups.has(g.id)) for (const n of shown) appendRow(n, g.id)
      }
      if (renderedRows === 0) {
        const empty = el('div', { class: 'sbg-plugin-list-empty', role: 'status', 'aria-live': 'polite' })
        setI18nText(empty, searchTerm ? 'noSearchResults' : 'emptyPlugins')
        box.appendChild(empty)
      }
      if (moreBtn && !searchTerm) {
        const item = el('div', {
          class: 'sbg-plugin-list-item', 'data-sbg-plugin-list-item': '__more__', 'data-sbg-plugin-list-more': '',
          'data-name': '__more__', role: 'button', tabindex: '0',
          'data-sbg-i18n-attr': 'title:more;aria-label:more', title: t('more'), 'aria-label': t('more'),
        })
        const ic = el('span', { class: 'sbg-plugin-list-icon' })
        const moreSvg = moreBtn ? (moreBtn.querySelector('[data-sbg-el] svg') || moreBtn.querySelector('svg')) : null
        if (moreSvg) ic.innerHTML = officialIconCloneHtml(moreSvg)
        else ic.innerHTML = glyphSvg('plus')
        const nm = el('span', { class: 'sbg-plugin-list-name' })
        setI18nText(nm, 'more')
        item.append(ic, nm)
        box.appendChild(item)
      }
      host.setAttribute('data-sbg-plugin-list', '')
      box.hidden = false
      box.scrollTop = wasHidden ? (tabScroll.plugins || 0) : prevScroll
      syncNativeMoreProxy(host, nav, box, moreBtn)
      return box
    }

    // ---------- 分组就地展开（无浮层） ----------
    // 关键约束：托盘永远是当前 nav 内的普通网格项。它占用布局空间、推高其余内容，
    // 不用 fixed/absolute/portal，不在客户端边缘寻找位置，也就无法遮住原插件区。
    function closeGroupPopover() {
      const host = document.querySelector('[data-sidebar-scrollport]')
      const nav = host ? host.querySelector('nav') : null
      if (nav) {
        for (const tray of nav.querySelectorAll(':scope > .sbg-group-inline')) tray.remove()
        for (const btn of nav.querySelectorAll('[data-group-id][aria-expanded]')) {
          btn.setAttribute('aria-expanded', 'false')
          btn.removeAttribute('aria-controls')
        }
      }
      openGroupId = null
    }

    function toggleGroupPopover(id, anchor) {
      const nav = (anchor && anchor.closest ? anchor.closest('nav') : null)
        || (document.querySelector('[data-sidebar-scrollport]')?.querySelector('nav'))
      if (!nav) return
      const wasOpen = openGroupId === id
      closeGroupPopover()
      if (wasOpen) return
      const group = config.groups.find(g => g.id === id)
      if (!group) return
      const available = availablePlugins(nav)
      const order = effectiveOrder(available.map(p => p.name))
      const byName = new Map(available.map(p => [p.name, p]))
      const members = order.filter(n => (group.members || []).includes(n) && byName.has(n)).filter(n => {
        if (!searchTerm) return true
        const p = byName.get(n)
        return matchesSearch(n, labelOf(p.iconBtn || p.cell.querySelector('button')), searchTerm)
      })
      const trayId = 'sbg-inline-' + config.groups.findIndex(g => g.id === id)
      const tray = el('div', {
        class: 'sbg-group-inline', 'data-sbg-group-inline': id, 'data-sbg-uibox': '',
        id: trayId, role: 'region', 'aria-label': group.name, title: group.name,
      })
      if (!members.length) tray.appendChild(el('div', { class: 'sbg-group-inline-empty', text: t('emptyGroup') }))
      for (const name of members) {
        const plugin = byName.get(name)
        const liveBtn = plugin.iconBtn || plugin.cell.querySelector('button')
        if (!liveBtn) continue
        const item = el('button', {
          type: 'button', class: 'sbg-group-inline-item', 'data-name': name, draggable: 'true',
          title: pluginAlias(name) || labelOf(liveBtn) || name, 'aria-label': pluginAlias(name) || labelOf(liveBtn) || name,
        })
        const ic = el('span', { 'aria-hidden': 'true' })
        fillCustomPluginIcon(ic, name, liveBtn)
        item.appendChild(ic)
        item.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation()
          // 拖拽结束浏览器可能补发 click；短时间内不把它当成激活插件。
          if (Date.now() - lastGridDragAt < 150) return
          closeGroupPopover()
          liveBtn.click()
        })
        tray.appendChild(item)
      }
      const groups = nav.querySelector(':scope > [data-sbg-groups]')
      if (groups && groups.parentNode === nav) groups.insertAdjacentElement('afterend', tray)
      else nav.appendChild(tray)
      openGroupId = id
      if (anchor && anchor.setAttribute) {
        anchor.setAttribute('aria-expanded', 'true')
        anchor.setAttribute('aria-controls', trayId)
      }
    }

    // ---------- 原生「更多」按钮的透明布局代理 ----------
    // 菜单仍由 DSH 自己创建。不能克隆菜单、手动摆菜单或修改宿主定位算法；
    // 仅把原按钮的父级 nav 缩到与列表「更多」行等大的固定定位盒中，让原生
    // anchor-name / Popover API 的参照矩形回到当前行，再把列表点击交给真实按钮。
    function clearNativeMoreProxy(nav) {
      if (!nav) return
      nav.removeAttribute('data-sbg-more-proxy')
      for (const prop of ['position', 'left', 'top', 'width', 'height', 'z-index', 'opacity', 'pointer-events', 'visibility']) nav.style.removeProperty(prop)
      const cell = nav.querySelector(':scope > [data-sbg-more]')
      if (cell) cell.style.removeProperty('width')
    }

    function syncNativeMoreProxy(host, nav, knownBox, knownMoreBtn) {
      if (!host || !nav) return
      const box = knownBox || host.querySelector(':scope > [data-sbg-plugin-list]')
      const row = box && !box.hidden ? box.querySelector(':scope > [data-sbg-plugin-list-more]') : null
      let moreBtn = knownMoreBtn
      if (moreBtn === undefined) {
        const info = classifyCells(nav).find(c => c.kind === 'more')
        moreBtn = info ? (info.moreBtn || info.cell.querySelector('button')) : null
      }
      const active = config.layout === 'tabs' && (config.sidebarTab || 'plugins') === 'plugins'
        && box && !box.hidden && row && moreBtn && host.contains(nav)
      if (!active) { clearNativeMoreProxy(nav); return }
      const rect = row.getBoundingClientRect()
      const hostRect = host.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0 || hostRect.width <= 0) { clearNativeMoreProxy(nav); return }
      const cell = moreBtn.closest('nav > *')
      if (!cell) { clearNativeMoreProxy(nav); return }
      nav.setAttribute('data-sbg-more-proxy', '')
      nav.style.setProperty('position', 'fixed', 'important')
      nav.style.setProperty('left', rect.left + 'px', 'important')
      nav.style.setProperty('top', rect.top + 'px', 'important')
      nav.style.setProperty('width', rect.width + 'px', 'important')
      nav.style.setProperty('height', rect.height + 'px', 'important')
      nav.style.setProperty('z-index', '-1', 'important')
      nav.style.setProperty('opacity', '0', 'important')
      nav.style.setProperty('pointer-events', 'none', 'important')
      nav.style.setProperty('visibility', 'visible', 'important')
      cell.style.setProperty('width', '100%', 'important')
    }

    function syncNativeMoreProxyFromDom() {
      const host = document.querySelector('[data-sidebar-scrollport]')
      if (host) syncNativeMoreProxy(host, host.querySelector('nav'))
    }

    function deactivate(host, nav, keepTools) {
      closeGroupPopover()
      clearNativeMoreProxy(nav)
      clearMarks(nav)
      for (const sel of ['[data-sbg-tools]', '[data-sbg-divider]', '[data-sbg-groups]']) {
        const n = host.querySelector(':scope > ' + sel)
        if (n) n.hidden = true
      }
      const list = host.querySelector(':scope > [data-sbg-plugin-list]')
      if (list) list.hidden = true
      host.removeAttribute('data-sbg-plugin-list')
      const groups = nav.querySelector(':scope > [data-sbg-groups]')
      if (groups) groups.hidden = true
      // P0-2：Tabs 布局下禁用插件时，必须移除注入的 Tab 条与宿主布局属性，
      // 否则 [data-sbg-layout='tabs'] 的 CSS 与「插件区 / 工作区」Tab 仍生效。
      const bar = host.querySelector(':scope > .sbg-sidebar-tabs')
      if (bar) bar.remove()
      host.removeAttribute('data-sbg-layout')
      host.removeAttribute('data-sbg-sidebar-tab')
      host.removeAttribute('data-sbg-collapsed')
      dragState = null
      closeContextMenu()
      filterList(nav, '')
    }

    // ---------- 主装饰流程 ----------
    function ensureHostResizeObservation(host) {
      if (!resizeObserver || !host || observedHost === host) return
      resizeObserver.disconnect()
      resizeObserver.observe(host)
      observedHost = host
    }

    function decorate() {
      // 防止重入；并在结束时丢弃本次装饰自身产生的 mutation 记录，
      // 否则 observer 会在 microtask 里再次安排 rAF，形成永不停止的循环。
      if (decorating) return
      decorating = true
      try {
        decorateInner()
      } finally {
        decorating = false
        if (observer) observer.takeRecords()
      }
    }

    function decorateInner() {
      ensureStyle()
      ensureModalStyle()
      const host = document.querySelector('[data-sidebar-scrollport]')
      if (!host) return
      ensureHostResizeObservation(host)
      const nav = host.querySelector('nav')
      if (!nav) return

      if (!(host.clientWidth > 200) || !config.enabled) {
        deactivate(host, nav, false)
        return
      }

      applySidebarTab(host)
      // R1: 工作区由宿主原样保留；Tab 列表模式只装饰插件区，不触碰工作区条目。

      const tools = ensureTools(nav)
      bindNav(nav)

      const count = availablePlugins(nav).length
      // 有分组时始终走网格布局（分组入口要在图标区可见），不让自动阈值恢复成官方列表。
      if (config.autoThreshold && count <= config.threshold && config.groups.length === 0) {
        // 自动恢复为官方插件列表：保留工具条（搜索可用），其余网格件隐藏
        clearMarks(nav)
        closeGroupPopover()
        clearNativeMoreProxy(nav)
        for (const sel of ['[data-sbg-divider]', '[data-sbg-groups]']) {
          const n = host.querySelector(':scope > ' + sel)
          if (n) n.hidden = true
        }
        const groups = nav.querySelector(':scope > [data-sbg-groups]')
        if (groups) groups.hidden = true
        host.removeAttribute('data-sbg-collapsed')
        dragState = null
        closeContextMenu()
        filterList(nav, searchTerm)
        renderPluginList(host, nav)
        tools.hidden = false
        syncTools(tools)
        return
      }

      const divider = ensureDivider(nav)
      const grp = ensureGroups(nav)

      tagNav(nav)
      // R7/R8：插件区 Tab 下以单列条目展示所有插件（图标 / 名称 / 开关状态）
      renderPluginList(host, nav)
      if (config.collapsed) host.setAttribute('data-sbg-collapsed', '')
      else host.removeAttribute('data-sbg-collapsed')

      tools.hidden = false
      syncTools(tools)

      divider.hidden = false
      updateToggle(divider)

      grp.hidden = false
      renderGroups(nav, grp)
      bindGroups(grp)
      grp.hidden = grp.childElementCount === 0
      syncNativeMoreProxy(host, nav)
    }

    // ---------- L1.3/R2：工作区 / 插件区 双整屏 Tab 状态 ----------
    // 当前选中项的唯一数据源是 config.sidebarTab（合法值仅 TAB_AREAS）；saveConfig 写入
    // localStorage 并派发 EVENT 触发重装饰，刷新/重装后由 loadConfig 归一化恢复，不会回退默认 Tab。
    function normalizeTabArea(value) {
      // 仅接受两个合法取值；缺失/损坏的历史配置一律回落到「插件」，与 DEFAULT.sidebarTab 一致。
      return TAB_AREAS.includes(value) ? value : 'plugins'
    }

    // 工作区容器：宿主在这里渲染工作区文件、资源等；排除本插件注入的工具栏与列表容器。
    function workspaceRegionOf(host) {
      return host.querySelector(':scope > div:not([data-sbg-tools]):not([data-sbg-divider]):not([data-sbg-groups]):not([data-sbg-plugin-list]):not(.sbg-sidebar-tabs)')
    }

    // 每个 Tab 对应的整屏滚动容器：插件侧优先单列列表，其次图标区；工作区侧是宿主工作区容器。
    function tabPaneOf(host, area) {
      if (area === 'workspace') return workspaceRegionOf(host)
      return host.querySelector(':scope > [data-sbg-plugin-list]:not([hidden])') || host.querySelector(':scope > nav')
    }

    function captureTabScroll(host) {
      const area = normalizeTabArea(host.getAttribute('data-sbg-sidebar-tab'))
      const pane = tabPaneOf(host, area)
      if (pane && pane.isConnected) tabScroll[area] = pane.scrollTop || 0
    }

    // 切回某个 Tab 时恢复它自己记住的滚动位置（该面板刚从 display:none 变为可见，赋值立即生效）。
    function restoreTabScroll(host, area) {
      const pane = tabPaneOf(host, area)
      if (pane) pane.scrollTop = tabScroll[area] || 0
    }

    // 点击 / 键盘切换 Tab 的统一入口：只改 config.sidebarTab 这一份状态；
    // 另一 Tab 的 DOM 节点、筛选词、分组、已展开浮窗的锚点全部原样保留，由 CSS 做互斥显隐。
    function switchSidebarTab(key) {
      const target = normalizeTabArea(key)
      if (target === normalizeTabArea(config.sidebarTab)) return false
      const host = document.querySelector('[data-sidebar-scrollport]')
      if (host) captureTabScroll(host)
      // 离开的 Tab 专属临时浮层收起；右键菜单由全局 pointerdown 收起。
      closeGroupPopover()
      saveConfig({ ...config, sidebarTab: target })
      return true
    }

    // Tabs 布局：侧栏顶部渲染「插件区 / 工作区」两个整屏 Tab，互斥显示、各占满侧栏高度。
    // grid（默认）布局不注入 Tab 条，保持图标网格原样。按钮只创建一次、之后原地更新属性，
    // 不 replaceChildren，避免每次装饰替换 DOM 导致焦点/事件监听丢失或选中态闪烁。
    function applySidebarTab(host) {
      if (!host) return
      const tabsMode = config.layout === 'tabs'
      const area = normalizeTabArea(config.sidebarTab)
      if (tabsMode) {
        const prev = host.getAttribute('data-sbg-sidebar-tab')
        host.setAttribute('data-sbg-layout', 'tabs')
        host.setAttribute('data-sbg-sidebar-tab', area)
        if (area !== 'plugins') clearNativeMoreProxy(host.querySelector('nav'))
        // 切换后（及刷新后首次落位）恢复目标 Tab 自己记住的滚动位置。
        // 插件列表的滚动位在 renderPluginList 解除 hidden 后恢复（隐藏时赋值无效）。
        if (prev !== area && area === 'workspace') restoreTabScroll(host, area)
      } else {
        host.removeAttribute('data-sbg-layout')
        host.removeAttribute('data-sbg-sidebar-tab')
      }
      let bar = host.querySelector(':scope > .sbg-sidebar-tabs')
      if (!tabsMode) { if (bar) bar.remove(); return }
      if (!bar) {
        bar = el('div', { class: 'sbg-sidebar-tabs', role: 'tablist' })
        host.prepend(bar)
      }
      bar.setAttribute('role', 'tablist')
      bar.setAttribute('data-sbg-i18n-attr', 'aria-label:tablist')
      setI18nAttr(bar, 'aria-label', 'tablist')
      const defs = [['plugins', 'sidebarTabPlugins'], ['workspace', 'sidebarTabWorkspace']]
      for (const [key, i18nKey] of defs) {
        const active = area === key
        let btn = bar.querySelector(':scope > [data-sbg-tab="' + key + '"]')
        if (!btn) {
          btn = el('button', { type: 'button', class: 'sbg-sidebar-tab', 'data-sbg-tab': key, role: 'tab' })
          btn.appendChild(el('span', { class: 'sbg-sidebar-tab-label' }))
          btn.addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation()
            // 按钮 DOM 原地复用，点击后焦点留在本按钮，可继续用键盘操作；同一 Tab 重复点击是空操作。
            switchSidebarTab(key)
          })
          btn.addEventListener('keydown', (e) => {
            // 左/右方向键、Home/End 在两个整屏 Tab 之间移动并立即激活，符合 role=tab 键盘语义。
            let nextKey = null
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') nextKey = key === 'plugins' ? 'workspace' : 'plugins'
            else if (e.key === 'Home') nextKey = 'plugins'
            else if (e.key === 'End') nextKey = 'workspace'
            if (!nextKey) return
            e.preventDefault(); e.stopPropagation()
            switchSidebarTab(nextKey)
            const nextBtn = bar.querySelector(':scope > [data-sbg-tab="' + nextKey + '"]')
            if (nextBtn) nextBtn.focus()
          })
          bar.appendChild(btn)
        }
        const label = btn.querySelector(':scope > .sbg-sidebar-tab-label')
        if (label) setI18nText(label, i18nKey)
        // 选中态只由这一份数据决定：aria-selected==='true' 有且仅有一个按钮。
        btn.setAttribute('aria-selected', String(active))
        btn.setAttribute('tabindex', active ? '0' : '-1')
        btn.classList.toggle('active', active)
        btn.setAttribute('data-sbg-tab', key)
      }
      // 只保留上述两个合法 Tab 按钮：清掉旧版本或外部注入的多余节点。
      for (const b of Array.from(bar.children)) {
        if (!b.matches('[data-sbg-tab="plugins"], [data-sbg-tab="workspace"]')) b.remove()
      }
    }

    // ---------- 弹窗框架 ----------
    function openModal(title, builder, opts) {
      ensureModalStyle()
      const prev = modalState
      modalState = null
      if (prev) prev.backdrop.remove()
      const backdrop = el('div', { id: 'dsh-sidebar-launchpad-modal' })
      modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      const panel = el('div', { class: 'sbg-modal-panel', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sbg-modal-title' })
      const titleEl = el('div', { class: 'sbg-modal-title' })
      titleEl.id = 'sbg-modal-title'
      titleEl.textContent = title
      const xBtn = el('button', { type: 'button', class: 'sbg-modal-x', html: UI.close })
      xBtn.setAttribute('data-sbg-i18n-attr', 'aria-label:close;title:close')
      setI18nAttr(xBtn, 'aria-label', 'close')
      setI18nAttr(xBtn, 'title', 'close')
      const head = el('div', { class: 'sbg-modal-head' }, titleEl, xBtn)
      const body = el('div', { class: 'sbg-modal-body' })
      panel.append(head, body)
      backdrop.append(panel)
      document.body.append(backdrop)
      const state = { backdrop, onClose: (opts && opts.onClose) || null, titleKey: opts && opts.titleKey ? opts.titleKey : null }
      modalState = state
      xBtn.addEventListener('click', () => closeModal())
      backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) closeModal() })
      builder(body, { close: closeModal })
      panel.querySelector('button, input, select, textarea, [tabindex]:not([tabindex="-1"])')?.focus({ preventScroll: true })
      return state
    }

    function closeModal() {
      const m = modalState
      const ret = modalReturnFocus
      modalReturnFocus = null
      if (!m) {
        document.getElementById('dsh-sidebar-launchpad-modal')?.remove()
        return
      }
      modalState = null
      m.backdrop.remove()
      if (typeof m.onClose === 'function') {
        try { m.onClose() } catch { /* 忽略 */ }
      }
      if (ret && ret.isConnected && typeof ret.focus === 'function') ret.focus({ preventScroll: true })
    }

    let toastTimer = null
    function showToast(message) {
      if (typeof document === 'undefined') return
      let node = document.getElementById('dsh-sidebar-launchpad-toast')
      if (!node) {
        node = el('div', { id: 'dsh-sidebar-launchpad-toast', role: 'status', 'aria-live': 'polite' })
        document.body.appendChild(node)
      }
      node.textContent = message
      // 强制一次布局，保证 transition 生效
      void node.offsetWidth
      node.classList.add('sbg-toast-show')
      if (toastTimer) clearTimeout(toastTimer)
      toastTimer = setTimeout(() => {
        node.classList.remove('sbg-toast-show')
        toastTimer = null
      }, 1800)
    }

    // ---------- 设置面板（原生 DOM） ----------
    function openSettingsModal() {
      openModal(t('sidebarGrid'), (body) => buildSettingsPanel(body), { titleKey: 'sidebarGrid' })
    }

    function buildSettingsPanel(container) {
      let toastTimer = null
      function render() {
        container.innerHTML = ''
        container.classList.add('sbg-settings')
        const toast = el('span', { class: 'sbg-toast' })
        function say(text) {
          toast.textContent = text
          clearTimeout(toastTimer)
          toastTimer = setTimeout(() => { toast.textContent = '' }, 1400)
        }
        function update(patch) { saveConfig({ ...config, ...patch }) }

        const seg = (key, options) => {
          const wrap = el('div', { class: 'sbg-seg', role: 'group' })
          for (const [value, label] of options) {
            const b = el('button', { type: 'button', 'aria-pressed': String(config[key] === value), text: label })
            b.addEventListener('click', () => {
              if (config[key] === value) return
              update({ [key]: value })
              render()
              say(t('saved'))
            })
            wrap.appendChild(b)
          }
          return wrap
        }
        const row = (label, control) => el('div', { class: 'sbg-row' }, el('span', { class: 'sbg-row-label', text: label }), control)

        container.append(
          row(t('layout'), seg('layout', [['grid', t('layoutGrid')], ['tabs', t('layoutTabs')]])),
          row(t('principle'), seg('density', [['compact', t('compact')], ['normal', t('normal')], ['spacious', t('spacious')]])),
        )

        const autoChk = el('input', { type: 'checkbox', checked: config.autoThreshold ? true : undefined })
        autoChk.addEventListener('change', () => { update({ autoThreshold: autoChk.checked }); render(); say(t('saved')) })
        container.append(row(t('autoThreshold'), autoChk))

        const num = el('input', { type: 'number', min: '1', max: '50', value: String(config.threshold), 'aria-label': t('threshold') || t('autoThreshold') })
        if (!config.autoThreshold) num.setAttribute('disabled', '')
        num.addEventListener('change', () => {
          const v = Math.min(50, Math.max(1, parseInt(num.value, 10) || 1))
          num.value = String(v)
          update({ threshold: v })
          say(t('saved'))
        })
        container.append(el('div', { class: 'sbg-sub' }, el('span', { text: t('lessThan') }), num, el('span', { text: t('autoRestore') })))

        // 底部工具
        const resetBtn = el('button', { type: 'button', class: 'sbg-btn', text: t('reset') })
        resetBtn.addEventListener('click', () => {
          searchTerm = ''
          tabExpandedGroups.clear()
          closeGroupPopover()
          saveConfig(normalizeConfig({}))
          render()
          container.querySelector('.sbg-toast').textContent = t('resetDone')
        })
        const exportBtn = el('button', { type: 'button', class: 'sbg-btn', text: t('export') })
        exportBtn.addEventListener('click', () => {
          try {
            const blob = new Blob([JSON.stringify(normalizeConfig(loadConfig()), null, 2)], { type: 'application/json' })
            const a = document.createElement('a')
            const objectUrl = URL.createObjectURL(blob)
            a.href = objectUrl
            a.download = 'dsh-sidebar-launchpad.config.json'
            document.body.appendChild(a)
            a.click()
            a.remove()
            setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
          } catch { /* 忽略 */ }
        })
        const importInput = el('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } })
        importInput.addEventListener('change', () => {
          const file = importInput.files && importInput.files[0]
          if (!file) return
          const reader = new FileReader()
          reader.onload = () => {
            try {
              const parsed = JSON.parse(String(reader.result))
              if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('bad')
              saveConfig(normalizeConfig(parsed))
              render()
              container.querySelector('.sbg-toast').textContent = t('saved')
            } catch {
              say(t('importFail'))
            }
          }
          reader.onerror = () => say(t('importFail'))
          reader.readAsText(file)
          importInput.value = ''
        })
        const importBtn = el('button', { type: 'button', class: 'sbg-btn', text: t('import') })
        importBtn.addEventListener('click', () => importInput.click())
        const link = el('a', { href: FEEDBACK_URL, target: '_blank', rel: 'noopener', text: t('feedback') })
        container.append(el('div', { class: 'sbg-foot' }, resetBtn, exportBtn, importBtn, importInput, toast, link))
      }
      render()
    }

    // ---------- 图标选择器 ----------
    function openIconPicker(target, onClose) {
      const isGroup = target.kind === 'group'
      function getValue() {
        if (isGroup) {
          const g = config.groups.find(x => x.id === target.id)
          return g ? g.icon : ''
        }
        return configIconValue(target.name)
      }
      function setValue(v) {
        if (isGroup) {
          saveConfig({ ...config, groups: config.groups.map(g => g.id === target.id ? { ...g, icon: v } : g) })
        } else {
          const next = { ...config.iconOverrides }
          const key = Object.keys(next).find(k => k.toLowerCase() === String(target.name).toLowerCase()) || target.name
          if (v) next[key] = v
          else delete next[key]
          saveConfig({ ...config, iconOverrides: next })
        }
      }
      function defaultIconHtml() {
        if (isGroup) return glyphSvg('folder')
        const host = document.querySelector('[data-sidebar-scrollport]')
        const nav = host ? host.querySelector('nav') : null
        const live = nav ? availablePlugins(nav).find(p => p.name === target.name) : null
        const btn = live ? (live.iconBtn || live.cell.querySelector('button')) : null
        return originalIconHtml(btn)
      }
      const g = isGroup ? config.groups.find(x => x.id === target.id) : null
      if (isGroup && !g) return
      const defaultName = isGroup ? g.name : localizedPluginLabel(target.name)
      const displayName = isGroup ? g.name : (pluginAlias(target.name) || defaultName)
      const currentGroup = () => (isGroup ? config.groups.find(x => x.id === target.id) : null)
      const editVerb = isGroup ? t('editGroup') : t('editPlugin')
      openModal(editVerb + ' · ' + displayName, (body) => {
        body.innerHTML = ''
        const previewBox = el('div', { class: 'sbg-preview-box' })
        const nameInput = el('input', {
          type: 'text', maxlength: '40', class: 'sbg-preview-name sbg-preview-name-input',
          'data-sbg-edit-name': '', placeholder: defaultName,
          'aria-label': isGroup ? t('groupName') : t('pluginAlias'),
        })
        nameInput.value = isGroup ? g.name : (pluginAlias(target.name) || defaultName)
        body.append(el('div', { class: 'sbg-preview' }, previewBox, nameInput))
        const setModalTitle = (suffix) => {
          const titleEl = document.querySelector('#dsh-sidebar-launchpad-modal .sbg-modal-title')
            if (titleEl) titleEl.textContent = editVerb + ' · ' + suffix
        }
        nameInput.addEventListener('input', () => {
          const v = nameInput.value.trim()
          if (isGroup) {
            const cur = currentGroup()
            if (!cur) return
            setModalTitle(v || cur.name)
            if (!v || v === cur.name) return
            saveConfig({ ...config, groups: config.groups.map(x => x.id === target.id ? { ...x, name: v } : x) })
          } else {
            setModalTitle(v || defaultName)
            if (!v || v === defaultName) { if (pluginAlias(target.name)) setPluginAlias(target.name, '') }
            else if (pluginAlias(target.name) !== v) setPluginAlias(target.name, v)
          }
        })
        nameInput.addEventListener('blur', () => {
          if (isGroup) {
            const cur = currentGroup()
            if (cur && !nameInput.value.trim()) nameInput.value = cur.name
          } else if (!nameInput.value.trim()) {
            nameInput.value = pluginAlias(target.name) || defaultName
          }
        })

        const tabDef = el('button', { type: 'button', role: 'tab', text: t('tabDefault') })
        const tabEmo = el('button', { type: 'button', role: 'tab', text: t('tabEmoji') })
        const tabs = el('div', { class: 'sbg-tabs', role: 'tablist' }, tabDef, tabEmo)
        const grid = el('div', { class: 'sbg-icon-grid', role: 'listbox' })
        const filter = el('input', { type: 'text', class: 'sbg-icon-filter', placeholder: t('searchIcons'), 'aria-label': t('searchIcons') })
        const input = el('input', { type: 'text', maxlength: '24', placeholder: t('customPlaceholder'), 'aria-label': t('customInput') })
        const hint = el('div', { class: 'sbg-hint', text: t('customHint') })
        const clearBtn = el('button', { type: 'button', class: 'sbg-btn', text: t('restoreDefault') })
        body.append(tabs, filter, grid, el('div', { class: 'sbg-custom-row' }, input, clearBtn), hint)

        let tab = 'glyph'

        function paintPreview() {
          const v = getValue()
          fillIconSpan(previewBox, v, v ? '' : defaultIconHtml())
        }
        function paintTabs() {
          tabDef.setAttribute('aria-selected', String(tab === 'glyph'))
          tabEmo.setAttribute('aria-selected', String(tab === 'emoji'))
        }
        function paintGrid() {
          grid.innerHTML = ''
          const v = getValue()
          const needle = filter.value.trim().toLowerCase()
          if (tab === 'glyph') {
            for (const gph of GLYPHS) {
              if (needle && !gph.id.toLowerCase().includes(needle)) continue
              const b = el('button', {
                type: 'button', class: 'sbg-icon-cell', role: 'option',
                title: gph.id, 'aria-label': gph.id, 'aria-selected': String(v === 'svg:' + gph.id), html: glyphSvg(gph.id, 20),
              })
              b.addEventListener('click', () => { setValue('svg:' + gph.id); paint() })
              grid.appendChild(b)
            }
          } else {
            for (const em of EMOJI) {
              if (needle && !em.toLowerCase().includes(needle)) continue
              const b = el('button', {
                type: 'button', class: 'sbg-icon-cell', role: 'option',
                title: em, 'aria-label': em, 'aria-selected': String(v === em),
              })
              b.textContent = em
              b.addEventListener('click', () => { setValue(em); paint() })
              grid.appendChild(b)
            }
          }
          if (!grid.children.length) grid.append(el('div', { class: 'sbg-hint', text: '—' }))
        }
        function paint() {
          paintPreview()
          paintTabs()
          paintGrid()
          const v = getValue()
          if (document.activeElement !== input) input.value = iconIsGlyph(v) ? '' : v
        }
        tabDef.addEventListener('click', () => { tab = 'glyph'; paint() })
        tabEmo.addEventListener('click', () => { tab = 'emoji'; paint() })
        filter.addEventListener('input', () => paintGrid())
        input.addEventListener('input', () => {
          const raw = input.value.trim()
          if (raw === '') { setValue(''); paintPreview(); paintSelectionOnly(); return }
          if (raw.length > 24 || /\s/.test(raw)) { hint.textContent = t('invalidIcon'); return }
          hint.textContent = t('customHint')
          setValue(raw)
          paintPreview(); paintSelectionOnly()
        })
        function paintSelectionOnly() {
          for (const b of grid.querySelectorAll('.sbg-icon-cell')) b.setAttribute('aria-selected', String(false))
        }
        clearBtn.addEventListener('click', () => { setValue(''); input.value = ''; hint.textContent = t('customHint'); paint() })
        paint()
      }, { onClose })
    }

    // ---------- 分组管理 ----------
    function assignPlugin(name, groupId) {
      const groups = config.groups.map(g => ({ ...g, members: (g.members || []).filter(m => m !== name) }))
      if (groupId) {
        const g = groups.find(x => x.id === groupId)
        if (g && !g.members.includes(name)) g.members.push(name)
      }
      saveConfig({ ...config, groups })
      if (name && groupId) { closeModal(); showToast(t('addedToGroup')) }
    }

    function createGroup(name, pluginName) {
      const groups = config.groups.map(g => ({ ...g, members: (g.members || []).filter(m => m !== pluginName) }))
      const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
      groups.push({ id, name, icon: '', members: pluginName ? [pluginName] : [] })
      saveConfig({ ...config, groups })
      if (pluginName) { closeModal(); showToast(t('addedToGroup')) }
    }

    function dissolveGroup(id) {
      if (openGroupId === id) closeGroupPopover()
      saveConfig({ ...config, groups: config.groups.filter(g => g.id !== id) })
    }

    function openGroupDialog(pluginName) {
      openModal(t('groupTitle'), (body, ctl) => renderGroupDialog(body, ctl, pluginName))
    }

    function renderGroupDialog(body, ctl, pluginName) {
      body.innerHTML = ''
      const groups = config.groups
      body.append(el('div', { class: 'sbg-hint', text: t('groupHint') }))

      if (pluginName) {
        const current = groups.find(g => (g.members || []).includes(pluginName))
        body.append(el('div', { class: 'sbg-sec-title', text: t('groupAssign') + ' ' + (pluginAlias(pluginName) || pluginName) }))
        const mkRadio = (value, group) => {
          const input = el('input', { type: 'radio', name: 'sbg-group-radio' })
          if ((current ? current.id : '') === value) input.checked = true
          input.addEventListener('change', () => {
            assignPlugin(pluginName, value)
            if (!value) renderGroupDialog(body, ctl, pluginName)
          })
          const ic = el('span', { class: 'sbg-radio-ic' })
          if (group) fillIconSpan(ic, group.icon, groupIconFallback())
          const row = el('label', { class: 'sbg-radio' }, input, ic, el('span', { class: 'sbg-radio-name', text: group ? group.name : t('noGroup') }))
          if (group) row.append(el('span', { class: 'sbg-radio-count', text: String((group.members || []).length) }))
          return row
        }
        body.append(mkRadio('', null))
        for (const g of groups) body.append(mkRadio(g.id, g))
      }

      if (pluginName) {
        const newName = el('input', { type: 'text', maxlength: '40', placeholder: t('newGroupPlaceholder') })
        const createBtn = el('button', { type: 'button', class: 'sbg-btn sbg-primary', text: t('createJoin') })
        createBtn.addEventListener('click', () => {
          const nm = newName.value.trim()
          if (!nm) { newName.focus(); return }
          createGroup(nm, pluginName)
          if (!pluginName) renderGroupDialog(body, ctl, pluginName)
        })
        newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); createBtn.click() } })
        body.append(el('div', { class: 'sbg-sec-title', text: t('createGroup') }), el('div', { class: 'sbg-newgroup' }, newName, createBtn))
      } else {
        const newName = el('input', { type: 'text', maxlength: '40', placeholder: t('newGroupPlaceholder') })
        const createBtn = el('button', { type: 'button', class: 'sbg-btn sbg-primary', text: t('createGroup') })
        createBtn.addEventListener('click', () => {
          const nm = newName.value.trim()
          if (!nm) { newName.focus(); return }
          createGroup(nm, null)
          renderGroupDialog(body, ctl, null)
        })
        newName.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); createBtn.click() } })
        body.append(el('div', { class: 'sbg-sec-title', text: t('createGroup') }), el('div', { class: 'sbg-newgroup' }, newName, createBtn))
      }

      body.append(el('div', { class: 'sbg-sec-title', text: t('existingGroups') }))
      if (!groups.length) body.append(el('div', { class: 'sbg-empty', text: t('emptyGroups') }))
      for (const g of groups) {
        const iconBtn = el('button', { type: 'button', class: 'sbg-gicon' })
        iconBtn.title = t('changeIcon')
        iconBtn.setAttribute('aria-label', t('changeIcon') + ' · ' + g.name)
        fillIconSpan(iconBtn, g.icon, groupIconFallback())
        iconBtn.addEventListener('click', () => openIconPicker({ kind: 'group', id: g.id }, () => openGroupDialog(pluginName)))
        const nameInput = el('input', { type: 'text', maxlength: '40', value: g.name, 'aria-label': t('groupName') })
        nameInput.addEventListener('change', () => {
          const nm = nameInput.value.trim()
          if (!nm) { nameInput.value = g.name; return }
          saveConfig({ ...config, groups: config.groups.map(x => x.id === g.id ? { ...x, name: nm } : x) })
        })
        const del = el('button', { type: 'button', class: 'sbg-btn', text: t('dissolve') })
        let dissolveArmed = false
        let dissolveTimer = null
        del.addEventListener('click', () => {
          if (!dissolveArmed) {
            dissolveArmed = true
            del.textContent = t('confirmDissolve')
            dissolveTimer = setTimeout(() => { dissolveArmed = false; del.textContent = t('dissolve') }, 3000)
            return
          }
          clearTimeout(dissolveTimer)
          dissolveGroup(g.id)
          renderGroupDialog(body, ctl, pluginName)
        })
        body.append(el('div', { class: 'sbg-grow' }, iconBtn, nameInput, del))
      }
    }

    // ---------- 右键菜单 ----------
    function closeContextMenu(restoreFocus) {
      const el = menuEl
      const ret = menuReturnFocus
      const hadFocus = !!el && el.contains(document.activeElement)
      menuEl = null
      menuReturnFocus = null
      if (el) el.remove()
      if (restoreFocus && hadFocus && ret && ret.isConnected && typeof ret.focus === 'function') {
        ret.focus({ preventScroll: true })
      }
    }

    // 插件菜单与插件组菜单共用同一套菜单项构造（含单选排序项）。
    function makeMenu() {
      const menu = el('div', { class: 'sbg-menu', role: 'menu', 'data-sbg-uibox': '' })
      const add = (label, opts) => {
        opts = opts || {}
        if (typeof opts === 'function') opts = { run: opts }
        const btn = el('button', { type: 'button', class: 'sbg-menu-item', role: opts.radio ? 'menuitemradio' : 'menuitem' })
        if (opts.radio) btn.setAttribute('aria-checked', String(!!opts.checked))
        if (opts.disabled) btn.setAttribute('disabled', '')
        const check = el('span', { class: 'sbg-menu-check' })
        if (opts.checked) check.innerHTML = UI.check
        btn.append(check, el('span', { text: label }))
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation()
          if (opts.disabled) return
          closeContextMenu()
          if (opts.run) opts.run()
        })
        menu.append(btn)
      }
      return { menu, add }
    }

    function addSortMenuItems(add) {
      add(t('sortFixed'), { radio: true, checked: config.sortMode === 'fixed', run: () => setSortMode('fixed') })
      add(t('sortAdded'), { radio: true, checked: config.sortMode === 'added', run: () => setSortMode('added') })
      add(t('sortFreq'), { radio: true, checked: config.sortMode === 'freq', run: () => setSortMode('freq') })
      add(t('sortName'), { radio: true, checked: config.sortMode === 'name', run: () => setSortMode('name') })
    }

    function openGroupMenu(groupId, x, y) {
      const g = config.groups.find(x2 => x2.id === groupId)
      if (!g) return
      closeContextMenu()
      const { menu, add } = makeMenu()
        add(t('editGroup'), { run: () => openIconPicker({ kind: 'group', id: g.id }) })
      menu.append(el('div', { class: 'sbg-menu-sep' }))
      addSortMenuItems(add)
      menu.append(el('div', { class: 'sbg-menu-sep' }))
      add(t('dissolveGroup'), { run: () => dissolveGroup(g.id) })
      placeMenu(menu, x, y)
    }

    function placeMenu(menu, x, y) {
      menuReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      menu.style.left = x + 'px'
      menu.style.top = y + 'px'
      document.body.append(menu)
      const r = menu.getBoundingClientRect()
      if (x + r.width > window.innerWidth - 8) menu.style.left = Math.max(8, window.innerWidth - r.width - 8) + 'px'
      if (y + r.height > window.innerHeight - 8) menu.style.top = Math.max(8, window.innerHeight - r.height - 8) + 'px'
      menuEl = menu
      const first = menu.querySelector('button:not([disabled])')
      if (first) first.focus({ preventScroll: true })
    }

    function openContextMenu(name, x, y) {
      closeContextMenu()
      const live = livePluginOf(name)
      const pin = live ? live.pinBtn : null
      const canMore = !!(pin && !pin.disabled)
      const { menu, add } = makeMenu()
      add(t('moveToMore'), { disabled: !canMore, run: () => { if (pin) pin.click() } })
      add(t('editPlugin'), { run: () => openIconPicker({ kind: 'plugin', name }) })
      menu.append(el('div', { class: 'sbg-menu-sep' }))
      addSortMenuItems(add)
      menu.append(el('div', { class: 'sbg-menu-sep' }))
      add(t('group'), { run: () => openGroupDialog(name) })
      placeMenu(menu, x, y)
    }

    // ---------- 全局监听 / 安装 ----------
    function onDocPointerDown(e) {
      const tgt = e.target instanceof Element ? e.target : null
      if (menuEl && tgt && !menuEl.contains(tgt)) closeContextMenu()
      if (openGroupId && tgt && !tgt.closest('.sbg-group-inline') && !tgt.closest('[data-sbg-groupbtn], [data-sbg-grouprow]')) closeGroupPopover()
    }

    // 宿主的滚动接力在 [data-sidebar-scrollport] 上监听 wheel 并 preventDefault，
    // 会把滚动算到宿主自己的视口/工作区上，插件列表与网格内部滚动器因此收不到原生滚动。
    // 指针落在我们自己可滚动的容器内时不再冒泡到宿主处理器，交给浏览器原生滚动。
    function onDocWheel(e) {
      const tgt = e.target instanceof Element ? e.target : null
      if (tgt && tgt.closest('[data-sbg-plugin-list], nav[data-sbg-grid]')) e.stopPropagation()
    }

    // L3.4/R8：插件 Tab 列表的右键快捷菜单——事件委托挂在文档捕获阶段，
    // 列表重绘 / 切换筛选后无需重复绑定；插件行复用 openContextMenu，
    // 分组入口（含列表内分组行）复用 openGroupMenu，观感与操作同图标网格。
    function onDocContextMenu(e) {
      const tgt = e.target instanceof Element ? e.target : null
      if (!tgt) return
      const box = tgt.closest('[data-sbg-plugin-list]')
      if (!box || box.hidden) return
      const groupEl = tgt.closest('[data-sbg-groupbtn][data-group-id], [data-sbg-grouprow][data-group-id]')
      if (groupEl) {
        const groupId = groupEl.getAttribute('data-group-id')
        if (!groupId) return
        e.preventDefault(); e.stopPropagation()
        closeGroupPopover()
        openGroupMenu(groupId, e.clientX, e.clientY)
        return
      }
      const row = tgt.closest('.sbg-plugin-list-item, [data-sbg-plugin-list-item]')
      if (!row) return
      if (row.hasAttribute('data-sbg-plugin-list-more')) return
      const name = row.getAttribute('data-name') || row.getAttribute('data-sbg-name')
      if (!name) return
      e.preventDefault(); e.stopPropagation()
      closeGroupPopover()
      openContextMenu(name, e.clientX, e.clientY)
    }

    function onDocKeyDown(e) {
      const tgt = e.target instanceof Element ? e.target : null
      if ((e.key === 'Enter' || e.key === ' ') && tgt && !tgt.closest('.sbg-list-drag-handle') && !tgt.closest('input, textarea, button')) {
        const box = tgt.closest('[data-sbg-plugin-list]')
        const row = tgt.closest('.sbg-plugin-list-item, [data-sbg-plugin-list-item], .sbg-plugin-list-group, [data-sbg-grouprow]')
        if (box && !box.hidden && row && box.contains(row)) {
          e.preventDefault()
          row.click()
          return
        }
      }
      if (menuEl && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && tgt && menuEl.contains(tgt)) {
        const items = Array.from(menuEl.querySelectorAll('button:not([disabled])'))
        if (!items.length) return
        const idx = items.indexOf(document.activeElement)
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1
          : e.key === 'ArrowDown' ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length
        e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation()
        items[next].focus()
        return
      }
      if (modalState && e.key === 'Tab') {
        const panel = modalState.backdrop.querySelector('.sbg-modal-panel')
        const items = panel ? Array.from(panel.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'))
          .filter(node => !node.hidden && node.getClientRects().length) : []
        if (!items.length) return
        const first = items[0], last = items[items.length - 1]
        const active = document.activeElement
        if (!panel.contains(active)) { e.preventDefault(); first.focus(); return }
        if (e.shiftKey && (active === first || !items.includes(active))) { e.preventDefault(); last.focus(); return }
        if (!e.shiftKey && (active === last || !items.includes(active))) { e.preventDefault(); first.focus(); return }
        return
      }
      if (e.key !== 'Escape') return
      if (modalState) { e.preventDefault(); closeModal(); return }
      if (menuEl) { e.preventDefault(); closeContextMenu(true); return }
      if (openGroupId) { closeGroupPopover(); return }
    }

    // R15：插件 Tab 单列列表内的分组入口点击——就地切换分组小浮窗（复用同一
    // 列表内的成员区块），不跳转文件夹视图、不新开界面。
    // 文档捕获阶段委托：列表每次重绘 / 筛选后无需重复绑定行节点监听。
    // 2026-12-21：列表中分组行改为「折叠/展开」（默认收起；组图标落在组内首项成员位置）。
    // 原就地浮窗改由列表里的分组行右键菜单「打开分组」或网格分组格点击触发，避免与应用内展开冲突。
    function onDocGroupListClick(e) {
      const tgt = e.target instanceof Element ? e.target : null
      if (!tgt) return
      const box = tgt.closest('[data-sbg-plugin-list]')
      if (!box || box.hidden) return
      if (tgt.closest('.sbg-list-drag-handle')) return
      const entry = tgt.closest('[data-sbg-grouprow][data-group-id]')
      if (!entry || !box.contains(entry)) return
      const id = entry.getAttribute('data-group-id')
      if (!id) return
      e.preventDefault()
      e.stopPropagation()
      e.stopImmediatePropagation()
      if (listDragState) return
      toggleTabGroup(id)
    }

    function toggleTabGroup(id) {
      const g = config.groups.find(x => x.id === id)
      if (!g) return
      if (tabExpandedGroups.has(id)) tabExpandedGroups.delete(id)
      else tabExpandedGroups.add(id)
      const host = document.querySelector('[data-sidebar-scrollport]')
      const nav = host ? host.querySelector('nav') : null
      if (host && nav) renderPluginList(host, nav)
    }

    // L3.3/R7：插件 Tab 单列列表的整行点击——图标、名称与行内空白处共用同一命中区。
    // 列表每次重绘都会重建行节点，因此在文档捕获阶段委托，不依赖行节点上残留的监听；
    // 命中后按名称重新定位宿主 nav 的真实插件按钮，调用它原有的 click 动作（打开 / 激活插件）。
    function pluginLiveButtonOf(name) {
      if (!name) return null
      const usable = (b) => !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true'
      const live = livePluginOf(name)
      const btn = live ? (live.iconBtn || live.cell.querySelector('button')) : null
      return usable(btn) ? btn : null
    }

    function livePluginOf(name) {
      if (!name) return null
      const nav = document.querySelector('[data-sidebar-scrollport] nav')
      if (!nav) return null
      return availablePlugins(nav).find(p => p.name === name) || null
    }

    function onDocPluginListClick(e) {
      const tgt = e.target instanceof Element ? e.target : null
      if (!tgt) return
      const box = tgt.closest('[data-sbg-plugin-list]')
      if (!box || box.hidden) return
      const host = box.closest('[data-sidebar-scrollport]')
      if (!host || host.getAttribute('data-sbg-layout') !== 'tabs') return
      if (host.getAttribute('data-sbg-sidebar-tab') !== 'plugins') return
      const row = tgt.closest('.sbg-plugin-list-item, [data-sbg-plugin-list-item]')
      if (!row || !box.contains(row)) return
      // 行内嵌套的独立按钮 / 菜单等交互控件保持各自原行为；行本身即使实现为按钮也由本委托统一处理。
      const inner = tgt.closest('button, [role="menu"], .sbg-menu')
      if (inner && inner !== row) return
      const name = row.getAttribute('data-name') || row.getAttribute('data-sbg-name') || ''
      // 2026-12-21：如果正在拖拽排序（刚拖完常会触发一次 click），不要打开插件。
      if (listDragState || tgt.closest('.sbg-list-drag-handle') || Date.now() - lastListDragAt < 120) { e.preventDefault(); e.stopPropagation(); return }
      if (row.hasAttribute('data-sbg-plugin-list-more')) {
        // Tab 列表尾部「更多」行：调用宿主侧栏里真实的「更多」按钮（打开宿主的更多菜单）。
        const nav = host.querySelector('nav')
        const moreCell = nav ? classifyCells(nav).find(c => c.kind === 'more') : null
        const target = moreCell ? (moreCell.moreBtn || moreCell.cell.querySelector('button')) : null
        e.preventDefault(); e.stopPropagation()
        if (target) {
          syncNativeMoreProxy(host, host.querySelector('nav'), box, target)
          target.click()
        }
        return
      }
      const liveBtn = pluginLiveButtonOf(name)
      // 整行一律有响应：先拦住原事件，避免冒泡到宿主侧栏触发其它快捷键 / 折叠逻辑，
      // 再显式调用真实插件按钮；调用产生的嵌套 click 目标不在列表内，不会重入本函数。
      e.preventDefault()
      e.stopPropagation()
      if (liveBtn) liveBtn.click()
    }

    // ---------- 2026-12-21：插件 Tab 单列列表的拖动排序（文档级委托，行节点重绘不需要重绑） ----------
    function listDropTargetOf(target) {
      if (!(target instanceof Element)) return null
      const row = target.closest('[data-sbg-plugin-list] > [data-sbg-plugin-list-item], [data-sbg-plugin-list] > [data-sbg-grouprow]')
      return row || null
    }

    function clearListDrop() {
      if (listDropMark) { listDropMark.removeAttribute('data-sbg-list-drop'); listDropMark = null }
      const host = document.querySelector('[data-sidebar-scrollport]')
      if (host) for (const r of host.querySelectorAll('[data-sbg-list-drop], [data-sbg-group-drop]')) {
        r.removeAttribute('data-sbg-list-drop')
        r.removeAttribute('data-sbg-group-drop')
      }
      hideDragHint()
    }

    function clearListDrag() {
      clearListDrop()
      document.querySelectorAll('[data-sbg-dragging]').forEach(el => { if (el.closest('[data-sbg-plugin-list]')) el.removeAttribute('data-sbg-dragging') })
      if (listDragState) listDragState.clearTimer && clearTimeout(listDragState.clearTimer)
    }

    function onDocDragStart(e) {
      if (!(e.target instanceof Element)) return
      const box = e.target.closest('[data-sbg-plugin-list]')
      if (!box || box.hidden) return
      const host = box.closest('[data-sidebar-scrollport]')
      if (!host || host.getAttribute('data-sbg-layout') !== 'tabs' || host.getAttribute('data-sbg-sidebar-tab') !== 'plugins') return
      // 只有右侧拖动柄可以发起排序；点击插件行任何其他位置只负责打开插件。
      const handle = e.target.closest('.sbg-list-drag-handle')
      const row = handle ? handle.closest('[data-sbg-plugin-list] > [data-sbg-plugin-list-item], [data-sbg-plugin-list] > [data-sbg-grouprow]') : null
      if (!handle || !row) return
      let state = null
      if (row.hasAttribute('data-sbg-grouprow')) {
        const gid = row.getAttribute('data-group-id')
        const g = config.groups.find(x => x.id === gid)
        const name = g ? navGroupFirstMember(g) : null
        if (name) state = { kind: 'group', groupId: gid, name }
      } else {
        const name = row.getAttribute('data-name')
        if (name) state = { kind: 'plugin', name }
      }
      if (!state) return
      // 记录拖动起始的 Y 位置，用来区分"拖动"和"点一下"：click 委托看 listDragState 即可，
      // 并在超时/ dragend 后清空。
      listDragState = state
      state.clearTimer = setTimeout(() => { if (listDragState === state) listDragState = null }, 4000)
      row.setAttribute('data-sbg-dragging', '')
      try {
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', state.name)
      } catch { /* 忽略 */ }
    }

    function onDocDragOver(e) {
      if (!listDragState || !(e.target instanceof Element)) return
      const box = e.target.closest('[data-sbg-plugin-list]')
      if (!box || box.hidden) return
      e.preventDefault()
      try { e.dataTransfer.dropEffect = 'move' } catch { /* 忽略 */ }
      const row = listDropTargetOf(e.target)
      if (!row || !box.contains(row)) { clearListDrop(); return }
      if (row.hasAttribute('data-sbg-plugin-list-more')) { clearListDrop(); return }
      if (isSelfGroupRow(listDragState, row)) { clearListDrop(); return }
      const intent = listGroupingIntent(listDragState, row, e)
      if (intent) {
        clearListDrop()
        row.setAttribute('data-sbg-group-drop', intent.kind)
        showDragHint(intent.kind === 'join' ? t('dropJoinGroup') : t('dropCreateGroup'), row)
        return
      }
      if (row.getAttribute('data-sbg-group-drop')) clearListDrop()
      else if (box.querySelector('[data-sbg-group-drop]')) clearListDrop()
      else hideDragHint()
      const rect = row.getBoundingClientRect()
      const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
      if (listDropMark && listDropMark !== row) {
        listDropMark.removeAttribute('data-sbg-list-drop')
        listDropMark = null
      }
      if (listDropMark !== row) {
        listDropMark = row
        row.setAttribute('data-sbg-list-drop', pos)
      } else row.setAttribute('data-sbg-list-drop', pos)
    }

    function onDocDragLeave(e) {
      if (!listDragState) return
      if (!(e.relatedTarget instanceof Node) || !(e.relatedTarget instanceof Element) || !e.relatedTarget.closest('[data-sbg-plugin-list]')) clearListDrop()
    }

    function onDocDrop(e) {
      if (!listDragState) return
      const state = listDragState
      listDragState = null
      lastListDragAt = Date.now()
      if (state.clearTimer) clearTimeout(state.clearTimer)
      e.preventDefault()
      const box = e.target instanceof Element ? e.target.closest('[data-sbg-plugin-list]') : null
      const row = listDropTargetOf(e.target)
      const pos = row ? row.getAttribute('data-sbg-list-drop') : null
      const intent = box && row ? listGroupingIntent(state, row, e) : null
      const selfGroup = box && row ? isSelfGroupRow(state, row) : false
      clearListDrag()
      if (!box || !row) return
      const host = box.closest('[data-sidebar-scrollport]')
      const nav = host ? host.querySelector('nav') : null
      if (!nav) return
      // 同一次 drop 可能同时被三条链路处理（文档捕获的 onDocDrop、nav 冒泡的 NAV_EVENTS.drop、
      // 以及 Playwright dragTo 触发的合成事件）；用事件对象去重，保证一次拖动只落一次配置。
      if (e.__sbgListHandled) return
      if (intent) {
        e.__sbgListHandled = true
        applyGroupingIntent(state.name, intent)
        return
      }
      if (selfGroup || !pos) return
      const order = effectiveOrder(officialNamesFromDom(nav))
      const navDropHandled = !!(e.target instanceof Element && e.target.closest('[data-sbg-plugin-list]'))
      // 2026-12-21：行级委托先落配置并打标；nav 冒泡层（NAV_EVENTS.drop）若也是列表内目标就跳过，
      // 避免把已经按一次移动算好的 fixedOrder 再算一次（会把被拖行算回原位）。
      if (state.kind === 'group') {
        // 分组拖动：组作为一个连续块，移到目标行代表成员之前/之后。
        let targetName = null
        if (row.hasAttribute('data-sbg-grouprow')) {
          const tg = config.groups.find(x => x.id === row.getAttribute('data-group-id'))
          targetName = tg ? groupFirstMember(order, tg) : null
        } else targetName = row.getAttribute('data-name')
        if (targetName && tg_isSelfGroup(state.groupId, targetName)) return
        if (targetName) { e.__sbgListHandled = true; commitGroupMove(state.groupId, targetName, pos) }
        return
      }
      let targetName = null
      if (row.hasAttribute('data-sbg-grouprow')) {
        const tg = config.groups.find(x => x.id === row.getAttribute('data-group-id'))
        targetName = tg ? groupFirstMember(order, tg) : null
      } else targetName = row.getAttribute('data-name')
      if (!targetName || targetName === state.name) return
      e.__sbgListHandled = true
      commitMove(state.name, targetName, pos)
    }

    function tg_isSelfGroup(groupId, targetName) {
      const g = config.groups.find(x => x.id === groupId)
      return !!g && (g.members || []).includes(targetName)
    }

    function onDocDragEnd() {
      listDragState = null
      lastListDragAt = Date.now()
      clearListDrag()
    }

    function install() {
      // R15：列表分组入口点击委托只注册一次（同一函数重复 add 自动忽略），卸载时移除。
      document.addEventListener('click', onDocGroupListClick, true)
      // L3.3/R7：整行点击委托只注册一次（文档捕获阶段），插件列表重绘无需重复绑定。
      document.addEventListener('click', onDocPluginListClick, true)
      decorate()
      if (observer) observer.disconnect()
      observer = new MutationObserver(() => {
        if (decorating) return
        if (rafId !== null) return
        rafId = requestAnimationFrame(() => { rafId = null; decorate() })
      })
      observer.observe(document.body, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['hidden', 'disabled', 'aria-disabled', 'aria-hidden', 'aria-label', 'title', 'data-disabled', 'data-enabled'],
      })
      if (typeof ResizeObserver !== 'undefined') {
        if (!resizeObserver) resizeObserver = new ResizeObserver(() => scheduleDecorate())
        resizeObserver.disconnect()
        const host = document.querySelector('[data-sidebar-scrollport]')
        if (host) { resizeObserver.observe(host); observedHost = host }
      }
      if (resizeHandler) window.removeEventListener('resize', resizeHandler)
      resizeHandler = () => scheduleDecorate()
      window.addEventListener('resize', resizeHandler)
      window.addEventListener('scroll', resizeHandler, true)
      const onChange = (e) => { if (e?.detail) config = normalizeConfig(e.detail); scheduleDecorate() }
      window.addEventListener(EVENT, onChange)
      // R10：宿主切换语言时只更新文案；不调用 saveConfig、不改 fixedOrder/iconOverrides。
      let localeObserver = null
      if (typeof MutationObserver !== 'undefined' && document.documentElement) {
        localeObserver = new MutationObserver(() => {
          if (currentLocale() !== cachedLocale) {
            refreshI18n()
            scheduleDecorate()
          }
        })
        localeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] })
      }
      docListeners = { onChange, localeObserver }
      document.addEventListener('pointerdown', onDocPointerDown, true)
      document.addEventListener('contextmenu', onDocContextMenu, true)
      document.addEventListener('keydown', onDocKeyDown, true)
      // 2026-12-21：插件 Tab 单列列表拖动排序（文档捕获阶段委托，重绘不丢监听）。
      document.addEventListener('dragstart', onDocDragStart, true)
      document.addEventListener('dragover', onDocDragOver, true)
      document.addEventListener('dragleave', onDocDragLeave, true)
      document.addEventListener('drop', onDocDrop, true)
      document.addEventListener('dragend', onDocDragEnd, true)
      document.addEventListener('wheel', onDocWheel, { capture: true, passive: true })
      return () => {
        observer?.disconnect()
        observer = null
        resizeObserver?.disconnect()
        observedHost = null
        if (clickThrottleTimer !== null) { clearTimeout(clickThrottleTimer); clickThrottleTimer = null }
        document.removeEventListener('click', onDocGroupListClick, true)
        document.removeEventListener('click', onDocPluginListClick, true)
        if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null }
        if (resizeHandler) window.removeEventListener('resize', resizeHandler)
        if (resizeHandler) window.removeEventListener('scroll', resizeHandler, true)
        window.removeEventListener(EVENT, onChange)
        localeObserver?.disconnect()
        document.removeEventListener('pointerdown', onDocPointerDown, true)
        document.removeEventListener('contextmenu', onDocContextMenu, true)
        document.removeEventListener('keydown', onDocKeyDown, true)
        document.removeEventListener('dragstart', onDocDragStart, true)
        document.removeEventListener('dragover', onDocDragOver, true)
        document.removeEventListener('dragleave', onDocDragLeave, true)
        document.removeEventListener('drop', onDocDrop, true)
        document.removeEventListener('dragend', onDocDragEnd, true)
        document.removeEventListener('wheel', onDocWheel, true)
        clearListDrag()
        listDragState = null
        if (boundNav) { for (const [type, fn] of Object.entries(NAV_EVENTS)) boundNav.removeEventListener(type, fn) }
        boundNav = null
        document.getElementById(STYLE_ID)?.remove()
        document.getElementById(MODAL_STYLE_ID)?.remove()
        // P2-6：卸载/停用清理注入节点与宿主属性，避免版本替换或禁用再启用时残留脏状态。
        for (const host of document.querySelectorAll('[data-sidebar-scrollport]')) {
          for (const sel of ['.sbg-sidebar-tabs', '[data-sbg-tools]', '[data-sbg-divider]', '[data-sbg-groups]', '[data-sbg-plugin-list]']) {
            for (const node of host.querySelectorAll(':scope > ' + sel)) node.remove()
          }
          for (const a of ['data-sbg-layout', 'data-sbg-sidebar-tab', 'data-sbg-collapsed', 'data-sbg-plugin-list']) host.removeAttribute(a)
          const nav = host.querySelector('nav')
          if (nav) {
            // 分组容器与托盘挂在 nav 里（不在 host 直下），必须单独清掉，否则重装/停用后残留分组格。
            for (const node of nav.querySelectorAll(':scope > [data-sbg-groups], :scope > .sbg-group-inline')) node.remove()
            clearNativeMoreProxy(nav)
            clearMarks(nav)
          }
        }
        closeContextMenu()
        closeGroupPopover()
        closeModal()
        if (dragHintEl) { dragHintEl.remove(); dragHintEl = null }
        dragState = null
        lastGridDragAt = 0
        lastListDragAt = 0
      }
    }

    let rafId = null
    let decorating = false
    function scheduleDecorate() {
      if (rafId !== null) return
      rafId = requestAnimationFrame(() => { rafId = null; decorate() })
    }

    // ---------- 设置页 React 入口（可选，仅真实宿主提供 slots 时） ----------
    function SettingsTab() {
      const ref = useRef(null)
      useEffect(() => {
        if (ref.current) buildSettingsPanel(ref.current)
      }, [])
      return h('div', { ref, style: { padding: '4px 0' } })
    }

    // ---------- 插件入口 ----------
    function apply(ctx) {
      if (typeof ctx?.effect === 'function') ctx.effect(install, 'sidebar-grid: icon grid layout')
      else install()
      if (ctx?.slots) {
        ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
          name: 'settings.plugins.tab', id: 'sidebar-launchpad', order: 100, label: () => t('sidebarGrid'),
        }, SettingsTab))
      }
    }

    return {
      isPlugin: true,
      inject: ['slots'],
      apply,
      // 供本地回归验证与诊断读取当前生效配置（不引入任何新存储键或网络能力）。
      getConfig: () => config,
    }
  },
})
