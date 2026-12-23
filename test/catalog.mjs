import assert from 'node:assert/strict'
import { appServerModels, providerModels } from '../lib/catalog.js'
import { readAppServerModels, resolveCli } from '../lib/bridge.js'

const live = appServerModels([
  { model: 'gpt-5.6-sol', displayName: 'GPT-5.6 Sol', hidden: false, inputModalities: ['text'], supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'ultra' }] },
  { model: 'codex-auto-review', hidden: true },
  { model: 'gpt-5.6-sol', hidden: true },
  { model: 'gpt-5.6-terra', hidden: true },
  { id: 'gpt-5.6-luna', hidden: false },
])
assert.deepEqual(live.map(({ id }) => id), ['gpt-5.6-sol', 'gpt-5.6-luna'])
assert.equal(live[0].name, 'GPT-5.6 Sol')
assert.equal(live[0].reasoningEfforts.low, 'low')
assert.equal(Object.hasOwn(live[0].reasoningEfforts, 'off'), false, 'Off is unsupported and must not be offered')
assert.equal(Object.hasOwn(live[0].reasoningEfforts, 'minimal'), false)
assert.equal(live[0].reasoningEfforts.ultra, undefined)
for (const row of appServerModels([
  { model: 'gpt-6.2-sol', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }] },
  { model: 'gpt-6.1-sol', supportedReasoningEfforts: [{ reasoningEffort: 'low' }] },
])) {
  assert.equal(Object.hasOwn(row.reasoningEfforts, 'off'), false)
  assert.equal(Object.hasOwn(row.reasoningEfforts, 'minimal'), false)
  assert(!Object.values(row.reasoningEfforts).includes('none'))
}
for (const row of providerModels([
  { slug: 'gpt-6.2-sol', visibility: 'list', supportedInApi: true, supportedEfforts: ['low', 'high'] },
  { slug: 'gpt-6.1-sol', visibility: 'list', supportedInApi: true, supportedEfforts: ['low', 'max'] },
])) {
  assert.equal(Object.hasOwn(row.reasoningEfforts, 'off'), false)
  assert.equal(Object.hasOwn(row.reasoningEfforts, 'minimal'), false)
  assert(!Object.values(row.reasoningEfforts).includes('none'))
}
assert.equal(appServerModels([{ model: 'future-model', supportedReasoningEfforts: [] }])[0].reasoningEfforts, undefined)
assert.equal(providerModels([{ slug: 'future-model', visibility: 'list', supportedInApi: true, supportedEfforts: [] }])[0].reasoningEfforts, undefined)
assert.deepEqual(live[0].input, ['text'])
assert.deepEqual(appServerModels([
  { model: 'multimodal', inputModalities: ['text', 'audio', 'image', 'text', 'video'] },
])[0].input, ['text', 'image'])
assert.equal(Object.hasOwn(appServerModels([
  { model: 'audio-only', inputModalities: ['audio'] },
])[0], 'input'), false)
assert.deepEqual(providerModels([
  { slug: 'cached-multimodal', visibility: 'list', inputModalities: ['text', 'audio', 'image'] },
])[0].input, ['text', 'image'])
assert.equal(Object.hasOwn(providerModels([
  { slug: 'cached-audio', visibility: 'list', inputModalities: ['audio'] },
])[0], 'input'), false)
assert.deepEqual(providerModels([
  { slug: 'gpt-5.6-sol', visibility: 'hide', supportedInApi: true },
  { slug: 'gpt-5.6-terra', visibility: 'hide', supportedInApi: true },
  { slug: 'codex-auto-review', visibility: 'hide', supportedInApi: true },
  { slug: 'gpt-5.6-luna', visibility: 'list', supportedInApi: true },
]).map(({ id }) => id), ['gpt-5.6-sol', 'gpt-5.6-luna'])
assert(!providerModels([
  { slug: 'gpt-5.6-sol', visibility: 'hide', supportedInApi: false },
  { slug: 'gpt-5.6-luna', visibility: 'list', supportedInApi: true },
]).some(({ id }) => id === 'gpt-5.6-sol'))

const calls = []
const server = { call: async (method, params) => {
  calls.push({ method, params })
  return { ok: true, result: calls.length === 1
    ? { data: [{ model: 'gpt-5.6-sol' }], nextCursor: 'page-two' }
    : { data: [{ model: 'gpt-5.6-terra' }], nextCursor: null } }
} }
const pages = await readAppServerModels(server)
assert.equal(pages.ok, true)
assert.equal(pages.models.length, 2)
assert.deepEqual(calls.map(({ params }) => params.cursor), [undefined, 'page-two'])
assert(calls.every(({ method, params }) => method === 'model/list' && params.includeHidden === true))
assert.deepEqual(await readAppServerModels({ call: async () => ({ ok: false, error: 'offline' }) }), { ok: false, error: 'offline' })
const appBin = process.env.CODEX_APP_EXE
if (appBin) {
  assert.equal(resolveCli(), appBin, 'Desktop bundled CLI must win over stale hashed installations')
  assert.equal(resolveCli('C:/nonexistent/codex.exe'), null, 'explicit override must retain priority')
}
console.log('Model catalog checks passed')
