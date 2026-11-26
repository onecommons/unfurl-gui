<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {GlIcon} from '@gitlab/ui'
import {queryUrl, suggestTypes} from './graph-data'
import {KINDS, cloneQuery, commandText, emptyCondition, emptyQuery, queryParams, requestText} from './cloudmap-query'
import type {Condition, QueryState} from './cloudmap-query'
import {middleEllipsis, recentLabel} from './recent-queries'
import CloudQueryRow from './cloud-query-row.vue'
import CloudTypeNameInput from './cloud-type-name-input.vue'

// how long "Copied" shows
const COPIED_MS = 2000

// navigator.clipboard is only on secure pages (https, localhost); an http
// host like gdk.test falls back to copying a selection
async function copyText(text: string) {
  if(navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.appendChild(area)
  area.select()
  try {
    if(!document.execCommand('copy')) throw new Error("the browser didn't copy")
  } finally {
    area.remove()
  }
}

/**
 * The advanced search's builder: the parts of a /cloudmap query besides the
 * text, which the title bar's search box holds. It shows the request and the
 * `unfurl search` command the query stands for; the search box's Search runs it.
 */
export default defineComponent({
  name: 'CloudQueryBuilder',
  components: {CloudQueryRow, CloudTypeNameInput, GlIcon},
  props: {
    // the query to start from; a new one (a link's, Home) resets the builder
    query: {type: Object as PropType<QueryState>, default: () => emptyQuery()},
    // the search box's text, part of the query
    text: {type: String, default: ''},
    // why the query the page holds couldn't be shown here
    note: {type: String, default: ''},
    suggestTypes: {type: Function as PropType<typeof suggestTypes>, default: suggestTypes},
    queryUrl: {type: Function as PropType<typeof queryUrl>, default: queryUrl},
    copyText: {type: Function as PropType<typeof copyText>, default: copyText},
    // the searches run lately (recent-queries.ts), newest first
    recent: {type: Array as PropType<string[]>, default: () => []},
  },
  emits: ['change', 'clear-recent'],
  data() {
    return {
      state: cloneQuery(this.query),
      copyState: '' as '' | 'copied' | 'failed',
      copyTimer: undefined as ReturnType<typeof setTimeout> | undefined,
      kinds: KINDS,
    }
  },
  computed: {
    params(): [string, string][] {
      return queryParams({...this.state, text: this.text})
    },
    request(): string {
      return requestText(this.params)
    },
    command(): string {
      return commandText(this.params)
    },
    // the server's own address for it, to open in a tab
    requestHref(): string | null {
      return this.params.length ? this.queryUrl(this.params) : null
    },
    typeHeading(): string {
      return this.state.kind == 'types' ? 'Type' : 'Record type'
    },
  },
  watch: {
    query(query: QueryState) {
      this.state = cloneQuery(query)
    },
    state: {
      deep: true,
      handler(state: QueryState) {
        this.$emit('change', cloneQuery(state))
      },
    },
  },
  beforeUnmount() {
    clearTimeout(this.copyTimer)
  },
  methods: {
    recentLabel,
    shortLabel(query: string) {
      return middleEllipsis(recentLabel(query))
    },
    addCondition() {
      this.state.conditions.push(emptyCondition())
    },
    removeCondition(index: number) {
      this.state.conditions.splice(index, 1)
    },
    addGroup() {
      this.state.groups.push([emptyCondition(), emptyCondition()])
    },
    addTerm(group: Condition[]) {
      group.push(emptyCondition())
    },
    removeTerm(groupIndex: number, index: number) {
      const group = this.state.groups[groupIndex]
      group.splice(index, 1)
      if(!group.length) this.state.groups.splice(groupIndex, 1)
    },
    removeGroup(index: number) {
      this.state.groups.splice(index, 1)
    },
    patch(condition: Condition, changes: Partial<Condition>) {
      Object.assign(condition, changes)
    },
    async copyCommand() {
      clearTimeout(this.copyTimer)
      try {
        await this.copyText(this.command)
        this.copyState = 'copied'
      } catch(e) {
        this.copyState = 'failed'
      }
      this.copyTimer = setTimeout(() => { this.copyState = '' }, COPIED_MS)
    },
  },
})
</script>

<template>
  <div class="query-builder" data-testid="query-builder">
    <div v-if="note" class="qb-note" data-testid="query-builder-note">{{ note }}</div>

    <div v-if="recent.length" class="qb-presets" data-testid="query-recent">
      <span class="qb-muted">Recent</span>
      <a
        v-for="query in recent"
        :key="query"
        :href="query"
        :title="recentLabel(query)"
        class="qb-chip qb-recent"
        data-testid="query-recent-item"
      >{{ shortLabel(query) }}</a>
      <button type="button" class="qb-add" data-testid="query-recent-clear" @click="$emit('clear-recent')">Clear</button>
    </div>

    <div class="qb-top">
      <label class="qb-field qb-kind">
        <span class="qb-heading">Kind</span>
        <select v-model="state.kind" class="qb-control" data-testid="query-kind">
          <option v-for="kind in kinds" :key="kind.value" :value="kind.value">{{ kind.label }}</option>
        </select>
      </label>
      <div class="qb-field qb-type">
        <span class="qb-heading">{{ typeHeading }}</span>
        <div class="qb-type-row">
          <select v-model="state.typeMode" class="qb-control" aria-label="How the type matches" data-testid="query-type-mode">
            <option value="sub">is the type or a subtype</option>
            <option value="super">is the type or a supertype</option>
          </select>
          <cloud-type-name-input
            :value="state.typeName"
            :label="typeHeading"
            :suggest-types="suggestTypes"
            data-testid="query-type-name"
            @input="state.typeName = $event"
          />
        </div>
      </div>
    </div>

    <div class="qb-section">
      <span class="qb-heading">All of these</span>
      <cloud-query-row
        v-for="(condition, index) in state.conditions"
        :key="index"
        :condition="condition"
        :kind="state.kind"
        :suggest-types="suggestTypes"
        data-testid="query-condition"
        @update="patch(condition, $event)"
        @remove="removeCondition(index)"
      />
      <div class="qb-adds">
        <button type="button" class="qb-add" data-testid="query-add-condition" @click="addCondition">+ Condition</button>
        <button type="button" class="qb-add" data-testid="query-add-group" @click="addGroup">+ "Any of" group</button>
      </div>
    </div>

    <div v-for="(group, groupIndex) in state.groups" :key="groupIndex" class="qb-group" data-testid="query-group">
      <div class="qb-group-head">
        <span class="qb-heading">Any of these</span>
        <button type="button" class="qb-add" @click="removeGroup(groupIndex)">Remove group</button>
      </div>
      <cloud-query-row
        v-for="(condition, index) in group"
        :key="index"
        :condition="condition"
        :kind="state.kind"
        in-group
        :joiner="index ? 'or' : ''"
        remove-label="Remove this term"
        :suggest-types="suggestTypes"
        data-testid="query-term"
        @update="patch(condition, $event)"
        @remove="removeTerm(groupIndex, index)"
      />
      <button type="button" class="qb-add qb-add-or" @click="addTerm(group)">+ Or</button>
    </div>

    <dl class="qb-preview" data-testid="query-preview">
      <dt class="qb-heading">Request</dt>
      <dd>
        <a
          v-if="requestHref"
          :href="requestHref"
          target="_blank"
          rel="noopener"
          class="qb-request-link"
          title="Open the server's answer in a new tab"
          data-testid="query-request-link"
        ><code class="qb-request" data-testid="query-request">{{ request }}</code></a>
        <code v-else class="qb-request" data-testid="query-request">{{ request }}</code>
      </dd>
      <dt class="qb-heading">Command</dt>
      <dd class="qb-command-row">
        <code class="qb-command" data-testid="query-command">{{ command }}</code>
        <button
          type="button"
          class="qb-copy"
          :aria-label="copyState == 'copied' ? 'Copied the command' : 'Copy the command'"
          data-testid="query-copy-command"
          @click="copyCommand"
        >
          <gl-icon :name="copyState == 'copied' ? 'check' : 'copy-to-clipboard'" :size="14" />
          <span>{{ copyState == 'copied' ? 'Copied' : copyState == 'failed' ? "Couldn't copy" : 'Copy' }}</span>
        </button>
      </dd>
    </dl>
  </div>
</template>

<style scoped>
.query-builder {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  padding: 0.9rem;
  border-bottom: 1px solid var(--gl-border-color-default);
  background: var(--gl-background-color-subtle);
}

.qb-note {
  color: var(--gl-text-color-warning, var(--gl-text-color-subtle));
  font-size: 0.88rem;
}

.qb-muted {
  color: var(--gl-text-color-subtle);
  font-size: 0.85rem;
}

.qb-heading {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--gl-text-color-subtle);
}

