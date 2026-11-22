import { defineConfig } from 'cypress'
import setupNodeEvents from './cypress/plugins/index.js'
const BASE_URL = process.env.OC_URL || 'http://localhost:8080'
const defaultCommandTimeout = parseInt(process.env.CY_COMMAND_TIMEOUT) || 15000

// Cypress empties this folder when a run starts, so locally a run against
// another host gets its own: a gdk run alongside a standalone one would
// otherwise delete the other's failure snapshots mid-run. CI runs one suite
// per checkout and uploads cypress/screenshots (this repo's workflows, and the
// fork's e2e against gdk.test), so it keeps that.
const host = new URL(BASE_URL).hostname
const screenshotsFolder = process.env.SCREENSHOTS_FOLDER ||
  (process.env.CI || ['localhost', '127.0.0.1'].includes(host) ? 'cypress/screenshots' : `cypress/screenshots-${host}`)

// Specs are bundled with the browserslist data inside the Cypress binary, not
// ours, so its age warning can only be fixed by upgrading Cypress
process.env.BROWSERSLIST_IGNORE_OLD_DATA = '1'

export default defineConfig({
  defaultCommandTimeout,
  // pinned so baseline screenshots stay comparable across cypress versions
  viewportWidth: 1280,
  viewportHeight: 800,
  screenshotsFolder,
  videoCompression: false,
  video: false,
  numTestsKeptInMemory: 1,
  watchForFileChanges: false,
  experimentalMemoryManagement: true,
  e2e: {
    // We've imported your old cypress plugins here.
    // You may want to clean this up later by importing these.
    // setupNodeEvents(on, config) {
    //   return require('./cypress/plugins/index.js')(on, config)
    // },
    setupNodeEvents,
    baseUrl: BASE_URL,
    // replaces Cypress.Cookies.defaults({preserve: /.*/}), removed in 12
    testIsolation: false,
  },
})
