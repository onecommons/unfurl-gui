import {DEFAULT_UNFURL_SERVER_URL, unfurlServerUrlOverride} from 'oc_vue_shared/storage-keys'

type Json = Record<string, any>

// the shapes unfurl's /graph returns (unfurl/server/schemas.py GraphJson)
export interface GraphRoot {url: string, kind: string, [key: string]: unknown}
export type RelationEntry = string | Json
export interface GraphNode {kind?: string, url?: string, rels?: Record<string, RelationEntry[]>, type_refs?: Json[], [key: string]: unknown}
export interface Graph {roots?: GraphRoot[], sections?: Record<string, Record<string, GraphNode> | undefined>}

export interface InstantiationPage {keys: string[], nextPageToken?: string}

export const INSTANTIATIONS_PAGE_SIZE = 50

function serverUrl(path: string, params: Record<string, string | undefined>) {
  const base = unfurlServerUrlOverride() || DEFAULT_UNFURL_SERVER_URL
  const search = new URLSearchParams()
  for(const [key, value] of Object.entries(params)) {
    if(value) search.set(key, value)
  }
  // standalone's base is '/', which would make a protocol-relative '//graph'
  return `${base}/${path}?${search}`.replace(/^\/+/, '/')
}

async function getJson(url: string): Promise<Json> {
  const response = await fetch(url)
  let body: Json | undefined
  try {
    body = await response.json()
  } catch(e) {
    // a proxy error page or an empty body: report the status rather than the parse failure
  }
  if(!response.ok) {
    throw new Error(body?.message || body?.error || `${response.status} ${response.statusText}`)
  }
  return body || {}
}

/** The neighbourhood of one record: its node and every record a walk from it reaches. */
export async function fetchGraph(url: string): Promise<Graph> {
  const graph = await getJson(serverUrl('graph', {url}))
  if(graph.error) throw new Error(graph.error)
  return graph as Graph
}

/**
 * A page of instantiation keys, for the inspector's overview. /graph with no url would
 * walk and return the whole cloudmap, so this asks /cloudmap for just the keys of one
 * section, a page at a time.
 */
export async function fetchInstantiations(pageToken?: string): Promise<InstantiationPage> {
  const body = await getJson(serverUrl('cloudmap', {
    kind: 'instantiations',
    select: '$key',
    limit: String(INSTANTIATIONS_PAGE_SIZE),
    page_token: pageToken,
  }))
  return {
    keys: Object.keys(body.result?.instantiations || {}),
    nextPageToken: body.next_page_token,
  }
}
