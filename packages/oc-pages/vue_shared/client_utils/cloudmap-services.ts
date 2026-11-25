// Environment instances, as Connect lists them, for the Service records unfurl's
// analyzer writes for each deployed ensemble (_create_ensemble_instantiation_and_service
// in unfurl/cloudmap/analyzers.py), from a
// /cloudmap?kind=services&type=<type>&rels=instantiated_by response.

import _ from 'lodash'
import {splitGitUrl, typeRefNames} from './cloudmap-types'
import type {TypeRefs} from './cloudmap-types'

type TypeRefConstraint = {status?: string} | null

interface ServiceRecord {
    type?: string | Record<string, TypeRefConstraint>
    instantiated_by?: Record<string, unknown>
    metadata?: {description?: string}
}

interface InstantiationRecord {
    type?: Record<string, TypeRefConstraint>
    source?: string
    instantiated?: Record<string, unknown>
}

interface EnsembleArtifact {
    instantiates?: Record<string, TypeRefs>
    metadata?: {title?: string, description?: string}
}

export interface CloudmapServicesResponse {
    result?: {services?: Record<string, ServiceRecord>}
    followed?: {
        instantiations?: Record<string, InstantiationRecord>
        artifacts?: Record<string, EnsembleArtifact>
    }
    followed_truncated?: boolean
}

export interface CloudmapInstance {
    __typename: 'ResourceTemplate'
    name: string
    title: string
    description?: string
    type: string
    directives: string[]
    imported: string
    properties: {name: string, value: unknown}[]
    dependencies: []
    metadata: {extends: string[]}
    _sourceinfo?: {file: string, url: string, incomplete: true}
    // where the instance lives, for the import the server writes on connect
    _cloudmap: {service: string, ensemble: string, instance: string}
}

const UNDEPLOYED = ['failed', 'absent']

// cloudmap_defs.is_label: a key that isn't a url or a path
const isLabel = (key: string) => /^[\w.-]+$/.test(key)

// a typed-urls map is {url: refs} or {label: {url: refs}}
function typedUrls(map: Record<string, unknown> | undefined): [label: string, url: string][] {
    return Object.entries(map || {}).flatMap(([key, value]): [string, string][] => {
        if(isLabel(key) && value && typeof value == 'object') return Object.keys(value).map(url => [key, url])
        return [['', key]]
    })
}

function constraintOf(type: ServiceRecord['type'], name: string): TypeRefConstraint {
    return type && typeof type == 'object' ? type[name] : null
}

function repositoryPath(repoUrl: string) {
    return repoUrl.replace(/^[a-z+]+:\/\/[^/]*\//, '').replace(/\.git$/, '')
}

/**
 * Whether a service's key is somewhere to connect to: its deployment's url
 * output. A cloudmap analyzed before unfurl stopped recording one without it
 * keys the service by the ensemble's uri, the git url of its file.
 */
export function isServiceUrl(url: string) {
    return /^https?:\/\//i.test(url) && !url.includes('#')
}

function displayUrl(url: string) {
    try {
        const {host, pathname} = new URL(url)
        return host? `${host}${pathname}`.replace(/\/$/, ''): url
    } catch {
        return url
    }
}

export function cloudmapConnections(
    response: CloudmapServicesResponse | undefined,
    {requirementType, homeProjectPath}: {requirementType: string, homeProjectPath?: string},
): CloudmapInstance[] {
    const instantiations = response?.followed?.instantiations || {}
    const artifacts = response?.followed?.artifacts || {}
    const result: CloudmapInstance[] = []

    for(const [serviceUrl, service] of Object.entries(response?.result?.services || {})) {
        if(!isServiceUrl(serviceUrl)) continue
        const [typeName] = typeRefNames(service.type as TypeRefs)
        const ensembleUrl = typedUrls(service.instantiated_by)[0]?.[1]
        const instantiation = ensembleUrl && instantiations[ensembleUrl]
        // a server that ignores `rels` may have cut the walk before reaching it
        if(!typeName || !instantiation) continue

        const constraint = constraintOf(service.type, typeName)
        const [ensembleType] = typeRefNames(instantiation.type as TypeRefs)
        const status = constraint?.status || constraintOf(instantiation.type, ensembleType)?.status
        if(status && UNDEPLOYED.includes(status)) continue

        const {repoUrl, path} = splitGitUrl(ensembleUrl)
        // the home project's own deployments are already offered as its shared instances
        if(homeProjectPath && repositoryPath(repoUrl) == homeProjectPath) continue

        const artifact = artifacts[ensembleUrl]
        const node =
            typedUrls(instantiation.instantiated).find(([label, url]) => label && url == serviceUrl)?.[0] ||
            Object.entries(artifact?.instantiates || {})
                .find(([label, refs]) => isLabel(label) && typeRefNames(refs).includes(typeName))?.[0]
        if(!node) continue

        const folder = path.split('/').slice(-2, -1)[0] || node
        const instance: CloudmapInstance = {
            __typename: 'ResourceTemplate',
            name: `${folder}__${node}`,
            // a blueprint's deployments share its title; the live service's address tells them apart
            title: `${artifact?.metadata?.title || node} (${displayUrl(serviceUrl)})`,
            type: typeName,
            directives: ['select'],
            imported: `${folder}:${node}`,
            // an imported copy's values come from the instance it shadows
            properties: [],
            dependencies: [],
            metadata: {extends: _.uniq([typeName, requirementType])},
            _cloudmap: {service: serviceUrl, ensemble: ensembleUrl, instance: node},
        }
        const description = service.metadata?.description || artifact?.metadata?.description
        if(description) instance.description = description
        if(instantiation.source) {
            const source = splitGitUrl(instantiation.source)
            instance._sourceinfo = {file: source.path, url: source.repoUrl.replace('git://', 'https://'), incomplete: true}
        }
        result.push(instance)
    }
    return result
}
