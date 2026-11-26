// The advanced searches run lately, kept in localStorage
import {clearRecentQueries, MAX_LABEL, MAX_RECENT, middleEllipsis, recentLabel, recentQueries, rememberQuery} from './recent-queries'

afterEach(() => localStorage.clear())

test('keeps the latest few, newest first, each once', () => {
    for(let i = 0; i < MAX_RECENT + 2; i++) rememberQuery(`#query?kind=q${i}`)
    rememberQuery('#query?kind=q3')
    const queries = recentQueries()
    expect(queries).toHaveLength(MAX_RECENT)
    expect(queries[0]).toEqual('#query?kind=q3')
    expect(queries.filter(q => q == '#query?kind=q3')).toHaveLength(1)
    expect(queries).not.toContain('#query?kind=q0')
})

test("what isn't a list of strings reads as none", () => {
    localStorage.setItem('uc-cloud-recent-queries', '{"not": "a list"}')
    expect(recentQueries()).toEqual([])
    localStorage.setItem('uc-cloud-recent-queries', 'not json')
    expect(recentQueries()).toEqual([])
    // and what isn't a pane's hash
    localStorage.setItem('uc-cloud-recent-queries', '["#query?kind=types", 3, "kind=types"]')
    expect(recentQueries()).toEqual(['#query?kind=types'])
})

test('storage that refuses writes leaves the list for the page', () => {
    const setItem = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    try {
        expect(rememberQuery('#query?kind=types')).toEqual(['#query?kind=types'])
    } finally {
        setItem.mockRestore()
    }
})

test('clearing empties it', () => {
    rememberQuery('#query?kind=types')
    expect(clearRecentQueries()).toEqual([])
    expect(recentQueries()).toEqual([])
})

test('reads as the text searched for, or the parameters', () => {
    expect(recentLabel('#search=postgres%20db')).toEqual('“postgres db”')
    expect(recentLabel('#query?kind=types&text=pg')).toEqual('kind=types&text=pg')
})

test('a long label is cut in the middle, keeping its start and end', () => {
    const query = 'kind=types&filter=/name<:["PostgresDB@unfurl.cloud/onecommons/std:generic_types"]'
    const short = middleEllipsis(query)
    expect([...short]).toHaveLength(MAX_LABEL)
    expect(short.startsWith('kind=types&filter=/na')).toBe(true)
    expect(short.endsWith('generic_types"]')).toBe(true)
    expect(short).toContain('…')
    expect(middleEllipsis('kind=types')).toEqual('kind=types')
    // counts characters, not UTF-16 units
    expect([...middleEllipsis('✓'.repeat(60))]).toHaveLength(MAX_LABEL)
})
