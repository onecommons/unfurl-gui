const median = numbers => {
  const sorted = [...numbers].sort((a, b) => a - b)
  return sorted[Math.floor((sorted.length - 1) / 2)]
}

export function label({method, url, operation}) {
  const {pathname, searchParams} = new URL(url)
  const detail = ['format', 'file', 'auth_project'].map(name => searchParams.get(name)).filter(Boolean)
  return [method == 'GET' ? '' : method, decodeURIComponent(pathname), operation, detail.length ? `(${detail.join(', ')})` : '']
    .filter(Boolean).join(' ')
}

/**
 * What "ready" waited for, latest first: the request that ended last before it,
 * then the one that ended last before that one started, back to the document.
 * Inferred from times, so a request that merely ended just before counts too.
 */
export function chain({requests, readyAt}) {
  const links = []
  let before = readyAt
  for(;;) {
    const previous = requests
      .filter(({end, start}) => end !== null && end <= before && start < before && !links.some(link => link.start == start && link.end == end))
      .sort((a, b) => b.end - a.end)[0]
    if(!previous) return links
    links.push({...previous, gap: before - previous.end})
    before = previous.start
  }
}

/** Requests grouped so that each group starts after something in the one before ended. */
export function waves({requests, readyAt}) {
  const groups = []
  let earliestEnd = -1
  for(const request of requests.filter(({start}) => start <= readyAt).sort((a, b) => a.start - b.start)) {
    if(!groups.length || request.start >= earliestEnd) {
      groups.push([])
      earliestEnd = Infinity
    }
    groups.at(-1).push(request)
    earliestEnd = Math.min(earliestEnd, request.end ?? Infinity)
  }
  return groups
}

export function summarize(loads) {
  const lines = []
  for(const group of Object.values(Object.groupBy(loads, ({page, state}) => `${page} ${state}`))) {
    const valid = group.filter(({readyAt, requests}) => readyAt !== null && !requests.some(({status}) => status == 429))
    lines.push(`\n## ${group[0].page}, ${group[0].state} browser: ${valid.length} of ${group.length} loads usable`)
    if(!valid.length) continue
    const ready = valid.map(({readyAt}) => readyAt)
    const load = valid.find(({readyAt}) => readyAt == median(ready))
    lines.push(`ready ${median(ready)} ms (${Math.min(...ready)}-${Math.max(...ready)})`)
    const blocking = load.longTasks.filter(({start}) => start < load.readyAt).reduce((sum, {ms}) => sum + ms, 0)
    lines.push(`median load: document ${load.document.ttfb} ms, assets until ${load.assets.lastEnd} ms (${load.assets.fromCache}/${load.assets.count} cached), long tasks ${blocking} ms`)
    waves(load).forEach((wave, i) => wave.forEach((request, j) => lines.push(
      `${j ? '      ' : `wave ${i + 1}`} ${String(request.start).padStart(5)} +${String(request.end - request.start).padEnd(5)}`
      + ` ${request.networkStatus ?? request.status} ${request.transferred == 0 ? 'cache' : `${Math.round((request.transferred ?? 0) / 1024)}KB`}/${Math.round((request.decoded ?? 0) / 1024)}KB`
      + ` ${label(request)}${request.headers['x-cache-status'] ? ` nginx=${request.headers['x-cache-status']}` : ''}`)))
    const links = chain(load)
    lines.push('ready waited for: ' + links.reverse().map(link => `${label(link)} ${link.end - link.start} ms`).join(' -> '))
    const repeated = Object.entries(Object.groupBy(load.requests, ({method, url, operation}) => `${method} ${url} ${operation || ''}`))
      .filter(([, same]) => same.length > 1).map(([, same]) => `${same.length}x ${label(same[0])}`)
    if(repeated.length) lines.push(`repeated: ${repeated.join('; ')}`)
    const blocked = new Set(valid.flatMap(({blocked}) => blocked))
    if(blocked.size) lines.push(`blocked writes: ${[...blocked].join('; ')}`)
  }
  return lines.join('\n')
}
