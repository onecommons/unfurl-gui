#!/usr/bin/env node
/*
 * Follow a Cypress run's output and print one line per event: a spec starting
 * or ending, a test failing, the same error repeating, a spec running long or
 * going quiet. Meant to be read by a person or an agent while the run goes on.
 *
 *   yarn integration-test run ... > run.log 2>&1 & echo $! > run.pid
 *   scripts/src/watch-cypress.js run.log --pid "$(cat run.pid)"
 *
 * It ends when the run's process ends, or with --once after reading what's
 * there. With --stop-on-repeat it stops the run when one error repeats.
 */
const fs = require('fs')

const USAGE = `usage: watch-cypress.js LOGFILE [--pid N] [--repeat N] [--stop-on-repeat]
       [--spec-minutes N] [--quiet-minutes N] [--fails-per-spec N] [--once]`

function parseArgs(argv) {
  const options = {pid: null, repeat: 5, stopOnRepeat: false, specMinutes: 10, quietMinutes: 5, failsPerSpec: 10, once: false}
  const rest = []
  for(let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const value = () => {
      const v = Number(argv[++i])
      if(!Number.isFinite(v)) throw new Error(`${arg} needs a number`)
      return v
    }
    if(arg == '--pid') options.pid = value()
    else if(arg == '--repeat') options.repeat = value()
    else if(arg == '--stop-on-repeat') options.stopOnRepeat = true
    else if(arg == '--spec-minutes') options.specMinutes = value()
    else if(arg == '--quiet-minutes') options.quietMinutes = value()
    else if(arg == '--fails-per-spec') options.failsPerSpec = value()
    else if(arg == '--once') options.once = true
    else if(arg.startsWith('-')) throw new Error(`unknown option ${arg}\n${USAGE}`)
    else rest.push(arg)
  }
  if(rest.length != 1) throw new Error(USAGE)
  options.log = rest[0]
  return options
}

const ANSI = /\x1b\[[0-9;]*m/g
const RUNNING = /^\s+Running:\s+(\S+)\s+\((\d+) of (\d+)\)/
const FAILED_TEST = /^\s+(\d+)\) (.+)$/
const FAIL_MESSAGE = /^\[fail message\] (.*)$/
const SUMMARY = /^\s+│ (Tests|Passing|Failing|Pending|Duration):\s+(.*?)\s*│$/
const SPEC_RAN = /^\s+│ Spec Ran:\s+(\S+)/
const RUN_RESULT = /(All specs passed!|\d+ of \d+ failed \(\d+%\))/

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch(e) {
    return e.code == 'EPERM'
  }
}

function minutes(ms) {
  return `${Math.round(ms / 60000)} min`
}

class Watcher {
  constructor(options, print = line => console.log(line)) {
    this.options = options
    this.print = print
    this.offset = 0
    this.partial = ''
    this.spec = null
    this.summary = {}
    this.lastFailure = null
    this.lastOutput = Date.now()
    this.warned = new Set()
    this.repeats = new Map()
  }

  // what a failure's message looks like, without its numbers: timeouts and counts vary
  shape(message) {
    return message.replace(/\d+/g, '#').slice(0, 120)
  }

  line(raw) {
    const text = raw.replace(ANSI, '')
    let m
    if((m = text.match(RUNNING))) {
      this.spec = {name: m[1], index: m[2], total: m[3], started: Date.now(), failures: 0}
      this.summary = {}
      this.print(`spec ${m[2]}/${m[3]} ${m[1]} started`)
    } else if(this.spec && (m = text.match(FAILED_TEST))) {
      this.lastFailure = {number: m[1], title: m[2].trim()}
    } else if(this.spec && (m = text.match(FAIL_MESSAGE))) {
      const title = this.lastFailure ? this.lastFailure.title : '(unknown test)'
      this.spec.failures++
      // a spec that fails the same way for every project would flood the reader
      if(this.spec.failures <= this.options.failsPerSpec) {
        this.print(`FAIL ${this.spec.name}: ${title}: ${m[1].slice(0, 200)}`)
      } else if(this.spec.failures == this.options.failsPerSpec + 1) {
        this.print(`(more failures in ${this.spec.name} not shown: the spec's end line counts them)`)
      }
      this.repeated(m[1])
    } else if((m = text.match(SUMMARY))) {
      this.summary[m[1]] = m[2]
    } else if((m = text.match(SPEC_RAN))) {
      const s = this.summary
      const verdict = Number(s.Failing) > 0 ? 'FAIL' : 'pass'
      this.print(`spec ${m[1]}: ${verdict} (passing ${s.Passing}, failing ${s.Failing}, pending ${s.Pending}, ${s.Duration})`)
      this.spec = null
    } else if((m = text.match(RUN_RESULT))) {
      this.print(`run: ${m[1]}`)
    }
  }

  repeated(message) {
    const key = this.shape(message)
    const count = (this.repeats.get(key) || 0) + 1
    this.repeats.set(key, count)
    if(count == this.options.repeat) {
      this.print(`REPEATING: the same error ${count} times in ${this.spec.name}: ${key}`)
      if(this.options.stopOnRepeat && this.options.pid) {
        this.print(`stopping the run (process ${this.options.pid})`)
        try { process.kill(this.options.pid, 'SIGTERM') } catch(e) { this.print(`could not stop it: ${e.message}`) }
      }
    }
  }

  read() {
    let size
    try {
      size = fs.statSync(this.options.log).size
    } catch(e) {
      return
    }
    if(size < this.offset) this.offset = 0  // the log was replaced
    if(size == this.offset) return
    const fd = fs.openSync(this.options.log, 'r')
    const buffer = Buffer.alloc(size - this.offset)
    fs.readSync(fd, buffer, 0, buffer.length, this.offset)
    fs.closeSync(fd)
    this.offset = size
    this.lastOutput = Date.now()
    const lines = (this.partial + buffer.toString('utf8')).split('\n')
    this.partial = lines.pop()
    lines.forEach(l => this.line(l))
  }

  check() {
    if(!this.spec) return
    const now = Date.now()
    const key = `${this.spec.name}#${this.spec.index}`
    if(now - this.spec.started > this.options.specMinutes * 60000 && !this.warned.has(key + 'long')) {
      this.warned.add(key + 'long')
      this.print(`SLOW: ${this.spec.name} has run ${minutes(now - this.spec.started)}, with ${this.spec.failures} failures so far`)
    }
    if(now - this.lastOutput > this.options.quietMinutes * 60000 && !this.warned.has(key + 'quiet' + this.lastOutput)) {
      this.warned.add(key + 'quiet' + this.lastOutput)
      this.print(`QUIET: no output for ${minutes(now - this.lastOutput)} in ${this.spec.name}`)
    }
  }

  run() {
    this.read()
    if(this.options.once) return
    const timer = setInterval(() => {
      this.read()
      this.check()
      if(this.options.pid && !alive(this.options.pid)) {
        this.read()
        if(this.partial) this.line(this.partial)
        this.print(`run ended${this.spec ? `, during ${this.spec.name}` : ''}`)
        clearInterval(timer)
      }
    }, 5000)
  }
}

if(require.main === module) {
  try {
    new Watcher(parseArgs(process.argv.slice(2))).run()
  } catch(e) {
    console.error(e.message)
    process.exit(2)
  }
}

module.exports = {Watcher, parseArgs}
