<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import { GlBadge, GlCard, GlIcon } from '@gitlab/ui'
import {fetchGraph, fetchRecord, fetchSectionCounts, findKey, isUnloaded, listSection, looksLikeKey, queryRecords, searchable, searchRecords, SEARCH_SECTIONS} from './graph-data'
import type {Graph, GraphNode, RelationEntry, SearchHit} from './graph-data'
import {fetchTypeRecord, fetchTypeRecords} from './cloudmap-catalog'
import type {TypeRecord} from './cloudmap-catalog'
import {graphHash, graphLocation, paneDepth, queryHash, queryLocation, searchHash, searchLocation, sectionHash, sectionLocation} from './pane-history'
import {emptyQuery, emptyValuePath, paramsString, parseParamsString, queryFromParams, queryParams} from './cloudmap-query'
import type {QueryState} from './cloudmap-query'
import CloudQueryBuilder from './cloud-query-builder.vue'
import {clearRecentQueries, recentQueries, rememberQuery} from './recent-queries'
import {isPaneMaximized, togglePaneMaximized} from './pane-size'

type Json = Record<string, any>

const SECTION_FOR_KIND: Record<string, string> = {
  Repository: 'Repositories',
  Artifact: 'Artifacts',
  Component: 'Components',
  Instantiation: 'Instantiations',
  Service: 'Services',
  Type: 'Types',
}

// /cloudmap's section names, as the record kinds /cloudmap/graph uses
const KIND_FOR_SECTION: Record<string, string> = {
  repositories: 'Repository',
  artifacts: 'Artifact',
  components: 'Component',
  instantiations: 'Instantiation',
  services: 'Service',
  types: 'Type',
}

// how the overview names each section's count, in the order it lists them
const SECTION_NOUNS: [string, string, string][] = [
  ['types', 'type', 'types'],
  ['repositories', 'repository', 'repositories'],
  ['artifacts', 'artifact', 'artifacts'],
  ['instantiations', 'instantiation', 'instantiations'],
  ['services', 'service', 'services'],
  ['components', 'component', 'components'],
]

// the group a type's card adds: the records typed with it
export const TYPE_RECORDS_GROUP = 'records of this type'

function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e)
}

// the kind a relationship names (unfurl's cloudmap-schema.json), for a url
// that's the key of several records -- an ensemble's is an artifact's and an
// instantiation's, and /cloudmap/graph lists both
const RELATION_TARGET_KIND: Record<string, string> = {
  instantiated_by: 'Instantiation',
  source: 'Artifact',
  repository: 'Repository',
}

// one entry per url: the one of the kind the relationship names, else the first
function collapseSameUrl(label: string, entries: RelationEntry[]): RelationEntry[] {
  const kept = new Map<string, number>()
  const result: RelationEntry[] = []
  for(const entry of entries) {
    const url = typeof entry == 'object' ? entry.url : undefined
    if(!url) {
      result.push(entry)
      continue
    }
    const index = kept.get(url)
    if(index === undefined) {
      kept.set(url, result.length)
      result.push(entry)
    } else if((entry as Json).kind == RELATION_TARGET_KIND[label] && (result[index] as Json).kind != RELATION_TARGET_KIND[label]) {
      result[index] = entry
    }
  }
  return result
}

function relationEntriesToItems(entries: RelationEntry[] | undefined): Json[] {
  return (entries || []).map((entry, index) => {
    const normalized = typeof entry === 'string' ? { type: entry } : entry
    return {
      ...normalized,
      _id: `${normalized.url || normalized.type || normalized.label || 'entry'}-${index}`,
    }
  })
}

// unfurl's own artifact types (unfurl/tosca_plugins/cloudmap_types.yaml),
// which a cloudmap may not record
function isBuiltinType(name: string) {
  return name.startsWith('cloudmap.')
}

// a field's name and its value as text; `block` for one shown as JSON
interface RecordField {name: string, value: string, block: boolean}

// a record's fields, nested objects flattened to dotted names two levels
// deep; what's deeper (metadata.discovery, say) is shown as JSON
function recordFields(record: Json, exclude: Set<string>): RecordField[] {
  const fields: RecordField[] = []
  function walk(name: string, value: unknown, depth: number) {
    if(value === null || value === undefined || value === '') return
    if(typeof value == 'object' && !Array.isArray(value)) {
      const entries = Object.entries(value as Json)
      if(!entries.length) return
      if(depth < 2) {
        for(const [key, child] of entries) walk(name ? `${name}.${key}` : key, child, depth + 1)
        return
      }
      fields.push({name, value: JSON.stringify(value, null, 2), block: true})
      return
    }
    if(Array.isArray(value)) {
      if(!value.length) return
      const scalars = value.every(item => item === null || typeof item != 'object')
      fields.push(scalars ?
        {name, value: value.join(', '), block: false} :
        {name, value: JSON.stringify(value, null, 2), block: true})
      return
    }
    fields.push({name, value: String(value), block: false})
  }
  for(const [key, value] of Object.entries(record)) {
    if(!exclude.has(key)) walk(key, value, 1)
  }
  return fields
}

// a type is the box above the fields; its constraints (status: present...)
// are listed among them, as type.<name>.<constraint>
function typeConstraintFields(type: unknown): RecordField[] {
  if(!type || typeof type != 'object') return []
  const fields: RecordField[] = []
  for(const [name, constraint] of Object.entries(type as Json)) {
    if(name == 'metadata' || !constraint || typeof constraint != 'object') continue
    for(const [key, value] of Object.entries(constraint as Json)) {
      if(value === null || value === undefined || value === '') continue
      const block = typeof value == 'object'
      fields.push({name: `type.${name}.${key}`, value: block ? JSON.stringify(value, null, 2) : String(value), block})
    }
  }
  return fields
}

// a record's types: a TypeRefs value -- {name: constraint}, or a name
interface RecordType {name: string, title: string, constraint: string}

function constraintText(constraint: Json | null | undefined) {
  const version = constraint?.version
  const status = constraint?.status
  return [version !== undefined ? `v${version}` : '', status ? `(${status})` : ''].filter(Boolean).join(' ')
}

