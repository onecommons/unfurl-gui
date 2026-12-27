import _ from 'lodash'
import type {DashboardItem} from './modules/table_data'

type Json = Record<string, any>

const VERSION = 1
const cacheKey = (projectPath: string) => `unfurl-gui:dashboard:${projectPath}`

// All a row shows. An export also has the deployments' inputs and attributes,
// which can be secrets: those must never be stored in the browser.
const FIELDS = {
    environment: ['name', 'primary_provider.type'],
    deployment: ['name', 'title', '__typename', 'workflow', 'status', 'summary', 'deployTime', 'commitTime'],
    application: ['name', 'title', 'projectPath', 'blueprintPath'],
    resource: ['name', 'title', 'status', 'protected'],
}

type Row = {id: string, type?: string | null} & {[k in keyof typeof FIELDS]?: Json | null}

/** Remembers the dashboard's rows, for readDashboardCache to show on the next visit. */
export function writeDashboardCache(projectPath: string, items: DashboardItem[]) {
    const rows: Row[] = items.map(({id, context}) => {
        const row: Row = {id, type: context.type}
        for(const key of Object.keys(FIELDS) as (keyof typeof FIELDS)[]) {
            row[key] = context[key] ? _.pick(context[key], FIELDS[key]) : null
        }
        return row
    })
    try {
        localStorage.setItem(cacheKey(projectPath), JSON.stringify({version: VERSION, rows}))
    } catch(e) {
        // full or blocked: the next visit waits, as it did before
        console.warn('could not cache the dashboard', e)
    }
}

/** The rows of the last visit, marked as cached; none if there aren't any. */
export function readDashboardCache(projectPath: string): DashboardItem[] {
    try {
        const {version, rows} = JSON.parse(localStorage.getItem(cacheKey(projectPath)) || '{}')
        if(version != VERSION) return []
        return (rows as Row[]).map(({id, ...row}) => {
            const context = {...row, environmentName: row.environment?.name, cached: true} as DashboardItem['context']
            return {id, ...context, context}
        })
    } catch(e) {
        return []
    }
}
