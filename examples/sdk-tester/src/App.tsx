import { useEffect, useMemo, useRef, useState } from "react"
import type {
  GenerationJob,
  GenerationRequest,
  GenerationResult,
  MediaAsset,
  MediaInput,
  MediaRouterError,
} from "@miragari/ai-media-router-core"
import type { RunOptions } from "@miragari/ai-media-router-client"
import {
  cancelJob,
  createJob,
  errorFromUnknown,
  generateJob,
  refreshJob,
  waitForJob,
} from "./api.js"
import {
  actionLabel,
  defaultModelFor,
  displayCapabilities,
  isTerminal,
  mediaTypes,
  modelsFor,
  providerFor,
  statusLabel,
  testerProviders,
} from "./providers.js"
import {
  appendHistory,
  createHistoryEntry,
  defaultState,
  exportState,
  loadState,
  redact,
  sanitizeState,
  saveState,
} from "./storage.js"
import type {
  TesterHistoryEntry,
  TesterMediaType,
  TesterPreset,
  TesterState,
} from "./types.js"

type Draft = {
  prompt: string
  negativePrompt: string
  image?: MediaInput
  firstFrame?: MediaInput
  lastFrame?: MediaInput
  images: MediaInput[]
  mask?: MediaInput
  video?: MediaInput
  videos: MediaInput[]
  audio?: MediaInput
  audios: MediaInput[]
  sourceModel?: MediaInput
  text: string
}

type BusyOperation = "create" | "generate" | "status" | "wait" | "cancel"

type Lightbox = { kind: "image" | "video"; source: string }

const emptyDraft = (): Draft => ({
  prompt: "",
  negativePrompt: "",
  images: [],
  videos: [],
  audios: [],
  text: "",
})