function recordTypes(type: unknown): RecordType[] {
  const entries: [string, Json | null][] = typeof type == 'string' ? [[type, null]] :
    type && typeof type == 'object' ? Object.entries(type as Json).filter(([key]) => key != 'metadata') : []
  // a name's own part: "ServiceTemplate" of cloudmap.artifacts.tosca.ServiceTemplate, "Magento" of Magento@...
  return entries.map(([name, constraint]) => ({
    name, title: name.split('@')[0].split('.').pop() || name, constraint: constraintText(constraint),
  }))
}

// `query`: text is an advanced search's /cloudmap parameters, not text to search for
function emptySearch(text = '', query = false) {
  return {text, query, hits: [] as SearchHit[], nextPageToken: undefined as string | undefined, loaded: false, loading: false, error: ''}
}

function emptyTypeRecords() {
  return {records: [] as TypeRecord[], nextPageToken: undefined as string | undefined, loaded: false, loading: false, error: ''}
}

export default defineComponent({
  name: 'CloudGraphInspector',
  components: {
    CloudQueryBuilder,
    GlBadge,
    GlCard,
    GlIcon,
  },
  props: {
    fetchGraph: {
      type: Function as PropType<(url: string) => Promise<Graph>>,
      default: fetchGraph,
    },
    fetchSectionCounts: {
      type: Function as PropType<typeof fetchSectionCounts>,
      default: fetchSectionCounts,
    },
    fetchTypeRecords: {
      type: Function as PropType<typeof fetchTypeRecords>,
      default: fetchTypeRecords,
    },
    fetchTypeRecord: {
      type: Function as PropType<typeof fetchTypeRecord>,
      default: fetchTypeRecord,
    },
    fetchRecord: {
      type: Function as PropType<typeof fetchRecord>,
      default: fetchRecord,
    },
    listSection: {
      type: Function as PropType<typeof listSection>,
      default: listSection,
    },
    searchRecords: {
      type: Function as PropType<typeof searchRecords>,
      default: searchRecords,
    },
    findKey: {
      type: Function as PropType<typeof findKey>,
      default: findKey,
    },
    queryRecords: {
      type: Function as PropType<typeof queryRecords>,
      default: queryRecords,
    },
    // told the types a search found, for the chart to mark; [] when it ends
    hasChart: {type: Boolean, default: true},
    reportFoundTypes: {
      type: Function as PropType<(names: string[]) => void>,
      default: () => {},
    },
  },
  data() {
    return {
      // the neighbourhood of the last record fetched; a click inside it needs no request
      graph: null as Graph | null,
      loading: false,
      error: '',
      // a newer selection supersedes a request still in flight
      request: 0,
      counts: null as Record<string, number> | null,
      countsError: '',
      // a group missing here is expanded
      expanded: {} as Record<string, boolean>,
      selectedUrl: '',
      selectedKind: '',
      // pane steps before this one: whether Back has somewhere to go
      depth: 0,
      // a type's own record, for its title, and the records typed with it
      typeTitle: '',
      typeRecords: emptyTypeRecords(),
      // what the box holds, and the search the hash names
      searchInput: '',
      searchHint: '',
      // the last search, kept so Back to it needs no request
      search: emptySearch(),
      searching: false,
      // a section's records, a page at a time, from the overview's counts
      browse: emptySearch(),
      browsing: false,
      maximized: isPaneMaximized(),
      requestedKind: '',
      // the selected record itself: the graph has its relationships, not its fields
      record: null as Json | null,
      recordError: '',
      // the advanced search: whether its builder shows, the query a link or
      // Home sets it to, and what it holds now
      advancedOpen: false,
      builderQuery: emptyQuery(),
      advancedQuery: emptyQuery(),
      builderNote: '',
      recentQueries: recentQueries(),
    }
  },
  computed: {
    isSearch(): boolean {
      return this.searching
    },
    isOverview(): boolean {
      return !this.selectedUrl && !this.isSearch && !this.isBrowse
    },
    searchGroups(): {section: string, hits: SearchHit[]}[] {
      const bySection: Record<string, SearchHit[]> = {}
      for(const hit of this.search.hits) (bySection[hit.section] ||= []).push(hit)
      const order = [...SEARCH_SECTIONS, ...Object.keys(bySection).filter(s => !SEARCH_SECTIONS.includes(s))]
      return order.filter(section => bySection[section]).map(section => ({section, hits: bySection[section]}))
    },
    selectedNode(): GraphNode | null {
      return this.nodeFor(this.selectedUrl, this.selectedKind)
    },
    relationGroups() {
      return this.relationGroupsFor(this.selectedNode)
    },
    selectedMeta(): string {
      return this.metaFor(this.selectedNode, this.selectedKind)
    },
    // the other records at this key: an ensemble's url is its artifact's and
    // its instantiation's
    otherKinds(): string[] {
      return (this.graph?.roots || [])
        .filter(root => root.url === this.selectedUrl && root.kind != this.selectedKind)
        .map(root => root.kind)
    },
    // shown above the key: a type's title, or a record's metadata.title
    recordTitle(): string {
      if(this.isType) return this.typeTitle
      const title = this.record?.metadata?.title
      return typeof title == 'string' ? title : ''
    },
    recordDescription(): string {
      const description = this.record?.metadata?.description
      return typeof description == 'string' ? description : ''
    },
    // a type record's kind: component, artifact...
    typeKind(): string {
      return this.isType && typeof this.record?.kind == 'string' ? this.record.kind : ''
    },
    recordTypes(): RecordType[] {
      if(this.record?.type) return recordTypes(this.record.type)
      // until the record is read: the type on a reference to it, if the graph has one
      const ref = this.selectedUrl ? this.typeRefFor(this.selectedUrl, this.selectedKind) : undefined
      return ref?.type ? [{name: ref.type, title: ref.type.split('@')[0].split('.').pop(), constraint: constraintText(ref.constraints)}] : []
    },
    countLinks(): {section: string, text: string, href: string}[] {
      if(!this.counts) return []
      return SECTION_NOUNS
        .filter(([section]) => this.counts![section])
        .map(([section, one, many]) => ({
          section,
          text: `${this.counts![section]} ${this.counts![section] == 1 ? one : many}`,
          href: sectionHash(section),
        }))
    },
    isBrowse(): boolean {
      return this.browsing
    },
    fields(): RecordField[] {
      if(!this.record) return []
      // its relationships are the groups below, its types the boxes above,
      // and a type's kind the chip by its name
      const exclude = new Set(['type', ...Object.keys(this.selectedNode?.rels || {})])
      if(this.typeKind) exclude.add('kind')
      // the title is shown above the key
      // the title and description are shown with the key
      return [...typeConstraintFields(this.record.type), ...recordFields(this.record, exclude)].filter(field =>
        !(field.name == 'metadata.title' && this.recordTitle) &&
        !(field.name == 'metadata.description' && this.recordDescription))
    },
    typeRecordsGroup(): string {
      return TYPE_RECORDS_GROUP
    },
    isType(): boolean {
      return this.selectedKind == 'Type'
    },
    typeRecordItems(): Json[] {
      return this.typeRecords.records.map(record => ({
        _id: `${record.section}:${record.key}`,
        label: record.title || record.key,
        url: record.key,
        kind: KIND_FOR_SECTION[record.section] || '',
        meta: KIND_FOR_SECTION[record.section] || record.section,
      }))
    },
  },
  created() {
    this.onHashChange()
    window.addEventListener('hashchange', this.onHashChange)
  },
  beforeUnmount() {
    window.removeEventListener('hashchange', this.onHashChange)
  },
  methods: {
    onHashChange() {
      this.depth = paneDepth()
      // a new view starts at its top, not where the last one was scrolled to
      this.scrollToTop()
      const query = queryLocation()
      if(query) {
        this.runQuery(query)
        return
      }
      // a result opened, Back or Home: the builder folds away, keeping its query
      this.advancedOpen = false
      const text = searchLocation()
      if(text) {
        this.runSearch(text)
        return
      }
      if(this.isSearch) this.endSearch()
      const section = sectionLocation()
      if(section) {
        this.runBrowse(section)
        return
      }
      this.browsing = false
      const {url, kind} = graphLocation()
      if(url) this.focus(url, kind)
      else this.overview()
    },
    scrollToTop() {
      let element = (this.$el as HTMLElement | undefined)?.parentElement
      while(element && !/(auto|scroll)/.test(getComputedStyle(element).overflowY)) element = element.parentElement
      if(element) element.scrollTop = 0
    },
    submitSearch() {
      const text = this.searchInput.trim()
      this.searchHint = ''
      if(this.advancedOpen) {
        this.submitQuery(text)
        return
      }
      if(!text) return
      if(!searchable(text) && !looksLikeKey(text)) {
        this.searchHint = 'Search for at least 3 letters or digits in a row'
        return
      }
      if(text == this.search.text && this.searching) return
      window.location.hash = searchHash(text)
    },
    submitQuery(text: string) {
      if(text && !searchable(text)) {
        this.searchHint = 'Search for at least 3 letters or digits in a row, or leave the box empty'
        return
      }
      const emptyPath = emptyValuePath(this.advancedQuery)
      if(emptyPath) {
        this.searchHint = `Enter a value for ${emptyPath}, or remove its row`
        return
      }
      const params = queryParams({...this.advancedQuery, text})
      if(!params.length) {
        this.searchHint = 'Choose a kind or a type, add a condition, or enter some text'
        return
      }
      const query = paramsString(params)
      if(query == this.search.text && this.search.query && this.searching) return
      window.location.hash = queryHash(query)
    },
    clearRecent() {
      this.recentQueries = clearRecentQueries()
    },
    toggleAdvanced() {
      this.advancedOpen = !this.advancedOpen
      this.searchHint = ''
    },
    onQueryChange(query: QueryState) {
      this.advancedQuery = query
    },
    // the builder shows the query the hash holds, unless it already does
    showQuery(query: string) {
      const params = parseParamsString(query)
      this.advancedOpen = true
      if(paramsString(queryParams({...this.advancedQuery, text: this.searchInput.trim()})) == query) {
        this.builderNote = ''
        return
      }
      const text = params.find(([name]) => name == 'text')?.[1] || ''
      this.searchInput = text
      try {
        const state = queryFromParams(params)
        this.builderQuery = {...state, text: ''}
        this.advancedQuery = this.builderQuery
        this.builderNote = ''
      } catch(e) {
        // an empty builder, so its Search can't run a query unrelated to this one
        this.builderQuery = emptyQuery()
        this.advancedQuery = this.builderQuery
        this.builderNote = `The builder can't show this search's query (${errorMessage(e)}); it ran as given.`
      }
    },
    async runQuery(query: string) {
      this.showQuery(query)
      this.searching = true
      this.selectedUrl = ''
      this.selectedKind = ''
      if(this.search.query && query == this.search.text && !this.search.error && (this.search.loaded || this.search.loading)) {
        this.reportFoundTypes(this.typeHits())
        return
      }
      this.request++
      this.loading = false
      this.error = ''
      this.search = emptySearch(query, true)
      this.recentQueries = rememberQuery(queryHash(query))
      await this.loadMoreSearch()
    },
    endSearch() {
      this.searching = false
      this.reportFoundTypes([])
    },
    async runSearch(text: string) {
      this.searching = true
      this.searchInput = text
      this.selectedUrl = ''
      this.selectedKind = ''
      if(!this.search.query && text == this.search.text && !this.search.error && (this.search.loaded || this.search.loading)) {
        this.reportFoundTypes(this.typeHits())
        return
      }
      const request = ++this.request
      this.selectedUrl = ''
      this.selectedKind = ''
      this.loading = false
      this.error = ''
      this.searchInput = text
      this.search = emptySearch(text)
      this.recentQueries = rememberQuery(searchHash(text))
      this.search.loading = true
      try {
        // a url or a type's name is also looked up as a key, which text= doesn't search
        const [exact, page] = await Promise.all([
          looksLikeKey(text) ? this.findKey(text) : Promise.resolve([]),
          searchable(text) ? this.searchRecords(text) : Promise.resolve({hits: [], nextPageToken: undefined}),
        ])
        if(request != this.request) return
        this.addHits([...exact, ...page.hits])
        this.search.nextPageToken = page.nextPageToken
        this.search.loaded = true
      } catch(e) {
        if(request != this.request) return
        this.search.error = errorMessage(e)
      } finally {
        if(request == this.request) this.search.loading = false
      }
    },
    async runBrowse(section: string) {
      this.browsing = true
      this.selectedUrl = ''
      this.selectedKind = ''
      if(section == this.browse.text && !this.browse.error && (this.browse.loaded || this.browse.loading)) return
      this.browse = emptySearch(section)
      await this.loadMoreBrowse()
    },
    async loadMoreBrowse() {
      const state = this.browse
      if(state.loading || (state.loaded && !state.nextPageToken)) return
      state.loading = true
      state.error = ''
      try {
        const page = await this.listSection(state.text, state.nextPageToken)
        if(state !== this.browse) return
        state.hits = [...state.hits, ...page.hits]
        state.nextPageToken = page.nextPageToken
        state.loaded = true
      } catch(e) {
        state.error = errorMessage(e)
      } finally {
        state.loading = false
      }
    },
    otherKindHref(kind: string) {
      return graphHash(this.selectedUrl, kind)
    },
    typeHref(name: string) {
      return graphHash(name, 'Type')
    },
    sectionTitle(section: string) {
      return section.charAt(0).toUpperCase() + section.slice(1)
    },
    async loadMoreSearch() {
      const state = this.search
      // an advanced search's first page comes here too; a text search's is runSearch's
      if(state.loading || (state.loaded && !state.nextPageToken) || (!state.loaded && !state.query)) return
      state.loading = true
      state.error = ''
      try {
        const page = state.query ?
          await this.queryRecords(parseParamsString(state.text), state.nextPageToken) :
          await this.searchRecords(state.text, state.nextPageToken)
        if(state !== this.search) return
        this.addHits(page.hits)
        state.nextPageToken = page.nextPageToken
        state.loaded = true
      } catch(e) {
        if(state === this.search) state.error = errorMessage(e)
      } finally {
        state.loading = false
      }
    },
    addHits(hits: SearchHit[]) {
      const seen = new Set(this.search.hits.map(hit => `${hit.section}\n${hit.key}`))
      for(const hit of hits) {
        const id = `${hit.section}\n${hit.key}`
        if(!seen.has(id)) {
          seen.add(id)
          this.search.hits.push(hit)
        }
      }
      this.reportFoundTypes(this.typeHits())
    },
    typeHits() {
      return this.search.hits.filter(hit => hit.section == 'types').map(hit => hit.key)
    },
    sectionKind(section: string) {
      return KIND_FOR_SECTION[section] || section
    },
    selectUrl(url: string, kind = '') {
      if(!url) return
      // re-selecting what is already shown would only stack a duplicate history entry
      if(url == this.selectedUrl && (!kind || kind == this.selectedKind)) return
      window.location.hash = graphHash(url, kind)
    },
    toggleMaximized() {
      this.maximized = togglePaneMaximized()
    },
    back() {
      window.history.back()
    },
    home() {
      this.searchInput = ''
      window.location.hash = ''
    },
    overview() {
      this.request++
      this.loading = false
      this.error = ''
      this.selectedUrl = ''
      this.selectedKind = ''
      if(!this.counts && !this.countsError) this.loadCounts()
    },
    async loadCounts() {
      try {
        this.counts = await this.fetchSectionCounts()
      } catch(e) {
        this.countsError = errorMessage(e)
      }
    },
    async focus(url: string, kind = '') {
      const request = ++this.request
      const previous = `${this.selectedKind}:${this.selectedUrl}`
      this.selectedUrl = url
      this.error = ''
      // what the header shows while the record loads: the kind the link names
      this.requestedKind = kind

      const known = this.kindForUrl(url, kind)
      if(!known || this.atEdge(url, known)) {
        this.selectedKind = ''
        this.loading = true
        let graph: Graph | null = null
        let error = ''
        try {
          graph = await this.fetchGraph(url)
        } catch(e) {
          error = errorMessage(e)
        }
        if(request != this.request) return
        this.loading = false
        if(error && kind == 'Type' && isBuiltinType(url)) {
          // unfurl defines it (cloudmap_types.yaml); a cloudmap needn't record it
          graph = {roots: [{url, kind}], sections: {Types: {[url]: {kind, url, rels: {}}}}}
          error = ''
        }
        this.graph = graph
        this.error = error
      }

      this.selectedKind = this.kindForUrl(url, kind)
      if(!this.selectedKind && !this.error) {
        this.error = `Nothing in the cloudmap is at ${url}`
      }
      if(this.isType && previous != `Type:${url}`) this.loadType(url)
      if(this.selectedKind && previous != `${this.selectedKind}:${url}`) this.loadRecord(url, this.selectedKind)
    },
    async loadRecord(url: string, kind: string) {
      this.record = null
      this.recordError = ''
      try {
        const record = await this.fetchRecord(kind, url)
        if(this.selectedUrl == url && this.selectedKind == kind) this.record = record || null
      } catch(e) {
        if(this.selectedUrl == url && !(kind == 'Type' && isBuiltinType(url))) this.recordError = errorMessage(e)
      }
    },
    loadType(name: string) {
      this.typeTitle = ''
      this.typeRecords = emptyTypeRecords()
      this.fetchTypeRecord(name).then(record => {
        if(this.selectedUrl == name) this.typeTitle = record?.title || ''
      }).catch(() => {
        // the card still shows; the title falls back to the name
      })
      this.loadTypeRecords()
    },
    async loadTypeRecords() {
      const name = this.selectedUrl
      const state = this.typeRecords
      if(state.loading) return
      state.loading = true
      state.error = ''
      try {
        const page = await this.fetchTypeRecords(name, state.nextPageToken)
        state.records = [...state.records, ...page.records]
        state.nextPageToken = page.nextPageToken
        state.loaded = true
      } catch(e) {
        state.error = errorMessage(e)
      } finally {
        state.loading = false
      }
    },
    // a record the last walk reached but didn't walk on from: its card would
    // list references it never looked up, so walk again from it
    atEdge(url: string, kind: string) {
      if((this.graph?.roots || []).some(root => root.url == url)) return false
      const rels = this.nodeFor(url, kind)?.rels || {}
      return Object.values(rels).some(entries => (entries as RelationEntry[]).some(isUnloaded))
    },
    sectionFor(kind: string) {
      const sections = this.graph?.sections || {}
      // an unfurl older than its "Component": "Components" mapping files them under the kind itself
      return sections[SECTION_FOR_KIND[kind]] || sections[kind]
    },
    nodeFor(url: string, kind: string): GraphNode | null {
      if(!url || !kind) return null
      return this.sectionFor(kind)?.[url] || null
    },
    kindForUrl(url: string, preferred = ''): string {
      const matches: string[] = []
      Object.values(this.graph?.sections || {}).forEach(nodes => {
        const node = nodes?.[url]
        if(node?.kind) matches.push(node.kind)
      })
      if(preferred) return matches.includes(preferred) ? preferred : ''
      if(matches.includes(this.selectedKind)) return this.selectedKind
      return matches[0] || ''
    },
    relationGroupsFor(node: GraphNode | null) {
      const rels = node?.rels || {}
      return Object.entries(rels).map(([label, entries]) => ({
        label,
        entries: relationEntriesToItems(collapseSameUrl(label, (entries || []) as RelationEntry[])),
      }))
    },
    // a record's type is on the references to it -- the walk's root entry or
    // another record's -- not on its own node
    typeRefFor(url: string, kind: string): Json | undefined {
      const matches = (entry: Json) => entry?.url == url && (!entry.kind || entry.kind == kind) && entry.type_refs?.length
      const root = (this.graph?.roots || []).find(matches) as Json | undefined
      if(root) return root.type_refs[0]
      for(const nodes of Object.values(this.graph?.sections || {})) {
        for(const node of Object.values(nodes || {})) {
          for(const entries of Object.values(node.rels || {})) {
            const ref = (entries as RelationEntry[]).find(entry => typeof entry == 'object' && matches(entry)) as Json | undefined
            if(ref) return ref.type_refs[0]
          }
        }
      }
      return undefined
    },
    metaFor(node: GraphNode | null, kind: string) {
      const typeRef = node?.type_refs?.[0] || (node?.url ? this.typeRefFor(node.url as string, kind) : undefined)
      if(typeRef?.type) {
        const version = typeRef.constraints?.version
        return version ? `${typeRef.type} v${version}` : typeRef.type
      }
      return node?.kind || kind || ''
    },
    itemKind(item: Json) {
      if(item.kind) return item.kind
      // a bare type name (extends, a typeRef): opening it walks from the type
      if(item.type && !item.url) return 'Type'
      return ''
    },
    isUnloaded(item: Json) {
      return isUnloaded(item as RelationEntry)
    },
    itemMeta(item: Json) {
      if(item.meta) return item.meta
      if(item.type_refs?.length) {
        const typeRef = item.type_refs[0]
        const version = typeRef.constraints?.version
        return version ? `${typeRef.type} v${version}` : typeRef.type
      }
      return item.type || item.kind || ''
    },
    itemLabel(item: Json) {
      return item.label || item.url || item.type || ''
    },
    itemTargetUrl(item: Json) {
      if(item.missing) return ''
      if(item.url) return item.url
      // whether or not the walk reached it; a type the cloudmap doesn't hold
      // (a TOSCA builtin) opens to say so
      if(item.type) return item.type
      return ''
    },
    toggleGroup(label: string) {
      this.expanded[label] = !this.isExpanded(label)
    },
    isExpanded(label: string) {
      return this.expanded[label] !== false
    },
  },
})
</script>

