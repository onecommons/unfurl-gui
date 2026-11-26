// The advanced search's query model: what the builder sends, the command it
// shows, and reading a link's parameters back into the builder
import {
  commandText, emptyQuery, emptyValuePath, extensible, fieldAt, fieldsFor, opsFor, shellQuote, parseAny, parseParamsString, paramsString,
  queryFromParams, queryParams, requestText, termText,
} from './cloudmap-query'

const REQS = '/dependencies/implementation_requirements'
const AWS = 'unfurl.relationships.ConnectsTo.AWSAccount'

function query(overrides) {
  return {...emptyQuery(), ...overrides}
}

describe('termText', () => {
  test.each([
    [{path: '/a', op: '=', value: 'b'}, '/a=b'],
    [{path: '/a', op: '!=', value: 'b'}, '/a!=b'],
    [{path: '/a', op: '^=', value: 'git://x'}, '/a^=git://x'],
    [{path: '/a', op: 'exists', value: 'ignored'}, '/a'],
    [{path: '/a', op: 'missing', value: ''}, '!/a'],
    [{path: '/a', op: ':>', value: AWS}, `/a:>["${AWS}"]`],
    [{path: '/a', op: '<:', value: 'A, B'}, '/a<:["A","B"]'],
    [{path: '/a', op: '<:', value: '["A","B"]'}, '/a<:["A","B"]'],
    [{path: '/a', op: '!<:', value: 'A'}, '!/a<:["A"]'],
    [{path: '/a', op: '!:>', value: 'A, B'}, '!/a:>["A","B"]'],
    [{path: '/a', op: '=', value: 'x,y'}, '/a="x,y"'],
    [{path: '/a', op: '=', value: '"quoted"'}, '/a="\\"quoted\\""'],
    [{path: '/a', op: '=', value: '["x"]'}, '/a=["x"]'],
    [{path: '/a=b', op: '=', value: 'c'}, '"/a=b"=c'],
    [{path: '/a^', op: '=', value: 'c'}, '"/a^"=c'],
    [{path: '', op: '=', value: 'c'}, ''],
  ])('%o is %s', (condition, text) => {
    expect(termText(condition)).toBe(text)
  })
})

test('a type in the types section compares their names', () => {
  expect(queryParams(query({kind: 'types', typeName: 'T'}))).toEqual([['kind', 'types'], ['filter', '/name<:["T"]']])
  expect(queryParams(query({kind: 'types', typeName: 'T', typeMode: 'super'}))).toEqual([['kind', 'types'], ['filter', '/name:>["T"]']])
})

test("another section's records are matched by their type", () => {
  expect(queryParams(query({kind: 'services', typeName: 'T'}))).toEqual([['kind', 'services'], ['type', 'T']])
  expect(queryParams(query({typeName: 'T', typeMode: 'super'}))).toEqual([['filter', '/type:>["T"]']])
})

test('conditions, groups and text become filter, exists, any and text', () => {
  const params = queryParams(query({
    conditions: [{path: '/a', op: 'exists', value: ''}, {path: '/b', op: '=', value: 'c'}, {path: '', op: '=', value: 'skipped'}],
    groups: [[{path: REQS, op: 'missing', value: ''}, {path: REQS, op: ':>', value: AWS}], [{path: '', op: '=', value: ''}]],
    text: ' postgres ',
  }))
  expect(params).toEqual([
    ['exists', '/a'],
    ['filter', '/b=c'],
    ['any', `!${REQS},${REQS}:>["${AWS}"]`],
    ['text', 'postgres'],
  ])
})

test('the request and the command', () => {
  const params = [['kind', 'types'], ['any', `!${REQS},${REQS}:>["${AWS}"]`], ['text', 'a b&c']]
  expect(requestText(params)).toBe(`/cloudmap?kind=types&any=!${REQS},${REQS}:>["${AWS}"]&text=a%20b%26c`)
  expect(commandText(params)).toBe([
    'unfurl search',
    '  --kind types',
    `  --any '!${REQS},${REQS}:>["${AWS}"]'`,
    "  --text 'a b&c'",
  ].join(' \\\n'))
})

