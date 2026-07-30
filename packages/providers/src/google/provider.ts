import {
  completed,
  defineHttpProvider,
} from "../http.js"
import {
  assertNoUnusedMediaInputs,
  describeMediaInput,
  getImageInputs,
  mediaInputToInlineBase64,
  providerUsage,
  requirePrompt,
  requestedUsage,
  unsupportedAction,
  unsupportedInput,
} from "../toolkit.js"
import { googleModels } from "./definition.js"

type GoogleImageBlock = {
  type?: string
  mime_type?: string
  data?: string
}

type GoogleResponse = {
  output_image?: GoogleImageBlock
  steps?: Array<{
    content?: GoogleImageBlock[]
  }>
  error?: { message?: string }
}

export const googleProvider = defineHttpProvider<GoogleResponse>({
  id: "google",
  displayName: "Google GenAI",
  baseURL: "https://generativelanguage.googleapis.com/v1beta",
  auth: { type: "api-key", header: "x-goog-api-key" },
  defaultModels: {
    image: "gemini-3.1-flash-image",
  },
  models: googleModels,
  create: {
    request: {
      method: "POST",
      path: "/interactions",
      body: (context) => {
        const dimensions = context.resolved.dimensions
        const images = getImageInputs(context.request)
        if (
          context.request.action &&
          context.request.action !== "generate" &&
          context.request.action !== "reference"
        ) {
          unsupportedAction(context)
        }
        if (context.request.action === "reference" && !images.length) {
          unsupportedInput(context, "input.images", "reference action requires images")
        }
        assertNoUnusedMediaInputs(context, ["referenceImage"])
        return {
          model: context.request.model,
          input: [
            { type: "text", text: requirePrompt(context) },
            ...images.map((input) => googleImageBlock(context, input)),
          ],
          response_format: {
            type: "image",
            aspect_ratio: dimensions?.aspectRatio,
            image_size: dimensions?.resolutionTier,
          },
          ...context.request.providerOptions,
        }
      },
    },
    output: (response, context) => {
      const images = [
        response.output_image,
        ...(response.steps?.flatMap((step) => step.content ?? []) ?? []),
      ].filter((part): part is GoogleImageBlock => Boolean(part?.data && part.type === "image"))

      return completed({
        context,
        assets: images.map((part) => ({
          type: "image" as const,
          base64: part.data,
          mimeType: part.mime_type,
        })),
        raw: response,
        usage: providerUsage(response) ?? requestedUsage(context),
      })
    },
  },
})

function googleImageBlock(context: Parameters<typeof unsupportedInput>[0], input: ReturnType<typeof getImageInputs>[number]) {
  const inline = mediaInputToInlineBase64(input)
  if (inline) {
    return {
      type: "image",
      data: inline.data,
      mime_type: inline.mimeType,
    }
  }

  const described = describeMediaInput(input)
  unsupportedInput(
    context,
    "input.images",
    `Google Interactions image generation requires inline base64 or bytes images; ${described.kind} inputs require an explicit upload flow`,
  )
}
