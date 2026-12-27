import * as d3 from 'd3'
import AwsIcon from 'oc_vue_shared/components/oc/icons/aws.svg'
import AzureIcon from 'oc_vue_shared/components/oc/icons/azure.svg'
import DigitalOceanIcon from 'oc_vue_shared/components/oc/icons/digital_ocean.svg'
import K8sIcon from 'oc_vue_shared/components/oc/icons/k8s.svg'
import GcpIcon from 'oc_vue_shared/components/oc/icons/gcp.svg'
import {createApp, h, reactive} from 'vue'
import _ from 'lodash'
import Tooltip from './tooltip.vue'
import CloudGraphInspector from './cloud-graph-inspector.vue'
import CircleTypes from './circle-types.vue'
import {graphHash, graphLocation, stampHistory} from './pane-history'
import {isPaneMaximized} from './pane-size'
import {SELF_HOSTED} from './cloudmap-catalog'
import MapControls from './map-controls.vue'
import {lookupCloudProviderAlias} from 'oc_vue_shared/util'

import getFormattedData from './formatted-data'
import getData from './raw-data'
import './public-cloud.css'


// Assigned when the page is initialized, not at import time: the standalone build
// has no welcome banner and the DOM isn't guaranteed to exist when this module loads.
let glDark = false
let welcomeBanner: HTMLElement | null = null

// The unfurl export JSON; typed loosely until the payload types exist.
type Json = Record<string, any>
// a branch is a category or a cloud; a leaf is a resource type
type Datum = Json & {name: string, kind?: string, children?: Datum[] | null, value?: number}
export type Node = d3.HierarchyCircularNode<Datum>
type Transform = Pick<d3.ZoomTransform, 'x' | 'y' | 'k'>


function isFocusable(node: Node | null | undefined) {
  if(!node) return false
  const {data} = node
  return data.kind != 'type'
}

function cloudIcon({data}: Node) {
  if(data.kind == 'cloud') {
    return ProviderIcons[data.name]
  }
}

function cloudIconFilter({data}: Node) {
  if(!glDark) return null
  return data.name != lookupCloudProviderAlias('gcp') ? 'invert(1) hue-rotate(180deg)': null
}

// "+K more": a leaf the size of a type bubble, labelled across its middle
const MORE_LABEL_POSITION: [number, number] = [0, -0.15]
// just above a circle's top edge
const SELF_HOSTED_LABEL_POSITION: [number, number] = [0, 1.02]

function labelSize(node: Node) {
  // "+12 more" across the circle's width: about 0.5 of a font size per character
  if(node.data.kind == 'more') return Math.min(node.r * 0.4, MAX_FONT_SIZE) + 'px'
  return Math.min(Math.max(6 + node.r * 0.12, MIN_LABEL_FONT_SIZE), MAX_FONT_SIZE) + 'px'
}

// a provider's logo: grows with its circle, but slower
function cloudIconSize(node: Node) {
  return Math.min(14 + node.r * 0.2, 40)
}

function toLabel({data}: Node): string | false | undefined {
  if(data.icon) return false
  switch(data.kind) {
    case 'type':
      return data.title
    case 'category':
      return categoryTitles[data.name]
    case 'cloud':
      return data.name == 'unassociated' && 'Self-Hosted'
    case 'more':
      return `+${data.count} more`
  }
}

const LABEL_POSITIONS: [number, number][] = [
  [0, 0],
  [0, 2/3],
  [0, 0.72],
  [0, -0.78],
  [0, 1],
  [-1/3, 2/3],
]


const MAX_FONT_SIZE = 18
const MIN_LABEL_FONT_SIZE = 9
const MINIMUM_SCALE = 1

let tooltipVm: {isMousedOver?: boolean}
let tooltipProps: {item: Node | null, left: number, top: number}
let navbarProps: {top: number, focus: Node | null}
let focus: Node, zoom: d3.ZoomBehavior<SVGSVGElement, undefined>
// assigned when the chart mounts
let zoomIn: () => void, zoomOut: () => void
let focusI = -1
let tooltipFocus: Node | null | undefined, tooltipCursorX: number, tooltipCursorY: number
let cursorX: number, cursorY: number, inBounds: boolean
let bounds: {x1?: number, x2?: number, y1?: number, y2?: number} = {}
let setFocus: (event?: unknown, d?: Node) => void = () => {}
let root: Node

