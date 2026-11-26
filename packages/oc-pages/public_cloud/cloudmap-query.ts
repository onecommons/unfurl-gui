// The advanced search's query: the builder's state, the /cloudmap parameters
// and `unfurl search` command it stands for, and the way back from parameters
// (a link's #query=) to the builder. The filter grammar is unfurl's
// (unfurl/cloudmap/db.py _TermReader); this writes only what it reads back.
import {CLOUDMAP_FIELDS} from './cloudmap-fields'
import type {CloudmapField} from './cloudmap-fields'

export type Op = '=' | '!=' | '^=' | 'exists' | 'missing' | '<:' | ':>' | '!<:' | '!:>'

export interface Condition {path: string, op: Op, value: string}

export interface QueryState {
  kind: string
  // the type box: "the type or a subtype" (sub) or "...or a supertype" (super)
  typeMode: 'sub' | 'super'
  typeName: string
  // every one has to match
  conditions: Condition[]
  // one of each group's has to match
  groups: Condition[][]
  text: string
}

export type Params = [string, string][]

export const KINDS: {value: string, label: string}[] = [
  {value: '', label: 'Any kind'},
  {value: 'types', label: 'Types'},
  {value: 'services', label: 'Services'},
  {value: 'instantiations', label: 'Instantiations'},
  {value: 'artifacts', label: 'Artifacts'},
  {value: 'repositories', label: 'Repositories'},
  {value: 'components', label: 'Components'},
]

export const OPS: {value: Op, label: string}[] = [
  {value: '=', label: 'is (or contains)'},
  {value: '!=', label: 'is not'},
  {value: '^=', label: 'starts with'},
  {value: 'exists', label: 'exists'},
  {value: 'missing', label: "doesn't exist"},
  {value: '<:', label: 'is the type or a subtype'},
  {value: ':>', label: 'is the type or a supertype'},
  {value: '!<:', label: "isn't the type or a subtype"},
  {value: '!:>', label: "isn't the type or a supertype"},
]

export function isTypeOp(op: Op) {
  return op == '<:' || op == ':>' || op == '!<:' || op == '!:>'
}

export function takesValue(op: Op) {
  return op != 'exists' && op != 'missing'
}

// fields the schema leaves open but records commonly hold: a typedURLs map's
// labels, and the metadata a package adds
const EXTRA_FIELDS: Record<string, CloudmapField[]> = {
  types: [
    {path: '/dependencies/implementation_requirements', description: 'The connections a deployment of the type needs.', kind: 'typeRef'},
    {path: '/unfurl.tosca.metadata/deployable', description: 'Set by the package: whether the type is deployable.', kind: 'scalar'},
  ],
  instantiations: [
    {path: '/inputs/implementation_requirements', description: 'The connections the deployment was given.', kind: 'typeRef'},
  ],
}

/** The path boxes' suggestions: the fields the cloudmap's schema defines for the kind's records, or for any kind. */
export function fieldsFor(kind: string): CloudmapField[] {
  const sections = kind ? [kind] : Object.keys(CLOUDMAP_FIELDS)
  const byPath = new Map<string, CloudmapField>()
  for(const section of sections) {
    for(const field of [...(EXTRA_FIELDS[section] || []), ...(CLOUDMAP_FIELDS[section] || [])]) {
      if(!byPath.has(field.path)) byPath.set(field.path, field)
    }
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path))
}

/**
 * What the schema says `path` holds in the kind's records: its field, or for a
 * label under a typedURLs map, a typeRef. undefined when it doesn't say.
 */
export function fieldAt(kind: string, path: string): CloudmapField | undefined {
  const fields = fieldsFor(kind)
  const exact = fields.find(field => field.path == path)
  if(exact) return exact
  const parent = path.slice(0, path.lastIndexOf('/'))
  if(parent && fields.find(field => field.path == parent)?.kind == 'typedURLs') {
    return {path, description: '', kind: 'typeRef'}
  }
  return undefined
}

const TYPE_KINDS = ['typeRef', 'typedURLs', 'typeNames']

/** The comparisons a field takes: by type only where it holds type names; anything for a path the schema doesn't know. */
export function opsFor(field: CloudmapField | undefined) {
  return !field || TYPE_KINDS.includes(field.kind) ? OPS : OPS.filter(op => !isTypeOp(op.value))
}

/** Whether a further path can follow the field's: an object's members, a map's keys. */
export function extensible(field: CloudmapField | undefined) {
  return !!field && ['object', 'typeRef', 'typedURLs'].includes(field.kind)
}

export function emptyCondition(): Condition {
  return {path: '', op: '=', value: ''}
}

export function emptyQuery(text = ''): QueryState {
  return {kind: '', typeMode: 'sub', typeName: '', conditions: [], groups: [], text}
}

function quote(text: string) {
  return JSON.stringify(text)
}

