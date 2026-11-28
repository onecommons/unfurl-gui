import resolve, {randomInt} from './generate'


test('one char', () => {
    expect(resolve({ranges: [[33,33]], len: 1})).toEqual('!')
})

test('two chars', () => {
    expect(resolve({ranges: [[33,33]], len: 2})).toEqual('!!')
})

test('alternating chars', () => {
    const resolved = resolve({ranges: [[33,34]], len: 50})
    expect(resolved).toContain('!')
    expect(resolved).toContain('"')
    expect(resolved).toMatch(/^(!|"){50}$/)
})

test('multiple ranges alternating', () => {
    const resolved = resolve({ranges: [[33, 33], [35, 35]], len: 50})
    expect(resolved).toContain('!')
    expect(resolved).toContain('#')
    expect(resolved).toMatch(/^(#|!){50}$/)
})

test('abcd', () => {
    const resolved = resolve({ranges: [[97,100]], len: 50})
    expect(resolved).toContain('a')
    expect(resolved).toContain('b')
    expect(resolved).toContain('c')
    expect(resolved).toContain('d')
    expect(resolved).toMatch(/^[abcd]{50}$/)
})

test('abcdEF', () => {
    const resolved = resolve({ranges: [[97,100], [69, 70]], len: 80})
    expect(resolved).toContain('a')
    expect(resolved).toContain('b')
    expect(resolved).toContain('c')
    expect(resolved).toContain('d')
    expect(resolved).toContain('E')
    expect(resolved).toContain('F')
    let lowercaseCount = 0
    for(let i = 0; i < resolved.length; i++) {
        if(resolved[i].toLowerCase() == resolved[i]) lowercaseCount++
    }

    expect(resolved).toMatch(/^[abcdEF]{80}$/)
})

test('numbers', () => {
    const resolved = resolve({preset: 'number', len: 100})
    expect(resolved).toContain('0')
    expect(resolved).toContain('1')
    expect(resolved).toContain('2')
    expect(resolved).toContain('3')
    expect(resolved).toContain('4')
    expect(resolved).toContain('5')
    expect(resolved).toContain('6')
    expect(resolved).toContain('7')
    expect(resolved).toContain('8')
    expect(resolved).toContain('9')
    expect(resolved).toMatch(/^\d{100}$/)
})

test('password', () => {
    const password = resolve({ranges: [[48, 57], [65, 90], [97, 122]], len: 15})
    expect(password).toMatch(/^[A-Za-z0-9]{15}$/)
})

test('password chars', () => {
    const password = resolve({ranges: [['0', '9'], ['a', 'z'], ['A', 'Z']], len: 15})
    expect(password).toMatch(/^[A-Za-z0-9]{15}$/)
})

test('password preset arg', () => {
    const password = resolve({preset: 'password'})
    expect(password).toMatch(/^[A-Za-z0-9]{15}$/)
})

test('password preset works for ghost', () => {
    for(let i = 0; i < 10; i++) {
        const password = resolve({preset: 'password'})
        expect(password).toMatch(/^(?=.*\d).{10,}$/)
    }
})

// mariadb/mysql
/*
test("password preset doesn't contain backslash", () => {
    for(let i = 0; i < 50; i++) {
        const password = resolve({preset: 'password'})
        expect(password).not.toContain('\\')
    }

})
*/

test('draws from crypto.getRandomValues, never Math.random', () => {
    const getRandomValues = jest.spyOn(crypto, 'getRandomValues')
    const mathRandom = jest.spyOn(Math, 'random')
    try {
        resolve({preset: 'password'})
        expect(getRandomValues).toHaveBeenCalled()
        expect(mathRandom).not.toHaveBeenCalled()
    } finally {
        getRandomValues.mockRestore()
        mathRandom.mockRestore()
    }
})

test('randomInt rejects the draws that would favour low values', () => {
    // 2**32 % 3 == 1: the top value would make 0 one draw more likely than 1 or 2
    const draws = [2 ** 32 - 1, 5]
    const getRandomValues = jest.spyOn(crypto, 'getRandomValues').mockImplementation(array => {
        array[0] = draws.shift()
        return array
    })
    try {
        expect(randomInt(3)).toEqual(2)
        expect(draws).toHaveLength(0)
    } finally {
        getRandomValues.mockRestore()
    }
})

test('randomInt covers its range, and refuses an empty one', () => {
    const seen = new Set()
    for(let i = 0; i < 500; i++) seen.add(randomInt(4))
    expect([...seen].sort()).toEqual([0, 1, 2, 3])
    expect(() => randomInt(0)).toThrow(RangeError)
    expect(() => randomInt(1.5)).toThrow(RangeError)
})

// the defaults unfurl's generate_string has (unfurl/tosca_plugins/functions.py)
test('with no ranges: letters, digits and punctuation, a letter or digit first, 10 of them', () => {
    const allowed = /^[A-Za-z0-9][A-Za-z0-9%()*+,\-./<>?=^_~]{9}$/
    const seen = new Set()
    for(let i = 0; i < 200; i++) {
        const value = resolve({})
        expect(value).toMatch(allowed)
        for(const c of value.slice(1)) seen.add(c)
    }
    // the punctuation is drawn too, not just allowed
    expect([...seen].some(c => '%()*+,-./<>?=^_~'.includes(c))).toBe(true)
    expect(resolve({len: 4})).toHaveLength(4)
})

test('with ranges and no len: 10 characters', () => {
    expect(resolve({ranges: [['a', 'c']]})).toMatch(/^[abc]{10}$/)
})
