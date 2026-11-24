// The ResourceType records unfurl's _get_cloudmap_types (unfurl/server/cache.py)
// makes from a cloudmap's blueprint artifacts, built here from a /cloudmap response.
// cloudmap-types.fixture.json holds that function's own output to check against.

export type TypeRefs = string | Record<string, unknown> | null | undefined

interface CloudmapArtifact {
    instantiates?: Record<string, TypeRefs>
    dependencies?: Record<string, TypeRefs>
    metadata?: {description?: string, thumbnail_url?: string}
}

// mirrors TOSCA_METADATA_EXTENSION in unfurl's cloudmap_defs.py
export const TOSCA_METADATA_EXTENSION = 'unfurl.tosca.metadata'

interface CloudmapType {
    extends?: string[]
    metadata?: {title?: string, thumbnail_url?: string}
    [TOSCA_METADATA_EXTENSION]?: {implementations?: string[]}
}

export interface CloudmapResponse {
    result?: {artifacts?: Record<string, CloudmapArtifact>}
    followed?: {
        types?: Record<string, CloudmapType>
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

function normpath(path: string) {
    const out: string[] = []
    for(const segment of path.split('/')) {
        if(segment == '' || segment == '.') continue
        if(segment == '..' && out.length && out[out.length - 1] != '..') out.pop()
        else if(segment != '..' || !path.startsWith('/')) out.push(segment)
    }
    return out.join('/')
}

// unfurl.packages.get_package_id_from_url
function packageId(url: string) {
    const {repoUrl, path: repoPath} = splitGitUrl(url)
    let host = ''
    let path = repoUrl
    try {
        const parsed = new URL(repoUrl)
        host = parsed.hostname
        path = parsed.pathname
    } catch {
        // scp-like "git@host:path" has no scheme, so it is all path
    }
    path = normpath(path)
    if(path.endsWith('.git')) path = path.slice(0, -4)
    let id = host ? `${host}/${path}` : path
    if(repoPath && repoPath != '.') id += `.git/${repoPath}`
    return id
}

// ResourceTypesByName.expand_typename with no custom definitions
function expandTypename(name: string, qualifier: string) {
    if(name.includes('@')) return name
    name = name.split('tosca:').join('tosca.nodes.')
    // stands in for `in TOSCA_DEF`, which holds just the normative tosca.* types
    if(name.startsWith('tosca.')) return name
    return `${name}@${qualifier}`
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
    const cloudTypes = response?.followed?.types || {}
    const repositories = response?.followed?.repositories || {}

    for(const [artifactUrl, artifact] of Object.entries(response?.result?.artifacts || {})) {
        let key = repositoryKey(artifactUrl)
        if(!repositories[key] && !key.endsWith('.git') && repositories[`${key}.git`]) key += '.git'
        const repository = repositories[key]
        const gitUrl = repository ? cloneUrl(key, repository.protocols) : artifactUrl.replace('git://', 'https://')
        const qualifier = packageId(gitUrl)

        for(const refs of Object.values(artifact.instantiates || {})) {
            for(const typeName of typeRefNames(refs)) {
                const cloudType = cloudTypes[typeName]
                if(!cloudType) continue
                // a type's name is its key, as CloudMapDB reads it
                const name = expandTypename(typeName, qualifier)
                const resourceType: CloudmapResourceType = {
                    __typename: 'ResourceType',
                    name,
                    requirements: [],
                    extends: (cloudType.extends || []).map(e => expandTypename(e, qualifier)),
                    // a qualified name with no title gives e.g. "cloud/org/repo", as in python
                    title: cloudType.metadata?.title || name.split('.').pop()!,
                    _sourceinfo: {file: splitGitUrl(artifactUrl).path, url: gitUrl, incomplete: true},
                    inputsSchema: {},
                    // a cloudmap analyzed before the analyzer recorded them doesn't say
                    implementations: [...(cloudType[TOSCA_METADATA_EXTENSION]?.implementations ?? ['connect', 'create'])],
                    // marks a placeholder: picking it fetches the real type from its repository
                    directives: ['substitute'],
                }
                if(artifact.metadata?.description) resourceType.description = artifact.metadata.description
                const icon = cloudType.metadata?.thumbnail_url || artifact.metadata?.thumbnail_url
                if(icon) resourceType.icon = icon
                if(artifact.dependencies && Object.keys(artifact.dependencies).length) {
                    resourceType.metadata = {components: Object.values(artifact.dependencies).flatMap(typeRefNames)}
                }
                types[name] = resourceType
            }
        }
    }
    return types
}
