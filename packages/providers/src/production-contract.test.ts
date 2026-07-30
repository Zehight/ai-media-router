import { describe, expect, it } from "vitest"
import type { GenerationRequest, ProviderPlugin } from "@miragari/ai-media-router-core"
import { builtinProviderPlugins } from "./builtin.js"
import { createProviderHarness, jsonResponse } from "./test-harness.js"

const createCases: Array<{ plugin: ProviderPlugin; request: GenerationRequest }> = [
  {
    plugin: builtinProviderPlugins.openai,
    request: { provider: "openai-contract", model: "gpt-image-1", type: "image", input: { prompt: "test" } },
  },
  {
    plugin: builtinProviderPlugins.volcengine,
    request: { provider: "volcengine-contract", model: "doubao-seedream-4-5-251128", type: "image", input: { prompt: "test" } },
  },
  {
    plugin: builtinProviderPlugins.qwen,
    request: { provider: "qwen-contract", model: "qwen-image-2.0-pro", type: "image", input: { prompt: "test" } },
  },
  {
    plugin: builtinProviderPlugins.google,
    request: { provider: "google-contract", model: "gemini-3.1-flash-image", type: "image", input: { prompt: "test" } },
  },
  {
    plugin: builtinProviderPlugins["google-veo"],
    request: { provider: "google-veo-contract", model: "veo-3.1-fast-generate-preview", type: "video", input: { prompt: "test" } },
  },
  {
    plugin: builtinProviderPlugins.happyhorse,
    request: { provider: "happyhorse-contract", model: "happy-horse", type: "video", input: { prompt: "test" } },
  },
]

const successfulCreateCases: Array<{
  plugin: ProviderPlugin
  request: GenerationRequest
  response: unknown
  providerRequestId: string
}> = [
  {
    plugin: builtinProviderPlugins.openai,
    request: { provider: "openai-contract", model: "gpt-image-1", type: "image", input: { prompt: "test" } },
    response: { data: [{ url: "https://cdn.example.com/openai.png" }] },
    providerRequestId: "openai_request_1",
  },
  {
    plugin: builtinProviderPlugins.volcengine,
    request: { provider: "volcengine-contract", model: "doubao-seedream-4-5-251128", type: "image", input: { prompt: "test" } },
    response: { data: [{ url: "https://cdn.example.com/volcengine.png" }] },
    providerRequestId: "volcengine_request_1",
  },
  {
    plugin: builtinProviderPlugins.qwen,
    request: { provider: "qwen-contract", model: "qwen-image-2.0-pro", type: "image", input: { prompt: "test" } },
    response: {
      request_id: "qwen_request_1",
      output: { choices: [{ message: { content: [{ image: "https://cdn.example.com/qwen.png" }] } }] },
    },
    providerRequestId: "qwen_request_1",
  },
  {
    plugin: builtinProviderPlugins.google,
    request: { provider: "google-contract", model: "gemini-3.1-flash-image", type: "image", input: { prompt: "test" } },
    response: { output_image: { type: "image", data: "aW1hZ2U=", mime_type: "image/png" } },
    providerRequestId: "google_request_1",
  },
  {
    plugin: builtinProviderPlugins["google-veo"],
    request: { provider: "google-veo-contract", model: "veo-3.1-fast-generate-preview", type: "video", input: { prompt: "test" } },
    response: { name: "operations/veo_1" },
    providerRequestId: "google-veo_request_1",
  },
  {
    plugin: builtinProviderPlugins.happyhorse,
    request: { provider: "happyhorse-contract", model: "happy-horse", type: "video", input: { prompt: "test" } },
    response: { request_id: "happyhorse_request_1" },
    providerRequestId: "happyhorse_request_1",
  },
]

const unknownStatusCases: Array<{
  plugin: ProviderPlugin
  request: GenerationRequest
  createResponse: unknown
  pollResponse: unknown
}> = [
  {
    plugin: builtinProviderPlugins.openai,
    request: { provider: "openai-contract", model: "sora-2", type: "video", input: { prompt: "test" } },
    createResponse: { id: "openai_job_1", status: "queued" },
    pollResponse: { id: "openai_job_1", status: "FUTURE_STATE" },
  },
  {
    plugin: builtinProviderPlugins.volcengine,
    request: { provider: "volcengine-contract", model: "doubao-seedance-2-0-260128", type: "video", input: { prompt: "test" } },
    createResponse: { task_id: "volcengine_job_1", status: "queued" },
    pollResponse: { task_id: "volcengine_job_1", status: "FUTURE_STATE" },
  },
  {
    plugin: builtinProviderPlugins.qwen,
    request: { provider: "qwen-contract", model: "qwen-image-plus", type: "image", input: { prompt: "test" } },
    createResponse: { output: { task_id: "qwen_job_1", task_status: "PENDING" } },
    pollResponse: { output: { task_id: "qwen_job_1", task_status: "FUTURE_STATE" } },
  },
]

