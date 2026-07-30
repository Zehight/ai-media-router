import type {
  GenerationJob,
  GenerationRequest,
  GenerationResult,
  MediaRouterError,
} from "@miragari/ai-media-router-core"
import type { RunOptions } from "@miragari/ai-media-router-client"
import type { SdkTesterApiResponse, TesterProviderMap } from "./types.js"

async function post(
  path: string,
  body: { providers: TesterProviderMap; request: GenerationRequest; runOptions?: RunOptions; job?: GenerationJob },
): Promise<SdkTesterApiResponse> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const payload = await response.json() as SdkTesterApiResponse
  if (!payload.ok) throw payload.error
  return payload
}

export async function generateJob(input: {
  providers: TesterProviderMap
  request: GenerationRequest
  runOptions?: RunOptions
}): Promise<GenerationResult> {
  const response = await post("/api/sdk/generate", input)
  if ("result" in response) return response.result
  throw new Error("The SDK Tester did not return a generation result")
}

export async function createJob(input: {
  providers: TesterProviderMap
  request: GenerationRequest
  runOptions?: RunOptions
}): Promise<GenerationJob> {
  const response = await post("/api/sdk/create", input)
  if ("job" in response) return response.job
  throw new Error("The SDK Tester did not return a generation job")
}

export async function refreshJob(input: {
  providers: TesterProviderMap
  request: GenerationRequest
  job: GenerationJob
}): Promise<GenerationJob> {
  const response = await post("/api/sdk/status", input)
  if ("job" in response) return response.job
  throw new Error("The SDK Tester did not return a generation job")
}

export async function waitForJob(input: {
  providers: TesterProviderMap
  request: GenerationRequest
  job: GenerationJob
  runOptions?: RunOptions
}): Promise<GenerationResult> {
  const response = await post("/api/sdk/wait", input)
  if ("result" in response) return response.result
  throw new Error("The SDK Tester did not return a generation result")
}

export async function cancelJob(input: {
  providers: TesterProviderMap
  request: GenerationRequest
  job: GenerationJob
}): Promise<void> {
  await post("/api/sdk/cancel", input)
}

export function errorFromUnknown(reason: unknown): MediaRouterError {
  if (isMediaRouterError(reason)) return reason
  return {
    kind: "MediaRouterError",
    code: "UNKNOWN",
    message: reason instanceof Error ? reason.message : "The SDK Tester request failed",
    provider: "sdk-tester",
    retryable: false,
  }
}

function isMediaRouterError(value: unknown): value is MediaRouterError {
  return typeof value === "object" && value !== null && "kind" in value && (value as { kind?: unknown }).kind === "MediaRouterError"
}
