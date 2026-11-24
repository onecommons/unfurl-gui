<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {GlCard} from '@gitlab/ui'
import {fetchTypeRecord, fetchTypeRecords} from './cloudmap-catalog'
import type {TypeRecord} from './cloudmap-catalog'

type Fetch = typeof fetchTypeRecords
type FetchType = typeof fetchTypeRecord

// how the sections /cloudmap returns read as headings
const SECTION_TITLES: Record<string, string> = {
  services: 'Services',
  instantiations: 'Instantiations',
  artifacts: 'Artifacts',
  components: 'Components',
  repositories: 'Repositories',
  types: 'Type',
}

// the records of the type selected on the cloud chart, each a way into the graph
export default defineComponent({
  name: 'TypeRecords',
  components: {GlCard},
  props: {
    typeName: {type: String, required: true},
    fetchRecords: {type: Function as PropType<Fetch>, default: fetchTypeRecords},
    fetchType: {type: Function as PropType<FetchType>, default: fetchTypeRecord},
  },
  data() {
    return {
      typeRecord: undefined as TypeRecord | undefined,
      typeLoaded: false,
      records: [] as TypeRecord[],
      nextPageToken: undefined as string | undefined,
      loaded: false,
      loading: false,
      error: '',
    }
  },
  computed: {
    name(): string {
      return this.typeName.split('@')[0]
    },
    title(): string | undefined {
      const title = this.typeRecord?.title
      return title && title != this.name ? title : undefined
    },
    sections(): {name: string, title: string, records: TypeRecord[]}[] {
      const bySection: Record<string, TypeRecord[]> = {}
      const all = this.typeRecord ? [this.typeRecord, ...this.records] : this.records
      for(const record of all) (bySection[record.section] ||= []).push(record)
      return Object.entries(bySection).map(([name, records]) => ({name, title: SECTION_TITLES[name] || name, records}))
    },
  },
  created() {
    this.load()
    this.fetchType(this.typeName).then(record => {
      this.typeRecord = record
    }).catch(() => {
      // the records still list; the header falls back to the name
    }).finally(() => {
      this.typeLoaded = true
    })
  },
  methods: {
    async load() {
      if(this.loading) return
      this.loading = true
      this.error = ''
      try {
        const page = await this.fetchRecords(this.typeName, this.nextPageToken)
        this.records = [...this.records, ...page.records]
        this.nextPageToken = page.nextPageToken
        this.loaded = true
      } catch(e) {
        this.error = e instanceof Error ? e.message : String(e)
      } finally {
        this.loading = false
      }
    },
    graphHref(key: string) {
      return `#graph=${encodeURIComponent(key)}`
    },
    close() {
      window.location.hash = ''
    },
  },
})
</script>

<template>
  <gl-card class="type-records gl-ml-7 gl-mr-7">
    <template #header>
      <div class="records-head">
        <h2 class="records-title" data-testid="type-records-title">
          <span v-if="title">{{ title }}</span>
          <span class="records-type-name" :class="{secondary: title}">{{ name }}</span>
        </h2>
        <button class="records-close" data-testid="type-records-close" @click="close">Close</button>
      </div>
    </template>
    <div v-if="error" class="records-status error" data-testid="type-records-error">{{ error }}</div>
    <div v-else-if="loaded && typeLoaded && !records.length && !typeRecord" class="records-status" data-testid="type-records-empty">No records of this type in the cloudmap</div>
    <div v-for="section in sections" :key="section.name" class="records-section">
      <h3 class="records-section-title">{{ section.title }}</h3>
      <ul class="records-list">
        <li v-for="record in section.records" :key="record.key" class="records-row" data-testid="type-record">
          <a :href="graphHref(record.key)" class="records-name">{{ record.title || record.key }}</a>
          <span v-if="record.title" class="records-key">{{ record.key }}</span>
          <span v-if="record.description" class="records-description">{{ record.description }}</span>
        </li>
      </ul>
    </div>
    <div v-if="loading || !typeLoaded" class="records-status">Loading…</div>
    <button v-else-if="nextPageToken" class="records-more" data-testid="type-records-more" @click="load">Load more</button>
  </gl-card>
</template>

<style scoped>
.records-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.records-title {
  margin: 0;
  font-size: 1.1rem;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.6rem;
}
.records-type-name.secondary {
  font-family: var(--default-mono-font, monospace);
  font-size: 0.85rem;
  font-weight: 400;
  opacity: 0.75;
}
.records-close,
.records-more {
  border: 1px solid var(--gl-border-color-default);
  border-radius: 4px;
  background: transparent;
  color: inherit;
  padding: 0.25rem 0.75rem;
}
.records-more {
  margin: 0.6rem 0.8rem;
}
.records-section-title {
  margin: 0;
  padding: 0.6rem 0.8rem 0.2rem;
  font-size: 0.8rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  opacity: 0.7;
}
.records-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.records-row {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  padding: 0.5rem 0.8rem;
  border-top: 1px solid rgba(36, 123, 125, 0.08);
}
.records-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.records-key {
  font-family: var(--default-mono-font, monospace);
  font-size: 0.8rem;
  opacity: 0.7;
  overflow-wrap: anywhere;
}
.records-description {
  font-size: 0.85rem;
  opacity: 0.8;
}
.records-status {
  padding: 0.8rem;
}
.records-status.error {
  color: var(--gl-text-color-danger);
}
</style>
