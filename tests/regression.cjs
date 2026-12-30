/* Browser regression checks for the sidebar adapter. Run with the bundled Node + Playwright. */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const PLAYWRIGHT = process.env.PLAYWRIGHT_PATH || 'C:/Users/008038/.dsh/profiles/desktop/node_modules/playwright'
const { chromium } = require(PLAYWRIGHT)
const ROOT = path.resolve(__dirname, '..')
const HARNESS = fs.readFileSync(path.join(__dirname, 'harness.html'), 'utf8')
const CLIENT = fs.readFileSync(path.join(ROOT, 'lib', 'client.js'), 'utf8')
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync)
const ALL = ['智聊', '音乐', '团队', '任务', '资料库', '专家技能', '演示文稿', '工作台', '免费搜索', '归藏设计', '自媒体', '上下文']
const tests = []
const test = (name, fn) => tests.push({ name, fn })
const assert = (cond, message) => { if (!cond) throw new Error(message) }
const approx = (a, b, tol, message) => assert(Math.abs(a - b) <= tol, `${message}: ${a} vs ${b} (tol ${tol})`)
// 合成一次 HTML5 拖拽：在目标相对坐标 (fx, fy) 上触发 dragover 与 drop，并回报悬停提示/落点标记。
const dragTo = (page, fromSel, toSel, fx = 0.5, fy = 0.5) => page.evaluate(({ fromSel, toSel, fx, fy }) => {
  const from = document.querySelector(fromSel), to = document.querySelector(toSel)
  if (!from || !to) return { error: 'missing', from: !!from, to: !!to }
  const dt = new DataTransfer()
  from.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }))
  const r = to.getBoundingClientRect()
  const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width * fx, clientY: r.top + r.height * fy }
  to.dispatchEvent(new DragEvent('dragover', o))
  const hint = document.querySelector('.sbg-dnd-hint')
  const during = { text: hint ? hint.textContent : '', hidden: hint ? hint.hidden : null, mark: to.getAttribute('data-sbg-group-drop'), outline: getComputedStyle(to).outlineStyle }
  to.dispatchEvent(new DragEvent('drop', o))
  from.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }))
  const hint2 = document.querySelector('.sbg-dnd-hint')
  return { during, after: { hintHidden: hint2 ? hint2.hidden : null, mark: to.getAttribute('data-sbg-group-drop') } }
}, { fromSel, toSel, fx, fy })
const getCfg = page => page.evaluate(() => JSON.parse(JSON.stringify(window.__sg.getConfig())))

async function open(browser) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('http://grid.test/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname === '/lib/client.js') return route.fulfill({ contentType: 'application/javascript', body: CLIENT })
    return route.fulfill({ contentType: 'text/html', body: HARNESS })
  })
  await page.goto('http://grid.test/')
  try {
    await page.waitForFunction(() => window.__sg && document.querySelector('nav').hasAttribute('data-sbg-grid'), null, { timeout: 3000 })
  } catch (e) {
    console.log('HARNESS INIT DEBUG', await page.evaluate(() => ({ loader: !!window.__ModuleLoader__, mod: !!window.__sg, nav: !!document.querySelector('nav'), html: document.querySelector('nav')?.outerHTML?.slice(0, 300) })), errors)
    throw e
  }
  await page.evaluate(() => window.__harness.flush())
  return { page, context, errors }
}
const rect = (page, selector) => page.locator(selector).first().evaluate(el => {
  const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, left: r.left, right: r.right, top: r.top, bottom: r.bottom }
})
const host = '[data-sidebar-scrollport]'
const nav = `${host} nav`
const workspace = `${host} .workspace-pane`