export function App() {
  const [state, setState] = useState<TesterState>(() => loadState())
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [job, setJob] = useState<GenerationJob>()
  const [result, setResult] = useState<GenerationResult>()
  const [error, setError] = useState<MediaRouterError>()
  const [busy, setBusy] = useState<BusyOperation>()
  const [optionsText, setOptionsText] = useState("{}")
  const [providerOptionsText, setProviderOptionsText] = useState("{}")
  const [runOptionsText, setRunOptionsText] = useState("{\n  \"dimensionMode\": \"nearest\"\n}")
  const [autoPoll, setAutoPoll] = useState(true)
  const [runStartedAt, setRunStartedAt] = useState<number>()
  const [runEndedAt, setRunEndedAt] = useState<number>()
  const [lightbox, setLightbox] = useState<Lightbox>()

  const preset = state.presets.find((item) => item.id === state.activePresetId) ?? state.presets[0]
  const provider = providerFor(preset.provider)
  const model = provider?.models[preset.model]
  const enabledProviders = testerProviders.filter((item) => state.providers[item.id]?.enabled)
  const hasProviders = enabledProviders.length > 0
  const availableModels = modelsFor(preset.provider, preset.type)
  const runActive = Boolean(busy === "create" || busy === "generate" || busy === "wait" || (job && !isTerminal(job.status)))

  useEffect(() => saveState(state), [state])
  useEffect(() => {
    setOptionsText(JSON.stringify(preset.options, null, 2))
    setProviderOptionsText(JSON.stringify(preset.providerOptions, null, 2))
    setRunOptionsText(JSON.stringify(preset.runOptions, null, 2))
    setDraft(emptyDraft())
    setJob(undefined)
    setResult(undefined)
    setError(undefined)
    setRunStartedAt(undefined)
    setRunEndedAt(undefined)
  }, [preset.id])
  useEffect(() => {
    if (!autoPoll || !job || isTerminal(job.status)) return
    const timer = window.setTimeout(() => void onStatus(), Math.max(job.pollAfterMs ?? 5_000, 2_000))
    return () => window.clearTimeout(timer)
  }, [autoPoll, job?.id, job?.status, job?.pollAfterMs])
  useEffect(() => {
    if (!runActive && runStartedAt && !runEndedAt) setRunEndedAt(Date.now())
  }, [runActive, runStartedAt, runEndedAt])
  const [, setClockTick] = useState(0)
  useEffect(() => {
    if (!runActive) return
    const timer = window.setInterval(() => setClockTick((tick) => tick + 1), 1_000)
    return () => window.clearInterval(timer)
  }, [runActive])

  const requestPreview = useMemo(() => {
    try {
      return buildRequest(preset, draft, optionsText, providerOptionsText)
    } catch {
      return undefined
    }
  }, [preset, draft, optionsText, providerOptionsText])

  function updateState(updater: (current: TesterState) => TesterState) {
    setState((current) => updater(current))
  }

  function updatePreset(update: Partial<TesterPreset>) {
    updateState((current) => ({
      ...current,
      presets: current.presets.map((item) => item.id === preset.id ? { ...item, ...update } : item),
    }))
  }

  function selectPanel(panel: TesterState["preferences"]["activePanel"]) {
    updateState((current) => ({ ...current, preferences: { ...current.preferences, activePanel: panel } }))
  }

  function selectType(type: TesterMediaType) {
    const candidates = enabledProviders.flatMap((item) => modelsFor(item.id, type).map((candidate) => ({ provider: item.id, model: candidate.id })))
    const fallback = candidates[0] ?? { provider: preset.provider, model: defaultModelFor(preset.provider, type) ?? preset.model }
    updatePreset({ type, provider: fallback.provider, model: fallback.model, action: "generate" })
  }

  function selectProvider(providerId: string) {
    updatePreset({
      provider: providerId,
      model: defaultModelFor(providerId, preset.type) ?? modelsFor(providerId, preset.type)[0]?.id ?? "",
      action: "generate",
    })
  }

  function addPreset() {
    const next: TesterPreset = {
      id: `preset-${crypto.randomUUID()}`,
      name: `未命名测试 ${state.presets.length + 1}`,
      type: preset.type,
      provider: preset.provider,
      model: preset.model,
      action: preset.action,
      options: {},
      providerOptions: {},
      runOptions: { dimensionMode: "nearest" },
    }
    updateState((current) => ({ ...current, presets: [...current.presets, next], activePresetId: next.id }))
  }

  function deletePreset() {
    if (state.presets.length === 1) return
    const remaining = state.presets.filter((item) => item.id !== preset.id)
    updateState((current) => ({ ...current, presets: remaining, activePresetId: remaining[0].id }))
  }

  function parseObject(text: string, name: string): Record<string, unknown> {
    const parsed = JSON.parse(text) as unknown
    if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
      throw new Error(`${name}必须是一个 JSON 对象`)
    }
    return parsed as Record<string, unknown>
  }

  function finalizeRequest(): { request: GenerationRequest; runOptions: RunOptions } {
    return {
      request: buildRequest(preset, draft, optionsText, providerOptionsText),
      runOptions: parseObject(runOptionsText, "运行设置") as RunOptions,
    }
  }

  function record(entry: TesterHistoryEntry) {
    updateState((current) => ({ ...current, history: appendHistory(current.history, entry) }))
  }

  async function run(kind: "create" | "generate") {
    if (busy || !requestPreview) return
    setBusy(kind)
    setError(undefined)
    setResult(undefined)
    setJob(undefined)
    setRunStartedAt(Date.now())
    setRunEndedAt(undefined)
    try {
      const { request, runOptions } = finalizeRequest()
      const entry = createHistoryEntry(request, runOptions)
      if (kind === "create") {
        const created = await createJob({ providers: state.providers, request, runOptions })
        setJob(created)
        record({ ...entry, job: created })
      } else {
        const generated = await generateJob({ providers: state.providers, request, runOptions })
        setResult(generated)
        setJob({
          id: generated.jobId,
          type: generated.type,
          provider: generated.provider,
          providerId: generated.providerId,
          model: generated.model,
          status: "succeeded",
          result: generated,
        })
        record({ ...entry, result: generated })
      }
    } catch (reason) {
      setError(errorFromUnknown(reason))
    } finally {
      setBusy(undefined)
    }
  }

  async function onStatus() {
    if (!job || busy) return
    setBusy("status")
    setError(undefined)
    try {
      const { request } = finalizeRequest()
      const updated = await refreshJob({ providers: state.providers, request, job })
      setJob(updated)
      if (updated.result) setResult(updated.result)
      record({ ...createHistoryEntry(request, {}), job: updated, result: updated.result })
    } catch (reason) {
      setError(errorFromUnknown(reason))
    } finally {
      setBusy(undefined)
    }
  }

  async function onWait() {
    if (!job) return
    setBusy("wait")
    setError(undefined)
    try {
      const { request, runOptions } = finalizeRequest()
      const completed = await waitForJob({ providers: state.providers, request, job, runOptions })
      const completedJob = { ...job, status: "succeeded" as const, result: completed }
      setResult(completed)
      setJob(completedJob)
      record({ ...createHistoryEntry(request, runOptions), job: completedJob, result: completed })
    } catch (reason) {
      setError(errorFromUnknown(reason))
    } finally {
      setBusy(undefined)
    }
  }

  async function onCancel() {
    if (!job) return
    setBusy("cancel")
    setError(undefined)
    try {
      const { request } = finalizeRequest()
      await cancelJob({ providers: state.providers, request, job })
      const cancelled = { ...job, status: "cancelled" as const }
      setJob(cancelled)
      record({ ...createHistoryEntry(request, {}), job: cancelled })
    } catch (reason) {
      setError(errorFromUnknown(reason))
    } finally {
      setBusy(undefined)
    }
  }

  function downloadExport(includeCredentials: boolean) {
    const link = document.createElement("a")
    link.href = URL.createObjectURL(new Blob([exportState(state, includeCredentials)], { type: "application/json" }))
    link.download = "ai-media-router-sdk-tester.json"
    link.click()
    URL.revokeObjectURL(link.href)
  }

  function importState(file: File) {
    void file.text().then((contents) => {
      try {
        setState(sanitizeState(JSON.parse(contents)))
        setError(undefined)
      } catch {
        setError(errorFromUnknown(new Error("所选文件不是有效的 SDK Tester 配置")))
      }
    })
  }

  function loadHistoryEntry(entry: TesterHistoryEntry) {
    updatePreset({
      type: entry.request.type,
      provider: entry.request.provider,
      model: entry.request.model,
      action: entry.request.action,
      options: (entry.request.options as Record<string, unknown> | undefined) ?? {},
      providerOptions: (entry.request.providerOptions as Record<string, unknown> | undefined) ?? {},
      runOptions: entry.runOptions ?? {},
    })
    selectPanel("compose")
    window.setTimeout(() => {
      setDraft(draftFromRequest(entry.request))
      setJob(entry.job ?? (entry.result ? jobFromResult(entry.result) : undefined))
      setResult(entry.result)
      setError(entry.error)
    }, 0)
  }

  const panel = state.preferences.activePanel

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><strong>AI Media Router</strong><span>SDK 测试台</span></div>
      <nav className="tabs" aria-label="测试台页面">
        <button className={panel === "compose" ? "active" : ""} onClick={() => selectPanel("compose")}>工作台</button>
        <button className={panel === "providers" ? "active" : ""} onClick={() => selectPanel("providers")}>Provider<span>{enabledProviders.length}</span></button>
        <button className={panel === "history" ? "active" : ""} onClick={() => selectPanel("history")}>历史<span>{state.history.length}</span></button>
      </nav>
      <div className="topbar-right">
        <p className="hint"><kbd>⌘</kbd> + <kbd>Enter</kbd> 运行</p>
        <label className="toggle"><input type="checkbox" checked={state.preferences.showRaw} onChange={(event) => updateState((current) => ({ ...current, preferences: { ...current.preferences, showRaw: event.target.checked } }))} />调试信息</label>
      </div>
    </header>

    {panel === "providers" && <ProviderPanel state={state} updateState={updateState} onExport={downloadExport} onImport={importState} />}
    {panel === "history" && <HistoryPanel state={state} setState={setState} onLoad={loadHistoryEntry} />}
    {panel === "compose" && (!hasProviders
      ? <div className="panel"><EmptyProviderState onGo={() => selectPanel("providers")} /></div>
      : <section className="workspace">
        <section
          className="composer panel"
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault()
              void run("generate")
            }
          }}
        >
          <div className="composer-scroll">
            <div className="preset-bar">
              <select value={preset.id} onChange={(event) => updateState((current) => ({ ...current, activePresetId: event.target.value }))}>
                {state.presets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <button className="icon-button" onClick={addPreset} title="新建预设" aria-label="新建预设">＋</button>
              <button className="icon-button" onClick={deletePreset} disabled={state.presets.length === 1} title="删除当前预设" aria-label="删除当前预设">🗑</button>
            </div>
            <label className="preset-name">预设名称<input value={preset.name} onChange={(event) => updatePreset({ name: event.target.value })} /></label>

            <section className="section">
              <div className="section-title"><h3>模型</h3><span className="tag">Model</span></div>
              <div className="segments">{mediaTypes.map((type) => <button key={type.id} className={preset.type === type.id ? "active" : ""} onClick={() => selectType(type.id)}>{type.label}</button>)}</div>
              <div className="form-grid two">
                <label>Provider<select value={preset.provider} onChange={(event) => selectProvider(event.target.value)}>
                  {!enabledProviders.some((item) => item.id === preset.provider) && <option value={preset.provider} disabled>{provider?.displayName ?? preset.provider}（未启用）</option>}
                  {enabledProviders.map((item) => <option key={item.id} value={item.id} disabled={!modelsFor(item.id, preset.type).length}>{item.displayName}</option>)}
                </select></label>
                <label>模型<select value={preset.model} onChange={(event) => updatePreset({ model: event.target.value, action: "generate" })}>
                  {availableModels.length === 0 && <option value={preset.model}>{preset.model || "无可用模型"}</option>}
                  {availableModels.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
                </select></label>
              </div>
              {availableModels.length === 0 && <p className="type-hint">当前 Provider 没有「{mediaTypes.find((type) => type.id === preset.type)?.label}」类型的模型，请换一个媒体类型或 Provider。</p>}
              {Object.keys(model?.capabilities?.actions ?? {}).length > 1 && <label>操作<select value={preset.action ?? "generate"} onChange={(event) => updatePreset({ action: event.target.value || undefined })}>{Object.keys(model?.capabilities?.actions ?? { generate: {} }).map((action) => <option key={action} value={action}>{actionLabel(action)} · {action}</option>)}</select></label>}
              <div className="capabilities">
                {model && <span className={model.async ? "badge async" : "badge sync"}>{model.async ? "异步任务" : "同步返回"}</span>}
                {provider && model && displayCapabilities(provider as never, model.id).slice(1).map((hint) => <span key={hint}>{hint}</span>)}
              </div>
            </section>

            <section className="section">
              <div className="section-title"><h3>输入</h3><span className="tag">Input</span></div>
              <RequestFields type={preset.type} draft={draft} setDraft={setDraft} />
            </section>

            <section className="section basic-settings">
              <div className="section-title"><h3>参数</h3><span className="tag">Options</span></div>
              <BasicSettings type={preset.type} model={model} optionsText={optionsText} setOptionsText={setOptionsText} />
              <details className="advanced">
                <summary>高级设置与 JSON 调试</summary>
                <div>
                  <JsonField label="共享 options" value={optionsText} onChange={setOptionsText} helper="SDK 共享参数：width、height、count、seed、duration、fps、quality、voice、texture 等。" />
                  <JsonField label="providerOptions" value={providerOptionsText} onChange={setProviderOptionsText} helper="Provider 专有参数，原样传给当前 adapter。" />
                  <JsonField label="运行设置" value={runOptionsText} onChange={setRunOptionsText} helper="SDK 运行控制：dimensionMode、timeoutMs、intervalMs、maxConcurrency、batch。" />
                  <label>自定义 action（用于验证不支持路径）<input value={preset.action ?? ""} placeholder="例如 experimental-action" onChange={(event) => updatePreset({ action: event.target.value || undefined })} /></label>
                </div>
              </details>
            </section>
          </div>
          <div className="run-bar">
            <button className="primary" disabled={Boolean(busy) || !requestPreview || !availableModels.length} onClick={() => void run("generate")}>{busy === "generate" ? "正在生成…" : "生成"}</button>
            <button className="secondary" disabled={Boolean(busy) || !requestPreview || !availableModels.length} title="只创建任务，不自动等待，用于手动验证任务生命周期" onClick={() => void run("create")}>{busy === "create" ? "创建中…" : "仅创建任务"}</button>
          </div>
        </section>

        <section className="stage">
          <StatusBar
            job={job}
            busy={busy}
            error={error}
            active={runActive}
            elapsedMs={runStartedAt ? (runEndedAt ?? Date.now()) - runStartedAt : undefined}
            autoPoll={autoPoll}
            setAutoPoll={setAutoPoll}
            supportsCancel={Boolean(provider?.supportsCancel)}
            onStatus={() => void onStatus()}
            onWait={() => void onWait()}
            onCancel={() => void onCancel()}
          />
          {error && <ErrorCard error={error} />}
          {result?.warnings?.length ? <div className="warning-card">
            <strong>参数提醒</strong>
            <ul>{result.warnings.map((warning, index) => <li key={index}>{warning.message}</li>)}</ul>
          </div> : null}
          {result
            ? <ResultGallery result={result} onZoom={setLightbox} />
            : !error && <div className="stage-empty">
              <span className="glyph">◇</span>
              <strong>{runActive ? "正在生成，结果会展示在这里" : "生成结果会展示在这里"}</strong>
              <p>{runActive ? "异步任务会自动轮询直到完成。" : "在左侧填写提示词，然后点击「生成」。"}</p>
            </div>}
          {state.preferences.showRaw && <div className="debug-panels">
            {requestPreview && <JsonPanel title="规范化请求预览" value={requestPreview} />}
            {job && <JsonPanel title="任务对象" value={redact(job)} />}
            {result && <JsonPanel title="完整结果对象" value={redact(result)} />}
          </div>}
        </section>
      </section>)}

    <p className="safety-note">密钥仅保存在当前浏览器 localStorage，并只发送给本机 Vite 代理；请勿部署此工具或将开发服务器暴露到不受信任的网络。</p>
    {lightbox && <div className="lightbox" onClick={() => setLightbox(undefined)}>
      {lightbox.kind === "image" ? <img src={lightbox.source} alt="生成结果预览" /> : <video controls autoPlay src={lightbox.source} />}
    </div>}
  </main>
}