<template>
  <gl-card class="cloud-graph-inspector gl-ml-7 gl-mr-7">
    <template #header>
      <div class="inspector-head">
        <div>
          <div class="inspector-kicker">Cloud Graph Inspector</div>
          <div class="title-row">
            <h2 class="inspector-title">{{ isOverview ? 'Cloudmap' : isSearch ? 'Search' : isBrowse ? sectionTitle(browse.text) : (selectedKind || requestedKind) }}</h2>
          </div>
        </div>
        <form class="search-form" role="search" @submit.prevent="submitSearch">
          <input
            v-model="searchInput"
            class="search-input"
            type="search"
            aria-label="Search the cloudmap"
            placeholder="Search the cloudmap by text or URL"
            data-testid="graph-search-input"
          >
          <button
            class="focus-back"
            :class="{'advanced-open': advancedOpen}"
            type="button"
            :aria-expanded="advancedOpen ? 'true' : 'false'"
            aria-controls="cloud-query-builder"
            data-testid="graph-advanced"
            @click="toggleAdvanced"
          >Advanced</button>
          <button class="focus-back" type="submit" data-testid="graph-search-submit">Search</button>
        </form>
        <div class="head-actions">
          <button v-if="depth > 0 && !isOverview" class="focus-back icon-button" data-testid="graph-back" @click="back">
            <span class="group-caret">←</span>
            <span>Back</span>
          </button>
          <button
            class="focus-back icon-button"
            :title="maximized ? 'Restore' : 'Maximize'"
            :aria-label="maximized ? 'Restore the chart' : 'Maximize'"
            :aria-pressed="maximized ? 'true' : 'false'"
            data-testid="graph-maximize"
            @click="toggleMaximized"
          ><gl-icon :name="maximized ? 'minimize' : 'maximize'" :size="16" /></button>
          <button v-if="!isOverview" class="focus-back icon-button" title="Home: the chart's overview" data-testid="graph-home" @click="home">
            <gl-icon name="home" :size="16" />
            <span>Home</span>
          </button>
        </div>
      </div>
    </template>

    <cloud-query-builder
      v-show="advancedOpen"
      id="cloud-query-builder"
      :query="builderQuery"
      :text="searchInput.trim()"
      :note="builderNote"
      :recent="recentQueries"
      @change="onQueryChange"
      @clear-recent="clearRecent"
    />

    <div class="inspector-body">
      <div v-if="searchHint" class="inspector-status" data-testid="graph-search-hint">{{ searchHint }}</div>

      <div v-if="isSearch" class="relation-stack" data-testid="graph-search-results">
        <div v-if="search.error" class="inspector-status error" data-testid="graph-search-error">{{ search.error }}</div>
        <div v-else-if="search.loaded && !search.hits.length" class="inspector-status" data-testid="graph-search-empty">{{ search.query ? 'Nothing in the cloudmap matches this search' : `Nothing in the cloudmap matches “${search.text}”` }}</div>
        <div v-for="group in searchGroups" :key="group.section" class="relation-group">
          <button class="group-toggle" @mousedown.prevent :aria-expanded="isExpanded(`search:${group.section}`) ? 'true' : 'false'" @click="toggleGroup(`search:${group.section}`)">
            <gl-icon class="group-chevron" :name="isExpanded(`search:${group.section}`) ? 'chevron-down' : 'chevron-right'" :size="16" />
            <span class="group-label">{{ group.section }} <span class="group-count">({{ group.hits.length }}{{ search.nextPageToken ? '+' : '' }})</span></span>
          </button>
          <div v-if="isExpanded(`search:${group.section}`)" class="group-body">
            <button
              v-for="hit in group.hits"
              :key="hit.key"
              class="node-row clickable"
              data-testid="graph-search-hit"
              @click="selectUrl(hit.key, sectionKind(hit.section))"
            >
              <div class="node-main">
                <span class="node-label">{{ hit.title || hit.key }}</span>
                <span v-if="hit.title" class="node-key">{{ hit.key }}</span>
              </div>
            </button>
          </div>
        </div>
        <div v-if="search.loading" class="inspector-status">Searching…</div>
        <button
          v-else-if="search.nextPageToken"
          class="focus-back load-more"
          data-testid="graph-search-more"
          @click="loadMoreSearch"
        >Load more</button>
      </div>

      <div v-else-if="isBrowse" class="relation-stack" data-testid="graph-section">
        <div v-if="browse.error" class="inspector-status error">{{ browse.error }}</div>
        <div v-else-if="browse.loaded && !browse.hits.length" class="inspector-status">The cloudmap has no {{ browse.text }}</div>
        <div v-if="browse.hits.length" class="relation-group">
          <div class="group-body">
            <button
              v-for="hit in browse.hits"
              :key="hit.key"
              class="node-row clickable"
              data-testid="graph-section-record"
              @click="selectUrl(hit.key, sectionKind(hit.section))"
            >
              <div class="node-main">
                <span class="node-label">{{ hit.title || hit.key }}</span>
                <span v-if="hit.title" class="node-key">{{ hit.key }}</span>
              </div>
            </button>
          </div>
        </div>
        <div v-if="browse.loading" class="inspector-status">Loading…</div>
        <button
          v-else-if="browse.nextPageToken"
          class="focus-back load-more"
          data-testid="graph-section-more"
          @click="loadMoreBrowse"
        >Load more ({{ browse.hits.length }} of {{ counts?.[browse.text] ?? '?' }})</button>
      </div>

      <div v-else-if="isOverview" class="overview" data-testid="graph-overview">
        <p v-if="hasChart" class="overview-hint">Select a type on the chart to see its records.</p>
        <p v-if="countLinks.length" class="overview-counts" data-testid="graph-counts">This cloudmap holds
          <span v-for="(link, index) in countLinks" :key="link.section"><a :href="link.href" data-testid="graph-count">{{ link.text }}</a>{{ index == countLinks.length - 1 ? '.' : index == countLinks.length - 2 ? ' and ' : ', ' }}</span>
        </p>
        <p v-else-if="countsError" class="inspector-status error" data-testid="graph-counts-error">{{ countsError }}</p>
      </div>

      <template v-else>
        <div class="focus-header">
          <div class="focus-url">
            <div v-if="recordTitle" class="focus-title" data-testid="graph-title">{{ recordTitle }}</div>
            <div class="focus-key-row">
              <span class="focus-key">{{ selectedUrl }}</span>
              <span v-if="typeKind" class="kind-chip" data-testid="graph-type-kind">{{ typeKind }}</span>
            </div>
            <div v-if="recordDescription" class="record-description" data-testid="graph-description">{{ recordDescription }}</div>
            <div v-if="otherKinds.length" class="other-kinds" data-testid="graph-other-kinds">
              Also at this URL:
              <a v-for="kind in otherKinds" :key="kind" :href="otherKindHref(kind)" class="other-kind">{{ kind }}</a>
            </div>
          </div>
        </div>
        <div v-if="recordTypes.length" class="record-types" data-testid="graph-record-types">
          <a
            v-for="type in recordTypes"
            :key="type.name"
            :href="typeHref(type.name)"
            class="focus-url record-type"
            data-testid="graph-record-type"
          >
            <span class="focus-title"><span class="record-type-label">type:</span><span class="record-type-name">{{ type.title }}</span><span v-if="type.constraint" class="record-type-constraint">{{ type.constraint }}</span></span>
            <span class="focus-key">{{ type.name }}</span>
          </a>
        </div>

        <div v-if="loading" class="inspector-status">Loading…</div>
        <div v-else-if="error" class="inspector-status error" data-testid="graph-error">{{ error }}</div>

        <div v-else class="relation-stack">
          <div v-if="graph?.truncated" class="inspector-status" data-testid="graph-truncated">
            Some records around this one weren't loaded; those listed as not loaded open with their own.
          </div>
          <div v-for="group in relationGroups" :key="group.label" class="relation-group">
            <button class="group-toggle" @mousedown.prevent :aria-expanded="isExpanded(group.label) ? 'true' : 'false'" @click="toggleGroup(group.label)">
              <gl-icon class="group-chevron" :name="isExpanded(group.label) ? 'chevron-down' : 'chevron-right'" :size="16" />
              <span class="group-label">{{ group.label }} <span class="group-count">({{ group.entries.length }})</span></span>
            </button>

            <div v-if="isExpanded(group.label)" class="group-body">
              <component
                v-for="item in group.entries"
                :key="item._id"
                :is="itemTargetUrl(item) ? 'button' : 'div'"
                class="node-row"
                :class="{ clickable: !!itemTargetUrl(item) }"
                @click="itemTargetUrl(item) && selectUrl(itemTargetUrl(item), itemKind(item))"
              >
                <div class="node-main">
                  <span class="node-label">{{ itemLabel(item) }}</span>
                </div>
                <div class="node-meta">
                  <span v-if="itemMeta(item)" class="node-type">{{ itemMeta(item) }}</span>
                  <span v-if="item.missing" class="node-state missing">Missing</span>
                  <span v-else-if="isUnloaded(item)" class="node-state unloaded" title="Not in the part of the cloudmap loaded for this card: open it to load it">Not loaded</span>
                </div>
              </component>
            </div>
          </div>

          <div v-if="fields.length || recordError" class="relation-group" data-testid="graph-fields">
            <button class="group-toggle" @mousedown.prevent :aria-expanded="isExpanded('other fields') ? 'true' : 'false'" @click="toggleGroup('other fields')">
              <gl-icon class="group-chevron" :name="isExpanded('other fields') ? 'chevron-down' : 'chevron-right'" :size="16" />
              <span class="group-label">other fields <span class="group-count">({{ fields.length }})</span></span>
            </button>
            <div v-if="isExpanded('other fields')" class="group-body">
              <div v-if="recordError" class="inspector-status error">{{ recordError }}</div>
              <div v-for="field in fields" :key="field.name" class="field-row" data-testid="graph-field">
                <span class="field-name">{{ field.name }}</span>
                <pre v-if="field.block" class="field-block">{{ field.value }}</pre>
                <span v-else class="field-value">{{ field.value }}</span>
              </div>
            </div>
          </div>
          <div v-if="isType" class="relation-group" data-testid="graph-type-records">
            <button class="group-toggle" @mousedown.prevent :aria-expanded="isExpanded(typeRecordsGroup) ? 'true' : 'false'" @click="toggleGroup(typeRecordsGroup)">
              <gl-icon class="group-chevron" :name="isExpanded(typeRecordsGroup) ? 'chevron-down' : 'chevron-right'" :size="16" />
              <span class="group-label">{{ typeRecordsGroup }} <span v-if="typeRecords.loaded" class="group-count">({{ typeRecords.records.length }}{{ typeRecords.nextPageToken ? '+' : '' }})</span></span>
            </button>
            <div v-if="isExpanded(typeRecordsGroup)" class="group-body">
              <button
                v-for="item in typeRecordItems"
                :key="item._id"
                class="node-row clickable"
                data-testid="graph-type-record"
                @click="selectUrl(item.url, item.kind)"
              >
                <div class="node-main">
                  <span class="node-label">{{ item.label }}</span>
                </div>
                <div class="node-meta">
                  <span class="node-type">{{ item.meta }}</span>
                </div>
              </button>
              <div v-if="typeRecords.error" class="inspector-status error">{{ typeRecords.error }}</div>
              <div v-else-if="typeRecords.loaded && !typeRecords.records.length" class="inspector-status">Nothing in the cloudmap is typed with it</div>
              <div v-if="typeRecords.loading" class="inspector-status">Loading…</div>
              <button
                v-else-if="typeRecords.nextPageToken"
                class="focus-back load-more"
                data-testid="graph-type-records-more"
                @click="loadTypeRecords"
              >Load more</button>
            </div>
          </div>
        </div>
      </template>
    </div>
  </gl-card>
