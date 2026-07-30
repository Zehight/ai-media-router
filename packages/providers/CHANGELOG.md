# @miragari/ai-media-router

## 0.3.2

### Patch Changes

- Complete the production adapter contract with unified error redaction across
  core/client/provider layers, upstream request correlation, strict async status
  handling, provider-or-requested usage normalization, output expiry mapping,
  and expanded per-provider regression coverage.
- Updated dependencies
  - @miragari/ai-media-router-core@0.3.2
  - @miragari/ai-media-router-client@0.3.2

## 0.3.1

### Patch Changes

- Harden every built-in provider adapter with explicit production capability
  contracts, safe transport-only HTTP paths, response raw-data redaction,
  provider usage/request-ID mapping, strict unknown-state handling, and a
  cross-provider contract test matrix.
- Updated dependencies
  - @miragari/ai-media-router-core@0.3.1
  - @miragari/ai-media-router-client@0.3.1

## 0.3.0

### Minor Changes

- Harden provider adapters for production use with request deadlines and cancellation, idempotency-key propagation, normalized usage metadata, correlation IDs, retry-aware polling, and redacted diagnostics.
- 6e3acc8: Add a built-in Google Veo 3.1 preview provider for official asynchronous video generation using text and inline image inputs.

### Patch Changes

- 46727a6: Align built-in OpenAI and Gemini adapters with current documented REST request contracts, refresh model metadata, and document compatibility boundaries.
- Updated dependencies
  - @miragari/ai-media-router-core@0.3.0
  - @miragari/ai-media-router-client@0.3.0

## 0.2.4

### Patch Changes

- Use native provider request formats for OpenAI image edits and Gemini image sizing.

## 0.2.3

### Patch Changes

- Refresh package metadata, provider positioning, and npm README examples for discoverability.

## 0.2.2

### Patch Changes

- Send only `["IMAGE"]` for Gemini image generation `responseModalities` instead of mixing in `"TEXT"`.

## 0.2.1

### Patch Changes

- Bind the default global fetch before exposing it to provider runtimes, which fixes browser environments where calling an unbound `window.fetch` throws `Illegal invocation`.
- Updated dependencies
  - @miragari/ai-media-router-client@0.2.1

## 0.2.0

### Minor Changes

- Rename the public package family and repository branding to AI Media Router for better discoverability.

### Patch Changes

- Updated dependencies
  - @miragari/ai-media-router-core@0.2.0
  - @miragari/ai-media-router-client@0.2.0

## 0.1.1

### Patch Changes

- Republish packages with MIT license metadata and refreshed public repository documentation.
- Updated dependencies
  - @miragari/ai-media-router-core@0.1.1
  - @miragari/ai-media-router-client@0.1.1
