#!/usr/bin/env node

const isChild = !!process.send
const path = require('path')
const {fork, spawn} = require('child_process')
const mkdirp = require('mkdirp')

const {isProgramRunning, getLogWriter} = require('./shared/daemon.js')
const {unfurlGuiRoot, sleep} = require('./shared/util.js')

let exitCodes = {}

async function startServe() {
  if(isProgramRunning('serve')) {
    process.send({stdout: 'Vue cli server is already running', exit: true})
    return
  }
  const log = getLogWriter('serve')
  return new Promise((resolve, reject) => {
    let resolved = false
    const serve = spawn(
      'yarn',
      ['run', 'serve'],
      {
        cwd: unfurlGuiRoot
      }
    )

    serve.stdout.on('data', data => {
      data.toString().split('\n').forEach(line => {
        log(line)
        if(!resolved && line.startsWith('  App running at:')) {
          resolved = true
          process.send({stdout: 'Vue cli server started', exit: true})
          resolve(true)
        }
      })
    })

    serve.stderr.on('data', data => {
      log(data, 'stderr')
    })

    serve.on('exit', code => {
      exitCodes['serve'] = code
      const message = `Vue cli server exited with ${code}`
      log(message)
    })

  })
}

const CHILD_JOBS = 2
async function main() {
  const args = process.argv.slice(2)
  if(!isChild) {

    let exitCount = args.length || CHILD_JOBS
    const child = fork(
      path.join(__dirname, 'start.js'),
      args,
      {detached: true, stdio: 'ignore'}
    )

    child.on('message', ({stdout, stderr, exit}) => {
      if(stdout) {
        console.log(stdout)
      }
      if(stderr) {
        console.error(stderr)
      }
      if(exit && --exitCount == 0) {
        process.exit()
      }
    })

  } else {
    const log = getLogWriter('control')

    process.on('uncaughtException', function (err) {
      log(err.message)
      log(err.stack)
    })

    log(`my pid is ${process.pid}`)
    const shouldStartServe = !args.length || args.includes('serve')
    if(shouldStartServe) {
      process.send({stdout: 'Starting dev server...'})
      log('Starting dev server...')
      await startServe()
    }

    while(true) {
      let logMessage = []

      if(shouldStartServe) {
        logMessage.push(`Dev server exited ${exitCodes['serve'] || 'no'}`)
      }

      log(logMessage.join(';\t'))
      if(shouldStartServe && isProgramRunning('serve')) {
        await sleep(5000)
      } else {
        log('Exiting')
        break
      }
    }
  }
}

main()
