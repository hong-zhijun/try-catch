# AGENTS.md

给参与本项目开发的 AI 看的工程约定。开工前必须通读本文件。需求和规则以负责人在对话里说的为准，现有行为以代码和测试为准。

## 项目是什么

Try Catch：几个程序员同事上班摸鱼玩的网页收集游戏，类宝可梦玩法，程序员梗题材。当前阶段是 v0.3 社交：加后端服务、账号、云存档、异步 PvP、交换、排行、广播、协作捕捉。

## 硬规则

1. **不许自己编业务规则。** 负责人没说清的地方，用最简单、可配置的做法先实现，在代码里标 `// TODO(规则待定): 说明`，并在汇报里列出。
2. **不许修改** `AGENTS.md`。发现规矩有问题，写进汇报。
3. **不许擅自加依赖。** 只能用 `package.json` 里已有的包。确实需要别的包，停下来在汇报里说明理由。
4. **时间只走游戏时钟。** 业务代码里不许直接调用 `Date.now()`、`new Date()`（无参）、`performance.now()` 取当前时间，统一用 `src/core/clock.ts`。动画插值这类纯表现用途除外。
5. **随机数只走随机数源。** 业务代码里不许直接调用 `Math.random()`，统一用 `src/core/rng.ts`，测试里注入固定种子。
6. **`src/core/` 是纯逻辑。** 不许 import React、Phaser、Zustand，不许访问 DOM、`window`、`localStorage`、`fetch`，不许 import Node 模块。需要这些的部分通过参数或接口注入。`src/core/` 和 `src/data/` 同时被前端和服务端使用。
   服务端代码（`server/`）可以用 Node 模块，但同样只通过注入的时钟和随机数取时间和随机数（入口文件里创建系统时钟）；不许 import `src/state/`、`src/ui/`、`src/game/`、`src/net/`。
7. **配置驱动。** 精灵数据、刷新参数、捕捉参数、时段表都放在 `src/data/`。逻辑里不许写死精灵编号；特殊机制通过精灵配置里的 `special` 字段识别。
8. **样式只用样式变量。** 颜色、字号、间距、圆角、阴影一律用 `src/ui/theme.ts` 定义、注入到 `:root` 的 CSS 变量（Phaser 里直接用 `theme.ts` 的值）。不许在组件里写死色值或像素字号。界面长相照现有页面的风格来，写新界面前先看 `src/ui/components/` 里有没有现成组件。提示和弹窗只能用公共的 Toast 和 Modal 组件，不许用 `alert`、`confirm` 或另写一套。
9. **电脑和手机都要能用。** 断点 768px，最小宽度 360px，手机端点击区域至少 44px。每个界面写完都要在两种宽度下看一遍。
10. **不做任务范围外的事。** 不顺手重构、不加没要求的功能、不提前实现后续里程碑。
11. **不提交 git。** 提交由主会话在检查通过后进行。
12. **推送前写更新日志。** 每次推送代码前，都要在 `src/data/changelog.json` 最前面加一条这次的更新（日期、一句话标题、几条写给玩家看的白话），或者改最新的那一条。「更新日志」弹窗显示最近 3 条（电脑在顶栏，手机在玩法说明底部）。只改了说明、部署脚本这类玩家看不到的东西可以不写。
13. **不许写描述性副标题。** 页面、区块、弹窗里不许放解释规则或用法的说明段落、小字副标题（例如「归档换复用点，复用点在领用处兑换……每种至少留一只……」）。要让人一眼看懂怎么用，靠交互和设计：不能点的按钮置灰，原因写在按钮的悬停提示或点了以后的提示里；数量、代价直接写在按钮或标签上；会发生什么在确认框里列出来。规则只在「玩法」说明里集中讲。

## 技术栈与命令

- Node 22、npm、TypeScript 严格模式（不许用 `any`，确实需要时用 `unknown` 再收窄）
- Vite + React + Phaser + Zustand，测试用 Vitest，样式用 CSS Modules

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 本地前端开发服务器（`/api` 转给后端） |
| `npm run dev:server` | 本地后端（端口 8790，数据库 `data/dev.db`） |
| `npm start` | 生产模式：一个进程同时提供页面和接口（先 `npm run build`） |
| `npm run build` | 生产构建（前端 `dist/`，后端 `dist-server/`） |
| `npm run typecheck` | 类型检查 |
| `npm run lint` | ESLint |
| `npm test` | Vitest 单次运行 |
| `npm run gen:placeholders` | 生成占位图 |

## 目录结构

```
src/
  data/          配置：精灵、时段表、刷新参数、捕捉参数
  core/          纯逻辑：时钟、随机数、刷新、捕捉判定、个体生成、存档
  state/         Zustand 全局状态
  ui/
    theme.ts     样式变量的唯一来源
    components/  公共组件（Button、FileCard、Toast、Modal 等）
    pages/       页面
  game/          Phaser 场景
  net/           前端联网：接口调用、存档同步、轮询（只有这里能用 fetch）
  shared/        前后端共用的接口类型（纯类型和纯函数）
server/          后端：HTTP 路由、SQLite、服务端业务（v0.3 起）
deploy/          部署包：systemd、nginx 示例、部署步骤
public/assets/
  creatures/     精灵立绘 {编号}.webp，512×512
  bg/            场景背景 {名称}.webp，1600×900
  fx/            特效贴图（v0.2）
scripts/         占位图生成、美术后处理（用 tsx 运行）
```

`public/assets/...` 下的文件，运行时 URL 为 `/assets/...`。

## 命名

- 代码标识符、文件名用英文；界面文案用中文；注释可以用中文
- React 组件文件 `PascalCase.tsx`，其他文件 `kebab-case.ts`，测试文件与被测文件同目录，命名 `*.test.ts`
- 固定标识符：

| 类别 | 标识符 |
| --- | --- |
| 族群 | `bug` Bug 系、`stack` 技术栈系、`office` 办公物件系、`life` 续命系、`mystic` 玄学系 |
| 稀有度 | `debug`、`info`、`warn`、`error`、`fatal` |
| 地点 | `workspace` 工位区、`server-room` 机房、`meeting-room` 会议室、`pantry` 茶水间、`rooftop` 天台 |
| 体型 | `small`、`medium`、`large` |
| 精灵 | 三位数字字符串，例如 `'001'` |

## 完成标准与汇报

完成前必须：`npm run typecheck`、`npm run lint`、`npm test` 全部通过，`npm run build` 能成功。

汇报按以下格式：

1. **做了什么**：对照要求逐条说明
2. **文件清单**：新增和修改的文件
3. **偏离与待定**：和要求不一致的地方、所有 `TODO(规则待定)`
4. **怎么验证**：打开哪个页面、点什么、应该看到什么
