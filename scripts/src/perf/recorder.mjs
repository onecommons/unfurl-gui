/*
 * Runs in the page before any of its own scripts. perf.mjs injects it with
 * toString(), so it must not refer to anything outside itself.
 */
export function installRecorder(win, {ready}) {
  const SECRET_PARAMS = /([?&](?:private_token|password|username|[a-z_]*token)=)[^&]*/gi
  const HEADERS = ['server-timing', 'x-runtime', 'x-cache-status', 'cache-control', 'etag', 'age']
  const calls = []
  const longTasks = []
  const perf = win.__perf = {readyAt: null, blocked: []}
  let lastActivity = 0

  const clean = url => new win.URL(url, win.location.href).href.replace(SECRET_PARAMS, '$1REDACTED')
  // these runs load real accounts' pages: nothing they do may change one
  const isWrite = (method, url, body) => {
    if(/^(GET|HEAD|OPTIONS)$/i.test(method)) return false
    const graphql = new win.URL(url, win.location.href).pathname == '/api/graphql'
    return !graphql || /"query":\s*"\s*mutation\b|"\s*mutation\s/.test(String(body))
  }

  function begin(method, url, body, via) {
    const limit = win.Error.stackTraceLimit
    win.Error.stackTraceLimit = 40
    const stack = new win.Error().stack.split('\n').slice(3).map(line => line.trim())
    win.Error.stackTraceLimit = limit
    const call = {method: method.toUpperCase(), url: clean(url), via, stack, start: win.performance.now(), end: null}
    if(call.url.endsWith('/api/graphql')) {
      call.operation = (/"operationName":\s*"(\w+)"/.exec(String(body)) || [])[1]
    }
    if(isWrite(method, url, body)) {
      perf.blocked.push(`${call.method} ${call.url}`)
      throw new win.Error(`perf run blocked a write: ${call.method} ${call.url}`)
    }
    calls.push(call)
    return call
  }
  function finish(call, status, header) {
    call.end = lastActivity = win.performance.now()
    call.status = status
    call.headers = {}
    for(const name of HEADERS) {
      const value = header(name)
      if(value) call.headers[name] = value
    }
  }

  const {open, send} = win.XMLHttpRequest.prototype
  win.XMLHttpRequest.prototype.open = function(method, url, ...rest) {
    this.__perf = [method, String(url)]
    return open.call(this, method, url, ...rest)
  }
  win.XMLHttpRequest.prototype.send = function(body) {
    const call = begin(...this.__perf, body, 'xhr')
    this.addEventListener('loadend', () => {
      const headers = this.getAllResponseHeaders().toLowerCase()
      finish(call, this.status, name => headers.includes(`${name}:`) ? this.getResponseHeader(name) : null)
    })
    return send.call(this, body)
  }
  const {fetch} = win
  win.fetch = async function(input, init) {
    const request = typeof input == 'object' && 'url' in input ? input : null
    const call = begin(init?.method || request?.method || 'GET', request ? request.url : String(input), init?.body, 'fetch')
    try {
      const response = await fetch.call(win, input, init)
      finish(call, response.status, name => response.headers.get(name))
      return response
    } catch(e) {
      finish(call, 0, () => null)
      throw e
    }
  }

  try {
    new win.PerformanceObserver(list => {
      for(const {startTime, duration} of list.getEntries()) longTasks.push({start: startTime, ms: duration})
    }).observe({type: 'longtask', buffered: true})
  } catch(_) { /* not supported in this browser */ }
  win.performance.setResourceTimingBufferSize(5000)

  const isReady = () => ready.every(({selector, min = 1}) =>
    [...win.document.querySelectorAll(selector)].filter(el => el.getClientRects().length).length >= min)
  const observer = new win.MutationObserver(() => {
    if(perf.readyAt === null && isReady()) {
      perf.readyAt = win.performance.now()
      observer.disconnect()
    }
  })
  observer.observe(win.document, {childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style']})

  perf.settled = (quietMs = 1500) => perf.readyAt !== null
    && calls.every(call => call.end !== null)
    && win.performance.now() - Math.max(lastActivity, perf.readyAt) > quietMs

  perf.collect = () => {
    const round = n => Math.round(n)
    const navigation = win.performance.getEntriesByType('navigation')[0]
    const resources = win.performance.getEntriesByType('resource')
    const unused = resources.filter(e => ['xmlhttprequest', 'fetch'].includes(e.initiatorType))
    return {
      path: win.location.pathname,
      user: win.gon?.current_username,
      readyAt: perf.readyAt === null ? null : round(perf.readyAt),
      document: {
        ttfb: round(navigation.responseStart),
        end: round(navigation.responseEnd),
        domContentLoaded: round(navigation.domContentLoadedEventEnd),
      },
      requests: calls.map(({start, end, ...call}) => {
        const at = unused.findIndex(e => clean(e.name) == call.url && Math.abs(e.startTime - start) < 250)
        const entry = at < 0 ? null : unused.splice(at, 1)[0]
        return {
          ...call,
          start: round(start), end: end === null ? null : round(end),
          ...(entry && {
            networkStatus: entry.responseStatus,
            ttfb: round(entry.responseStart - entry.startTime),
            transferred: entry.transferSize,
            decoded: entry.decodedBodySize,
          }),
        }
      }),
      assets: resources.filter(e => ['script', 'link', 'css'].includes(e.initiatorType)).reduce((sum, e) => ({
        count: sum.count + 1,
        fromCache: sum.fromCache + (e.transferSize == 0 ? 1 : 0),
        transferred: sum.transferred + e.transferSize,
        lastEnd: Math.max(sum.lastEnd, round(e.responseEnd)),
      }), {count: 0, fromCache: 0, transferred: 0, lastEnd: 0}),
      longTasks: longTasks.map(task => ({start: round(task.start), ms: round(task.ms)})),
      blocked: perf.blocked,
    }
  }
}
