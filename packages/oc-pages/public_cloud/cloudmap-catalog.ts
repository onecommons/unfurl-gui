// /cloud's catalog read from the cloudmap rather than a /types export: the type
// records the analyzer writes (unfurl/cloudmap/analyzers.py cloud_types_from_tosca),
// as the ResourceType shape formatted-data.js and the chart read.
import _ from 'lodash'
import {getCloudmap, getCloudmapFacets} from 'oc_vue_shared/client_utils/unfurl-server'
import {resourceTypeExtends} from 'oc_vue_shared/client_utils/cloudmap-types'

import type {components} from 'oc_vue_shared/client_utils/unfurl-server-api'

// generated from unfurl's openapi.json (yarn generate:unfurl-server-api)
type CloudmapType = components['schemas']['cloudmap_type']
export type ResourceType = components['schemas']['ExportResponse.ResourceType']

// mirrors TOSCA_METADATA_EXTENSION and IMPLEMENTATION_REQUIREMENTS_LABEL in unfurl
const TOSCA_METADATA = 'unfurl.tosca.metadata'
const PROVIDERS = 'implementation_requirements'

// what the chart and its tooltip read of a type
export const CATALOG_SELECT = [
    '/name', '/extends', '/source',
    '/metadata/title', '/metadata/description', '/metadata/thumbnail_url',
    '/metadata/topics', '/metadata/documentation_url',
    `/dependencies/${PROVIDERS}`, `/${TOSCA_METADATA}/implementations`, `/${TOSCA_METADATA}/deployable`,
].join(',')
const PAGE_SIZE = 200

// the repository a qualified type name's package is in: the app icon's link
function packageUrl(name: string) {
    const pkg = name.split('@')[1]?.split(':')[0]
    return pkg ? `https://${pkg}` : ''
}

export function cloudmapTypeToResourceType(key: string, record: CloudmapType): ResourceType {
    const name = record.name || key
    const metadata = record.metadata || {}
    const recorded = record[TOSCA_METADATA] as {implementations?: string[], deployable?: boolean} | undefined
    const type: ResourceType = {
        __typename: 'ResourceType',
        name,
        title: metadata.title || name.split('@')[0],
        extends: resourceTypeExtends(name, record.extends),
        implementations: recorded?.implementations || [],
        implementation_requirements: Object.keys(record.dependencies?.[PROVIDERS] || {}),
        metadata: {
            // the category's title is what the chart groups and labels by
            ...(metadata.topics?.length ? {category: metadata.topics[0]} : {}),
            // whether /cloud draws it (formatted-data.js); absent from a record
            // analyzed before it was recorded
            ...(typeof recorded?.deployable == 'boolean' ? {deployable: recorded.deployable} : {}),
            // the artifact defining it, recorded for a blueprint's root type:
            // its dependencies are the tooltip's components (fetchComponents)
            ...(record.source ? {source: record.source} : {}),
        },
        // the file a type is defined in isn't recorded; /cloud reads only the url
        _sourceinfo: {url: packageUrl(name), file: ''},
        // what a placeholder type carries until its definition is fetched
        inputsSchema: {},
        requirements: [],
    }
    if(metadata.description) type.description = metadata.description
    if(metadata.thumbnail_url) type.icon = metadata.thumbnail_url
    if(metadata.documentation_url) type.details_url = metadata.documentation_url
    return type
}

// every type, a page at a time: the chart keeps those with a category, and a
// tooltip's components (connection types, services) often have none
export async function fetchCatalogTypes(): Promise<Record<string, CloudmapType>> {
    const records: Record<string, CloudmapType> = {}
    let pageToken: string | undefined
    do {
        const query = [
            'kind=types',
            `select=${encodeURIComponent(CATALOG_SELECT)}`,
            `limit=${PAGE_SIZE}`,
        ]
        if(pageToken) query.push(`page_token=${encodeURIComponent(pageToken)}`)
        const response = await getCloudmap(query) as components['schemas']['CloudMapResult'] | undefined
        Object.assign(records, response?.result?.types || {})
        pageToken = response?.next_page_token
    } while(pageToken)
    return records
}

export interface Catalog {
    ResourceType: Record<string, ResourceType>
    Overview: {categories: Record<string, {title: string}>, documentation_url_template: string}
}