function EmptyProviderState({ onGo }: { onGo: () => void }) {
  return <div className="empty-state">
    <span className="glyph">⌁</span>
    <h2>先配置一个 Provider</h2>
    <p>输入 API Key 并启用任意一个 Provider。配置只保存在此浏览器，之后就能测试全部 SDK 请求流程。</p>
    <button className="primary" onClick={onGo}>去配置 Provider</button>
  </div>
}

function StatusBar({ job, busy, error, active, elapsedMs, autoPoll, setAutoPoll, supportsCancel, onStatus, onWait, onCancel }: {
  job: GenerationJob | undefined
  busy: BusyOperation | undefined
  error: MediaRouterError | undefined
  active: boolean
  elapsedMs: number | undefined
  autoPoll: boolean
  setAutoPoll: (value: boolean) => void
  supportsCancel: boolean
  onStatus: () => void
  onWait: () => void
  onCancel: () => void
}) {
  const status = job?.status ?? (busy === "generate" || busy === "create" ? "running" : error ? "failed" : undefined)
  const label = busy === "generate" ? "生成中" : busy === "create" ? "创建任务中" : statusLabel(status)
  return <div className={`status-wrap panel ${active ? "active" : ""}`}>
    <div className={`status-bar ${status ?? "idle"}`}>
      <span className="status-dot" />
      <div className="status-main">
        <strong>{status ? label : "等待开始"}</strong>
        {job && <span className="meta">{job.provider} · {job.model}{job.providerJobId ? ` · ${job.providerJobId}` : ""}</span>}
        {elapsedMs != null && <span className="elapsed">{formatElapsed(elapsedMs)}</span>}
      </div>
      {job && <div className="status-controls">
        {!isTerminal(job.status) && <label className="toggle"><input type="checkbox" checked={autoPoll} onChange={(event) => setAutoPoll(event.target.checked)} />自动轮询</label>}
        <button disabled={Boolean(busy)} onClick={onStatus}>{busy === "status" ? "查询中…" : "查询状态"}</button>
        <button disabled={Boolean(busy) || isTerminal(job.status)} onClick={onWait}>{busy === "wait" ? "等待中…" : "等待完成"}</button>
        <button className="danger" disabled={Boolean(busy) || !supportsCancel || isTerminal(job.status)} onClick={onCancel}>{busy === "cancel" ? "取消中…" : "取消"}</button>
      </div>}
    </div>
    <div className="progress-track"><i /></div>
  </div>
}

