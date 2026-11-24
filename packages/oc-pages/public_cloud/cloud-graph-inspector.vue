<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import { GlBadge, GlCard } from '@gitlab/ui'
import {fetchGraph, fetchInstantiations} from './graph-data'
import type {Graph, GraphNode, InstantiationPage, RelationEntry} from './graph-data'

type Json = Record<string, any>

const SECTION_FOR_KIND: Record<string, string> = {
  Repository: 'Repositories',
  Artifact: 'Artifacts',
  Component: 'Components',
  Instantiation: 'Instantiations',
  Service: 'Services',
  Type: 'Types',
}

function decodeHashUrl(value: string) {
  try {
    return decodeURIComponent(value)
  } catch(e) {
    // a hand-edited hash can hold malformed escapes -- take it literally rather than throw
    return value
  }
}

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

export default defineComponent({
  name: 'CloudGraphInspector',
  components: {
    GlBadge,
    GlCard,
  },
  props: {
    fetchGraph: {
      type: Function as PropType<(url: string) => Promise<Graph>>,
      default: fetchGraph,
    },
    fetchInstantiations: {
      type: Function as PropType<(pageToken?: string) => Promise<InstantiationPage>>,
      default: fetchInstantiations,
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
      instantiations: [] as string[],
      nextPageToken: undefined as string | undefined,
      instantiationsLoaded: false,
      loadingInstantiations: false,
      instantiationsError: '',
      // a group missing here is expanded
      expanded: {} as Record<string, boolean>,
      selectedUrl: '',
      selectedKind: '',
    }
  },
  computed: {
    isOverview() {
      return !this.selectedUrl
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
  },
  created() {
    this.restoreFromLocation()
    window.addEventListener('popstate', this.onPopState)
  },
  beforeUnmount() {
    window.removeEventListener('popstate', this.onPopState)
  },
  methods: {
    stateFor(url: string, kind: string) {
      return { selectedUrl: url, selectedKind: kind || '' }
    },
    selectUrl(url: string, kind = '') {
      if(!url) return
      // re-selecting what is already shown would only stack duplicate history entries
      if(url == this.selectedUrl && (!kind || kind == this.selectedKind)) return

      window.history.pushState(this.stateFor(url, kind), '', `#graph=${encodeURIComponent(url)}`)
      this.focus(url, kind)
    },
    showOverview() {
      if(this.isOverview) return

      window.history.pushState(this.stateFor('', ''), '', '#graph=')
      this.overview()
    },
    onPopState(event: PopStateEvent) {
      const state = event.state
      if(state?.selectedUrl) {
        this.focus(state.selectedUrl, state.selectedKind)
        return
      }

      this.restoreFromLocation()
    },
    restoreFromLocation() {
      const match = (window.location.hash || '').match(/graph=([^&]+)/)
      const url = match? decodeHashUrl(match[1]): ''
      if(url) this.focus(url)
      else this.overview()
    },
    overview() {
      this.request++
      this.loading = false
      this.error = ''
      this.selectedUrl = ''
      this.selectedKind = ''
      if(!this.instantiationsLoaded) this.loadInstantiations()
    },
    async focus(url: string, kind = '') {
      const request = ++this.request
      this.selectedUrl = url
      this.error = ''

      if(!this.kindForUrl(url, kind)) {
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
    },
    async loadInstantiations() {
      if(this.loadingInstantiations) return
      this.loadingInstantiations = true
      this.instantiationsError = ''
      try {
        const page = await this.fetchInstantiations(this.nextPageToken)
        this.instantiations = [...this.instantiations, ...page.keys]
        this.nextPageToken = page.nextPageToken
        this.instantiationsLoaded = true
      } catch(e) {
        this.instantiationsError = errorMessage(e)
      } finally {
        this.loadingInstantiations = false
      }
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
      if(preferred && matches.includes(preferred)) return preferred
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
      if(item.type && this.graph?.sections?.Types?.[item.type]) return 'Type'
      return ''
    },
    itemMeta(item: Json) {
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
      if(item.type && this.graph?.sections?.Types?.[item.type]) return item.type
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
            <h2 class="inspector-title" :class="{ 'overview-title': isOverview }">{{ isOverview ? 'Instantiations' : (selectedKind || 'Record') }}</h2>
            <gl-badge v-if="!isOverview && selectedMeta" variant="info">{{ selectedMeta }}</gl-badge>
            <gl-badge v-if="!isOverview && availableKinds.length > 1">{{ availableKinds.join(' / ') }}</gl-badge>
          </div>
        </div>
      </div>
    </template>

    <div class="inspector-body">
      <div v-if="isOverview" class="relation-stack">
        <div v-if="instantiationsError" class="inspector-status error" data-testid="graph-instantiations-error">{{ instantiationsError }}</div>
        <div v-else-if="instantiationsLoaded && !instantiations.length" class="inspector-status">No instantiations in the cloudmap</div>

        <div v-if="instantiations.length" class="relation-group">
          <button
            v-for="key in instantiations"
            :key="key"
            class="node-row clickable instantiation-row"
            @click="selectUrl(key, 'Instantiation')"
          >
            <div class="node-main">
              <span class="node-label">{{ key }}</span>
            </div>
          </button>
        </div>

        <div v-if="loadingInstantiations" class="inspector-status">Loading…</div>
        <button
          v-else-if="nextPageToken"
          class="focus-back load-more"
          data-testid="graph-load-more"
          @click="loadInstantiations"
        >Load more</button>
      </div>

      <template v-else>
        <div class="focus-header">
          <button class="focus-back" @click="showOverview">
            <span class="group-caret">←</span>
            <span>Overview</span>
          </button>
          <div class="focus-url">{{ selectedUrl }}</div>
        </div>

        <div v-if="loading" class="inspector-status">Loading…</div>
        <div v-else-if="error" class="inspector-status error" data-testid="graph-error">{{ error }}</div>

        <div v-else class="relation-stack">
          <div v-for="group in relationGroups" :key="group.label" class="relation-group">
            <button class="group-toggle" @click="toggleGroup(group.label)">
              <span class="group-caret">{{ isExpanded(group.label) ? '▾' : '▸' }}</span>
              <span class="group-label">{{ group.label }}</span>
              <span class="group-count">{{ group.entries.length }}</span>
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
                </div>
              </component>
            </div>
          </div>
        </div>
      </template>
    </div>
  </gl-card>
</template>

<style scoped>
.cloud-graph-inspector {
  height: 100%;
}

.cloud-graph-inspector :deep(.gl-card-body) {
  height: 100%;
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

.overview-title {
  font-size: 1rem;
  font-weight: 600;
  color: var(--gl-text-color-default);
  font-family: var(--default-mono-font, monospace);
  overflow-wrap: anywhere;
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
  color: var(--gl-text-color-link);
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

.group-count {
  margin-left: auto;
  color: var(--gl-text-color-subtle);
  font-size: 0.88rem;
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
