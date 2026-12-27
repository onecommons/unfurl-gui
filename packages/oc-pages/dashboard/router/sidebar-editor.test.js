import VueRouter from 'vue-router'
import {syncSidebar} from './sidebar-navigation'

const Page = {render: () => null}
const LINKS = ['/adam/dashboard/-/environments', '/adam/dashboard/-/deployments', '/org/bp/-/overview/my-app']

const link = path => document.querySelector(`a[href="${path}"]`)
const selected = () => Array.from(document.querySelectorAll('a.selected')).map(a => a.pathname)

function click(path) {
    const event = new MouseEvent('click', {bubbles: true, cancelable: true, button: 0})
    link(path).dispatchEvent(event)
    return event
}

it("follows the dashboard's links when the router also holds the editor, and leaves the blueprint's to the server", async () => {
    window.history.replaceState({}, '', '/adam/dashboard')
    const router = new VueRouter({
        mode: 'history',
        base: '/',
        routes: [
            {name: 'home', path: '/adam/dashboard', component: Page},
            {name: 'environments', path: '/adam/dashboard/-/environments', component: Page},
            {name: 'deployments', path: '/adam/dashboard/-/deployments', component: Page},
            {name: 'editor', path: '/:project+/-/overview/:slug', component: Page},
        ],
    })
    router.dashboardBase = '/adam/dashboard'
    document.body.innerHTML = `<div id="super-sidebar-non-static-section">${LINKS.map(href => `<a href="${href}"></a>`).join('')}</div>`
    syncSidebar(router)

    await router.push('/adam/dashboard/-/deployments')
    expect(selected()).toEqual(['/adam/dashboard/-/deployments'])

    // the editor has no link in the dashboard's sidebar
    await router.push('/org/bp/-/overview/my-app')
    expect(selected()).toEqual(['/adam/dashboard/-/deployments'])

    expect(click('/org/bp/-/overview/my-app').defaultPrevented).toBe(false)
    expect(click('/adam/dashboard/-/environments').defaultPrevented).toBe(true)
    await new Promise(resolve => setTimeout(resolve))
    expect(router.currentRoute.name).toBe('environments')
    expect(selected()).toEqual(['/adam/dashboard/-/environments'])
})