</template>

<style scoped>
/* the card grows with its records; the pane around it scrolls */
.cloud-graph-inspector :deep(.gl-card-body) {
  padding: 0;
}

.inspector-head {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  align-items: center;
}

.inspector-kicker {
  color: #247b7d;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  gl-flex-wrap: wrap;
}

.inspector-title {
  margin: 0.15rem 0 0;
  font-size: 1.45rem;
}

.overview {
  padding: 0.4rem 0.2rem;
}

.overview-hint {
  margin: 0 0 0.4rem;
  font-size: 1rem;
  font-weight: 600;
}

.overview-counts {
  margin: 0;
  color: var(--gl-text-color-subtle);
}

.focus-title {
  font-family: var(--default-sans-serif-font, sans-serif);
  font-weight: 700;
  color: var(--gl-text-color-default);
  margin-bottom: 0.15rem;
}

.inspector-body {
  padding: 0.75rem 0.9rem 1rem;
  background: var(--gl-background-color-default);
}

.focus-header {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  margin-bottom: 0.7rem;
}

.focus-back {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  flex: none;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 10px;
  background: var(--gl-background-color-subtle);
  color: var(--gl-text-color-link);
  font-size: 0.88rem;
  font-weight: 700;
  padding: 0.65rem 0.8rem;
}

