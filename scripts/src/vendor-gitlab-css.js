#!/usr/bin/env node
/*
 * Vendor GitLab's compiled stylesheets into public/assets.
 *
 * The standalone build has no Rails asset pipeline, so public/*.html links a
 * snapshot of the fork's CSS. That snapshot was taken from 15.11 and is what
 * global.css has been shimming around; this pulls it from the 19.3 target
 * instead, where @gitlab/ui 136's own component CSS actually ships.
 *
 * 19.3 changed the set: application_utilities is gone, replaced by a
 * separately linked tailwind.css, and the two themed sheets are the whole
 * light/dark story (see app/views/layouts/_head.html.haml there).
 *
 * 19.7 compiles them with rspack instead, into public/assets/webpack under
 * digested names that its manifest maps from the chunk name (styles/<sheet>);
 * app/assets/builds keeps only the mailer CSS. A checkout with that manifest
 * is read through it. A GDK running the rspack dev server compiles them in
 * memory and writes nothing there: set GDK_ASSETS_URL to its origin
 * (http://127.0.0.1:3808) to read them from it.
 *
 *   [GDK_ASSETS_URL=...] ./scripts/src/vendor-gitlab-css.js [path-to-gdk-gitlab] [out-dir]
 *
 * out-dir defaults to public/assets; point it elsewhere to look at a refresh
 * before swapping it in.
 *
 * Names are written without a digest on purpose: the shells link them by
 * plain name, so a later refresh is a file swap and touches no HTML.
 */

const fs = require('fs')
const path = require('path')
const postcss = require('postcss')
const cssnano = require('cssnano')

const GDK = process.argv[2] || process.env.GDK_PATH
if(!GDK) {
  console.error('usage: vendor-gitlab-css.js <path to a GDK gitlab checkout> (or set GDK_PATH)')
  process.exit(2)
}
const BUILDS = path.join(GDK, 'app/assets/builds')
const RSPACK = path.join(GDK, 'public/assets/webpack')
const MANIFEST = path.join(RSPACK, 'manifest.rspack.json')
const OUT = path.resolve(process.argv[3] || path.join(__dirname, '../../public/assets'))
const ASSETS_URL = process.env.GDK_ASSETS_URL

const cssFileOf = (assetsByChunkName, rel) =>
  (assetsByChunkName[`styles/${rel.replace(/\.css$/, '')}`] || []).find(file => file.endsWith('.css'))

const readIfExists = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null

// Resolves to a reader: sheet name -> its compiled CSS, or null if not built.
async function sheetReader() {
  if (ASSETS_URL) {
    const base = `${ASSETS_URL.replace(/\/$/, '')}/assets/webpack/`
    const get = async file => {
      const res = await fetch(base + file)
      if (!res.ok) throw new Error(`${res.status} from ${base + file}`)
      return res
    }
    const {assetsByChunkName} = await (await get('manifest.rspack.json')).json()
    return async rel => {
      const css = cssFileOf(assetsByChunkName, rel)
      return css ? (await get(css)).text() : null
    }
  }
  if (fs.existsSync(MANIFEST)) {
    const {assetsByChunkName} = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'))
    return async rel => {
      const css = cssFileOf(assetsByChunkName, rel)
      return css ? readIfExists(path.join(RSPACK, css)) : null
    }
  }
  return async rel => readIfExists(path.join(BUILDS, rel))
}

/*
 * rspack points url()s at its own digested copies (../GitLabMono.07946294.woff2).
 * Give them back what the 19.3 sheets linked: a font under its @gitlab/fonts
 * directory, relative to OUT; a file standalone already serves (the fork's
 * Noto Sans, under /oc/assets/fonts) at its path there; anything else bare,
 * which 404s as it did on 19.3.
 */
function fontDirsByFile(gdk) {
  const src = path.join(gdk, 'node_modules/@gitlab/fonts')
  const dirs = {}
  if (!fs.existsSync(src)) return dirs
  for (const dir of fs.readdirSync(src)) {
    const full = path.join(src, dir)
    if (!fs.statSync(full).isDirectory()) continue
    for (const file of fs.readdirSync(full)) dirs[file] = dir
  }
  return dirs
}

const PUBLIC = path.resolve(__dirname, '../../public')

function servedPaths(dir = PUBLIC, out = {}) {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) servedPaths(full, out)
    else if (/\.(woff2?|ttf|otf|png|svg|gif|jpe?g)$/.test(entry.name)) {
      out[entry.name] ??= '/' + path.relative(PUBLIC, full)
    }
  }
  return out
}