.qb-presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
}

.qb-chip {
  border: 1px solid var(--gl-border-color-default);
  border-radius: 999px;
  background: var(--gl-background-color-default);
  color: var(--gl-text-color-default);
  font-size: 0.85rem;
  padding: 0.35rem 0.75rem;
}

.qb-recent {
  /* cut in the middle to 44 characters (shortLabel); this only guards a narrow pane */
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--default-mono-font, monospace);
  font-size: 0.8rem;
  color: var(--gl-text-color-link);
  text-decoration: none;
}

.qb-chip:hover {
  border-color: #247b7d;
}

.qb-top {
  display: grid;
  grid-template-columns: minmax(10rem, 1fr) minmax(0, 2fr);
  gap: 0.75rem 1rem;
}

.qb-field {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 0;
  min-width: 0;
}

.qb-type-row {
  display: flex;
  gap: 0.5rem;
  min-width: 0;
}

.qb-control {
  height: 2.4rem;
  min-width: 0;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 8px;
  background: var(--gl-background-color-default);
  color: var(--gl-text-color-default);
  padding: 0 0.6rem;
}

.qb-control:disabled {
  opacity: 0.45;
}

/* the combobox brings a form group, with its bottom margin and a label */
.qb-request-link {
  text-decoration: none;
}