.focus-back:hover {
  background: var(--gl-background-color-strong);
}

.focus-url {
  flex: 1 1 auto;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 10px;
  background: var(--gl-background-color-subtle);
  /* the record shown, not a link: only rows that open a record are link-coloured */
  color: var(--gl-text-color-default);
  font-family: var(--default-mono-font, monospace);
  font-size: 0.88rem;
  padding: 0.65rem 0.8rem;
  text-align: left;
  overflow-wrap: anywhere;
}

.relation-stack {
  display: grid;
  gap: 0.65rem;
}

.relation-group {
  border: 1px solid var(--gl-border-color-default);
  border-radius: 12px;
  overflow: hidden;
  background: var(--gl-background-color-default);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.04);
}

.group-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  border: 0;
  /* strong, not subtle: subtle is all but the card's own white in light mode */
  background: var(--gl-background-color-strong);
  color: inherit;
  padding: 0.6rem 0.8rem;
  text-align: left;
}

.group-label {
  font-weight: 700;
  color: var(--gl-text-color-default);
  font-size: 0.9rem;
}

.group-caret {
  color: #247b7d;
  font-size: 1rem;
}

/* a collapsed group is easy to miss behind a small triangle */
.group-chevron {
  flex: none;
  color: var(--gl-text-color-default);
}

