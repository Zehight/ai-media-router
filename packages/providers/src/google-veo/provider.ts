import {
  authHeaders,
  completed,
  defineHttpProvider,
  pendingProviderJob,
  pendingStatus,
  polledJob,
  stripUndefined,
} from "../http.js"
import {
  assertNoUnusedMediaInputs,
  collectMediaInputs,
  describeMediaInput,
  mediaInputToInlineBase64,
  requirePrompt,
  requestedUsage,
  unsupportedAction,
  unsupportedInput,
} from "../toolkit.js"
import {
  createMediaRouterError,
  type MediaInput,
  type MediaRouterError,
  type ProviderCreateContext,
  type ProviderPollContext,
} from "@miragari/ai-media-router-core"
import { googleVeoModels } from "./definition.js"

type GoogleVeoOperation = {
  name?: string
  done?: boolean
  error?: { message?: string }
  response?: {
    generateVideoResponse?: {
      generatedSamples?: Array<{
        video?: { uri?: string; mimeType?: string }
      }>
    }
  }
}

type GoogleVeoInlineData = {
  inlineData: {
    mimeType: string
    data: string
  }
}

export const googleVeoProvider = defineHttpProvider<GoogleVeoOperation>({
  id: "google-veo",
  displayName: "Google Veo",
  baseURL: "https://generativelanguage.googleapis.com/v1beta",
  auth: { type: "api-key", header: "x-goog-api-key" },
  defaultModels: {
    video: "veo-3.1-generate-preview",
  },
  models: googleVeoModels,
  create: {
    request: {
      method: "POST",
      path: (context) => `/models/${context.request.model}:predictLongRunning`,
      body: (context) => ({
        instances: [veoInstance(context)],
        parameters: veoParameters(context),
      }),
    },
    output: (response, context) =>
      pendingProviderJob({
        context,
        providerJobId: response.name,
        status: pendingStatus(undefined, "queued"),
        raw: response,
        usage: requestedUsage(context),
        pollAfterMs: 10_000,
      }),
  },
  poll: {
    request: {
      method: "GET",
      path: (context) => context.job.providerJobId ?? "",
    },
    output: async (response, context) => {
      if (!response.done) {
        return polledJob({
          context,
          status: "running",
          raw: response,
          pollAfterMs: 10_000,
        })
      }
      if (response.error) {
        return polledJob({
          context,
          status: "failed",
          error: veoJobError(response, context.job.provider, context.job.model),
          raw: response,
        })
      }

      const assets = await downloadVeoVideos(context, response)
      return polledJob({
        context,
        status: "succeeded",
        assets,
        raw: response,
      })
    },
  },
})

function veoInstance(context: ProviderCreateContext) {
  const action = context.request.action
  if (action && action !== "generate" && action !== "reference") {
    unsupportedAction(context)
  }

  const media = collectMediaInputs(context.request)
  const image = media.find((item) => item.role === "image" || item.role === "firstFrame")
  const lastFrame = media.find((item) => item.role === "lastFrame")
  const referenceImages = media.filter((item) => item.role === "referenceImage")
  if (action === "reference" && !image && !referenceImages.length) {
    unsupportedInput(context, "input.images", "reference action requires image inputs")
  }
  if (lastFrame && !image) {
    unsupportedInput(context, "input.lastFrame", "lastFrame requires input.image or input.firstFrame")
  }
  if (referenceImages.length > 3) {
    unsupportedInput(context, "input.images", "Veo supports up to three reference images")
  }
  if (isLiteModel(context.request.model) && (lastFrame || referenceImages.length)) {
    unsupportedInput(
      context,
      lastFrame ? "input.lastFrame" : "input.images",
      "Veo 3.1 Lite does not support reference images or first/last-frame generation",
    )
  }
  assertNoUnusedMediaInputs(context, ["image", "firstFrame", "lastFrame", "referenceImage"])

  const duration = veoDuration(context)
  if ((lastFrame || referenceImages.length) && duration !== 8) {
    unsupportedInput(
      context,
      "options.duration",
      "Veo image-reference and first/last-frame generation require an 8-second duration",
    )
  }

  return stripUndefined({
    prompt: requirePrompt(context),
    image: image ? veoInlineImage(context, image.input, "input.image") : undefined,
    lastFrame: lastFrame
      ? veoInlineImage(context, lastFrame.input, "input.lastFrame")
      : undefined,
    referenceImages: referenceImages.length
      ? referenceImages.map((item) => ({
          image: veoInlineImage(context, item.input, `input.images[${item.index}]`),
          referenceType: "asset",
        }))
      : undefined,
  })
}

