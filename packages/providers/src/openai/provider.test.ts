import { describe, expect, it } from "vitest"
import {
  createProviderHarness,
  jsonBody,
  jsonResponse,
} from "../test-harness.js"
import { openaiModels } from "./definition.js"
import { openaiProvider } from "./provider.js"

describe("openaiProvider", () => {
  it("documents current GPT Image and Sora model capabilities", () => {
    expect(openaiModels).toMatchObject({
      "gpt-image-1": { id: "gpt-image-1" },
      "gpt-image-1-mini": { id: "gpt-image-1-mini" },
      "gpt-image-1.5": { id: "gpt-image-1.5" },
      "gpt-image-2": { id: "gpt-image-2" },
      "sora-2": { id: "sora-2" },
      "sora-2-pro": { id: "sora-2-pro" },
    })
    expect(openaiModels["gpt-image-2"]?.capabilities?.dimensions?.image).toMatchObject({
      pixelMultiple: 16,
      strictPixelMultiple: true,
      maxWidth: 3840,
      maxHeight: 3840,
      minPixels: 655_360,
      maxPixels: 3840 * 2160,
      minAspectRatio: 1 / 3,
      maxAspectRatio: 3,
    })
    expect(openaiModels["gpt-image-1"]?.capabilities?.count).toMatchObject({
      max: 10,
      strategy: "native",
    })
    expect(openaiModels["sora-2"]?.capabilities).toMatchObject({
      durations: [4, 8, 12],
      dimensions: { video: { durations: [4, 8, 12] } },
    })
  })

  it("maps synchronous image requests and responses", async () => {
    const harness = createProviderHarness({
      plugin: openaiProvider,
      provider: "openaiProxy",
      responses: [
        jsonResponse({ data: [{ b64_json: "aW1hZ2U=" }] }),
      ],
    })

    const output = await openaiProvider.driver.create(
      harness.createContext({
        provider: "openaiProxy",
        model: "gpt-image-1",
        type: "image",
        input: { prompt: "a clean product shot" },
        options: { count: 2, quality: "high", outputFormat: "webp" },
        providerOptions: { background: "transparent" },
      }),
    )

    expect(output.kind).toBe("completed")
    if (output.kind === "completed") {
      expect(output.result.assets[0]).toMatchObject({
        type: "image",
        base64: "aW1hZ2U=",
        mimeType: "image/webp",
      })
    }
    expect(harness.calls[0]?.url).toBe("https://api.openai.com/v1/images/generations")
    expect(harness.calls[0]?.init.headers).toMatchObject({
      Authorization: "Bearer secret",
      "Content-Type": "application/json",
      "X-Client-Request-Id": "mr_request_test",
    })
    expect(jsonBody(harness.calls[0])).toMatchObject({
      model: "gpt-image-1",
      prompt: "a clean product shot",
      n: 2,
      quality: "high",
      background: "transparent",
      output_format: "webp",
    })
    expect(jsonBody(harness.calls[0])).not.toHaveProperty("response_format")
    harness.expectAllResponsesUsed()
  })

  it("forwards aligned GPT Image 2 custom pixel sizes", async () => {
    const harness = createProviderHarness({
      plugin: openaiProvider,
      provider: "openaiProxy",
      dimensions: {
        width: 1024,
        height: 2001,
        fmtWidth: 1024,
        fmtHeight: 2000,
        aspectRatio: "9:16",
        normalizedRatio: 1024 / 2001,
        orientation: "portrait",
        size: "1024x2001",
      },
      responses: [jsonResponse({ data: [{ b64_json: "aW1hZ2U=" }] })],
    })

    await openaiProvider.driver.create(
      harness.createContext({
        provider: "openaiProxy",
        model: "gpt-image-2",
        type: "image",
        input: { prompt: "a tall editorial image" },
      }),
    )

    expect(jsonBody(harness.calls[0]!)).toMatchObject({
      model: "gpt-image-2",
      size: "1024x2000",
    })
    harness.expectAllResponsesUsed()
  })
  it("maps image edit inputs to documented JSON image references", async () => {
    const harness = createProviderHarness({
      plugin: openaiProvider,
      provider: "openaiProxy",
      responses: [jsonResponse({ data: [{ b64_json: "ZWRpdA==" }] })],
    })

    const output = await openaiProvider.driver.create(
      harness.createContext({
        provider: "openaiProxy",
        model: "gpt-image-1",
        type: "image",
        input: {
          prompt: "change the label",
          images: [
            { url: "https://example.com/source.png" },
            { type: "base64", data: "cmVm", mimeType: "image/png" },
          ],
          mask: { url: "https://example.com/mask.png" },
        },
        options: { count: 1, outputFormat: "png" },
      }),
    )

    expect(output.kind).toBe("completed")
    expect(harness.calls).toHaveLength(1)
    const editCall = harness.calls[0]
    expect(editCall?.url).toBe("https://api.openai.com/v1/images/edits")
    expect(editCall?.init.headers).toMatchObject({
      Authorization: "Bearer secret",
      "Content-Type": "application/json",
    })
    expect(jsonBody(editCall!)).toMatchObject({
      model: "gpt-image-1",
      prompt: "change the label",
      images: [
        { image_url: "https://example.com/source.png" },
        { image_url: "data:image/png;base64,cmVm" },
      ],
      mask: { image_url: "https://example.com/mask.png" },
      n: 1,
      output_format: "png",
    })
    harness.expectAllResponsesUsed()
  })

  it("rejects unsupported image facade actions and invalid edit inputs", async () => {
    const harness = createProviderHarness({
      plugin: openaiProvider,
      provider: "openaiProxy",
      responses: [],
    })

    await expect(
      openaiProvider.driver.create(
        harness.createContext({
          provider: "openaiProxy",
          model: "gpt-image-1",
          type: "image",
          action: "inpaint",
          input: { prompt: "test" },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Unsupported action: inpaint",
    })

    await expect(
      openaiProvider.driver.create(
        harness.createContext({
          provider: "openaiProxy",
          model: "gpt-image-1",
          type: "image",
          action: "edit",
          input: {
            prompt: "masked edit",
            mask: { url: "https://example.com/mask.png" },
          },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("image edit requires at least one source image"),
    })
    await expect(
      openaiProvider.driver.create(
        harness.createContext({
          provider: "openaiProxy",
          model: "gpt-image-1",
          type: "image",
          input: {
            prompt: "local edit",
            images: [{ type: "file", path: "/tmp/source.png", mimeType: "image/png" }],
          },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("OpenAI Files API"),
    })
    harness.expectFetchCount(0)
  })

  it("maps async video create, poll failure, and cancellation", async () => {
    const harness = createProviderHarness({
      plugin: openaiProvider,
      provider: "openaiProxy",
      dimensions: {
        width: 1280,
        height: 720,
        aspectRatio: "16:9",
        normalizedRatio: 16 / 9,
        orientation: "landscape",
        resolutionTier: "720p",
        size: "1280x720",
      },
      responses: [
        jsonResponse({ id: "vid_1", status: "queued" }),
        jsonResponse({
          id: "vid_1",
          status: "failed",
          error: { message: "video rejected" },
        }),
        jsonResponse({ id: "vid_1", status: "cancelled" }),
      ],
    })

    const create = await openaiProvider.driver.create(
      harness.createContext({
        provider: "openaiProxy",
        model: "sora-2",
        type: "video",
        input: { prompt: "a cinematic camera move" },
        options: { duration: 8 },
      }),
    )

    expect(create.kind).toBe("pending")
    if (create.kind === "pending") {
      expect(create.job.providerJobId).toBe("vid_1")
      expect(create.job.status).toBe("queued")
      expect(jsonBody(harness.calls[0])).toMatchObject({
        model: "sora-2",
        prompt: "a cinematic camera move",
        seconds: "8",
        size: "1280x720",
      })

      const polled = await openaiProvider.driver.poll?.(harness.pollContext(create.job))
      expect(harness.calls[1]?.url).toBe("https://api.openai.com/v1/videos/vid_1")
      expect(polled?.status).toBe("failed")
      expect(polled?.error?.message).toBe("video rejected")

      await openaiProvider.driver.cancel?.(harness.cancelContext(create.job))
      expect(harness.calls[2]?.url).toBe(
        "https://api.openai.com/v1/videos/vid_1",
      )
      expect(harness.calls[2]?.init.method).toBe("DELETE")
      harness.expectAllResponsesUsed()
    }
  })

  it("rejects unsupported Sora durations and media inputs", async () => {
    const harness = createProviderHarness({
      plugin: openaiProvider,
      provider: "openaiProxy",
      responses: [],
    })

    await expect(
      openaiProvider.driver.create(
        harness.createContext({
          provider: "openaiProxy",
          model: "sora-2",
          type: "video",
          input: { prompt: "a short clip" },
          options: { duration: 5 },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("OpenAI video generation supports 4, 8, or 12 seconds"),
    })

    await expect(
      openaiProvider.driver.create(
        harness.createContext({
          provider: "openaiProxy",
          model: "sora-2",
          type: "video",
          input: {
            prompt: "animate this",
            image: { url: "https://example.com/frame.png" },
          },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("input.image"),
    })
    harness.expectFetchCount(0)
  })

  it("preserves a completed video URL and provider expiry", async () => {
    const harness = createProviderHarness({
      plugin: openaiProvider,
      provider: "openaiProxy",
      responses: [
        jsonResponse({ id: "vid_1", status: "queued" }),
        jsonResponse({
          id: "vid_1",
          status: "completed",
          output: {
            video_url: "https://cdn.example.com/video.mp4",
            expires_at: "2026-07-31T00:00:00Z",
          },
        }),
      ],
    })

    const create = await openaiProvider.driver.create(
      harness.createContext({
        provider: "openaiProxy",
        model: "sora-2",
        type: "video",
        input: { prompt: "a cinematic camera move" },
      }),
    )

    expect(create.kind).toBe("pending")
    if (create.kind === "pending") {
      const polled = await openaiProvider.driver.poll?.(harness.pollContext(create.job))
      expect(harness.calls[1]?.url).toBe("https://api.openai.com/v1/videos/vid_1")
      expect(polled?.status).toBe("succeeded")
      expect(polled?.result?.assets[0]).toMatchObject({
        type: "video",
        url: "https://cdn.example.com/video.mp4",
        mimeType: "video/mp4",
        expiresAt: "2026-07-31T00:00:00Z",
      })
      harness.expectAllResponsesUsed()
    }
  })
})