/** Every type in the cloudmap, as the catalog /cloud draws from. */
export async function getCatalog(): Promise<Catalog> {
    const records = await fetchCatalogTypes()
    const ResourceType = _.mapValues(records, (record, key) => cloudmapTypeToResourceType(key, record))
    const titles = _.uniq(Object.values(ResourceType).map(t => t.metadata?.category).filter((c): c is string => typeof c == 'string'))
    return {
        ResourceType,
        // keyed by title, which is what a type's category holds here
        Overview: {categories: Object.fromEntries(titles.map(title => [title, {title}])), documentation_url_template: ''},
    }
}

// how many bubbles a circle (a category and a cloud) shows before "+K more"
export const BUBBLES_PER_CIRCLE = 12
// the cloud a type with no provider is drawn under: "Self-Hosted"
export const SELF_HOSTED = 'unassociated'

type TypesPage = {result?: {types?: Record<string, CloudmapType>}, next_page_token?: string}
type FacetsResult = components['schemas']['FacetsResult']

// what /cloud draws: deployable types with a category
const DEPLOYABLE = [
    'kind=types',
    'exists=/metadata/topics',
    `filter=${encodeURIComponent(`/${TOSCA_METADATA}/deployable=true`)}`,
]
// /cloudmap/facets' key for the records with no value at a path
const MISSING = '$missing'

// what a type is drawn under: its category, and its first provider
function circleOf(type: ResourceType) {
    return {
        category: type.metadata?.category as string,
        cloud: type.implementation_requirements?.[0] || SELF_HOSTED,
    }
}

function circleKey(category: string, cloud: string) {
    return `${category}\n${cloud}`
}

const circlePromises: Record<string, Promise<ResourceType[]>> = {}

/** Every type of a circle, for the list its "+K more" bubble opens. */
export function fetchCircleTypes(category: string, cloud: string): Promise<ResourceType[]> {
    // one category's types, then the circle's own: "no provider" (Self-Hosted)
    // is an absent or empty map, which no single filter selects
    return circlePromises[circleKey(category, cloud)] ||= (async () => {
        const types: ResourceType[] = []
        let pageToken: string | undefined
        do {
            const query = [
                ...DEPLOYABLE,
                `filter=${encodeURIComponent(`/metadata/topics=${JSON.stringify(category)}`)}`,
                `select=${encodeURIComponent(CATALOG_SELECT)}`,
                `limit=${PAGE_SIZE}`,
            ]
            if(pageToken) query.push(`page_token=${encodeURIComponent(pageToken)}`)
            const page = await getCloudmap(query) as TypesPage | undefined
            for(const [key, record] of Object.entries(page?.result?.types || {})) {
                const type = cloudmapTypeToResourceType(key, record)
                const circle = circleOf(type)
                if(circle.category == category && circle.cloud == cloud) types.push(type)
            }
            pageToken = page?.next_page_token
        } while(pageToken)
        return types
    })().catch(e => {
        delete circlePromises[circleKey(category, cloud)]
        throw e
    })
}

export interface CircleOverflow {category: string, cloud: string, count: number}

/**
 * /cloud's catalog in one request: per category, how many deployable types
 * each provider has, and the first `perCircle` of them; the rest are counted
 * ("+K more"). Null when there are none -- a cloudmap analyzed before they
 * were recorded.
 */
export async function getCappedCatalog(perCircle = BUBBLES_PER_CIRCLE): Promise<(Catalog & {more: CircleOverflow[]}) | null> {
    const response = await getCloudmapFacets([
        ...DEPLOYABLE,
        'group_by=/metadata/topics',
        `facet=/dependencies/${PROVIDERS}`,
        `sample=${perCircle}`,
        `select=${encodeURIComponent(CATALOG_SELECT)}`,
        'missing=true',
    ]) as FacetsResult | undefined
    const ResourceType: Record<string, ResourceType> = {}
    const more: CircleOverflow[] = []
    const titles: string[] = []
    for(const [category, group] of Object.entries(response?.groups || {})) {
        if(category == MISSING) continue
        titles.push(category)
        const samples = group.samples?.[0] || {}
        for(const [value, count] of Object.entries(group.facets?.[0] || {})) {
            const cloud = value == MISSING ? SELF_HOSTED : value
            const sample = Object.entries(samples[value]?.types || {})
            for(const [key, record] of sample) {
                const type = cloudmapTypeToResourceType(key, record as CloudmapType)
                // a type with several categories or providers is counted under
                // each; the chart draws it under its first
                const circle = circleOf(type)
                if(circle.category == category && circle.cloud == cloud) ResourceType[type.name] = type
            }
            if(count > sample.length) more.push({category, cloud, count: count - sample.length})
        }
    }
    if(!Object.keys(ResourceType).length) return null
    return {
        ResourceType,
        Overview: {categories: Object.fromEntries(titles.map(title => [title, {title}])), documentation_url_template: ''},
        more,
    }
}

