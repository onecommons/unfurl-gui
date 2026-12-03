<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import {GlCard, GlIcon} from '@gitlab/ui'
import {fetchCircleTypes, SELF_HOSTED} from './cloudmap-catalog'
import type {ResourceType} from './cloudmap-catalog'
import {cloudProviderFriendlyName} from 'oc_vue_shared/util'
import {graphHash} from './pane-history'
import {isPaneMaximized, togglePaneMaximized} from './pane-size'

// every type of one circle of the cloud chart, what its "+K more" bubble opens
export default defineComponent({
  name: 'CircleTypes',
  components: {GlCard, GlIcon},
  props: {
    category: {type: String, required: true},
    cloud: {type: String, required: true},
    fetchTypes: {type: Function as PropType<typeof fetchCircleTypes>, default: fetchCircleTypes},
  },
  data() {
    return {
      types: [] as ResourceType[],
      loaded: false,
      error: '',
      maximized: isPaneMaximized(),
    }
  },
  async created() {
    try {
      this.types = await this.fetchTypes(this.category, this.cloud)
    } catch(e) {
      this.error = e instanceof Error ? e.message : String(e)
    } finally {
      this.loaded = true
    }
  },
  computed: {
    cloudTitle(): string {
      if(this.cloud == SELF_HOSTED) return 'Self-Hosted'
      return cloudProviderFriendlyName(this.cloud) || this.cloud.split('@')[0]
    },
  },
  methods: {
    typeHref(type: ResourceType) {
      return graphHash(type.name, 'Type')
    },
    toggleMaximized() {
      this.maximized = togglePaneMaximized()
    },
    home() {
      window.location.hash = ''
    },
  },
})
</script>

<template>
  <gl-card class="circle-types gl-ml-7 gl-mr-7">
    <template #header>
      <div class="circle-head">
        <h2 class="circle-title">{{ category }} &middot; {{ cloudTitle }}</h2>
        <div class="circle-actions">
          <button
            class="circle-close"
            :title="maximized ? 'Restore' : 'Maximize'"
            :aria-label="maximized ? 'Restore the chart' : 'Maximize'"
            :aria-pressed="maximized ? 'true' : 'false'"
            data-testid="circle-types-maximize"
            @click="toggleMaximized"
          ><gl-icon :name="maximized ? 'minimize' : 'maximize'" :size="16" /></button>
          <button class="circle-close circle-home" title="Home: the chart's overview" data-testid="circle-types-home" @click="home">
            <gl-icon name="home" :size="16" />
            <span>Home</span>
          </button>
        </div>
      </div>
    </template>
    <div v-if="!loaded" class="circle-status">Loading…</div>
    <div v-else-if="error" class="circle-status error" data-testid="circle-types-error">{{ error }}</div>
    <div v-else-if="!types.length" class="circle-status">No types</div>
    <ul class="circle-list">
      <li v-for="type in types" :key="type.name" class="circle-row" data-testid="circle-type">
        <img v-if="type.icon" :src="type.icon" alt="" class="circle-icon">
        <div class="circle-main">
          <!-- selects the type, as its bubble does -->
          <a :href="typeHref(type)" class="circle-name" data-testid="circle-type-select">{{ type.title }}</a>
          <a v-if="type.details_url" :href="type.details_url" target="_blank" class="circle-docs">Documentation</a>
          <span v-if="type.description" class="circle-description">{{ type.description }}</span>
        </div>
      </li>
    </ul>
  </gl-card>
</template>

<style scoped>
.circle-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}
.circle-title {
  margin: 0;
  font-size: 1.1rem;
}
.circle-close {
  border: 1px solid rgba(36, 123, 125, 0.4);
  border-radius: 4px;
  background: transparent;
  padding: 0.25rem 0.75rem;
}
.circle-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.circle-row {
  display: flex;
  gap: 0.75rem;
  align-items: flex-start;
  padding: 0.6rem 0.8rem;
  border-top: 1px solid rgba(36, 123, 125, 0.08);
}
.circle-icon {
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.circle-main {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
}
.circle-name {
  font-weight: 600;
}
.circle-docs {
  font-size: 0.8rem;
}
.circle-description {
  font-size: 0.85rem;
  opacity: 0.8;
}
.circle-status {
  padding: 0.8rem;
}
.circle-status.error {
  color: var(--gl-text-color-danger);
}
.circle-actions {
  display: flex;
  gap: 0.5rem;
}
.circle-home {
  display: flex;
  align-items: center;
  gap: 0.35rem;
}
</style>
