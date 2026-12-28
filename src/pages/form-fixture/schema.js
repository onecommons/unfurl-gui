/*
 * Synthetic inputs schema covering every entry in oc_inputs.vue's ComponentMap.
 * Grown from the sketch that was in src/pages/form/test-cases.js.
 *
 * FileSelector is deliberately absent: it sits inside a standalone-only
 * preprocessor block and is compiled out of this build. (Careful writing that
 * directive literally in a comment -- webpack-preprocessor-loader parses it
 * and then fails looking for the closing directive.)
 */
const widgetsSchema = {
  type: 'object',
  properties: {
    text:        { type: 'string', title: 'text' },                       // Input
    textarea:    { type: 'string', title: 'textarea', input_type: 'textarea' }, // Input (textarea)
    number:      { type: 'number', title: 'number' },                     // InputNumber
    checkbox:    { type: 'boolean', title: 'checkbox' },                  // Checkbox
    select:      { type: 'string', title: 'select', enum: ['A', 'B', 'C'] }, // Select
    password:    { type: 'string', title: 'password', sensitive: true },  // FakePassword
    withDefault: { type: 'string', title: 'withDefault', default: 'defaultValue' },
    readonly:    { type: 'string', title: 'readonly', const: 'readonly' },
    array: {                                                              // ArrayItems
      type: 'array', title: 'array',
      items: { type: 'string' }
    },
    object: {                                                             // Editable.Popover
      type: 'object', title: 'object',
      properties: { nested: { type: 'string', title: 'nested' } }
    },
    environment: {                                                        // key/value ArrayItems
      type: 'object', title: 'environment',
      additionalProperties: { type: 'string' },
      default: {}
    }
  }
}

/*
 * `?booleans` swaps these in: one checkbox per state its field can start in.
 * They are kept off the default page so its screenshots don't change.
 */
const insecure = { type: 'boolean', user_settable: true, default: { get_env: 'KUBE_INSECURE' } }

const booleansSchema = {
  type: 'object',
  properties: {
    unset:        { type: 'boolean', title: 'unset' },
    unsetEnv:     { ...insecure, title: 'unsetEnv' },
    savedEnv:     { ...insecure, title: 'savedEnv' },
    envFalse:     { ...insecure, title: 'envFalse', default: { get_env: 'FIXTURE_FALSE' } },
    envYes:       { ...insecure, title: 'envYes', default: { get_env: 'FIXTURE_YES' } },
    savedFalse:   { type: 'boolean', title: 'savedFalse', default: true },
    savedTrue:    { type: 'boolean', title: 'savedTrue' },
    defaultFalse: { type: 'boolean', title: 'defaultFalse', default: false },
    defaultTrue:  { type: 'boolean', title: 'defaultTrue', default: true },
    constTrue:    { type: 'boolean', title: 'constTrue', const: true }
  }
}

const savedBooleans = {
  savedEnv: { get_env: 'KUBE_INSECURE' },
  savedFalse: false,
  savedTrue: true,
  constTrue: true // const only makes a field read-only, its value is saved
}

// `?secret` swaps in a secret of several lines, such as an ssh key, already saved
const secretSchema = {
  type: 'object',
  properties: {
    key: { type: 'string', title: 'key', sensitive: true, input_type: 'textarea' }
  }
}

const savedSecret = { key: { get_env: 'FIXTURE_KEY' } }

const search = new URLSearchParams(window.location.search)
const [schema, saved] = search.has('booleans') ? [booleansSchema, savedBooleans]
  : search.has('secret') ? [secretSchema, savedSecret] : [widgetsSchema, null]

export const inputsSchema = schema

export const card = {
  name: 'fixture',
  title: 'Fixture',
  type: 'FixtureType',
  properties: saved
    ? Object.entries(saved).map(([name, value]) => ({ name, value }))
    : Object.keys(inputsSchema.properties).map(name => ({ name, value: null }))
}
