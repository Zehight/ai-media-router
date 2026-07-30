import type { GenerationStatus, ModelDefinition } from "@miragari/ai-media-router-core"

const synchronousProduction = {
  idempotency: { supported: false },
  cancellation: false,
  usage: "provider-or-requested",
  outputUrlExpiry: "unknown",
  tracing: {
    callerRequestId: { transport: "header", field: "X-Client-Request-Id" },
    providerRequestId: "header",
  },
} satisfies NonNullable<ModelDefinition["capabilities"]>["production"]

const asynchronousProduction = {
  ...synchronousProduction,
  cancellation: true,
} satisfies NonNullable<ModelDefinition["capabilities"]>["production"]

const gptImageCapabilities: NonNullable<ModelDefinition["capabilities"]> = {
  actions: {
    generate: {
      description: "Generate images from prompt text.",
      consumes: ["input.prompt", "options.width", "options.height", "options.count", "options.quality", "options.outputFormat"],
    },
    reference: {
      description: "Edit or generate images using prompt text and reference images.",
      consumes: ["input.prompt", "input.images", "input.mask", "options.width", "options.height", "options.count", "options.quality", "options.outputFormat"],
    },
    edit: {
      description: "Edit images using prompt text, source images, and optional masks.",
      consumes: ["input.prompt", "input.images", "input.mask", "options.width", "options.height", "options.count", "options.quality", "options.outputFormat"],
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
  production: synchronousProduction,
}

const gptImage2Capabilities: NonNullable<ModelDefinition["capabilities"]> = {
  actions: gptImageCapabilities.actions,
  dimensions: {
    image: {
      sizeFormat: "x",
      // GPT Image 2 accepts arbitrary WIDTHxHEIGHT strings. Both sides must be
      // 16-aligned and no larger than 3840, within its pixel and ratio limits.
      pixelMultiple: 16,
      strictPixelMultiple: true,
      maxWidth: 3840,
      maxHeight: 3840,
      minPixels: 655_360,
      maxPixels: 3840 * 2160,
      minAspectRatio: 1 / 3,
      maxAspectRatio: 3,
    },
  },
  count: { supported: true, max: 10, strategy: "native" },
  maxImages: 16,
  production: synchronousProduction,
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
  production: asynchronousProduction,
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
  "gpt-image-2": {
    id: "gpt-image-2",
    type: "image",
    async: false,
    capabilities: gptImage2Capabilities,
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
