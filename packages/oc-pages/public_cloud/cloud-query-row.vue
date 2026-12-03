<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {GlFormCombobox, GlIcon} from '@gitlab/ui'
import {suggestTypes} from './graph-data'
import {extensible, fieldAt, fieldsFor, isTypeOp, opsFor, takesValue} from './cloudmap-query'
import type {Condition} from './cloudmap-query'
import type {CloudmapField} from './cloudmap-fields'
import CloudTypeNameInput from './cloud-type-name-input.vue'
import noAutocomplete from './no-autocomplete'

/**
 * One condition of the advanced search: a path, a comparison and a value.
 * The comparisons are the ones the schema's field takes, and a type
 * comparison's value suggests type names. Changes go out as patches.
 */
export default defineComponent({
  name: 'CloudQueryRow',
  components: {CloudTypeNameInput, GlFormCombobox, GlIcon},
  directives: {noAutocomplete},
  props: {
    condition: {type: Object as PropType<Condition>, required: true},
    // the builder's kind, whose records' fields are suggested
    kind: {type: String, default: ''},
    // a term of an "any of" group, after `joiner` ("or", or '' for the first)
    inGroup: {type: Boolean, default: false},
    joiner: {type: String, default: ''},
    removeLabel: {type: String, default: 'Remove this condition'},
    suggestTypes: {type: Function as PropType<typeof suggestTypes>, default: suggestTypes},
  },
  emits: ['update', 'remove'],
  computed: {
    field(): CloudmapField | undefined {
      return fieldAt(this.kind, this.condition.path)
    },
    ops() {
      return opsFor(this.field)
    },
    pathSuggestions(): CloudmapField[] {
      return fieldsFor(this.kind)
    },
    typeOp(): boolean {
      return isTypeOp(this.condition.op)
    },
  },
  methods: {
    takesValue,
    updateFrom(key: 'op' | 'value', event: Event) {
      this.$emit('update', {[key]: (event.target as HTMLInputElement | HTMLSelectElement).value})
    },
    // the combobox emits the typed text, or the suggestion picked
    setPath(value: string | CloudmapField) {
      const path = typeof value == 'object' ? value.path : value
      const patch: Partial<Condition> = {path}
      // a type comparison on a field that holds no types
      if(isTypeOp(this.condition.op) && !opsFor(fieldAt(this.kind, path)).some(op => op.value == this.condition.op)) {
        patch.op = '='
      }
      this.$emit('update', patch)
    },
    /*
     * Tab in the path's menu takes the field highlighted, or the first: back
     * to the path, its members listed, when a further path can follow; else on
     * to the comparison. A path already complete tabs on as usual.
     */
    onPathKeydown(event: KeyboardEvent) {
      if(event.key != 'Tab' || event.shiftKey) return
      const box = this.$refs.path as any
      if(!box?.isExpanded || !box.results?.length) return
      const highlighted = box.arrowCounter >= 0
      const item = box.results[highlighted ? box.arrowCounter : 0] as CloudmapField
      if(!highlighted && item.path == this.condition.path) return
      event.preventDefault()
      this.setPath(item)
      box.closeSuggestions()
      // after the combobox's own Tab handling, which closes its menu
      setTimeout(() => {
        if(extensible(fieldAt(this.kind, item.path))) {
          const input = (this.$el as HTMLElement).querySelector('.qb-path input') as HTMLInputElement | null
          input?.focus()
          input?.setSelectionRange(item.path.length, item.path.length)
          // open the menu again, on the field and what's under it
          box.onEntry(item.path)
        } else {
          (this.$refs.op as HTMLSelectElement | undefined)?.focus()
        }
      }, 0)
    },
  },
})
</script>

<template>
  <div class="qb-row" :class="{'qb-or-row': inGroup}">
    <span v-if="inGroup" class="qb-or">{{ joiner }}</span>
    <div class="qb-path-cell" @keydown.capture="onPathKeydown">
      <!-- keyed on the kind: a new suggestion list makes a mounted combobox open its menu -->
      <gl-form-combobox
        :key="kind"
        ref="path"
        v-no-autocomplete
        class="qb-combobox qb-path"
        :value="condition.path"
        label-text="Field path"
        label-sr-only
        :token-list="pathSuggestions"
        match-value-to-attr="path"
        placeholder="/metadata/title"
        @input="setPath"
      >
        <template #result="{item}">
          <span class="qb-suggestion">
            <span class="qb-suggestion-path">{{ item.path }}</span>
            <span v-if="item.description" class="qb-suggestion-description">{{ item.description }}</span>
          </span>
        </template>
      </gl-form-combobox>
    </div>
    <select
      ref="op"
      :value="condition.op"
      class="qb-control qb-op"
      aria-label="Comparison"
      data-testid="query-op"
      @change="updateFrom('op', $event)"
    >
      <option v-for="op in ops" :key="op.value" :value="op.value">{{ op.label }}</option>
    </select>
    <cloud-type-name-input
      v-if="typeOp"
      class="qb-value"
      multiple
      :value="condition.value"
      label="Type names"
      placeholder="type names, separated by commas"
      :suggest-types="suggestTypes"
      data-testid="query-type-value"
      @input="$emit('update', {value: $event})"
    />
    <input
      v-else
      :value="condition.value"
      autocomplete="off"
      class="qb-control qb-value"
      aria-label="Value"
      :disabled="!takesValue(condition.op)"
      :placeholder="takesValue(condition.op) ? 'value' : ''"
      @input="updateFrom('value', $event)"
    >
    <button type="button" class="qb-remove" :aria-label="removeLabel" @click="$emit('remove')">
      <gl-icon name="close" :size="14" />
    </button>
  </div>
</template>

<style scoped>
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

.qb-path-cell {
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

.qb-value {
  font-family: var(--default-mono-font, monospace);
  font-size: 0.85rem;
  min-width: 0;
}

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

.qb-suggestion {
  display: flex;
  flex-direction: column;
}

.qb-suggestion-path {
  font-family: var(--default-mono-font, monospace);
  font-size: 0.85rem;
}

.qb-suggestion-description {
  font-size: 0.8rem;
  color: var(--gl-text-color-subtle);
}

.qb-remove {
  height: 2.4rem;
  border: 1px solid var(--gl-border-color-default);
  border-radius: 8px;
  background: transparent;
  color: var(--gl-text-color-subtle);
}

@media (max-width: 760px) {
  .qb-row,
  .qb-or-row {
    grid-template-columns: minmax(0, 1fr);
  }

  .qb-or {
    text-align: left;
  }
}
</style>