const pack = (data: Datum, width: number, height: number) => d3.pack<Datum>()
  .size([width, height])
  .padding(20)
(d3.hierarchy(data)
  .sum(d => d.value as number)
  .sort((a, b) => (b.value as number) - (a.value as number)))


function opacity({depth}: Node) {
  return (
    depth == 1? 0.15:
    depth == 2? 0.25:
    depth == 3? 0.50:
    depth == 4? 0.75: 0
  )
}

function color({data, depth}: Node) {
  const defaultColor = glDark? 'white': 'gray'
  switch(data.kind) {
    case 'cloud':
      switch(lookupCloudProviderAlias(data.name)) {
        case lookupCloudProviderAlias('azure'):
          return '#34B6EB'
        case lookupCloudProviderAlias('aws'):
          return '#FE9A01'
        case lookupCloudProviderAlias('gcp'):
          return `rgb(222,82,70)`
        case lookupCloudProviderAlias('k8s'):
          return '#326CE4'
        case lookupCloudProviderAlias('DigitalOcean'):
          return '#0180FE'
        default:
          return defaultColor
      }
    default:
      return defaultColor
  }
}

const chart = (appendTo: HTMLElement, data: Datum, width: number, height: number, reserveTop: number) => {
  focus = root = pack(data, width, height - reserveTop / 2)

  let hoveredNode: Element | undefined, mouseDownOnNode
  let prevTransform: Transform, transform: Transform
  prevTransform = transform = d3.zoomIdentity

  setFocus = function(_event?: unknown, d?: Node) {
    if(d?.data.kind == 'more') {
      // the circle's whole list, in the lower pane
      window.location.hash = `types=${encodeURIComponent(d.data.category as string)}&cloud=${encodeURIComponent(d.data.cloud as string)}`
      return
    }
    if(d && !isFocusable(d)) return
    if(d && (focus == d) && d.parent) {
      focus = d.parent
    } else if(d){
      focus = d
    } else {
      focus = root
    }


    // set bounds doesn't seem to apply unless we use the minimum scale here
    const zoomLevel = Math.max(MINIMUM_SCALE, Math.min(width / focus.r, height / focus.r) / 2.5)
    const nodeX = width - focus.x
    const nodeY = height - focus.y
    const left = width * 0.5 - zoomLevel * nodeX
    const top = height * 0.5 - zoomLevel * nodeY
    svg.transition().duration(750).call(
      zoom.transform,
      d3.zoomIdentity.translate(left, top).scale(zoomLevel)
    )
  }


  function positionFor(node: Node): [number, number] {
    if(node.data.kind == 'more') return MORE_LABEL_POSITION
    // a top-level Self-Hosted (providers first) holds every category: a label
    // inside would sit over them, so it goes on the top edge, where the other
    // clouds' icons are
    if(node.data.kind == 'cloud' && node.data.name == 'unassociated' && node.depth == 1) return SELF_HOSTED_LABEL_POSITION
    return (node.children && LABEL_POSITIONS[node.children.length]) || LABEL_POSITIONS[1]
  }

  function labelPos(node: Node): [number, number] {
    const [x, y] = positionFor(node)

    return [
      width - node.x - node.r * x,
      height - node.y - node.r * y
    ]
  }

  function labelX(node: Node) {
    return labelPos(node)[0]
  }

  function labelY(node: Node) {
    return labelPos(node)[1]
  }

  function cloudIconX(node: Node) {
    return width - node.x - cloudIconSize(node) / 2
  }

  // on the circle's top edge, mostly above it, clear of the types inside
  function cloudIconY(node: Node) {
    return Math.max(0, height - node.y - node.r - cloudIconSize(node) * 0.65)
  }

  function circleWidthAtPos(node: Node) {
    const [x, y] = positionFor(node)
    return Math.sqrt(Math.pow(node.r, 2) - Math.pow(Math.abs(y) * node.r, 2)) * 2 - (Math.abs(x) * node.r)
  }

  // shrinks a label wider than its circle, but not past reading: it may overhang
  function fitLabel(this: SVGTextElement, node: Node) {
    const available = circleWidthAtPos(node) * 0.9 // ~10% padding
    const actual = this.getComputedTextLength()
    if(!(available > 0 && actual > available)) return
    const size = parseFloat(labelSize(node))
    this.style.fontSize = Math.min(size, Math.max(MIN_LABEL_FONT_SIZE, size * available / actual)) + 'px'
  }

  function onMouseMove(event: MouseEvent) {
    tooltipCursorX = event.clientX
    tooltipCursorY = event.clientY
  }

  function onMouseDown() {
  }

  // a bubble selects its type: the lower pane shows the type's record card;
  // the tooltip keeps its documentation and project links
  function typeHref({data}: Node): string {
    return graphHash(data.name, 'Type')
  }

  function onClickAppIcon(event: MouseEvent) {
    event.stopPropagation()
  }

  function fastUpdateTooltip({item, expectedNode}: {item?: Node | null, expectedNode?: Element}) {
    if(expectedNode && hoveredNode != expectedNode) return
    if(tooltipVm.isMousedOver) return
    if(item) tooltipFocus = item
    tooltipProps.item = tooltipFocus ?? null
    tooltipProps.left = tooltipCursorX + 10
    tooltipProps.top = tooltipCursorY + 10
  }

  const updateTooltip = _.debounce(fastUpdateTooltip, 500)
  const slowUpdateTooltip = _.debounce(fastUpdateTooltip, 750)

  const svg = d3.create("svg")
    .attr("viewBox", `0 0 ${width} ${height}`)
    .style("display", "block")
    .style("cursor", "pointer")
    .on('mousemove', function(e: MouseEvent) {
      cursorX = e.clientX
      cursorY = e.clientY

      inBounds = (
        cursorX >= bounds.x1! && cursorX <= bounds.x2! &&
        cursorY >= bounds.y1! && cursorY <= bounds.y2!
      )

      if(!inBounds) {
        document.querySelector<SVGSVGElement>('div#chart svg')!.style.cursor = 'default'
      } else {
        document.querySelector<SVGSVGElement>('div#chart svg')!.style.cursor = 'grab'
      }
    })

  const node = svg.append("g")
    .selectAll<SVGCircleElement, Node>("circle")
    .data(root.descendants().slice(1).filter(d => d.depth < 5))
    .join("circle")
      .attr('class', d => `${d.data.kind} depth-${d.depth}`)
      .attr("fill", color)
      .attr("opacity", d => opacity(d))
      .attr("cx", d => width - d.x)
      .attr("cy", d => height - d.y)
      .attr("r", d => d.r)
      .attr("stroke-width", d => `${1 + d.r / 25}px`)
      .on("mousemove", onMouseMove)
      .on("mouseover", function(this: SVGCircleElement, event: MouseEvent, d: Node) {
        hoveredNode = this
        tooltipCursorX = event.clientX
        tooltipCursorY = event.clientY
        updateTooltip({item: d, expectedNode: this})
        d3.select(this).attr("stroke", "#FFF")
      })
      .on("mouseout", function(this: SVGCircleElement) {
        tooltipCursorX = -1000
        tooltipCursorY = -1000
        updateTooltip({item: null})
        d3.select(this).attr("stroke", null);
      })
      .on("mousedown", onMouseDown)
      .on("click", setFocus)


  const connections = svg.append("g")
    .selectAll("path")
    .data(root.descendants().filter(d => d.data.connection))
    .join('path')
      .attr('stroke', '#00d2d9')
      .attr('stroke-width', '0.5')
      .attr('fill', 'none')
      .attr('opacity', '0.8')
      .attr('d', d => {
        const
          beginX = d.x, beginY = d.y

        let connectedNode
        if(!(connectedNode = root.descendants().find(target => d.data.connection == target.data.id))) {
          return null
        }

        const endX = connectedNode.x, endY = connectedNode.y

        const
          dx = endX - beginX, dy = endY - beginY

        return `M 0 0 l ${dx} ${dy}`
      })


  const appIcon = svg.append('g')
    .selectAll<SVGForeignObjectElement, Node>('foreignObject')
    .data(root.descendants().filter(d => d.data.kind == 'type'))
    .join('foreignObject')
      .attr('width', d => d.r * 2)
      .attr('height', d => d.r * 2)
      .attr('x', d => width - d.x - d.r)
      .attr('y', d => height - d.y - d.r)
      .attr('display', 'flex')
      .style('transition', 'opacity 1s')
      .on("mousemove", onMouseMove)
      .on("mouseover", function(this: SVGForeignObjectElement, event: MouseEvent, d: Node) {
        hoveredNode = this
        tooltipCursorX = event.clientX
        tooltipCursorY = event.clientY
        updateTooltip({item: d, expectedNode: this})
        d3.select(this).attr("stroke", "#FFF")
      })
      .on("mouseout", function(this: SVGForeignObjectElement) {
        tooltipCursorX = -1000
        tooltipCursorY = -1000
        tooltipFocus = null
        updateTooltip({})
        d3.select(this).attr("stroke", null);
      })


  const appIconInner = appIcon.append('xhtml:a')
    .attr('href', typeHref)
    .attr('data-testid', d => `cloud-type-${d.data.name}`)
    .attr('aria-label', d => d.data.title)
    .style("position", "relative")
    .style('background', 'white')
    .style('border-radius', '50%')
    .style('left', '0')
    .style('top', '0')
    .style('width', '100%')
    .style('height', '100%')
    .style('text-decoration', 'none')
    .style('color', 'black')

    .on('click', onClickAppIcon)

  // ring the selected type's bubble, and more faintly the types a search found
  markSelectedType = () => {
    const selected = selectedType()
    appIconInner.style('box-shadow', d =>
      d.data.name == selected ? '0 0 0 3px #00d2d9' :
      foundTypes.has(d.data.name) ? '0 0 0 3px rgba(0, 210, 217, 0.55)' : null)
  }
  markSelectedType()

  // no-icon fallback: an initial, as a name can't be read at this size
  appIconInner
    .filter(d => !d.data.icon)
    .append('xhtml:div')
    .style('font-size', d => `${d.r}px`)
    .style('line-height', '1')
    .style('font-weight', '600')
    .style('display', 'flex')
    .style('align-items', 'center')
    .style('justify-content', 'center')
    .style('text-align', 'center')
    .style('height', '100%')
    .text(d => (d.data.title || d.data.name).trim().charAt(0).toUpperCase())


  appIconInner
    .filter(d => d.data.icon)
    .append('xhtml:img')
    .attr("xmlns", "http://www.w3.org/1999/xhtml")
    .attr('src', d => d.data.icon)
    .style("position", "absolute")

    .style("left", "15%")
    .style("top", "15%")
    .style('width', '70%')
    .style('height', '70%')

  appIconInner
    .filter(d => d.data.icon && d.data.genericIcon)
    .append('xhtml:div')
    .attr("xmlns", "http://www.w3.org/1999/xhtml")
    .style("position", "absolute")
    .style('border-radius', '50%')
    .style('background', '#FFF')
    .style('box-shadow', '0 0 3px black')
    .style('width', '48%')
    .style('height', '48%')
    .style('right', '8%')
    .style('bottom', '8%')


  appIconInner
    .filter(d => d.data.icon && d.data.genericIcon)
    .append('xhtml:img')
    .attr("xmlns", "http://www.w3.org/1999/xhtml")
    .attr('src', d => d.data.genericIcon)
    .style("position", "absolute")
    .style('width', '32%')
    .style('height', '32%')
    .style('right', '16%')
    .style('bottom', '16%')

  const icon = svg.append("g")
    .selectAll("image")
    .data(root.descendants().filter(cloudIcon))
    .join('image')
      .attr('href', d => cloudIcon(d) as string)
      .attr('width', cloudIconSize)
      .attr('height', cloudIconSize)
      .attr('x', cloudIconX)
      .attr('y', cloudIconY)
      .style('filter', cloudIconFilter)
      .style('pointer-events', 'none')

  function showLabel(d: Node) {
    // don't show large label for single child
    if(d.parent?.children?.length == 1) return false

    // using a foreignObject for node labels
    if(d.data.kind == 'type') return false

    return !!toLabel(d)
  }

  const label = svg.append("g")
      .attr("color", glDark? "white": "black")
      .attr("pointer-events", "none")
      .attr("text-anchor", "middle")
    .selectAll<SVGTextElement, Node>("text")
    .data(root.descendants().filter(showLabel))
    .join("text")
      .style('paint-order', 'stroke')
      .style('stroke', glDark? 'black': 'white')
      .style('stroke-width', '0.1%')
      .style('stroke-linecap', 'butt')
      .style('stroke-linejoin', 'miter')
      .attr('x', labelX) // I don't understand this specific amount
      .attr('y', labelY)
      .style("font-size", labelSize)
      .text(d => toLabel(d) as string);

  function updatePreviousTransform() {
      if(transform) {
        prevTransform = transform
      }
  }

  let bouncing = false

  function handleZoom(this: SVGSVGElement, e: d3.D3ZoomEvent<SVGSVGElement, undefined>) {
    d3.selectAll('div#chart svg g').attr('transform', e.transform.toString())

    if(bouncing) return false
    const cloudProviderRects = Array.from(document.querySelectorAll('circle.depth-1')).map(el => el.getBoundingClientRect())
    const boundingRect = this.getBoundingClientRect()

    const outOfBoundsBy = Math.min.apply(null, cloudProviderRects.map(r => {
      return Math.min(
        r.x - boundingRect.x,
        r.y - boundingRect.y,
        boundingRect.x + boundingRect.width - (r.x + r.width),
        boundingRect.y + boundingRect.height - (r.y + r.height)
      )
    }))

    let x1 = Math.min.apply(null, cloudProviderRects.map(r => r.x))
    let y1 = Math.min.apply(null, cloudProviderRects.map(r => r.y))
    let x2 = Math.max.apply(null, cloudProviderRects.map(r => r.x + r.width))
    let y2 = Math.max.apply(null, cloudProviderRects.map(r => r.y + r.height))

    bounds = {x1, x2, y1, y2}

    const THRESHOLD = -450

    // don't bounce while we're panning zoomed or zooming in deep
    const shouldBounce = (
      outOfBoundsBy <= THRESHOLD * e.transform.k &&
      e.transform.k < 2 &&
      e.sourceEvent &&
      e.sourceEvent?.type != 'wheel'
    )

    if (shouldBounce)  {
      bouncing = true
      svg.transition().duration(750).call(
        zoom.transform,
        d3.zoomIdentity.translate(prevTransform.x, prevTransform.y).scale(prevTransform.k)
      )
      setTimeout(() => {
        bouncing = false
      }, 750)

    } else {
      updatePreviousTransform()
    }

    transform = e.transform
    if(tooltipProps?.item && transform.k == prevTransform.k) {
      tooltipProps.left += transform.x - prevTransform.x
      tooltipProps.top += transform.y - prevTransform.y
    }
  }



  zoom = d3.zoom<SVGSVGElement, undefined>()
    .on('zoom', handleZoom)
  svg
    .style('user-select', 'none')
    .call(zoom)
    .on('dblclick.zoom', null)

  zoom.filter(e => {
    // if(!inBounds && e.type == 'wheel') {
    //   return false
    // }

    // don't pan with right click
    if(e.type == 'mousedown' && e.button > 0) {
      return false
    }

    return true
  })

  zoomIn = function(){
    zoom.scaleBy(svg, 4/3)
  }

  zoomOut = function(){
    zoom.scaleBy(svg, 3/4)
  }

  zoom.scaleExtent([MINIMUM_SCALE, 10])

  // wasn't able to get x or y to go above 0
  // zoom.translateExtent([[-width, -height], [width , height]])


  const result = svg.node()!;
  appendTo.insertBefore(result, appendTo.children[0])
  // text has no measurable width until it's in the page
  label.each(fitLabel)

  if(reserveTop) {
    zoom.translateTo(svg, 0, -reserveTop / 2, [0, 0])
  }


  zoom.scaleBy(svg, MINIMUM_SCALE)

  transform = prevTransform = {x: 0, y: (reserveTop  || 0) / 2, k: MINIMUM_SCALE}

  return result
}

