# @miragari/ai-media-router-client

## 0.3.2

### Patch Changes

- Complete the production adapter contract with unified error redaction across
  core/client/provider layers, upstream request correlation, strict async status
  handling, provider-or-requested usage normalization, output expiry mapping,
  and expanded per-provider regression coverage.
- Updated dependencies
  - @miragari/ai-media-router-core@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies
  - @miragari/ai-media-router-core@0.3.1

## 0.3.0

### Minor Changes

- Harden provider adapters for production use with request deadlines and cancellation, idempotency-key propagation, normalized usage metadata, correlation IDs, retry-aware polling, and redacted diagnostics.

### Patch Changes

- Updated dependencies
  - @miragari/ai-media-router-core@0.3.0

## 0.2.2

### Patch Changes

- Refresh package metadata and README positioning for router runtime discovery.

## 0.2.1

### Patch Changes

- Bind the default global fetch before exposing it to provider runtimes, which fixes browser environments where calling an unbound `window.fetch` throws `Illegal invocation`.

## 0.2.0

### Minor Changes

- Rename the public package family and repository branding to AI Media Router for better discoverability.

### Patch Changes

- Updated dependencies
  - @miragari/ai-media-router-core@0.2.0

## 0.1.1

### Patch Changes

- Republish packages with MIT license metadata and refreshed public repository documentation.
- Updated dependencies
  - @miragari/ai-media-router-core@0.1.1
