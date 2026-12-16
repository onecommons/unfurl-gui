#!/usr/bin/env node
/*
 * Checks the Vue 3 compat layer against a checkout of the unfurl.cloud GitLab
 * fork, so oc-pages resolves the same modules in both builds:
 *
 * - the compat aliases in rspack.config.mjs name the same targets as the
 *   fork's CONTEXT_ALIASES;
 * - each file in src/assets/javascripts/vue3compat/ headed "Copied verbatim
 *   from the unfurl.cloud GitLab fork" matches the fork's file it names.
 *
 * CI has no fork checkout, so run it by hand at each fork upgrade:
 *
 *   ./scripts/src/check-fork-compat.js ~/_dev/gdk-oc/gitlab
 *
 * Exits 1 on any difference.
 */
const fs = require('fs')
const path = require('path')
const {pathToFileURL} = require('url')

const ROOT = path.resolve(__dirname, '../..')
const SHIMS = path.join(ROOT, 'src/assets/javascripts/vue3compat')
const FORK_ALIASES = 'config/vue3migration/aliases.js'
const FORK_SHIMS = 'app/assets/javascripts/lib/utils/vue3compat'

const COMPAT_NAMES = ['vue', '@vue/compat', 'vuex', 'vue-router', 'portal-vue', 'vue-demi']
// the fork's own components need these; nothing standalone renders does
const FORK_ONLY = ['vue-apollo', 'vuedraggable', 'vue-virtual-scroll-list']

const COPY_HEADER = /^\/\*\n \* Copied verbatim from the unfurl\.cloud GitLab fork:\n \*   (\S+)\n(?: \*.*\n)*? \*\/\n/

const problems = []
const report = (ok, line) => {
  console.log(`${ok ? 'ok  ' : 'DIFF'} ${line}`)
  if (!ok) problems.push(line)
}

// an alias target, in terms both checkouts share
function describe(target, {shimDir, root}) {
  if (!path.isAbsolute(target)) return target
  if (target.startsWith(shimDir + path.sep)) return `shim ${path.relative(shimDir, target)}`
  const nodeModules = path.join(root, 'node_modules') + path.sep
  if (target.startsWith(nodeModules)) return target.slice(nodeModules.length)
  return `outside the compat layer: ${path.relative(root, target)}`
}

function checkAliases(fork, alias) {
  const file = path.join(fork, FORK_ALIASES)
  if (!fs.existsSync(file)) {
    report(false, `${FORK_ALIASES} is not in the fork: find where CONTEXT_ALIASES moved and update this script and rspack.config.mjs's comment`)
    return
  }
  const {CONTEXT_ALIASES} = require(file)
  const forkSide = {shimDir: path.join(fork, FORK_SHIMS), root: fork}
  const ourSide = {shimDir: SHIMS, root: ROOT}

  for (const name of COMPAT_NAMES) {
    const theirs = CONTEXT_ALIASES[name]
    const ours = alias[`${name}$`]
    if (!theirs || !ours) {
      report(false, `alias ${name}: ${theirs ? 'missing here' : 'missing in the fork'}`)
      continue
    }
    const [a, b] = [describe(ours, ourSide), describe(theirs, forkSide)]
    report(a === b, `alias ${name}: ${a === b ? a : `${a} here, ${b} in the fork`}`)
  }

  const unexpected = Object.keys(CONTEXT_ALIASES).filter(name => !COMPAT_NAMES.includes(name) && !FORK_ONLY.includes(name))
  for (const name of unexpected) report(false, `alias ${name}: new in the fork; alias it here too, or add it to FORK_ONLY`)
}

function checkShims(fork) {
  for (const name of fs.readdirSync(SHIMS).filter(name => name.endsWith('.js')).sort()) {
    const text = fs.readFileSync(path.join(SHIMS, name), 'utf8')
    const header = text.match(COPY_HEADER)
    if (!header) {
      console.log(`--   ${name}: not a verbatim copy, skipped`)
      continue
    }
    const source = path.join(fork, header[1])
    if (!fs.existsSync(source)) {
      report(false, `${name}: ${header[1]} is not in the fork`)
      continue
    }
    report(text.slice(header[0].length) === fs.readFileSync(source, 'utf8'), `${name}: ${header[1]}`)
  }
}

async function main() {
  const fork = process.argv[2]
  if (!fork || !fs.existsSync(path.join(fork, FORK_SHIMS))) {
    console.error(`usage: ${path.relative(process.cwd(), __filename)} <fork checkout>  (no ${FORK_SHIMS} under ${fork || 'it'})`)
    process.exit(2)
  }
  const {default: config} = await import(pathToFileURL(path.join(ROOT, 'rspack.config.mjs')).href)
  checkAliases(path.resolve(fork), config.resolve.alias)
  checkShims(path.resolve(fork))
  if (problems.length) {
    console.log(`\n${problems.length} difference(s) from the fork`)
    process.exit(1)
  }
  console.log('\nthe compat layer matches the fork')
}

main()