// gitlab's webpack loads svgs with raw-loader (markup), the standalone build resolves them to a url
const ProviderIcons: Record<string, string> = _.mapValues({
  [lookupCloudProviderAlias('do') as string]: DigitalOceanIcon,
  [lookupCloudProviderAlias('aws') as string]: AwsIcon,
  [lookupCloudProviderAlias('gcp') as string]: GcpIcon,
  [lookupCloudProviderAlias('k8s') as string]: K8sIcon,
}, (icon: string) => icon.startsWith('<svg')?
  `data:image/svg+xml,${encodeURIComponent(icon)}`:
  icon)


function getCloudLayoutElements() {
  return {
    layout: document.querySelector<HTMLElement>('#public-cloud-layout'),
    chartPane: document.querySelector<HTMLElement>('#public-cloud-chart-pane'),
    splitter: document.querySelector<HTMLElement>('#cloud-splitter'),
  }
}

function setChartPaneHeight(height: number) {
  const {layout} = getCloudLayoutElements()
  if(!layout) return

  layout.style.setProperty('--cloud-chart-height', `${height}px`)
}

function setupSplitter(onResize: () => void) {
  const {layout, chartPane, splitter} = getCloudLayoutElements()
  if(!layout || !chartPane || !splitter) return
  if(splitter.dataset.initialized) return

  splitter.dataset.initialized = 'true'

  const minChartHeight = 280
  const minTableHeight = 60

  const resizeFromClientY = (clientY: number) => {
    const layoutRect = layout.getBoundingClientRect()
    const splitterRect = splitter.getBoundingClientRect()
    const offset = clientY - layoutRect.top - splitterRect.height / 2
    const maxChartHeight = layoutRect.height - splitterRect.height - minTableHeight
    const nextHeight = Math.max(minChartHeight, Math.min(offset, maxChartHeight))

    setChartPaneHeight(nextHeight)
    onResize()
  }

  const stopDrag = () => {
    document.body.style.userSelect = ''
    window.removeEventListener('pointermove', onPointerMove)
    window.removeEventListener('pointerup', stopDrag)
    window.removeEventListener('pointercancel', stopDrag)
  }

  const onPointerMove = (event: PointerEvent) => {
    resizeFromClientY(event.clientY)
  }

  splitter.addEventListener('pointerdown', event => {
    event.preventDefault()
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', stopDrag)
    window.addEventListener('pointercancel', stopDrag)
  })
}