/* a header is a button, so Tab and Enter work it; a mouse press doesn't
   focus it (@mousedown.prevent), and the keyboard's ring is drawn inside it,
   since the group's rounded box clips anything outside */
.group-toggle:focus {
  outline: none;
  box-shadow: none;
}

.group-toggle:focus-visible {
  box-shadow: inset 0 0 0 2px var(--gl-focus-ring-outer-color);
}

.group-toggle:hover {
  background: var(--gl-background-color-strong);
}

.group-count {
  color: var(--gl-text-color-subtle);
  font-weight: 400;
}

.group-kind-meta {
  margin-left: auto;
  color: #247b7d;
  font-size: 0.84rem;
  font-weight: 700;
}

.group-body {
  display: grid;
}

.subgroup {
  border-top: 1px solid var(--gl-border-color-default);
}

.subgroup-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  border: 0;
  border-top: 1px solid var(--gl-border-color-default);
  background: var(--gl-background-color-subtle);
  color: inherit;
  padding: 0.52rem 0.8rem;
  text-align: left;
}

.subgroup:first-child .subgroup-toggle {
  border-top: 0;
}

.node-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
  border: 0;
  border-top: 1px solid var(--gl-border-color-default);
  background: var(--gl-background-color-default);
  padding: 0.6rem 0.8rem;
  text-align: left;
  /* a button sizes to its text; a long key has to wrap inside the card */
  width: 100%;
  min-width: 0;
}

