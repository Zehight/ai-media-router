# @miragari/ai-media-router-core

## 0.3.2

### Patch Changes

- Complete the production adapter contract with unified error redaction across
  core/client/provider layers, upstream request correlation, strict async status
  handling, provider-or-requested usage normalization, output expiry mapping,
  and expanded per-provider regression coverage.

## 0.3.1

### Patch Changes

- Harden every built-in provider adapter with explicit production capability
  contracts, safe transport-only HTTP paths, response raw-data redaction,
  provider usage/request-ID mapping, strict unknown-state handling, and a
  cross-provider contract test matrix.

## 0.3.0

### Minor Changes

- Harden provider adapters for production use with request deadlines and cancellation, idempotency-key propagation, normalized usage metadata, correlation IDs, retry-aware polling, and redacted diagnostics.

## 0.2.1

### Patch Changes

- Refresh package metadata and README positioning for provider authors and search discoverability.

## 0.2.0

### Minor Changes

- Rename the public package family and repository branding to AI Media Router for better discoverability.

## 0.1.1

### Patch Changes

- Republish packages with MIT license metadata and refreshed public repository documentation.
