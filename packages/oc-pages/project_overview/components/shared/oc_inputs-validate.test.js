jest.mock('@gitlab/ui', () => new Proxy({}, {
    get(_target, name) {
        if(typeof name != 'string') return undefined
        if(name == '__esModule') return true
        if(name.endsWith('Directive')) return {}
        const props = new Proxy({}, {get: () => ({validator: () => true})})
        return {name, props, render: () => null}
    },
}))
jest.mock('./oc_inputs/index.js', () => ({fields: jest.fn(), schemaFieldComponents: {}, FormProvider: {}, FormLayout: {}, getCustomTooltip: jest.fn(), getUiDirective: jest.fn()}))

const OcInputs = require('./oc_inputs.vue').default

// Each field reports its own status; one invalid field is not every later one.
it('reports each field by its own validity', async () => {
    const field = invalid => ({data: {}, value: 'x', invalid, validate: () => Promise.resolve()})
    const self = {
        propertyPath: [],
        formValues: {first: 'x', second: 'y'},
        form: {fields: {first: field(true), second: field(false)}},
        updateFieldValidation: jest.fn(),
    }

    await OcInputs.methods.validate.call(self)

    expect(self.updateFieldValidation.mock.calls).toEqual([['first', 'error'], ['second', 'valid']])
})

// A hidden property is often required with a server-side default the export
// drops; rendered, it would sit empty and fail validation, blocking deploy.
it('leaves hidden properties out of the form', () => {
    const self = {inputTestid: name => name.join('.'), userCanEdit: true}
    const fields = OcInputs.methods.convertProperties.call(self, {
        shown: {type: 'string'},
        disk_size: {type: 'number', required: true, visibility: 'hidden'},
    })

    expect(fields.shown).toBeTruthy()
    expect(fields.disk_size).toBeNull()
})

// GlTabs reports the selected index; tab 0 is the form's own Properties tab
it('selects a nested tab by its index', () => {
    const self = {tabTitles: {'Environment Variables': 'environment', 'Labels': 'labels'}, currentTabTitle: null}
    OcInputs.methods.selectTab.call(self, 1)
    expect(self.currentTabTitle).toBe('Environment Variables')
    OcInputs.methods.selectTab.call(self, 2)
    expect(self.currentTabTitle).toBe('Labels')
    OcInputs.methods.selectTab.call(self, 0)
    expect(self.currentTabTitle).toBeNull()
})

// Leaving the editor no longer reloads the page, so a pending save outlives the form.
// Its import can also finish after that, when there is no deployment to compare with.
it('saves nothing from a form that finishes mounting after it closed', () => {
    const self = {closed: true, $route: {params: {}}, saveTriggers: {}, updateProperty: jest.fn()}
    jest.useFakeTimers()
    OcInputs.methods.triggerSave.call(self, {name: 'title'}, 'Blog')
    jest.runAllTimers()
    jest.useRealTimers()
    expect(self.updateProperty).not.toHaveBeenCalled()
})

it.each([['my-app', 1], ['another-app', 0], [undefined, 0]])('saves a delayed change only while its deployment is open (%s)', (slug, saves) => {
    jest.useFakeTimers()
    const self = {
        $route: {params: {slug: 'my-app'}},
        saveTriggers: {}, schema: {properties: {title: {}}}, propertyPath: [], card: {name: 'the_app'},
        updateProperty: jest.fn(),
    }

    OcInputs.methods.triggerSave.call(self, {name: 'title'}, 'Blog')
    self.$route.params.slug = slug
    jest.runAllTimers()
    jest.useRealTimers()

    expect(self.updateProperty).toHaveBeenCalledTimes(saves)
})
