import type { DimensionCapabilities } from "./dimensions.js"
import type {
  GenerationJob,
  GenerationRequest,
  GenerationResult,
  GenerationStatus,
  GenerationUsage,
  MediaRouterError,
  MediaType,
  ResolvedDimensions,
} from "./types.js"

export type AuthDefinition =
  | { type: "bearer"; header?: string }
  | { type: "api-key"; in?: "header"; header: string }
  | { type: "api-key"; in: "query"; query: string }
  | { type: "none" }

export type ModelMode =
  | "text-to-image"
  | "image-to-image"
  | "text-to-video"
  | "image-to-video"
  | "video-to-video"
  | "audio-to-video"

export type CountCapability = {
  supported: boolean
  max?: number
  strategy?: "native" | "split"
}

/**
 * Explicit operational guarantees made by a provider facade. These describe
 * adapter behaviour, not product billing policy: callers still own durable
 * deduplication, ledger writes, and retry decisions after an unknown submit.
 */
export type ProductionAdapterCapabilities = {
  idempotency: {
    /** Whether the upstream API has a documented idempotency primitive. */
    supported: boolean
    /** Where a supported caller key is forwarded. */
    transport?: "header" | "body"
    field?: string
  }
  /** Whether the facade exposes an upstream cancellation request. */
  cancellation: boolean
  /** Whether usage is provider-reported, request-derived, mixed, or unavailable. */
  usage: NonNullable<GenerationUsage["source"]> | "provider-or-requested" | "unknown"
  /** Whether output URL expiry is supplied by the upstream response. */
  outputUrlExpiry: "provider" | "unknown"
  /** How the adapter correlates its request with an upstream request. */
  tracing: {
    /** Whether the router request ID is sent to the provider, and where. */
    callerRequestId: false | { transport: "header"; field: string }
    /** Where the adapter can extract a provider request ID when it is exposed. */
    providerRequestId: "header" | "body" | "both" | "unknown"
  }
}

export type ModelDefinition = {
  id: string
  type: MediaType
  /** @deprecated Use capabilities.actions to describe supported request shapes. */
  modes?: ModelMode[]
  async: boolean
  defaults?: {
    options?: Record<string, unknown>
    providerOptions?: Record<string, unknown>
  }
  capabilities?: {
    actions?: Record<
      string,
      {
        description?: string
        consumes?: string[]
      }
    >
    dimensions?: DimensionCapabilities
    count?: CountCapability
    maxImages?: number
    maxVideos?: number
    maxAudios?: number
    durations?: number[]
    fps?: number[]
    supportsSeed?: boolean
    production?: ProductionAdapterCapabilities
  }
}

export type ProviderInstanceConfig = {
  plugin: string
  baseURL?: string
  apiKey?: string
  auth?: AuthDefinition
  headers?: Record<string, string>
  models?: Record<string, Partial<ModelDefinition>>
  options?: Record<string, unknown>
  request?: {
    timeoutMs?: number
  }
}

export type ProviderRequestControl = {
  timeoutMs?: number
  signal?: AbortSignal
}

export type ProviderRuntimeContext = {
  provider: string
  providerId: string
  plugin: ProviderPlugin
  config: ProviderInstanceConfig
  fetch: typeof fetch
  requestControl?: ProviderRequestControl
  resolved: {
    dimensions?: ResolvedDimensions
  }
}

export type ProviderCreateContext = ProviderRuntimeContext & {
  request: GenerationRequest
  model: ModelDefinition
  requestId: string
  idempotencyKey?: string
}

export type ProviderPollContext = ProviderRuntimeContext & {
  job: GenerationJob
}

export type ProviderCancelContext = ProviderRuntimeContext & {
  job: GenerationJob
}

export type ProviderCreateOutput =
  | { kind: "completed"; result: GenerationResult }
  | { kind: "pending"; job: GenerationJob }

export type ProviderDriver = {
  create: (context: ProviderCreateContext) => Promise<ProviderCreateOutput>
  poll?: (context: ProviderPollContext) => Promise<GenerationJob>
  cancel?: (context: ProviderCancelContext) => Promise<void>
  normalizeError?: (
    error: unknown,
    context: {
      request?: GenerationRequest
      job?: GenerationJob
      runtime: ProviderRuntimeContext
    },
  ) => MediaRouterError
}

export type ProviderPlugin = {
  id: string
  displayName: string
  baseURL?: string
  auth?: AuthDefinition
  defaultModels?: Partial<Record<MediaType, string>>
  models: Record<string, ModelDefinition>
  driver: ProviderDriver
}

export function defineProvider(plugin: ProviderPlugin): ProviderPlugin {
  return plugin
}

export function resolveModelDefinition(
  plugin: ProviderPlugin,
  config: ProviderInstanceConfig,
  modelId: string,
): ModelDefinition | undefined {
  const base = plugin.models[modelId]
  if (!base) return undefined
  const override = config.models?.[modelId]
  if (!override) return base
  return {
    ...base,
    ...override,
    defaults: {
      ...base.defaults,
      ...override.defaults,
    },
    capabilities: {
      ...base.capabilities,
      ...override.capabilities,
    },
  }
}

export function mapProviderStatus(
  status: string | undefined,
  statusMap: Record<string, GenerationStatus> | undefined,
): GenerationStatus {
  if (!status) return "running"
  return statusMap?.[status] ?? "running"
}
