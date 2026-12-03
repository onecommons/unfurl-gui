<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {mapMutations, mapActions, mapGetters} from 'vuex'
import {compatibilityMountJobConsole, compatibilityUnmountJobConsole} from 'oc_vue_shared/compat'
const TEXT_HTML = 'text/html' // my editor can't figure out how to indent this string
const BOTTOM_MARGIN = -100

type JobConsoleApp = {$store?: {state?: any}} | null | undefined
export default defineComponent({
    props: {
        jobsData: {
            type: Array as PropType<Record<string, any>[]>,
            required: true
        }
    },
    data() {
        return {
            consoleApp: null as JobConsoleApp,
            timeout: null as number | null,
            initialCompletionState: null as 'complete' | 'incomplete' | null,
            linesRead: 0,
            autoscroll: true
        }
    },
    computed: {
        ...mapGetters(['windowHeight']),
        shouldScroll() {
            return this.autoscroll && !this.$route.hash.match(/L\d+/)
        }
    },
    watch: {
       windowHeight() {
           this.setConsoleHeight()
       }
    },
    methods: {
        ...mapActions(['fetchProjectEnvironments', 'loadDashboard', 'populateDeploymentItems', 'populateJobsList']),
        ...mapMutations(['clearPreparedMutations', 'pushMessage']),
        async mountJobsConsole() {
            this.consoleApp = await compatibilityMountJobConsole() as JobConsoleApp
        },
        async onComplete() {
            await Promise.all([
                this.loadDashboard(),
                this.populateJobsList()
            ])

            await this.populateDeploymentItems(this.$store.getters.getDashboardItems)

            // strange behavior with some state not getting cleaned up before clone
            // https://github.com/onecommons/gitlab-oc/issues/1231
            this.clearPreparedMutations()
        },
        visitJobLogSection(jobLogSection: Record<string, any>, highestLineNumber=0): number {
            if(jobLogSection.content && jobLogSection.lineNumber > highestLineNumber) {
                highestLineNumber = jobLogSection.lineNumber
                for(const contentSection of jobLogSection.content) {
                    if(contentSection.style == 'gl-hidden') {
                        try {
                          this.pushMessage({...JSON.parse(contentSection.text), lineNumber: jobLogSection.lineNumber})
                        } catch(e) {}
                    }
                }
            }
            else {
                if(jobLogSection.line) {
                    highestLineNumber = Math.max(highestLineNumber, this.visitJobLogSection(jobLogSection.line, highestLineNumber))
                }
                if(jobLogSection.lines) {
                    for(const line of jobLogSection.lines) {
                        highestLineNumber = Math.max(highestLineNumber, this.visitJobLogSection(line, highestLineNumber))
                    }
                }
            }
            return highestLineNumber
        },
        pollLogState(time=30) {
            clearTimeout(this.timeout as number | undefined)
            this.timeout = setTimeout(async () => {
                const state = this.consoleApp?.$store?.state
                let complete
                if(!state || (complete = state.job.complete) === undefined) {
                    this.pollLogState(time * 2)
                    return
                }
                switch(this.initialCompletionState) {
                    case 'complete':
                        break
                    case 'incomplete':
                        if(complete) {
                            await this.onComplete()
                        }
                    case null:
                        this.initialCompletionState = complete? 'complete': 'incomplete'
                        break

                }
                const consoleContainer = document.querySelector<HTMLElement>('#console-container')
                // unmounted while onComplete was awaited, which clearTimeout can't stop
                if(!consoleContainer) return
                for(const jobLogSection of state.jobLog) {
                    const newConsoleLength = this.visitJobLogSection(jobLogSection, this.linesRead)

                    if(this.shouldScroll && newConsoleLength > this.linesRead) {
                        consoleContainer.scrollTop = consoleContainer.scrollHeight - consoleContainer.offsetHeight
                    }
                    this.linesRead = newConsoleLength
                }

                this.pollLogState()
            }, time)
        },
        setConsoleHeight() {
            const consoleContainer = document.querySelector('#console-container') as HTMLElement
            consoleContainer.style.maxHeight = 'none'
            consoleContainer.style.height = (this.windowHeight - consoleContainer.getBoundingClientRect().y - BOTTOM_MARGIN) + 'px'
        }
    },
    async beforeCreate() {
        await import('./console-wrapper.css')
    },
    async mounted() {
        const url = this.jobsData[0]?.web_url

        const documentContents = await fetch(url).then(res => res.text())
        const elementMarkup = documentContents.match(/.*js-job-page.*/)![0]
        const tempDocument = (new DOMParser()).parseFromString(elementMarkup, TEXT_HTML)
        const element = tempDocument.querySelector('#js-job-page') as HTMLElement
        const dataset = element.dataset
        const consoleContainer = document.querySelector('#console-container') as HTMLElement
        this.setConsoleHeight()

        consoleContainer.appendChild(element)
        consoleContainer.classList.add('loaded')
        consoleContainer.onscroll = () => {
            const difference = Math.abs(consoleContainer.scrollHeight - consoleContainer.offsetHeight - consoleContainer.scrollTop)
            this.autoscroll = difference <= 25
        }

        this.mountJobsConsole()
        this.pollLogState()

    },
    beforeUnmount() {
        clearTimeout(this.timeout as number | undefined)
        compatibilityUnmountJobConsole(this.consoleApp)
    }
})
</script>
<template>
    <div v-pre id="console-container"/>
</template>
<style scoped>
#console-container.loaded {
  max-height: 700px;
  min-height: 100px;
  overflow-y: auto;
}

/*
#console-container :deep(.content-wrapper) {
  padding-bottom: 0;
}
*/
</style>
