import type { GenerationStatus, ModelDefinition } from "@miragari/ai-media-router-core"

const gptImageCapabilities: NonNullable<ModelDefinition["capabilities"]> = {
  actions: {
    generate: {
      description: "Generate images from prompt text.",
      consumes: ["input.prompt", "options.width", "options.height", "options.count"],
    },
    reference: {
      description: "Edit or generate images using prompt text and reference images.",
      consumes: ["input.prompt", "input.images", "input.mask", "options.width", "options.height", "options.count"],
    },
    edit: {
      description: "Edit images using prompt text, source images, and optional masks.",
      consumes: ["input.prompt", "input.images", "input.mask", "options.width", "options.height", "options.count"],
    },
  },
  dimensions: {
    image: {
      sizeFormat: "x",
      supportedSizes: ["1024x1024", "1536x1024", "1024x1536"],
    },
  },
  count: { supported: true, max: 10, strategy: "native" },
  maxImages: 16,
}

const soraCapabilities: NonNullable<ModelDefinition["capabilities"]> = {
  actions: {
    generate: {
      description: "Generate video from prompt text.",
      consumes: ["input.prompt", "options.width", "options.height", "options.duration"],
    },
  },
  dimensions: {
    aspectRatios: ["16:9", "9:16"],
    video: {
      durations: [4, 8, 12],
    },
  },
  durations: [4, 8, 12],
}

export const openaiModels: Record<string, ModelDefinition> = {
  "gpt-image-1": {
    id: "gpt-image-1",
    type: "image",
    async: false,
    capabilities: gptImageCapabilities,
  },
  "gpt-image-1-mini": {
    id: "gpt-image-1-mini",
    type: "image",
    async: false,
    capabilities: gptImageCapabilities,
  },
  "gpt-image-1.5": {
    id: "gpt-image-1.5",
    type: "image",
    async: false,
    capabilities: gptImageCapabilities,
  },
  "sora-2": {
    id: "sora-2",
    type: "video",
    async: true,
    capabilities: soraCapabilities,
  },
  "sora-2-pro": {
    id: "sora-2-pro",
    type: "video",
    async: true,
    capabilities: soraCapabilities,
  },
}

export const openaiStatusMap: Record<string, GenerationStatus> = {
  queued: "queued",
  in_progress: "running",
  processing: "running",
  completed: "succeeded",
  succeeded: "succeeded",
  failed: "failed",
  cancelled: "cancelled",
}
