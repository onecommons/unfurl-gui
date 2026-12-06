#!/usr/bin/env node

const {isProgramRunning, getPid} = require('./shared/daemon.js')
const args = process.argv.slice(2)
const stopServe = args.length == 0 || args.includes('serve')
const {sleep} = require('./shared/util')

async function main() {
  if(stopServe && isProgramRunning('serve')) {
    try {
      process.kill(getPid('serve', 2))
      console.log('Sent SIGINT to dev server')
      while(isProgramRunning('serve')) await sleep(1000)
    } catch(e) {
      console.error(e)
    }
  } else if (stopServe){
    console.log('Dev server is not running')
  }

}

main()
