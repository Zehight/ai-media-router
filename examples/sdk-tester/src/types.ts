import type {
  GenerationJob,
  GenerationRequest,
  GenerationResult,
  MediaRouterError,
  ModelDefinition,
  ProviderInstanceConfig,
  ProviderPlugin,
} from "@miragari/ai-media-router-core"
import type { RunOptions } from "@miragari/ai-media-router-client"

export type TesterMediaType = GenerationRequest["type"]

export type TesterProviderConfig = {
  enabled: boolean
  apiKey?: string
  baseURL?: string
  headers?: Record<string, string>
  models?: Record<string, Partial<ModelDefinition>>
}

export type TesterProviderMap = Record<string, TesterProviderConfig>

export type TesterPreset = {
  id: string
  name: string
  type: TesterMediaType
  provider: string
  model: string
  action?: string
  options: Record<string, unknown>
  providerOptions: Record<string, unknown>
  runOptions: Record<string, unknown>
}

export type TesterHistoryEntry = {
  id: string
  createdAt: string
  request: GenerationRequest
  runOptions?: RunOptions
  job?: GenerationJob
  result?: GenerationResult
  error?: MediaRouterError
}

export type TesterState = {
  version: 1
  providers: TesterProviderMap
  presets: TesterPreset[]
  activePresetId: string
  history: TesterHistoryEntry[]
  preferences: {
    activePanel: "compose" | "providers" | "history"
    showRaw: boolean
  }
}

export type PublicProvider = Pick<ProviderPlugin, "id" | "displayName" | "defaultModels" | "models"> & {
  supportsCancel: boolean
}

export type SdkTesterApiRequest = {
  providers: TesterProviderMap
  request: GenerationRequest
  runOptions?: RunOptions
  job?: GenerationJob
}

export type SdkTesterApiResponse =
  | { ok: true; job: GenerationJob }
  | { ok: true; result: GenerationResult }
  | { ok: true; cancelled: true }
  | { ok: false; error: MediaRouterError }

export function providerInstances(configs: TesterProviderMap): Record<string, ProviderInstanceConfig> {
  return Object.fromEntries(
    Object.entries(configs)
      .filter(([, config]) => config.enabled)
      .map(([provider, config]) => [
        provider,
        {
          plugin: provider,
          apiKey: config.apiKey,
          baseURL: config.baseURL,
          headers: config.headers,
          models: config.models,
        },
      ]),
  )
}
