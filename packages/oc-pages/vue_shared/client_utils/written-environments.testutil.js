import axios from '~/lib/utils/axios_utils'
import {unfurlServerExport, unfurlServerUpdate} from './unfurl-server'

/*
 * The integration harness attaches the unfurl-server suites to the project
 * cypress runs against next, where an environment they leave behind shows on
 * its pages and in their screenshots. This removes only what a suite wrote:
 * names it sent in a patch that were not in the project when it started, so it
 * is safe against a project that is not a throwaway.
 */
export function trackWrittenEnvironments(projectPath, branch) {
    const written = new Set()
    let before = null

    axios.interceptors.request.use((config) => {
        if (String(config.url).includes('/update_environment')) {
            const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
            for (const entry of body?.patch || []) {
                if (entry?.__typename === 'DeploymentEnvironment' && entry.name && !entry.__deleted) written.add(entry.name)
            }
        }
        return config
    })

    const environmentNames = async () => Object.keys(
        (await unfurlServerExport({format: 'environments', projectPath, branch}))?.DeploymentEnvironment || {},
    )

    return {
        async start() {
            try {
                before = new Set(await environmentNames())
            } catch (e) {
                console.warn(`could not list the environments in ${projectPath}; leaving them all`, e)
            }
        },

        // Logs rather than throws: a failed jest run stops the integration test
        // before cypress starts.
        async remove() {
            if (!before) return
            try {
                const ours = (await environmentNames()).filter(name => written.has(name) && !before.has(name))
                if (!ours.length) return
                await unfurlServerUpdate({
                    method: 'delete_environment', projectPath, branch,
                    patch: ours.map(name => ({__typename: 'DeploymentEnvironment', name, __deleted: true})),
                    commitMessage: 'remove the environments the jest suite wrote',
                })
                // awaitQueuedWrite can answer with a batch a test failed on
                // purpose, so read the result back instead
                for (let attempt = 0; attempt < 10; attempt++) {
                    const left = (await environmentNames()).filter(name => ours.includes(name))
                    if (!left.length) return
                    await new Promise(resolve => setTimeout(resolve, 1000))
                }
                console.warn(`the environments the jest suite wrote are still in ${projectPath}`)
            } catch (e) {
                console.warn(`could not remove the environments the jest suite wrote from ${projectPath}`, e)
            }
        },
    }
}
