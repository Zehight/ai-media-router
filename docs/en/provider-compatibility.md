# Provider Compatibility

AI Media Router ships **direct HTTP adapters** for selected official provider REST workflows. These adapters do not use the providers' JavaScript SDKs and are not OpenAI-compatible proxy adapters. The provider package deliberately exposes only request shapes covered by its adapter tests.

> Last reviewed: 2026-07-30. Provider APIs and model availability vary by account, region, and upstream release. Use the linked official documentation as the source of truth.

## OpenAI

- **API base URL:** `https://api.openai.com/v1`
- **Authentication:** `Authorization: Bearer $OPENAI_API_KEY`
- **Official references:** [Images](https://developers.openai.com/api/reference/resources/images), [Videos](https://developers.openai.com/api/reference/resources/videos)

| Workflow | Built-in models | Supported inputs and options | Not implemented by this adapter |
| --- | --- | --- | --- |
| Image generation | `gpt-image-1`, `gpt-image-1-mini`, `gpt-image-1.5`, `gpt-image-2` | prompt, `count` (1–10), documented image size, quality, output format, provider-native image options | DALL·E models, streaming events |
| Image editing/reference | same GPT Image models | prompt, up to 16 image references, optional mask; URL and inline base64/bytes inputs become documented JSON `image_url` references | Local file upload and OpenAI Files API lifecycle |
| Text-to-video | `sora-2`, `sora-2-pro` | prompt, `4`, `8`, or `12` second duration; documented portrait/landscape sizes; polling, cancellation, and content download | Video edits, extensions, remix, character APIs, source media inputs |

## Google Gemini

- **API base URL:** `https://generativelanguage.googleapis.com/v1beta`
- **Authentication:** `x-goog-api-key: $GOOGLE_API_KEY` (the router also recognizes `GEMINI_API_KEY`)
- **API family:** [Interactions API](https://ai.google.dev/gemini-api/docs/image-generation), which Google recommends for current image-generation features.

| Workflow | Built-in models | Supported inputs and options | Not implemented by this adapter |
| --- | --- | --- | --- |
| Image generation/reference | `gemini-3.1-flash-lite-image`, `gemini-3.1-flash-image`, `gemini-3-pro-image`, legacy `gemini-2.5-flash-image` | prompt plus inline base64/bytes reference images, supported aspect ratio and image-size tier | Gemini Files API uploads, arbitrary URL or local-path references, Search grounding, video-to-image, sequential interaction state |

`count > 1` uses router-side request splitting: it is not a provider-native atomic batch. Each result can succeed or fail independently and is billed as an independent provider request.

## Google Veo

- **Built-in provider ID:** `google-veo`
- **API base URL:** `https://generativelanguage.googleapis.com/v1beta`
- **Authentication:** `x-goog-api-key: $GOOGLE_API_KEY` (the router also recognizes `GEMINI_API_KEY`)
- **API family:** [Veo `predictLongRunning`](https://ai.google.dev/gemini-api/docs/veo), which is distinct from the Gemini image Interactions API.

| Workflow | Built-in models | Supported inputs and options | Not implemented by this adapter |
| --- | --- | --- | --- |
| Async video generation | `veo-3.1-generate-preview`, `veo-3.1-fast-generate-preview`, `veo-3.1-lite-generate-preview` | prompt, inline base64/bytes first image, optional last frame, up to 3 reference images for non-Lite models, `16:9`/`9:16`, 4/6/8 seconds, 720p/1080p and 4k where the model permits | Google Files API upload, arbitrary URL/local-file inputs, audio inputs, video extension, cancellation, models outside Veo 3.1 preview |

The adapter polls the Google long-running operation and downloads completed video bytes with the API key. Veo result files have upstream retention limits; download and persist results promptly.

## Validation policy

- The normal test suite uses deterministic HTTP harness tests and does **not** create billable media or require provider credentials.
- This repository currently does not run live provider calls in pull-request CI. Before a release, maintainers should run a credentialed, budget-limited manual smoke test for every adapter/model combination affected by an upstream contract change.
- Any new officially supported provider operation should add a request-and-response contract test before it is listed here or in the README.

## Custom providers and unsupported workflows

Use `defineHttpProvider()` or a custom `ProviderPlugin` for provider proxies, regional endpoints, file-upload workflows, older Gemini `generateContent` APIs, or provider features absent from this matrix. See the [provider authoring guide](../../packages/providers/README.md).