describe("builtin provider production contracts", () => {
  it("declares an explicit operational contract for every shipped model", () => {
    for (const provider of Object.values(builtinProviderPlugins)) {
      for (const model of Object.values(provider.models)) {
        expect(model.capabilities?.production, `${provider.id}/${model.id}`).toMatchObject({
          idempotency: { supported: expect.any(Boolean) },
          cancellation: expect.any(Boolean),
          usage: expect.stringMatching(/^(provider|requested|provider-or-requested|unknown)$/),
          outputUrlExpiry: expect.stringMatching(/^(provider|unknown)$/),
          tracing: {
            callerRequestId: expect.anything(),
            providerRequestId: expect.stringMatching(/^(header|body|both|unknown)$/),
          },
        })
      }
    }
  })

  it("keeps asynchronous and cancellation declarations aligned with the driver", () => {
    for (const provider of Object.values(builtinProviderPlugins)) {
      for (const model of Object.values(provider.models)) {
        const production = model.capabilities?.production
        expect(production, `${provider.id}/${model.id}`).toBeDefined()
        if (model.async) expect(provider.driver.poll, `${provider.id}/${model.id}`).toBeTypeOf("function")
        if (production?.cancellation) {
          expect(provider.driver.cancel, `${provider.id}/${model.id}`).toBeTypeOf("function")
        }
      }
    }
  })

  it.each(createCases)("normalizes 429 and 5xx create errors for $plugin.id", async ({ plugin, request }) => {
    for (const [status, code] of [[429, "RATE_LIMITED"], [503, "PROVIDER_ERROR"]] as const) {
      const harness = createProviderHarness({
        plugin,
        provider: request.provider,
        responses: [jsonResponse({ message: "upstream failure" }, {
          status,
          headers: { "x-request-id": `${plugin.id}_${status}`, "retry-after": "2" },
        })],
      })
      await expect(plugin.driver.create(harness.createContext(request))).rejects.toMatchObject({
        code,
        retryable: true,
        requestId: "mr_request_test",
        providerRequestId: `${plugin.id}_${status}`,
        retryAfterMs: 2000,
      })
    }
  })

  it.each(createCases)("rejects invalid requests before any $plugin.id network call", async ({ plugin, request }) => {
    const harness = createProviderHarness({ plugin, provider: request.provider, responses: [] })
    await expect(
      plugin.driver.create(harness.createContext({ ...request, input: {} })),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" })
    harness.expectFetchCount(0)
  })

  it.each(createCases)("normalizes an uncertain $plugin.id submission timeout", async ({ plugin, request }) => {
    const harness = createProviderHarness({ plugin, provider: request.provider })
    const context = harness.createContext(request)
    context.requestControl = { timeoutMs: 1 }
    context.fetch = ((_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted token=secret")), { once: true })
    })) as typeof globalThis.fetch

    await expect(plugin.driver.create(context)).rejects.toMatchObject({
      code: "TIMEOUT",
      retryable: true,
      requestId: "mr_request_test",
    })
  })

  it.each(successfulCreateCases)("preserves idempotency and upstream correlation for $plugin.id", async ({
    plugin,
    request,
    response,
    providerRequestId,
  }) => {
    const idempotencyKey = `${plugin.id}_idempotency_1`
    const harness = createProviderHarness({
      plugin,
      provider: request.provider,
      responses: [jsonResponse(response, {
        headers: { "x-request-id": `${plugin.id}_request_1` },
      })],
    })
    const output = await plugin.driver.create(
      harness.createContext({ ...request, idempotencyKey }),
    )
    const metadata = output.kind === "completed" ? output.result : output.job
    expect(metadata).toMatchObject({
      requestId: "mr_request_test",
      idempotencyKey,
      providerRequestId,
    })
    harness.expectAllResponsesUsed()
  })

  it.each(unknownStatusCases)("fails closed on an unknown async status for $plugin.id", async ({
    plugin,
    request,
    createResponse,
    pollResponse,
  }) => {
    const harness = createProviderHarness({
      plugin,
      provider: request.provider,
      responses: [jsonResponse(createResponse), jsonResponse(pollResponse)],
    })
    const output = await plugin.driver.create(harness.createContext(request))
    if (output.kind !== "pending") throw new Error("expected an asynchronous provider job")
    await expect(plugin.driver.poll?.(harness.pollContext(output.job))).rejects.toMatchObject({
      code: "PROVIDER_ERROR",
      message: expect.stringContaining("Unknown provider status"),
    })
    harness.expectAllResponsesUsed()
  })
})
