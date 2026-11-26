<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {GlFormCombobox} from '@gitlab/ui'
import {suggestTypes} from './graph-data'
import type {TypeSuggestion} from './graph-data'
import noAutocomplete from './no-autocomplete'

// how long typing pauses before it asks for suggestions
const SUGGEST_DELAY_MS = 250

/**
 * A type name, with the cloudmap's types suggested as you type. `multiple`
 * takes names separated by commas: it suggests for the one being typed and a
 * pick replaces that one.
 */
export default defineComponent({
  name: 'CloudTypeNameInput',
  components: {GlFormCombobox},
  directives: {noAutocomplete},
  props: {
    value: {type: String, default: ''},
    label: {type: String, required: true},
    placeholder: {type: String, default: 'any type'},
    multiple: {type: Boolean, default: false},
    suggestTypes: {type: Function as PropType<typeof suggestTypes>, default: suggestTypes},
  },
  emits: ['input'],
  data() {
    return {
      suggestions: [] as TypeSuggestion[],
      timer: undefined as ReturnType<typeof setTimeout> | undefined,
      request: 0,
    }
  },
  beforeUnmount() {
    clearTimeout(this.timer)
  },
  methods: {
    // the names before the one being typed, as written
    before(text: string) {
      return this.multiple && text.includes(',') ? text.slice(0, text.lastIndexOf(',') + 1) : ''
    },
    // the combobox emits the typed text, or the suggestion picked
    onInput(value: string | TypeSuggestion) {
      if(typeof value == 'object') {
        const before = this.before(this.value)
        this.$emit('input', before ? `${before} ${value.name}` : value.name)
        return
      }
      this.$emit('input', value)
      clearTimeout(this.timer)
      const typing = value.slice(this.before(value).length)
      this.timer = setTimeout(() => this.load(typing), SUGGEST_DELAY_MS)
    },
    async load(text: string) {
      const request = ++this.request
      let suggestions: TypeSuggestion[] = []
      try {
        suggestions = await this.suggestTypes(text.trim())
      } catch(e) {
        // a box with no suggestions still takes a name
      }
      if(request == this.request) this.suggestions = suggestions
    },
  },
})
</script>

<template>
  <gl-form-combobox
    v-no-autocomplete
    class="qb-combobox qb-type-name"
    :value="value"
    :label-text="label"
    label-sr-only
    :token-list="suggestions"
    match-value-to-attr="name"
    :placeholder="placeholder"
    @input="onInput"
  >
    <template #result="{item}">
      <span class="qb-suggestion">
        <span v-if="item.title" class="qb-suggestion-title">{{ item.title }}</span>
        <span class="qb-suggestion-name">{{ item.name }}</span>
      </span>
    </template>
  </gl-form-combobox>
</template>

<style scoped>
.qb-combobox {
  flex: 1 1 auto;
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
</style>
