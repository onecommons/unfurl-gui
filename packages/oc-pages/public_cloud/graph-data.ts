import {cloudmapUrl, getFromCloudmap} from 'oc_vue_shared/client_utils/unfurl-server'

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
 * The records at `key`, in every section: key= without kind= looks in all of
 * them (the rust server also through the key's aliases). text= finds them too,
 * but a page at a time, so this puts the exact match first.
 */
export async function findKey(key: string): Promise<SearchHit[]> {
  const body = await cloudmapGet('/cloudmap', {key, select: SEARCH_SELECT})
  return hitsOf(body.result)
}

/** Whether `text` reads as a record's key -- a url or a qualified type name -- worth looking up exactly. */
export function looksLikeKey(text: string) {
  return /^[A-Za-z][A-Za-z0-9+.-]*:\S/.test(text) || /^\S+@\S+$/.test(text)
}

// the /cloudmap section each record kind /cloudmap/graph names is in
const SECTION_OF_KIND: Record<string, string> = {
  Repository: 'repositories',
  Artifact: 'artifacts',
  Component: 'components',
  Instantiation: 'instantiations',
  Service: 'services',
  Type: 'types',
}

/**
 * The record itself: /cloudmap/graph gives a record's relationships, not its
 * fields (its type, metadata, status...), so a card that shows them reads it.
 */
export async function fetchRecord(kind: string, key: string): Promise<Json | undefined> {
  const section = SECTION_OF_KIND[kind]
  if(!section) return undefined
  const body = await cloudmapGet('/cloudmap', {kind: section, key})
  return body.result?.[section]?.[key]
}

/** A page of one section's records, for the overview's counts to list. */
export async function listSection(section: string, pageToken?: string): Promise<SearchPage> {
  const body = await cloudmapGet('/cloudmap', {
    kind: section,
    select: SEARCH_SELECT,
    limit: String(SEARCH_PAGE_SIZE),
    page_token: pageToken,
  })
  return {hits: hitsOf(body.result), nextPageToken: body.next_page_token}
}

/** A page of the records an advanced search's parameters (cloudmap-query.ts) select. */
export async function queryRecords(params: [string, string][], pageToken?: string): Promise<SearchPage> {
  const query = [
    ...params.map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`),
    `select=${encodeURIComponent(SEARCH_SELECT)}`,
    `limit=${SEARCH_PAGE_SIZE}`,
    ...(pageToken ? [`page_token=${encodeURIComponent(pageToken)}`] : []),
  ]
  const body = ((await getFromCloudmap('/cloudmap', query)) || {}) as Json
  return {hits: hitsOf(body.result), nextPageToken: body.next_page_token}
}

/** Where a person can open an advanced search's records themselves, all their fields included. */
export function queryUrl(params: [string, string][]): string | null {
  return cloudmapUrl('/cloudmap', params.map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`))
}

export interface TypeSuggestion {name: string, title: string}
const SUGGEST_SELECT = '$key,/metadata/title'

// the text search's pages read for suggestions, at most, and their size
const SUGGEST_PAGES = 3
const SUGGEST_PAGE_SIZE = 100

/**
 * Types whose name or title holds `text`, for the type box's suggestions:
 * names starting with it first, then the rest.
 *
 * The server's text search also matches the rest of a record -- its
 * metadata.discovery's keys name the analyzers, so "cloudmap" finds nearly
 * every type -- so only name and title matches are kept, reading a few pages
 * for them. A name prefix (filter=/name^=, case-sensitive) is asked for
 * alongside: the text search lists by key, uppercase names first, and its
 * pages can run out before it reaches e.g. cloudmap.*.
 */
export async function suggestTypes(text: string, limit = 10): Promise<TypeSuggestion[]> {
  if(!searchable(text)) return []
  const wanted = text.toLowerCase()
  const toSuggestion = (hit: SearchHit) => ({name: hit.key, title: hit.title || ''})
  const named = (type: TypeSuggestion) => type.name.toLowerCase().includes(wanted) || type.title.toLowerCase().includes(wanted)

  const prefixed = cloudmapGet('/cloudmap', {kind: 'types', filter: `/name^=${JSON.stringify(text)}`, select: SUGGEST_SELECT, limit: String(limit)})
    .then(body => hitsOf(body.result).map(toSuggestion))
  const searched = (async () => {
    const found: TypeSuggestion[] = []
    let pageToken: string | undefined
    for(let page = 0; page < SUGGEST_PAGES && found.length < limit; page++) {
      const body = await cloudmapGet('/cloudmap', {kind: 'types', text, select: SUGGEST_SELECT, limit: String(SUGGEST_PAGE_SIZE), page_token: pageToken})
      found.push(...hitsOf(body.result).map(toSuggestion).filter(named))
      pageToken = body.next_page_token
      if(!pageToken) break
    }
    return found
  })()

  const seen = new Set<string>()
  return [...await prefixed, ...await searched]
    .filter(type => !seen.has(type.name) && !!seen.add(type.name))
    .slice(0, limit)
}
