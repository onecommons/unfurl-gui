// The page builds a d3 bubble chart and mounts three Vue apps into the page's
// own markup. jsdom has no layout, so this checks what gets built and wired,
// not where anything lands.
import initPublicCloud from './index'
import getData from './raw-data'

// @gitlab/ui ships untransformed esm that jest does not transpile out of node_modules
jest.mock('@gitlab/ui', () => {
    const {h} = require('vue')
    return new Proxy({}, {
        get(_target, name) {
            if(typeof name != 'string') return undefined
            if(name == '__esModule') return true
            const props = new Proxy({}, {get: () => ({validator: () => true})})
            // a compat-mode parent may hand over slot content as an array
            const render = function() {
                const content = this.$slots.default
                return h('div', typeof content == 'function' ? content() : content)
            }
            return {name, props, render}
        },
    })
})

jest.mock('./raw-data', () => ({__esModule: true, default: jest.fn()}))

// jsdom implements no SVG geometry, which d3-zoom reads the extent from, and no
// document.scrollingElement, which every browser has
beforeAll(() => {
    Object.defineProperty(document, 'scrollingElement', {configurable: true, get: () => document.documentElement})
    const length = (name, fallback) => function() {
        return {baseVal: {value: Number(this.getAttribute(name)) || fallback}}
    }
    SVGElement.prototype.getComputedTextLength = () => 0
    Object.defineProperties(SVGSVGElement.prototype, {
        width: {configurable: true, get: length('width', 800)},
        height: {configurable: true, get: length('height', 600)},
        viewBox: {configurable: true, get() {
            const [x, y, width, height] = (this.getAttribute('viewBox') || '0 0 800 600').split(/[\s,]+/).map(Number)
            return {baseVal: {x, y, width, height}}
        }},
    })
})

afterAll(() => {
    for(const name of ['width', 'height', 'viewBox']) delete SVGSVGElement.prototype[name]
    delete document.scrollingElement
    delete SVGElement.prototype.getComputedTextLength
})

function pageMarkup() {
    document.body.replaceChildren()
    const el = (tag, id, parent = document.body) => {
        const node = document.createElement(tag)
        if(id) node.id = id
        parent.appendChild(node)
        return node
    }
    // jsdom does no layout; the chart sizes itself to its pane
    const rect = (top, width, height) => () => ({top, left: 0, width, height, bottom: top + height, right: width})
    const layout = el('div', 'public-cloud-layout')
    layout.getBoundingClientRect = rect(0, 800, 1000)
    const pane = el('div', 'public-cloud-chart-pane', layout)
    pane.getBoundingClientRect = rect(0, 800, 600)
    const chart = el('div', 'chart', pane)
    el('div', 'map-controls', chart)
    el('div', 'cloud-splitter', layout).getBoundingClientRect = rect(600, 800, 10)
    el('div', 'cloud-table', layout)
    el('div', 'tooltip')
    return {layout, chart}
}

beforeEach(() => {
    // formatted-data mutates the payload, so each test gets its own copy
    getData.mockImplementation(() => Promise.resolve(JSON.parse(JSON.stringify(require('./cloudmap-types.fixture.json')))))
    jest.spyOn(console, 'log').mockImplementation(() => {})
    localStorage.clear()
})

afterEach(() => jest.restoreAllMocks())

it('draws the catalog as nested circles and mounts the page\'s apps', async () => {
    const {chart} = pageMarkup()
    await initPublicCloud()

    const svg = chart.querySelector('svg')
    expect(svg).not.toBeNull()
    // the root, its categories and clouds, and a circle per type
    expect(svg.querySelectorAll('circle').length).toBeGreaterThan(3)
    expect(chart.querySelector('#map-controls').children.length).toBeGreaterThan(0)
    expect(chart.querySelector('[data-testid="cloud-chart-message"]')).toBeNull()
    // its rows are @gitlab/ui table cells, which the stub does not render
    expect(document.querySelector('#cloud-table').children.length).toBeGreaterThan(0)
})

const EMPTY = {ResourceType: {}, Overview: {categories: {}, documentation_url_template: ''}, more: []}

it.each([
    ['has nothing to draw', EMPTY, 'no deployable types'],
    ['could not be read', {...EMPTY, failed: true}, 'couldn\'t be loaded'],
])('says why there is no chart when the cloud map %s', async (_name, data, text) => {
    getData.mockImplementation(() => Promise.resolve(data))
    const {chart} = pageMarkup()
    await initPublicCloud()
    expect(chart.querySelector('[data-testid="cloud-chart-message"]').textContent).toContain(text)
    expect(chart.querySelector('svg')).toBeNull()
    expect(document.querySelector('#cloud-table').textContent).not.toContain('Select a type on the chart')
    // no chart to zoom, but the records below can still be searched
    expect(chart.querySelector('#map-controls').children).toHaveLength(0)
    expect(document.querySelector('#cloud-table').children.length).toBeGreaterThan(0)
})

it('shows a type\'s tooltip after hovering it, and leaves it in place after leaving', async () => {
    jest.useFakeTimers()
    try {
        const {chart} = pageMarkup()
        await initPublicCloud()
        const circle = chart.querySelector('circle.type')
        const {nextTick} = require('vue')

        circle.dispatchEvent(new MouseEvent('mouseover', {clientX: 50, clientY: 60}))
        jest.advanceTimersByTime(600)
        await nextTick()
        expect(document.querySelector('.cloud-tooltip')).not.toBeNull()

        circle.dispatchEvent(new MouseEvent('mouseout'))
        jest.advanceTimersByTime(600)
        await nextTick()
        // leaving moves only the cursor; the tooltip repositions when its item changes
        expect(document.querySelector('.cloud-tooltip').parentElement.style.left).toBe('60px')
    } finally {
        jest.useRealTimers()
    }
})

