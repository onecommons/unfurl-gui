<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import type {Node} from '../index'
import MarkdownView from 'oc_vue_shared/components/oc/markdown-view.vue'
import DetectIcon from 'oc_vue_shared/components/oc/detect-icon.vue'
import {fetchComponents} from '../cloudmap-catalog'
import type {ResourceType} from '../cloudmap-catalog'

export default defineComponent({
  name: 'ResourceType',
  props: {
    item: {type: Object as PropType<Node>, required: true}
  },
  data() {
    return {
      // a blueprint's, read from the cloudmap when its tooltip opens
      fetchedComponents: [] as ResourceType[],
    }
  },
  watch: {
    item: {
      immediate: true,
      async handler(item: Node) {
        this.fetchedComponents = []
        const type = item?.data as unknown as ResourceType | undefined
        if(!type || type.metadata?.components) return
        try {
          const components = await fetchComponents(type)
          // a tooltip that moved on to another type keeps its own
          if(this.item === item) this.fetchedComponents = components
        } catch(e) {
          console.warn('Could not read the components of', type.name, e)
        }
      },
    },
  },
  computed: {
    sourceUrl() {
      return this.item?.data?._sourceinfo?.url
    },

    detailsUrl() {
      return this.item?.data?.details_url
    },

    title() {
      return this.item?.data?.title
    },

    icon() {
      return this.item?.data?.icon
    },

    description() {
      return this.item?.data?.description || ''
    },

    // from a /types export, resolved there (formatted-data.js); else fetched
    components() {
      return this.item?.data?.metadata?.components || this.fetchedComponents
    },
  },
  components: {
    MarkdownView,
    DetectIcon
  },
})
</script>
<template>
  <div class="gl-flex gl-flex-col">
    <div class="gl-flex gl-items-center">
      <div class="gl-flex gl-items-center gl-justify-center" style="width: 28px; height: 28px; background: white; border-radius: 50%;">
        <detect-icon :type="item.data" no-invert :size="20"/>
      </div>
      <!-- <img style="width: 1.25em; height: 1.25em; border-radius: 0.75em;" :src="icon"> -->
      <h6 class="gl-ml-2" style="max-width: 365px">{{title}}</h6>
    </div>
    <a v-if="detailsUrl" target="_blank" :href="detailsUrl">View Documentation</a>
    <a v-else-if="sourceUrl" target="_blank" :href="sourceUrl">View Project</a>
    <div style="max-width: 400px; max-height: 250px; overflow-y: auto; word-break: break-word;" class="gl-mt-2 gl-mb-2">
      <markdown-view style="max-width: 100%;" v-if="description" :content="description" />
    </div>
    <div v-if="components.length > 0">
      <b>Components:</b>
      <div>
        <span class="gl-flex gl-ml-2" :key="component.name" v-for="component in components">{{component.title}}<detect-icon class="gl-m-2" :type="component"/></span>
      </div>
    </div>
  </div>
</template>
<style scoped>
h6 {
  font-size: 1.05em;
  font-weight: bold;
  color: inherit !important;
  margin: 0;
}
</style>
