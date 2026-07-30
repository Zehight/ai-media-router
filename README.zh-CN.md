# AI Media Router

[![CI](https://github.com/Zehight/ai-media-router/actions/workflows/ci.yml/badge.svg)](https://github.com/Zehight/ai-media-router/actions/workflows/ci.yml)
[![Release Packages](https://github.com/Zehight/ai-media-router/actions/workflows/release.yml/badge.svg)](https://github.com/Zehight/ai-media-router/actions/workflows/release.yml)
[![Deploy Docs Site](https://github.com/Zehight/ai-media-router/actions/workflows/pages.yml/badge.svg)](https://github.com/Zehight/ai-media-router/actions/workflows/pages.yml)
[![npm version](https://img.shields.io/npm/v/%40miragari%2Fai-media-router)](https://www.npmjs.com/package/@miragari/ai-media-router)

[English README](./README.md) · [中文文档入口](./docs/zh-CN/getting-started.md) · [Provider 开发文档](./packages/providers/README.md) · [GitHub Pages](https://zehight.github.io/ai-media-router/)

用一套 TypeScript API，通过内置直接 HTTP 适配器覆盖部分 OpenAI 图片/视频、Gemini 图片、Qwen/Wan 视频、火山 Doubao/Seedance、HappyHorse 以及你自己的媒体生成 provider 工作流。

AI Media Router 适合不想把图片/视频生成逻辑散落在各家 SDK、webhook、轮询、尺寸规则和结果结构里的产品团队。

## 为什么装它

- 换 provider 时不用重写业务层
- 同一套生命周期覆盖同步图片 API 和异步视频任务
- 统一尺寸、批量拆分、轮询、取消和输出资产结构
- 跨 provider 稳定字段放在 `input` / `options`，原生私有参数放在 `providerOptions`
- 可以用和内置 provider 相同的插件合约接入私有或区域 provider

## 内置 Provider

| Provider | 内置模型 | 当前最适合 |
| --- | --- | --- |
| OpenAI | `gpt-image-1`、`gpt-image-1-mini`、`gpt-image-1.5`、`gpt-image-2`、`sora-2`、`sora-2-pro` | 部分官方图片生成/编辑与文生视频工作流 |
| Google | Gemini 图片模型 | 部分 Gemini Interactions API 图片生成工作流 |
| Google Veo | Veo 3.1 preview 视频模型 | 部分 Gemini `predictLongRunning` 视频生成工作流 |
| Qwen / Wan | Qwen 图片模型、`wan2.7` | 文生图、图片编辑、文/图生视频 |
| 火山 Doubao | Seedream、Seedance 模型 | 国内区域图片和视频生成工作流 |
| HappyHorse | `happy-horse` | 通过自定义 provider facade 进行视频生成和编辑 |

音频和 3D 的请求合约已经可用于自定义 provider。当前内置适配主要聚焦图片和视频工作流。

## 包结构

- `@miragari/ai-media-router-core`：共享类型、校验、尺寸系统、错误模型、provider 合约
- `@miragari/ai-media-router-client`：路由客户端、轮询、批量、profile、默认值系统
- `@miragari/ai-media-router`：内置 provider 以及 `createMediaRouter()`

## 安装

```bash
npm install @miragari/ai-media-router
```

如果你只想按层接入：

```bash
npm install @miragari/ai-media-router-core @miragari/ai-media-router-client
```

## 快速开始

```ts
import { createMediaRouter } from "@miragari/ai-media-router"

const client = createMediaRouter({
  provider: "openai",
  providers: {
    openai: process.env.OPENAI_API_KEY!,
  },
  image: {
    model: "gpt-image-1",
  },
})

const result = await client.generateImage({
  prompt: "一张极简风格的白色台灯产品图",
  width: 1024,
  height: 1024,
  quality: "high",
})

console.log(result.asset)
```

## 真实 Provider 示例

### Qwen 文生图

```ts
const qwen = createMediaRouter({
  provider: "qwen",
  providers: {
    qwen: process.env.DASHSCOPE_API_KEY!,
  },
  image: {
    model: "qwen-image-2.0",
  },
})

await qwen.generateImage({
  prompt: "一张白色台灯的电商主图，干净背景",
  width: 1328,
  height: 1328,
  count: 2,
})
```

### Wan 视频生成

```ts
const video = createMediaRouter({
  provider: "qwen",
  providers: {
    qwen: process.env.DASHSCOPE_API_KEY!,
  },
  video: {
    model: "wan2.7",
    duration: 5,
    quality: "high",
  },
})

const job = await video.createVideo({
  prompt: "镜头缓慢推向一盏放在胡桃木桌面的哑光白色台灯",
  width: 1280,
  height: 720,
})

const result = await video.wait(job)
console.log(result.assets)
```

## 统一参数模型

AI Media Router 把稳定字段放在 `input` 和 `options` 里，把 provider 自有且不稳定的开关放进 `providerOptions`。

- 图片：`prompt`、`negativePrompt`、`images`、`mask`、`width`、`height`、`count`、`seed`、`quality`、`outputFormat`
- 视频：`prompt`、`image`、`images`、`video`、`videos`、`audio`、`duration`、`fps`、`mode`、`quality`
- 音频：`prompt`、`text`、`audio`、`audios`、`duration`、`voice`、`format`、`sampleRate`
- 3D：`prompt`、`images`、`model`、`format`、`quality`、`texture`

## 内置 Provider 示例

```ts
import { createMediaRouter } from "@miragari/ai-media-router"

const client = createMediaRouter({
  providers: {
    openai: process.env.OPENAI_API_KEY!,
    qwen: process.env.DASHSCOPE_API_KEY!,
  },
  profiles: {
    thumbnail: {
      type: "image",
      width: 1024,
      height: 1024,
      quality: "high",
    },
    teaserVideo: {
      type: "video",
      provider: "qwen",
      model: "wan2.7",
      options: { duration: 5 },
    },
  },
})
```

## 文档导航

- 中文快速开始：[docs/zh-CN/getting-started.md](./docs/zh-CN/getting-started.md)
- English quick start：[docs/en/getting-started.md](./docs/en/getting-started.md)
- Provider 兼容性：[docs/zh-CN/provider-compatibility.md](./docs/zh-CN/provider-compatibility.md) · [English](./docs/en/provider-compatibility.md)
- 发布流程：[docs/zh-CN/releasing.md](./docs/zh-CN/releasing.md)
- Provider 开发指南：[packages/providers/README.md](./packages/providers/README.md)
- 本地 SDK Tester：[examples/sdk-tester](./examples/sdk-tester) —— 使用 `pnpm --filter @miragari/sdk-tester dev` 启动；provider 配置保存在浏览器 localStorage，切勿携带凭证部署。
- 仓库协作说明：[CONTRIBUTING.md](./CONTRIBUTING.md)

## 仓库结构

```text
packages/
  core/        协议与校验层
  client/      路由与运行时层
  providers/   内置 provider 与工厂函数
examples/
  basic/       最小使用示例
  sdk-tester/  本地浏览器 SDK 测试台
site/          GitHub Pages 静态站点
docs/          中英双语文档
```

## Release 机制

仓库已经补齐：

- GitHub Actions CI
- GitHub Pages 部署
- 基于 Changesets 的 npm 包发布流程

维护者发布时可以执行：

```bash
pnpm changeset
pnpm version-packages
pnpm release:publish
```

## 许可证

本项目采用 [MIT License](./LICENSE) 开源。
