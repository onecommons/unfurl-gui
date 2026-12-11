// Model-based property tests for the client side of the write queue:
// unfurlServerUpdate, unfurlServerExport, awaitQueuedWrite and
// refreshLatestCommit, and the commit/queueid they keep in sessionStorage.
//
// fast-check generates sequences of client calls interleaved with what the
// server does on its own -- a batch committing, failing or changing nothing, a
// deploy job pushing, another tab writing, the worker stalling -- and runs them
// against FakeQueueServer, which answers axios the way the proxy does. After
// every step it checks the invariants below; on a failure it shrinks the
// sequence to the shortest one that still fails and prints it.
//
// FakeQueueServer follows the server code, not this client's comments about
// it. Sources (onecommons/unfurl, branch git-sync-segments):
//   rust/server/src/queue.rs   INC_QUEUEID_SCRIPT, classify_queue_value
//   rust/server/src/routes.rs  handle_write, resolve_queued_request, write_discarded_response
//   unfurl/server/endpoints.py _update_queue_key, batch_patch
//   unfurl/server/serve.py     the sync write's "Repository at wrong revision" check
// Simplifications, each one a place the model can drift from the server:
//   - one project, one branch; no `-dirty` commits; no key TTL
//   - a waiting /export drains the queue at once (the proxy kicks the worker
//     and polls) unless the worker is stalled, when it answers 503 at once
//   - Retry-After is 0 so the client's own intervalMs applies
//   - an export pinned to a commit answers with that commit; unpinned, the head
//   - a batch whose base (its last request's latest_commit) is not the
//     branch head fails: batch_patch's "Repository at wrong revision" check if
//     the clone has pulled the push that moved it, the rejected push if not.
//     Otherwise whether it commits, fails (the backend rejecting a patch) or
//     changes nothing is up to the generator.
//
// Invariants:
//   1. awaitQueuedWrite never reports success while a write it acknowledged
//      was lost and the client has not been told (no silent loss).
//   2. When awaitQueuedWrite reports success, every acknowledged write that was
//      not reported lost is in the commit it returned (or in the head, when it
//      returns null for "nothing outstanding") -- what a deploy relies on.
//   3. The queueid the client stores is one the server issued for that commit.
//   4. Once the server is idle, the client recovers: refreshLatestCommit, a
//      write (retried once after a refresh if it 409s), and awaitQueuedWrite
//      land that write in the head.
//
// Known issues, each pinned by a `test.failing` at the end of this file. By
// default the property tolerates them so it can look for others; FC_STRICT=1
// enforces invariants 1, 2 and 4 in full.
//   A. A write answered 409 clears the stored commit *and* queueid, so an
//      earlier write of this tab still queued is forgotten: awaitQueuedWrite
//      returns null before it commits, and never reports it if it is discarded.
//   B. (fixed in unfurl 96e406d5) A batch the backend rejected left its failed
//      sentinel on HEAD's queue key, refusing every queued write against HEAD
//      until the key's TTL ran out. The sentinel now answers only the batch's
//      own queueids (1..Q); 0 or above Q restarts the counter at Q+1.
//
// Replay a failure with FC_SEED=<seed> FC_PATH=<path>; FC_RUNS sets the run
// count, FC_SYNC=1 adds sync writes.

jest.mock('~/lib/utils/axios_utils', () => ({
    get: jest.fn(),
    post: jest.fn(),
}))

import fc from 'fast-check'
import axios from '~/lib/utils/axios_utils'
import { unfurlServerExport, unfurlServerUpdate, awaitQueuedWrite, refreshLatestCommit } from './unfurl-server'
import { getLastCommit } from './projects'

const PROJECT = 'fixtures/prop-project'
const BRANCH = 'main'
// small and real: awaitQueuedWrite only loops while the worker is stalled
const WAIT = {timeoutMs: 5, intervalMs: 1}

function httpError(status, code, message, headers = {}) {
    return Object.assign(new Error(`Request failed with status code ${status}`), {
        response: {status, data: {code, message}, headers},
    })
}

function isDiscardReport(e) {
    return !!(e && (e.discarded || e.response?.data?.code == 'WRITE_DISCARDED'))
}

