import type { ModelDefinition } from "@miragari/ai-media-router-core"

const production = {
  idempotency: { supported: false },
  cancellation: false,
  usage: "provider-or-requested",
  outputUrlExpiry: "unknown",
  tracing: { callerRequestId: false, providerRequestId: "header" },
} satisfies NonNullable<ModelDefinition["capabilities"]>["production"]

const imageAspectRatios = [
  "1:1",
  "2:3",
  "3:2",
  "3:4",
  "4:3",
  "4:5",
  "5:4",
  "9:16",
  "16:9",
  "21:9",
]

function imageModel(input: {
  id: string
  resolutionTiers: string[]
}): ModelDefinition {
  return {
    id: input.id,
    type: "image",
    async: false,
    capabilities: {
      actions: {
        generate: {
          description: "Generate images from prompt text through the Gemini Interactions API.",
          consumes: ["input.prompt", "options.width", "options.height"],
        },
        reference: {
          description: "Generate or edit images using prompt text and inline reference images.",
          consumes: ["input.prompt", "input.images", "options.width", "options.height"],
        },
      },
      dimensions: {
        aspectRatios: imageAspectRatios,
        image: { resolutionTiers: input.resolutionTiers },
      },
      count: { supported: false, max: 1, strategy: "split" },
      maxImages: 14,
      production,
    },
  }
}

export const googleModels: Record<string, ModelDefinition> = {
  "gemini-3.1-flash-lite-image": imageModel({
    id: "gemini-3.1-flash-lite-image",
    resolutionTiers: ["1K"],
  }),
  "gemini-3.1-flash-image": imageModel({
    id: "gemini-3.1-flash-image",
    resolutionTiers: ["0.5K", "1K", "2K", "4K"],
  }),
  "gemini-3-pro-image": imageModel({
    id: "gemini-3-pro-image",
    resolutionTiers: ["1K", "2K", "4K"],
  }),
  "gemini-2.5-flash-image": imageModel({
    id: "gemini-2.5-flash-image",
    resolutionTiers: ["1K", "2K"],
  }),
}
