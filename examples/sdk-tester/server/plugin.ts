import { createMediaRouter } from "@miragari/ai-media-router"
import {
  MediaRouterException,
  createMediaRouterError,
  normalizeMediaRouterError,
  type GenerationJob,
  type GenerationRequest,
  type GenerationResult,
  type MediaRouterError,
} from "@miragari/ai-media-router-core"
import type { RunOptions } from "@miragari/ai-media-router-client"
import type { Connect, Plugin } from "vite"
import { providerInstances, type SdkTesterApiRequest, type SdkTesterApiResponse } from "../src/types.js"

const MAX_BODY_BYTES = 12 * 1024 * 1024
const routes = new Set(["/api/sdk/create", "/api/sdk/generate", "/api/sdk/status", "/api/sdk/wait", "/api/sdk/cancel"])

export function sdkTesterApiPlugin(): Plugin {
  return {
    name: "sdk-tester-api",
    configureServer(server) {
      server.middlewares.use(sdkTesterMiddleware())
    },
  }
}

export function sdkTesterMiddleware(): Connect.NextHandleFunction {
  return async (request, response, next) => {
    const pathname = new URL(request.url ?? "/", "http://localhost").pathname
    if (!pathname.startsWith("/api/sdk/")) return next()
    if (!routes.has(pathname)) return send(response, 404, error("NOT_FOUND", "Unknown SDK Tester API route"))
    if (request.method !== "POST") return send(response, 405, error("BAD_REQUEST", "Only POST is supported"))

    try {
      const payload = await parseBody(request)
      const body = requireApiRequest(payload)
      const router = createMediaRouter({
        providers: providerInstances(body.providers),
      })
      const result = await execute(pathname, router, body)
      return send(response, 200, result)
    } catch (reason) {
      return send(response, 400, { ok: false, error: normalizeError(reason) })
    }
  }
}

async function execute(
  pathname: string,
  router: ReturnType<typeof createMediaRouter>,
  body: SdkTesterApiRequest,
): Promise<SdkTesterApiResponse> {
  if (pathname === "/api/sdk/create") {
    return { ok: true, job: await create(router, body.request, body.runOptions) }
  }
  if (pathname === "/api/sdk/generate") {
    return { ok: true, result: await generate(router, body.request, body.runOptions) }
  }
  if (!body.job) throw new Error("A generation job is required for this lifecycle operation")
  if (pathname === "/api/sdk/status") return { ok: true, job: await router.status(body.job) }
  if (pathname === "/api/sdk/wait") return { ok: true, result: await router.wait(body.job, body.runOptions) }
  await router.cancel(body.job)
  return { ok: true, cancelled: true }
}

function generate(
  router: ReturnType<typeof createMediaRouter>,
  request: GenerationRequest,
  runOptions: RunOptions | undefined,
): Promise<GenerationResult> {
  if (request.type === "image") return router.generateImage(request, runOptions)
  if (request.type === "video") return router.generateVideo(request, runOptions)
  if (request.type === "audio") return router.generateAudio(request, runOptions)
  return router.generateModel3D(request, runOptions)
}

function create(
  router: ReturnType<typeof createMediaRouter>,
  request: GenerationRequest,
  runOptions: RunOptions | undefined,
): Promise<GenerationJob> {
  if (request.type === "image") return router.createImage(request, runOptions)
  if (request.type === "video") return router.createVideo(request, runOptions)
  if (request.type === "audio") return router.createAudio(request, runOptions)
  return router.createModel3D(request, runOptions)
}

function parseBody(request: Parameters<Connect.NextHandleFunction>[0]): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error(`Request body exceeds the ${MAX_BODY_BYTES / 1024 / 1024}MB local tester limit`))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on("error", reject)
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")))
      } catch {
        reject(new Error("Request body must be valid JSON"))
      }
    })
  })
}

function requireApiRequest(value: unknown): SdkTesterApiRequest {
  if (!isRecord(value) || !isRecord(value.providers) || !isGenerationRequest(value.request)) {
    throw new Error("Expected provider configuration and a normalized generation request")
  }
  return value as SdkTesterApiRequest
}

function isGenerationRequest(value: unknown): value is GenerationRequest {
  return isRecord(value) && ["image", "video", "audio", "model3d"].includes(String(value.type)) && typeof value.provider === "string" && typeof value.model === "string" && isRecord(value.input)
}

function normalizeError(reason: unknown): MediaRouterError {
  if (reason instanceof MediaRouterException) return reason.details
  const normalized = normalizeMediaRouterError(reason, {
    provider: "sdk-tester",
    model: "unknown",
  })
  if (normalized) return normalized
  return createMediaRouterError("UNKNOWN", reason instanceof Error ? reason.message : "Local SDK Tester request failed", { provider: "sdk-tester" })
}

function error(code: "BAD_REQUEST" | "NOT_FOUND", message: string): SdkTesterApiResponse {
  return { ok: false, error: createMediaRouterError(code, message, { provider: "sdk-tester" }) }
}

function send(response: Parameters<Connect.NextHandleFunction>[1], status: number, body: SdkTesterApiResponse): void {
  response.statusCode = status
  response.setHeader("Content-Type", "application/json; charset=utf-8")
  response.setHeader("Cache-Control", "no-store")
  response.end(JSON.stringify(body))
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
