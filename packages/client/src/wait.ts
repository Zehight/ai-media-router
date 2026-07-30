import {
  createMediaRouterError,
  MediaRouterException,
  normalizeMediaRouterError,
  redactSensitiveData,
  type GenerationJob,
  type GenerationResult,
  type MediaRouterError,
  type PartialFailureMode,
  type ProviderRuntimeContext,
} from "@miragari/ai-media-router-core"
import { reduceBatchTerminalJob } from "./batch.js"
import { normalizeProviderJob } from "./provider-output.js"
import { normalizeFailedJobError, resolveTerminalResult } from "./terminal.js"

export type WaitOptions = {
  timeoutMs?: number
  intervalMs?: number
  /** Per-poll provider HTTP deadline. This is distinct from the overall wait timeout. */
  requestTimeoutMs?: number
  /** Cancels in-flight polling and any subsequent retry delay. */
  signal?: AbortSignal
  retry?: {
    maxAttempts?: number
    initialDelayMs?: number
    maxDelayMs?: number
    jitter?: boolean
  }
  onProgress?: (job: GenerationJob) => void
  onRetry?: (event: {
    job: GenerationJob
    error: MediaRouterError
    attempt: number
    delayMs: number
    nextRetryAt: string
  }) => void
}

export type WaitRuntimeResolver = (provider: string) => ProviderRuntimeContext

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000
const DEFAULT_INTERVAL_MS = 5 * 1000
const DEFAULT_RETRY_ATTEMPTS = 5
const DEFAULT_RETRY_INITIAL_DELAY_MS = 500
const DEFAULT_RETRY_MAX_DELAY_MS = 10_000

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new MediaRouterException(abortedWaitError()))
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, ms)
    const abort = () => {
      clearTimeout(timer)
      reject(new MediaRouterException(abortedWaitError()))
    }
    function done() {
      signal?.removeEventListener("abort", abort)
      resolve()
    }
    signal?.addEventListener("abort", abort, { once: true })
  })
}

function normalizeDelayMs(delayMs: number | undefined, fallbackMs: number): number {
  if (delayMs == null) return fallbackMs
  if (!Number.isFinite(delayMs) || delayMs < 0) return fallbackMs
  return delayMs
}

export async function waitForJob(input: {
  job: GenerationJob
  runtime?: ProviderRuntimeContext
  resolveProvider?: WaitRuntimeResolver
  options?: WaitOptions
}): Promise<GenerationResult> {
  const timeoutMs = input.options?.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const intervalMs = normalizeDelayMs(input.options?.intervalMs, DEFAULT_INTERVAL_MS)
  const retry = normalizeRetryOptions(input.options?.retry)
  const started = Date.now()
  let job = input.job
  let retryAttempt = 0

  if (job.status === "failed" || job.status === "cancelled") {
    resolveTerminalResult(job)
  }
  if (job.children?.length) return waitForBatchJob({ ...input, job })
  const initialResult = resolveTerminalResult(job)
  if (initialResult) return initialResult
  if (!input.runtime) {
    throw new MediaRouterException(
      createMediaRouterError("BAD_REQUEST", "Provider runtime is required", {
        provider: job.provider,
        model: job.model,
      }),
    )
  }
  const poll = input.runtime.plugin.driver.poll
  if (!poll) {
    throw new MediaRouterException(
      createMediaRouterError("BAD_REQUEST", "Provider does not support status polling", {
        provider: job.provider,
        model: job.model,
      }),
    )
  }
  const runtime = withWaitRequestControl(input.runtime, input.options)

  while (Date.now() - started < timeoutMs) {
    throwIfAborted(input.options?.signal)
    try {
      job = normalizeProviderJob(
        await poll({ ...runtime, job }),
        {
          provider: job.provider,
          providerId: job.providerId,
          model: job.model,
          type: job.type,
        },
      )
    } catch (error) {
      const normalized = normalizePollError(error, runtime, job)
      if (Date.now() - started >= timeoutMs) break
      if (!normalized.retryable || retryAttempt >= retry.maxAttempts) {
        throw new MediaRouterException(normalized)
      }
      retryAttempt += 1
      const remainingMs = timeoutMs - (Date.now() - started)
      if (remainingMs <= 0) break
      const delayMs = Math.min(
        retryDelayMs(normalized, retryAttempt, retry),
        remainingMs,
      )
      input.options?.onRetry?.({
        job,
        error: normalized,
        attempt: retryAttempt,
        delayMs,
        nextRetryAt: new Date(Date.now() + delayMs).toISOString(),
      })
      await sleep(delayMs, input.options?.signal)
      continue
    }
    retryAttempt = 0
    if (Date.now() - started >= timeoutMs) break
    input.options?.onProgress?.(job)

    const result = resolveTerminalResult(job)
    if (result) return result

    const remainingMs = timeoutMs - (Date.now() - started)
    if (remainingMs <= 0) break
    await sleep(
      Math.min(normalizeDelayMs(job.pollAfterMs, intervalMs), remainingMs),
      input.options?.signal,
    )
  }

  throw new MediaRouterException(
    createMediaRouterError("TIMEOUT", "Timed out waiting for generation result", {
      provider: job.provider,
      model: job.model,
      retryable: true,
    }),
  )
}

function withWaitRequestControl(
  runtime: ProviderRuntimeContext,
  options: WaitOptions | undefined,
): ProviderRuntimeContext {
  const requestControl = runtime.requestControl ?? {}
  return {
    ...runtime,
    requestControl: {
      ...requestControl,
      timeoutMs: options?.requestTimeoutMs ?? requestControl.timeoutMs,
      signal: options?.signal,
    },
  }
}