function formatElapsed(elapsedMs: number): string {
  const total = Math.max(0, Math.floor(elapsedMs / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
}

function ErrorCard({ error }: { error: MediaRouterError }) {
  return <div className="error-card">
    <strong>请求失败 <code>{error.code}</code>{error.provider ? <code> · {error.provider}</code> : null}</strong>
    <p>{error.message}</p>
    <details><summary>完整错误对象</summary><JsonPanel title="错误详情" value={redact(error)} open /></details>
  </div>
}

function ResultGallery({ result, onZoom }: { result: GenerationResult; onZoom: (lightbox: Lightbox) => void }) {
  return <section>
    <div className="result-head" style={{ marginBottom: 10 }}>
      <h2>生成结果</h2>
      <span className="count">{result.assets.length} 个资产 · {result.provider} · {result.model}</span>
    </div>
    <div className={result.assets.length === 1 ? "gallery single" : "gallery"}>
      {result.assets.map((asset, index) => <AssetCard key={index} asset={asset} index={index} onZoom={onZoom} />)}
    </div>
  </section>
}

function AssetCard({ asset, index, onZoom }: { asset: MediaAsset; index: number; onZoom: (lightbox: Lightbox) => void }) {
  const source = assetSource(asset)
  const meta = [
    asset.mimeType ?? asset.type,
    asset.width && asset.height ? `${asset.width}×${asset.height}` : undefined,
    asset.duration ? `${asset.duration}s` : undefined,
  ].filter(Boolean).join(" · ")
  return <article className="asset-card" style={{ animationDelay: `${Math.min(index, 8) * 60}ms` }}>
    <div className="asset-media">
      {source && asset.type === "image" && <img src={source} alt={`生成图片 ${index + 1}`} onClick={() => onZoom({ kind: "image", source })} />}
      {source && asset.type === "video" && <video controls src={source} />}
      {source && asset.type === "audio" && <audio controls src={source} />}
      {source && asset.type !== "image" && asset.type !== "video" && asset.type !== "audio" && <div className="placeholder">{asset.type} 资产</div>}
      {!source && <div className="placeholder">该资产没有可预览的内容</div>}
    </div>
    <footer className="asset-foot">
      <span className="meta">{meta}</span>
      {source && <a href={source} download={assetFilename(asset, index)}>下载</a>}
      {source && <a href={source} target="_blank" rel="noreferrer">打开</a>}
    </footer>
  </article>
}

function assetSource(asset: MediaAsset): string | undefined {
  if (asset.base64) return `data:${asset.mimeType ?? "application/octet-stream"};base64,${asset.base64}`
  return asset.url
}

function assetFilename(asset: MediaAsset, index: number): string {
  const extension = asset.mimeType?.split("/")[1]?.split(";")[0] ?? asset.type
  return `media-router-${asset.type}-${index + 1}.${extension}`
}

function ProviderPanel({ state, updateState, onExport, onImport }: { state: TesterState; updateState: (updater: (state: TesterState) => TesterState) => void; onExport: (withCredentials: boolean) => void; onImport: (file: File) => void }) {
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({})
  return <section className="provider-page">
    <div className="page-head"><h2>Provider 配置</h2><p>密钥仅保存在当前浏览器 localStorage，经本机代理调用 SDK；默认导出不含密钥。</p></div>
    <div className="provider-grid">{testerProviders.map((provider) => {
      const config = state.providers[provider.id]
      return <article key={provider.id} className={config.enabled ? "provider-card enabled" : "provider-card"}>
        <header>
          <div>
            <h2>{provider.displayName}</h2>
            <span className="sub">{provider.id} · {Object.keys(provider.models).length} 个模型</span>
          </div>
          <label className="switch"><input type="checkbox" checked={config.enabled} onChange={(event) => updateState((current) => ({ ...current, providers: { ...current.providers, [provider.id]: { ...config, enabled: event.target.checked } } }))} /><i /></label>
        </header>
        <label>API Key<div className="secret-input">
          <input type={showKeys[provider.id] ? "text" : "password"} autoComplete="off" value={config.apiKey ?? ""} placeholder="只保存在当前浏览器" onChange={(event) => updateState((current) => ({ ...current, providers: { ...current.providers, [provider.id]: { ...config, apiKey: event.target.value || undefined } } }))} />
          <button type="button" onClick={() => setShowKeys((current) => ({ ...current, [provider.id]: !current[provider.id] }))}>{showKeys[provider.id] ? "隐藏" : "显示"}</button>
        </div></label>
        <details className="provider-advanced">
          <summary>模型列表与高级连接</summary>
          <label>Base URL 覆盖<input value={config.baseURL ?? ""} placeholder="默认使用内置官方地址" onChange={(event) => updateState((current) => ({ ...current, providers: { ...current.providers, [provider.id]: { ...config, baseURL: event.target.value || undefined } } }))} /></label>
          <ul className="model-list">{Object.values(provider.models).map((model) => <li key={model.id}><code>{model.id}</code><span>{mediaTypes.find((type) => type.id === model.type)?.label ?? model.type} · {model.async ? "异步" : "同步"}</span></li>)}</ul>
          <button className="quiet-button" onClick={() => updateState((current) => ({ ...current, providers: { ...current.providers, [provider.id]: { ...config, apiKey: undefined } } }))}>清除这个密钥</button>
        </details>
      </article>
    })}</div>
    <details className="data-management panel">
      <summary>数据管理：导入、导出与清空</summary>
      <div className="data-actions">
        <button onClick={() => onExport(false)}>导出已脱敏配置</button>
        <button className="danger" onClick={() => { if (window.confirm("此文件会包含 API Key，请确认只保存到安全位置。")) onExport(true) }}>导出含密钥配置</button>
        <label className="file-button">导入配置文件<input type="file" accept="application/json" onChange={(event) => event.target.files?.[0] && onImport(event.target.files[0])} /></label>
        <button className="danger" onClick={() => { if (window.confirm("将清除当前浏览器中的全部测试配置和历史记录，是否继续？")) updateState(() => defaultState()) }}>清空本地测试台</button>
      </div>
    </details>
  </section>
}

function HistoryPanel({ state, setState, onLoad }: { state: TesterState; setState: React.Dispatch<React.SetStateAction<TesterState>>; onLoad: (entry: TesterHistoryEntry) => void }) {
  return <section className="history-page">
    <div className="page-head">
      <h2>测试历史</h2>
      <p>点击卡片即可载入配置与结果，重新运行。</p>
      {state.history.length > 0 && <button className="quiet-button clear-history" onClick={() => { if (window.confirm("确定清空全部历史记录？")) setState((current) => ({ ...current, history: [] })) }}>清空历史</button>}
    </div>
    {state.history.length
      ? <div className="history-grid">{state.history.map((entry) => <HistoryCard key={entry.id} entry={entry} onLoad={() => onLoad(entry)} />)}</div>
      : <div className="stage-empty" style={{ minHeight: 260 }}>
        <span className="glyph">◌</span>
        <strong>还没有历史记录</strong>
        <p>完成一次测试后，已脱敏的请求、任务和结果会保存在这里。</p>
      </div>}
  </section>
}

function HistoryCard({ entry, onLoad }: { entry: TesterHistoryEntry; onLoad: () => void }) {
  const status = entry.error ? "failed" : entry.result ? "succeeded" : entry.job?.status ?? "none"
  const cover = entry.result?.assets.find((asset) => assetSource(asset))
  const coverSource = cover ? assetSource(cover) : undefined
  const typeLabel = mediaTypes.find((type) => type.id === entry.request.type)?.label ?? entry.request.type
  const prompt = promptOf(entry.request)
  return <button className="history-card" onClick={onLoad}>
    <div className="history-cover">
      {coverSource && cover?.type === "image" && <img src={coverSource} alt="历史生成结果" loading="lazy" />}
      {coverSource && cover?.type === "video" && <video src={coverSource} muted preload="metadata" />}
      {(!coverSource || (cover?.type !== "image" && cover?.type !== "video")) && <span className="placeholder">{typeLabel}</span>}
      <span className={`status-chip ${status}`}>{status === "none" ? "未运行" : entry.error ? `失败 · ${entry.error.code}` : statusLabel(status)}</span>
    </div>
    <div className="history-body">
      <strong>{entry.request.provider} · {entry.request.model}</strong>
      {prompt && <span className="meta" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{prompt}</span>}
      <span className="meta">{typeLabel} · {new Date(entry.createdAt).toLocaleString()}</span>
    </div>
  </button>
}

function promptOf(request: GenerationRequest): string | undefined {
  const input = request.input as { prompt?: string; text?: string }
  return input.prompt || input.text || undefined
}

function RequestFields({ type, draft, setDraft }: { type: TesterMediaType; draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>> }) {
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))
  const promptLabel = type === "audio" || type === "model3d" ? "提示词（可选）" : "提示词"
  return <div className="request-fields">
    <label className="prompt-field">{promptLabel}<textarea value={draft.prompt} onChange={(event) => set({ prompt: event.target.value })} placeholder={type === "audio" ? "描述声音、氛围或语音风格" : "描述你想生成的内容"} /></label>
    {(type === "image" || type === "video") && <label>负向提示词（可选）<textarea value={draft.negativePrompt} onChange={(event) => set({ negativePrompt: event.target.value })} placeholder="描述希望避免的内容" /></label>}
    {type === "audio" && <label>文本内容<textarea value={draft.text} onChange={(event) => set({ text: event.target.value })} placeholder="需要朗读或生成音频的文本" /></label>}
    {type === "image" && <>
      <MediaSlot label="参考图片" multiple value={draft.images} onChange={(images) => set({ images: images as MediaInput[] })} />
      <MediaSlot label="蒙版（可选）" value={draft.mask} onChange={(mask) => set({ mask: mask as MediaInput | undefined })} />
    </>}
    {type === "video" && <>
      <MediaSlot label="起始图片（可选）" value={draft.image} onChange={(image) => set({ image: image as MediaInput | undefined })} />
      <MediaSlot label="第一帧（可选）" value={draft.firstFrame} onChange={(firstFrame) => set({ firstFrame: firstFrame as MediaInput | undefined })} />
      <MediaSlot label="最后一帧（可选）" value={draft.lastFrame} onChange={(lastFrame) => set({ lastFrame: lastFrame as MediaInput | undefined })} />
      <MediaSlot label="参考图片" multiple value={draft.images} onChange={(images) => set({ images: images as MediaInput[] })} />
      <MediaSlot label="输入视频（可选）" accept="video/*" value={draft.video} onChange={(video) => set({ video: video as MediaInput | undefined })} />
      <MediaSlot label="参考视频" accept="video/*" multiple value={draft.videos} onChange={(videos) => set({ videos: videos as MediaInput[] })} />
      <MediaSlot label="输入音频（可选）" accept="audio/*" value={draft.audio} onChange={(audio) => set({ audio: audio as MediaInput | undefined })} />
      <MediaSlot label="参考音频" accept="audio/*" multiple value={draft.audios} onChange={(audios) => set({ audios: audios as MediaInput[] })} />
    </>}
    {type === "audio" && <>
      <MediaSlot label="输入音频（可选）" accept="audio/*" value={draft.audio} onChange={(audio) => set({ audio: audio as MediaInput | undefined })} />
      <MediaSlot label="参考音频" accept="audio/*" multiple value={draft.audios} onChange={(audios) => set({ audios: audios as MediaInput[] })} />
    </>}
    {type === "model3d" && <>
      <MediaSlot label="参考图片" multiple value={draft.images} onChange={(images) => set({ images: images as MediaInput[] })} />
      <MediaSlot label="源 3D 模型（可选）" accept="model/*,.glb,.gltf,.obj,.fbx" value={draft.sourceModel} onChange={(sourceModel) => set({ sourceModel: sourceModel as MediaInput | undefined })} />
    </>}
  </div>
}

