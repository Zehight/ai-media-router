import {
  createMediaRouterError,
  defineProvider,
  redactSensitiveData as redactCoreSensitiveData,
  type GenerationJob,
  type GenerationResult,
  type GenerationStatus,
  type MediaRouterErrorCode,
  type ModelDefinition,
  type ProviderCancelContext,
  type ProviderCreateContext,
  type ProviderCreateOutput,
  type ProviderPlugin,
  type ProviderPollContext,
  type ProviderRuntimeContext,
} from "@miragari/ai-media-router-core"
import {
  providerError,
  statusFrom,
  type MissingStatusStrategy,
  type UnknownStatusStrategy,
} from "./toolkit.js"

export {
  completed,
  completedResult,
  pendingJob,
  pendingProviderJob,
  pendingStatus,
  polledJob,
  providerError,
  statusFrom,
  stripUndefined,
} from "./toolkit.js"
export type { MissingStatusStrategy, UnknownStatusStrategy } from "./toolkit.js"

export type BodySerializationInput<TContext> = {
  body: unknown
  context: TContext
}

type HttpRuntimeContext =
  | ProviderCreateContext
  | ProviderPollContext
  | ProviderCancelContext

export type HttpRequestSpec<TContext> = {
  method?: "GET" | "POST" | "PUT" | "DELETE"
  path: string | ((context: TContext) => string)
  body?: (context: TContext) => unknown
  query?: (context: TContext) => Record<string, string | number | boolean | undefined>
  headers?: (context: TContext) => Record<string, string | undefined>
  /** Provider-specific header used to forward a caller-supplied idempotency key. */
  idempotencyKeyHeader?: string
  /** Provider-specific top-level JSON body field used for an idempotency key. */
  idempotencyKeyBodyField?: string
  /** Provider-specific header used to forward the router request ID. */
  requestIdHeader?: string
  responseType?: "json" | "text" | "arrayBuffer"
  contentType?: string | false
  serializeBody?: (
    input: BodySerializationInput<TContext>,
  ) => BodyInit | undefined | Promise<BodyInit | undefined>
  parseResponse?: (
    input: HttpResponseParseInput<TContext>,
  ) => unknown | Promise<unknown>
  parseError?: (
    input: HttpResponseParseInput<TContext>,
  ) => unknown | Promise<unknown>
}

export type HttpCreateRequestSpec = HttpRequestSpec<ProviderCreateContext>
export type HttpPollRequestSpec = HttpRequestSpec<ProviderPollContext>
export type HttpCancelRequestSpec = HttpRequestSpec<ProviderCancelContext>

export type HttpResponseParseInput<TContext> = {
  response: Response
  text: string
  context: TContext
}

export type HttpResponseMetadata = {
  statusCode: number
  providerRequestId?: string
  retryAfterMs?: number
  contentType?: string
}

export type HttpTransportResponse<T> = {
  data: T
  metadata: HttpResponseMetadata
}

/** Returns a log-safe copy of HTTP diagnostics without credentials or signed URL parameters. */
export const redactSensitiveData = redactCoreSensitiveData

export type HttpOutputHelpers = {
  statusFrom: (
    providerStatus: string | undefined,
    options?: {
      context?: ProviderCreateContext | ProviderPollContext | ProviderCancelContext
      unknownStatus?: UnknownStatusStrategy
      missingStatus?: MissingStatusStrategy
    },
  ) => GenerationStatus
}

export type HttpProviderDefinition<
  TCreateResponse,
  TPollResponse = TCreateResponse,
  TCancelResponse = unknown,
> = {
  id: string
  displayName: string
  baseURL?: string
  auth?: ProviderPlugin["auth"]
  defaultModels?: ProviderPlugin["defaultModels"]
  /** Header used for every create, poll, and cancel request to correlate it upstream. */
  requestIdHeader?: string
  models: Record<string, ModelDefinition>
  statusMap?: Record<string, GenerationStatus>
  unknownStatus?: UnknownStatusStrategy
  missingStatus?: MissingStatusStrategy
  create: {
    request: HttpCreateRequestSpec
    output: (
      response: TCreateResponse,
      context: ProviderCreateContext,
      helpers: HttpOutputHelpers,
      metadata: HttpResponseMetadata,
    ) => ProviderCreateOutput
  }
  poll?: {
    request: HttpPollRequestSpec
    output: (
      response: TPollResponse,
      context: ProviderPollContext,
      helpers: HttpOutputHelpers,
      metadata: HttpResponseMetadata,
    ) => GenerationJob | Promise<GenerationJob>
  }
  cancel?: {
    request: HttpCancelRequestSpec
    output?: (
      response: TCancelResponse,
      context: ProviderCancelContext,
      helpers: HttpOutputHelpers,
      metadata: HttpResponseMetadata,
    ) => void | Promise<void>
  }
}

