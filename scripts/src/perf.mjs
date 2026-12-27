#!/usr/bin/env node
/*
 * Times page loads on a running Unfurl Cloud. It only loads pages: see isWrite
 * in perf/recorder.mjs. Not Cypress: its proxy hides the document's load time,
 * and it downloads responses again that Chrome takes from its cache.
 *
 *   node scripts/src/perf.mjs --pages draft --states cold,warm --repeat 3
 *
 * States: cold, an empty browser cache; warm, a new tab right after a load of
 * the same page; due, the same once the repositories the page reads are due
 * another git check, which takes over two minutes a load.
 *
 * Signs in with OC_IMPERSONATE and GENERATED_PASSWORD (or OC_USERNAME and
 * OC_PASSWORD) from the environment or ~/.unfurl-perf.env. Needs Node 22+.
 */
import {execFileSync, spawn} from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {parseArgs} from 'util'
import {PAGES} from './perf/pages.mjs'
import {installRecorder} from './perf/recorder.mjs'
import {summarize} from './perf/summary.mjs'

const {values: args} = parseArgs({options: {
  url: {type: 'string', default: process.env.OC_URL || 'https://unfurl.cloud'},
  pages: {type: 'string', default: Object.keys(PAGES).join(',')},
  states: {type: 'string', default: 'cold,warm'},
  repeat: {type: 'string', default: '3'},
  // the gateway allows 100 requests per 10 s
  pause: {type: 'string', default: '3000'},
  // shots of each page as it becomes ready; they slow the page, so not for timing
  screenshots: {type: 'boolean', default: false},
}})
const CHROME = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
// unfurl-server sends max-age=120 for a repository it checks again after that
const DUE_MS = 125000
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function credentials() {
  const file = path.join(os.homedir(), '.unfurl-perf.env')
  // bash wrote the file with %q, so bash reads it
  const read = name => process.env[name] || (fs.existsSync(file)
    ? execFileSync('bash', ['-c', `. "$1"; printf %s "\${${name}}"`, 'bash', file], {env: {}, encoding: 'utf8'})
    : '')
  return {
    username: read('OC_IMPERSONATE') || read('OC_USERNAME'),
    password: read('GENERATED_PASSWORD') || read('OC_PASSWORD'),
  }
}

const cookies = {}
async function request(url, {headers, ...options} = {}) {
  const response = await fetch(new URL(url, args.url), {
    redirect: 'manual', ...options,
    headers: {...headers, cookie: Object.entries(cookies).map(pair => pair.join('=')).join('; ')},
  })
  for(const cookie of response.headers.getSetCookie()) {
    const [name, value] = cookie.split(';')[0].split(/=(.*)/s)
    cookies[name] = value
  }
  return response
}
const csrf = html => /name="csrf-token"[^>]*content="([^"]+)"/.exec(html)?.[1]

async function signIn() {
  const {username, password} = credentials()
  if(!(username && password)) throw new Error('No sign-in settings: see the top of scripts/src/perf.mjs')
  const authenticity_token = csrf(await (await request('/users/sign_in')).text())
  await request('/users/sign_in', {method: 'POST', body: new URLSearchParams({
    authenticity_token, 'user[login]': username, 'user[password]': password, 'user[remember_me]': '0',
  })})
  const user = await (await request('/api/v4/user')).json()
  if(user.username != username) throw new Error(`Sign-in as ${username} failed: ${user.message || 'wrong user'}`)
  // the gateway applies its signed-out rate limits to a browser without known_sign_in
  return Object.entries(cookies)
    .filter(([name]) => name.startsWith('_gitlab_session') || name == 'known_sign_in')
    .map(([name, value]) => ({name, value}))
}

async function signOut() {
  const authenticity_token = csrf(await (await request('/-/user_settings/profile')).text())
  await request('/users/sign_out', {method: 'POST', body: new URLSearchParams({authenticity_token})})
}

/** A DevTools connection: send(method, params, sessionId) and nothing else. */
async function connect(url) {
  const socket = new WebSocket(url)
  const pending = new Map()
  let id = 0
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  socket.onmessage = ({data}) => {
    const message = JSON.parse(data)
    const waiting = pending.get(message.id)
    if(!waiting) return
    pending.delete(message.id)
    message.error ? waiting.reject(new Error(message.error.message)) : waiting.resolve(message.result)
  }
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++id, {resolve, reject})
    socket.send(JSON.stringify({id, method, params, sessionId}))
  })
}

