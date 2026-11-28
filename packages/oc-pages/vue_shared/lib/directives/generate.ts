// [first, last], inclusive, as code points or single characters
type Range = [number | string, number | string]

interface GenerateParams {
    preset?: 'password' | 'number'
    ranges?: Range[]
    len?: number
    length?: number
}

function asNumber(n: number | string) {
    if(typeof n == 'string') {
        return n.charCodeAt(0)
    }

    return n
}

function rangeLength(range: Range) {
    return asNumber(range[1]) - asNumber(range[0]) + 1

}
function totalRangesLength(ranges: Range[]) {
    let result = 0
    for(const range of ranges) {
        result += rangeLength(range)
    }
    return result
}

const UINT32_RANGE = 2 ** 32

/**
 * A uniformly random integer in [0, n), from crypto.getRandomValues: what this
 * generates is used as secrets (passwords, the vault password), and
 * Math.random's state can be recovered from a few of its outputs. Draws that
 * would skew the result toward low values are rejected.
 */
export function randomInt(n: number): number {
    if(!Number.isInteger(n) || n < 1 || n > UINT32_RANGE) throw new RangeError(`can't draw from ${n} values`)
    const limit = UINT32_RANGE - (UINT32_RANGE % n)
    const draw = new Uint32Array(1)
    do {
        crypto.getRandomValues(draw)
    } while(draw[0] >= limit)
    return draw[0] % n
}

function getRandomCode(ranges: Range[]) {
    const r = randomInt(totalRangesLength(ranges))
    let lastAccumulated = 0
    for(let i = 0; i < ranges.length; i++) {
        const accumulated = totalRangesLength(ranges.slice(0, i + 1))
        if(r < accumulated) {
            const indexInRange = r - lastAccumulated
            return asNumber(ranges[i][0]) + indexInRange
        }
        lastAccumulated = accumulated
    }
}

// with neither preset nor ranges, what unfurl's generate_string draws from
// (unfurl/tosca_plugins/functions.py): letters and digits, then from the
// second character on, this punctuation too
const ALPHANUMERIC: Range[] = [[48, 57], [65, 90], [97, 122]]
const DEFAULT_PUNCTUATION = '%()*+,-./<>?=^_~'
// generate_string's length with neither preset nor len
const DEFAULT_LENGTH = 10

export default function resolve(params: GenerateParams): string {
    let len = params.length || params.len
    if(params.preset == 'password') {
        len = len || 15
        let password: string = resolve({ranges: [[48, 57], [65, 90], [97, 122]], len: len})
        if(!password.match(/\d/)) {
            const num = resolve({preset: 'number', len: 1})
            const index = randomInt(len)
            password = password.slice(0, index) + num + password.slice(index+1)
        }
        return password
    } else if (params.preset == 'number') {
        return resolve({ranges: [[48, 57]], len: len || 1})
    }
    len = len || DEFAULT_LENGTH
    if(!params.ranges) {
        const withPunctuation: Range[] = [...ALPHANUMERIC, ...[...DEFAULT_PUNCTUATION].map(c => [c, c] as Range)]
        const codes = Array.from(Array(len), (_, i) => getRandomCode(i ? withPunctuation : ALPHANUMERIC)!)
        return String.fromCodePoint(...codes)
    }
    const ranges = params.ranges
    const codes = Array.from(Array(len), () => getRandomCode(ranges)!)

    return String.fromCodePoint(...codes)
}