function BasicSettings({ type, model, optionsText, setOptionsText }: { type: TesterMediaType; model: { capabilities?: { supportsSeed?: boolean } } | undefined; optionsText: string; setOptionsText: (value: string) => void }) {
  let options: Record<string, unknown> = {}
  try { options = JSON.parse(optionsText) as Record<string, unknown> } catch { return null }
  const set = (key: string, value: string | boolean) => {
    const next = { ...options }
    if (value === "") delete next[key]
    else if (typeof value === "boolean") next[key] = value
    else next[key] = ["width", "height", "count", "seed", "duration", "fps", "sampleRate"].includes(key) ? Number(value) : value
    setOptionsText(JSON.stringify(next, null, 2))
  }
  const fields: Array<{ key: string; label: string; type?: "number" | "text" }> = []
  if (type === "image" || type === "video") fields.push({ key: "width", label: "宽度", type: "number" }, { key: "height", label: "高度", type: "number" })
  if (type === "image") fields.push({ key: "count", label: "数量", type: "number" }, { key: "quality", label: "质量" })
  if (type === "video") fields.push({ key: "duration", label: "时长（秒）", type: "number" }, { key: "fps", label: "帧率", type: "number" }, { key: "quality", label: "质量" }, { key: "mode", label: "模式" })
  if (type === "audio") fields.push({ key: "duration", label: "时长（秒）", type: "number" }, { key: "voice", label: "音色" }, { key: "format", label: "格式" }, { key: "sampleRate", label: "采样率", type: "number" })
  if (type === "model3d") fields.push({ key: "format", label: "格式" }, { key: "quality", label: "质量" })
  if (model?.capabilities?.supportsSeed) fields.push({ key: "seed", label: "随机种子", type: "number" })
  return <div>
    <div className="form-grid three">{fields.map((field) => <label key={field.key}>{field.label}<input type={field.type ?? "text"} value={String(options[field.key] ?? "")} placeholder="模型默认" onChange={(event) => set(field.key, event.target.value)} /></label>)}</div>
    {type === "video" && <label className="checkbox-field"><input type="checkbox" checked={options.audioEnabled === true} onChange={(event) => set("audioEnabled", event.target.checked)} />生成音频（若模型支持）</label>}
    {type === "model3d" && <label className="checkbox-field"><input type="checkbox" checked={options.texture === true} onChange={(event) => set("texture", event.target.checked)} />生成纹理</label>}
  </div>
}

