import { createAlert as glCreateFlash, VARIANT_DANGER, VARIANT_SUCCESS, VARIANT_WARNING, VARIANT_INFO} from '~/alert';
import {generateGitLabIssueSync} from './gitlab-issues'

// the fork's createAlert answers an alert with dismiss(); standalone's only {$el}
const alerts = new WeakMap<HTMLElement, {dismiss?: () => void}>()
const errorFlashes = new WeakSet<HTMLElement>()

export function hideFlash(flash?: HTMLElement) {
    if(!flash) return
    const alert = alerts.get(flash)
    if(alert?.dismiss) alert.dismiss()
    else flash.remove()
}

interface FlashOptions {
    message: string
    type?: string
    // offer to file an issue with this title
    issue?: string
    issueContext?: Record<string, unknown>
    projectPath?: string
    confidential?: boolean
    serviceDesk?: string
    linkTo?: string
    linkText?: string
    linkTarget?: string
    [key: string]: unknown
}

let lastOCFlash: HTMLElement | undefined

export const FLASH_TYPES = {
    ALERT: VARIANT_DANGER,
    SUCCESS: VARIANT_SUCCESS,
    WARNING: VARIANT_WARNING,
    NOTICE: VARIANT_INFO
}

// The router calls this on every page change. An error is left alone: one
// raised just before a navigation, the app's own included, would otherwise
// be dismissed before anyone read it.
export function hideLastFlash() {
    if(lastOCFlash && !errorFlashes.has(lastOCFlash)) {
        hideFlash(lastOCFlash)
    }
}

export function createFlash(messageOrOptions: string | FlashOptions, ...args: Partial<FlashOptions>[]): HTMLElement | null {
    const options: FlashOptions = typeof messageOrOptions == 'string'? Object.assign({message: messageOrOptions}, ...args): messageOrOptions
    /*
     * An alert with no text tells the user nothing -- it renders as an empty
     * coloured box. Keep the signal for whoever is debugging and render
     * nothing, rather than showing a blank alert.
     */
    if(!options?.message) {
        console.error('createFlash called without a message', options)
        return null
    }
    let message = options.message
    let type = options.type
    if(options.issue) {
        if(!type) {type = FLASH_TYPES.ALERT}
        //message = `${message}<div>${options.issue}</div>`
    }
    // standalone's createAlert answers null when the page has no flash container
    const alert = glCreateFlash({...options, message, variant: type})
    if(!alert) return null
    const result = alert.$el as HTMLElement
    alerts.set(result, alert as {dismiss?: () => void})
    if(type == FLASH_TYPES.ALERT) errorFlashes.add(result)
    ;(result.parentNode as HTMLElement).style.maxWidth = '100%'
    const {linkTo, linkText} = options
    if(linkTo && linkText) {
        window.requestAnimationFrame(() => {
            const flashText = result
            const link = document.createElement('a')
            const linkContainer = document.createElement('DIV')
            link.textContent = linkText
            link.href = linkTo
            link.target = options.linkTarget || '_blank'
            linkContainer.appendChild(link)
            flashText.appendChild(linkContainer)
        })
    } else if(options.issue || type == FLASH_TYPES.ALERT) {
        window.requestAnimationFrame(async () => {
            const flashText = result.querySelector('.gl-alert-content')!
            const issueContext = document.createElement('SPAN')
            const issueContainer = document.createElement('DIV')
            const createIssueLink = document.createElement('a')

            issueContext.textContent = options.issue ?? null

            createIssueLink.href = generateGitLabIssueSync(options.projectPath!, {confidential: options.confidential, title: options.issue, description: message, context: options.issueContext, serviceDesk: options.serviceDesk})
            createIssueLink.target = '_blank'
            createIssueLink.textContent = options.issue? 'Click to create an issue: ': 'Click to create an issue.'
            createIssueLink.appendChild(issueContext)

            issueContainer.appendChild(createIssueLink)

            flashText.appendChild(issueContainer)
        })
    }
    lastOCFlash = result
    return result
}

export default createFlash
