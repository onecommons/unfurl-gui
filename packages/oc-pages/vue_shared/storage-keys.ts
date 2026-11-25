import type {Store} from '@gitlab/vuex-vue3'
import {USER_HOME_PROJECT} from './util'
import {normpath} from './lib/normalize'

declare global {
    interface Window {
        // the app's store, set by its entry for these developer tools
        $store?: Store<Record<string, unknown>>
        lsHiddenOptions: () => void
    }
}

export const INTERNAL_STORAGE_KEYS = {

}

export const HIDDEN_OPTION_KEYS: Record<string, string> = {
    encodedPasswordExportUrls: 'encoded-password-export-urls',
    unfurlServerUrl: 'unfurl-server-url',
    unfurlServerUrlDev: 'unfurl-server-url-dev',
    connectWithoutCopy: 'connect-without-copy',
    sendLatestCommit: 'always-send-latest-commit',
    uploadStateBreakpoint: 'upload-state-breakpoint',
    preserveImportedVuexState: 'preserveImportedVuexState',
    defaultSeverityLevel: 'defaultSeverityLevel',
    defaultNamespace: 'defaultNamespace',
    manualIncrementalDeploy: 'manualIncrementalDeploy',
    azureCloudProvider: 'azureCloudProvider',
    cloudmapRepo: 'cloudmapRepo',
}

export const CONFIGURABLE_HIDDEN_OPTIONS: {key: string, label: string, placeholder?: string}[] = [
    { key: 'unfurlServerUrl', label: 'Unfurl Server URL' },
    { key: 'encodedPasswordExportUrls', label: 'Encode Passwords in URL', placeholder: 'false' },
    { key: 'connectWithoutCopy', label: 'Connect External Without Copy', placeholder: 'false' },
    { key: 'sendLatestCommit', label: 'Latest Commit for UFSV URL', placeholder: 'false' },
    { key: 'uploadStateBreakpoint', label: 'Replace Vuex State at X', placeholder: 'loadDashboard' },
    { key: 'preserveImportedVuexState', label: "Load Vuex from file onreload", placeholder: 'false' },
    { key: 'defaultSeverityLevel', label: "Show Errors of at least X Severity", placeholder: 'minor, [major], critical' },
    { key: 'defaultNamespace', label: "Use namespace instead of username" },
    { key: 'manualIncrementalDeploy', label: 'Allow manual incremental deploy', placeholder: 'false' },
    { key: 'azureCloudProvider', label: 'Show Azure as a cloud provider', placeholder: 'false' },
    { key: 'cloudmapRepo', label: 'Use another cloudmap repo', placeholder: 'onecommons/cloudmap[#branch]' },
]

function isTruthyStorageValue(value: string | undefined) {
    try {
        return !!JSON.parse(value as string)
    } catch(e) {}

    return ['yes', 't', 'y', ''].includes(value as string)
}

export function setLocalStorageKey(_key: string, value: unknown) {
    let key = HIDDEN_OPTION_KEYS[_key] || _key

    // sessionStorage will override localStorage here
    delete sessionStorage[key]
    delete sessionStorage[`unfurl_gui:${key}`]
    delete localStorage[key]
    delete localStorage[`unfurl_gui:${key}`]

    if(!key.startsWith('unfurl_gui:')) {
        key = `unfurl_gui:${key}`
    }

    if(value !== undefined) {
        localStorage[key] = typeof value == 'string'? value: JSON.stringify(value)
    }
}

export function lookupKey(_key: string): string | undefined {
    const key = HIDDEN_OPTION_KEYS[_key] || _key
    if(!key.startsWith('unfurl_gui:')) {
        const lookupResult = lookupKey(`unfurl_gui:${key}`)
        if(lookupResult !== undefined) return lookupResult
    }

    if(sessionStorage.hasOwnProperty(key)) return sessionStorage[key]
    if(localStorage.hasOwnProperty(key)) return localStorage[key]
}

export function clearSettings() {
    Object.values(HIDDEN_OPTION_KEYS).forEach(k => setLocalStorageKey(k, undefined))
}

export function shouldEncodePasswordsInExportUrl() {
    return isTruthyStorageValue(lookupKey( HIDDEN_OPTION_KEYS.encodedPasswordExportUrls ))
}

export function shouldConnectWithoutCopy() {
    return isTruthyStorageValue(lookupKey( HIDDEN_OPTION_KEYS.connectWithoutCopy ))
}

export function unfurlServerUrlOverride(currentProject?: string) {
    return lookupKey( HIDDEN_OPTION_KEYS.unfurlServerUrl ) || unfurlServerUrlDev(currentProject)
}

export function unfurlServerUrlDev(currentProject?: string) {
    const setting = lookupKey( HIDDEN_OPTION_KEYS.unfurlServerUrlDev )
    if(setting) {
        let {project, url}: {project?: string, url: string} = JSON.parse(setting)
        if(!project || project != currentProject) return
        if(url.startsWith('localhost')) {
            url = `http://${url}`
        }
        try {
            return (new URL(url)).toString()
        } catch(e) {
            console.error(e)
        }
    }
}