it('labels categories by their title', async () => {
    const {chart} = pageMarkup()
    await initPublicCloud()
    const fixture = require('./cloudmap-types.fixture.json')
    const titles = Object.values(fixture.Overview.categories).map(c => c.title)
    const labels = Array.from(chart.querySelectorAll('text')).map(t => t.textContent)
    expect(labels.some(label => titles.includes(label))).toBe(true)
})

it('shrinks a label wider than its circle instead of squashing its letters', async () => {
    const fontSizes = async width => {
        SVGElement.prototype.getComputedTextLength = () => width
        const {chart} = pageMarkup()
        await initPublicCloud()
        const labels = Array.from(chart.querySelectorAll('text'))
        expect(labels.some(label => label.hasAttribute('textLength'))).toBe(false)
        return labels.map(label => parseFloat(label.style.fontSize))
    }
    try {
        const natural = await fontSizes(0)
        const fitted = await fontSizes(10000)
        expect(fitted.some((size, i) => size < natural[i])).toBe(true)
        // never below the readable minimum, never enlarged
        fitted.forEach((size, i) => {
            expect(size).toBeLessThanOrEqual(natural[i])
            expect(size).toBeGreaterThanOrEqual(Math.min(9, natural[i]))
        })
    } finally {
        SVGElement.prototype.getComputedTextLength = () => 0
    }
})

it('sizes a provider logo to its circle, inside the chart', async () => {
    // a provider gets a circle once it has two types in a category
    const data = JSON.parse(JSON.stringify(require('./cloudmap-types.fixture.json')))
    for(const type of Object.values(data.ResourceType)) {
        const name = `Second${type.name}`
        data.ResourceType[name] = {...type, name, extends: [name, ...type.extends.slice(1)]}
    }
    getData.mockImplementation(() => Promise.resolve(data))
    const {chart} = pageMarkup()
    await initPublicCloud()
    const logos = Array.from(chart.querySelectorAll('image'))
    expect(logos.length).toBeGreaterThan(0)
    for(const logo of logos) {
        const circle = Array.from(chart.querySelectorAll('circle.cloud')).find(c => c.__data__ == logo.__data__)
        const size = Number(logo.getAttribute('width'))
        expect(size).toBeCloseTo(Math.min(14 + Number(circle.getAttribute('r')) * 0.2, 40))
        expect(Number(logo.getAttribute('x')) + size / 2).toBeCloseTo(Number(circle.getAttribute('cx')))
        expect(Number(logo.getAttribute('y'))).toBeGreaterThanOrEqual(0)
    }
})

it('shows the initial of a type with no icon, and keeps its name for the link', async () => {
    const data = JSON.parse(JSON.stringify(require('./cloudmap-types.fixture.json')))
    for(const type of Object.values(data.ResourceType)) delete type.icon
    getData.mockImplementation(() => Promise.resolve(data))
    const {chart} = pageMarkup()
    await initPublicCloud()
    const links = Array.from(chart.querySelectorAll('[data-testid^="cloud-type-"]'))
    expect(links.length).toBeGreaterThan(0)
    for(const link of links) {
        const {title} = link.__data__.data
        expect(link.textContent).toBe(title[0].toUpperCase())
        expect(link.getAttribute('aria-label')).toBe(title)
    }
})

it('keeps the chart above the strip the controls take on a phone', async () => {
    const {chart, layout} = pageMarkup()
    layout.querySelector('#public-cloud-chart-pane').style.setProperty('--cloud-controls-height', '44px')
    await initPublicCloud()
    expect(chart.querySelector('svg').getAttribute('viewBox')).toBe('0 0 800 556')
})

it('keeps the map controls when it redraws', async () => {
    const {chart} = pageMarkup()
    await initPublicCloud()
    window.dispatchEvent(new Event('resize'))
    expect(chart.querySelector('#map-controls')).not.toBeNull()
})

it('drags the splitter to resize the chart pane', async () => {
    const {layout} = pageMarkup()
    await initPublicCloud()
    const splitter = document.querySelector('#cloud-splitter')
    splitter.dispatchEvent(new MouseEvent('pointerdown', {bubbles: true}))
    expect(document.body.style.userSelect).toBe('none')
    window.dispatchEvent(new MouseEvent('pointermove', {clientY: 400}))
    expect(layout.style.getPropertyValue('--cloud-chart-height')).toMatch(/px$/)
    window.dispatchEvent(new MouseEvent('pointerup'))
    expect(document.body.style.userSelect).toBe('')
})

it('shows the welcome banner until it is dismissed', async () => {
    pageMarkup()
    const banner = document.createElement('div')
    banner.id = 'welcome-banner'
    banner.style.display = 'none'
    banner.appendChild(document.createElement('div'))
    const close = document.createElement('button')
    close.className = 'close'
    banner.appendChild(close)
    document.body.appendChild(banner)

    await initPublicCloud()
    expect(banner.style.display).toBe('unset')
    close.click()
    expect(banner.style.display).toBe('none')
    expect(localStorage['uc-cloud-page-dismiss']).toBe('true')
})