.field-row {
  display: grid;
  grid-template-columns: minmax(8rem, 14rem) 1fr;
  gap: 0.75rem;
  padding: 0.45rem 0.8rem;
  border-top: 1px solid var(--gl-border-color-default);
  align-items: baseline;
}

.field-name {
  color: var(--gl-text-color-subtle);
  font-family: var(--default-mono-font, monospace);
  font-size: 0.8rem;
  overflow-wrap: anywhere;
}

.field-value {
  color: var(--gl-text-color-default);
  overflow-wrap: anywhere;
}

.field-block {
  margin: 0;
  max-height: 16rem;
  overflow: auto;
  font-size: 0.78rem;
  color: var(--gl-text-color-default);
  background: var(--gl-background-color-subtle);
  border-radius: 6px;
  padding: 0.4rem 0.6rem;
}

.focus-key-row {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
}

.kind-chip {
  flex: none;
  padding: 0.1rem 0.7rem;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 999px;
  background: var(--gl-background-color-strong);
  color: var(--gl-text-color-default);
  font-family: var(--default-sans-serif-font, sans-serif);
  font-size: 0.85rem;
  line-height: 1.4;
}

.record-types {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  margin-bottom: 0.7rem;
}

.record-type {
  display: flex;
  flex-direction: column;
  flex: 1 1 18rem;
  text-decoration: none;
}

