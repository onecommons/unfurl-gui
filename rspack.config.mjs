import path from 'node:path'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {rspack} from '@rspack/core'
import browserslist from 'browserslist'

const require = createRequire(import.meta.url)
const {VueLoaderPlugin} = require('vue-loader')
const ROOT = path.dirname(fileURLToPath(import.meta.url))
const {PAGES: FIXTURE_PAGES, DIR: FIXTURE_DIR} = require('./scripts/src/fixture-pages.js')

// The fixture pages compile on their own so the app's chunk graph is computed
// over the app's entries alone -- see scripts/src/fixture-pages.js.
const FIXTURE_BUILD = !!process.env.FIXTURE_BUILD
const PRODUCTION = process.env.NODE_ENV !== 'development'

const HASH = PRODUCTION ? '.[contenthash:8]' : ''
const DEV_PORT = 8080

const COMPAT = path.join(ROOT, 'src/assets/javascripts/vue3compat')

const alias = {
  '@': path.join(ROOT, 'src'),
  // used by code copied from gitlab
  'oc': path.join(ROOT, 'src/assets/javascripts'),
  'oc_dashboard': path.join(ROOT, 'src/gitlab-oc/dashboard'),
  'oc_vue_shared': path.join(ROOT, 'src/gitlab-oc/vue_shared'),
  '~': path.join(ROOT, 'src/assets/javascripts'),
  'oc_pages': path.join(ROOT, 'src/gitlab-oc'),

  /*
   * Vue 3 through @vue/compat. These mirror the fork's CONTEXT_ALIASES
   * (config/vue3migration/aliases.js) so oc-pages resolves the same
   * modules in both builds.
   *
   * @vue/compat's exports map points 'import' at the full build; naming the
   * runtime one keeps the template compiler out of the bundle.
   */
  'vue$': path.join(COMPAT, 'vue.js'),
  '@vue/compat$': path.join(ROOT, 'node_modules/@vue/compat/dist/vue.runtime.esm-bundler.js'),
  'vuex$': path.join(COMPAT, 'vuex.js'),
  'vuex/dist/logger$': path.join(COMPAT, 'vuex_logger.js'),
  'vue-router$': path.join(COMPAT, 'vue_router.js'),
  'portal-vue$': path.join(COMPAT, 'portal_vue_vue3.js'),
  'vue-demi$': 'vue-demi/lib/v3/index.mjs',

  // @gitlab/ui's dist is compiled for Vue 2; only its src compiles either way
  '@gitlab/ui$': '@gitlab/ui/src',
  '@gitlab/ui/dist/charts$': '@gitlab/ui/src/charts',
}

// @gitlab/ui is consumed from src, which is published uncompiled
const GITLAB_UI_SRC = /[\\/]node_modules[\\/]@gitlab[\\/]ui[\\/]src[\\/]/
const notCompiled = modulePath => /[\\/]node_modules[\\/]/.test(modulePath) && !GITLAB_UI_SRC.test(modulePath)

// The fork's swc options for oc-pages (config/rspack/loader_rules.js), so both
// builds compile it alike
const swcOptions = syntax => ({
  jsc: {
    parser: syntax === 'typescript'
      ? {syntax, tsx: false, decorators: false, dynamicImport: true}
      : {syntax, jsx: false, dynamicImport: true, exportDefaultFrom: true, importMeta: true},
  },
  env: {
    mode: 'usage',
    coreJs: require('core-js/package.json').version,
    targets: browserslist(browserslist.loadConfig({path: ROOT})),
  },
  module: {type: 'es6'},
})

// `#!if !standalone` blocks are stripped before anything parses the file
const preprocessor = {loader: 'webpack-preprocessor-loader', options: {params: {standalone: true}}}

const cssChain = (...extra) => [
  rspack.CssExtractRspackPlugin.loader,
  {loader: 'css-loader', options: {sourceMap: false, importLoaders: 1 + extra.length}},
  // Tailwind generates every gl-* utility from @gitlab/ui's preset (postcss.config.js)
  {loader: 'postcss-loader', options: {sourceMap: false}},
  ...extra,
]

