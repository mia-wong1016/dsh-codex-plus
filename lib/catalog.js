/**
 * Catalog mapping — turn the official Codex app-server model list (or the
 * local cache on failure) into the `models` rows `llm-pi-ai` accepts.
 *
 * The Codex catalog is the account's live source of truth: it changes with plan
 * tier, rollout, and client version. Hard-coding its contents leaves the DSH
 * picker stale, so the provider profile follows the live listing instead.
 *
 * `llm-pi-ai` validates `reasoningEfforts` keys against a fixed set and refuses
 * any key outside it (today `off`, `minimal`, `low`, `medium`, `high`, `xhigh`,
 * `max`, each usable once). Codex additionally advertises `ultra`, which has no
 * schema key here, so such levels are dropped rather than written and rejected.
 * @module dsh-codex-plus/catalog
 */

/** Used only when both the live Codex listing and local cache are unavailable. */
export const FALLBACK_CODEX_MODELS = [
  { id: 'gpt-5.6-luna' },
  { id: 'gpt-5.6-sol' },
  { id: 'gpt-5.6-terra' },
  { id: 'gpt-6-astra' },
  { id: 'gpt-6-luna' },
  { id: 'gpt-6-sol' },
]

/** Codex-advertised levels that `llm-pi-ai` accepts as `reasoningEfforts` keys. */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max']

/** `llm-pi-ai` only accepts these input modalities, even if Codex lists more. */
const INPUT_MODALITIES = new Set(['text', 'image'])

function supportedInput(model) {
  if (!Array.isArray(model.inputModalities)) return undefined
  const modalities = [...new Set(model.inputModalities.filter((item) => INPUT_MODALITIES.has(item)))]
  return modalities.length > 0 ? modalities : undefined
}

/**
 * Build one `reasoningEfforts` map for a catalog entry.
 * @param {object} model catalog entry
 * @returns {Record<string, string> | undefined} `undefined` when nothing is declarable
 */
export function effortMap(model) {
  const declared = new Set(
    (Array.isArray(model.supportedEfforts) ? model.supportedEfforts : [])
      .filter((effort) => typeof effort === 'string'),
  )
  const levels = EFFORT_LEVELS.filter((level) => declared.has(level))
  // Do not invent Off/Minimal: Codex may reject `none`, and the selected
  // model's installed catalog can provide its own defaults if none are listed.
  if (levels.length === 0) return undefined
  return Object.fromEntries(levels.map((level) => [level, level]))
}

/**
 * Map the current account's Codex app-server catalog to provider rows.
 * Codex Desktop offers gpt-5.6-sol even when the CLI marks it hidden; that one
 * verified user-facing exception is included. Other hidden/internal entries and
 * repeated IDs stay out of the picker.
 * @param {Array<object>} catalog entries from `readAppServerModels`
 * @returns {Array<object>} rows for the `llm-pi-ai` provider profile
 */
export function appServerModels(catalog) {
  if (!Array.isArray(catalog)) return []
  const seen = new Set()
  return catalog.flatMap((model) => {
    const id = typeof model?.model === 'string' && model.model.trim()
      ? model.model.trim()
      : typeof model?.id === 'string' ? model.id.trim() : ''
    if (!id || (model.hidden === true && id !== 'gpt-5.6-sol') || seen.has(id)) return []
    seen.add(id)
    const row = { id }
    if (typeof model.displayName === 'string' && model.displayName.trim()) row.name = model.displayName
    const input = supportedInput(model)
    if (input) row.input = input
    const efforts = effortMap({
      supportedEfforts: Array.isArray(model.supportedReasoningEfforts)
        ? model.supportedReasoningEfforts.map((item) => item?.reasoningEffort)
        : [],
    })
    if (efforts !== undefined) row.reasoningEfforts = efforts
    return [row]
  })
}

/**
 * Map the local catalog cache when the live app-server listing is unavailable.
 * Only listed, API-supported models plus the Desktop-visible gpt-5.6-sol
 * exception are selected; an unreadable or empty cache falls back to the
 * small built-in compatibility list.
 * @param {Array<object>} catalog entries from `readModelCatalog`
 * @returns {Array<object>} rows for the `llm-pi-ai` provider profile
 */
export function providerModels(catalog) {
  const rank = (model) => (Number.isFinite(model.priority) ? model.priority : Number.MAX_SAFE_INTEGER)
  const visible = (Array.isArray(catalog) ? catalog : [])
    .filter((model) => model
      && typeof model.slug === 'string'
      && model.slug.length > 0
      && (model.visibility === 'list' || model.slug === 'gpt-5.6-sol')
      && model.supportedInApi !== false)
    .sort((left, right) => rank(left) - rank(right))

  if (visible.length === 0) return FALLBACK_CODEX_MODELS.map((model) => ({ ...model }))

  return visible.map((model) => {
    const row = { id: model.slug }
    if (typeof model.displayName === 'string' && model.displayName.length > 0) row.name = model.displayName
    if (Number.isFinite(model.contextWindow) && model.contextWindow > 0) row.contextWindow = model.contextWindow
    const input = supportedInput(model)
    if (input) row.input = input
    const efforts = effortMap(model)
    if (efforts !== undefined) row.reasoningEfforts = efforts
    return row
  })
}