.record-type:hover .focus-key,
.record-type:focus-visible .focus-key {
  text-decoration: underline;
}

.record-type .focus-key {
  color: var(--gl-text-color-link);
}

.record-type-label {
  color: var(--gl-text-color-subtle);
  font-weight: 400;
  margin-right: 0.4em;
}

.record-description {
  margin-top: 0.35rem;
  color: var(--gl-text-color-default);
  font-family: var(--default-sans-serif-font, sans-serif);
  font-size: 0.9rem;
  overflow-wrap: anywhere;
}

.other-kinds {
  margin-top: 0.35rem;
  color: var(--gl-text-color-subtle);
  font-family: var(--default-sans-serif-font, sans-serif);
  font-size: 0.85rem;
}

.other-kind {
  margin-left: 0.4em;
}

.record-type-constraint {
  color: var(--gl-text-color-subtle);
  font-weight: 400;
  margin-left: 0.4em;
}

/* a row that opens another record reads as a link; the rest stay plain text */
.node-key {
  color: var(--gl-text-color-subtle);
  font-family: var(--default-mono-font, monospace);
  font-size: 0.78rem;
  overflow-wrap: anywhere;
}

.search-form {
  display: flex;
  gap: 0.5rem;
  /* between the title and the actions; a full-width box on a wide screen
     reads as a page header, not a search */
  flex: 1 1 18rem;
  max-width: 32rem;
  margin: 0 0 0 auto;
}

.head-actions {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}

.icon-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.35rem;
}

.advanced-open {
  border-color: #247b7d;
  background: var(--gl-background-color-strong);
}

.search-input {
  flex: 1 1 auto;
  min-width: 0;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 10px;
  background: var(--gl-background-color-default);
  color: var(--gl-text-color-default);
  padding: 0.55rem 0.8rem;
}

.node-row.clickable .node-label {
  color: var(--gl-text-color-link);
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, currentColor 35%, transparent);
  text-underline-offset: 0.2em;
}

.node-row.clickable:hover .node-label,
.node-row.clickable:focus-visible .node-label {
  text-decoration-color: currentColor;
}

.node-row.clickable:hover {
  background: var(--gl-background-color-strong);
}

.node-main,
.node-meta {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}

.node-label {
  color: var(--gl-text-color-default);
  font-family: var(--default-mono-font, monospace);
  font-size: 0.86rem;
  overflow-wrap: anywhere;
}

.node-type {
  color: #247b7d;
  font-size: 0.84rem;
  font-weight: 700;
  text-align: right;
}

.node-state {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  text-align: right;
}

.node-state.missing {
  color: var(--gl-text-color-warning);
}

.node-state.unloaded {
  color: var(--gl-text-color-subtle);
}

.inspector-status {
  padding: 0.8rem;
  color: var(--gl-text-color-subtle);
}

.inspector-status.error {
  color: var(--gl-text-color-danger);
}

.load-more {
  align-self: flex-start;
  margin: 0.6rem 0.8rem;
}

@media (max-width: 900px) {
  .inspector-body {
    padding-left: 1rem;
    padding-right: 1rem;
  }

  .node-row {
    flex-direction: column;
  }

  .node-type,
  .node-state {
    text-align: left;
  }
}

/* a phone: the card takes the pane's width, and the search goes below the title */
@media (max-width: 700px) {
  .cloud-graph-inspector {
    margin-left: 0 !important;
    margin-right: 0 !important;
  }

  .head-actions {
    margin-left: auto;
  }

  .search-form {
    order: 1;
    flex: 1 1 100%;
    flex-wrap: wrap;
    max-width: none;
  }

  .search-input {
    flex-basis: 100%;
  }
}
</style>
