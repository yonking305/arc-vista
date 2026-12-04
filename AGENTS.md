# ArcVista 纲领

## 模块依赖只能来自生态圈

ArcVista 的功能模块：

- 概览（overview）
- 系统画像（portrait）
- 代码图谱（code graph）
- 规范（conventions）
- 业务 Wiki（wiki）
- 工作流（workflow）

**所有这些模块需要插件能力时，只能从 ArcVista 生态圈解析对应的已安装插件。**

生态圈的安装根目录是：

```text
~/.dsh/arcvista/packages/<plugin>/<version>/
```

插件来源由平台清单 `platform/web/public/plugins/manifest.json` 决定，安装由生态圈编排。

## 模块与插件是多对多关系

- 一个模块可以依赖多个插件；
- 一个插件可以服务多个模块；
- 模块不得假定某个插件只属于自己；
- 调用方不得把插件实现复制到模块目录里。

模块只声明所需能力，生态圈负责把能力解析到具体插件和版本。

## 禁止的解析方式

- 禁止在调用点硬编码 `plugin/skills/...`、`plugin/subplugins/...` 或 `node_modules/...` 作为运行时插件路径；
- 禁止插件缺失时静默使用空内容、旧路径或内置副本继续执行；
- 禁止把“平台构建源目录”当作生产运行时来源；
- 插件缺失、版本不兼容或入口缺失时，必须明确报错并引导用户去生态圈安装。

开发/测试环境可以回退到 `platform/subplugins/` 构建源，但生产运行时必须先查生态圈安装目录。

## 当前已知能力示例

- 系统画像：Archify
- 代码图谱：Graphify
- 工作流：Comet / OpenSpec（以及 Superpowers 的相关能力）
- 概览、规范、业务 Wiki 的插件能力仍需按本纲领补齐；在这些模块尚未插件化前，不得再新增硬编码插件路径。

## 实现约束

- 统一通过子插件服务解析安装目录、版本和能力；
- 一个插件升级不能破坏其他模块；
- 插件可以卸载或替换，模块必须能在缺失时明确降级/报错；
- 项目内的产物（如 `.arcvista/`、`graphify-out/`、Comet change 文件）可以作为输入，但解析、渲染和 schema 必须来自生态圈插件。