class FakeQueueServer {
    constructor() {
        this.n = 0
        // commit -> the client write ids its tree holds
        this.contents = new Map()
        this.head = this.commit(new Set())
        // queue:{project}:{branch}:{base} -> value, as INC_QUEUEID_SCRIPT keeps it
        this.keys = new Map()
        // base -> highest queueid handed out against it
        this.issued = new Map()
        this.pending = []
        this.stalled = false
        // what an implicit drain (a waiting /export) does; set per step
        this.drainOutcome = 'commit'
        this.acked = new Set()
        this.lost = new Set()
        this.unreported = new Set()
        // known issue A: writes the client no longer has any record of
        this.forgotten = new Set()
        this.log = []
    }

    commit(content) {
        const id = `c${++this.n}`
        this.contents.set(id, content)
        return id
    }

    issue(base, q) {
        this.issued.set(base, Math.max(this.issued.get(base) || 0, q))
    }

    // INC_QUEUEID_SCRIPT
    incQueueid(base, queueid) {
        const current = this.keys.get(base)
        if (current === undefined) {
            if (queueid > 0) return {conflict: true}
            this.keys.set(base, '1')
            this.issue(base, 1)
            return {queueid: 1}
        }
        if (current.startsWith('failed:')) {
            // unfurl 96e406d5: the sentinel answers only the batch's own writers
            // (1..Q); a refreshed writer (0) or a later one (> Q) restarts at Q+1
            const [, status, q] = current.split(':')
            const failedQueueid = Number(q)
            if (queueid >= 1 && queueid <= failedQueueid) return {failed: {status: Number(status), queueid: failedQueueid}}
            this.keys.set(base, String(failedQueueid + 1))
            this.issue(base, failedQueueid + 1)
            return {queueid: failedQueueid + 1}
        }
        const [newCommit, last] = current.includes(',') ? current.split(',') : [null, current]
        const lastQueueid = Number(last)
        if (newCommit && newCommit == base) {
            const restarted = lastQueueid + 1
            this.keys.set(base, String(restarted))
            this.issue(base, restarted)
            return {queueid: restarted}
        }
        if (lastQueueid > queueid) return {conflict: true}
        if (newCommit) {
            if (this.keys.has(newCommit)) return {conflict: true}
            this.keys.set(newCommit, '1')
            this.issue(newCommit, 1)
            return {queueid: 1, newCommit}
        }
        const next = lastQueueid + 1
        this.keys.set(base, String(next))
        this.issue(base, next)
        return {queueid: next}
    }

    // classify_queue_value
    classify(base, queueid) {
        const val = this.keys.get(base)
        if (val === undefined) return {retry: true}
        if (val.startsWith('failed:')) return {failed: true}
        if (!val.includes(',')) return {retry: true}
        const [newCommit, last] = val.split(',')
        if (Number(last) < queueid) return {retry: true}
        return {useNewCommit: newCommit}
    }

