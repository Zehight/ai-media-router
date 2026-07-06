# @miragari/ai-media-router-client

Stateless client runtime for routing media generation requests across provider
plugins. It handles request normalization, profiles, async polling, batch
splitting, and result normalization without bundling any provider adapters.

## Install

```bash
npm install @miragari/ai-media-router-client
```

## What this package includes

- request normalization for image, video, audio, and 3D shapes
- provider registry and runtime context creation
- async polling, wait helpers, and cancellation flow
- image batch splitting when providers cannot create multiple assets natively
- profile and defaults support for repeatable product workflows

## Typical use case

Use `@miragari/ai-media-router-client` when you want the router runtime without the built-in
providers. If you want the batteries-included entrypoint, prefer
`@miragari/ai-media-router`.

## Example

```ts
import { MediaRouter } from "@miragari/ai-media-router-client"
```

## Related docs

- Repository overview: <https://github.com/Zehight/ai-media-router>
- English docs: <https://github.com/Zehight/ai-media-router/blob/main/docs/en/getting-started.md>
- 中文文档: <https://github.com/Zehight/ai-media-router/blob/main/docs/zh-CN/getting-started.md>
