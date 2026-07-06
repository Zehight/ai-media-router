import { createMediaRouter } from "@miragari/ai-media-router"

const openaiApiKey = process.env.OPENAI_API_KEY

if (!openaiApiKey) {
  throw new Error("Set OPENAI_API_KEY before running this example")
}

const client = createMediaRouter({
  provider: "openai",
  providers: {
    openai: openaiApiKey,
  },
  image: {
    model: "gpt-image-1",
  },
})

const result = await client.generateImage({
  prompt: "a clean product render of a white desk lamp",
  width: 1024,
  height: 1024,
  quality: "high",
})

console.log(JSON.stringify(result, null, 2))
