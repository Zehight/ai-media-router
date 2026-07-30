import type { GenerationStatus, ModelDefinition } from "@miragari/ai-media-router-core"

const production = {
  idempotency: { supported: false },
  cancellation: false,
  usage: "provider-or-requested",
  outputUrlExpiry: "unknown",
  tracing: { callerRequestId: false, providerRequestId: "header" },
} satisfies NonNullable<ModelDefinition["capabilities"]>["production"]

const videoActions = {
  generate: {
    description: "Generate an eight-second Veo video from prompt text.",
    consumes: ["input.prompt", "options.width", "options.height", "options.duration"],
  },
  reference: {
    description: "Generate a Veo video using inline image references and optional first/last frames.",
    consumes: [
      "input.prompt",
      "input.image",
      "input.firstFrame",
      "input.lastFrame",
      "input.images",
      "options.width",
      "options.height",
      "options.duration",
    ],
  },
}

function veoModel(input: {
  id: string
  resolutionTiers: string[]
  supportsReferenceImages: boolean
}): ModelDefinition {
  return {
    id: input.id,
    type: "video",
    async: true,
    capabilities: {
      actions: input.supportsReferenceImages
        ? videoActions
        : { generate: videoActions.generate, reference: videoActions.reference },
      dimensions: {
        aspectRatios: ["16:9", "9:16"],
        video: {
          resolutions: input.resolutionTiers,
          durations: [4, 6, 8],
        },
      },
      durations: [4, 6, 8],
      maxImages: input.supportsReferenceImages ? 5 : 2,
      production,
    },
  }
}

export const googleVeoModels: Record<string, ModelDefinition> = {
  "veo-3.1-generate-preview": veoModel({
    id: "veo-3.1-generate-preview",
    resolutionTiers: ["720p", "1080p", "4k"],
    supportsReferenceImages: true,
  }),
  "veo-3.1-fast-generate-preview": veoModel({
    id: "veo-3.1-fast-generate-preview",
    resolutionTiers: ["720p", "1080p", "4k"],
    supportsReferenceImages: true,
  }),
  "veo-3.1-lite-generate-preview": veoModel({
    id: "veo-3.1-lite-generate-preview",
    resolutionTiers: ["720p", "1080p"],
    supportsReferenceImages: false,
  }),
}

export const googleVeoStatusMap: Record<string, GenerationStatus> = {}
