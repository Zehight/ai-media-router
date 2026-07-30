import { builtinProviderPlugins } from "@miragari/ai-media-router"
import type { ProviderPlugin } from "@miragari/ai-media-router-core"
import type { PublicProvider, TesterMediaType } from "./types.js"

export const testerProviders: PublicProvider[] = Object.values(builtinProviderPlugins).map((plugin) => ({
  id: plugin.id,
  displayName: plugin.displayName,
  defaultModels: plugin.defaultModels,
  models: plugin.models,
  supportsCancel: Boolean(plugin.driver.cancel),
}))

export const mediaTypes: Array<{ id: TesterMediaType; label: string }> = [
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
  { id: "model3d", label: "3D 模型" },
]

export function providerFor(id: string): PublicProvider | undefined {
  return testerProviders.find((provider) => provider.id === id)
}

export function modelsFor(providerId: string, type: TesterMediaType) {
  const provider = providerFor(providerId)
  if (!provider) return []
  return Object.values(provider.models).filter((model) => model.type === type)
}

export function defaultModelFor(providerId: string, type: TesterMediaType): string | undefined {
  const provider = providerFor(providerId)
  return provider?.defaultModels?.[type] ?? modelsFor(providerId, type)[0]?.id
}

export function isTerminal(status: string | undefined): boolean {
  return status === "succeeded" || status === "failed" || status === "cancelled"
}

export function displayCapabilities(plugin: ProviderPlugin, modelId: string): string[] {
  const model = plugin.models[modelId]
  if (!model) return []
  const capabilities = model.capabilities
  return [
    model.async ? "异步任务" : "同步返回",
    ...(capabilities?.durations?.length ? [`支持 ${capabilities.durations.join(" / ")} 秒`] : []),
    ...(capabilities?.dimensions?.aspectRatios?.length
      ? [capabilities.dimensions.aspectRatios.join(" · ")]
      : []),
    ...(capabilities?.dimensions?.image?.resolutionTiers?.length
      ? [capabilities.dimensions.image.resolutionTiers.join(" · ")]
      : []),
    ...(capabilities?.dimensions?.video?.resolutions?.length
      ? [capabilities.dimensions.video.resolutions.join(" · ")]
      : []),
    ...(capabilities?.maxImages != null ? [`最多 ${capabilities.maxImages} 个图片输入`] : []),
  ]
}

export const statusLabels: Record<string, string> = {
  queued: "排队中",
  running: "生成中",
  succeeded: "已完成",
  failed: "生成失败",
  cancelled: "已取消",
}

export const actionLabels: Record<string, string> = {
  generate: "生成",
  reference: "参考生成",
  edit: "编辑",
  continue: "续写",
}

export function statusLabel(status: string | undefined): string {
  return statusLabels[status ?? ""] ?? "未开始"
}

export function actionLabel(action: string): string {
  return actionLabels[action] ?? action
}

