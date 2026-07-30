import { describe, expect, it } from "vitest"
import {
  createProviderHarness,
  jsonBody,
  jsonResponse,
} from "../test-harness.js"
import { googleModels } from "./definition.js"
import { googleProvider } from "./provider.js"

describe("googleProvider", () => {
  it("uses the documented Interactions API request and response contracts", async () => {
    const harness = createProviderHarness({
      plugin: googleProvider,
      provider: "googleProxy",
      responses: [
        jsonResponse({
          output_image: {
            type: "image",
            mime_type: "image/png",
            data: "YWJj",
          },
          steps: [
            {
              content: [
                { type: "text", data: "ignored" },
                { type: "image", mime_type: "image/webp", data: "ZGVm" },
              ],
            },
          ],
        }),
      ],
    })

    const output = await googleProvider.driver.create(
      harness.createContext({
        provider: "googleProxy",
        model: "gemini-3.1-flash-image",
        type: "image",
        input: {
          prompt: "test",
          images: [
            {
              type: "base64",
              data: "cmVm",
              mimeType: "image/png",
            },
          ],
        },
      }),
    )

    expect(output.kind).toBe("completed")
    if (output.kind === "completed") {
      expect(output.result.assets).toMatchObject([
        { type: "image", base64: "YWJj", mimeType: "image/png" },
        { type: "image", base64: "ZGVm", mimeType: "image/webp" },
      ])
    }

    expect(harness.calls[0]?.url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/interactions",
    )
    expect(harness.calls[0]?.init.headers).toMatchObject({
      "x-goog-api-key": "secret",
      "Content-Type": "application/json",
    })
    expect(jsonBody(harness.calls[0]!)).toMatchObject({
      model: "gemini-3.1-flash-image",
      input: [
        { type: "text", text: "test" },
        { type: "image", data: "cmVm", mime_type: "image/png" },
      ],
      response_format: {
        type: "image",
        aspect_ratio: "1:1",
        image_size: "1K",
      },
    })
    harness.expectAllResponsesUsed()
  })

  it("documents current official image model defaults and constraints", () => {
    expect(googleProvider.defaultModels).toMatchObject({
      image: "gemini-3.1-flash-image",
    })
    expect(googleModels).toHaveProperty("gemini-3.1-flash-lite-image")
    expect(googleModels["gemini-3.1-flash-image"]?.capabilities).toMatchObject({
      maxImages: 14,
      dimensions: {
        aspectRatios: expect.arrayContaining(["5:4", "21:9"]),
        image: { resolutionTiers: ["0.5K", "1K", "2K", "4K"] },
      },
    })
  })

  it("requires images for reference action and rejects unsupported image inputs", async () => {
    const harness = createProviderHarness({
      plugin: googleProvider,
      provider: "googleProxy",
      responses: [],
    })

    await expect(
      googleProvider.driver.create(
        harness.createContext({
          provider: "googleProxy",
          model: "gemini-3.1-flash-image",
          type: "image",
          action: "reference",
          input: { prompt: "test" },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("reference action requires images"),
    })

    await expect(
      googleProvider.driver.create(
        harness.createContext({
          provider: "googleProxy",
          model: "gemini-3.1-flash-image",
          type: "image",
          input: {
            prompt: "test",
            images: [{ url: "https://example.com/source.png" }],
          },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("requires inline base64 or bytes images"),
    })

    await expect(
      googleProvider.driver.create(
        harness.createContext({
          provider: "googleProxy",
          model: "gemini-3.1-flash-image",
          type: "image",
          input: {
            prompt: "test",
            images: [{ type: "file", path: "/tmp/source.png", mimeType: "image/png" }],
          },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("requires inline base64 or bytes images"),
    })

    await expect(
      googleProvider.driver.create(
        harness.createContext({
          provider: "googleProxy",
          model: "gemini-3.1-flash-image",
          type: "image",
          action: "edit",
          input: { prompt: "test" },
        }),
      ),
    ).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Unsupported action: edit",
    })
    harness.expectFetchCount(0)
  })
})
