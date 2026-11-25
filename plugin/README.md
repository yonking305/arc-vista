# dsh-arcvista · 插件端

ArcVista 观界在 DSH 内的 Host 插件，独立发布为 npm 包 `dsh-arcvista`。

## 当前状态（1.0.0）

这是 v1 的插件端基础：

- 可在 DSH 中安装并挂载 `/arcvista` 路由；
- 暴露最小健康面，供平台端与后续客户端发现版本；
- **分析能力、快照产物、平台同步将在后续版本按插件逐个接入**。

## 安装（本地开发）

```bash
dsh plugin --profile web add /absolute/path/to/arc-vista/plugin
```

## 发布到 npm

```bash
cd plugin
npm publish
```

发布前会自动执行 `node --check index.js`。包内仅包含入口、DSH patch、README 和 LICENSE。

## 目录

```text
plugin/
├─ index.js           # Host 插件入口
├─ cordis.patch.yml   # DSH bundle patch
├─ package.json
└─ README.md
```
