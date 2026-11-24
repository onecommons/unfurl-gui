import {DEFAULT_UNFURL_SERVER_URL, unfurlServerUrlOverride} from 'oc_vue_shared/storage-keys'

type Json = Record<string, any>

// the shapes unfurl's /cloudmap/graph returns (unfurl/server/schemas.py GraphJson)
export interface GraphRoot {url: string, kind: string, [key: string]: unknown}
export type RelationEntry = string | Json
export interface GraphNode {kind?: string, url?: string, rels?: Record<string, RelationEntry[]>, type_refs?: Json[], [key: string]: unknown}
export interface Graph {roots?: GraphRoot[], sections?: Record<string, Record<string, GraphNode> | undefined>}


function serverUrl(path: string, params: Record<string, string | undefined>) {
  const base = unfurlServerUrlOverride() || DEFAULT_UNFURL_SERVER_URL
  const search = new URLSearchParams()
  for(const [key, value] of Object.entries(params)) {
    if(value) search.set(key, value)
  }
  // standalone's base is '/', which would make a protocol-relative '//cloudmap/graph'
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
  const graph = await getJson(serverUrl('cloudmap/graph', {url}))
  if(graph.error) throw new Error(graph.error)
  return graph as Graph
}

/** How many records each section of the cloudmap holds, from one /cloudmap/facets. */
export async function fetchSectionCounts(): Promise<Record<string, number>> {
  const body = await getJson(serverUrl('cloudmap/facets', {group_by: '$kind'}))
  const groups = (body.groups || {}) as Record<string, {count?: number}>
  return Object.fromEntries(Object.entries(groups).map(([section, group]) => [section, group.count || 0]))
}