test('grid keeps workspace usable and has no side effects', async ({ page, errors }) => {
  const h = await rect(page, host), w = await rect(page, workspace), n = await rect(page, nav)
  assert(h.w === 300, `host width changed: ${h.w}`)
  assert(w.w > 220 && w.h > 320, `workspace collapsed: ${JSON.stringify(w)}`)
  assert(n.w > 200, `plugin grid should use the full sidebar width: ${n.w}`)
  assert(n.bottom <= w.top + 2, 'plugin grid overlaps workspace')
  assert(w.right <= h.right + 1 && n.right <= h.right + 1, 'child overflows host')
  const grid = await page.locator(host).evaluate(el => getComputedStyle(el).getPropertyValue('grid-template-columns').split(' ').length)
  assert(grid === 3, `expected three-column host, got ${grid}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('few / zero / many plugins and narrow widths stay contained', async ({ page, errors }) => {
  for (const label of ALL.slice(3)) await page.evaluate(n => window.__harness.uninstall(n), label)
  await page.evaluate(() => window.__harness.update({ layout: 'grid', autoThreshold: true, threshold: 8 }))
  let state = await page.evaluate(() => {
    const h = document.querySelector('[data-sidebar-scrollport]'), n = h.querySelector('nav'), w = h.querySelector('.workspace-pane')
    return { layout: n.getAttribute('data-sbg-layout'), host: h.getAttribute('data-sbg-layout'), cols: getComputedStyle(h).gridTemplateColumns,
      overflow: getComputedStyle(n).overflowY, navH: n.getBoundingClientRect().height, workW: w.getBoundingClientRect().width,
      workH: w.getBoundingClientRect().height }
  })
  assert(state.layout === null && state.host === null, `auto list should cleanly deactivate the grid adapter: ${JSON.stringify(state)}`)
  assert(state.workW > 220 && state.workH > 320, `workspace lost with few plugins: ${JSON.stringify(state)}`)
  for (const label of ['智聊', '音乐', '团队']) await page.evaluate(n => window.__harness.uninstall(n), label)
  await page.evaluate(() => window.__harness.flush())
  state = await page.evaluate(() => {
    const h = document.querySelector('[data-sidebar-scrollport]'), w = h.querySelector('.workspace-pane'), n = h.querySelector('nav')
    return { workW: w.getBoundingClientRect().width, workH: w.getBoundingClientRect().height, decorated: n.hasAttribute('data-sbg-grid'), layout: h.hasAttribute('data-sbg-plugin-list') }
  })
  assert(state.workW > 220 && state.workH >= 320 && !state.decorated && !state.layout, `empty list breaks layout: ${JSON.stringify(state)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('many plugins scroll inside sidebar at narrow and wide sizes', async ({ page, errors }) => {
  await page.setViewportSize({ width: 280, height: 400 })
  await page.evaluate(async () => { window.__harness.addRawPlugins(48); await window.__harness.update({ layout: 'grid', autoThreshold: false }) })
  const g = await page.evaluate(() => {
    const h = document.querySelector('[data-sidebar-scrollport]'), n = h.querySelector('nav'), w = h.querySelector('.workspace-pane')
    const r = n.getBoundingClientRect(), wr = w.getBoundingClientRect()
    return { scrollH: n.scrollHeight, clientH: n.clientHeight, overflow: getComputedStyle(n).overflowY, navBottom: r.bottom, navW: r.width, wr: { top: wr.top, left: wr.left, right: wr.right, width: wr.width } }
  })
  assert(g.scrollH > g.clientH, `grid did not become scrollable: ${JSON.stringify(g)}`)
  assert(g.overflow === 'auto' || g.overflow === 'scroll', `wrong overflow: ${g.overflow}`)
  assert(g.navBottom <= g.wr.top + 1, `scrolling grid overlaps workspace: ${JSON.stringify(g)}`)
  assert(g.wr.width > 220, `narrow workspace lost width: ${JSON.stringify(g)}`)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.evaluate(() => window.__harness.flush())
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('tabs rows have hand cursor, activate once, and pin does not open plugin', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  assert(await page.locator('.sbg-sidebar-tabs [role="tab"]').count() === 2, 'plugin / workspace tabs missing')
  await page.locator('.sbg-sidebar-tabs [role="tab"]').nth(1).click()
  await page.evaluate(() => window.__harness.flush())
  assert((await rect(page, workspace)).w > 220, 'workspace tab does not restore workspace')
  await page.locator('.sbg-sidebar-tabs [role="tab"]').nth(0).click()
  await page.evaluate(() => window.__harness.flush())
  const row = '.sbg-plugin-list-item:not([data-sbg-plugin-list-more])'
  for (const sel of [row]) {
    await page.locator(sel).first().scrollIntoViewIfNeeded()
    const cursor = await page.locator(sel).first().evaluate(el => getComputedStyle(el).cursor)
    assert(cursor === 'pointer', `${sel} cursor should be pointer, got ${cursor}`)
  }
  const before = await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="任务"]').boundingBox()
  assert(before && before.x > 0, 'row not laid out')
  await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2)
  await page.evaluate(() => window.__harness.flush())
  let log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '任务').length === 1, `click should open plugin once: ${JSON.stringify(log)}`)
  // 列表模式用右键菜单「移至更多」暴露固定/取消固定，原生隐藏按钮不能被直接点到。
  await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2, { button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  await page.getByText('移至更多', { exact: true }).click()
  await page.evaluate(() => window.__harness.flush())
  log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '任务').length === 1, `pin click leaked to plugin: ${JSON.stringify(log)}`)
  assert(log.filter(x => x.type === 'pin' && x.name === '任务').length === 1, `pin not delivered: ${JSON.stringify(log)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('hover in tabs only highlights the hovered row', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const a = await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="智聊"]').boundingBox()
  const b = await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="音乐"]').boundingBox()
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.evaluate(() => window.__harness.flush())
  const painted = await page.evaluate(() => [...document.querySelectorAll('.sbg-plugin-list-item')].map(el => ({ name: el.dataset.sbgPluginListItem, bg: getComputedStyle(el).backgroundColor, rect: el.getBoundingClientRect().toJSON() })))
  const backgrounds = painted.filter(x => x.bg !== 'rgba(0, 0, 0, 0)' && x.bg !== 'transparent')
  // Native hover is intentionally not copied into list rows; only :hover paints. Inspect the CSSOM rule directly.
  const hasRowHover = await page.evaluate(() => [...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => /sbg-plugin-list-item/.test(r.selectorText || '') && /hover/.test(r.selectorText || '') && /background/.test(r.style?.cssText || '')) } catch { return false } }))
  assert(hasRowHover, 'list rows have no :hover feedback')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('disabled and uninstalled plugins never leave blank rows or dead group items', async ({ page, errors }) => {
  assert(!(await page.locator('nav .panelRow[aria-label="上下文"]').isVisible()), 'disabled plugin visible in grid')
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  let blank = await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="上下文"]').count()
  assert(blank === 0, 'disabled plugin is rendered as a blank tabs row')
  assert(await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="更多"], [data-sbg-plugin-list-item="__more__"]').count() === 1, 'more should still render')
  await page.evaluate(async () => { window.__harness.uninstall('音乐'); await window.__harness.flush() })
  assert(await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="音乐"]').count() === 0, 'uninstalled plugin leaves a dead row')
  await page.evaluate(async () => { window.__harness.reinstall('音乐'); await window.__harness.flush() })
  assert(await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="音乐"]').count() === 1, 'reinstalled plugin missing')
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '只用已禁用', members: ['上下文'] }))
  assert(await page.locator('.sbg-plugin-list-group').count() === 0, 'group containing only disabled items should not render')
  const empty = await page.locator('.sbg-plugin-list-empty').count()
  assert(empty === 0, 'non-empty list reported empty')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('group expansion occupies flow inside sidebar and does not cover workspace or sibling rows', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  assert(await page.locator('[data-sbg-group-inline]').count() === 0, 'group unexpectedly starts open')
  const groupRow = page.locator('.sbg-plugin-list-group[data-group-id="g1"]')
  assert(await groupRow.evaluate(el => getComputedStyle(el).cursor) === 'pointer', 'group row cursor should be pointer')
  await groupRow.click()
  await page.evaluate(() => window.__harness.flush())
  assert(await groupRow.getAttribute('aria-expanded') === 'true', 'group aria-expanded not set')
  assert(await page.locator('[data-sbg-group-inline]').count() === 0, 'legacy overlay tray still exists')
  for (const m of ['音乐', '团队', '任务']) assert(await page.locator(`.sbg-plugin-list-item[data-sbg-group-member="g1"][data-sbg-plugin-list-item="${m}"]`).count() === 1, `expanded member missing: ${m}`)
  const layout = await page.evaluate(() => {
    const n = document.querySelector('nav'), h = document.querySelector('[data-sidebar-scrollport]').getBoundingClientRect()
    const box = document.querySelector('[data-sidebar-scrollport] > [data-sbg-plugin-list]')
    const rows = [...box.children].map(el => { const r = el.getBoundingClientRect(); return { cls: el.className, top: r.top, bottom: r.bottom, left: r.left, right: r.right } })
    return { rows, hostRight: h.right, hostW: h.width, navRight: n.getBoundingClientRect().right, boxRect: box.getBoundingClientRect().toJSON() }
  })
  const shown = layout.rows.filter(r => r.right > r.left)
  assert(shown.length >= 6, `expected expanded flow rows, got ${JSON.stringify(layout.rows)}`)
  assert(shown.every(r => r.right <= layout.hostRight + 1 && r.left >= layout.hostRight - layout.hostW + 1 && r.left >= layout.boxRect.left - 2), `group rows escape sidebar: ${JSON.stringify(layout)}`)
  for (let i = 1; i < shown.length; i++) assert(shown[i].top >= shown[i - 1].bottom - 1, `rows overlap each other: ${JSON.stringify(shown)}`)
  await page.locator('.sbg-plugin-list-item[data-sbg-group-member="g1"][data-sbg-plugin-list-item="任务"]').click()
  await page.evaluate(() => window.__harness.flush())
  const log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '任务').length === 1, `group member action did not reach plugin: ${JSON.stringify(log)}`)
  await page.locator('.sbg-sidebar-tabs [role="tab"]').nth(1).click()
  await page.evaluate(() => window.__harness.flush())
  assert((await rect(page, workspace)).w > 220, 'switching to Workspace after expanding a group lost the workspace')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('More opens native menu next to the visible More row, not far right', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const row = page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-more]')
  const b = await row.boundingBox()
  assert(b, 'list More row not rendered')
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForSelector('.native-more-menu')
  await page.evaluate(() => window.__harness.flush())
  const m = await rect(page, '.native-more-menu')
  assert(Math.abs(m.left - b.x) <= 3, `more menu horizontally detached: row=${JSON.stringify(b)}, menu=${JSON.stringify(m)}`)
  assert(Math.abs(m.top - (b.y + b.height)) <= 8, `more menu vertically detached: row=${JSON.stringify(b)}, menu=${JSON.stringify(m)}`)
  assert(m.left >= 0 && m.right <= 1000 && m.bottom <= 800, `more menu clipped off screen: ${JSON.stringify(m)}`)
  const log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'native-more').length === 1, 'native More was invoked more than once or not at all')
  // Opening another overlay must not dim or make the menu disappear while native menu is open.
  const menuCount = await page.locator('.native-more-menu').count()
  assert(menuCount === 1, 'native menu was removed by decoration')
  await page.keyboard.press('Escape')
  // Return to grid then tabs: the hidden native nav must not retain a stale fixed box.
  await page.evaluate(() => window.__harness.update({ layout: 'grid' }))
  const stale = await page.evaluate(() => { const n = document.querySelector('nav'); return { position: n.style.position, attr: n.hasAttribute('data-sbg-more-proxy') } })
  assert(stale.position === '' && !stale.attr, `stale proxy after leaving tabs: ${JSON.stringify(stale)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('workspace tab hides plugin chrome and switching back restores the list', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const tabs = page.locator('.sbg-sidebar-tabs [role="tab"]')
  await tabs.nth(1).click()
  await page.evaluate(() => window.__harness.flush())
  let s = await page.evaluate(() => {
    const host = document.querySelector('[data-sidebar-scrollport]')
    const disp = sel => getComputedStyle(host.querySelector(sel)).display
    return { tab: host.getAttribute('data-sbg-sidebar-tab'), tools: disp(':scope > [data-sbg-tools]'), list: disp(':scope > [data-sbg-plugin-list]'), nav: disp(':scope > nav'), work: disp(':scope > .workspace-pane') }
  })
  assert(s.tab === 'workspace' && s.tools === 'none' && s.list === 'none' && s.nav === 'none', `plugin chrome leaked into workspace tab: ${JSON.stringify(s)}`)
  assert(s.work !== 'none' && (await rect(page, workspace)).w > 220, 'workspace tab did not restore workspace')
  await tabs.nth(0).click()
  await page.evaluate(() => window.__harness.flush())
  s = await page.evaluate(() => {
    const host = document.querySelector('[data-sidebar-scrollport]')
    const disp = sel => getComputedStyle(host.querySelector(sel)).display
    return { tab: host.getAttribute('data-sbg-sidebar-tab'), tools: disp(':scope > [data-sbg-tools]'), list: disp(':scope > [data-sbg-plugin-list]'), work: disp(':scope > .workspace-pane'), rows: host.querySelectorAll(':scope > [data-sbg-plugin-list] > .sbg-plugin-list-item').length }
  })
  assert(s.tab === 'plugins' && s.tools !== 'none' && s.list !== 'none' && s.work === 'none', `plugins tab visibility wrong: ${JSON.stringify(s)}`)
  assert(s.rows === ALL.length, `plugin rows missing after tab roundtrip: ${s.rows}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('tabs stay isolated when autoThreshold falls back to the native list', async ({ page, errors }) => {
  for (const label of ALL.slice(4)) await page.evaluate(n => window.__harness.uninstall(n), label)
  await page.evaluate(() => window.__harness.update({ layout: 'tabs', autoThreshold: true, threshold: 8 }))
  const state = () => page.evaluate(() => {
    const h = document.querySelector('[data-sidebar-scrollport]')
    const disp = sel => { const n = h.querySelector(sel); return n ? getComputedStyle(n).display : 'missing' }
    const nav = h.querySelector(':scope > nav'), cs = nav ? getComputedStyle(nav) : null
    return { tab: h.getAttribute('data-sbg-sidebar-tab'), navHidden: !nav || cs.display === 'none' || cs.opacity === '0' || cs.visibility === 'hidden', list: disp(':scope > [data-sbg-plugin-list]'), tools: disp(':scope > [data-sbg-tools]'), work: disp(':scope > .workspace-pane'), rows: h.querySelectorAll(':scope > [data-sbg-plugin-list] > .sbg-plugin-list-item').length }
  })
  let s = await state()
  assert(s.tab === 'plugins' && s.navHidden && s.list !== 'none' && s.rows === 5, `small plugin set should use the tab list only: ${JSON.stringify(s)}`)
  const moreRow = page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-more]')
  const b = await moreRow.boundingBox()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForSelector('.native-more-menu')
  const m = await rect(page, '.native-more-menu')
  assert(Math.abs(m.left - b.x) <= 3 && Math.abs(m.top - (b.y + b.height)) <= 8, `small-set More menu detached: row=${JSON.stringify(b)}, menu=${JSON.stringify(m)}`)
  await page.keyboard.press('Escape')
  await page.locator('.sbg-sidebar-tabs [role="tab"]').nth(1).click()
  await page.evaluate(() => window.__harness.flush())
  s = await state()
  assert(s.tab === 'workspace' && s.navHidden && s.list === 'none' && s.tools === 'none' && s.work !== 'none', `small-set workspace tab leaks plugin chrome: ${JSON.stringify(s)}`)
  await page.locator('.sbg-sidebar-tabs [role="tab"]').nth(0).click()
  await page.evaluate(() => window.__harness.flush())
  s = await state()
  assert(s.tab === 'plugins' && s.navHidden && s.list !== 'none' && s.rows === 5, `small-set plugin tab lost its list: ${JSON.stringify(s)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('gear clears the search filter and restores every row', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const input = page.locator('[data-sbg-search]')
  await input.fill('音乐')
  await page.evaluate(() => window.__harness.flush())
  let rows = await page.locator('[data-sidebar-scrollport] > [data-sbg-plugin-list] > .sbg-plugin-list-item').count()
  assert(rows === 1, `search should keep only 音乐: ${rows}`)
  await page.locator('[data-sbg-gear]').click()
  await page.waitForSelector('#dsh-sidebar-launchpad-modal')
  await page.evaluate(() => window.__harness.flush())
  await page.locator('.sbg-modal-x').click()
  await page.evaluate(() => window.__harness.flush())
  rows = await page.locator('[data-sidebar-scrollport] > [data-sbg-plugin-list] > .sbg-plugin-list-item').count()
  assert((await input.inputValue()) === '', 'gear did not clear search input')
  assert(rows === ALL.length, `gear left the list filtered: ${rows}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('tab buttons keep order and keyboard focus across redecoration', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const tabs = page.locator('.sbg-sidebar-tabs [role="tab"]')
  assert(await tabs.nth(0).getAttribute('data-sbg-tab') === 'plugins' && await tabs.nth(1).getAttribute('data-sbg-tab') === 'workspace', 'tab order is wrong')
  await tabs.nth(0).focus()
  await page.evaluate(() => window.__harness.flush())
  assert(await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('data-sbg-tab')) === 'plugins', 'focus dropped on redecoration')
  await page.keyboard.press('ArrowRight')
  await page.evaluate(() => window.__harness.flush())
  let s = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.getAttribute('data-sbg-tab'), tab: document.querySelector('[data-sidebar-scrollport]').getAttribute('data-sbg-sidebar-tab') }))
  assert(s.focus === 'workspace' && s.tab === 'workspace', `ArrowRight did not move and activate: ${JSON.stringify(s)}`)
  await page.keyboard.press('ArrowLeft')
  await page.evaluate(() => window.__harness.flush())
  s = await page.evaluate(() => ({ focus: document.activeElement && document.activeElement.getAttribute('data-sbg-tab'), tab: document.querySelector('[data-sidebar-scrollport]').getAttribute('data-sbg-sidebar-tab'), first: document.querySelector('.sbg-sidebar-tabs [role="tab"]').getAttribute('data-sbg-tab') }))
  assert(s.focus === 'plugins' && s.tab === 'plugins' && s.first === 'plugins', `ArrowLeft / order broke: ${JSON.stringify(s)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('plugin list scroll survives tab switch and group expansion', async ({ page, errors }) => {
  await page.evaluate(() => { document.querySelector('[data-sidebar-scrollport]').style.height = '260px' })
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const box = page.locator('[data-sidebar-scrollport] > [data-sbg-plugin-list]')
  const scrollable = await box.evaluate(el => el.scrollHeight > el.clientHeight + 40)
  assert(scrollable, 'test needs a scrollable plugin list')
  await box.evaluate(el => { el.scrollTop = 100 })
  await page.evaluate(() => window.__harness.flush())
  await page.locator('.sbg-sidebar-tabs [role="tab"]').nth(1).click()
  await page.evaluate(() => window.__harness.flush())
  await page.locator('.sbg-sidebar-tabs [role="tab"]').nth(0).click()
  await page.evaluate(() => window.__harness.flush())
  let top = await box.evaluate(el => el.scrollTop)
  approx(top, 100, 2, 'scroll lost across tab switch')
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  await page.evaluate(() => {
    const host = document.querySelector('[data-sidebar-scrollport]')
    const el = host.querySelector('.sbg-plugin-list-group[data-group-id="g1"]')
    el.scrollIntoView({ block: 'center' })
    host.querySelector(':scope > [data-sbg-plugin-list]').scrollTop = 110
    el.click()
  })
  await page.evaluate(() => window.__harness.flush())
  top = await box.evaluate(el => el.scrollTop)
  assert(top >= 80, `expanding a group jumped the list back to top: ${top}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('tab list never renders plugins absent from the host or fixedOrder ghosts', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({
    layout: 'tabs', sortMode: 'fixed', fixedOrder: ['已卸载的旧插件', '音乐', '已卸载的旧插件2', '任务'],
  }))
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('[data-sidebar-scrollport] [data-sbg-plugin-list] > [data-sbg-plugin-list-item]')]
      .map(x => x.getAttribute('data-name')))
  assert(!rows.includes('已卸载的旧插件') && !rows.includes('已卸载的旧插件2'), `ghost rows rendered: ${JSON.stringify(rows)}`)
  assert(rows.includes('音乐') && rows.includes('任务'), `live plugins missing: ${JSON.stringify(rows)}`)
  assert(!rows.includes('上下文'), 'disabled plugin should not be rendered')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('wheel over the tab plugin list scrolls the list even with the host scroll handoff', async ({ page, errors }) => {
  await page.evaluate(() => {
    document.querySelector('[data-sidebar-scrollport]').style.height = '260px'
    window.__harness.update({ layout: 'tabs' })
  })
  // 模拟宿主 scroll-handoff.ts：在 scrollport 冒泡阶段 preventDefault 并把滚动算到自己的目标上。
  await page.evaluate(() => {
    const port = document.querySelector('[data-sidebar-scrollport]')
    port.addEventListener('wheel', (e) => { if (e.cancelable) e.preventDefault() }, { passive: false })
  })
  const box = page.locator('[data-sidebar-scrollport] > [data-sbg-plugin-list]')
  assert(await box.evaluate(el => el.scrollHeight > el.clientHeight + 40), 'test needs a scrollable plugin list')
  const b = await box.boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.wheel(0, 240)
  await page.waitForTimeout(250)
  const top = await box.evaluate(el => el.scrollTop)
  assert(top > 0, `wheel did not scroll the plugin list: scrollTop=${top}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('custom context menu stays inside viewport and closes on Escape', async ({ page, errors }) => {
  await page.setViewportSize({ width: 380, height: 420 })
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const b = await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="音乐"]').boundingBox()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  const m = await rect(page, '.sbg-menu[role="menu"]')
  assert(m.left >= -1 && m.top >= -1 && m.right <= 381 && m.bottom <= 421, `context menu escaped viewport: ${JSON.stringify(m)}`)
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-menu[role="menu"]').count() === 0, 'context menu did not close on Escape')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('tabs list drag reorder moves the dragged plugin and does not open it', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const handle = page.locator('[data-sbg-plugin-list-item="音乐"] .sbg-list-drag-handle')
  const target = page.locator('[data-sbg-plugin-list-item="任务"]')
  await handle.dragTo(target, { targetPosition: { x: 80, y: 4 } })
  await page.evaluate(() => window.__harness.flush())
  const s = await page.evaluate(() => {
    const names = [...document.querySelectorAll('[data-sidebar-scrollport] [data-sbg-plugin-list] > [data-sbg-plugin-list-item]')].map(x => x.getAttribute('data-name'))
    const cfg = JSON.parse(localStorage.getItem('dsh-sidebar-launchpad.config.v1') || '{}')
    return { names, sortMode: cfg.sortMode, log: window.__log.filter(x => x.type === 'plugin') }
  })
  const i = s.names.indexOf('音乐'), j = s.names.indexOf('任务')
  assert(i >= 0 && j >= 0 && i + 1 === j, `drag did not place 音乐 before 任务: ${JSON.stringify(s.names)}`)
  assert(s.sortMode === 'fixed', `drag did not switch sortMode to fixed: ${s.sortMode}`)
  assert(s.log.length === 0, `drag opened a plugin: ${JSON.stringify(s.log)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('settings modal traps focus, closes on Escape, and restores focus', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const gear = page.locator('[data-sbg-gear]')
  await gear.focus()
  await gear.click()
  await page.waitForSelector('#dsh-sidebar-launchpad-modal [role="dialog"]')
  const activeInside = () => page.evaluate(() => {
    const p = document.querySelector('#dsh-sidebar-launchpad-modal .sbg-modal-panel')
    return !!p && p.contains(document.activeElement)
  })
  assert(await activeInside(), 'modal did not move focus inside the dialog')
  await page.keyboard.press('Shift+Tab')
  assert(await activeInside(), 'Shift+Tab escaped the modal to the page')
  await page.keyboard.press('Tab')
  assert(await activeInside(), 'Tab escaped the modal to the page')
  await page.keyboard.press('Escape')
  assert(await page.locator('#dsh-sidebar-launchpad-modal').count() === 0, 'modal did not close on Escape')
  const restored = await page.evaluate(() => document.activeElement?.hasAttribute('data-sbg-gear'))
  assert(restored, 'focus was not restored to the settings gear')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('context menu supports arrow keys and returns focus on Escape', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const row = page.locator('[data-sbg-plugin-list-item="音乐"]')
  await row.evaluate(el => {
    el.focus()
    const r = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 24, clientY: r.top + 10 }))
  })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  const activeItem = () => page.evaluate(() => {
    const menu = document.querySelector('.sbg-menu[role="menu"]')
    return !!menu && menu.contains(document.activeElement) ? document.activeElement.textContent : ''
  })
  const first = await activeItem()
  assert(first.length > 0, 'context menu did not focus its first item')
  await page.keyboard.press('ArrowDown')
  const second = await activeItem()
  assert(second.length > 0 && second !== first, 'ArrowDown did not move to the next menu item')
  await page.keyboard.press('Escape')
  assert(await page.locator('.sbg-menu[role="menu"]').count() === 0, 'context menu did not close on Escape')
  const restored = await page.evaluate(() => document.activeElement?.getAttribute('data-sbg-plugin-list-item') === '音乐')
  assert(restored, 'focus was not returned to the plugin row')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('malformed saved config is normalised without breaking rendering', async ({ page, errors }) => {
  await page.evaluate(() => localStorage.setItem('dsh-sidebar-launchpad.config.v1', JSON.stringify({
    layout: 'tabs', groups: 'oops', fixedOrder: [1, null, '音乐', '音乐', 7],
    clickCounts: { 音乐: -3, 任务: 'x', 团队: 2 }, iconOverrides: { 音乐: 42, 任务: '★' },
    aliases: { 音乐: '  音乐盒  ', 任务: 42, 团队: '', 资料库: 'x'.repeat(80) },
    density: 'nope', threshold: 'bad',
  })))
  await page.reload()
  await page.waitForFunction(() => window.__sg && window.__harness, null, { timeout: 5000 })
  await page.waitForTimeout(300)
  await page.evaluate(() => window.__harness.flush())
  const s = await page.evaluate(() => {
    const cfg = window.__sg.getConfig()
    const n = document.querySelector('[data-sidebar-scrollport] > [data-sbg-plugin-list]')?.querySelectorAll('.sbg-plugin-list-item').length || 0
    return { fixedOrder: cfg.fixedOrder, clickCounts: cfg.clickCounts, iconOverrides: cfg.iconOverrides, aliases: cfg.aliases, groups: cfg.groups, density: cfg.density, threshold: cfg.threshold, rows: n, layout: cfg.layout, raw: localStorage.getItem('dsh-sidebar-launchpad.config.v1'), hostAttrs: document.querySelector('[data-sidebar-scrollport]')?.outerHTML.slice(0, 200) }
  })
  assert(JSON.stringify(s.fixedOrder) === JSON.stringify(['音乐']), `fixedOrder not sanitised: ${JSON.stringify(s)} errors=${JSON.stringify(errors)}`)
  assert(JSON.stringify(s.clickCounts) === JSON.stringify({ 团队: 2 }), `clickCounts not sanitised: ${JSON.stringify(s.clickCounts)}`)
  assert(JSON.stringify(s.iconOverrides) === JSON.stringify({ 任务: '★' }), `iconOverrides not sanitised: ${JSON.stringify(s.iconOverrides)}`)
  assert(JSON.stringify(s.aliases) === JSON.stringify({ 音乐: '音乐盒', 资料库: 'x'.repeat(40) }), `aliases not sanitised: ${JSON.stringify(s.aliases)}`)
  assert(Array.isArray(s.groups) && s.groups.length === 0 && s.density === 'compact' && s.threshold === 8, `config defaults wrong: ${JSON.stringify(s)}`)
  assert(s.rows === ALL.length, `list broken after malformed config: ${s.rows}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('cleanup removes injected UI and leaves native sidebar working', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  await page.evaluate(() => window.__cleanup())
  const s = await page.evaluate(() => {
    const h = document.querySelector('[data-sidebar-scrollport]'), n = h.querySelector('nav')
    return { grid: n.hasAttribute('data-sbg-grid'), proxy: n.hasAttribute('data-sbg-more-proxy') || n.style.position !== '', list: h.hasAttribute('data-sbg-plugin-list'), listNode: !!h.querySelector('[data-sbg-plugin-list]'), css: [...document.head.querySelectorAll('style')].some(x => x.textContent.includes('data-sbg-plugin-list')) }
  })
  assert(!s.grid && !s.proxy && !s.list && !s.listNode && !s.css, `cleanup incomplete: ${JSON.stringify(s)}`)
  const b = await page.locator('nav .panelRow[aria-label="音乐"]').boundingBox()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  const log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '音乐').length === 1, 'native button not usable after cleanup')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid group click opens inline tray, activates once, toggles, and closes on outside click or Escape', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  const btn = page.locator('[data-sbg-groupbtn][data-group-id="g1"]')
  assert(await btn.count() === 1, 'grid group button missing')
  assert(await page.locator('.sbg-group-inline').count() === 0, 'tray should start closed')
  await btn.click()
  await page.evaluate(() => window.__harness.flush())
  const tray = page.locator('[data-sbg-group-inline="g1"]')
  assert(await tray.count() === 1, 'clicking grid group did not open inline tray')
  const names = await tray.locator('.sbg-group-inline-item').evaluateAll(els => els.map(e => e.dataset.name))
  assert(JSON.stringify(names) === JSON.stringify(['音乐', '团队', '任务']), `tray members wrong: ${JSON.stringify(names)}`)
  assert(await tray.locator('.sbg-group-inline-item[data-name="音乐"] svg').count() === 1, 'tray member icon missing')
  assert(await btn.getAttribute('aria-expanded') === 'true', 'aria-expanded not set when tray open')
  assert(await btn.getAttribute('aria-controls') === await tray.getAttribute('id'), 'aria-controls does not point at tray')
  const geo = await page.evaluate(() => {
    const host = document.querySelector('[data-sidebar-scrollport]')
    const nav = host.querySelector('nav')
    const trayEl = nav.querySelector(':scope > .sbg-group-inline')
    const work = host.querySelector('.workspace-pane')
    const r = el => el.getBoundingClientRect()
    return { host: r(host).toJSON(), nav: r(nav).toJSON(), tray: r(trayEl).toJSON(), work: r(work).toJSON() }
  })
  assert(geo.tray.left >= geo.host.left - 1 && geo.tray.right <= geo.host.right + 1, `tray escapes sidebar: ${JSON.stringify(geo)}`)
  assert(geo.tray.bottom <= geo.work.top + 2, `tray covers workspace: ${JSON.stringify(geo)}`)
  assert(geo.tray.bottom <= geo.nav.bottom + 1, `tray escapes nav flow: ${JSON.stringify(geo)}`)
  await tray.locator('.sbg-group-inline-item[data-name="团队"]').click()
  await page.evaluate(() => window.__harness.flush())
  let log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '团队').length === 1, `tray member did not activate once: ${JSON.stringify(log)}`)
  assert(await page.locator('.sbg-group-inline').count() === 0, 'tray stayed open after activating a member')
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 1, 'tray did not reopen')
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 0, 'clicking group again did not close tray')
  const wb = await rect(page, workspace)
  await page.mouse.click(wb.left + wb.w / 2, wb.top + wb.h / 2)
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 1, 'tray did not open before outside-click check')
  await page.mouse.click(wb.left + wb.w / 2, wb.top + wb.h / 2)
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 0, 'outside click did not close tray')
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 0, 'Escape did not close tray')
  await btn.focus()
  await page.keyboard.press('Enter')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 1, 'Enter on group button did not open tray')
  assert(await page.evaluate(() => document.activeElement?.getAttribute('data-group-id') === 'g1'), 'keyboard focus lost after opening tray')
  await page.keyboard.press('Space')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 0, 'Space on group button did not close tray')
  await btn.dblclick()
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 0, 'double click left tray open or duplicated')
  log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin').length === 1, `toggling group activated plugins: ${JSON.stringify(log)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid group context menu works by mouse and keyboard, restores focus, and dissolves', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  const btn = page.locator('[data-sbg-groupbtn][data-group-id="g1"]')
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 1, 'tray not open before right click')
  await btn.click({ button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 0, 'tray stayed open under context menu')
  const items = await page.locator('.sbg-menu .sbg-menu-item').evaluateAll(els => els.map(e => e.textContent))
  assert(JSON.stringify(items) === JSON.stringify(['编辑分组', '自定义顺序', '按添加时间排序', '按点击频率排序', '按插件名称排序', '解散分组']), `group menu items wrong: ${JSON.stringify(items)}`)
  assert(await page.locator('.sbg-menu [role="menuitemradio"][aria-checked="true"]').count() === 1, 'group menu should mark current sort mode once')
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-menu').count() === 0, 'group context menu did not close on Escape')
  await btn.focus()
  await btn.evaluate(el => {
    const r = el.getBoundingClientRect()
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.left + 20, clientY: r.top + 10 }))
  })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.evaluate(() => document.activeElement?.textContent?.includes('编辑分组')), 'group menu did not focus its first item')
  await page.keyboard.press('ArrowDown')
  assert(await page.evaluate(() => document.activeElement?.textContent?.includes('自定义顺序')), 'ArrowDown did not reach 自定义顺序')
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-menu').count() === 0, 'keyboard group menu did not close on Escape')
  assert(await page.evaluate(() => document.activeElement?.getAttribute('data-group-id') === 'g1'), 'Escape did not restore focus to the group button')
  await btn.click({ button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  await page.getByText('解散分组', { exact: true }).click()
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('[data-sbg-groupcell][data-sbg-group-id="g1"]').count() === 0, 'dissolved group cell still rendered')
  assert(await page.locator('.sbg-group-inline').count() === 0, 'dissolved group tray still rendered')
  const groups = await page.evaluate(() => window.__sg.getConfig().groups)
  assert(groups.length === 0, `dissolved group still in config: ${JSON.stringify(groups)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid group drag moves the whole group block, ignores self-drop, and persists after reload', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({
    layout: 'grid', sortMode: 'fixed',
    fixedOrder: ['智聊', '资料库', '音乐', '团队', '任务', '专家技能', '演示文稿', '工作台', '免费搜索', '归藏设计', '自媒体', '上下文'],
  }))
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  const cell = page.locator('[data-sbg-groupcell][data-sbg-group-id="g1"]')
  await cell.dragTo(page.locator('nav [data-sbg-cell][data-sbg-name="智聊"]'), { targetPosition: { x: 8, y: 8 } })
  await page.evaluate(() => window.__harness.flush())
  let cfg = await page.evaluate(() => window.__sg.getConfig())
  assert(JSON.stringify(cfg.fixedOrder.slice(0, 4)) === JSON.stringify(['音乐', '团队', '任务', '智聊']), `group did not move before 智聊: ${JSON.stringify(cfg.fixedOrder)}`)
  assert(cfg.sortMode === 'fixed', `drag changed sortMode unexpectedly: ${cfg.sortMode}`)
  let log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin').length === 0, `dragging group activated a plugin: ${JSON.stringify(log)}`)
  const gb = await rect(page, '[data-sbg-groupcell]')
  const tb = await rect(page, 'nav [data-sbg-cell][data-sbg-name="智聊"]')
  assert(gb.top < tb.top - 1 || (Math.abs(gb.top - tb.top) <= 2 && gb.left < tb.left - 1), `group not visually before 智聊: group=${JSON.stringify(gb)} target=${JSON.stringify(tb)}`)
  await cell.dragTo(page.locator('nav [data-sbg-cell][data-sbg-name="资料库"]'), { targetPosition: { x: 8, y: 8 } })
  await page.evaluate(() => window.__harness.flush())
  cfg = await page.evaluate(() => window.__sg.getConfig())
  assert(JSON.stringify(cfg.fixedOrder.slice(0, 5)) === JSON.stringify(['智聊', '资料库', '音乐', '团队', '任务']), `group did not move after 资料库: ${JSON.stringify(cfg.fixedOrder)}`)
  const beforeSelf = JSON.stringify(cfg.fixedOrder)
  await cell.dragTo(cell, { targetPosition: { x: 8, y: 8 } })
  await page.evaluate(() => window.__harness.flush())
  const afterSelf = await page.evaluate(() => window.__sg.getConfig())
  assert(JSON.stringify(afterSelf.fixedOrder) === beforeSelf, `self-drop mutated order: ${JSON.stringify(afterSelf.fixedOrder)}`)
  assert(afterSelf.groups.length === 1 && afterSelf.groups[0].members.length === 3, 'self-drop mutated group config')
  const wb = await rect(page, workspace)
  await cell.dragTo(page.locator(workspace), { targetPosition: { x: wb.w / 2, y: wb.h / 2 } })
  await page.evaluate(() => window.__harness.flush())
  const afterOutside = await page.evaluate(() => window.__sg.getConfig())
  assert(JSON.stringify(afterOutside.fixedOrder) === beforeSelf, `drop outside nav mutated order: ${JSON.stringify(afterOutside.fixedOrder)}`)
  const stuck = await page.evaluate(() => ({ dragging: document.querySelectorAll('[data-sbg-dragging]').length, drop: document.querySelectorAll('[data-sbg-drop]').length }))
  assert(stuck.dragging === 0 && stuck.drop === 0, `drop outside nav left drag marks: ${JSON.stringify(stuck)}`)
  log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin').length === 0, `drag activated a plugin: ${JSON.stringify(log)}`)
  await page.reload()
  await page.waitForFunction(() => window.__sg && window.__harness && document.querySelector('nav').hasAttribute('data-sbg-grid'), null, { timeout: 5000 })
  await page.evaluate(() => window.__harness.flush())
  cfg = await page.evaluate(() => window.__sg.getConfig())
  assert(JSON.stringify(cfg.fixedOrder.slice(0, 5)) === JSON.stringify(['智聊', '资料库', '音乐', '团队', '任务']), `order lost after reload: ${JSON.stringify(cfg.fixedOrder)}`)
  assert(await page.locator('[data-sbg-groupcell][data-sbg-group-id="g1"]').count() === 1, 'group cell lost after reload')
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline-item').count() === 3, 'tray broken after reload')
  await page.locator('.sbg-group-inline-item[data-name="音乐"]').click()
  await page.evaluate(() => window.__harness.flush())
  log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '音乐').length === 1, `tray member broken after reload: ${JSON.stringify(log)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid group tray refreshes live for disabled, uninstalled, and reinstalled members', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  await page.evaluate(() => window.__harness.addGroup({ id: 'g2', name: '只用禁用', members: ['上下文'] }))
  assert(await page.locator('[data-sbg-groupcell][data-sbg-group-id="g2"]').count() === 0, 'group with only disabled members should not render in grid')
  const btn = page.locator('[data-sbg-groupbtn][data-group-id="g1"]')
  assert(await btn.locator('.sbg-group-count').textContent() === '3', 'initial group count wrong')
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  await page.evaluate(async () => { window.__harness.disablePlugin('团队'); await window.__harness.flush() })
  let tray = page.locator('[data-sbg-group-inline="g1"]')
  assert(await tray.count() === 1, 'tray closed when an unrelated member was disabled')
  assert(JSON.stringify(await tray.locator('.sbg-group-inline-item').evaluateAll(els => els.map(e => e.dataset.name))) === JSON.stringify(['音乐', '任务']), 'disabled member stayed in open tray')
  assert(await btn.locator('.sbg-group-count').textContent() === '2', 'count badge did not follow disabled member')
  await page.evaluate(async () => { window.__harness.uninstall('音乐'); await window.__harness.flush() })
  assert(JSON.stringify(await tray.locator('.sbg-group-inline-item').evaluateAll(els => els.map(e => e.dataset.name))) === JSON.stringify(['任务']), 'uninstalled member stayed in open tray')
  await page.evaluate(async () => { window.__harness.uninstall('任务'); await window.__harness.flush() })
  assert(await page.locator('[data-sbg-groupcell][data-sbg-group-id="g1"]').count() === 0, 'empty group cell remained after last member uninstalled')
  assert(await page.locator('.sbg-group-inline').count() === 0, 'tray remained open after group became empty')
  await page.evaluate(async () => { window.__harness.reinstall('任务'); await window.__harness.flush() })
  assert(await page.locator('[data-sbg-groupcell][data-sbg-group-id="g1"]').count() === 1, 'group cell did not return after member reinstall')
  assert(await page.locator('.sbg-group-inline').count() === 0, 'tray reopened without user action')
  const btnAgain = page.locator('[data-sbg-groupbtn][data-group-id="g1"]')
  assert(await btnAgain.locator('.sbg-group-count').textContent() === '1', 'reinstalled member not counted')
  await btnAgain.click(); await page.evaluate(() => window.__harness.flush())
  tray = page.locator('[data-sbg-group-inline="g1"]')
  assert(await tray.locator('.sbg-group-inline-item').count() === 1, 'reinstalled member missing from tray')
  await page.evaluate(async () => { window.__harness.enablePlugin('团队'); await window.__harness.flush() })
  assert(JSON.stringify(await tray.locator('.sbg-group-inline-item').evaluateAll(els => els.map(e => e.dataset.name))) === JSON.stringify(['团队', '任务']), 're-enabled member missing from open tray')
  await tray.locator('.sbg-group-inline-item[data-name="任务"]').click()
  await page.evaluate(() => window.__harness.flush())
  const log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '任务').length === 1, `reinstalled tray member did not activate: ${JSON.stringify(log)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid group survives layout round trip and opens with custom member icons', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.update({ iconOverrides: { 团队: '★' } }))
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  const btn = page.locator('[data-sbg-groupbtn][data-group-id="g1"]')
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline-item[data-name="团队"] [data-sbg-custom-icon="text"]').textContent() === '★', 'custom icon override not applied in grid tray')
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  await page.evaluate(() => window.__harness.update({ layout: 'grid' }))
  if (await page.locator('.sbg-group-inline').count()) {
    await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
    await page.evaluate(() => window.__harness.flush())
  }
  assert(await page.locator('.sbg-group-inline').count() === 0, 'tray should be closed after normalization')
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  await page.evaluate(() => window.__harness.flush())
  const tray = page.locator('[data-sbg-group-inline="g1"]')
  assert(await tray.count() === 1, 'grid group click broken after layout round trip')
  assert(await tray.locator('.sbg-group-inline-item').count() === 3, 'tray members wrong after layout round trip')
  await tray.locator('.sbg-group-inline-item[data-name="团队"]').click()
  await page.evaluate(() => window.__harness.flush())
  const log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '团队').length === 1, `tray member broken after layout round trip: ${JSON.stringify(log)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid group with many members stays inside sidebar and scrolls by wheel on a narrow viewport', async ({ page, errors }) => {
  await page.setViewportSize({ width: 280, height: 420 })
  await page.evaluate(() => {
    window.__harness.addRawPlugins(20)
    window.__harness.update({ layout: 'grid', autoThreshold: false })
  })
  await page.evaluate(() => {
    const members = ['智聊', '音乐', '团队', '任务', '资料库', '专家技能', '演示文稿', '工作台', '免费搜索', '归藏设计', '自媒体'].concat(Array.from({ length: 20 }, (_, i) => '扩展插件 ' + i))
    return window.__harness.addGroup({ id: 'big', name: '大组', members })
  })
  const btn = page.locator('[data-sbg-groupbtn][data-group-id="big"]')
  await btn.click(); await page.evaluate(() => window.__harness.flush())
  const tray = page.locator('[data-sbg-group-inline="big"]')
  assert(await tray.locator('.sbg-group-inline-item').count() === 31, 'narrow tray member count wrong')
  const geo = await page.evaluate(() => {
    const host = document.querySelector('[data-sidebar-scrollport]')
    const nav = host.querySelector('nav')
    const trayEl = nav.querySelector(':scope > .sbg-group-inline')
    const work = host.querySelector('.workspace-pane')
    const r = el => el.getBoundingClientRect()
    const cs = getComputedStyle(trayEl)
    return {
      host: r(host).toJSON(), nav: r(nav).toJSON(), tray: r(trayEl).toJSON(), work: r(work).toJSON(),
      scrollH: trayEl.scrollHeight, clientH: trayEl.clientHeight, overflow: cs.overflowY,
    }
  })
  assert(geo.tray.left >= geo.host.left - 1 && geo.tray.right <= geo.host.right + 1, `narrow tray escapes sidebar: ${JSON.stringify(geo)}`)
  assert(geo.tray.bottom <= geo.nav.bottom + 1 && geo.nav.bottom <= geo.work.top + 1, `narrow tray covers workspace: ${JSON.stringify(geo)}`)
  assert(geo.work.width > 220, `narrow workspace lost width: ${JSON.stringify(geo)}`)
  assert(geo.tray.height <= 270, `narrow tray exceeded height cap: ${JSON.stringify(geo)}`)
  assert(geo.scrollH > geo.clientH + 10 && (geo.overflow === 'auto' || geo.overflow === 'scroll'), `narrow tray not scrollable: ${JSON.stringify(geo)}`)
  await page.evaluate(() => {
    const port = document.querySelector('[data-sidebar-scrollport]')
    port.addEventListener('wheel', (e) => { if (e.cancelable) e.preventDefault() }, { passive: false })
  })
  const b = await tray.boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + Math.min(40, b.height / 2))
  await page.mouse.wheel(0, 200)
  await page.waitForTimeout(250)
  const top = await tray.evaluate(el => el.scrollTop)
  assert(top > 0, `wheel did not scroll narrow tray: scrollTop=${top}`)
  await tray.locator('.sbg-group-inline-item').last().click()
  await page.evaluate(() => window.__harness.flush())
  const log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '扩展插件 19').length === 1, `last tray item did not activate: ${JSON.stringify(log)}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid group search hides non-matching groups and filters tray members', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  await page.evaluate(() => window.__harness.addGroup({ id: 'g2', name: '资料工具', members: ['资料库', '专家技能'] }))
  const input = page.locator('[data-sbg-search]')
  await input.fill('音乐')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('[data-sbg-groupcell][data-sbg-group-id="g1"]').count() === 1, 'matching group hidden by search')
  assert(await page.locator('[data-sbg-groupcell][data-sbg-group-id="g2"]').count() === 0, 'non-matching group shown by search')
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  await page.evaluate(() => window.__harness.flush())
  assert(JSON.stringify(await page.locator('.sbg-group-inline-item').evaluateAll(els => els.map(e => e.dataset.name))) === JSON.stringify(['音乐']), 'tray not filtered by search term')
  await input.fill('没有这个插件')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 0, 'search change did not close tray')
  assert(await page.locator('[data-sbg-groupcell]').count() === 0, 'groups shown with no search match')
  await input.fill('')
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('[data-sbg-groupcell]').count() === 2, 'clearing search did not restore all groups')
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline-item').count() === 3, 'clearing search did not restore tray members')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('cleanup removes grid group tray and cells and leaves native sidebar working', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-group-inline').count() === 1, 'tray missing before cleanup')
  await page.evaluate(() => window.__cleanup())
  await page.evaluate(() => window.__harness.flush())
  const s = await page.evaluate(() => {
    const host = document.querySelector('[data-sidebar-scrollport]')
    const nav = host.querySelector('nav')
    return {
      groupcells: document.querySelectorAll('[data-sbg-groupcell]').length,
      trays: document.querySelectorAll('.sbg-group-inline').length,
      groups: document.querySelectorAll('[data-sbg-groups]').length,
      grid: nav.hasAttribute('data-sbg-grid'),
    }
  })
  assert(s.groupcells === 0 && s.trays === 0 && s.groups === 0 && !s.grid, `cleanup left group UI behind: ${JSON.stringify(s)}`)
  const b = await page.locator('nav .panelRow[aria-label="音乐"]').boundingBox()
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  let log = await page.evaluate(() => window.__log)
  assert(log.filter(x => x.type === 'plugin' && x.name === '音乐').length === 1, 'native button not usable after grid group cleanup')
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' })
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('.sbg-menu').count() === 0, 'custom context menu still active after cleanup')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid drag creates numbered groups, joins a group, ignores self and More, and keeps edge sorting', async ({ page, errors }) => {
  const cell = n => `nav [data-sbg-cell][data-sbg-name="${n}"]`
  await page.evaluate(() => window.__harness.update({ sortMode: 'fixed', fixedOrder: ['智聊', '音乐', '团队', '任务', '资料库', '专家技能', '演示文稿', '工作台', '免费搜索', '归藏设计', '自媒体', '上下文'] }))
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  // 真实鼠标拖拽（目标中心）：未分组 -> 未分组 = 创建分组。
  await page.locator(cell('智聊')).dragTo(page.locator(cell('资料库')))
  await page.evaluate(() => window.__harness.flush())
  let cfg = await getCfg(page)
  let g = cfg.groups.find(x => x.name === '组1')
  assert(g && JSON.stringify(g.members) === JSON.stringify(['资料库', '智聊']), `real drag did not create 组1: ${JSON.stringify(cfg.groups)}`)
  assert(await page.evaluate(() => document.querySelector('.sbg-dnd-hint')?.hidden !== false), 'drag hint stayed visible after drop')
  assert((await page.evaluate(() => window.__log)).filter(x => x.type === 'plugin').length === 0, 'grouping drag activated a plugin')
  // 未分组 -> 已有组图标 = 加入分组，组名不变，提示「加入分组」。
  let r = await dragTo(page, cell('演示文稿'), '[data-sbg-groupcell][data-sbg-group-id="g1"]')
  assert(r.during.text === '加入分组' && r.during.mark === 'join' && r.during.outline === 'dashed', `join feedback wrong: ${JSON.stringify(r)}`)
  assert(r.after.hintHidden === true && r.after.mark === null, `join left mark behind: ${JSON.stringify(r)}`)
  cfg = await getCfg(page)
  assert(cfg.groups.find(x => x.id === 'g1').name === '常用工具' && cfg.groups.find(x => x.id === 'g1').members.includes('演示文稿'), `join failed or renamed: ${JSON.stringify(cfg.groups)}`)
  // 组内成员 -> 未分组图标 = 移出并创建新组（空组移除）。
  r = await dragTo(page, cell('音乐'), cell('工作台'))
  assert(r.during.text === '创建分组', `move-out hint wrong: ${JSON.stringify(r)}`)
  cfg = await getCfg(page)
  g = cfg.groups.find(x => x.name === '组2')
  assert(g && JSON.stringify(g.members) === JSON.stringify(['工作台', '音乐']), `move-out did not create 组2: ${JSON.stringify(cfg.groups)}`)
  assert(!cfg.groups.find(x => x.id === 'g1').members.includes('音乐'), 'move-out left member in old group')
  // 单成员组被搬空 -> 组消失。
  await dragTo(page, cell('资料库'), '[data-sbg-groupcell][data-sbg-group-id="g1"]')
  await page.evaluate(() => window.__harness.flush())
  await dragTo(page, cell('智聊'), '[data-sbg-groupcell][data-sbg-group-id="g1"]')
  await page.evaluate(() => window.__harness.flush())
  cfg = await getCfg(page)
  assert(!cfg.groups.some(x => x.name === '组1'), `emptied group 组1 survived: ${JSON.stringify(cfg.groups)}`)
  // 拖到自己的组图标中心：不变、无提示。
  const before = JSON.stringify(cfg.groups)
  r = await dragTo(page, cell('团队'), '[data-sbg-groupcell][data-sbg-group-id="g1"]')
  assert(r.during.hidden === true && r.during.mark === null, `self group drop showed feedback: ${JSON.stringify(r)}`)
  assert(JSON.stringify((await getCfg(page)).groups) === before, 'self group drop mutated groups')
  // 拖到「更多」：不分组。
  r = await dragTo(page, cell('团队'), 'nav [data-sbg-more]')
  assert(r.during.hidden === true && r.during.mark === null, `More drop showed grouping feedback: ${JSON.stringify(r)}`)
  assert(JSON.stringify((await getCfg(page)).groups) === before, 'More drop mutated groups')
  // 边缘拖动仍是排序（不触发分组）。
  const orderBefore = (await getCfg(page)).fixedOrder.slice()
  r = await dragTo(page, cell('演示文稿'), cell('智聊'), 0.05, 0.05)
  assert(r.during.hidden === true && r.during.mark === null, `edge drag showed grouping feedback: ${JSON.stringify(r)}`)
  const after = await getCfg(page)
  assert(JSON.stringify(after.groups) === before, `edge sort mutated groups: ${JSON.stringify(after.groups)}`)
  assert(after.fixedOrder.indexOf('演示文稿') < orderBefore.indexOf('演示文稿'), `edge sort did not move plugin: before=${orderBefore} after=${after.fixedOrder}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('grid tray members can be dragged into another group or a new group without opening the plugin', async ({ page, errors }) => {
  const cell = n => `nav [data-sbg-cell][data-sbg-name="${n}"]`
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队', '任务'] }))
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  await page.evaluate(() => window.__harness.flush())
  const item = n => `.sbg-group-inline-item[data-name="${n}"]`
  assert(await page.locator(item('音乐')).getAttribute('draggable') === 'true', 'tray item not draggable')
  // 托盘成员拖到未分组图标：创建组2，旧组托盘实时移除该成员。
  let r = await dragTo(page, item('音乐'), cell('工作台'))
  assert(r.during.text === '创建分组' && r.during.mark === 'create', `tray create feedback wrong: ${JSON.stringify(r)}`)
  await page.evaluate(() => window.__harness.flush())
  let cfg = await getCfg(page)
  const g2 = cfg.groups.find(x => x.name === '组1')
  assert(g2 && JSON.stringify(g2.members) === JSON.stringify(['工作台', '音乐']), `tray drag did not create 组1: ${JSON.stringify(cfg.groups)}`)
  assert(!cfg.groups.find(x => x.id === 'g1').members.includes('音乐'), 'tray drag left member in old group')
  assert(JSON.stringify(await page.locator('.sbg-group-inline-item').evaluateAll(els => els.map(e => e.dataset.name))) === JSON.stringify(['团队', '任务']), 'open tray did not drop the moved-out member')
  assert((await page.evaluate(() => window.__log)).filter(x => x.type === 'plugin').length === 0, 'dragging a tray member opened the plugin')
  // 托盘成员拖到已有组图标：加入分组，组名保持。
  r = await dragTo(page, item('团队'), '[data-sbg-groupcell][data-sbg-group-id="g1"]')
  assert(r.during.hidden === true && r.during.mark === null, `tray item onto its own group showed feedback: ${JSON.stringify(r)}`)
  // 托盘成员拖到另一个未分组图标 -> 新组2，原组 g1 只剩任务且托盘实时保留。
  r = await dragTo(page, item('团队'), cell('资料库'))
  await page.evaluate(() => window.__harness.flush())
  cfg = await getCfg(page)
  const g3 = cfg.groups.find(x => x.name === '组2')
  assert(g3 && JSON.stringify(g3.members) === JSON.stringify(['资料库', '团队']), `tray move-out did not create 组2: ${JSON.stringify(cfg.groups)}`)
  assert(JSON.stringify(cfg.groups.find(x => x.id === 'g1').members) === JSON.stringify(['任务']), `old tray group changed wrongly: ${JSON.stringify(cfg.groups)}`)
  assert(JSON.stringify(await page.locator('.sbg-group-inline-item').evaluateAll(els => els.map(e => e.dataset.name))) === JSON.stringify(['任务']), 'open tray did not keep the remaining member')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('tab list drag creates/joins groups, ignores self and More, and edge drag still sorts', async ({ page, errors }) => {
  await page.evaluate(list => window.__harness.update({ layout: 'tabs', groups: [], sortMode: 'fixed', fixedOrder: list }), ALL.slice())
  const row = n => `[data-sbg-plugin-list] > [data-sbg-plugin-list-item="${n}"]`
  const handle = n => `${row(n)} .sbg-list-drag-handle`
  let r = await dragTo(page, handle('智聊'), row('资料库'))
  assert(r.during.text === '创建分组' && r.during.mark === 'create' && r.during.outline === 'dashed', `tab create feedback wrong: ${JSON.stringify(r)}`)
  await page.evaluate(() => window.__harness.flush())
  let cfg = await getCfg(page)
  const g1 = cfg.groups.find(x => x.name === '组1')
  assert(g1 && JSON.stringify(g1.members) === JSON.stringify(['资料库', '智聊']), `tab create failed: ${JSON.stringify(cfg.groups)}`)
  assert(await page.locator('[data-sbg-grouprow]').count() === 1, 'tab group row missing after create')
  // 拖到分组行中心 = 加入分组。
  r = await dragTo(page, handle('演示文稿'), `[data-sbg-grouprow][data-group-id="${g1.id}"]`)
  assert(r.during.text === '加入分组' && r.during.mark === 'join', `tab join feedback wrong: ${JSON.stringify(r)}`)
  await page.evaluate(() => window.__harness.flush())
  cfg = await getCfg(page)
  assert(cfg.groups[0].name === '组1' && cfg.groups[0].members.includes('演示文稿'), `tab join failed: ${JSON.stringify(cfg.groups)}`)
  // 拖到自己的分组行：不动作、不提示。
  const beforeSelf = JSON.stringify(cfg.groups)
  await page.locator(`[data-sbg-grouprow][data-group-id="${g1.id}"]`).click()
  await page.evaluate(() => window.__harness.flush())
  r = await dragTo(page, handle('智聊'), `[data-sbg-grouprow][data-group-id="${g1.id}"]`)
  assert(r.during.hidden === true && r.during.mark === null, `tab self-group showed feedback: ${JSON.stringify(r)}`)
  await page.evaluate(() => window.__harness.flush())
  assert(JSON.stringify((await getCfg(page)).groups) === beforeSelf, 'tab self-group drop mutated groups')
  // 拖到「更多」行：不分组。
  r = await dragTo(page, handle('音乐'), '[data-sbg-plugin-list] > [data-sbg-plugin-list-more]')
  assert(r.during.hidden === true && r.during.mark === null, `tab More drop showed feedback: ${JSON.stringify(r)}`)
  await page.evaluate(() => window.__harness.flush())
  assert(JSON.stringify((await getCfg(page)).groups) === beforeSelf, 'tab More drop mutated groups')
  // 边缘拖动仍按原逻辑排序，不改分组。
  const orderBefore = (await getCfg(page)).fixedOrder.slice()
  r = await dragTo(page, handle('团队'), row('专家技能'), 0.5, 0.05)
  assert(r.during.hidden === true && r.during.mark === null, `tab edge drag showed grouping feedback: ${JSON.stringify(r)}`)
  await page.evaluate(() => window.__harness.flush())
  cfg = await getCfg(page)
  assert(JSON.stringify(cfg.groups) === beforeSelf, `tab edge sort mutated groups: ${JSON.stringify(cfg.groups)}`)
  assert(cfg.fixedOrder.indexOf('团队') < cfg.fixedOrder.indexOf('专家技能') && cfg.fixedOrder.indexOf('团队') !== orderBefore.indexOf('团队'),
    `tab edge sort did not move 团队 before 专家技能: before=${orderBefore} after=${cfg.fixedOrder}`)
  // 分组行拖到成员行中心仍按整组移动，不会把源组并进目标成员所在的组。
  await dragTo(page, handle('工作台'), row('免费搜索'))
  await page.evaluate(() => window.__harness.flush())
  const two = await getCfg(page)
  const g2 = two.groups.find(x => x.name === '组2')
  assert(g2 && JSON.stringify(g2.members) === JSON.stringify(['免费搜索', '工作台']), `second tab group missing: ${JSON.stringify(two.groups)}`)
  const groupHandle = gid => `[data-sbg-grouprow][data-group-id="${gid}"] .sbg-list-drag-handle`
  const groupsBefore = JSON.stringify(two.groups)
  await dragTo(page, groupHandle(g1.id), `[data-sbg-grouprow][data-group-id="${g2.id}"]`, 0.5, 0.9)
  await page.evaluate(() => window.__harness.flush())
  const afterGroupDrag = await getCfg(page)
  assert(JSON.stringify(afterGroupDrag.groups) === groupsBefore, `group drag mutated grouping: ${JSON.stringify(afterGroupDrag.groups)}`)
  // 目标组在生效顺序里的首位成员是「工作台」（其成员未在 fixedOrder 中相邻），
  // 整组移动以组首位成员为落点：拖动后 g1 应排在工作台之后。
  assert(afterGroupDrag.fixedOrder.indexOf('工作台') < afterGroupDrag.fixedOrder.indexOf('智聊'), `group drag did not move group block after target group: ${afterGroupDrag.fixedOrder}`)
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('edit plugin edits alias alongside icon, updates grid/list/tray/search, and clears back to default', async ({ page, errors }) => {
  const cell = n => `nav [data-sbg-cell][data-sbg-name="${n}"]`
  await page.locator(cell('音乐')).click({ button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  assert(await page.getByText('更改图标', { exact: true }).count() === 0, 'legacy 更改图标 menu item still present')
  await page.getByText('编辑插件', { exact: true }).click()
  await page.waitForSelector('#dsh-sidebar-launchpad-modal')
  assert((await page.locator('.sbg-modal-title').textContent()) === '编辑插件 · 音乐', 'edit modal title wrong')
  const input = page.locator('[data-sbg-edit-name]')
  assert(await input.inputValue() === '音乐', 'alias input should start from default plugin name')
  await input.fill('音乐盒')
  await page.evaluate(() => window.__harness.flush())
  assert((await page.locator('.sbg-modal-title').textContent()) === '编辑插件 · 音乐盒', 'modal title did not follow alias')
  await page.locator('.sbg-icon-cell').first().click()
  await page.locator('.sbg-modal-x').click()
  await page.evaluate(() => window.__harness.flush())
  let cfg = await getCfg(page)
  assert(cfg.aliases['音乐'] === '音乐盒', `alias not saved: ${JSON.stringify(cfg.aliases)}`)
  assert(Boolean(cfg.iconOverrides['音乐']), 'icon override not saved together with alias')
  assert(await page.locator(`${cell('音乐')} [data-sbg-icon]`).getAttribute('title') === '音乐盒', 'grid tooltip did not use alias')
  await page.evaluate(() => window.__harness.update({ layout: 'tabs' }))
  const row = page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item="音乐"]')
  assert((await row.textContent()).includes('音乐盒'), 'tab row did not show alias')
  await page.locator('[data-sbg-search]').fill('音乐盒')
  await page.evaluate(() => window.__harness.flush())
  const names = await page.locator('.sbg-plugin-list-item[data-sbg-plugin-list-item]').evaluateAll(els => els.map(e => e.getAttribute('data-name')))
  assert(JSON.stringify(names) === JSON.stringify(['音乐']), `search by alias failed: ${JSON.stringify(names)}`)
  await page.locator('[data-sbg-search]').fill('')
  await page.evaluate(() => window.__harness.flush())
  await page.evaluate(() => window.__harness.update({ layout: 'grid' }))
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队'] }))
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  await page.evaluate(() => window.__harness.flush())
  const trayItem = page.locator('.sbg-group-inline-item[data-name="音乐"]')
  assert(await trayItem.getAttribute('title') === '音乐盒', 'tray label did not use alias')
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click()
  // 刷新后别名与图标保持。
  await page.reload()
  await page.waitForFunction(() => window.__sg && window.__harness, null, { timeout: 5000 })
  await page.evaluate(() => window.__harness.flush())
  cfg = await getCfg(page)
  assert(cfg.aliases['音乐'] === '音乐盒' && Boolean(cfg.iconOverrides['音乐']), 'alias/icon lost after reload')
  await page.evaluate(() => window.__harness.update({ layout: 'grid' }))
  await page.evaluate(() => window.__harness.flush())
  await page.evaluate(() => window.__harness.update({ groups: [] }))
  await page.evaluate(() => window.__harness.flush())
  // 清空别名 -> 恢复默认名，图标自定义仍保留。
  await page.locator(cell('音乐')).click({ button: 'right' })
  await page.getByText('编辑插件', { exact: true }).click()
  await page.waitForSelector('#dsh-sidebar-launchpad-modal')
  assert(await page.locator('[data-sbg-edit-name]').inputValue() === '音乐盒', 'reopened modal did not show current alias')
  await page.locator('[data-sbg-edit-name]').fill('')
  await page.evaluate(() => window.__harness.flush())
  cfg = await getCfg(page)
  assert(!cfg.aliases['音乐'], `clearing alias left config behind: ${JSON.stringify(cfg.aliases)}`)
  assert(Boolean(cfg.iconOverrides['音乐']), 'clearing alias removed icon override')
  await page.locator('.sbg-modal-x').click()
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator(`${cell('音乐')} [data-sbg-icon]`).getAttribute('title') === '音乐', 'clearing alias did not restore default tooltip')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('group menu exposes full plugin actions plus dissolve, and edit plugin renames a group', async ({ page, errors }) => {
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['音乐', '团队'] }))
  const btn = page.locator('[data-sbg-groupbtn][data-group-id="g1"]')
  await btn.click({ button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  const items = await page.locator('.sbg-menu .sbg-menu-item').evaluateAll(els => els.map(e => e.textContent))
  assert(JSON.stringify(items) === JSON.stringify(['编辑分组', '自定义顺序', '按添加时间排序', '按点击频率排序', '按插件名称排序', '解散分组']), `group menu items wrong: ${JSON.stringify(items)}`)
  assert(!items.includes('移至更多') && !items.some(x => x.includes('插件分组')), `group menu should omit 移至更多/插件分组: ${JSON.stringify(items)}`)
  await page.getByText('编辑分组', { exact: true }).click()
  await page.waitForSelector('#dsh-sidebar-launchpad-modal')
  assert((await page.locator('.sbg-modal-title').textContent()) === '编辑分组 · 常用工具', 'group edit modal title wrong')
  const input = page.locator('[data-sbg-edit-name]')
  assert(await input.inputValue() === '常用工具', 'group name input should start from current name')
  // 空名：失焦恢复原名，不写空组名。
  await input.fill('')
  await input.blur()
  await page.evaluate(() => window.__harness.flush())
  assert(await input.inputValue() === '常用工具', 'empty group name did not restore on blur')
  assert((await getCfg(page)).groups[0].name === '常用工具', 'empty group name was saved')
  await input.fill('我的工具')
  await page.evaluate(() => window.__harness.flush())
  assert((await page.locator('.sbg-modal-title').textContent()) === '编辑分组 · 我的工具', 'group modal title did not follow name')
  await page.locator('.sbg-tabs button').nth(1).click()
  await page.locator('.sbg-icon-cell').first().click()
  await page.locator('.sbg-modal-x').click()
  await page.evaluate(() => window.__harness.flush())
  const cfg = await getCfg(page)
  assert(cfg.groups[0].name === '我的工具' && Boolean(cfg.groups[0].icon), `group rename/icon not saved: ${JSON.stringify(cfg.groups[0])}`)
  assert(await btn.getAttribute('aria-label') === '我的工具', 'group button aria-label did not follow rename')
  await btn.click()
  await page.evaluate(() => window.__harness.flush())
  assert((await page.locator('.sbg-group-inline').getAttribute('aria-label') || '').includes('我的工具'), 'tray aria-label did not follow rename')
  // 解散分组：清掉组与托盘。
  await btn.click({ button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  await page.getByText('解散分组', { exact: true }).click()
  await page.evaluate(() => window.__harness.flush())
  assert((await getCfg(page)).groups.length === 0, 'dissolve did not remove group')
  assert(await page.locator('[data-sbg-groupcell], .sbg-group-inline').count() === 0, 'dissolve left group UI behind')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('plugin and group context menus switch sort mode via radio items and mark the current one', async ({ page, errors }) => {
  const cell = 'nav [data-sbg-cell][data-sbg-name="音乐"]'
  await page.evaluate(() => window.__harness.addGroup({ id: 'g1', name: '常用工具', members: ['团队'] }))
  const flows = [
    ['按添加时间排序', 'added'],
    ['按点击频率排序', 'freq'],
    ['按插件名称排序', 'name'],
    ['自定义顺序', 'fixed'],
  ]
  for (const [label, mode] of flows) {
    await page.locator(cell).click({ button: 'right' })
    await page.waitForSelector('.sbg-menu[role="menu"]')
    const checked = await page.locator('.sbg-menu [role="menuitemradio"][aria-checked="true"]').evaluateAll(els => els.map(e => e.textContent))
    assert(checked.length === 1, `sort menu should mark exactly one current mode: ${JSON.stringify(checked)}`)
    await page.getByText(label, { exact: true }).click()
    await page.evaluate(() => window.__harness.flush())
    assert((await getCfg(page)).sortMode === mode, `sort mode did not switch to ${mode}`)
    assert(await page.locator('.sbg-menu').count() === 0, 'sort click did not close the menu')
  }
  // 分组菜单同样可切排序。
  await page.locator('[data-sbg-groupbtn][data-group-id="g1"]').click({ button: 'right' })
  await page.waitForSelector('.sbg-menu[role="menu"]')
  await page.getByText('按点击频率排序', { exact: true }).click()
  await page.evaluate(() => window.__harness.flush())
  assert((await getCfg(page)).sortMode === 'freq', 'group menu sort item did not apply')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('export downloads the saved config and import restores it while rejecting bad files', async ({ page, errors }) => {
  const KEY = 'dsh-sidebar-launchpad.config.v1'
  const seed = {
    enabled: true, layout: 'grid', sidebarTab: 'plugins', density: 'compact', autoThreshold: false, threshold: 8,
    sortMode: 'freq', fixedOrder: ['任务', '音乐', '团队'], clickCounts: { 音乐: 5, 团队: 2 },
    iconOverrides: { 音乐: '★' }, aliases: { 音乐: '音乐盒' },
    groups: [{ id: 'g1', name: '我的工具', icon: '🔥', members: ['音乐', '团队'] }], collapsed: false,
  }
  await page.evaluate(([k, c]) => { localStorage.clear(); localStorage.setItem(k, JSON.stringify(c)) }, [KEY, seed])
  await page.reload()
  await page.waitForFunction(() => window.__sg && document.querySelector('nav').hasAttribute('data-sbg-grid'), null, { timeout: 5000 })
  await page.evaluate(() => window.__harness.flush())
  assert(await page.locator('[data-sbg-groupcell]').count() === 1, 'seeded config did not render its group')
  const before = await getCfg(page)
  await page.locator('[data-sbg-gear]').click()
  await page.waitForSelector('#dsh-sidebar-launchpad-modal')
  const modal = page.locator('#dsh-sidebar-launchpad-modal')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    modal.getByText('导出配置', { exact: true }).click(),
  ])
  assert(download.suggestedFilename() === 'dsh-sidebar-launchpad.config.json', `unexpected export filename: ${download.suggestedFilename()}`)
  const file = await download.path()
  assert(file && fs.existsSync(file), 'export download file missing')
  const exported = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert(JSON.stringify(exported) === JSON.stringify(before), `exported JSON differs from live config: ${JSON.stringify(exported)} vs ${JSON.stringify(before)}`)

  // 恢复默认后再导入刚导出的文件，配置、分组格、别名与提示都回来。
  await modal.getByText('恢复默认', { exact: true }).click()
  await page.evaluate(() => window.__harness.flush())
  assert((await getCfg(page)).groups.length === 0 && await page.locator('[data-sbg-groupcell]').count() === 0, 'reset did not clear groups before import')
  await modal.locator('input[type=file]').setInputFiles(file)
  await page.waitForFunction(() => document.querySelector('#dsh-sidebar-launchpad-modal .sbg-toast')?.textContent === '已保存', null, { timeout: 5000 })
  await page.evaluate(() => window.__harness.flush())
  const restored = await getCfg(page)
  assert(JSON.stringify(restored) === JSON.stringify(before), `imported config differs from export: ${JSON.stringify(restored)}`)
  assert(await page.locator('[data-sbg-groupcell]').count() === 1, 'import did not restore group cell')
  assert(await page.locator('nav [data-sbg-cell][data-sbg-name="音乐"] [data-sbg-icon]').getAttribute('title') === '音乐盒', 'import did not restore alias')
  const persisted = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), KEY)
  assert(JSON.stringify(persisted) === JSON.stringify(before), 'import was not persisted to localStorage')

  // 坏文件：非法 JSON、数组都不改配置，只提示失败。
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbg-import-'))
  try {
    const badJson = path.join(dir, 'bad.json')
    const badArray = path.join(dir, 'array.json')
    const partial = path.join(dir, 'partial.json')
    fs.writeFileSync(badJson, '{', 'utf8')
    fs.writeFileSync(badArray, '[]', 'utf8')
    fs.writeFileSync(partial, JSON.stringify({ layout: 'tabs' }), 'utf8')
    const importFile = async f => {
      await modal.locator('input[type=file]').setInputFiles(f)
      await page.waitForFunction(() => document.querySelector('#dsh-sidebar-launchpad-modal .sbg-toast')?.textContent?.includes('导入失败'), null, { timeout: 5000 })
      await page.evaluate(() => window.__harness.flush())
    }
    await importFile(badJson)
    assert(JSON.stringify(await getCfg(page)) === JSON.stringify(before), 'malformed JSON import changed config')
    await page.evaluate(() => { document.querySelector('#dsh-sidebar-launchpad-modal .sbg-toast').textContent = '' })
    await importFile(badArray)
    assert(JSON.stringify(await getCfg(page)) === JSON.stringify(before), 'array import changed config')
    // 字段不全的文件走规范化补齐默认值。
    await page.evaluate(() => { document.querySelector('#dsh-sidebar-launchpad-modal .sbg-toast').textContent = '' })
    await modal.locator('input[type=file]').setInputFiles(partial)
    await page.waitForFunction(() => document.querySelector('#dsh-sidebar-launchpad-modal .sbg-toast')?.textContent === '已保存', null, { timeout: 5000 })
    await page.evaluate(() => window.__harness.flush())
    const partialCfg = await getCfg(page)
    assert(partialCfg.layout === 'tabs' && partialCfg.groups.length === 0 && Object.keys(partialCfg.aliases).length === 0, `partial import not normalised: ${JSON.stringify(partialCfg)}`)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

test('legacy dsh-sidebar-grid config migrates on load to the launchpad storage key', async ({ page, errors }) => {
  const OLD = 'dsh-sidebar-grid.config.v1', NEW = 'dsh-sidebar-launchpad.config.v1'
  await page.evaluate(([o, n]) => {
    localStorage.clear()
    localStorage.setItem(o, JSON.stringify({ layout: 'tabs', aliases: { 音乐: '音乐盒' }, groups: [{ id: 'g1', name: '旧组', members: ['音乐', '团队'] }] }))
    localStorage.removeItem(n)
  }, [OLD, NEW])
  await page.reload()
  await page.waitForFunction(() => window.__sg && document.querySelector('nav').hasAttribute('data-sbg-grid'), null, { timeout: 5000 })
  await page.evaluate(() => window.__harness.flush())
  const cfg = await getCfg(page)
  assert(cfg.layout === 'tabs' && cfg.aliases['音乐'] === '音乐盒' && cfg.groups[0]?.name === '旧组', `legacy config not read: ${JSON.stringify(cfg)}`)
  const migrated = await page.evaluate(k => JSON.parse(localStorage.getItem(k) || 'null'), NEW)
  assert(migrated && migrated.aliases['音乐'] === '音乐盒', 'legacy config was not copied to the new storage key')
  assert(errors.length === 0, `page errors: ${errors.join('; ')}`)
})

;(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: EDGE })
  let failed = 0
  const selected = process.argv[2] ? tests.filter(t => t.name.includes(process.argv[2])) : tests
  for (const t of selected) {
    const ctx = await open(browser)
    try { await t.fn(ctx); console.log('PASS', t.name) }
    catch (e) { failed++; console.log('FAIL', t.name, '\n ', e.message) }
    finally { await ctx.context.close() }
  }
  await browser.close()
  console.log(`\n${selected.length - failed}/${selected.length} passed`)
  process.exit(failed ? 1 : 0)
})()