// a typeRef key is a type name; a url (it has a scheme) is a nested map's key
function typeNames(refs: unknown): string[] {
    if(!refs || typeof refs != 'object') return []
    return Object.keys(refs).filter(key => !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(key) && key != 'metadata')
}

// select projects the followed records too: the artifact needs all its
// dependencies, a dependency type what a component shows
const COMPONENTS_SELECT = '/name,/extends,/metadata/title,/metadata/thumbnail_url,/dependencies'

const componentPromises: Record<string, Promise<ResourceType[]>> = {}

// A blueprint lists the clouds its deployment blueprints target among its
// dependencies, as connection types. They aren't components: the chart
// already shows them as where the bubble sits.
function isProvider(name: string, record?: CloudmapType) {
    if(record?.extends) return resourceTypeExtends(name, record.extends).some(ancestor => ancestor.startsWith('tosca.relationships.'))
    return name.includes('ConnectsTo')
}

/**
 * A blueprint type's components, what its tooltip lists: the dependencies of
 * the artifact defining it (its `source`), in one walk from the type. A
 * dependency type the cloudmap has no record of is listed by name.
 */
export function fetchComponents(type: ResourceType): Promise<ResourceType[]> {
    if(!type.metadata?.source) return Promise.resolve([])
    componentPromises[type.name] ||= (async () => {
        const response = await getCloudmap([
            'kind=types',
            `key=${encodeURIComponent(type.name)}`,
            'follow=50',
            `rels=${encodeURIComponent('source/dependencies')}`,
            `select=${encodeURIComponent(COMPONENTS_SELECT)}`,
        ]) as {followed?: {artifacts?: Record<string, {dependencies?: Record<string, unknown>}>, types?: Record<string, CloudmapType>}} | undefined
        const artifact = response?.followed?.artifacts?.[type.metadata!.source as string]
        const names = _.uniq(Object.values(artifact?.dependencies || {}).flatMap(typeNames))
        const records = response?.followed?.types || {}
        return names.filter(name => !isProvider(name, records[name])).map(name => records[name]
            ? cloudmapTypeToResourceType(name, records[name])
            : cloudmapTypeToResourceType(name, {name, kind: 'component'}))
    })().catch(e => {
        delete componentPromises[type.name]
        throw e
    })
    return componentPromises[type.name]
}

// what a row of a type's records shows
const RECORDS_SELECT = '$key,/metadata/title,/metadata/description,/type'
const RECORDS_PAGE_SIZE = 50

export interface TypeRecord {
    section: string
    key: string
    title?: string
    description?: string
}

/**
 * A page of the records whose type is `typeName` or one of its subtypes, in
 * every section -- a type's services, the instantiations and artifacts typed
 * with it: what /cloud's lower pane lists for a selected type.
 */
export async function fetchTypeRecords(typeName: string, pageToken?: string) {
    const query = [
        `type=${encodeURIComponent(typeName)}`,
        `select=${encodeURIComponent(RECORDS_SELECT)}`,
        `limit=${RECORDS_PAGE_SIZE}`,
    ]
    if(pageToken) query.push(`page_token=${encodeURIComponent(pageToken)}`)
    const page = await getCloudmap(query) as {
        result?: Record<string, Record<string, {$key?: string, metadata?: {title?: string, description?: string}}>>,
        next_page_token?: string,
    } | undefined
    const records: TypeRecord[] = []
    for(const [section, entries] of Object.entries(page?.result || {})) {
        for(const [key, record] of Object.entries(entries || {})) {
            records.push({section, key, title: record.metadata?.title, description: record.metadata?.description})
        }
    }
    return {records, nextPageToken: page?.next_page_token}
}

/** The type's own record, which /cloud's lower pane lists first. */
export async function fetchTypeRecord(typeName: string): Promise<TypeRecord | undefined> {
    const page = await getCloudmap([
        'kind=types',
        `key=${encodeURIComponent(typeName)}`,
        `select=${encodeURIComponent(RECORDS_SELECT)}`,
    ]) as {result?: {types?: Record<string, {metadata?: {title?: string, description?: string}}>}} | undefined
    const record = page?.result?.types?.[typeName]
    if(!record) return undefined
    return {section: 'types', key: typeName, title: record.metadata?.title, description: record.metadata?.description}
}
