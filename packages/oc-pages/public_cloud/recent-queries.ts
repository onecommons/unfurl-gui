// The searches run lately, newest first, as the pane's hashes that run them:
// #search=<text> or #query?<parameters>. Kept in this browser's localStorage:
// a convenience, so a private window or blocked storage just has none.
import {searchLocation} from './pane-history'

const KEY = 'uc-cloud-recent-queries'
export const MAX_RECENT = 5

export function recentQueries(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(value) ? value.filter(item => typeof item == 'string' && item.startsWith('#')).slice(0, MAX_RECENT) : []
  } catch(e) {
    return []
  }
}

function save(queries: string[]) {
  try {
    if(queries.length) localStorage.setItem(KEY, JSON.stringify(queries))
    else localStorage.removeItem(KEY)
  } catch(e) {
    // storage full or blocked: the list lasts as long as the page
  }
}

/** Put the search `hash` names first, once; returns the list. */
export function rememberQuery(hash: string): string[] {
  const queries = [hash, ...recentQueries().filter(item => item != hash)].slice(0, MAX_RECENT)
  save(queries)
  return queries
}

// a recent search's label, in characters (it's shown in a monospace font)
export const MAX_LABEL = 44

/** `text` cut to `max` characters by an ellipsis in its middle: a query's start and end tell it apart. */
export function middleEllipsis(text: string, max = MAX_LABEL): string {
  const chars = [...text]
  if(chars.length <= max) return text
  const head = Math.ceil((max - 1) / 2)
  const tail = max - 1 - head
  return `${chars.slice(0, head).join('')}…${chars.slice(chars.length - tail).join('')}`
}

/** How a recent search reads: a text search's text in quotes, an advanced search's parameters. */
export function recentLabel(hash: string): string {
  if(hash.startsWith('#query?')) return hash.slice('#query?'.length)
  return `“${searchLocation(hash)}”`
}

export function clearRecentQueries(): string[] {
  save([])
  return []
}