function undigestUrls(css, fontDirs, served) {
  return css.replace(/url\((["']?)(?:\.\.\/)+([\w@-]+)\.[0-9a-f]{8,}(\.\w+)\1\)/g, (_, quote, base, ext) => {
    const name = base + ext
    const target = fontDirs[name] ? `${fontDirs[name]}/${name}` : served[name] || name
    return `url(${quote}${target}${quote})`
  })
}

// `white` is the highlight theme the shells already used; keep it so syntax
// highlighting does not change meaning in this refresh.
const SHEETS = [
  'application.css',
  'application_dark.css',
  'tailwind.css',
  'fonts.css',
  ['highlight/themes/white.css', 'highlight-white.css'],
]

/*
 * fonts.css declares four faces; only GitLab Mono is ever used.
 *
 * The fork sets --default-regular-font to "Noto Sans" and serves those faces
 * from /oc/assets/fonts, so GitLab Sans is never requested (670 KiB we do not
 * need). It leaves --default-mono-font unset, so `code, kbd, pre, samp` fall
 * back to "GitLab Mono" -- which 404'd here until this copied it.
 */
const FONT_DIRS = ['gitlab-mono']

async function copyFonts(gdk) {
  const src = path.join(gdk, 'node_modules/@gitlab/fonts')
  if (!fs.existsSync(src)) {
    console.log('  SKIP    fonts (@gitlab/fonts not installed in the GDK checkout)')
    return
  }
  for (const dir of FONT_DIRS) {
    const from = path.join(src, dir)
    if (!fs.existsSync(from)) continue
    const to = path.join(OUT, dir)
    fs.mkdirSync(to, {recursive: true})
    for (const file of fs.readdirSync(from)) {
      if (!file.endsWith('.woff2')) continue
      fs.copyFileSync(path.join(from, file), path.join(to, file))
      const kib = fs.statSync(path.join(to, file)).size / 1024
      console.log(`  ${(dir + '/' + file).padEnd(24)} ${kib.toFixed(0).padStart(9)} KiB`)
    }
  }
}

async function main() {
  if (!ASSETS_URL && !fs.existsSync(MANIFEST) && !fs.existsSync(BUILDS)) {
    console.error(`no compiled stylesheets at ${MANIFEST} or ${BUILDS}`)
    console.error('Point at a GDK checkout whose assets have been built.')
    process.exit(1)
  }

  const version = fs.existsSync(path.join(GDK, 'VERSION'))
    ? fs.readFileSync(path.join(GDK, 'VERSION'), 'utf8').trim()
    : 'unknown'
  console.log(`source: ${ASSETS_URL || GDK} (GitLab ${version})\n`)

  const read = await sheetReader()
  const fontDirs = fontDirsByFile(GDK)
  const served = servedPaths()
  fs.mkdirSync(OUT, {recursive: true})
  for (const entry of SHEETS) {
    const [rel, outName] = Array.isArray(entry) ? entry : [entry, entry]
    const compiled = await read(rel)
    if (compiled == null) {
      console.log(`  SKIP    ${rel} (not built)`)
      continue
    }
    const css = undigestUrls(compiled, fontDirs, served)
    const stray = css.match(/url\(["']?\.\.\/[^)]*\)/g)
    if (stray) console.log(`  WARN    ${rel}: ${stray.length} url()s still point outside: ${stray[0]}`)
    /*
     * map:false matters. These builds carry a sourceMappingURL, and postcss
     * otherwise inlines the map into the output -- which made a 5 MiB sheet
     * come out at 11 MiB rather than the 943 KiB it should be.
     */
    const result = await postcss([cssnano({preset: 'default'})])
      .process(css, {from: undefined, map: false})

    fs.writeFileSync(path.join(OUT, outName), result.css)
    const kib = n => `${(n / 1024).toFixed(0)} KiB`
    console.log(`  ${outName.padEnd(24)} ${kib(css.length).padStart(9)} -> ${kib(result.css.length).padStart(8)}`)
  }

  await copyFonts(GDK)

  console.log('\nLink these from public/*.html, and put the colour mode on <html>:')
  console.log('  <html class="gl-dark">   (19.3 uses gl-light / gl-dark / gl-system)')
}

main().catch(e => {
  console.error(e.message)
  process.exit(1)
})
