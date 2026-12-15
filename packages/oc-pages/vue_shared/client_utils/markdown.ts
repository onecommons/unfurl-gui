import { parse as markedParse } from 'marked'
import DOMPurify from 'dompurify'

export function parseMarkdown(input: string | null | undefined): string {
    // the gitlab marked dependency is so old that I don't want to mess with renderer or tokens
    if(! input) { return '' }
    try {
        let result = markedParse(input, {async: false})
        result = result.replace(/<a /i, '<a target="_blank" rel="noopener noreferrer" ')
        // FORBID_TAGS is not ours to need -- the fork registers global DOMPurify
        // hooks (app/assets/javascripts/lib/dompurify.js) that read
        // `config.FORBID_TAGS.includes('style')` unguarded, so sanitizing
        // without it throws inside their hook and every description renders
        // empty. Standalone has no such hooks, which is why this is fork-only.
        // The whole HTML profile, so headings, lists and tables render. An
        // ALLOWED_TAGS here would be ignored: USE_PROFILES replaces it.
        return DOMPurify.sanitize(result, {
            USE_PROFILES: { html: true },
            ADD_ATTR: ['target'],
            FORBID_TAGS: [],
        })
    } catch(e) {
        console.error(e)
        return ''
    }
}
