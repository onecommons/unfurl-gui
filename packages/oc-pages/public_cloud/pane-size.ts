// /cloud's lower pane can take the chart's space too: a class on the layout,
// which public-cloud.css answers by hiding the chart and the splitter

const MAXIMIZED = 'pane-maximized'

function layout() {
  return document.querySelector<HTMLElement>('#public-cloud-layout')
}

export function isPaneMaximized(): boolean {
  return !!layout()?.classList.contains(MAXIMIZED)
}

/** Maximize the pane, or restore the chart above it; returns whether it's now maximized. */
export function togglePaneMaximized(): boolean {
  const element = layout()
  if(!element) return false
  const maximized = element.classList.toggle(MAXIMIZED)
  // the chart skips redraws while hidden (a resize, a colour mode change)
  if(!maximized) window.dispatchEvent(new Event('resize'))
  return maximized
}