function normalizeRetryOptions(options: WaitOptions["retry"]): {
  maxAttempts: number
  initialDelayMs: number
  maxDelayMs: number
  jitter: boolean
} {
  const initialDelayMs = normalizeDelayMs(
    options?.initialDelayMs,
    DEFAULT_RETRY_INITIAL_DELAY_MS,
  )
  const maxDelayMs = Math.max(
    initialDelayMs,
    normalizeDelayMs(options?.maxDelayMs, DEFAULT_RETRY_MAX_DELAY_MS),
  )
  const maxAttempts = Number.isInteger(options?.maxAttempts) && (options?.maxAttempts ?? 0) >= 0
    ? options?.maxAttempts ?? DEFAULT_RETRY_ATTEMPTS
    : DEFAULT_RETRY_ATTEMPTS
  return {
    maxAttempts,
    initialDelayMs,
    maxDelayMs,
    jitter: options?.jitter ?? true,
  }
}

function retryDelayMs(
  error: MediaRouterError,
  attempt: number,
  retry: ReturnType<typeof normalizeRetryOptions>,
): number {
  const exponential = Math.min(
    retry.maxDelayMs,
    retry.initialDelayMs * 2 ** (attempt - 1),
  )
  const withJitter = retry.jitter ? Math.round(exponential * (0.5 + Math.random() * 0.5)) : exponential
  return Math.max(withJitter, error.retryAfterMs ?? 0)
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new MediaRouterException(abortedWaitError())
}

function abortedWaitError(): MediaRouterError {
  return createMediaRouterError("ABORTED", "Waiting for generation was aborted", {
    provider: "router",
    retryable: false,
  })
}

function normalizePollError(
  error: unknown,
  runtime: ProviderRuntimeContext,
  job: GenerationJob,
): MediaRouterError {
  const fallback = { provider: job.provider, model: job.model }
  const normalized = normalizeMediaRouterError(error, fallback)
  if (normalized) return sanitizeError(normalized)
  const custom = runtime.plugin.driver.normalizeError?.(error, { job, runtime })
  const normalizedCustom = normalizeMediaRouterError(custom, fallback)
  if (normalizedCustom) return sanitizeError(normalizedCustom)
  if (custom) return sanitizeError(normalizeFallbackError(custom, fallback))
  return sanitizeError(createMediaRouterError("UNKNOWN", errorMessage(error), {
    provider: fallback.provider,
    model: fallback.model,
    raw: error,
  }))
}

function sanitizeError(error: MediaRouterError): MediaRouterError {
  return { ...error, raw: redactSensitiveData(error.raw) }
}

function normalizeFallbackError(
  error: unknown,
  fallback: { provider: string; model: string },
): MediaRouterError {
  return createMediaRouterError("UNKNOWN", errorMessage(error), {
    provider: fallback.provider,
    model: fallback.model,
    raw: error,
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (
    typeof error === "object" &&
    error &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message
  }
  return "Unknown provider error"
}

async function waitForBatchJob(input: {
  job: GenerationJob
  runtime?: ProviderRuntimeContext
  resolveProvider?: WaitRuntimeResolver
  options?: WaitOptions
}): Promise<GenerationResult> {
  const children = input.job.children ?? []
  const partialFailure = partialFailureMode(input.job)
  const settled = await Promise.all(
    children.map(async (child) => {
      try {
        const runtime =
          child.status === "queued" || child.status === "running"
            ? input.resolveProvider?.(child.provider) ?? input.runtime
            : input.runtime
        const result = await waitForJob({
          job: child,
          runtime,
          resolveProvider: input.resolveProvider,
          options: input.options,
        })
        return { child, result }
      } catch (error) {
        const normalized = normalizeBatchChildError(error, child)
        if (partialFailure === "fail") throw new MediaRouterException(normalized)
        return { child, error: normalized }
      }
    }),
  )
  const completedAt = new Date().toISOString()
  const reduced = reduceBatchTerminalJob({
    job: input.job,
    children: settled.map((item) =>
      "result" in item
        ? { ...item.child, status: "succeeded", result: item.result }
        : { ...item.child, status: "failed", error: item.error },
    ),
    completedAt,
    partialFailure,
    failureMessage:
      partialFailure === "return-successful"
        ? "All batch children failed"
        : "Batch completed without successful assets",
  })
  if (reduced.status === "succeeded" && reduced.result) return reduced.result
  throw new MediaRouterException(
    reduced.error ??
      createMediaRouterError("PROVIDER_ERROR", "Batch completed without successful assets", {
        provider: input.job.provider,
        model: input.job.model,
        raw: settled,
      }),
  )
}

function partialFailureMode(job: GenerationJob): PartialFailureMode {
  return job.providerState?.partialFailure === "return-successful"
    ? "return-successful"
    : "fail"
}

function normalizeBatchChildError(error: unknown, child: GenerationJob): MediaRouterError {
  const fallback = { provider: child.provider, model: child.model }
  const normalized = normalizeMediaRouterError(error, fallback)
  if (normalized) return normalized
  if (child.error) return normalizeFailedJobError({ ...child, status: "failed" })
  return createMediaRouterError("UNKNOWN", errorMessage(error), {
    provider: child.provider,
    model: child.model,
    raw: error,
  })
}