test('any= splits at commas outside quotes and arrays', () => {
  expect(parseAny('!/a,/b:>["X","Y"],"/c,d"="e,f",/g=h')).toEqual([
    {path: '/a', op: 'missing', value: ''},
    {path: '/b', op: ':>', value: 'X, Y'},
    {path: '/c,d', op: '=', value: 'e,f'},
    {path: '/g', op: '=', value: 'h'},
  ])
})

describe('a query survives the hash', () => {
  test("the requirements check's", () => {
    const state = query({
      kind: 'types',
      conditions: [{path: '/unfurl.tosca.metadata/deployable', op: '=', value: 'true'}],
      groups: [[{path: REQS, op: 'missing', value: ''}, {path: REQS, op: ':>', value: AWS}]],
    })
    expect(queryFromParams(parseParamsString(paramsString(queryParams(state))))).toEqual(state)
  })

  test('with every comparison, a type, and odd values', () => {
    const state = query({
      kind: 'artifacts',
      typeName: 'T@x',
      typeMode: 'super',
      conditions: [
        {path: '/a', op: 'exists', value: ''},
        {path: '/b', op: '!=', value: 'x, y'},
        {path: '/c', op: '^=', value: 'git://h/p.git#:'},
        {path: '/d', op: '<:', value: 'A, B'},
      ],
      groups: [[{path: '/e', op: 'missing', value: ''}, {path: '/f', op: '=', value: 'a&b=c'}]],
      text: 'pg & co',
    })
    expect(queryFromParams(parseParamsString(paramsString(queryParams(state))))).toEqual(state)
  })
})

test("parameters the builder can't show throw", () => {
  expect(() => queryFromParams([['follow', '1']])).toThrow('follow')
  expect(() => queryFromParams([['filter', '!/a^=b']])).toThrow()
})

test('a path that needs quoting is tested with filter=, which reads quotes', () => {
  expect(queryParams(query({conditions: [{path: '/a,b', op: 'exists', value: ''}]}))).toEqual([['filter', '"/a,b"']])
})

test('finds a row comparing a path with nothing', () => {
  expect(emptyValuePath(query({conditions: [{path: '/a', op: 'exists', value: ''}]}))).toEqual('')
  expect(emptyValuePath(query({groups: [[{path: '/a', op: 'missing', value: ''}, {path: '/source', op: '=', value: ' '}]]}))).toEqual('/source')
})

describe('the command quotes what a shell would act on', () => {
  // what sh -c 'printf "%s\n" <quoted>' would print: undoes POSIX single quoting
  function unquote(word) {
    let out = ''
    for(const part of word.match(/'[^']*'|\\.|[^'\\]+/g)) {
      out += part.startsWith("'") ? part.slice(1, -1) : part.startsWith('\\') ? part.slice(1) : part
    }
    return out
  }

  test.each([
    "it's",
    '$(rm -rf ~)',
    '`id`',
    'a; b && c | d > e',
    '!/a,/b:>["X"]',
    'line\nbreak',
    '$HOME * ? ~ { } ( ) <',
    '',
  ])('%j', value => {
    const quoted = shellQuote(value)
    expect(quoted.startsWith("'")).toBe(true)
    expect(unquote(quoted)).toEqual(value)
    // nothing outside single quotes but an escaped quote
    const parts = quoted.match(/'[^']*'|\\.|[^'\\]+/g)
    expect(parts.every(part => part.startsWith("'") || part == "\\'")).toBe(true)
    expect(parts.join('')).toEqual(quoted)
  })

  test('leaves plain words bare', () => {
    expect(shellQuote('/unfurl.tosca.metadata/deployable=true')).toEqual('/unfurl.tosca.metadata/deployable=true')
    expect(shellQuote('PostgresDB@unfurl.cloud/onecommons/std:generic_types')).toEqual('PostgresDB@unfurl.cloud/onecommons/std:generic_types')
  })

  test('option names too', () => {
    expect(commandText([['kind', 'types'], ['x;id', 'y']])).toEqual("unfurl search \\\n  --kind types \\\n  '--x;id' y")
  })
})

