import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const client = await readFile(new URL('../client/client.js', import.meta.url), 'utf8')
const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))

assert.match(client, /const inject = \['std:timer', 'slots'\]/)
assert.match(client, /const timer = ctx\.std\.timer/)
assert.doesNotMatch(client, /ctx\.timer/)
assert.equal(
  pkg.engines.dsh,
  '^0.1.5-rc.2 || ^0.2.0-rc.1 || ^0.3.0-rc.1 || >=0.4.0-alpha.1 <0.5.0-0',
)
assert.match(pkg.peerDependencies['@deepseek-ai/dsh-tools'], />=0\.4\.0-alpha\.1 <0\.5\.0-0/)

console.log('compatibility checks passed')
