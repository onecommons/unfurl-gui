// The placeholder ResourceTypes a requirement can be filled with from the
// cloudmap, whatever repositories the deployment imports: the root types of
// published blueprints, which picking deploys as a nested blueprint, and the
// concrete types of type libraries (std), which picking imports. Built from a
// /cloudmap?kind=types response that follows each type's `source` artifact and
// that artifact's repository, and a kind=artifacts response listing the type
// libraries with their repositories.

export type TypeRefs = string | Record<string, unknown> | null | undefined

interface CloudmapArtifact {
    dependencies?: Record<string, TypeRefs>
    metadata?: {description?: string, thumbnail_url?: string}
}

// mirrors TOSCA_METADATA_EXTENSION in unfurl's cloudmap_defs.py
export const TOSCA_METADATA_EXTENSION = 'unfurl.tosca.metadata'
// mirrors IMPLEMENTATION_REQUIREMENTS_LABEL in unfurl's analyzers.py
export const IMPLEMENTATION_REQUIREMENTS_LABEL = 'implementation_requirements'
export const TYPE_LIBRARY = 'cloudmap.artifacts.tosca.TypeLibrary'

interface CloudmapType {
    extends?: string[]
    // the blueprint artifact that defines it: recorded for a blueprint's root type
    source?: string
    metadata?: {title?: string, description?: string, thumbnail_url?: string}
    dependencies?: Record<string, TypeRefs>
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

/** /cloudmap?kind=artifacts&type=<TYPE_LIBRARY>, following each one's repository */
export interface CloudmapLibrariesResponse {
    result?: {artifacts?: Record<string, unknown>}
    followed?: {repositories?: Record<string, {protocols?: string[]}>}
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
    implementation_requirements: string[]
    directives: string[]
    description?: string
    icon?: string
    // always there: the builder reads metadata.deprecates off every candidate
    metadata: {components?: string[]}
}

/**
 * A ResourceType's `extends`, which starts with the type itself, from a
 * cloudmap type record's, which holds only its ancestors. A record written
 * before the analyzer stopped recording the type itself still names it.
 */
export function resourceTypeExtends(name: string, recorded?: string[] | null): string[] {
    return [name, ...(recorded ?? []).filter(ancestor => ancestor != name)]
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

// the package a qualified type name is defined in: Name@<package>:<module>
export function typePackage(name: string) {
    const at = name.indexOf('@')
    return at == -1 ? '' : name.slice(at + 1).split(':')[0]
}

function withoutGitSuffix(key: string) {
    return key.replace(/\.git$/, '')
}

export function cloudmapTypes(response: CloudmapResponse | undefined, libraries?: CloudmapLibrariesResponse): Record<string, CloudmapResourceType> {
    const types: Record<string, CloudmapResourceType> = {}
    const artifacts = response?.followed?.artifacts || {}
    const repositories = {...libraries?.followed?.repositories, ...response?.followed?.repositories}

    // each package's type library, by the repository it's in
    const libraryOf: Record<string, string> = {}
    for(const url of Object.keys(libraries?.result?.artifacts || {}).sort()) {
        libraryOf[withoutGitSuffix(repositoryKey(url)).slice('git://'.length)] ||= url
    }

    const libraryArtifacts = new Set(Object.keys(libraries?.result?.artifacts || {}))
    for(const [name, cloudType] of Object.entries(response?.result?.types || {})) {
        // a library's type may record the library itself as its source: it's still no blueprint's root
        const fromLibrary = !cloudType.source || libraryArtifacts.has(cloudType.source)
        // a library records implementations for the concrete types it defines;
        // a type recorded only as some blueprint's dependency has none
        if(fromLibrary && !cloudType[TOSCA_METADATA_EXTENSION]?.implementations) continue
        // a mirror names its types for another host: no library found, left out
        const artifactUrl = cloudType.source || libraryOf[typePackage(name)]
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
            extends: resourceTypeExtends(name, cloudType.extends),
            title: cloudType.metadata?.title || name.split('@')[0].split('.').pop()!,
            _sourceinfo: {file: splitGitUrl(artifactUrl).path, url: gitUrl, incomplete: true},
            inputsSchema: {},
            // a cloudmap analyzed before the analyzer recorded them doesn't say
            implementations: [...(cloudType[TOSCA_METADATA_EXTENSION]?.implementations ?? ['connect', 'create'])],
            implementation_requirements: typeRefNames(cloudType.dependencies?.[IMPLEMENTATION_REQUIREMENTS_LABEL]),
            // a blueprint's root is deployed as a nested blueprint; a library's type is
            // used as it is (picking either fetches the real type, from incomplete)
            directives: fromLibrary ? [] : ['substitute'],
            metadata: {},
        }
        const description = cloudType.metadata?.description || artifact.metadata?.description
        if(description) resourceType.description = description
        const icon = cloudType.metadata?.thumbnail_url || artifact.metadata?.thumbnail_url
        if(icon) resourceType.icon = icon
        if(artifact.dependencies && Object.keys(artifact.dependencies).length) {
            resourceType.metadata = {components: Object.values(artifact.dependencies).flatMap(refs => typeRefNames(refs))}
        }
        types[name] = resourceType
    }
    return types
}