export function defineHttpProvider<
  TCreateResponse,
  TPollResponse = TCreateResponse,
  TCancelResponse = unknown,
>(
  definition: HttpProviderDefinition<TCreateResponse, TPollResponse, TCancelResponse>,
): ProviderPlugin {
  const helpers = outputHelpers(definition)
  const poll = definition.poll
  const cancel = definition.cancel
  return defineProvider({
    id: definition.id,
    displayName: definition.displayName,
    baseURL: definition.baseURL,
    auth: definition.auth,
    defaultModels: definition.defaultModels,
    models: definition.models,
    driver: {
      async create(context) {
        const response = await requestWithMetadata<TCreateResponse, ProviderCreateContext>(
          context,
          withRequestIdHeader(definition.create.request, definition.requestIdHeader),
        )
        return attachHttpResponseMetadata(
          definition.create.output(response.data, context, helpers, response.metadata),
          context,
          response.metadata,
        )
      },
      poll: poll
        ? async (context) => {
            const response = await requestWithMetadata<TPollResponse, ProviderPollContext>(
              context,
              withRequestIdHeader(poll.request, definition.requestIdHeader),
            )
            return attachHttpResponseMetadata(
              await poll.output(response.data, context, helpers, response.metadata),
              context,
              response.metadata,
            )
          }
        : undefined,
      cancel: cancel
        ? async (context) => {
            const response = await requestWithMetadata<TCancelResponse, ProviderCancelContext>(
              context,
              withRequestIdHeader(cancel.request, definition.requestIdHeader),
            )
            await cancel.output?.(response.data, context, helpers, response.metadata)
          }
        : undefined,
      normalizeError(error, { request, job, runtime }) {
        return providerError(
          error,
          runtime.provider,
          request?.model ?? job?.model,
        )
      },
    },
  })
}

function withRequestIdHeader<TContext extends HttpRuntimeContext>(
  spec: HttpRequestSpec<TContext>,
  requestIdHeader: string | undefined,
): HttpRequestSpec<TContext> {
  return !requestIdHeader || spec.requestIdHeader
    ? spec
    : { ...spec, requestIdHeader }
}

function outputHelpers(
  definition: Pick<
    HttpProviderDefinition<unknown, unknown>,
    "id" | "statusMap" | "unknownStatus" | "missingStatus"
  >,
): HttpOutputHelpers {
  return {
    statusFrom(providerStatus, options) {
      return statusFrom(providerStatus, definition.statusMap, {
        provider: options?.context?.provider ?? definition.id,
        model: contextModel(options?.context),
        unknownStatus: options?.unknownStatus ?? definition.unknownStatus,
        missingStatus: options?.missingStatus ?? definition.missingStatus,
      })
    },
  }
}

function contextModel(
  context:
    | ProviderCreateContext
    | ProviderPollContext
    | ProviderCancelContext
    | undefined,
): string | undefined {
  if (!context) return undefined
  return "request" in context ? context.request.model : context.job.model
}

