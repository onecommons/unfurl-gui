<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import { GlBadge, GlCard, GlIcon } from '@gitlab/ui'
import {fetchGraph, fetchSectionCounts, findKey, isUnloaded, looksLikeKey, searchable, searchRecords, SEARCH_SECTIONS} from './graph-data'
import type {Graph, GraphNode, RelationEntry, SearchHit} from './graph-data'
import {fetchTypeRecord, fetchTypeRecords} from './cloudmap-catalog'
import type {TypeRecord} from './cloudmap-catalog'
import {graphHash, graphLocation, paneDepth, searchHash, searchLocation} from './pane-history'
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

function relationEntriesToItems(entries: RelationEntry[] | undefined): Json[] {
  return (entries || []).map((entry, index) => {
    const normalized = typeof entry === 'string' ? { type: entry } : entry
    return {
      ...normalized,
      _id: `${normalized.url || normalized.type || normalized.label || 'entry'}-${index}`,
    }
  })
}

function emptySearch(text = '') {
  return {text, hits: [] as SearchHit[], nextPageToken: undefined as string | undefined, loaded: false, loading: false, error: ''}
}

function emptyTypeRecords() {
  return {records: [] as TypeRecord[], nextPageToken: undefined as string | undefined, loaded: false, loading: false, error: ''}
}

