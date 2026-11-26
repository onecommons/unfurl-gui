import {paramsString, parseParamsString} from './cloudmap-query'
// /cloud's lower pane is addressed by the url's hash, so the browser's Back and
// the pane's agree. Each history entry records how many pane steps precede it:
// the pane's own Back shows only when there is one of its steps to go back to.

const DEPTH = 'cloudPaneDepth'
let lastDepth = -1

/** Record the current entry's depth: the one it has, or one past the last seen. */
export function stampHistory(): number {
  const state = window.history.state
  if(typeof state?.[DEPTH] == 'number') {
    lastDepth = state[DEPTH]
  } else {
    lastDepth++
    window.history.replaceState({...(state || {}), [DEPTH]: lastDepth}, '')
  }
  return lastDepth
}

/** How many pane steps precede the current one. */
export function paneDepth(): number {
  const depth = window.history.state?.[DEPTH]
  return typeof depth == 'number' ? depth : 0
}

function decodeHashValue(value: string) {
  try {
    return decodeURIComponent(value)
  } catch(e) {
    // a hand-edited hash can hold malformed escapes -- take it literally rather than throw
    return value
  }
}

function hashValue(name: string, hash: string) {
  const match = hash.match(new RegExp(`(?:^#?|&)${name}=([^&]*)`))
  return match ? decodeHashValue(match[1]) : ''
}

/**
 * The record the hash names: #graph=<key>, and &kind=<Kind> when the key is
 * several records' (a type's name can also read as its repository's url).
 */
export function graphLocation(hash = window.location.hash): {url: string, kind: string} {
  return {url: hashValue('graph', hash), kind: hashValue('kind', hash)}
}

export function graphHash(url: string, kind = '') {
  return `#graph=${encodeURIComponent(url)}${kind ? `&kind=${encodeURIComponent(kind)}` : ''}`
}

/** The search the hash holds: #search=<text>. */
export function searchLocation(hash = window.location.hash): string {
  return hashValue('search', hash)
}

export function searchHash(text: string) {
  return `#search=${encodeURIComponent(text)}`
}

/** The section the hash lists: #section=<name>, e.g. artifacts. */
export function sectionLocation(hash = window.location.hash): string {
  return hashValue('section', hash)
}

export function sectionHash(section: string) {
  return `#section=${encodeURIComponent(section)}`
}

/**
 * The advanced search the hash holds, #query?<its /cloudmap parameters>, as
 * paramsString spells them (the browser escapes more of a hash than it does).
 */
export function queryLocation(hash = window.location.hash): string {
  return hash.startsWith('#query?') ? paramsString(parseParamsString(hash.slice('#query?'.length))) : ''
}

export function queryHash(params: string) {
  return `#query?${params}`
}