function MediaSlot({ label, value, onChange, multiple = false, accept = "image/*" }: {
  label: string
  value: MediaInput | MediaInput[] | undefined
  onChange: (value: MediaInput | MediaInput[] | undefined) => void
  multiple?: boolean
  accept?: string
}) {
  const [url, setUrl] = useState("")
  const [showUrl, setShowUrl] = useState(false)
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const values = Array.isArray(value) ? value : value ? [value] : []

  async function addFiles(files: FileList | File[] | null) {
    if (!files) return
    const converted = await Promise.all(Array.from(files).map(fileToMediaInput))
    onChange(multiple ? [...values, ...converted] : converted[0])
  }

  function addUrl() {
    if (!url.trim()) return
    const next = { type: "url" as const, url: url.trim() }
    onChange(multiple ? [...values, next] : next)
    setUrl("")
  }

  function removeAt(index: number) {
    const remaining = values.filter((_, itemIndex) => itemIndex !== index)
    onChange(multiple ? remaining : undefined)
  }

  return <div
    className={dragging ? "media-slot dragging" : "media-slot"}
    onDragEnter={(event) => { event.preventDefault(); dragDepth.current += 1; setDragging(true) }}
    onDragOver={(event) => event.preventDefault()}
    onDragLeave={() => { dragDepth.current -= 1; if (dragDepth.current <= 0) { dragDepth.current = 0; setDragging(false) } }}
    onDrop={(event) => { event.preventDefault(); dragDepth.current = 0; setDragging(false); void addFiles(event.dataTransfer.files) }}
  >
    <div className="slot-head">
      <span className="slot-label">{label}</span>
      <div className="slot-actions">
        <label className="upload-button">选择文件<input type="file" accept={accept} multiple={multiple} onChange={(event) => { void addFiles(event.target.files); event.target.value = "" }} /></label>
        <button type="button" onClick={() => setShowUrl((current) => !current)}>{showUrl ? "收起" : "URL"}</button>
      </div>
    </div>
    {showUrl && <div className="url-input">
      <input value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://… 或 data: URL" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addUrl() } }} />
      <button type="button" onClick={addUrl}>添加</button>
    </div>}
    {values.length > 0 && <div className="media-thumbs">{values.map((item, index) => <MediaThumb key={`${index}-${mediaDescription(item)}`} item={item} onRemove={() => removeAt(index)} />)}</div>}
    {dragging && <p className="drop-hint">松开即可添加文件</p>}
  </div>
}

