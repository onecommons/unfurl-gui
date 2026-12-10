// The standalone server's cloudmap: the real one, plus the fixture's records it lacks.
//
//   node testing-shared/merge-cloudmap.mjs <real cloudmap.yaml> <fixture cloudmap.yaml> <out.yaml>
//
// The real cloudmap shows the GUI what the cloudmap actually records, which the
// fixture, a hand-kept copy, stopped doing. The fixture keeps what only tests need:
// a made-up public service (cloudmap-connect), unfurl's built-in artifact types
// (cloudmap-builtin-types.py) and the test type library. A record both have is the real one.
import fs from 'node:fs'
import yaml from 'js-yaml'

const SECTIONS = ['repositories', 'artifacts', 'instantiations', 'types', 'services']

const [realPath, fixturePath, outPath] = process.argv.slice(2)
if(!outPath) {
    console.error('usage: merge-cloudmap.mjs <real> <fixture> <out>')
    process.exit(2)
}
const real = yaml.load(fs.readFileSync(realPath, 'utf8'))
const fixture = yaml.load(fs.readFileSync(fixturePath, 'utf8'))

const added = {}
for(const section of SECTIONS) {
    const records = real[section] ||= {}
    for(const [name, record] of Object.entries(fixture[section] || {})) {
        if(name in records) continue
        records[name] = record
        added[section] = (added[section] || 0) + 1
    }
}
fs.writeFileSync(outPath, yaml.dump(real, {lineWidth: -1, noRefs: true}))
console.log(`cloudmap: added the fixture's ${JSON.stringify(added)}`)
