// The placeholder ResourceTypes a requirement can be filled with from the
// cloudmap: the root types of published blueprints, which picking deploys as a
// nested blueprint, built from a /cloudmap?kind=types response that follows each
// type's `source` artifact and that artifact's repository.

export type TypeRefs = string | Record<string, unknown> | null | undefined

interface CloudmapArtifact {
    dependencies?: Record<string, TypeRefs>
    metadata?: {description?: string, thumbnail_url?: string}
}

// mirrors TOSCA_METADATA_EXTENSION in unfurl's cloudmap_defs.py
export const TOSCA_METADATA_EXTENSION = 'unfurl.tosca.metadata'

interface CloudmapType {
    extends?: string[]
    // the blueprint artifact that defines it: recorded for a blueprint's root type
    source?: string
    metadata?: {title?: string, description?: string, thumbnail_url?: string}
    [TOSCA_METADATA_EXTENSION]?: {implementations?: string[]}
}

export interface CloudmapResponse {
    result?: {types?: Record<string, CloudmapType>}
    followed?: {
        artifacts?: Record<string, CloudmapArtifact>
        repositories?: Record<string, {protocols?: string[]}>
    }
    followed_truncated?: boolean
}

export interface CloudmapResourceType {
    __typename: 'ResourceType'
    name: string
    requirements: []
    extends: string[]
    title: string
    _sourceinfo: {file: string, url: string, incomplete: true}
    inputsSchema: Record<string, never>
    implementations: string[]
    directives: string[]
    description?: string
    icon?: string
    metadata?: {components: string[]}
}

export function typeRefNames(refs: TypeRefs): string[] {
    if(!refs) return []
    if(typeof refs == 'string') return [refs]
    return Object.keys(refs).filter(name => name != 'metadata')
}

function unquote(s: string) {
    try { return decodeURIComponent(s) }
    catch { return s }
}

// unfurl.repo.split_git_url: <repo url>#<revision>:<path>
export function splitGitUrl(url: string) {
    const hash = url.indexOf('#')
    if(hash == -1) return {repoUrl: url, path: ''}
    const fragment = url.slice(hash + 1)
    const colon = fragment.indexOf(':')
    return {repoUrl: url.slice(0, hash), path: colon == -1 ? '' : unquote(fragment.slice(colon + 1))}
}

// get_repository_url: the git:// url without user or fragment
function repositoryKey(artifactUrl: string) {
    const url = splitGitUrl(artifactUrl).repoUrl
    return url.replace(/^(git:\/\/)[^/@]*@/, '$1')
}

// Repository.git_url: the first protocol the repository lists
function cloneUrl(repositoryKey: string, protocols: string[] = []) {
    const url = repositoryKey.slice('git://'.length)
    const scheme = protocols[0]
    if(!scheme) return ''
    return scheme == 'ssh' ? `git@${url.replace('/', ':')}` : `${scheme}://${url}`
}

export function cloudmapTypes(response: CloudmapResponse | undefined): Record<string, CloudmapResourceType> {
    const types: Record<string, CloudmapResourceType> = {}
    const artifacts = response?.followed?.artifacts || {}
    const repositories = response?.followed?.repositories || {}

    for(const [name, cloudType] of Object.entries(response?.result?.types || {})) {
        const artifactUrl = cloudType.source
        if(!artifactUrl) continue
        const artifact = artifacts[artifactUrl] || {}
        let key = repositoryKey(artifactUrl)
        if(!repositories[key] && !key.endsWith('.git') && repositories[`${key}.git`]) key += '.git'
        const repository = repositories[key]
        const gitUrl = repository ? cloneUrl(key, repository.protocols) : artifactUrl.replace('git://', 'https://')

        const resourceType: CloudmapResourceType = {
            __typename: 'ResourceType',
            // a type record is keyed, and its extends written, by global names
            name,
            requirements: [],
            extends: cloudType.extends || [name],
            title: cloudType.metadata?.title || name.split('@')[0].split('.').pop()!,
            _sourceinfo: {file: splitGitUrl(artifactUrl).path, url: gitUrl, incomplete: true},
            inputsSchema: {},
            // a cloudmap analyzed before the analyzer recorded them doesn't say
            implementations: [...(cloudType[TOSCA_METADATA_EXTENSION]?.implementations ?? ['connect', 'create'])],
            // marks a placeholder: picking it fetches the real type from its repository
            directives: ['substitute'],
        }
        const description = cloudType.metadata?.description || artifact.metadata?.description
        if(description) resourceType.description = description
        const icon = cloudType.metadata?.thumbnail_url || artifact.metadata?.thumbnail_url
        if(icon) resourceType.icon = icon
        if(artifact.dependencies && Object.keys(artifact.dependencies).length) {
            resourceType.metadata = {components: Object.values(artifact.dependencies).flatMap(typeRefNames)}
        }
        types[name] = resourceType
    }
    return types
}