export function alwaysSendLatestCommit() {
    return lookupKey( HIDDEN_OPTION_KEYS.sendLatestCommit )
}

export function defaultSeverityLevel() {
    return lookupKey( HIDDEN_OPTION_KEYS.defaultSeverityLevel ) || 'major'
}

export function cloudmapRepo() {
    return lookupKey( HIDDEN_OPTION_KEYS.cloudmapRepo ) || 'onecommons/cloudmap'
}

interface CloudmapSource {projectPath?: string, branch?: string, cloudmapPath?: string}

/**
 * The user's dashboard: "<namespace>/<dashboard>", from gon.home_project (which
 * only standalone sets), else the defaultNamespace option or the user's name
 * and "dashboard". '' without a namespace (nobody logged in; standalone's
 * single project), null where the page has no home project. The store's
 * getHomeProjectPath passes the dashboard it has switched to.
 */
export function homeProjectPath(
    namespace: string | null = window.gon?.home_project?.split('/')?.shift() || null,
    dashboard: string | null = window.gon?.home_project?.split('/')?.slice(1)?.join('/') || null,
): string | null {
    if(window.gon?.home_project === null) return null
    const owner = normpath(namespace || lookupKey( HIDDEN_OPTION_KEYS.defaultNamespace ) || window.gon?.current_username)
    if(!owner) return ''
    return normpath(`${owner}/${dashboard || USER_HOME_PROJECT}`) as string
}

// Where /cloudmap reads, anything absent left out of the request: the "Use another
// cloudmap repo" setting, "<project>[#<branch>]", if set; else what the standalone
// server puts in gon.cloudmap, null when it has no cloudmap; else, from GitLab, the
// dashboard the page acts on, which the server reads as the default cloudmaps plus
// what that dashboard submitted.
export function cloudmapSource(): CloudmapSource | null {
    const setting = lookupKey( HIDDEN_OPTION_KEYS.cloudmapRepo )
    let source: Record<keyof CloudmapSource, string | null | undefined>
    if(setting) {
        const [projectPath, branch] = setting.split('#')
        source = {projectPath, branch, cloudmapPath: null}
    } else if(window.gon?.cloudmap === false) {
        return null
    } else if(window.gon?.cloudmap) {
        const {auth_project, branch, file_path} = window.gon.cloudmap
        source = {projectPath: auth_project, branch, cloudmapPath: file_path}
    } else {
        // the URL's dashboard, the deployment's, or else the user's own; a page
        // without the store (/cloud) works the user's own out the same way
        const projectPath = window.$store ?
            window.$store.getters.getHomeProjectPath as string | null | undefined :
            homeProjectPath()
        source = {projectPath, branch: null, cloudmapPath: null}
    }
    return Object.fromEntries(Object.entries(source).filter(([, value]) => value)) as CloudmapSource
}

export function useImportedStateOnBreakpointOrElse<T>(breakpointName: string, cb: () => T): T | undefined {
    const newState = sessionStorage['unfurl-gui:state']
    if(newState && [lookupKey('uploadStateBreakpoint'), 'loadDashboard'].includes(breakpointName)) {
        window.$store!.replaceState({...window.$store!.state, ...JSON.parse(newState)})
        if(!lookupKey('preserveImportedVuexState')) delete sessionStorage['unfurl-gui:state']
    } else {return cb()}

}
export function hasMatchingStorage(re: RegExp) {
    return (
        Object.keys(localStorage).some(k => k.startsWith('unfurl_gui:') && re.test(k)) ||
        Object.keys(sessionStorage).some(k => k.startsWith('unfurl_gui:') && re.test(k))
    )
}

export function clearMatchingStorage(re: RegExp, visit?: (key: string) => void) {
    function _visit(k: string) { if(typeof visit == 'function') visit(k) }
    for(const storage of [localStorage, sessionStorage]) {
        Object.keys(storage).filter(k => k.startsWith('unfurl_gui:') && re.test(k)).forEach(k => {_visit(k); delete storage[k]})
    }
}

// Only the fork serves this, from public/-/oc/assets/ -- under the already
// reserved '-' because path_regex derives reserved words from the top-level
// names in public/, so a public/oc/ would burn 'oc' as a namespace.
export const XHR_JAIL_URL = '/-/oc/assets/crossorigin-xhr.html'
export const DEFAULT_UNFURL_SERVER_URL = window.gon.unfurl_server_url || '/services/unfurl-server'


// a developer console helper: printing is the point
window.lsHiddenOptions = function() {
    // eslint-disable-next-line no-console
    for(const opt of Object.values(HIDDEN_OPTION_KEYS)) console.log(opt)
}