    drain(outcome) {
        if (!this.pending.length) return
        const items = this.pending.splice(0)
        const bases = new Map()
        for (const {base, queueid} of items) bases.set(base, Math.max(bases.get(base) || 0, queueid))
        const ids = items.map(i => i.id).filter(id => id !== undefined)
        if (items[items.length - 1].base != this.head) outcome = 'fail'
        this.log.push(`drain:${outcome}[${items.map(i => `${i.id ?? 'other'}@${i.base}#${i.queueid}`).join(' ')}]`)
        if (outcome == 'fail') {
            for (const [base, q] of bases) this.keys.set(base, `failed:500:${q}`)
            for (const id of ids) { this.lost.add(id); this.unreported.add(id) }
            return
        }
        const content = new Set([...this.contents.get(this.head), ...ids])
        if (outcome == 'noop') {
            // nothing to commit: HEAD stays, and the batch's writes are already in it
            this.contents.set(this.head, content)
        } else {
            this.head = this.commit(content)
        }
        // _update_queue_key: a base the batch left unchanged records itself
        for (const [base, q] of bases) this.keys.set(base, `${base == this.head ? base : this.head},${q}`)
    }

    outsidePush() {
        this.head = this.commit(new Set(this.contents.get(this.head)))
        this.log.push(`push->${this.head}`)
    }

    // another tab writing against the head, with a queueid the server accepts
    otherWrite() {
        const current = this.keys.get(this.head)
        if (current && (current.includes(',') || current.startsWith('failed:'))) return
        const r = this.incQueueid(this.head, Number(current || 0))
        if (r.queueid) {
            this.pending.push({base: r.newCommit || this.head, queueid: r.queueid})
            this.log.push(`other@${this.head}#${r.queueid}`)
        }
    }

    async get(url) {
        if (url.includes('/api/v4/unfurl_access_token')) return {data: {token: 'token'}}
        if (!url.includes('/export')) throw new Error(`unexpected GET ${url}`)
        const params = new URLSearchParams(url.split('?')[1])
        const lc = params.get('latest_commit')
        const queueid = Number(params.get('queueid') || 0)
        let resolved = null
        if (queueid > 0) {
            let check = this.classify(lc || '', queueid)
            if ((check.retry) && !this.stalled) {
                this.drain(this.drainOutcome)
                check = this.classify(lc || '', queueid)
            }
            if (check.failed) {
                throw httpError(409, 'WRITE_DISCARDED', 'a queued write against this commit was discarded: backend returned 500')
            }
            if (check.retry) throw httpError(503, 'RETRY', 'queued update not yet committed', {'retry-after': '0'})
            resolved = check.useNewCommit
        }
        return {data: {latest_commit: resolved || lc || this.head, branch: params.get('branch') || BRANCH}}
    }

    async post(url, body) {
        const id = body.patch?.[0]?.id
        const lc = body.latest_commit
        if (body.queueid === undefined) {
            if (this.pending.length) throw httpError(409, 'CONFLICT', 'pending batched writes for this project/branch')
            if (lc != this.head) throw httpError(409, 'CONFLICT', 'Repository at wrong revision')
            this.head = this.commit(new Set([...this.contents.get(this.head), id]))
            return {data: {commit: this.head}}
        }
        const r = this.incQueueid(lc, body.queueid)
        if (r.conflict) throw httpError(409, 'CONFLICT', 'stale queueid')
        if (r.failed) throw httpError(409, 'WRITE_DISCARDED', `a queued write against this commit was discarded: backend returned ${r.failed.status}`)
        this.pending.push({base: r.newCommit || lc, queueid: r.queueid, id})
        return {data: r.newCommit ? {queueid: r.queueid, commit: r.newCommit} : {queueid: r.queueid}}
    }

    // writes acknowledged and neither committed nor lost
    missingFrom(commit) {
        const content = this.contents.get(commit) || new Set()
        return [...this.acked].filter(id => !this.lost.has(id) && !content.has(id) && !this.forgotten.has(id))
    }
}

// --- commands ---------------------------------------------------------------

let nextWriteId = 0

// Whose report of a discarded write counts as telling the user: a save's own
// error, or the deploy gate. A read that notices first throws too, but it is
// awaitQueuedWrite's `discarded` marker that keeps a deploy from going ahead.
const REPORTS_DISCARD = /^(settle:)?(write|await)/

// what a client call did, for the failure report
function note(s, label, p) {
    return p.then(
        v => {
            s.log.push(`${label} -> ${JSON.stringify(v ?? null)}`)
            // "a write that got through supersedes one discarded before it"
            if (/^(settle:)?write/.test(label)) s.unreported.clear()
            return {ok: true, value: v}
        },
        e => {
            s.log.push(`${label} !! ${e.response?.status ?? ''} ${e.response?.data?.code ?? ''} ${e.message}`)
            if (isDiscardReport(e) && REPORTS_DISCARD.test(label)) s.unreported.clear()
            return {ok: false, error: e}
        },
    )
}

function checkStored(s) {
    // invariant 3
    const stored = getLastCommit(PROJECT, BRANCH)
    if (stored?.queueid) {
        const issued = s.issued.get(stored.commit) || 0
        if (stored.queueid > issued) {
            throw new Error(`stored queueid ${stored.queueid} on ${stored.commit} was never issued (max ${issued})\n${s.log.join('\n')}`)
        }
    }
}

class Write {
    constructor(sync, outcome) { this.sync = sync; this.outcome = outcome }
    check() { return true }
    async run(_m, s) {
        const id = ++nextWriteId
        s.drainOutcome = this.outcome
        const r = await note(s, `write#${id}${this.sync ? ' sync' : ''}`, unfurlServerUpdate({
            method: 'update_environment', projectPath: PROJECT, branch: BRANCH,
            patch: [{id}], sync: this.sync,
        }))
        if (r.ok) s.acked.add(id)
        else if (r.error.response?.status == 409 && !process.env.FC_STRICT) {
            // known issue A: the 409 cleared the record of whatever was still queued
            for (const item of s.pending) if (item.id !== undefined) s.forgotten.add(item.id)
            for (const lost of s.unreported) s.forgotten.add(lost)
        }
        checkStored(s)
    }
    toString() { return `Write(${this.sync ? 'sync' : 'queued'})` }
}

class Export {
    constructor(outcome) { this.outcome = outcome }
    check() { return true }
    async run(_m, s) {
        s.drainOutcome = this.outcome
        await note(s, 'export', unfurlServerExport({format: 'environments', projectPath: PROJECT, branch: BRANCH}))
        checkStored(s)
    }
    toString() { return `Export(drain=${this.outcome})` }
}

class Refresh {
    check() { return true }
    async run(_m, s) {
        await note(s, 'refresh', refreshLatestCommit(PROJECT, BRANCH, WAIT))
        checkStored(s)
    }
    toString() { return 'Refresh' }
}

function checkAwaitResult(s, r) {
    if (!r.ok) return
    const fail = msg => { throw new Error(`${msg}\n${s.log.join('\n')}`) }
    // invariant 1
    const unreported = [...s.unreported].filter(id => !s.forgotten.has(id))
    if (unreported.length) fail(`awaitQueuedWrite succeeded but write(s) ${unreported} were discarded unreported`)
    // invariant 2
    const commit = r.value ?? s.head
    if (r.value != null && !s.contents.has(r.value)) fail(`awaitQueuedWrite returned unknown commit ${r.value}`)
    const missing = s.missingFrom(commit)
    if (missing.length) fail(`awaitQueuedWrite returned ${r.value} but acknowledged write(s) ${missing} are not in ${commit}`)
}

class Await {
    constructor(outcome) { this.outcome = outcome }
    check() { return true }
    async run(_m, s) {
        s.drainOutcome = this.outcome
        checkAwaitResult(s, await note(s, 'await', awaitQueuedWrite(PROJECT, BRANCH, WAIT)))
        checkStored(s)
    }
    toString() { return `Await(drain=${this.outcome})` }
}

class Drain {
    constructor(outcome) { this.outcome = outcome }
    check(_m) { return true }
    async run(_m, s) { if (!s.stalled) s.drain(this.outcome) }
    toString() { return `Drain(${this.outcome})` }
}

class OutsidePush {
    check() { return true }
    async run(_m, s) { s.outsidePush() }
    toString() { return 'DeployJobPush' }
}

class OtherTabWrite {
    check() { return true }
    async run(_m, s) { s.otherWrite() }
    toString() { return 'OtherTabWrite' }
}

class ToggleStall {
    check() { return true }
    async run(_m, s) { s.stalled = !s.stalled; s.log.push(s.stalled ? 'stall' : 'unstall') }
    toString() { return 'ToggleStall' }
}

const outcome = fc.constantFrom('commit', 'commit', 'fail', 'noop')
const commands = [
    // queued only: no caller passes `sync: true`. FC_SYNC=1 adds sync writes,
    // which a queued write still pending sends to 409 (see the known issue below)
    outcome.map(o => new Write(false, o)),
    ...(process.env.FC_SYNC ? [outcome.map(o => new Write(true, o))] : []),
    outcome.map(o => new Export(o)),
    fc.constant(new Refresh()),
    outcome.map(o => new Await(o)),
    outcome.map(o => new Drain(o)),
    fc.constant(new OutsidePush()),
    fc.constant(new OtherTabWrite()),
    fc.constant(new ToggleStall()),
]

// invariant 4: what a caller does to get back on its feet, once the server is idle
async function settle(s) {
    s.stalled = false
    s.drainOutcome = 'commit'
    s.drain('commit')
    await note(s, 'settle:await', awaitQueuedWrite(PROJECT, BRANCH, WAIT))
    await note(s, 'settle:refresh', refreshLatestCommit(PROJECT, BRANCH, WAIT))
    const id = ++nextWriteId
    const write = () => note(s, `settle:write#${id}`, unfurlServerUpdate({
        method: 'update_environment', projectPath: PROJECT, branch: BRANCH, patch: [{id}],
    }))
    let r = await write()
    if (!r.ok) {
        await note(s, 'settle:refresh', refreshLatestCommit(PROJECT, BRANCH, WAIT))
        r = await write()
    }
    if (!r.ok) throw new Error(`client could not write after the server went idle: ${r.error.message}\n${s.log.join('\n')}`)
    s.acked.add(id)
    s.drain('commit')
    const done = await note(s, 'settle:await', awaitQueuedWrite(PROJECT, BRANCH, WAIT))
    if (!done.ok) throw new Error(`awaitQueuedWrite failed after recovery: ${done.error.message}\n${s.log.join('\n')}`)
    checkAwaitResult(s, done)
    if (!s.contents.get(s.head).has(id)) throw new Error(`recovery write ${id} not in head ${s.head}\n${s.log.join('\n')}`)
}

beforeAll(() => {
    Object.assign(window.gon, {unfurl_gui: false, current_username: 'tester'})
})

// a page that has read its branch, against a fresh server
async function loadedPage() {
    sessionStorage.clear()
    const server = new FakeQueueServer()
    axios.get.mockReset().mockImplementation(url => server.get(url))
    axios.post.mockReset().mockImplementation((url, body) => server.post(url, body))
    await note(server, 'load', unfurlServerExport({format: 'environments', projectPath: PROJECT, branch: BRANCH}))
    return server
}

const write = (id) => unfurlServerUpdate({method: 'update_environment', projectPath: PROJECT, branch: BRANCH, patch: [{id}]})

test('the write queue client keeps its invariants under any interleaving', async () => {
    await fc.assert(
        fc.asyncProperty(fc.commands(commands, {maxCommands: 30}), async cmds => {
            const server = await loadedPage()
            await fc.asyncModelRun(() => ({model: {}, real: server}), cmds)
            await settle(server)
        }),
        {
            numRuns: Number(process.env.FC_RUNS || 300),
            ...(process.env.FC_SEED ? {seed: Number(process.env.FC_SEED), path: process.env.FC_PATH} : {}),
        },
    )
}, 120000)

// Known issue A, as the property shrank it. Remove `.failing` once fixed.
test.failing('a write answered 409 does not forget an earlier write still queued', async () => {
    const server = await loadedPage()
    await write(1)                          // queued: c1, queueid 1
    server.otherWrite()                     // another tab takes queueid 2 on c1
    await expect(write(2)).rejects.toMatchObject({response: {status: 409}})
    // write 1 has not committed: a deploy must not start yet
    const commit = await awaitQueuedWrite(PROJECT, BRANCH, WAIT)
    expect(commit).not.toBeNull()
    expect(server.contents.get(commit).has(1)).toBe(true)
})

// Known issue B, as the property shrank it. Remove `.failing` once fixed.
test('a failed batch does not block queued writes against an unmoved head', async () => {
    const server = await loadedPage()
    await write(1)
    server.drain('fail')                    // rolled back: HEAD stays c1
    await expect(awaitQueuedWrite(PROJECT, BRANCH, WAIT)).rejects.toMatchObject({response: {data: {code: 'WRITE_DISCARDED'}}})
    expect(await refreshLatestCommit(PROJECT, BRANCH, WAIT)).toBe('c1')
    await expect(write(2)).resolves.toMatchObject({queueid: expect.any(Number)})
})
