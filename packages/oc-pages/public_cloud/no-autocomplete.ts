// A directive turning off the browser's own suggestions (what was typed in
// the field before) on an input or the inputs inside a component: they cover
// ours, and their popup isn't themed. GlFormCombobox doesn't set autocomplete
// on its input.
export default {
  mounted(el: HTMLElement) {
    const inputs = el.tagName == 'INPUT' ? [el] : [...el.querySelectorAll('input')]
    inputs.forEach(input => input.setAttribute('autocomplete', 'off'))
  },
}