async function runChrome({loads, pauseMs}, session, save) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'unfurl-perf-'))
  const chrome = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--window-size=1280,1000',
    '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], {stdio: 'ignore'})
  try {
    const portFile = path.join(profile, 'DevToolsActivePort')
    for(let i = 0; i < 100 && !fs.existsSync(portFile); i++) await sleep(100)
    await sleep(200)
    const [port, endpoint] = fs.readFileSync(portFile, 'utf8').split('\n')
    const send = await connect(`ws://127.0.0.1:${port}${endpoint}`)
    let browserContextId
    let seen
    const lastRead = {}
    async function load({page, path: pagePath, ready, reads, run, from}) {
      await sleep(pauseMs)
      const {targetId} = await send('Target.createTarget', {url: 'about:blank', browserContextId})
      const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true})
      const evaluate = async expression =>
        (await send('Runtime.evaluate', {expression, returnByValue: true}, sessionId)).result.value
      await send('Emulation.setDeviceMetricsOverride', {width: 1280, height: 800, deviceScaleFactor: 1, mobile: false}, sessionId)
      await send('Page.enable', {}, sessionId)
      let deadline
      const until = async (expression, ms) => {
        while(!await evaluate(expression) && Date.now() < deadline) await sleep(ms)
      }
      const open = async (openPath, openReady) => {
        const {identifier} = await send('Page.addScriptToEvaluateOnNewDocument', {
          source: `(${installRecorder})(window, ${JSON.stringify({ready: openReady})})`,
        }, sessionId)
        deadline = Date.now() + 60000
        await send('Page.navigate', {url: new URL(openPath, args.url).href}, sessionId)
        return identifier
      }
      let before
      if(from) {
        const identifier = await open(PAGES[from].path, PAGES[from].ready)
        await until('!!window.__perf?.settled()', 250)
        before = {page: from, ...await evaluate('window.__perf.collect()')}
        await send('Page.removeScriptToEvaluateOnNewDocument', {identifier}, sessionId)
        await sleep(pauseMs)
      }
      await open(pagePath, ready)
      if(args.screenshots) {
        for(const [name, expression] of [['ready', '!!window.__perf?.readyAt'], ['settled', '!!window.__perf?.settled()']]) {
          await until(expression, 20)
          const {data} = await send('Page.captureScreenshot', {format: 'png'}, sessionId)
          fs.writeFileSync(path.join(output, `${page}-${run}-${name}.png`), data, 'base64')
        }
      }
      await until('!!window.__perf?.settled()', 250)
      const result = await evaluate('window.__perf.collect()')
      await send('Target.closeTarget', {targetId})
      seen.add(page)
      for(const repository of reads) lastRead[repository] = Date.now()
      return before ? {...result, before} : result
    }
    for(const next of loads) {
      if(next.state == 'cold' || !browserContextId) {
        if(browserContextId) await send('Target.disposeBrowserContext', {browserContextId})
        ;({browserContextId} = await send('Target.createBrowserContext'))
        await send('Storage.setCookies', {browserContextId, cookies: session.map(cookie => (
          {...cookie, url: args.url, httpOnly: true, secure: true}
        ))})
        seen = new Set()
      }
      if(next.state != 'cold' && !seen.has(next.page)) await load(next)
      if(next.state == 'due') {
        await sleep(Math.max(0, ...next.reads.map(repository => lastRead[repository] + DUE_MS - Date.now())))
      }
      save({page: next.page, state: next.state, run: next.run, at: new Date().toISOString(), ...await load(next)})
    }
  } finally {
    chrome.kill()
    await new Promise(resolve => chrome.once('exit', resolve))
    fs.rmSync(profile, {recursive: true, force: true, maxRetries: 5, retryDelay: 200})
  }
}

const plan = {pauseMs: Number(args.pause), loads: []}
const pages = args.pages.split(',')
for(const page of pages) {
  if(!PAGES[page]) throw new Error(`No page ${page}: ${Object.keys(PAGES).join(', ')}`)
}
// a round of every page at a time, so a slow spell on the server is spread over them
for(let run = 1; run <= Number(args.repeat); run++) {
  for(const page of pages) {
    for(const state of args.states.split(',')) {
      if(state == 'due' && !PAGES[page].reads.length) continue
      plan.loads.push({page, ...PAGES[page], state, run})
    }
  }
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const output = path.resolve('perf-results', new URL(args.url).hostname, stamp)
fs.mkdirSync(output, {recursive: true})
const git = (...command) => execFileSync('git', command, {encoding: 'utf8'}).trim()
const session = await signIn()
try {
  const {version} = await (await request('/api/v4/version')).json()
  fs.writeFileSync(path.join(output, 'run.json'), JSON.stringify({
    url: args.url, started: stamp, gitlab: version, recorder: git('rev-parse', 'HEAD'), args,
  }, null, 2))
  const file = path.join(output, 'loads.jsonl')
  await runChrome(plan, session, load => fs.appendFileSync(file, JSON.stringify(load) + '\n'))
  console.log(summarize(fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))))
} finally {
  await signOut()
}
console.log(`\nSaved in ${output}`)
