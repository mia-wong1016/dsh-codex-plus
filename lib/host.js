/**
 * Host half — quota, provider wiring, and token upkeep for a locally logged-in
 * Codex (ChatGPT Plus/Pro) subscription.
 *
 * Reading the quota also (re)registers the subscription route in the host's
 * `llm-pi-ai` settings so the Codex models become selectable in DSH, and keeps
 * the OAuth access token fresh so that route never 401s on its own.
 * @module dsh-codex-plus/host
 */

import { defineTool } from '@deepseek-ai/dsh-tools'
import { appServerModels, providerModels } from './catalog.js'
import {
  AppServer,
  consumeResetCredit,
  ensureAccessToken,
  readAppServerModels,
  readModelCatalog,
  readStatus,
  resolveCli,
  resolveCodexHome,
  runTask,
} from './bridge.js'

export const name = 'codex-plus'
export const inject = ['settingsController', 'credentials', 'tools', 'webServer']

/** Default route the provider profile is written to (an installed pi-ai catalog route). */
const DEFAULT_PROVIDER = 'openai-codex'
const SETTINGS_NS = 'llm-pi-ai'
const BASE_URL = 'https://chatgpt.com/backend-api'
const SYNC_MIN_INTERVAL_MS = 10 * 60 * 1000

function credentialRef(provider) {
  return `${provider.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`
}

/**
 * Apply the plugin.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {object} config resolved plugin config
 */
