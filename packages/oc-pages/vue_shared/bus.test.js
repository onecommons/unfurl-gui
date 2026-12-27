import {mount} from '@vue/test-utils'
import {bus, listenWhileMounted} from './bus'

it('stops listening when the component is unmounted, and leaves the others listening', () => {
    const heard = []
    const page = name => mount({created() { listenWhileMounted(this, 'test-event', () => heard.push(name)) }, render: () => null})
    const first = page('first')
    page('second')
    first.unmount()
    bus.$emit('test-event')
    expect(heard).toEqual(['second'])
})
