import { describe, expect, it } from "vitest"
import { defaultState, exportState, loadState, redact, saveState, STORAGE_KEY } from "./storage.js"

class MemoryStorage implements Storage {
  private readonly entries = new Map<string, string>()
  get length() { return this.entries.size }
  clear() { this.entries.clear() }
  getItem(key: string) { return this.entries.get(key) ?? null }
  key(index: number) { return [...this.entries.keys()][index] ?? null }
  removeItem(key: string) { this.entries.delete(key) }
  setItem(key: string, value: string) { this.entries.set(key, value) }
}

describe("SDK Tester local state", () => {
  it("falls back to a safe starter configuration for malformed storage", () => {
    const storage = new MemoryStorage()
    storage.setItem(STORAGE_KEY, "not JSON")

    const state = loadState(storage)

    expect(state.version).toBe(1)
    expect(state.presets).toHaveLength(1)
    expect(state.providers.openai).toMatchObject({ enabled: false })
  })

  it("persists recognized provider configuration and discards unknown providers", () => {
    const storage = new MemoryStorage()
    const state = defaultState()
    state.providers.openai = { enabled: true, apiKey: "secret", headers: { "X-Test": "yes" } }
    saveState(state, storage)

    const restored = loadState(storage)

    expect(restored.providers.openai).toMatchObject({ enabled: true, apiKey: "secret" })
    expect(restored.providers).not.toHaveProperty("untrusted-provider")
  })

  it("redacts credentials and credential-bearing URLs from default exports", () => {
    const state = defaultState()
    state.providers.openai = { enabled: true, apiKey: "sk-secret" }
    state.history = [{
      id: "run-1",
      createdAt: "2026-07-30T00:00:00.000Z",
      request: {
        type: "image",
        provider: "openai",
        model: "gpt-image-1",
        input: { prompt: "test" },
        providerOptions: { apiKey: "provider-secret" },
      },
    }]

    const exported = exportState(state)

    expect(exported).not.toContain("sk-secret")
    expect(exported).not.toContain("provider-secret")
    expect(exported).toContain("[redacted]")
    expect(redact({ url: "https://example.test/result?key=secret&safe=yes" })).toEqual({
      url: "https://example.test/result?key=%5Bredacted%5D&safe=yes",
    })
  })
})