describe('the link and the request keep every character', () => {
  test.each([
    ['%', '100%'],
    ['#', 'a#b'],
    ['+', 'a+b'],
    ['&', 'a&b=c'],
    ['space and newline', 'a b\nc'],
    ['quotes and brackets', '"/a"=["b"]'],
    ['non-ASCII', 'Größe ✓'],
  ])('%s', (_label, value) => {
    const params = [['filter', value], ['text', value]]
    expect(parseParamsString(paramsString(params))).toEqual(params)
    expect(parseParamsString(requestText(params).replace('/cloudmap?', ''))).toEqual(params)
  })

  test('a name holding & or = stays one parameter', () => {
    const params = [['a&kind=x', 'b']]
    expect(paramsString(params)).toEqual('a%26kind%3Dx=b')
    expect(parseParamsString(paramsString(params))).toEqual(params)
  })
})

test("the negated type comparisons survive the hash, in filter= and any=", () => {
  const state = query({
    conditions: [{path: '/type', op: '!<:', value: 'A'}],
    groups: [[{path: REQS, op: '!:>', value: AWS}, {path: REQS, op: 'missing', value: ''}]],
  })
  expect(queryFromParams(parseParamsString(paramsString(queryParams(state))))).toEqual(state)
})


describe("the path boxes' fields", () => {
  test("a kind's: the schema's, and the common ones it leaves open", () => {
    const paths = fieldsFor('types').map(field => field.path)
    expect(paths).toEqual(expect.arrayContaining(['/name', '/extends', '/metadata/title', '/dependencies/implementation_requirements', '/unfurl.tosca.metadata/deployable']))
    expect(paths).toEqual([...paths].sort())
  })

  test("any kind's: every section's, once each", () => {
    const paths = fieldsFor('').map(field => field.path)
    expect(paths).toEqual(expect.arrayContaining(['/access', '/default_branch', '/extends', '/inputs/implementation_requirements']))
    expect(new Set(paths).size).toEqual(paths.length)
  })
})

describe('what a path holds, and the comparisons it takes', () => {
  const typeOps = ops => ops.map(op => op.value).filter(op => op.includes(':'))

  test('a typeRef, a typedURLs map and its labels compare by type', () => {
    expect(fieldAt('services', '/type').kind).toEqual('typeRef')
    expect(fieldAt('types', '/dependencies').kind).toEqual('typedURLs')
    expect(fieldAt('artifacts', '/dependencies/anything').kind).toEqual('typeRef')
    for(const [kind, path] of [['services', '/type'], ['types', '/dependencies'], ['types', '/name'], ['artifacts', '/references/x']]) {
      expect(typeOps(opsFor(fieldAt(kind, path)))).toEqual(['<:', ':>', '!<:', '!:>'])
    }
  })

  test("other fields don't; a path the schema doesn't know takes anything", () => {
    expect(typeOps(opsFor(fieldAt('types', '/metadata/title')))).toEqual([])
    expect(typeOps(opsFor(fieldAt('services', '/status')))).toEqual([])
    expect(fieldAt('types', '/no/such/field')).toBeUndefined()
    expect(typeOps(opsFor(undefined))).toHaveLength(4)
  })

  test('objects and maps take a further path', () => {
    expect(extensible(fieldAt('types', '/metadata'))).toBe(true)
    expect(extensible(fieldAt('types', '/dependencies'))).toBe(true)
    expect(extensible(fieldAt('services', '/type'))).toBe(true)
    expect(extensible(fieldAt('types', '/metadata/title'))).toBe(false)
    expect(extensible(undefined)).toBe(false)
  })
})
