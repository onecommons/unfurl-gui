<script lang="ts">
import {defineComponent} from 'vue'
import {GlDisclosureDropdownItem} from '@gitlab/ui'

// control-buttons renders every action the same way -- `@click` and an optional
// `:href` -- because that was gl-dropdown-item's contract. GlDisclosureDropdownItem
// instead takes an `item` object and emits `action`, so this translates between
// them and leaves the seventeen call sites alone.
export default defineComponent({
    name: 'DropdownActionItem',
    components: {GlDisclosureDropdownItem},
    props: {
        href: {type: String, default: undefined},
        disabled: {type: Boolean, default: false},
    },
    emits: ['click'],
    computed: {
        item() {
            // an href makes it render an <a>; the label comes from the slot, so
            // nothing else is read off `item`. A disabled one drops its href (as a
            // link it kept looking live while GlLink swallowed the click) and is a
            // disabled <button>; `disabled` on the <li> turns off the hover styles
            if(this.disabled) return {extraAttrs: {disabled: true}, wrapperClass: 'disabled'}
            return this.href? {href: this.href}: {}
        },
    },
})
</script>
<template>
    <gl-disclosure-dropdown-item :item="item" @action="$emit('click', $event)">
        <template #list-item><slot/></template>
    </gl-disclosure-dropdown-item>
</template>
<style scoped>
/* @gitlab/ui greys a disabled item only inside .gl-disclosure-dropdown, and the
   deployment menu's panel is teleported to <body> (positioning-strategy="fixed"),
   so its items never match: the same look, applied from the item */
.gl-new-dropdown-item :deep(.gl-new-dropdown-item-content:disabled) {
    color: var(--gl-dropdown-option-text-color-disabled);
    cursor: not-allowed;
}
</style>
