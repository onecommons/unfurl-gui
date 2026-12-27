import axios from '~/lib/utils/axios_utils'
import {fetchProjectInfo} from 'oc_vue_shared/client_utils/projects'

interface BlueprintGlobals {
    projectPath: string
    projectVisibility?: string
}

/** What the blueprint's page gives its editor about the project, or null if it can't be read. */
export async function fetchBlueprintGlobals(projectPath: string): Promise<BlueprintGlobals | null> {
    try {
        if(window.gon.unfurl_gui) {
            // names the project from its repository, which only the server can
            const {data} = await axios.get(`/${projectPath}/-/overview`)
            const page = new DOMParser().parseFromString(data, 'text/html')
            const path = page.querySelector<HTMLElement>('#js-oc-project-overview')?.dataset.projectPath
            return path ? {projectPath: path} : null
        }
        const info = await fetchProjectInfo(encodeURIComponent(projectPath))
        if(!info?.path_with_namespace) return null
        return {projectPath: info.path_with_namespace as string, projectVisibility: info.visibility}
    } catch(e) {
        console.warn('Could not read the blueprint project', e)
        return null
    }
}
