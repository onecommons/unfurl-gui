import VueRouter from 'vue-router'
import {syncSidebar, markActiveSidebarLink} from './sidebar-navigation'

const Page = {render: () => null}
const LINKS = {
    Dashboard: '/adam/dashboard',
    Environments: '/adam/dashboard/-/environments',
    Deployments: '/adam/dashboard/-/deployments',
    Repository: '/adam/dashboard/-/tree/main',
    Settings: '/adam/dashboard/edit#js-general-project-settings',
}

function sidebar() {
    const nav = document.createElement('nav')
    nav.id = 'super-sidebar'
    const section = document.createElement('div')
    section.id = 'super-sidebar-non-static-section'
    for (const [text, href] of Object.entries(LINKS)) {
        const a = document.createElement('a')
        a.href = href
        a.textContent = text
        if (text == 'Deployments') a.classList.add('selected')
        section.appendChild(a)
    }
    nav.appendChild(section)
    document.body.replaceChildren(nav)
}

function selected() {
    return Array.from(document.querySelectorAll('a.selected')).map(a => a.textContent)
}

function click(text, init = {}) {
    const a = Array.from(document.querySelectorAll('a')).find(a => a.textContent == text)
    const event = new MouseEvent('click', {bubbles: true, cancelable: true, button: 0, ...init})
    a.dispatchEvent(event)
    return event
}

let router
const onNavigate = jest.fn()
beforeAll(async () => {
    window.history.replaceState({}, '', '/adam/dashboard/-/deployments')
    router = new VueRouter({
        mode: 'history',
        base: '/adam/dashboard',
        routes: [
            {name: 'home', path: '/', component: Page},
            {name: 'environments', path: '/-/environments', component: Page},
            {name: 'deployments', path: '/-/deployments', component: Page},
            {name: 'deployment', path: '/-/deployments/:environment/:name', component: Page},
            {path: '/:pathMatch(.*)*', component: Page},
        ],
    })
    syncSidebar(router, onNavigate)
    await router.push('/-/deployments')
})

beforeEach(() => { sidebar(); onNavigate.mockClear() })

test('a sidebar link to a dashboard page switches page in the app and moves the highlight', async () => {
    const event = click('Environments')
    expect(event.defaultPrevented).toBe(true)
    await new Promise(resolve => setTimeout(resolve))
    expect(router.currentRoute.name).toBe('environments')
    expect(selected()).toEqual(['Environments'])
    expect(onNavigate).toHaveBeenCalledTimes(1)
})

test('a link the dashboard has no page for loads from the server', () => {
    expect(click('Repository').defaultPrevented).toBe(false)
    expect(click('Settings').defaultPrevented).toBe(false)
    expect(onNavigate).not.toHaveBeenCalled()
})

test('a modified click is left to the browser, to open a tab', () => {
    expect(click('Dashboard', {metaKey: true}).defaultPrevented).toBe(false)
    expect(click('Dashboard', {ctrlKey: true}).defaultPrevented).toBe(false)
    expect(click('Dashboard', {button: 1}).defaultPrevented).toBe(false)
})

test('a detail page lights its section, not the dashboard above it', () => {
    markActiveSidebarLink('/adam/dashboard/-/deployments/gcp0/app')
    expect(selected()).toEqual(['Deployments'])
    markActiveSidebarLink('/adam/dashboard')
    expect(selected()).toEqual(['Dashboard'])
})
