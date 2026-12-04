# @arcvista/platform-web · 平台前端

React + Vite 的 ArcVista 平台前端骨架。

## 当前实现

- 所有项目总看板（顶栏无左侧工作台，右上角添加项目 / 设置）；
- 项目详情：版本切换、版本对比、在途需求、插件入口；
- 设置：插件启用状态、同步端点；
- 后端可用时从 `GET /api/projects` 读取，后端不可用时使用 `src/data.js` 的演示数据。

完整的交互与视觉基线见 `design/prototype`。项目详情里的接口 / 规范 / Wiki / 工作流目前是插件数据占位，后续接入。

## 子插件安装包

平台前端同时承载 ArcVista 子插件下载：

```bash
cd ../..
pnpm build:platform    # 依次生成子插件包并构建前端（Windows 兼容）
cd platform/web
# 或单独执行：pnpm build:subplugins && pnpm build
# dist/plugins 随前端一起部署
```

生成物已被 `public/plugins/.gitignore` 忽略，部署流水线需在构建前执行根目录的 `pnpm build:platform`（或单独执行 `build:subplugins`）。ArcVista 设置里的「前端地址」指向该部署地址；子插件清单为 `<前端地址>/plugins/manifest.json`。

## 运行

```bash
cd platform/web
pnpm install
pnpm dev          # http://127.0.0.1:5173
```

Vite 会把 `/api` 代理到 `http://127.0.0.1:8787`。也可以先启动 `platform/server`。

## 结构

```text
platform/web/
├─ index.html
├─ vite.config.js
└─ src/
   ├─ App.jsx       # 顶栏 / 项目看板 / 项目详情 / 版本对比 / 设置
   ├─ data.js       # 演示数据
   ├─ main.jsx
   └─ styles.css
```