function veoParameters(context: ProviderCreateContext) {
  const dimensions = context.resolved.dimensions
  const duration = veoDuration(context)
  const resolution = dimensions?.resolutionTier
  if ((resolution === "1080p" || resolution === "4k") && duration !== 8) {
    unsupportedInput(
      context,
      "options.duration",
      `${resolution} Veo generation requires an 8-second duration`,
    )
  }
  if (isLiteModel(context.request.model) && resolution === "4k") {
    unsupportedInput(context, "options.width", "Veo 3.1 Lite does not support 4k resolution")
  }

  return stripUndefined({
    aspectRatio: dimensions?.aspectRatio,
    durationSeconds: duration == null ? undefined : String(duration),
    resolution,
    ...context.request.providerOptions,
  })
}

function veoDuration(context: ProviderCreateContext): number | undefined {
  const duration = (context.request.options as { duration?: number } | undefined)?.duration
  if (duration == null || [4, 6, 8].includes(duration)) return duration
  unsupportedInput(context, "options.duration", "Veo supports 4, 6, or 8 seconds")
}

function veoInlineImage(
  context: ProviderCreateContext,
  input: MediaInput,
  inputPath: string,
): GoogleVeoInlineData {
  const inline = mediaInputToInlineBase64(input)
  if (inline) {
    return {
      inlineData: {
        mimeType: inline.mimeType,
        data: inline.data,
      },
    }
  }
  const described = describeMediaInput(input)
  unsupportedInput(
    context,
    inputPath,
    `Veo requires inline base64 or bytes images; ${described.kind} inputs require an explicit Google Files API upload flow`,
  )
}

async function downloadVeoVideos(
  context: ProviderPollContext,
  response: GoogleVeoOperation,
) {
  const samples = response.response?.generateVideoResponse?.generatedSamples ?? []
  if (!samples.length) {
    throw createMediaRouterError("PROVIDER_ERROR", "Veo operation completed without videos", {
      provider: context.job.provider,
      model: context.job.model,
      raw: response,
    })
  }
  return Promise.all(
    samples.map(async (sample, index) => {
      const uri = sample.video?.uri
      if (!uri) {
        throw createMediaRouterError("PROVIDER_ERROR", `Veo result ${index + 1} is missing a video URI`, {
          provider: context.job.provider,
          model: context.job.model,
          raw: response,
        })
      }
      const download = await context.fetch(uri, {
        headers: authHeaders(context),
      })
      if (!download.ok) {
        throw createMediaRouterError(
          "PROVIDER_ERROR",
          `Failed to download Veo video (${download.status} ${download.statusText})`,
          {
            provider: context.job.provider,
            model: context.job.model,
          },
        )
      }
      return {
        type: "video" as const,
        base64: arrayBufferToBase64(await download.arrayBuffer()),
        mimeType: sample.video?.mimeType ?? download.headers.get("content-type") ?? "video/mp4",
      }
    }),
  )
}

function arrayBufferToBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  let binary = ""
  const chunkSize = 0x8000
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }
  return btoa(binary)
}

function veoJobError(
  response: GoogleVeoOperation,
  provider: string,
  model: string,
): MediaRouterError {
  return createMediaRouterError(
    "PROVIDER_ERROR",
    response.error?.message ?? "Veo video generation failed",
    { provider, model, raw: response },
  )
}

function isLiteModel(model: string): boolean {
  return model === "veo-3.1-lite-generate-preview"
}
