// /cloud's catalog read from the cloudmap rather than a /types export: the type
// records the analyzer writes (unfurl/cloudmap/analyzers.py cloud_types_from_tosca),
// as the ResourceType shape formatted-data.js and the chart read.
import _ from 'lodash'
import {fetchCloudmapTypes, getCloudmap} from 'oc_vue_shared/client_utils/unfurl-server'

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
    `/dependencies/${PROVIDERS}`, `/${TOSCA_METADATA}/implementations`, `/${TOSCA_METADATA}/operations`,
].join(',')
const PAGE_SIZE = 200

// the repository a qualified type name's package is in: the app icon's link
function packageUrl(name: string) {
    const pkg = name.split('@')[1]?.split(':')[0]
    return pkg ? `https://${pkg}` : ''
}

export function cloudmapTypeToResourceType(key: string, record: CloudmapType, components?: string[]): ResourceType {
    const name = record.name || key
    const metadata = record.metadata || {}
    const recorded = record[TOSCA_METADATA] as {implementations?: string[], operations?: string[]} | undefined
    const type: ResourceType = {
        __typename: 'ResourceType',
        name,
        title: metadata.title || name.split('@')[0],
        extends: record.extends || [name],
        implementations: recorded?.implementations || [],
        implementation_requirements: Object.keys(record.dependencies?.[PROVIDERS] || {}),
        metadata: {
            // the category's title is what the chart groups and labels by
            ...(metadata.topics?.length ? {category: metadata.topics[0]} : {}),
            // what formatted-data's isGenericApplication reads; absent from a
            // record analyzed before operations were recorded
            ...(recorded?.operations ? {operations: recorded.operations} : {}),
            // only a blueprint's root type names the artifact defining it
            blueprint: !!record.source,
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
    if(components?.length) type.metadata = {...type.metadata, components}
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

/**
 * The catalog /cloud draws. A blueprint's components are its artifact's
 * dependencies, which the blueprint placeholders (fetchCloudmapTypes) carry.
 */
export async function getCatalog(): Promise<Catalog> {
    const [records, blueprints] = await Promise.all([fetchCatalogTypes(), fetchCloudmapTypes()])
    const ResourceType = _.mapValues(records, (record, key) =>
        cloudmapTypeToResourceType(key, record, blueprints[key]?.metadata?.components)
    )
    const titles = _.uniq(Object.values(ResourceType).map(t => t.metadata?.category).filter((c): c is string => typeof c == 'string'))
    return {
        ResourceType,
        // keyed by title, which is what a type's category holds here
        Overview: {categories: Object.fromEntries(titles.map(title => [title, {title}])), documentation_url_template: ''},
    }
}