export function providerUrl(context: ProviderRuntimeContext, path: string): URL {
  if (/^https?:\/\//i.test(path)) return new URL(path)
  const base = context.config.baseURL || context.plugin.baseURL
  if (!base) {
    throw new Error(`Provider ${context.provider} is missing baseURL`)
  }
  return new URL(`${base.replace(/\/$/, "")}/${path.replace(/^\//, "")}`)
}

export function authHeaders(context: ProviderRuntimeContext): Record<string, string> {
  const headers: Record<string, string> = {
    ...(context.config.headers ?? {}),
  }
  const auth = context.config.auth ?? context.plugin.auth ?? { type: "bearer" as const }
  if (auth.type === "bearer" && context.config.apiKey) {
    headers[auth.header ?? "Authorization"] = `Bearer ${context.config.apiKey}`
  }
  if (auth.type === "api-key" && auth.in !== "query" && context.config.apiKey) {
    headers[auth.header] = context.config.apiKey
  }
  return headers
}

export function applyAuthToUrl(context: ProviderRuntimeContext, url: URL): URL {
  const auth = context.config.auth ?? context.plugin.auth ?? { type: "bearer" as const }
  if (auth.type === "api-key" && auth.in === "query" && context.config.apiKey) {
    url.searchParams.set(auth.query, context.config.apiKey)
  }
  return url
}

export async function requestJson<
  T,
  TContext extends HttpRuntimeContext = HttpRuntimeContext,
>(
  context: TContext,
  spec: HttpRequestSpec<TContext>,
): Promise<T> {
  return request<T, TContext>(context, spec)
}

export async function request<
  T,
  TContext extends HttpRuntimeContext = HttpRuntimeContext,
>(
  context: TContext,
  spec: HttpRequestSpec<TContext>,
): Promise<T> {
  return (await requestWithMetadata<T, TContext>(context, spec)).data
}

export async function requestWithMetadata<
  T,
  TContext extends HttpRuntimeContext = HttpRuntimeContext,
>(
  context: TContext,
  spec: HttpRequestSpec<TContext>,
): Promise<HttpTransportResponse<T>> {
  const path = typeof spec.path === "function" ? spec.path(context) : spec.path
  const url = applyAuthToUrl(context, providerUrl(context, path))
  const query = spec.query?.(context)
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value != null) url.searchParams.set(key, String(value))
  }

  const body = applyIdempotencyToBody(spec.body?.(context), context, spec)
  const method = spec.method ?? (body == null ? "GET" : "POST")
  const serializedBody = await serializeRequestBody({ body, context }, spec)
  const contentType =
    spec.contentType === undefined
      ? inferContentType(body, serializedBody)
      : spec.contentType
  const requestControl = requestAbortControl(context)
  try {
    let response: Response
    try {
      response = await context.fetch(url, {
        method,
        headers: {
          ...authHeaders(context),
          ...(serializedBody == null || !contentType ? {} : { "Content-Type": contentType }),
          ...definedHeaders(spec.headers?.(context)),
          ...idempotencyHeader(context, spec),
          ...requestIdHeader(context, spec),
        },
        body: serializedBody,
        signal: requestControl.signal,
      })
    } catch (error) {
      throw createTransportError(error, context, requestControl.timedOut())
    }
    return await parseHttpResponse<T, TContext>(response, context, spec)
  } finally {
    requestControl.dispose()
  }
}

export async function requestBytes<
  TContext extends HttpRuntimeContext = HttpRuntimeContext,
>(
  context: TContext,
  spec: Omit<HttpRequestSpec<TContext>, "responseType" | "parseResponse">,
): Promise<HttpTransportResponse<ArrayBuffer>> {
  return requestWithMetadata<ArrayBuffer, TContext>(context, {
    ...spec,
    responseType: "arrayBuffer",
  })
}

async function parseHttpResponse<
  T,
  TContext extends HttpRuntimeContext = HttpRuntimeContext,
>(
  response: Response,
  context: TContext,
  spec: HttpRequestSpec<TContext>,
): Promise<HttpTransportResponse<T>> {
  const metadata = responseMetadata(response)
  if (!response.ok) {
    const text = await response.text()
    const input = { response, text, context }
    const raw = spec.parseError
      ? await parseWithFallback(() => spec.parseError?.(input), text)
      : parseJsonTextSafe(text)
    const message =
      errorMessageFromRaw(raw) ??
      `Provider request failed with status ${response.status}`
    throw createMediaRouterError(errorCodeFromStatus(response.status, raw), message, {
      provider: context.provider,
      requestId: "request" in context ? context.requestId : context.job.requestId,
      retryable: retryableFromStatus(response.status),
      statusCode: response.status,
      providerRequestId: metadata.providerRequestId ?? providerRequestIdFromRaw(raw),
      retryAfterMs: metadata.retryAfterMs,
      raw: redactSensitiveData(raw),
    })
  }
  if (spec.responseType === "arrayBuffer") {
    return { data: await response.arrayBuffer() as T, metadata }
  }
  const text = await response.text()
  if (spec.responseType === "text") return { data: text as T, metadata }
  const input = { response, text, context }
  if (spec.parseResponse) {
    return {
      data: await spec.parseResponse(input) as T,
      metadata,
    }
  }
  return { data: parseJsonText(text) as T, metadata }
}