.qb-request-link:hover .qb-request {
  text-decoration: underline;
}

.qb-command-row {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
}

.qb-command-row code {
  flex: 1 1 auto;
  min-width: 0;
}

.qb-copy {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  flex: none;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 8px;
  background: var(--gl-background-color-subtle);
  color: var(--gl-text-color-link);
  font-size: 0.8rem;
  font-weight: 600;
  padding: 0.3rem 0.6rem;
}

.qb-copy:hover {
  background: var(--gl-background-color-strong);
}

.qb-section,
.qb-group {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.qb-group {
  border: 1px solid var(--gl-border-color-default);
  border-radius: 10px;
  padding: 0.75rem;
  background: var(--gl-background-color-default);
}

.qb-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.qb-adds {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.qb-add {
  align-self: flex-start;
  border: 1px dashed var(--gl-border-color-default);
  border-radius: 8px;
  background: transparent;
  color: var(--gl-text-color-link);
  font-size: 0.85rem;
  padding: 0.35rem 0.75rem;
}

.qb-preview {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 0.5rem 0.9rem;
  margin: 0;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 10px;
  padding: 0.75rem 0.9rem;
  background: var(--gl-background-color-default);
}

.qb-preview dt {
  padding-top: 0.15rem;
}

.qb-preview dd {
  margin: 0;
  min-width: 0;
}

.qb-preview code {
  display: block;
  padding: 0;
  background: none;
  font-size: 0.82rem;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.qb-request {
  color: var(--gl-text-color-link);
}

.qb-command {
  color: var(--gl-text-color-default);
}

/* a narrow pane stacks each row's parts */
@media (max-width: 760px) {
  .qb-top,
  .qb-preview {
    grid-template-columns: minmax(0, 1fr);
  }

  .qb-type-row {
    flex-direction: column;
  }
}
</style>