export default defineComponent({
  name: 'CloudGraphInspector',
  components: {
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
    searchRecords: {
      type: Function as PropType<typeof searchRecords>,
      default: searchRecords,
    },
    findKey: {
      type: Function as PropType<typeof findKey>,
      default: findKey,
    },
    // told the types a search found, for the chart to mark; [] when it ends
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
      maximized: isPaneMaximized(),
    }
  },
  computed: {
    isSearch(): boolean {
      return this.searching
    },
    isOverview(): boolean {
      return !this.selectedUrl && !this.isSearch
    },
    searchGroups(): {section: string, hits: SearchHit[]}[] {
      const bySection: Record<string, SearchHit[]> = {}
      for(const hit of this.search.hits) (bySection[hit.section] ||= []).push(hit)
      const order = [...SEARCH_SECTIONS, ...Object.keys(bySection).filter(s => !SEARCH_SECTIONS.includes(s))]
      return order.filter(section => bySection[section]).map(section => ({section, hits: bySection[section]}))
    },
    availableKinds() {
      return (this.graph?.roots || [])
        .filter(root => root.url === this.selectedUrl)
        .map(root => root.kind)
    },
    selectedNode(): GraphNode | null {
      return this.nodeFor(this.selectedUrl, this.selectedKind)
    },
    relationGroups() {
      return this.relationGroupsFor(this.selectedNode)
    },
    selectedMeta() {
      return this.metaFor(this.selectedNode, this.selectedKind)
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
    countsText(): string {
      if(!this.counts) return ''
      const parts = SECTION_NOUNS
        .filter(([section]) => this.counts![section])
        .map(([section, one, many]) => `${this.counts![section]} ${this.counts![section] == 1 ? one : many}`)
      if(parts.length < 2) return parts.join('')
      return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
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
      const text = searchLocation()
      if(text) {
        this.runSearch(text)
        return
      }
      if(this.isSearch) this.endSearch()
      const {url, kind} = graphLocation()
      if(url) this.focus(url, kind)
      else this.overview()
    },
    submitSearch() {
      const text = this.searchInput.trim()
      this.searchHint = ''
      if(!text) return
      if(!searchable(text) && !looksLikeKey(text)) {
        this.searchHint = 'Search for at least 3 letters or digits in a row'
        return
      }
      if(text == this.search.text && this.searching) return
      window.location.hash = searchHash(text)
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
      if(text == this.search.text && !this.search.error && (this.search.loaded || this.search.loading)) {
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
    async loadMoreSearch() {
      const {text, nextPageToken} = this.search
      if(!nextPageToken || this.search.loading) return
      this.search.loading = true
      try {
        const page = await this.searchRecords(text, nextPageToken)
        if(text != this.search.text) return
        this.addHits(page.hits)
        this.search.nextPageToken = page.nextPageToken
      } catch(e) {
        this.search.error = errorMessage(e)
      } finally {
        this.search.loading = false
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
        this.graph = graph
        this.error = error
      }

      this.selectedKind = this.kindForUrl(url, kind)
      if(!this.selectedKind && !this.error) {
        this.error = `Nothing in the cloudmap is at ${url}`
      }
      if(this.isType && previous != `Type:${url}`) this.loadType(url)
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
        entries: relationEntriesToItems(entries as RelationEntry[]),
      }))
    },
    metaFor(node: GraphNode | null, kind: string) {
      const typeRef = node?.type_refs?.[0]
      return typeRef?.type || node?.kind || kind || ''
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
            <h2 class="inspector-title">{{ isOverview ? 'Cloudmap' : isSearch ? 'Search' : (selectedKind || 'Record') }}</h2>
            <gl-badge v-if="!isOverview && selectedMeta && selectedMeta != selectedKind" variant="info">{{ selectedMeta }}</gl-badge>
            <gl-badge v-if="!isOverview && availableKinds.length > 1">{{ availableKinds.join(' / ') }}</gl-badge>
          </div>
        </div>
        <div class="head-actions">
          <button
            class="focus-back icon-button"
            :title="maximized ? 'Restore' : 'Maximize'"
            :aria-label="maximized ? 'Restore the chart' : 'Maximize'"
            :aria-pressed="String(maximized)"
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

    <div class="inspector-body">
      <form class="search-form" role="search" @submit.prevent="submitSearch">
        <input
          v-model="searchInput"
          class="search-input"
          type="search"
          aria-label="Search the cloudmap"
          placeholder="Search the cloudmap by text or URL"
          data-testid="graph-search-input"
        >
        <button class="focus-back" type="submit" data-testid="graph-search-submit">Search</button>
      </form>
      <div v-if="searchHint" class="inspector-status" data-testid="graph-search-hint">{{ searchHint }}</div>

      <div v-if="isSearch" class="relation-stack" data-testid="graph-search-results">
        <div v-if="depth > 0" class="focus-header">
          <button class="focus-back" data-testid="graph-back" @click="back">
            <span class="group-caret">←</span>
            <span>Back</span>
          </button>
        </div>
        <div v-if="search.error" class="inspector-status error" data-testid="graph-search-error">{{ search.error }}</div>
        <div v-else-if="search.loaded && !search.hits.length" class="inspector-status" data-testid="graph-search-empty">Nothing in the cloudmap matches “{{ search.text }}”</div>
        <div v-for="group in searchGroups" :key="group.section" class="relation-group">
          <button class="group-toggle" :aria-expanded="String(isExpanded(`search:${group.section}`))" @click="toggleGroup(`search:${group.section}`)">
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

      <div v-else-if="isOverview" class="overview" data-testid="graph-overview">
        <p class="overview-hint">Select a type on the chart to see its records.</p>
        <p v-if="countsText" class="overview-counts" data-testid="graph-counts">This cloudmap holds {{ countsText }}.</p>
        <p v-else-if="countsError" class="inspector-status error" data-testid="graph-counts-error">{{ countsError }}</p>
      </div>

      <template v-else>
        <div class="focus-header">
          <button v-if="depth > 0" class="focus-back" data-testid="graph-back" @click="back">
            <span class="group-caret">←</span>
            <span>Back</span>
          </button>
          <div class="focus-url">
            <div v-if="isType && typeTitle" class="focus-title" data-testid="graph-title">{{ typeTitle }}</div>
            <div class="focus-key">{{ selectedUrl }}</div>
          </div>
        </div>

        <div v-if="loading" class="inspector-status">Loading…</div>
        <div v-else-if="error" class="inspector-status error" data-testid="graph-error">{{ error }}</div>

        <div v-else class="relation-stack">
          <div v-if="graph?.truncated" class="inspector-status" data-testid="graph-truncated">
            Some records around this one weren't loaded; those listed as not loaded open with their own.
          </div>
          <div v-for="group in relationGroups" :key="group.label" class="relation-group">
            <button class="group-toggle" :aria-expanded="String(isExpanded(group.label))" @click="toggleGroup(group.label)">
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

          <div v-if="isType" class="relation-group" data-testid="graph-type-records">
            <button class="group-toggle" :aria-expanded="String(isExpanded(typeRecordsGroup))" @click="toggleGroup(typeRecordsGroup)">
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
  justify-content: space-between;
  gap: 1rem;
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
  border: 1px solid rgba(36, 123, 125, 0.16);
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
  border: 1px solid rgba(36, 123, 125, 0.16);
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
  border: 1px solid rgba(36, 123, 125, 0.12);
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
  background: var(--gl-background-color-subtle);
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
  border-top: 1px solid rgba(36, 123, 125, 0.08);
}

.subgroup-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  border: 0;
  border-top: 1px solid rgba(36, 123, 125, 0.06);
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
  border-top: 1px solid rgba(36, 123, 125, 0.08);
  background: var(--gl-background-color-default);
  padding: 0.6rem 0.8rem;
  text-align: left;
  /* a button sizes to its text; a long key has to wrap inside the card */
  width: 100%;
  min-width: 0;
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
  margin-bottom: 0.7rem;
  /* a full-width box on a wide screen reads as a page header, not a search */
  max-width: 40rem;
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
</style>
