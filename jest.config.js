/*
 * For a detailed explanation regarding each configuration property, visit:
 * https://jestjs.io/docs/configuration
 */

module.exports = {
  // All imported modules in your tests should be mocked automatically
  // automock: false,

  // Stop running tests after `n` failures
  // bail: 0,

  // The directory where Jest should store its cached dependency information
  // cacheDirectory: "/tmp/jest_rs",

  // Automatically clear mock calls, instances and results before every test
  // clearMocks: false,

  // Indicates whether the coverage information should be collected while executing the test
  // collectCoverage: false,

  // An array of glob patterns indicating a set of files for which coverage information should be collected
  // collectCoverageFrom: undefined,

  // The directory where Jest should output its coverage files
  // coverageDirectory: undefined,

  // An array of regexp pattern strings used to skip coverage collection
  // coveragePathIgnorePatterns: [
  //   "/node_modules/"
  // ],

  // Indicates which provider should be used to instrument code for coverage
  // coverageProvider: "babel",

  // A list of reporter names that Jest uses when writing coverage reports
  // coverageReporters: [
  //   "json",
  //   "text",
  //   "lcov",
  //   "clover"
  // ],

  // An object that configures minimum threshold enforcement for coverage results
  // coverageThreshold: undefined,

  // A path to a custom dependency extractor
  // dependencyExtractor: undefined,

  // Make calling deprecated APIs throw helpful error messages
  // errorOnDeprecated: false,

  // Force coverage collection from ignored files using an array of glob patterns
  // forceCoverageMatch: [],

  // A path to a module which exports an async function that is triggered once before all test suites
  // globalSetup: undefined,

  // A path to a module which exports an async function that is triggered once after all test suites
  // globalTeardown: undefined,

  // vue3-jest compiles <script lang="ts"> with the TypeScript compiler, which
  // without esModuleInterop turns `import _ from 'lodash'` into `lodash.default`.
  // Babel, as in both builds, does not.
  globals: {
    'vue-jest': {transform: {ts: 'babel-jest'}},
  },

  // The maximum amount of workers used to run your tests. Can be specified as % or a number. E.g. maxWorkers: 10% will use 10% of your CPU amount + 1 as the maximum worker number. maxWorkers: 2 will use a maximum of 2 workers.
  // maxWorkers: "50%",

  // An array of directory names to be searched recursively up from the requiring module's location
  // moduleDirectories: [
  //   "node_modules"
  // ],

  // An array of file extensions your modules use
  moduleFileExtensions: [
    "js",
    'mjs',
    'ts',
    'vue'
  ],

  // A map from regular expressions to module names or to arrays of module names that allow to stub out resources with a single module
  moduleNameMapper: {
    // image imports are URLs to webpack and unparseable to jest. svg is here
    // too: vue-cli inlines it as markup, which jest reads as a stray '<'.
    '\\.(png|jpe?g|gif|webp|svg)(\\?.*)?$': '<rootDir>/jest-file-stub.js',
    // side-effect style imports; webpack extracts them, jest cannot parse them
    '\\.(css|s[ac]ss|less)(\\?.*)?$': '<rootDir>/jest-file-stub.js',
    // the same @vue/compat redirections vue.config.js sets up for the build
    "^vue$": "<rootDir>/src/assets/javascripts/vue3compat/vue.js",
    "^vuex$": "<rootDir>/src/assets/javascripts/vue3compat/vuex.js",
    "^vuex/dist/logger$": "<rootDir>/src/assets/javascripts/vue3compat/vuex_logger.js",
    "^vue-router$": "<rootDir>/src/assets/javascripts/vue3compat/vue_router.js",
    "^portal-vue$": "<rootDir>/src/assets/javascripts/vue3compat/portal_vue_vue3.js",
    // .mjs in node_modules is not transformed here; the cjs build is the same module
    "^vue-demi$": "vue-demi/lib/v3/index.cjs",
    "^~/(.*)$": "<rootDir>/src/assets/javascripts/$1",
    '^oc_vue_shared(.*)$': '<rootDir>/packages/oc-pages/vue_shared/$1',
    '^oc_dashboard(.*)$': '<rootDir>/packages/oc-pages/dashboard/$1',
    // must precede the ^oc(.*)$ catch-all, which would rewrite this to src/assets/javascripts/_pages
    '^oc_pages(.*)$': '<rootDir>/packages/oc-pages$1',
    // also before it: these resolve out of gitlab-oc, not this repo
    '^oc/pages/(.*)$': '<rootDir>/jest-fork-module-stub.js',
    '^oc(.*)$': '<rootDir>/src/assets/javascripts/$1',
  },

  // An array of regexp pattern strings, matched against all module paths before considered 'visible' to the module loader
  // modulePathIgnorePatterns: [],

  // Activates notifications for test results
  // notify: false,

  // An enum that specifies notification mode. Requires { notify: true }
  // notifyMode: "failure-change",

  // A preset that is used as a base for Jest's configuration
  // preset: undefined,

  // Run tests from one or more projects
  // projects: undefined,

  // Use this configuration option to add custom reporters to Jest
  // reporters: undefined,

  // Automatically reset mock state before every test
  // resetMocks: false,

  // Reset the module registry before running each individual test
  // resetModules: false,

  // A path to a custom resolver
  // resolver: undefined,

  // Automatically restore mock state and implementation before every test
  restoreMocks: true,
  clearMocks: true,
  resetMocks: true,

  // The root directory that Jest should scan for tests and modules within
  // rootDir: undefined,

  // A list of paths to directories that Jest should use to search for files in
  // roots: [
  //   "<rootDir>"
  // ],

  // Allows you to use a custom runner instead of Jest's default test runner
  // runner: "jest-runner",

  // The paths to modules that run some code to configure or set up the testing environment before each test
  setupFiles: ['./.setupTests.js'],

  // A list of paths to modules that run some code to configure or set up the testing framework before each test
  // setupFilesAfterEnv: [],

  // The number of seconds after which a test is considered as slow and reported as such in the results.
  // slowTestThreshold: 5,

  // A list of paths to snapshot serializer modules Jest should use for snapshot testing
  // snapshotSerializers: [],

  // The test environment that will be used for testing
  testEnvironment: "jsdom",

  // Options that will be passed to the testEnvironment
  testEnvironmentOptions: {
    url: process.env.OC_URL || 'https://unfurl.cloud',
    customExportConditions: ["node", "node-addons"],
  },

  // Adds a location field to test results
  // testLocationInResults: false,

  // The glob patterns Jest uses to detect test files
  // testMatch: [
  //   "**/__tests__/**/*.[jt]s?(x)",
  //   "**/?(*.)+(spec|test).[tj]s?(x)"
  // ],

  // An array of regexp pattern strings that are matched against all test paths, matched tests are skipped
  testPathIgnorePatterns: [
    "/node_modules/",
    // Claude Code's worktrees contain duplicate copies of the source
    // tree (including tests) — ignore them so we don't run every test
    // twice.
    "/\\.claude/",
    // don't run integration tests
    '/cypress/',
    // heavyweight suites with extra prereqs (unfurl CLI, GOOGLE_APPLICATION_CREDENTIALS,
    // setup.sh, SPEC_GLOBS); run them explicitly via their own scripts
    '/ufsv-patch/',
    // opt-in suites that spawn a real server; run them with `yarn test:e2e`.
    // Without this the suffix is decorative and they are collected, loaded and
    // reported as skipped on every run.
    '\\.e2e\\.test\\.js$',
  ],

  // The regexp pattern or array of patterns that Jest uses to detect test files
  testRegex: [
    '\\.test\\.m?js$'
  ],

  // This option allows the use of a custom results processor
  // testResultsProcessor: undefined,

  // This option allows use of a custom test runner
  // testRunner: "jest-circus/runner",

  // Setting this value to "fake" allows the use of fake timers for functions such as "setTimeout"
  // timers: "real",

  // A map from regular expressions to paths to transformers
  transform: {
    '\\.mjs$': 'babel-jest',
    '\\.js$': 'babel-jest',
    '\\.ts$': 'babel-jest',
    ".*\\.(vue)$": "@vue/vue3-jest"
  },

  // An array of regexp pattern strings that are matched against all source file paths, matched files will skip transformation
  transformIgnorePatterns: [
    // lodash-es ships untranspiled esm and the 19.3 ci_variable_drawer imports
    // it directly, so mounting that component for real needs it transformed.
    // d3 7 and its dependencies are esm-only too; public_cloud draws with it.
    // So is marked 16.
    "/node_modules/(?!(lodash-es|d3|d3-[^/]+|internmap|delaunator|robust-predicates|marked)/)",
  //   "\\.pnp\\.[^\\/]+$"
  ],

  // An array of regexp pattern strings that are matched against all modules before the module loader will automatically return a mock for them
  // unmockedModulePathPatterns: undefined,

  // Indicates whether each individual test should be reported during the run
  // verbose: undefined,

  // An array of regexp patterns that are matched against all source file paths before re-running tests in watch mode
  // watchPathIgnorePatterns: [],

  // Whether to use watchman for file crawling
  // watchman: true,
};