function MediaThumb({ item, onRemove }: { item: MediaInput; onRemove: () => void }) {
  const preview = mediaPreviewSource(item)
  return <div className="media-thumb" title={mediaDescription(item)}>
    {preview ? <img src={preview} alt={mediaDescription(item)} /> : <span className="file-chip">{mediaShortLabel(item)}</span>}
    <button type="button" aria-label="移除" onClick={onRemove}>✕</button>
  </div>
}

function mediaPreviewSource(item: MediaInput): string | undefined {
  if ("url" in item && /\.(png|jpe?g|webp|gif|avif)(\?|$)/i.test(item.url)) return item.url
  if ("url" in item && item.url.startsWith("data:image/")) return item.url
  if (item.type === "base64" && item.mimeType.startsWith("image/")) return `data:${item.mimeType};base64,${item.data}`
  return undefined
}

function mediaShortLabel(item: MediaInput): string {
  if ("url" in item) return "URL"
  if (item.type === "base64") return `${item.mimeType.split("/")[1] ?? "文件"} ${Math.round(item.data.length / 1366)}KB`
  if (item.type === "bytes") return item.mimeType
  return item.path.split("/").pop() ?? item.path
}

function JsonField({ label, value, onChange, helper }: { label: string; value: string; onChange: (value: string) => void; helper: string }) {
  const invalid = useMemo(() => {
    try { JSON.parse(value); return false } catch { return true }
  }, [value])
  return <label className={invalid ? "json-field invalid" : "json-field"}>
    <span className="field-row"><span>{label}</span>{invalid && <span className="invalid-flag">JSON 无效</span>}</span>
    <textarea value={value} spellCheck={false} onChange={(event) => onChange(event.target.value)} />
    <small>{helper}</small>
  </label>
}