export function apply(ctx, config = {}) {
  const workspace = config.workspace || process.cwd()
  const providerRoute = config.providerRoute || DEFAULT_PROVIDER
  const providerDisplayName = config.providerDisplayName || 'Codex (ChatGPT Plus/Pro)'
  const syncProviders = config.syncProviders !== false
  const ref = config.credentialRef || credentialRef(providerRoute)

  let server = null
  let lastSyncAt = 0
  let lastSyncResult = null

  function cliPath() {
    return resolveCli(config.codexBin) || config.codexBin || null
  }

  function codexHome() {
    return resolveCodexHome(config.codexHome)
  }

  function appServer() {
    const bin = cliPath()
    if (!server || server.bin !== bin) {
      if (server) server.stop()
      server = new AppServer({ bin, codexHome: codexHome(), cwd: workspace })
    }
    return server
  }

  ctx.effect(() => () => {
    if (server) server.stop()
    server = null
  })

  /**
   * Keep the subscription route usable: fresh token in the credential store,
   * provider profile in settings.yaml, and a report of the served model ids.
   */
  async function syncProvider(force) {
    const now = Date.now()
    if (!force && lastSyncAt !== 0 && now - lastSyncAt < SYNC_MIN_INTERVAL_MS) return lastSyncResult
    const summary = { at: Math.floor(now / 1000) }
    try {
      const home = codexHome()
      const token = await ensureAccessToken({ codexHome: home })
      if (!token.ok) {
        summary.ok = false
        summary.error = token.error
      } else {
        summary.tokenExpiresAt = token.expiresAt
        summary.tokenRefreshed = token.refreshed === true
        summary.tokenNote = token.note
        if (syncProviders) {
          await ctx.credentials.set(ref, token.token)
          summary.credentialWritten = true
          let liveCatalog = { ok: false, error: 'Codex CLI not found' }
          if (cliPath()) {
            try {
              liveCatalog = await readAppServerModels(appServer())
            } catch (cause) {
              liveCatalog = { ok: false, error: String((cause && cause.message) || cause).slice(0, 300) }
            }
          }
          const liveModels = liveCatalog.ok ? appServerModels(liveCatalog.models) : []
          const cachedCatalog = liveModels.length === 0 ? await readModelCatalog(home) : []
          const models = liveModels.length > 0 ? liveModels : providerModels(cachedCatalog)
          summary.catalogSource = liveModels.length > 0
            ? 'codex app-server model/list'
            : cachedCatalog.length > 0 ? 'models_cache.json' : 'fallback'
          if (liveModels.length === 0) {
            summary.catalogWarning = liveCatalog.error || 'Codex app-server returned no selectable models'
          } else if (liveModels.some((model) => model.id === 'gpt-5.6-sol'
            && liveCatalog.models.some((entry) => (entry?.id === 'gpt-5.6-sol' || entry?.model === 'gpt-5.6-sol') && entry.hidden === true))) {
            summary.catalogNote = 'GPT-5.6 Sol 在 Codex 目录中标记为隐藏，因桌面客户端提供选项而纳入；可调用性取决于当前账号。'
          }
          const profile = {
            apiKeyEnv: ref,
            displayName: providerDisplayName,
            // `api` is deliberately NOT written here.
            //
            // dsh-llm-pi-ai validates `providers.<route>.api` as a union of the
            // protocols its own PROTOCOLS table registers, which on this host
            // build is only openai-completions | openai-responses |
            // anthropic-messages. Naming 'openai-codex-responses' was rejected
            // outright ("expected ... but got ..."), so the profile was never
            // stored and the route never registered.
            //
            // Omitting it is the configuration the host actually supports:
            // buildProvider() reuses the installed pi-ai catalog provider when
            // the route exists in the catalog and no api is named
            // (`openai-codex` IS shipped by pi-ai, with its own Codex responses
            // adapter and OAuth auth). routeAuth() then merges the catalog's
            // OAuth with this profile's named credential, which is exactly what
            // the apiKeyEnv above is for.
            baseURL: BASE_URL,
            models,
          }
          try {
            await ctx.settingsController.mutate(SETTINGS_NS, [
              { op: 'set', path: ['providers', providerRoute], value: profile },
            ], undefined)
            summary.settingsVia = 'settingsController.mutate'
            summary.configuredModels = models.map((model) => model.id)
          } catch (error) {
            summary.settingsError = String((error && error.message) || error).slice(0, 300)
          }
          const llm = ctx.get('llm')
          if (llm !== undefined) {
            try {
              const list = await llm.listModels(providerRoute)
              summary.models = list.map((model) => String(model.id))
            } catch (error) {
              summary.modelsError = String((error && error.message) || error).slice(0, 300)
            }
          }
        }
        summary.ok = !summary.settingsError && !summary.modelsError
        if (!summary.ok) summary.error = summary.settingsError || summary.modelsError
      }
    } catch (error) {
      summary.ok = false
      summary.error = String((error && error.message) || error)
    }
    lastSyncAt = now
    lastSyncResult = summary
    return summary
  }

  async function statusWithProvider() {
    const cli = cliPath()
    if (!cli) {
      const provider = await syncProvider(false)
      return { ok: false, error: 'Codex CLI not found; set config.codexBin or DSH_CODEX_BIN', provider }
    }
    const status = await readStatus(appServer())
    const provider = await syncProvider(false)
    return { ...status, codexHome: codexHome(), provider }
  }

  // The panel reaches the host over same-origin HTTP: the web server already applies its own
  // browser-session policy to these routes, so no second channel is invented for the UI.
  function sendJson(res, status, payload) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    res.end(JSON.stringify(payload))
  }

  async function readJsonBody(req, maxBytes = 16384) {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > maxBytes) throw new Error(`request body exceeds ${maxBytes} bytes`)
      chunks.push(chunk)
    }
    if (chunks.length === 0) return {}
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON object required')
    return value
  }

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/codex-plus/status',
    handler: async (req, res) => {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'GET required' })
      try {
        sendJson(res, 200, await statusWithProvider())
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
      }
    },
  }), 'codex-plus: status route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/codex-plus/sync',
    handler: async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST required' })
      try {
        sendJson(res, 200, await syncProvider(true))
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
      }
    },
  }), 'codex-plus: sync route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/codex-plus/reset',
    handler: async (req, res) => {
      if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'POST required' })
      try {
        const body = await readJsonBody(req)
        const creditId = typeof body.creditId === 'string' ? body.creditId.trim() : ''
        if (!creditId) return sendJson(res, 400, { ok: false, error: 'creditId is required' })
        const result = await consumeResetCredit(appServer(), { creditId })
        sendJson(res, result.ok ? 200 : 502, result)
      } catch (error) {
        sendJson(res, 500, { ok: false, error: String((error && error.message) || error) })
      }
    },
  }), 'codex-plus: reset route')

  ctx.tools.register(defineTool({
    name: 'codex_quota',
    description: 'Read the local Codex (ChatGPT Plus/Pro) subscription quota — 5-hour window, weekly window, reset credits — and keep the Codex provider route in DSH up to date.',
    parameters: {},
    output: {
      schema: { type: 'json' },
      render: (args, value) => [{ type: 'text', text: JSON.stringify(value, null, 1) }],
    },
    async execute() {
      const status = await statusWithProvider()
      if (!status.ok) return { ok: false, error: status.error || 'status failed', providerSynced: Boolean(status.provider && status.provider.ok) }
      return {
        ok: true,
        plan: (status.account && status.account.planType) || '',
        email: (status.account && status.account.email) || '',
        primary: status.rateLimits ? status.rateLimits.primary : null,
        secondary: status.rateLimits ? status.rateLimits.secondary : null,
        resetCredits: status.resetCredits ? status.resetCredits.availableCount : 0,
        fetchedAt: status.fetchedAt,
        providerSynced: Boolean(status.provider && status.provider.ok),
        providerError: (status.provider && status.provider.error) || '',
        providerModels: (status.provider && status.provider.models) || null,
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'codex_models_sync',
    description: 'Refresh the Codex subscription token and re-register the Codex models in DSH, then report which model ids DSH now serves for that route.',
    parameters: {},
    output: {
      schema: { type: 'json' },
      render: (args, value) => [{ type: 'text', text: JSON.stringify(value, null, 1) }],
    },
    async execute() {
      return await syncProvider(true)
    },
  }))

  ctx.tools.register(defineTool({
    name: 'codex',
    description: 'Delegate a self-contained task to the local Codex agent (ChatGPT Plus/Pro subscription models such as gpt-5.6-sol). Returns the final answer text. Use for a second opinion, a fresh-context review, or an independent subtask; the Codex agent cannot see this conversation.',
    parameters: {
      prompt: { type: 'string', description: 'Full self-contained instruction for the Codex agent.', required: true },
      model: { type: 'string', description: 'Codex model slug (for example gpt-5.6-sol). Defaults to the account default.' },
      effort: { type: 'string', description: 'Reasoning effort.', enum: ['default', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
      sandbox: { type: 'string', description: 'Filesystem sandbox for the Codex agent.', enum: ['read-only', 'workspace-write', 'danger-full-access'] },
      cwd: { type: 'string', description: 'Working directory for the Codex agent. Defaults to the session workspace.' },
      timeoutMs: { type: 'integer', description: 'Hard timeout in milliseconds (default 300000).' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: { type: 'boolean' },
          text: { type: 'string' },
          model: { type: 'string' },
          sandbox: { type: 'string' },
          cwd: { type: 'string' },
          elapsedMs: { type: 'integer' },
          threadId: { type: 'string' },
          error: { type: 'string' },
        },
      },
      render: (args, value) => {
        if (!value) return [{ type: 'text', text: 'codex: no result' }]
        if (value.ok === false && value.error) return [{ type: 'text', text: `codex failed: ${value.error}` }]
        const head = `codex(${value.model || 'default'}, ${value.sandbox || ''}, ${Math.round((value.elapsedMs || 0) / 1000)}s)`
        return [{ type: 'text', text: `${head}\n\n${String(value.text || '').slice(0, 4000)}` }]
      },
    },
    async execute(args) {
      const result = await runTask({
        bin: cliPath(),
        codexHome: codexHome(),
        prompt: String(args.prompt || ''),
        model: args.model ? String(args.model) : undefined,
        effort: args.effort ? String(args.effort) : undefined,
        sandbox: args.sandbox ? String(args.sandbox) : 'read-only',
        cwd: args.cwd ? String(args.cwd) : workspace,
        timeoutMs: typeof args.timeoutMs === 'number' ? args.timeoutMs : 300000,
      })
      return {
        ok: result.ok === true,
        text: String(result.text || ''),
        model: String(result.model || args.model || 'default'),
        sandbox: String(result.sandbox || 'read-only'),
        cwd: String(result.cwd || workspace),
        elapsedMs: typeof result.elapsedMs === 'number' ? result.elapsedMs : 0,
        threadId: String(result.threadId || ''),
        error: String(result.error || '').slice(0, 1000),
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'codexprobe',
    description: 'Diagnostic: report the resolved Codex CLI, Codex home, cached model catalog, and quota read result.',
    parameters: {},
    output: {
      schema: { type: 'json' },
      render: (args, value) => [{ type: 'text', text: JSON.stringify(value, null, 1).slice(0, 6000) }],
    },
    async execute() {
      const catalog = await readModelCatalog(codexHome())
      const status = await statusWithProvider()
      return {
        bin: cliPath(),
        codexHome: codexHome(),
        catalog: catalog.map((model) => model.slug),
        statusOk: status.ok === true,
        statusError: status.error || null,
        provider: status.provider || null,
      }
    },
  }))
}