function attachHttpResponseMetadata(
  output: ProviderCreateOutput,
  context: HttpRuntimeContext,
  metadata: HttpResponseMetadata,
): ProviderCreateOutput
function attachHttpResponseMetadata(
  output: GenerationJob,
  context: HttpRuntimeContext,
  metadata: HttpResponseMetadata,
): GenerationJob
function attachHttpResponseMetadata(
  output: ProviderCreateOutput | GenerationJob,
  context: HttpRuntimeContext,
  metadata: HttpResponseMetadata,
): ProviderCreateOutput | GenerationJob {
  const inherited = "request" in context
    ? {
        requestId: context.requestId,
        idempotencyKey: context.idempotencyKey,
      }
    : {
        requestId: context.job.requestId,
        idempotencyKey: context.job.idempotencyKey,
      }
  if ("kind" in output) {
    if (output.kind === "completed") {
      return {
        kind: "completed",
        result: withResponseMetadata(output.result, inherited, metadata),
      }
    }
    return {
      kind: "pending",
      job: {
        ...output.job,
        requestId: output.job.requestId ?? inherited.requestId,
        idempotencyKey: output.job.idempotencyKey ?? inherited.idempotencyKey,
        providerRequestId: output.job.providerRequestId ?? metadata.providerRequestId,
      },
    }
  }
  return {
    ...output,
    requestId: output.requestId ?? inherited.requestId,
    idempotencyKey: output.idempotencyKey ?? inherited.idempotencyKey,
    providerRequestId: output.providerRequestId ?? metadata.providerRequestId,
    result: output.result
      ? withResponseMetadata(output.result, inherited, metadata)
      : output.result,
  }
}

function withResponseMetadata(
  result: GenerationResult,
  inherited: { requestId?: string; idempotencyKey?: string },
  metadata: HttpResponseMetadata,
): GenerationResult {
  return {
    ...result,
    requestId: result.requestId ?? inherited.requestId,
    idempotencyKey: result.idempotencyKey ?? inherited.idempotencyKey,
    providerRequestId: result.providerRequestId ?? metadata.providerRequestId,
  }
}

function idempotencyHeader<TContext extends HttpRuntimeContext>(
  context: TContext,
  spec: HttpRequestSpec<TContext>,
): Record<string, string> {
  const header = spec.idempotencyKeyHeader
  if (!("request" in context) || !context.idempotencyKey || !header) {
    return {}
  }
  return { [header]: context.idempotencyKey }
}

function requestIdHeader<TContext extends HttpRuntimeContext>(
  context: TContext,
  spec: HttpRequestSpec<TContext>,
): Record<string, string> {
  const header = spec.requestIdHeader
  const requestId = "request" in context ? context.requestId : context.job.requestId
  return header && requestId ? { [header]: requestId } : {}
}

function applyIdempotencyToBody<TContext extends HttpRuntimeContext>(
  body: unknown,
  context: TContext,
  spec: HttpRequestSpec<TContext>,
): unknown {
  if (
    !("request" in context) ||
    !context.idempotencyKey ||
    !spec.idempotencyKeyBodyField ||
    !isRecord(body)
  ) {
    return body
  }
  return { ...body, [spec.idempotencyKeyBodyField]: context.idempotencyKey }
}

function responseMetadata(response: Response): HttpResponseMetadata {
  return {
    statusCode: response.status,
    providerRequestId: providerRequestIdFromHeaders(response.headers),
    retryAfterMs: retryAfterMs(response.headers.get("retry-after")),
    contentType: response.headers.get("content-type") ?? undefined,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function providerRequestIdFromHeaders(headers: Headers): string | undefined {
  for (const name of ["x-request-id", "request-id", "x-amzn-requestid", "x-guploader-uploadid"]) {
    const value = headers.get(name)
    if (value) return value
  }
  return undefined
}

function providerRequestIdFromRaw(raw: unknown): string | undefined {
  if (!isRecord(raw)) return undefined
  for (const key of ["request_id", "requestId", "request-id"]) {
    const value = raw[key]
    if (typeof value === "string" && value) return value
  }
  const error = raw.error
  if (isRecord(error)) return providerRequestIdFromRaw(error)
  return undefined
}

function retryAfterMs(value: string | null): number | undefined {
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000)
  const timestamp = Date.parse(value)
  if (!Number.isFinite(timestamp)) return undefined
  return Math.max(0, timestamp - Date.now())
}

function requestAbortControl(context: ProviderRuntimeContext): {
  signal?: AbortSignal
  timedOut: () => boolean
  dispose: () => void
} {
  const source = context.requestControl?.signal
  const timeoutMs = context.requestControl?.timeoutMs
  if (!source && (timeoutMs == null || timeoutMs <= 0)) {
    return { signal: undefined, timedOut: () => false, dispose: () => undefined }
  }
  const controller = new AbortController()
  let timedOut = false
  const abortFromSource = () => controller.abort(source?.reason)
  if (source?.aborted) abortFromSource()
  else source?.addEventListener("abort", abortFromSource, { once: true })
  const timer = timeoutMs != null && timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true
        controller.abort()
      }, timeoutMs)
    : undefined
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      if (timer) clearTimeout(timer)
      source?.removeEventListener("abort", abortFromSource)
    },
  }
}

