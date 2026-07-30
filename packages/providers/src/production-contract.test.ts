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

describe("builtin provider production contracts", () => {
  it("declares an explicit operational contract for every shipped model", () => {
    for (const provider of Object.values(builtinProviderPlugins)) {
      for (const model of Object.values(provider.models)) {
        expect(model.capabilities?.production, `${provider.id}/${model.id}`).toMatchObject({
          idempotency: { supported: expect.any(Boolean) },
          cancellation: expect.any(Boolean),
          usage: expect.stringMatching(/^(provider|requested|unknown)$/),
          outputUrlExpiry: expect.stringMatching(/^(provider|unknown)$/),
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
})