// a bare path runs to the term's first "=", "<:" or ":>" (and in any=, ","),
// so one holding those, or starting with the negating "!", goes in quotes
function pathText(path: string) {
  return /[=,]|<:|:>|^[\s"!]|[!^\s]$/.test(path) ? quote(path) : path
}

function typeNames(value: string): string[] {
  const text = value.trim()
  if(text.startsWith('[')) {
    try {
      const names = JSON.parse(text)
      if(Array.isArray(names)) return names.map(String)
    } catch(e) {
      // not JSON: read it as names separated by commas
    }
  }
  return text.split(',').map(name => name.trim()).filter(Boolean)
}

function valueText(op: Op, value: string) {
  // always the array form: a server without the type operators reads a bare
  // "PATH:>X" as a path that doesn't exist, and an array makes it 400 instead
  if(isTypeOp(op)) return JSON.stringify(typeNames(value))
  if(op != '^=' && value.trim().startsWith('[')) {
    try {
      if(Array.isArray(JSON.parse(value))) return value
    } catch(e) {
      // a string that starts with "["
    }
  }
  // a bare value runs to the term's end (in any=, its first ","); one starting
  // with a quote or bracket is read as JSON, and one with edge spaces loses them
  return /,|^[\s"[{]|\s$/.test(value) ? quote(value) : value
}

/** One filter term, as `filter=` and `any=` spell it; '' for a row with no path. */
export function termText(condition: Condition): string {
  if(!condition.path) return ''
  const path = pathText(condition.path)
  if(condition.op == 'missing') return `!${path}`
  if(condition.op == 'exists') return path
  // a leading "!" negates the term
  if(condition.op == '!<:' || condition.op == '!:>') {
    return `!${path}${condition.op.slice(1)}${valueText(condition.op, condition.value)}`
  }
  return `${path}${condition.op}${valueText(condition.op, condition.value)}`
}

function typeTerm(state: QueryState): [string, string] | null {
  const name = state.typeName.trim()
  if(!name) return null
  // a type record has no type of its own: its name is what's compared
  if(state.kind == 'types') return ['filter', `/name${state.typeMode == 'super' ? ':>' : '<:'}${JSON.stringify([name])}`]
  if(state.typeMode == 'super') return ['filter', `/type:>${JSON.stringify([name])}`]
  return ['type', name]
}

/** The first row that compares a path with nothing: `path=` matches only an empty string. */
export function emptyValuePath(state: QueryState): string {
  const rows = [...state.conditions, ...state.groups.flat()]
  return rows.find(c => c.path && takesValue(c.op) && !c.value.trim())?.path || ''
}

/** The /cloudmap parameters the query stands for, in the order the builder shows them. */
export function queryParams(state: QueryState): Params {
  const params: Params = []
  if(state.kind) params.push(['kind', state.kind])
  const type = typeTerm(state)
  if(type) params.push(type)
  for(const condition of state.conditions) {
    const term = termText(condition)
    if(!term) continue
    // exists= is the same test, spelled as the CLI's --exists; it takes the path as is, unquoted
    params.push(condition.op == 'exists' && term == condition.path ? ['exists', term] : ['filter', term])
  }
  for(const group of state.groups) {
    const terms = group.map(termText).filter(Boolean)
    if(terms.length) params.push(['any', terms.join(',')])
  }
  const text = state.text.trim()
  if(text) params.push(['text', text])
  return params
}

// a query string escaped only where it has to be, so a link reads like the request
function readable(value: string) {
  return value.replace(/[%&#+\s]/g, c => encodeURIComponent(c))
}

/** The parameters as a query string, in one spelling: equal queries give equal strings. */
export function paramsString(params: Params): string {
  return params.map(([name, value]) => `${encodeURIComponent(name)}=${readable(value)}`).join('&')
}

export function parseParamsString(text: string): Params {
  return [...new URLSearchParams(text).entries()]
}

/** The request, readable: /cloudmap?... with only what a URL needs escaped. */
export function requestText(params: Params): string {
  return `/cloudmap?${paramsString(params)}`
}

// single quotes make every character literal to a POSIX shell (bash's history
// "!" too); a quote inside one is closed, escaped and reopened: '\''
export function shellQuote(text: string) {
  return /^[\w./:@=-]+$/.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`
}

/** The `unfurl search` command that runs the same query. */
export function commandText(params: Params): string {
  return ['unfurl search', ...params.map(([name, value]) => `${shellQuote(`--${name}`)} ${shellQuote(value)}`)].join(' \\\n  ')
}

// -- reading parameters back into the builder

const OPERATORS: [string, Op][] = [['!=', '!='], ['^=', '^='], ['=', '='], ['<:', '<:'], [':>', ':>']]

class TermReader {
  pos = 0
  constructor(private text: string, private inAny: boolean) {}

  atTermEnd() {
    return this.pos >= this.text.length || (this.inAny && this.text[this.pos] == ',')
  }

  skipSpace() {
    while(this.pos < this.text.length && /\s/.test(this.text[this.pos])) this.pos++
  }

  json(): unknown {
    // the shortest prefix that parses: a JSON string or array
    for(let end = this.pos + 1; end <= this.text.length; end++) {
      try {
        const value = JSON.parse(this.text.slice(this.pos, end))
        this.pos = end
        return value
      } catch(e) {
        // keep reading
      }
    }
    throw new Error(`${this.text.slice(this.pos)} isn't valid JSON`)
  }

  endTerm() {
    this.skipSpace()
    if(!this.atTermEnd()) throw new Error(`unexpected ${this.text.slice(this.pos)}`)
  }

  path(): [string, Op | null] {
    if(this.text[this.pos] == '"') {
      const path = String(this.json())
      for(const [spelling, op] of OPERATORS) {
        if(this.text.startsWith(spelling, this.pos)) {
          this.pos += spelling.length
          return [path, op]
        }
      }
      this.endTerm()
      return [path, null]
    }
    let end = this.text.length
    if(this.inAny && this.text.indexOf(',', this.pos) >= 0) end = this.text.indexOf(',', this.pos)
    const term = this.text.slice(this.pos, end)
    const found = (['=', '<:', ':>'] as const)
      .map(spelling => [term.indexOf(spelling), spelling] as const)
      .filter(([at]) => at >= 0)
      .sort(([a], [b]) => a - b)[0]
    if(!found) {
      this.pos = end
      return [term, null]
    }
    const [at, spelling] = found
    this.pos += at + spelling.length
    const path = term.slice(0, at)
    if(spelling == '=') {
      if(path.endsWith('^')) return [path.slice(0, -1), '^=']
      if(path.endsWith('!')) return [path.slice(0, -1), '!=']
    }
    return [path, spelling]
  }

  value(op: Op): string {
    if(this.text[this.pos] == '"' || (op != '^=' && this.text[this.pos] == '[')) {
      const value = this.json()
      this.endTerm()
      if(Array.isArray(value)) return isTypeOp(op) ? value.join(', ') : JSON.stringify(value)
      return String(value)
    }
    const start = this.pos
    while(!this.atTermEnd()) this.pos++
    return this.text.slice(start, this.pos)
  }

  term(): Condition {
    this.skipSpace()
    const negated = this.text[this.pos] == '!'
    if(negated) this.pos++
    const [path, op] = this.path()
    if(!op) return {path, op: negated ? 'missing' : 'exists', value: ''}
    if(negated && (op == '<:' || op == ':>')) return {path, op: `!${op}` as Op, value: this.value(op)}
    // the builder has no "doesn't start with" or "isn't not"
    if(negated && op != '=') throw new Error(`the builder can't show !${path}${op}`)
    return {path, op: negated ? '!=' : op, value: this.value(op)}
  }
}

export function parseTerm(text: string): Condition {
  const reader = new TermReader(text, false)
  return reader.term()
}

export function parseAny(text: string): Condition[] {
  const reader = new TermReader(text, true)
  const terms: Condition[] = []
  for(;;) {
    reader.skipSpace()
    if(reader.pos >= text.length) return terms
    if(!reader.atTermEnd()) terms.push(reader.term())
    reader.pos++
  }
}

/**
 * The builder's state for these parameters. Throws for what the builder can't
 * show (a parameter it doesn't write, a negated comparison); the query itself
 * still runs as given.
 */
export function queryFromParams(params: Params): QueryState {
  const state = emptyQuery()
  for(const [name, value] of params) {
    switch(name) {
      case 'kind':
        state.kind = value
        break
      case 'type':
        if(state.typeName) state.conditions.push({path: '/type', op: '<:', value})
        else state.typeName = value
        break
      case 'exists':
        state.conditions.push({path: value, op: 'exists', value: ''})
        break
      case 'filter':
        state.conditions.push(parseTerm(value))
        break
      case 'any':
        state.groups.push(parseAny(value))
        break
      case 'text':
        state.text = value
        break
      default:
        throw new Error(`the builder doesn't set ${name}=`)
    }
  }
  // the type box's own term, if a filter spelled one: the first that names one type
  const typePath = state.kind == 'types' ? '/name' : '/type'
  if(!state.typeName) {
    const index = state.conditions.findIndex(c =>
      c.path == typePath && (c.op == ':>' || (c.op == '<:' && state.kind == 'types')) && typeNames(c.value).length == 1)
    if(index >= 0) {
      const [condition] = state.conditions.splice(index, 1)
      state.typeName = typeNames(condition.value)[0]
      state.typeMode = condition.op == ':>' ? 'super' : 'sub'
    }
  }
  return state
}

export function cloneQuery(state: QueryState): QueryState {
  return {
    ...state,
    conditions: state.conditions.map(c => ({...c})),
    groups: state.groups.map(group => group.map(c => ({...c}))),
  }
}