function createTransportError(
  error: unknown,
  context: HttpRuntimeContext,
  timedOut: boolean,
) {
  const isCreate = "request" in context
  const aborted = context.requestControl?.signal?.aborted && !timedOut
  return createMediaRouterError(
    aborted ? "ABORTED" : timedOut ? "TIMEOUT" : isCreate ? "SUBMISSION_UNKNOWN" : "PROVIDER_ERROR",
    aborted
      ? "Provider request was aborted"
      : timedOut
      ? "Provider request timed out"
      : isCreate
        ? "Provider submission outcome is unknown"
        : "Provider request failed before receiving a response",
    {
      provider: context.provider,
      model: contextModel(context),
      retryable: !aborted && (!isCreate || timedOut),
      requestId: isCreate ? context.requestId : context.job.requestId,
      submissionUnknown: isCreate && !timedOut,
      raw: redactSensitiveData(error),
    },
  )
}

async function serializeRequestBody<
  TContext extends HttpRuntimeContext,
>(
  input: BodySerializationInput<TContext>,
  spec: HttpRequestSpec<TContext>,
): Promise<BodyInit | undefined> {
  if (input.body == null) return undefined
  if (spec.serializeBody) return spec.serializeBody(input)
  if (isBodyInit(input.body)) return input.body
  return JSON.stringify(input.body)
}

function inferContentType(
  originalBody: unknown,
  serializedBody: BodyInit | undefined,
): string | false {
  if (serializedBody == null) return false
  if (serializedBody instanceof URLSearchParams) {
    return "application/x-www-form-urlencoded;charset=UTF-8"
  }
  if (
    typeof FormData !== "undefined" &&
    serializedBody instanceof FormData
  ) {
    return false
  }
  if (typeof Blob !== "undefined" && serializedBody instanceof Blob) {
    return serializedBody.type || false
  }
  if (
    serializedBody instanceof ArrayBuffer ||
    ArrayBuffer.isView(serializedBody)
  ) {
    return false
  }
  if (
    typeof serializedBody === "string" &&
    typeof originalBody === "string"
  ) {
    return "text/plain;charset=UTF-8"
  }
  return "application/json"
}

function isBodyInit(value: unknown): value is BodyInit {
  if (typeof value === "string") return true
  if (value instanceof URLSearchParams) return true
  if (value instanceof ArrayBuffer) return true
  if (ArrayBuffer.isView(value)) return true
  if (typeof FormData !== "undefined" && value instanceof FormData) return true
  if (typeof Blob !== "undefined" && value instanceof Blob) return true
  return false
}

export function parseJsonText(text: string): unknown {
  return text.trim() ? JSON.parse(text) : {}
}

function parseJsonTextSafe(text: string): unknown {
  if (!text.trim()) return {}
  try {
    return JSON.parse(text)
  } catch {
    return { message: text }
  }
}

async function parseWithFallback(
  parse: () => unknown | Promise<unknown>,
  text: string,
): Promise<unknown> {
  try {
    return await parse()
  } catch {
    return parseJsonTextSafe(text)
  }
}

function errorMessageFromRaw(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const error = "error" in raw ? raw.error : undefined
  if (error && typeof error === "object" && "message" in error) {
    const message = error.message
    if (typeof message === "string") return message
  }
  if ("message" in raw && typeof raw.message === "string") return raw.message
  return undefined
}

function errorCodeFromStatus(
  status: number,
  raw: unknown,
): MediaRouterErrorCode {
  const message = errorMessageFromRaw(raw)?.toLowerCase() ?? ""
  if (
    message.includes("content policy") ||
    message.includes("safety") ||
    message.includes("moderation")
  ) {
    return "CONTENT_REJECTED"
  }
  if (message.includes("region") || message.includes("location")) {
    return "REGION_RESTRICTED"
  }
  if (status === 401 || status === 403) return "AUTH_ERROR"
  if (status === 404) return "NOT_FOUND"
  if (status === 429) return "RATE_LIMITED"
  return "PROVIDER_ERROR"
}

function retryableFromStatus(status: number): boolean {
  return status === 408 || status === 409 || status === 425 || status === 429 || status >= 500
}

function definedHeaders(
  headers: Record<string, string | undefined> | undefined,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers ?? {}).filter(([, value]) => value !== undefined),
  ) as Record<string, string>
}
