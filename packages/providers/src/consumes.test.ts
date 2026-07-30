import { describe, expect, it } from "vitest"
import { builtinProviderPlugins } from "./index.js"

// The shared vocabulary is defined by the typed request shapes in
// @miragari/ai-media-router-core types.ts. consumes declarations drive the
// ignored-field warnings in the client, so every options.*/input.* entry must
// reference a real shared field for its media type.
const sharedInputFields: Record<string, string[]> = {
  image: ["prompt", "negativePrompt", "images", "mask"],
  video: [
    "prompt",
    "negativePrompt",
    "image",
    "firstFrame",
    "lastFrame",
    "images",
    "video",
    "videos",
    "audio",
    "audios",
  ],
  audio: ["prompt", "text", "audio", "audios"],
  model3d: ["prompt", "images", "model"],
}

const sharedOptionFields: Record<string, string[]> = {
  image: ["width", "height", "count", "seed", "quality", "outputFormat"],
  video: [
    "width",
    "height",
    "duration",
    "fps",
    "seed",
    "mode",
    "quality",
    "audioEnabled",
  ],
  audio: ["duration", "seed", "voice", "format", "sampleRate"],
  model3d: ["format", "quality", "texture", "seed"],
}

describe("builtin model consumes declarations", () => {
  const models = Object.values(builtinProviderPlugins).flatMap((plugin) =>
    Object.values(plugin.models).map((model) => ({ plugin: plugin.id, model })),
  )

  it("covers every builtin model with at least one declared action", () => {
    for (const { plugin, model } of models) {
      const actions = model.capabilities?.actions ?? {}
      expect(Object.keys(actions).length, `${plugin}/${model.id} has no actions`).toBeGreaterThan(0)
      for (const [action, definition] of Object.entries(actions)) {
        expect(
          definition.consumes?.length,
          `${plugin}/${model.id} action ${action} has no consumes declaration`,
        ).toBeGreaterThan(0)
      }
    }
  })

  it("only references shared fields that exist for the model media type", () => {
    for (const { plugin, model } of models) {
      const inputFields = sharedInputFields[model.type] ?? []
      const optionFields = sharedOptionFields[model.type] ?? []
      for (const [action, definition] of Object.entries(model.capabilities?.actions ?? {})) {
        for (const path of definition.consumes ?? []) {
          const label = `${plugin}/${model.id} action ${action} consumes ${path}`
          expect(
            /^(input|options|providerOptions)\.[A-Za-z0-9_]+$/.test(path),
            `${label} is not a valid path`,
          ).toBe(true)
          const [scope, field] = path.split(".", 2)
          if (scope === "input") {
            expect(inputFields, `${label} references unknown input field`).toContain(field)
          }
          if (scope === "options") {
            expect(optionFields, `${label} references unknown option field`).toContain(field)
          }
        }
      }
    }
  })
})
