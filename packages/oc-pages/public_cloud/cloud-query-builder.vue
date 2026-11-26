<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {GlFormCombobox, GlIcon} from '@gitlab/ui'
import {suggestTypes} from './graph-data'
import type {TypeSuggestion} from './graph-data'
import {
  KINDS, OPS, PATHS, PRESETS, cloneQuery, commandText, emptyCondition, emptyQuery,
  isTypeOp, queryParams, requestText, takesValue,
} from './cloudmap-query'
import type {Condition, QueryState} from './cloudmap-query'

// how long typing pauses before the type box asks for suggestions
const SUGGEST_DELAY_MS = 250

/**
 * The advanced search's builder: the parts of a /cloudmap query besides the
 * text, which the title bar's search box holds. It shows the request and the
 * `unfurl search` command the query stands for; the search box's Search runs it.
 */
export default defineComponent({
  name: 'CloudQueryBuilder',
  components: {GlFormCombobox, GlIcon},
  props: {
    // the query to start from; a new one (a link's, Home) resets the builder
    query: {type: Object as PropType<QueryState>, default: () => emptyQuery()},
    // the search box's text, part of the query
    text: {type: String, default: ''},
    // why the query the page holds couldn't be shown here
    note: {type: String, default: ''},
    suggestTypes: {type: Function as PropType<typeof suggestTypes>, default: suggestTypes},
  },
  emits: ['change'],
  data() {
    return {
      state: cloneQuery(this.query),
      typeSuggestions: [] as TypeSuggestion[],
      suggestTimer: undefined as ReturnType<typeof setTimeout> | undefined,
      suggestRequest: 0,
      kinds: KINDS,
      ops: OPS,
      presets: PRESETS,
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
    pathSuggestions(): string[] {
      return PATHS[this.state.kind] || PATHS['']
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
    clearTimeout(this.suggestTimer)
  },
  methods: {
    takesValue,
    pick(id: string) {
      const preset = PRESETS.find(p => p.id == id)
      if(preset) this.state = preset.query()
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
    // the combobox emits the typed text, or the suggestion picked
    setPath(condition: Condition, value: string) {
      condition.path = value
    },
    setTypeName(value: string | TypeSuggestion) {
      if(typeof value == 'object') {
        this.state.typeName = value.name
        return
      }
      this.state.typeName = value
      clearTimeout(this.suggestTimer)
      this.suggestTimer = setTimeout(() => this.loadTypeSuggestions(value), SUGGEST_DELAY_MS)
    },
    async loadTypeSuggestions(text: string) {
      const request = ++this.suggestRequest
      let suggestions: TypeSuggestion[] = []
      try {
        suggestions = await this.suggestTypes(text.trim())
      } catch(e) {
        // a box with no suggestions still takes a name
      }
      if(request == this.suggestRequest) this.typeSuggestions = suggestions
    },
    valuePlaceholder(condition: Condition) {
      if(!takesValue(condition.op)) return ''
      return isTypeOp(condition.op) ? 'type names, separated by commas' : 'value'
    },
  },
})
</script>

<template>
  <div class="query-builder" data-testid="query-builder">
    <div v-if="note" class="qb-note" data-testid="query-builder-note">{{ note }}</div>

    <div class="qb-presets">
      <span class="qb-muted">Start from</span>
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        class="qb-chip"
        data-testid="query-preset"
        @click="pick(preset.id)"
      >{{ preset.label }}</button>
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
          <gl-form-combobox
            class="qb-combobox qb-type-name"
            :value="state.typeName"
            :label-text="typeHeading"
            label-sr-only
            :token-list="typeSuggestions"
            match-value-to-attr="name"
            placeholder="any type"
            data-testid="query-type-name"
            @input="setTypeName"
          >
            <template #result="{item}">
              <span class="qb-suggestion">
                <span v-if="item.title" class="qb-suggestion-title">{{ item.title }}</span>
                <span class="qb-suggestion-name">{{ item.name }}</span>
              </span>
            </template>
          </gl-form-combobox>
        </div>
      </div>
    </div>

    <div class="qb-section">
      <span class="qb-heading">All of these</span>
      <div v-for="(condition, index) in state.conditions" :key="index" class="qb-row" data-testid="query-condition">
        <!-- keyed on the kind: a new suggestion list makes a mounted combobox open its menu -->
        <gl-form-combobox
          :key="state.kind"
          class="qb-combobox qb-path"
          :value="condition.path"
          label-text="Field path"
          label-sr-only
          :token-list="pathSuggestions"
          placeholder="/metadata/title"
          @input="setPath(condition, $event)"
        />
        <select v-model="condition.op" class="qb-control qb-op" aria-label="Comparison">
          <option v-for="op in ops" :key="op.value" :value="op.value">{{ op.label }}</option>
        </select>
        <input
          v-model="condition.value"
          class="qb-control qb-value"
          aria-label="Value"
          :disabled="!takesValue(condition.op)"
          :placeholder="valuePlaceholder(condition)"
        >
        <button type="button" class="qb-remove" aria-label="Remove this condition" @click="removeCondition(index)">
          <gl-icon name="close" :size="14" />
        </button>
      </div>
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
      <div v-for="(condition, index) in group" :key="index" class="qb-row qb-or-row" data-testid="query-term">
        <span class="qb-or">{{ index ? 'or' : '' }}</span>
        <!-- keyed on the kind: a new suggestion list makes a mounted combobox open its menu -->
        <gl-form-combobox
          :key="state.kind"
          class="qb-combobox qb-path"
          :value="condition.path"
          label-text="Field path"
          label-sr-only
          :token-list="pathSuggestions"
          placeholder="/metadata/title"
          @input="setPath(condition, $event)"
        />
        <select v-model="condition.op" class="qb-control qb-op" aria-label="Comparison">
          <option v-for="op in ops" :key="op.value" :value="op.value">{{ op.label }}</option>
        </select>
        <input
          v-model="condition.value"
          class="qb-control qb-value"
          aria-label="Value"
          :disabled="!takesValue(condition.op)"
          :placeholder="valuePlaceholder(condition)"
        >
        <button type="button" class="qb-remove" aria-label="Remove this term" @click="removeTerm(groupIndex, index)">
          <gl-icon name="close" :size="14" />
        </button>
      </div>
      <button type="button" class="qb-add qb-add-or" @click="addTerm(group)">+ Or</button>
    </div>

    <dl class="qb-preview" data-testid="query-preview">
      <dt class="qb-heading">Request</dt>
      <dd><code class="qb-request" data-testid="query-request">{{ request }}</code></dd>
      <dt class="qb-heading">Command</dt>
      <dd><code class="qb-command" data-testid="query-command">{{ command }}</code></dd>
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

.qb-combobox {
  flex: 1 1 auto;
  min-width: 0;
}

/* the combobox brings a form group, with its bottom margin and a label */
.qb-combobox :deep(.form-group),
.qb-combobox :deep(.gl-form-group) {
  margin: 0;
}

.qb-combobox :deep(input) {
  height: 2.4rem;
  border-radius: 8px;
  font-family: var(--default-mono-font, monospace);
  font-size: 0.85rem;
}

.qb-combobox :deep(.gl-form-combobox-inner) {
  position: absolute;
  z-index: 10;
  margin-top: 0.15rem;
  max-height: 18rem;
}

.qb-type-name :deep(.gl-form-combobox-inner) {
  min-width: min(36rem, 90vw);
}

.qb-suggestion {
  display: flex;
  flex-direction: column;
}

.qb-suggestion-title {
  font-weight: 600;
}

.qb-suggestion-name {
  font-family: var(--default-mono-font, monospace);
  font-size: 0.8rem;
  color: var(--gl-text-color-subtle);
  overflow-wrap: anywhere;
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

.qb-row {
  display: grid;
  grid-template-columns: minmax(0, 2fr) 13rem minmax(0, 2fr) 2.4rem;
  gap: 0.5rem;
  align-items: center;
}

.qb-or-row {
  grid-template-columns: 1.6rem minmax(0, 2fr) 13rem minmax(0, 2fr) 2.4rem;
}

.qb-or {
  color: var(--gl-text-color-subtle);
  font-size: 0.8rem;
  text-align: right;
}

.qb-value {
  font-family: var(--default-mono-font, monospace);
  font-size: 0.85rem;
}

.qb-remove {
  height: 2.4rem;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 8px;
  background: transparent;
  color: var(--gl-text-color-subtle);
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
  .qb-row,
  .qb-or-row,
  .qb-preview {
    grid-template-columns: minmax(0, 1fr);
  }

  .qb-or {
    text-align: left;
  }

  .qb-type-row {
    flex-direction: column;
  }
}
</style>