function JsonPanel({ title, value, tone, open = false }: { title: string; value: unknown; tone?: "error"; open?: boolean }) {
  return <details className={tone === "error" ? "json-panel error" : "json-panel"} open={open}><summary>{title}</summary><pre>{JSON.stringify(value, null, 2)}</pre></details>
}

function buildRequest(preset: TesterPreset, draft: Draft, optionsText: string, providerOptionsText: string): GenerationRequest {
  const options = JSON.parse(optionsText) as Record<string, unknown>
  const providerOptions = JSON.parse(providerOptionsText) as Record<string, unknown>
  const common = { type: preset.type, provider: preset.provider, model: preset.model, action: preset.action, options, providerOptions }
  if (preset.type === "image") return { ...common, type: "image", input: compact({ prompt: draft.prompt, negativePrompt: draft.negativePrompt || undefined, images: draft.images.length ? draft.images : undefined, mask: draft.mask }) } as GenerationRequest
  if (preset.type === "video") return { ...common, type: "video", input: compact({ prompt: draft.prompt, negativePrompt: draft.negativePrompt || undefined, image: draft.image, firstFrame: draft.firstFrame, lastFrame: draft.lastFrame, images: draft.images.length ? draft.images : undefined, video: draft.video, videos: draft.videos.length ? draft.videos : undefined, audio: draft.audio, audios: draft.audios.length ? draft.audios : undefined }) } as GenerationRequest
  if (preset.type === "audio") return { ...common, type: "audio", input: compact({ prompt: draft.prompt || undefined, text: draft.text || undefined, audio: draft.audio, audios: draft.audios.length ? draft.audios : undefined }) } as GenerationRequest
  return { ...common, type: "model3d", input: compact({ prompt: draft.prompt || undefined, images: draft.images.length ? draft.images : undefined, model: draft.sourceModel }) } as GenerationRequest
}

function compact<T extends Record<string, unknown>>(record: T): T {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined)) as T
}

function draftFromRequest(request: GenerationRequest): Draft {
  const input = request.input as Partial<Draft> & { prompt?: string; negativePrompt?: string; text?: string; model?: MediaInput }
  return {
    ...emptyDraft(),
    prompt: input.prompt ?? "",
    negativePrompt: input.negativePrompt ?? "",
    text: input.text ?? "",
    image: input.image,
    firstFrame: input.firstFrame,
    lastFrame: input.lastFrame,
    images: input.images ?? [],
    mask: input.mask,
    video: input.video,
    videos: input.videos ?? [],
    audio: input.audio,
    audios: input.audios ?? [],
    sourceModel: input.model,
  }
}

function jobFromResult(result: GenerationResult): GenerationJob {
  return {
    id: result.jobId,
    type: result.type,
    provider: result.provider,
    providerId: result.providerId,
    model: result.model,
    status: "succeeded",
    result,
  }
}

async function fileToMediaInput(file: File): Promise<MediaInput> {
  return {
    type: "base64",
    data: arrayBufferToBase64(await file.arrayBuffer()),
    mimeType: file.type || "application/octet-stream",
  }
}

function arrayBufferToBase64(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  let binary = ""
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  }
  return btoa(binary)
}

function mediaDescription(item: MediaInput): string {
  if ("url" in item) return item.url
  if (item.type === "base64") return `内联文件 · ${item.mimeType} · ${Math.round(item.data.length / 1366)} KB`
  if (item.type === "bytes") return `字节数据 · ${item.mimeType}`
  return item.path
}
