import type { GenerationRequest, GenerationResult, MediaRouterError } from "@miragari/ai-media-router-core"
import { defaultModelFor, testerProviders } from "./providers.js"
import type { TesterHistoryEntry, TesterPreset, TesterProviderMap, TesterState } from "./types.js"

export const STORAGE_KEY = "ai-media-router.sdk-tester.v1"
const HISTORY_LIMIT = 30

function id(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
}

export function defaultProviders(): TesterProviderMap {
  return Object.fromEntries(
    testerProviders.map((provider) => [provider.id, { enabled: false }]),
  )
}

function starterPreset(): TesterPreset {
  const provider = "openai"
  return {
    id: "starter-image",
    name: "图片快速测试",
    type: "image",
    provider,
    model: defaultModelFor(provider, "image") ?? "gpt-image-1",
    action: "generate",
    options: { width: 1024, height: 1024, count: 1, quality: "medium" },
    providerOptions: {},
    runOptions: { dimensionMode: "nearest" },
  }
}

export function defaultState(): TesterState {
  const preset = starterPreset()
  return {
    version: 1,
    providers: defaultProviders(),
    presets: [preset],
    activePresetId: preset.id,
    history: [],
    preferences: { activePanel: "compose", showRaw: true },
  }
}

export function loadState(storage: Storage | undefined = globalThis.localStorage): TesterState {
  if (!storage) return defaultState()
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return defaultState()
    return sanitizeState(JSON.parse(raw))
  } catch {
    return defaultState()
  }
}

export function saveState(state: TesterState, storage: Storage | undefined = globalThis.localStorage): void {
  if (!storage) return
  const sanitized = sanitizeState(state)
  // History entries can carry large base64 assets; when the localStorage
  // quota is exceeded, retry with progressively lighter payloads.
  const candidates = [sanitized, slimHistoryAssets(sanitized), { ...sanitized, history: [] }]
  for (const candidate of candidates) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(candidate))
      return
    } catch {
      continue
    }
  }
}

function slimHistoryAssets(state: TesterState): TesterState {
  return {
    ...state,
    history: state.history.map((entry) => ({
      ...entry,
      job: entry.job
        ? { ...entry.job, raw: undefined, result: entry.job.result ? slimResult(entry.job.result) : undefined }
        : undefined,
      result: entry.result ? slimResult(entry.result) : undefined,
    })),
  }
}

function slimResult(result: GenerationResult): GenerationResult {
  return {
    ...result,
    raw: undefined,
    asset: undefined,
    assets: result.assets.map((asset) => asset.base64 ? { ...asset, base64: undefined } : asset),
  }
}

export function sanitizeState(value: unknown): TesterState {
  const fallback = defaultState()
  if (!isRecord(value) || value.version !== 1) return fallback
  const providers = sanitizeProviders(value.providers)
  const presets = Array.isArray(value.presets)
    ? value.presets.map(sanitizePreset).filter((preset): preset is TesterPreset => Boolean(preset))
    : []
  const safePresets = presets.length ? presets : fallback.presets
  const activePresetId = safePresets.some((preset) => preset.id === value.activePresetId)
    ? value.activePresetId as string
    : safePresets[0].id
  return {
    version: 1,
    providers,
    presets: safePresets,
    activePresetId,
    history: Array.isArray(value.history)
      ? value.history.map(sanitizeHistory).filter((entry): entry is TesterHistoryEntry => Boolean(entry)).slice(0, HISTORY_LIMIT)
      : [],
    preferences: {
      activePanel: value.preferences && isRecord(value.preferences) && ["compose", "providers", "history"].includes(String(value.preferences.activePanel))
        ? value.preferences.activePanel as TesterState["preferences"]["activePanel"]
        : "compose",
      showRaw: !value.preferences || !isRecord(value.preferences) || value.preferences.showRaw !== false,
    },
  }
}

function sanitizeProviders(value: unknown): TesterProviderMap {
  const parsed = isRecord(value) ? value : {}
  return Object.fromEntries(
    testerProviders.map((provider) => {
      const rawConfig = parsed[provider.id]
      const configured: Record<string, unknown> = isRecord(rawConfig) ? rawConfig : {}
      return [provider.id, {
        enabled: configured.enabled === true,
        apiKey: stringOrUndefined(configured.apiKey),
        baseURL: stringOrUndefined(configured.baseURL),
        headers: stringRecord(configured.headers),
        models: isRecord(configured.models) ? configured.models as TesterProviderMap[string]["models"] : undefined,
      }]
    }),
  )
}

function sanitizePreset(value: unknown): TesterPreset | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") return undefined
  if (!isMediaType(value.type) || typeof value.provider !== "string" || typeof value.model !== "string") return undefined
  return {
    id: value.id,
    name: value.name,
    type: value.type,
    provider: value.provider,
    model: value.model,
    action: stringOrUndefined(value.action),
    options: isRecord(value.options) ? value.options : {},
    providerOptions: isRecord(value.providerOptions) ? value.providerOptions : {},
    runOptions: isRecord(value.runOptions) ? value.runOptions : {},
  }
}

function sanitizeHistory(value: unknown): TesterHistoryEntry | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.createdAt !== "string" || !isGenerationRequest(value.request)) return undefined
  return {
    id: value.id,
    createdAt: value.createdAt,
    request: value.request,
    runOptions: isRecord(value.runOptions) ? value.runOptions : undefined,
    job: isRecord(value.job) ? value.job as TesterHistoryEntry["job"] : undefined,
    result: isRecord(value.result) ? value.result as TesterHistoryEntry["result"] : undefined,
    error: isRecord(value.error) ? value.error as MediaRouterError : undefined,
  }
}

export function createHistoryEntry(request: GenerationRequest, runOptions: Record<string, unknown>): TesterHistoryEntry {
  return { id: id("run"), createdAt: new Date().toISOString(), request, runOptions }
}

export function appendHistory(history: TesterHistoryEntry[], entry: TesterHistoryEntry): TesterHistoryEntry[] {
  return [entry, ...history.filter((item) => item.id !== entry.id)].slice(0, HISTORY_LIMIT)
}

export function exportState(state: TesterState, includeCredentials = false): string {
  const copy = structuredClone(state)
  if (!includeCredentials) {
    for (const provider of Object.values(copy.providers)) delete provider.apiKey
  }
  copy.history = copy.history.map((entry) => redact(entry) as TesterHistoryEntry)
  return JSON.stringify(copy, null, 2)
}

export function redact<T>(value: T): T {
  if (Array.isArray(value)) return value.map(redact) as T
  if (!isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).map(([key, nested]) => [
    key,
    /api[-_]?key|authorization|token|secret/i.test(key)
      ? "[redacted]"
      : key === "url" && typeof nested === "string"
        ? redactUrl(nested)
        : redact(nested),
  ])) as T
}

function redactUrl(value: string): string {
  try {
    const url = new URL(value)
    for (const key of [...url.searchParams.keys()]) {
      if (/api[-_]?key|authorization|token|secret|key/i.test(key)) {
        url.searchParams.set(key, "[redacted]")
      }
    }
    return url.toString()
  } catch {
    return value
  }
}

function isGenerationRequest(value: unknown): value is GenerationRequest {
  return isRecord(value) && isMediaType(value.type) && typeof value.provider === "string" && typeof value.model === "string" && isRecord(value.input)
}

function isMediaType(value: unknown): value is TesterPreset["type"] {
  return value === "image" || value === "video" || value === "audio" || value === "model3d"
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined
}

function stringRecord(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