function mountChart(data: Datum) {
  const container = document.querySelector<HTMLElement>('div#chart')!
  const chartPane = document.querySelector<HTMLElement>('#public-cloud-chart-pane')!

  Array.from(container.children).forEach(child => {
    if(child.id != 'map-controls') child.remove()
  })

  const paneRect = chartPane.getBoundingClientRect()
  const width = paneRect.width
  const height = paneRect.height
  const topMargin = paneRect.top

  const BASE_PADDING = 0 // some arbitrary top padding
  const bannerReserveSpace = BASE_PADDING
  // on a phone the controls have a strip of their own below the chart
  const controlsHeight = parseFloat(getComputedStyle(chartPane).getPropertyValue('--cloud-controls-height')) || 0
  chart(container, data, width, height - controlsHeight, bannerReserveSpace)

  container.style.height = `${height}px`

  return {topMargin, height, width}
}


function showChartMessage(text: string) {
  const message = document.createElement('p')
  message.className = 'cloud-chart-message'
  message.dataset.testid = 'cloud-chart-message'
  message.textContent = text
  document.querySelector<HTMLElement>('div#chart')!.appendChild(message)
}

function dismissWelcomeBanner() {
  welcomeBanner!.style.display = 'none'
}

function paintWelcomeBackdrop() {
  if(!welcomeBanner) return
  const backdrop = welcomeBanner.children[0] as HTMLElement
  backdrop.style.background = glDark?
    'radial-gradient(rgba(18, 18, 18, 0.6), rgba(18, 18, 18, 0))':
    'radial-gradient(rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0))'
}

