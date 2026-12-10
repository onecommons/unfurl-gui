// The project overview's "Open Cloud Deployments": the ensembles in the
// server's public cloudmaps deployed from a blueprint, each with the project
// it's in and the cloud it runs in -- what the analyzer records for a deployed
// ensemble (unfurl/cloudmap/analyzers.py _create_ensemble_instantiation_and_service).
import {getCloudmap} from 'oc_vue_shared/client_utils/unfurl-server'
import {splitGitUrl} from 'oc_vue_shared/client_utils/cloudmap-types'
import {isServiceUrl} from 'oc_vue_shared/client_utils/cloudmap-services'

type TypeRefs = Record<string, {status?: string} | null>

interface InstantiationsResponse {
    result?: {instantiations?: Record<string, {type?: TypeRefs, inputs?: Record<string, unknown>, instantiated?: Record<string, unknown>}>}
    // the services they instantiated, reached by the `instantiated` walk
    followed?: {services?: Record<string, unknown>}
}

export interface OpenCloudDeployment {
    // the provider's connection type; '' when self-hosted
    cloud: string
    testbed: {name: string, url: string}
    deployment: {name: string, url: string}
    // the service it runs, where it's reached; not every deployment has one
    publicUrl: string
}

// mirrors EntitySchema.Ensemble and IMPLEMENTATION_REQUIREMENTS_LABEL in unfurl
const ENSEMBLE = 'cloudmap.artifacts.unfurl.Ensemble'
const PROVIDERS = 'implementation_requirements'
const UNDEPLOYED = ['failed', 'absent']
// caps the services the walk returns: one per deployment, so far past any
// blueprint's count
const FOLLOW = 1000

// a typed-urls map's urls: {url: refs}, or {label: {url: refs}}
function typedUrls(map: Record<string, unknown> | undefined): string[] {
    return Object.entries(map || {}).flatMap(([key, value]) =>
        value && typeof value == 'object' && !/^[a-z][a-z0-9+.-]*:/i.test(key) ? Object.keys(value) : [key])
}

// a project's page on the server that hosts it: the page's own origin when
// that's the repository's host (http and a port on gdk), else https
function projectUrl(repoUrl: string, origin: string) {
    const match = repoUrl.match(/^[a-z+]+:\/\/([^/]+)\/(.+?)(\.git)?$/)
    if(!match) return null
    const [, host, path] = match
    const base = new URL(origin).hostname == host.split(':')[0] ? origin : `https://${host}`
    return {path, url: `${base}/${path}`}
}

/**
 * The deployments a /cloudmap?kind=instantiations answer lists: each ensemble's
 * key names its project and, as the GUI writes it, its environment and
 * deployment (`environments/<environment>/.../<deployment>/ensemble.yaml`).
 */
export function openCloudDeployments(response: InstantiationsResponse | undefined, origin = window.location.origin): OpenCloudDeployment[] {
    const services = response?.followed?.services || {}
    const deployments: OpenCloudDeployment[] = []
    for(const [ensembleUrl, instantiation] of Object.entries(response?.result?.instantiations || {})) {
        const status = instantiation.type?.[ENSEMBLE]?.status
        if(status && UNDEPLOYED.includes(status)) continue

        const {repoUrl, path} = splitGitUrl(ensembleUrl)
        const segments = path.split('/')
        const environment = segments[0] == 'environments' ? segments[1] : undefined
        const name = segments[segments.length - 2]
        const project = projectUrl(repoUrl, origin)
        if(!environment || !name || !project) continue

        const providers = instantiation.inputs?.[PROVIDERS]
        deployments.push({
            cloud: Object.keys(providers && typeof providers == 'object' ? providers : {})[0] || '',
            testbed: {name: project.path, url: project.url},
            deployment: {name, url: `${project.url}/-/deployments/${environment}/${name}`},
            publicUrl: typedUrls(instantiation.instantiated).find(url => url in services && isServiceUrl(url)) || '',
        })
    }
    return deployments
}

/**
 * The public deployments of a blueprint, whose primary type is `primaryType`:
 * the ensembles whose `source` is that type's, the blueprint they were
 * deployed from. The user's own are under Your Deployments.
 */
export async function fetchOpenCloudDeployments(primaryType: string): Promise<OpenCloudDeployment[]> {
    let typeRecord: {result?: {types?: Record<string, {source?: string}>}} | undefined
    try {
        typeRecord = await getCloudmap([
            'kind=types',
            `key=${encodeURIComponent(primaryType)}`,
            `select=${encodeURIComponent('/source')}`,
        ], {publicView: true}) as typeof typeRecord
    } catch(e) {
        // a blueprint the cloudmap hasn't analyzed: its key isn't there, so nothing was deployed from it
        if((e as {response?: {status?: number}})?.response?.status == 404) return []
        throw e
    }
    const source = typeRecord?.result?.types?.[primaryType]?.source
    if(!source) return []

    const response = await getCloudmap([
        'kind=instantiations',
        `type=${encodeURIComponent(ENSEMBLE)}`,
        // quoted: a source url can hold characters the filter syntax reads
        `filter=${encodeURIComponent(`/source=${JSON.stringify(source)}`)}`,
        // and the services they run, for their public urls
        `follow=${FOLLOW}`,
        'rels=instantiated',
        `select=${encodeURIComponent('/type,/inputs,/instantiated')}`,
    ], {publicView: true}) as InstantiationsResponse | undefined
    return openCloudDeployments(response)
}
