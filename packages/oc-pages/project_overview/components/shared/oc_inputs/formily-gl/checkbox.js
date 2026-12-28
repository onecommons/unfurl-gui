/*
 * Checkbox adapter. gl-form-checkbox models on `checked`/`input`, and its own
 * `value` prop is what a ticked box emits. The field's value arrives as `value`
 * whatever mapProps renames, so it is replaced here: passed on, it always
 * matches `checked`, and any set value, even false, shows ticked.
 */
import {h, mapReadPretty} from '@formily/vue'
import { GlFormCheckbox } from '@gitlab/ui'
import { PreviewText } from './preview-text'
import {connect, defineAdapter} from './shared'

// text comes from an environment variable; unfurl reads the same words as true
const isTrue = value => typeof value == 'string'? /^\s*(true|yes|on|1|y|t)\s*$/i.test(value): Boolean(value)

const FieldCheckbox = defineAdapter({
    inheritAttrs: false,
    setup(props, {attrs, slots}) {
        return () => {
            const {value, readOnly, onChange, ...rest} = attrs
            return h(GlFormCheckbox, {
                ...rest,
                disabled: rest.disabled || readOnly,
                checked: isTrue(value),
                value: true,
                uncheckedValue: false,
                onInput: onChange
            }, slots)
        }
    }
})

export const Checkbox = connect(
    FieldCheckbox,
    mapReadPretty(PreviewText.Input)
)

export default Checkbox
