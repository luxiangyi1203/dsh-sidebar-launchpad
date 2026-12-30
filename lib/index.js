/**
 * dsh-sidebar-launchpad · Host 半边
 *
 * 这个插件真正干活的是浏览器半边（lib/client.js，由 package.json 的
 * dsh.client 声明加载）。Host 这半边只是一行空壳：让 Loader 能把本包挂成
 * 一个 bundle 行，从而把客户端 bundle 送进浏览器。
 */

export const name = 'dsh-sidebar-launchpad'

export const inject = []

export function apply(ctx) {
  ctx.logger?.info?.('dsh-sidebar-launchpad: 客户端启动台已随 profile 下发，刷新页面即生效')
}