const pages = FIXTURE_BUILD
  ? Object.fromEntries(Object.entries(FIXTURE_PAGES).map(([name, {entry}]) =>
      [name, {entry, template: `public/${name}.html`}]))
  : {
      project: {entry: 'src/pages/project_overview/index.js', template: 'public/index.html'},
      dashboard: {entry: 'src/pages/dashboard/index.js', template: 'public/index.html'},
      public_cloud: {entry: 'src/pages/public_cloud/index.js', template: 'public/public_cloud.html'},
    }

const PAGE_TEMPLATES = ['project', 'dashboard', 'public_cloud', ...Object.keys(FIXTURE_PAGES)]
  .map(name => path.join(ROOT, 'public', `${name}.html`))

export default {
  mode: PRODUCTION ? 'production' : 'development',
  context: ROOT,
  devtool: PRODUCTION ? 'source-map' : 'eval-cheap-module-source-map',
  entry: Object.fromEntries(Object.entries(pages).map(([name, {entry}]) => [name, `./${entry}`])),
  output: {
    path: path.join(ROOT, FIXTURE_BUILD ? `dist/${FIXTURE_DIR}` : 'dist'),
    publicPath: FIXTURE_BUILD ? `/${FIXTURE_DIR}/` : '/',
    filename: `js/[name]${HASH}.js`,
    chunkFilename: `js/[name]${HASH}.js`,
    // fetched from the page's origin, which may be unfurl serve --gui: it
    // proxies js/ to the dev server, and a file at the root would be a project path
    hotUpdateChunkFilename: 'js/[id].[fullhash].hot-update.js',
    hotUpdateMainFilename: 'js/[runtime].[fullhash].hot-update.json',
    clean: true,
  },
  resolve: {
    alias,
    extensions: ['.mjs', '.js', '.jsx', '.vue', '.json', '.wasm', '.ts'],
    symlinks: false,
    fallback: {
      // file-selector pulls in mime-types, which wants node's path. Only the
      // gallery chunk imports it.
      path: require.resolve('path-browserify'),
    },
  },
  module: {
    rules: [
      {test: /\.m?jsx?$/, resolve: {fullySpecified: false}},
      {
        test: /\.m?js$/,
        exclude: notCompiled,
        use: [{loader: 'builtin:swc-loader', options: swcOptions('ecmascript')}, preprocessor],
        type: 'javascript/auto',
      },
      {
        test: /\.ts$/,
        exclude: notCompiled,
        use: [{loader: 'builtin:swc-loader', options: swcOptions('typescript')}, preprocessor],
        type: 'javascript/auto',
      },
      {
        test: /\.vue$/,
        loader: 'vue-loader',
        options: {
          experimentalInlineMatchResource: true,
          /*
           * The template compiler is the fork's, not stock @vue/compiler-dom.
           * It rewrites the AST around vuejs/core issues the fork already hit,
           * so compiling oc-pages with anything else would give it different
           * render functions here than in the fork.
           */
          compiler: require.resolve('./scripts/src/vue3_template_compiler.js'),
          compilerOptions: {
            compatConfig: {
              MODE: 2,
              COMPILER_V_BIND_OBJECT_ORDER: 'suppress-warning',
              COMPILER_V_BIND_SYNC: 'suppress-warning',
              COMPILER_V_IF_V_FOR_PRECEDENCE: 'suppress-warning',
              COMPILER_V_ON_NATIVE: 'suppress-warning',
            },
          },
        },
      },
      {test: /\.vue$/, resourceQuery: /type=style/, sideEffects: true},
      {test: /\.p?css$/, use: cssChain(), type: 'javascript/auto'},
      {test: /\.scss$/, use: cssChain({loader: 'sass-loader', options: {sourceMap: false}}), type: 'javascript/auto'},
      {test: /\.svg(\?.*)?$/, type: 'asset/resource', generator: {filename: 'img/[name].[hash:8][ext]'}},
      {
        test: /\.(png|jpe?g|gif|webp|avif)(\?.*)?$/,
        type: 'asset',
        parser: {dataUrlCondition: {maxSize: 8096}},
        generator: {filename: 'img/[name].[hash:8][ext]'},
      },
      {
        test: /\.(mp4|webm|ogg|mp3|wav|flac|aac)(\?.*)?$/,
        type: 'asset',
        parser: {dataUrlCondition: {maxSize: 8096}},
        generator: {filename: 'media/[name].[hash:8][ext]'},
      },
      {
        test: /\.(woff2?|eot|ttf|otf)(\?.*)?$/i,
        type: 'asset',
        parser: {dataUrlCondition: {maxSize: 8096}},
        generator: {filename: 'fonts/[name].[hash:8][ext]'},
      },
    ],
  },
  optimization: {
    // process.env is defined whole below
    nodeEnv: false,
    splitChunks: {
      cacheGroups: {
        defaultVendors: {name: 'chunk-vendors', test: /[\\/]node_modules[\\/]/, priority: -10, chunks: 'initial'},
        common: {name: 'chunk-common', minChunks: 2, priority: -20, chunks: 'initial', reuseExistingChunk: true},
      },
    },
  },
  plugins: [
    new VueLoaderPlugin(),
    new rspack.DefinePlugin({
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
      // whole, so process.env.VUEX_LOGGER is undefined rather than a ReferenceError
      'process.env': {
        NODE_ENV: JSON.stringify(PRODUCTION ? 'production' : 'development'),
        BASE_URL: JSON.stringify(FIXTURE_BUILD ? `/${FIXTURE_DIR}/` : '/'),
      },
    }),
    // Component <style scoped> blocks land in chunk-common in a different
    // order per entry point; between scoped styles the order never mattered.
    new rspack.CssExtractRspackPlugin({
      filename: `css/[name]${HASH}.css`,
      chunkFilename: `css/[name]${HASH}.css`,
      ignoreOrder: true,
    }),
    ...Object.entries(pages).map(([name, {template}]) => new rspack.HtmlRspackPlugin({
      template,
      filename: `${name}.html`,
      title: 'unfurl-gui',
      chunks: ['chunk-vendors', 'chunk-common', name],
      // unfurl serve --gui splices each page's <head> into its own shell
      inject: 'head',
      scriptLoading: 'defer',
      minify: false,
    })),
    // The fixture templates link the app build's stylesheets by absolute path,
    // and to the app build a page template is just a file in public/.
    ...(FIXTURE_BUILD ? [] : [new rspack.CopyRspackPlugin({
      patterns: [{
        from: 'public',
        to: '.',
        noErrorOnMissing: true,
        globOptions: {ignore: ['**/.DS_Store', ...PAGE_TEMPLATES]},
        info: {minimized: true},
      }],
    })]),
    // pikaday, under gl-datepicker, requires moment inside a try/catch and
    // works without it; nothing here uses moment.
    new rspack.IgnorePlugin({resourceRegExp: /^moment$/, contextRegExp: /pikaday/}),
  ],

  // src/gitlab-oc is a symlink and resolve.symlinks is off, so without this an
  // edit under packages/oc-pages rebuilds nothing
  watchOptions: {followSymlinks: true},
  // on by default under rspack serve; its requests go to the page's origin,
  // which unfurl serve --gui doesn't proxy
  lazyCompilation: false,
  devServer: {
    // listening everywhere, or skipping the Host check, lets the network or a
    // page using DNS rebinding reach the dev server
    host: 'localhost',
    allowedHosts: ['localhost', '.test'],
    port: DEV_PORT,
    // straight to the dev server: unfurl serve --gui can't proxy a websocket
    client: {webSocketURL: {port: DEV_PORT}},
    // gdk's nginx serves the unfurl server under this path, with the prefix stripped
    proxy: [{
      context: ['/services/unfurl-server'],
      target: 'http://localhost:8081',
      changeOrigin: true,
      pathRewrite: {'^/services/unfurl-server': ''},
    }],
  },

  /*
   * CI fails the build on any warning, so these are a gate rather than advice.
   * Roughly 10% over what the build actually produces: room for ordinary work,
   * tight enough to catch a dependency arriving.
   */
  performance: FIXTURE_BUILD || !PRODUCTION ? false : {
    hints: 'warning',
    maxAssetSize: 1.25 * 1024 * 1024,
    maxEntrypointSize: 1.9 * 1024 * 1024,
  },
}
