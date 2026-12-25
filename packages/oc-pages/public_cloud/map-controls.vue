<script lang="ts">
import {defineComponent} from 'vue'
import {GlButton, GlFormSelect} from '@gitlab/ui'
export default defineComponent({
    emits: ['center', 'zoomin', 'zoomout'],
  name: 'MapControls',
  components: {
    GlButton,
    GlFormSelect
  },
  // not searchable, so gl-form-select rather than gl-collapsible-listbox
  viewOptions: [
    {value: 'Categories First', text: 'Categories First'},
    {value: 'Providers First', text: 'Providers First'}
  ],
  data() {
    const selected = location.search.includes('show=providers') ? 'Providers First': 'Categories First'
    return {selected}
  },
  watch: {
    selected(val) {
      if(val == 'Providers First') {
        location.search = 'show=providers'
      } else {
        location.search = ''
      }
    }
  }
})
</script>
<template>
  <div id="map-controls" class="map-controls-shell">
    <div class="map-controls-inner gl-flex gl-flex-wrap gl-justify-end gl-ml-7 gl-mr-7" style="pointer-events: none;">
      <div class="map-controls-stack gl-flex gl-flex-col gl-items-end">
        <div class="map-zoom gl-flex gl-flex-col zoom-buttons">
          <gl-button data-testid="map-center" @click="$emit('center')" size="small" icon="maximize" />
          <gl-button data-testid="map-zoomin" @click="$emit('zoomin')" size="small" icon="plus" class="gl-ml-0" />
          <gl-button data-testid="map-zoomout" @click="$emit('zoomout')" size="small" icon="dash" class="gl-ml-0" />
        </div>
        <div class="gl-flex zoom-buttons">
          <gl-form-select data-testid="map-select" v-model="selected" :options="$options.viewOptions" />
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.map-controls-shell {
  position: absolute;
  bottom: 1rem;
  right: 0;
  left: 0;
  z-index: 7;
  pointer-events: none;
}

.map-controls-inner {
  position: relative;
}

.map-zoom {
  width: 60px;
}

.zoom-buttons { pointer-events: all; }
.zoom-buttons :deep(i) { font-size: 1.5em; }

/* the size and corners of the Element UI controls these replaced; @gitlab/ui's
   are smaller and rounder, and stacked flush they read as separate pills */
.zoom-buttons :deep(.gl-button) {
  height: 34px;
  border-radius: 3px;
}
.zoom-buttons :deep(.gl-button .gl-icon) {
  width: 18px;
  height: 18px;
}
.zoom-buttons :deep(select) {
  width: 205px;
  height: 40px;
  border-radius: 4px;
}

/* one row, in the strip the chart leaves (--cloud-controls-height) */
@media (max-width: 700px) {
  .map-controls-shell {
    bottom: 0;
  }
  .map-controls-inner {
    margin-left: 0 !important;
    margin-right: 0 !important;
  }
  .map-controls-stack {
    flex-direction: row-reverse !important;
    align-items: center !important;
    justify-content: space-between;
    width: 100%;
    height: var(--cloud-controls-height, 44px);
  }
  .map-zoom {
    flex-direction: row !important;
    width: auto;
  }
  .zoom-buttons :deep(.gl-button) {
    width: 44px;
    height: 40px;
  }
  .zoom-buttons :deep(select) {
    width: 170px;
  }
}
</style>
