import { describe, expect, it } from "vitest"
import {
  createProviderHarness,
  jsonBody,
  jsonResponse,
  rawResponse,
} from "../test-harness.js"
import { googleVeoModels } from "./definition.js"
import { googleVeoProvider } from "./provider.js"

describe("googleVeoProvider", () => {
  it("creates and polls text-to-video operations through the documented REST endpoints", async () => {
    const harness = createProviderHarness({
      plugin: googleVeoProvider,
      provider: "veoProxy",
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
        jsonResponse({ name: "models/veo-3.1-generate-preview/operations/video_1" }),
        jsonResponse({ done: false }),
        jsonResponse({
          done: true,
          response: {
            generateVideoResponse: {
              generatedSamples: [
                { video: { uri: "https://download.example.com/video.mp4", mimeType: "video/mp4" } },
              ],
            },
          },
        }),
        rawResponse("mp4", { headers: { "content-type": "video/mp4" } }),
      ],
    })

    const create = await googleVeoProvider.driver.create(
      harness.createContext({
        provider: "veoProxy",
        model: "veo-3.1-generate-preview",
        type: "video",
        input: { prompt: "a cinematic sunrise over the ocean" },
        options: { duration: 4 },
      }),
    )

    expect(create.kind).toBe("pending")
    if (create.kind === "pending") {
      expect(create.job.providerJobId).toBe(
        "models/veo-3.1-generate-preview/operations/video_1",
      )
      expect(harness.calls[0]?.url).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-generate-preview:predictLongRunning",
      )
      expect(harness.calls[0]?.init.headers).toMatchObject({
        "x-goog-api-key": "secret",
        "Content-Type": "application/json",
      })
      expect(jsonBody(harness.calls[0]!)).toMatchObject({
        instances: [{ prompt: "a cinematic sunrise over the ocean" }],
        parameters: {
          aspectRatio: "16:9",
          durationSeconds: "4",
          resolution: "720p",
        },
      })

      const pending = await googleVeoProvider.driver.poll?.(harness.pollContext(create.job))
      expect(pending?.status).toBe("running")
      expect(harness.calls[1]?.url).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-generate-preview/operations/video_1",
      )

      const completed = await googleVeoProvider.driver.poll?.(harness.pollContext(create.job))
      expect(completed?.status).toBe("succeeded")
      expect(harness.calls[2]?.url).toBe(
        "https://generativelanguage.googleapis.com/v1beta/models/veo-3.1-generate-preview/operations/video_1",
      )
      expect(harness.calls[3]?.url).toBe("https://download.example.com/video.mp4")
      expect(harness.calls[3]?.init.headers).toMatchObject({ "x-goog-api-key": "secret" })
      expect(completed?.result?.assets).toMatchObject([
        { type: "video", base64: "bXA0", mimeType: "video/mp4" },
      ])
      harness.expectAllResponsesUsed()
    }
  })

  it("maps inline image, last-frame, and reference-image inputs", async () => {
    const harness = createProviderHarness({
      plugin: googleVeoProvider,
      provider: "veoProxy",
      responses: [jsonResponse({ name: "operations/video_1" })],
    })

    await googleVeoProvider.driver.create(
      harness.createContext({
        provider: "veoProxy",
        model: "veo-3.1-generate-preview",
        type: "video",
        input: {
          prompt: "interpolate an elegant camera move",
          image: { type: "base64", data: "Zmlyc3Q=", mimeType: "image/png" },
          lastFrame: { type: "bytes", data: new Uint8Array([108, 97, 115, 116]), mimeType: "image/png" },
          images: [
            { type: "base64", data: "cmVmMQ==", mimeType: "image/png" },
            { type: "base64", data: "cmVmMg==", mimeType: "image/jpeg" },
          ],
        },
        options: { duration: 8 },
      }),
    )

    expect(jsonBody(harness.calls[0]!)).toMatchObject({
      instances: [
        {
          prompt: "interpolate an elegant camera move",
          image: { inlineData: { mimeType: "image/png", data: "Zmlyc3Q=" } },
          lastFrame: { inlineData: { mimeType: "image/png", data: "bGFzdA==" } },
          referenceImages: [
            { image: { inlineData: { mimeType: "image/png", data: "cmVmMQ==" } }, referenceType: "asset" },
            { image: { inlineData: { mimeType: "image/jpeg", data: "cmVmMg==" } }, referenceType: "asset" },
          ],
        },
      ],
      parameters: { durationSeconds: "8" },
    })
    harness.expectAllResponsesUsed()
  })

  it("documents supported Veo preview models", () => {
    expect(googleVeoProvider.defaultModels).toMatchObject({
      video: "veo-3.1-generate-preview",
    })
    expect(googleVeoModels).toHaveProperty("veo-3.1-fast-generate-preview")
    expect(googleVeoModels).toHaveProperty("veo-3.1-lite-generate-preview")
    expect(googleVeoModels["veo-3.1-generate-preview"]?.capabilities).toMatchObject({
      durations: [4, 6, 8],
      dimensions: { aspectRatios: ["16:9", "9:16"] },
    })
  })

  it("rejects unsupported media and model-specific constraints before fetching", async () => {
    const harness = createProviderHarness({
      plugin: googleVeoProvider,
      provider: "veoProxy",
      responses: [],
    })

    await expect(
      googleVeoProvider.driver.create(
        harness.createContext({
          provider: "veoProxy",
          model: "veo-3.1-generate-preview",
          type: "video",
          input: { prompt: "bad url", image: { url: "https://example.com/image.png" } },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("requires inline base64 or bytes images"),
    })

    await expect(
      googleVeoProvider.driver.create(
        harness.createContext({
          provider: "veoProxy",
          model: "veo-3.1-generate-preview",
          type: "video",
          input: { prompt: "bad final frame", lastFrame: { type: "base64", data: "bGFzdA==", mimeType: "image/png" } },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("lastFrame requires"),
    })

    await expect(
      googleVeoProvider.driver.create(
        harness.createContext({
          provider: "veoProxy",
          model: "veo-3.1-lite-generate-preview",
          type: "video",
          input: {
            prompt: "lite reference",
            images: [{ type: "base64", data: "cmVm", mimeType: "image/png" }],
          },
          options: { duration: 8 },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("Veo 3.1 Lite does not support"),
    })

    const fourKHarness = createProviderHarness({
      plugin: googleVeoProvider,
      provider: "veoProxy",
      dimensions: {
        width: 3840,
        height: 2160,
        aspectRatio: "16:9",
        normalizedRatio: 16 / 9,
        orientation: "landscape",
        resolutionTier: "4k",
        size: "3840x2160",
      },
      responses: [],
    })
    await expect(
      googleVeoProvider.driver.create(
        fourKHarness.createContext({
          provider: "veoProxy",
          model: "veo-3.1-generate-preview",
          type: "video",
          input: { prompt: "4k too short" },
          options: { duration: 6 },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("4k Veo generation requires"),
    })
    harness.expectFetchCount(0)
    fourKHarness.expectFetchCount(0)
  })

  it("maps failed operations into failed jobs", async () => {
    const harness = createProviderHarness({
      plugin: googleVeoProvider,
      provider: "veoProxy",
      responses: [
        jsonResponse({ name: "operations/video_1" }),
        jsonResponse({ done: true, error: { message: "generation rejected" } }),
      ],
    })

    const create = await googleVeoProvider.driver.create(
      harness.createContext({
        provider: "veoProxy",
        model: "veo-3.1-generate-preview",
        type: "video",
        input: { prompt: "will fail" },
      }),
    )
    if (create.kind === "pending") {
      const failed = await googleVeoProvider.driver.poll?.(harness.pollContext(create.job))
      expect(failed).toMatchObject({
        status: "failed",
        error: { message: "generation rejected" },
      })
      harness.expectAllResponsesUsed()
    }
  })
})
