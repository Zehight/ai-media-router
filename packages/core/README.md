# @miragari/ai-media-router-core

Shared protocol, validation, dimension, and provider-contract primitives for
AI Media Router.

## Install

```bash
npm install @miragari/ai-media-router-core
```

## What this package includes

- request and result types for image, video, audio, and 3D workflows
- provider plugin contracts used by built-in and custom adapters
- dimension helpers for provider size, aspect ratio, and resolution mapping
- validation helpers for request shape and provider capabilities
- normalized error primitives for consistent app handling

## Typical use case

Use this package when you are building your own router shell, provider plugin,
or internal tooling on top of MediaRouter concepts. Most app integrations should
start with `@miragari/ai-media-router`.

## Related docs

- Repository overview: <https://github.com/Zehight/ai-media-router>
- English docs: <https://github.com/Zehight/ai-media-router/blob/main/docs/en/getting-started.md>
- 中文文档: <https://github.com/Zehight/ai-media-router/blob/main/docs/zh-CN/getting-started.md>
