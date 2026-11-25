import {getFromCloudmap} from 'oc_vue_shared/client_utils/unfurl-server'

type Json = Record<string, any>

// the shapes unfurl's /cloudmap/graph returns (unfurl/server/schemas.py GraphJson)
export interface GraphRoot {url: string, kind: string, [key: string]: unknown}
export type RelationEntry = string | Json
export interface GraphNode {kind?: string, url?: string, rels?: Record<string, RelationEntry[]>, type_refs?: Json[], [key: string]: unknown}
// `truncated`: the server's limit cut the walk (the rust server; python walks it all)
export interface Graph {roots?: GraphRoot[], sections?: Record<string, Record<string, GraphNode> | undefined>, truncated?: boolean}

// how far a card's walk goes: the record, what it names, and what those name.
// A reference past it comes back unlooked-up (`isUnloaded`); opening the
// record it names walks from there. The python server ignores it.
export const GRAPH_DEPTH = 2

/**
 * A reference the walk didn't look up -- past its depth or its limit: a url
 * with no kind and not marked missing, and no node for it.
 */
export function isUnloaded(entry: RelationEntry | undefined): boolean {
  return !!entry && typeof entry == 'object' && !!entry.url && !entry.kind && !entry.missing
}


// every request reads the cloudmap the chart does: its project, branch and
// file, with the user's credentials (getFromCloudmap)
async function cloudmapGet(endpoint: string, params: Record<string, string | undefined>): Promise<Json> {
  const query = Object.entries(params)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${encodeURIComponent(value!)}`)
  return ((await getFromCloudmap(endpoint, query)) || {}) as Json
}

/** The neighbourhood of one record: its node and every record a walk from it reaches. */
export async function fetchGraph(url: string): Promise<Graph> {
  const graph = await cloudmapGet('/cloudmap/graph', {url, depth: String(GRAPH_DEPTH)})
  if(graph.error) throw new Error(graph.error)
  return graph as Graph
}

/** How many records each section of the cloudmap holds, from one /cloudmap/facets. */
export async function fetchSectionCounts(): Promise<Record<string, number>> {
  const body = await cloudmapGet('/cloudmap/facets', {group_by: '$kind'})
  const groups = (body.groups || {}) as Record<string, {count?: number}>
  return Object.fromEntries(Object.entries(groups).map(([section, group]) => [section, group.count || 0]))
}

// /cloudmap's sections, the order search results list them in
export const SEARCH_SECTIONS = ['types', 'services', 'instantiations', 'artifacts', 'components', 'repositories']
export const SEARCH_PAGE_SIZE = 50
const SEARCH_SELECT = '$key,/metadata/title,/name'

export interface SearchHit {section: string, key: string, title?: string}
export interface SearchPage {hits: SearchHit[], nextPageToken?: string}

function hitsOf(result: Json | undefined): SearchHit[] {
  const hits: SearchHit[] = []
  for(const [section, records] of Object.entries(result || {})) {
    for(const [key, record] of Object.entries((records || {}) as Json)) {
      const title = record?.metadata?.title
      hits.push({section, key, ...(title && title != key ? {title} : {})})
    }
  }
  return hits
}

/**
 * Whether the server can search for `text`: it needs 3 letters or digits in
 * a row (git-sync's RecordQuery::text, unfurl's _search_text), and 400s otherwise.
 */
export function searchable(text: string) {
  return /[\p{L}\p{N}]{3}/u.test(text) && text.length <= 256 && !/[\n\0]/.test(text)
}

/** A page of the records with `text` in one of their string values, in every section. */
export async function searchRecords(text: string, pageToken?: string): Promise<SearchPage> {
  const body = await cloudmapGet('/cloudmap', {
    text,
    select: SEARCH_SELECT,
    limit: String(SEARCH_PAGE_SIZE),
    page_token: pageToken,
  })
  return {hits: hitsOf(body.result), nextPageToken: body.next_page_token}
}

/**
 * The records whose key is exactly `key`, in any section. text= doesn't search
 * keys, and key= is only honoured with a kind, so this asks each section.
 */
export async function findKey(key: string): Promise<SearchHit[]> {
  const pages = await Promise.all(SEARCH_SECTIONS.map(kind =>
    cloudmapGet('/cloudmap', {kind, key, select: SEARCH_SELECT})
      // a section without the key answers 404
      .catch((): Json => ({}))
  ))
  return pages.flatMap(page => hitsOf(page.result))
}

/** Whether `text` reads as a record's key -- a url or a qualified type name -- worth looking up exactly. */
export function looksLikeKey(text: string) {
  return /^[A-Za-z][A-Za-z0-9+.-]*:\S/.test(text) || /^\S+@\S+$/.test(text)
}
