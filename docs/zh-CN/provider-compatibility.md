# Provider 兼容性

AI Media Router 为部分官方 REST 工作流提供**直接 HTTP 适配器**。这些适配器不依赖供应商 JavaScript SDK，也不是 OpenAI 兼容代理适配器。provider 包只暴露已经由适配器测试覆盖的请求形态。

> 最近核对：2026-07-30。供应商 API 和模型可用性会因账号、区域和上游发布而变化；请以链接的官方文档为准。

## OpenAI

- **API 地址：**`https://api.openai.com/v1`
- **认证方式：**`Authorization: Bearer $OPENAI_API_KEY`
- **官方文档：**[Images](https://developers.openai.com/api/reference/resources/images)、[Videos](https://developers.openai.com/api/reference/resources/videos)

| 工作流 | 内置模型 | 支持的输入与选项 | 该适配器未实现 |
| --- | --- | --- | --- |
| 图片生成 | `gpt-image-1`、`gpt-image-1-mini`、`gpt-image-1.5`、`gpt-image-2` | prompt、`count`（1–10）、文档中的图片尺寸、quality、output format、provider 原生图片参数 | DALL·E 模型、流式事件 |
| 图片编辑/参考图 | 同上 GPT Image 模型 | prompt、最多 16 张图片参考、可选 mask；URL 和内联 base64/bytes 会映射为官方 JSON `image_url` 引用 | 本地文件上传与 OpenAI Files API 生命周期 |
| 文生视频 | `sora-2`、`sora-2-pro` | prompt、`4`/`8`/`12` 秒时长、官方横竖尺寸、轮询、取消、内容下载 | 视频编辑、延长、remix、角色 API、源媒体输入 |

## Google Gemini

- **API 地址：**`https://generativelanguage.googleapis.com/v1beta`
- **认证方式：**`x-goog-api-key: $GOOGLE_API_KEY`（router 也识别 `GEMINI_API_KEY`）
- **API 路线：**[Interactions API](https://ai.google.dev/gemini-api/docs/image-generation)。Google 推荐其用于当前图片生成能力。

| 工作流 | 内置模型 | 支持的输入与选项 | 该适配器未实现 |
| --- | --- | --- | --- |
| 图片生成/参考图 | `gemini-3.1-flash-lite-image`、`gemini-3.1-flash-image`、`gemini-3-pro-image`、旧版 `gemini-2.5-flash-image` | prompt 和内联 base64/bytes 参考图、支持的宽高比与图片尺寸档位 | Gemini Files API 上传、任意 URL 或本地路径参考图、Search grounding、视频转图片、连续 interaction 状态 |

`count > 1` 使用 router 端的拆分请求，并非 provider 原子批处理。每个结果都可能独立成功或失败，且按独立 provider 请求计费。

## Google Veo

- **内置 provider ID：**`google-veo`
- **API 地址：**`https://generativelanguage.googleapis.com/v1beta`
- **认证方式：**`x-goog-api-key: $GOOGLE_API_KEY`（router 也识别 `GEMINI_API_KEY`）
- **API 路线：**[Veo `predictLongRunning`](https://ai.google.dev/gemini-api/docs/veo)，与 Gemini 图片 Interactions API 分离。

| 工作流 | 内置模型 | 支持的输入与选项 | 该适配器未实现 |
| --- | --- | --- | --- |
| 异步视频生成 | `veo-3.1-generate-preview`、`veo-3.1-fast-generate-preview`、`veo-3.1-lite-generate-preview` | prompt、内联 base64/bytes 首帧、可选末帧、非 Lite 模型最多 3 张参考图、`16:9`/`9:16`、4/6/8 秒、模型允许时的 720p/1080p/4k | Google Files API 上传、任意 URL/本地文件输入、音频输入、视频延长、取消、Veo 3.1 preview 之外的模型 |

适配器会轮询 Google 长任务，并使用 API key 下载完成视频的字节。Veo 结果文件有上游保留期限，生成后应尽快下载并持久化。

## 验证策略

- 常规测试使用确定性的 HTTP harness，不生成付费媒体，也不需要 provider 凭据。
- 当前仓库不会在 PR CI 中发起真实 provider 请求。发布前，维护者应针对受上游协议变化影响的适配器/模型，使用凭据和预算上限执行手动 smoke test。
- 新增官方支持的 provider 操作前，必须先增加请求与响应的契约测试，之后才能在此处或 README 宣传。

## 自定义 provider 与未覆盖工作流

如需 provider proxy、区域端点、文件上传、旧版 Gemini `generateContent` API，或本矩阵未列出的 provider 能力，请使用 `defineHttpProvider()` 或自定义 `ProviderPlugin`。参见 [provider 编写指南](../../packages/providers/README.md)。
