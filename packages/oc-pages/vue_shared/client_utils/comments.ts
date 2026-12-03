import axios from '~/lib/utils/axios_utils'

interface Note {
    type: string | null
}

interface Discussion {
    notes: Note[]
}

export function countComments(discussions: Discussion[]) {
    let count = 0

    for(const item of discussions) {
        for(const note of item.notes) {
            if(note.type == 'DiscussionNote' || note.type === null) count++
        }
    }

    return count
}

export async function lookupNumberOfComments(commentsIssueUrl: string) {
    // GitLab 19 links issues as work items, which have no discussions.json
    const issueUrl = commentsIssueUrl.replace(/\/-\/work_items\/(\d+)$/, '/-/issues/$1')
    const discussions: Discussion[] = (await axios.get(`${issueUrl}/discussions.json`))?.data

    return countComments(discussions)
}