// the banner is part of gitlab's page chrome, absent when running standalone
function setupWelcomeBanner() {
  if(!welcomeBanner) return

  paintWelcomeBackdrop()

  const closeButton = document.querySelector('button.close')
  closeButton?.addEventListener('click', () => {
    localStorage['uc-cloud-page-dismiss'] = 'true'
    dismissWelcomeBanner()
  })

  if(!localStorage['uc-cloud-page-dismiss']) welcomeBanner.style.display = 'unset'
}

let categoryTitles: Record<string, string> = {}

const ordering = location.search.includes('show=providers')?
[
  'cloud',
  'category',
  'type'
] :
[
  'category',
  'cloud',
  'type'
]


function identity(obj: Datum) {
  return obj.name
}

let markSelectedType: () => void = () => {}
// the types the lower pane's search found
let foundTypes = new Set<string>()

function setFoundTypes(names: string[]) {
  foundTypes = new Set(names)
  markSelectedType()
}

// the type whose record card the lower pane shows
function selectedType(): string | null {
  const {url, kind} = graphLocation()
  return kind == 'Type' ? url : null
}

// the "+K more" list: #types=<category>&cloud=<cloud>
function circleSelection(): {category: string, cloud: string} | null {
  const params = new URLSearchParams((window.location.hash || '').replace(/^#/, ''))
  const category = params.get('types')
  return category ? {category, cloud: params.get('cloud') || SELF_HOSTED} : null
}

export default async function initPublicCloud() {
  glDark = !!document.querySelector('.gl-dark')
  welcomeBanner = document.querySelector('#welcome-banner')

  const formattedData = await getFormattedData()
  const rawData = await getData()
  // a circle with more types than were loaded ends with a "+K more" bubble
  for(const {category, cloud, count} of rawData.more || []) {
    (formattedData as Json[]).push({category, cloud, more: count})
  }

  categoryTitles = _.mapValues(rawData.Overview.categories as Record<string, {title: string}>, category => category.title)
  /*
   * The bubble chart is built from two related JSON payloads:
   *
   * `rawData` is the catalog-style response from `/services/unfurl-server/types?...`.
   * We currently read:
   * - `rawData.Overview.categories[categoryKey].title`
   *   Used to convert category ids into display labels.
   *
   * `formattedData` is a flattened array derived from that response in
   * `./formatted-data`. Each entry represents one leaf in the chart and must
   * have this shape:
   * - `category`: string
   * - `cloud`: string
   * - `type`: object
   *   - `name`: string
   *   - `title`: string
   *   - optional `icon`: string
   *   - optional `genericIcon`: string
   *   - optional `description`: string
   *   - optional `details_url`: string
   *   - optional `_sourceinfo`: `{ url: string }`
   *   - optional `metadata`: object
   *     - optional `components`: Array<ResourceTypeLike>
   *       Each component item is rendered with:
   *       - `name`: string
   *       - `title`: string
   *       - plus the rest of the type object passed through to `DetectIcon`
   *
   * In the current source, the chart / tooltip code reads these leaf-node fields:
   * - chart labels/icons: `type.title`, `type.icon`, `type.genericIcon`
   * - app icon click-through: `type._sourceinfo.url`
   * - resource-type tooltip: `type.title`, `type.icon`, `type.description`,
   *   `type.details_url`, `type._sourceinfo.url`, `type.metadata.components`
   *
   * From that flat list we build the nested structure expected by `d3.pack()`:
   * - branch nodes: `{ name, kind, children }`
   * - leaf nodes: `{ ...type, kind: 'type', value: 1 }`
   *
   * `ordering` controls the hierarchy, e.g.:
   * - default: category -> cloud -> type
   * - `?show=providers`: cloud -> category -> type
   */
  function makeData(ancestors: Datum[], ordering: string[], depth=0) {
    const parentClasses = ordering.slice(0, depth)
    const currentClass = ordering[depth]
    const parent = _.last(ancestors)!

    let validTypes: Json[] = formattedData

    for(const [ancestor, pClass] of _.zip(ancestors.slice(1), parentClasses) as [Datum, string][]) {
      validTypes = validTypes.filter(t => t[pClass] == identity(ancestor))
    }

    if(currentClass == 'type') {
      parent.children = validTypes.map(t => t.more ?
        {name: `+${t.category}/${t.cloud}`, kind: 'more', count: t.more, category: t.category, cloud: t.cloud} :
        {...t.type, kind: currentClass})
    } else {
      parent.children = validTypes.map(t => ({name: t[currentClass], kind: currentClass}))
    }

    parent.children = _.uniqBy(parent.children, identity)


    if(depth < ordering.length - 1) {
      parent.children.forEach(child => {
        makeData([...ancestors, child], ordering, depth+1)
      })
    } else {
      parent.children.forEach(child => child.value = 1)
    }

    if(parent.children.length == 1) {
      if(parent.children[0].children) {
        parent.children = parent.children[0].children
      } else {
        Object.assign(parent, parent.children[0], {children: null})
      }
    }
  }

  const data: Datum = {name: '', children: []}
  makeData([data], ordering)

  setupWelcomeBanner()

  /*
   * The tooltip is driven from the d3 code above rather than by a parent
   * component, which in Vue 2 meant writing to its `$props`. Vue 3's `$props`
   * is readonly, so the props live in an object out here that the wrapper's
   * render function reads -- mutating it re-renders the tooltip.
   */
  tooltipProps = reactive({item: null, left: -1000, top: -1000})
  const tooltipApp = createApp({
    render: () => h(Tooltip, {...tooltipProps, ref: 'tooltip'} as Record<string, unknown>)
  })

  /*
   * Navbar has never been mounted: the page has a #navbar div for it, but
   * nothing was ever attached, so the `top` written below lands on an object
   * no one renders. Kept that way -- making the navbar appear is a UI change,
   * not part of the Vue 3 switch.
   */
  navbarProps = reactive({top: 0, focus: null})

  const lowerPaneApp = createApp({
    name: 'PublicCloudLowerPane',
    components: {
      CloudGraphInspector,
      CircleTypes,
    },
    data() {
      return {
        circle: circleSelection(),
      }
    },
    created() {
      stampHistory()
      window.addEventListener('hashchange', this.syncWithHash)
    },
    beforeUnmount() {
      window.removeEventListener('hashchange', this.syncWithHash)
    },
    methods: {
      syncWithHash() {
        stampHistory()
        this.circle = circleSelection()
        markSelectedType()
      },
    },
    render() {
      if(this.circle) {
        return h(CircleTypes, {...this.circle, key: `${this.circle.category}/${this.circle.cloud}`})
      }
      // a record (#graph=<url>), a search (#search=<text>), or the overview
      return h(CloudGraphInspector, {hasChart: formattedData.length > 0, reportFoundTypes: setFoundTypes})
    },
  })

  tooltipVm = tooltipApp.mount('#tooltip').$refs.tooltip as typeof tooltipVm
  lowerPaneApp.mount('#cloud-table')

  const scrollingElement = document.scrollingElement as HTMLElement
  scrollingElement.style.overflow = ''

  if(!formattedData.length) {
    showChartMessage(rawData.failed ?
      "The chart couldn't be loaded from the cloud map. Reload the page to try again." :
      'This cloud map has no deployable types to chart. You can still search its records below.')
    setupSplitter(() => {})
    return
  }

  /*
   * Handlers rather than the `$on` these used to be wired with -- Vue 3 has no
   * instance event emitter. They go through wrappers because zoomIn/zoomOut and
   * setFocus are only assigned when the chart mounts, further down.
   */
  createApp(MapControls, {
    onZoomin: () => zoomIn(),
    onZoomout: () => zoomOut(),
    onCenter: () => setFocus()
  }).mount('#map-controls')

  const rerenderChart = () => {
    // hidden behind the maximized pane it has no size; restoring redraws it
    if(isPaneMaximized()) return
    const {topMargin} = mountChart(data)
    navbarProps.top = topMargin
  }

  rerenderChart()
  // standalone's colour-mode toggle switches the page in place (gl-dark /
  // gl-light on <html>); the chart is drawn in one mode's colours, so redraw
  new MutationObserver(() => {
    const dark = !!document.querySelector('.gl-dark')
    if(dark == glDark) return
    glDark = dark
    paintWelcomeBackdrop()
    rerenderChart()
  }).observe(document.documentElement, {attributes: true, attributeFilter: ['class']})
  setupSplitter(rerenderChart)
  window.addEventListener('resize', _.debounce(rerenderChart, 500))
}
