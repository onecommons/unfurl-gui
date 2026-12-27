<script lang="ts">
import {defineComponent} from 'vue'
import type {PropType} from 'vue'
import { GlButton, GlCard, GlIcon, GlBadge, GlTooltipDirective} from "@gitlab/ui";
import commonMethods from '../mixins/commonMethods';
import {mapGetters} from 'vuex'
import { bus } from 'oc_vue_shared/bus';
import StatusIcon from 'oc_vue_shared/components/oc/Status.vue'
import {DetectIcon} from 'oc_vue_shared/components/oc'
import {generateCardId} from 'oc_vue_shared/util'
import templateMixin from './template-mixin'

import { __ } from '~/locale';

export default defineComponent({
    name: "OcCard",
    directives: {
        GlTooltip: GlTooltipDirective,
    },
    components: {
        GlButton,
        GlCard,
        GlIcon,
        GlBadge,
        StatusIcon,
        DetectIcon
    },
    mixins: [templateMixin, commonMethods],
    props: {
        isPrimary: {
            type: Boolean,
            default: false
        },
        readonly: {
            type: Boolean,
            default: false
        },
        customTitle: {
            type: String,
            required: false,
            default: null,
        },
        // null when deployment-resources' filter leaves out its primary card;
        // the header renders only with one
        card: {
            type: Object as PropType<Record<string, any> | null>,
            required: false,
        },
        childClass: {
            default: () => ({}),
            required: false,
            type: Object
        },
        badgeHeader: {
            type: Object,
            required: false,
            default: () => {
                return {
                    isActive: false,
                    text:"",
                }
            }
        },
        displayValidation: {
            type: Boolean,
            default: true,
        },
        displayStatus: {
            type: Boolean,
            default: false,
        },
        useStatus: {
            type: Number,
            default: null
        },
        tooltip: String,
        children: {
            type: Array as PropType<Record<string, any>[] | null>,
            required: false,
            default: null
        },
        removable: Boolean,
        // When true, the card starts collapsed AND its #content slot is
        // NOT rendered until the user expands it.
        startCollapsed: {
            type: Boolean,
            default: false
        },
        // When true, propagate startCollapsed to every nested child
        // rendered from _children. Lets a primary card mount instantly
        // while its siblings render as collapsed
        // headers that expand on click.
        collapseChildren: {
            type: Boolean,
            default: false
        }
    },
    emits: ['deleteNode'],
    data() {
        return {
            title: null,
            iconSection: false,
            expanded: !this.startCollapsed,
            // Tracks whether we've ever been expanded so the content
            // subtree stays mounted once shown (subsequent collapse is
            // CSS-only, no remount cost).
            everExpanded: !this.startCollapsed,
            setHeight: false,
        };
    },
    updated() {
        this.adaptWidth()
    },
    computed: {
        primaryPropsDelete() {
            return {
                text: __("Delete"),
                attributes: {category: "primary", variant: "danger"},
            };
        },

        cancelProps() {
            return {
                text: __("Cancel"),
            };
        },
        id() {
            return generateCardId(this.card?.name)
        },
        ...mapGetters([
            'isMobileLayout',
            'cardIsValid',
            'getCardType',
            'resolveResourceTypeFromAny',
            'getDeployments',
            'getDeploymentDictionary',
            'getDeployment',
            'getCardsInTopology'
        ]),

        badgeHeaderText() {
            const type = this.getCardType(this.card)
            const result = this.$props.badgeHeader.text || this.resolveResourceTypeFromAny(type)?.title
            return result
        },
        status() {
            return this.useStatus ?? this.card?.status
        },

        statusIconProps() {
            const card = this.card
            const isValid = this.cardIsValid(card)

            const size = this.isPrimary? 24: 16
            const className = []
            if(isValid && this._displayValidation) className.push('icon-green')
            let title
            if (this._displayValidation && !this.tooltip) title = isValid? 'Complete': `${this.customTitle || card?.title} is Incomplete`
            const name = isValid? 'check-circle-filled': 'error-filled'
            const isProtected = this.card?.['protected']
            return {name, size, 'class': className, title, isProtected}
        },

        validationIconProps() {
            return {...this.statusIconProps, title: this.tooltip || this.statusIconProps.title}
        },

        _readonly() {
            return this.readonly || this.card?.imported || this.card?.readonly
        },

        canRemove() {
            const card = this._card
            if(!card) return false
            if(this.removable) return true
            return (
                !this.isPrimary &&
                !this._readonly &&
                !card._permanent &&
                !card._deployed
            )
        },

        _displayValidation() {
            return this.displayValidation && ! this._readonly
        },

        _displayStatus() {
            return this.displayStatus || this._readonly
        },

        childAttrs() {
            const attrs: Record<string, any> = {}

            for(const key of ['displayValidation', 'displayStatus', 'readonly', 'childClass']) {
                attrs[key] = this[key]
            }
            if(this.collapseChildren) {
                attrs.startCollapsed = true
                // Nested grandchildren inherit the same lazy behavior so
                // the whole subtree stays cheap until the user drills in.
                attrs.collapseChildren = true
            }

            return attrs
        },

        _children(): Record<string, any>[] {
            return this.children ?? this.getCardsInTopology(this.card?.name)
        },

        deleteAction() {
            if(this._readonly) {
                return 'Disconnect'
            }
            return 'Delete'
        },

        removeButtonText() {
            if(this._readonly) {
                return 'Disconnect'
            }
            return 'Remove'
        }
    },
    methods: {

        onDeleteNode(...args: unknown[]) {
            this.$emit('deleteNode', ...args)
        },

        openDeletemodal() {
            const payload = {...this.card, action: this.deleteAction}
            // TODO get rid of bus
            bus.$emit('deleteNode', payload);

            this.$emit('deleteNode', payload)
        },

        adaptWidth() {
            const container = this.$refs.container as HTMLElement | undefined
            if(!container) return
            if(!this.expanded) {
                container.style.marginTop = `-${container.offsetHeight}px`
            } else {
                container.style.marginTop = '0px'
            }
        },

        onHeaderClick(e: MouseEvent) {
            // Primary card isn't collapsible — no click toggle there.
            if (this.isPrimary) return
            // Ignore clicks on interactive descendants so buttons, links,
            // tooltips, inputs, the delete control, and the chevron itself
            // aren't "stolen" by the header-wide toggle.
            const target = e.target as Element | null
            if (target?.closest && target.closest(
                'button, a, input, textarea, select, [role="button"], .gl-button, .card-toggle'
            )) return
            this.toggleCard()
        },

        toggleCard() {
            if (!this.setHeight) {
                // start-collapsed cards have no mounted content yet —
                // nothing to measure, no animation possible on first
                // expand. Flip state immediately and skip the rAF dance
                // so the click actually does something.)
                if (!this.everExpanded) {
                    this.setHeight = true
                    this.expanded = true
                    this.everExpanded = true
                    return
                }
                this.adaptWidth()
                requestAnimationFrame(this.toggleCard)
                this.setHeight = true
                return
            }
            this.expanded = !this.expanded
            if (this.expanded) this.everExpanded = true
            this.adaptWidth()
        }
    }
});

</script>
<template>
    <gl-card class="oc-card" :class="{primary: isPrimary}" :header-class="['gl-flex',  'header-oc']">
        <template #header>
            <div :id="id" :data-testid="card?.name && ('card-' + card.name)" class="gl-flex gl-relative gl-w-full gl-justify-between" :class="{'oc-card-header-clickable': !isPrimary}" @click="onHeaderClick">
                <div class="gl-flex oc-card-header gl-justify-between gl-w-full">
                    <slot name="header">
                        <div v-if="card" class="align_left gl-flex gl-items-center flex-one gl-flex-wrap">
                            <div class="gl-flex gl-pt-2 gl-pb-2 gl-mr-3">
                                <detect-icon v-if="card && card.type" :size="isPrimary? 24: 18" class="gl-flex gl-mr-2 icon-gray" :type="resolveResourceTypeFromAny(card.type)"/>
                                <h4 class="gl-my-0 oc_card_title">{{ customTitle || _card.title }}</h4>
                            </div>
                            <detect-icon v-if="_displayValidation" v-gl-tooltip.hover data-testid="card-validation-icon" v-bind="validationIconProps" />
                            <div v-if="_displayStatus" class="gl-flex gl-pt-2 gl-pb-2 badges-container">
                                <slot name="status">
                                    <gl-badge v-if="!isMobileLayout && badgeHeaderText" class="gl-tab-counter-badge gl-mr-3" >
                                        <detect-icon :size="16" name="tag"/>
                                        <div class="gl-ml-2">{{ badgeHeaderText }}</div>

                                    </gl-badge>
                                    <!-- after statusIconProps, whose size is the validation icon's: Vue 3 lets the later binding win -->
                                    <status-icon :state="card.state" :status="status" :card="card" display-text v-bind="statusIconProps" :size="16" />
                                </slot>
                            </div>
                        </div>

                    </slot>
                    <div class="gl-flex gl-items-center">
                        <!-- `card` is null whenever the parent's filter rejects
                             it. Vue 2 ignored v-bind of a nullish value; Vue 3's
                             renderSlot reads .key off it and throws, taking the
                             whole subtree down. -->
                        <slot name="controls" v-bind="card || {}">
                            <gl-button v-if="canRemove" @click="openDeletemodal" class="controls">
                                <div class="gl-flex gl-items-center">
                                    <gl-icon name="remove" />
                                    <div> {{__(removeButtonText)}} </div>
                                </div>
                            </gl-button>

                        </slot>
                        <span class="card-toggle" @click.stop="toggleCard" v-if="!isPrimary">
                            <gl-icon :name="expanded? 'chevron-down': 'chevron-left'" :size="24"></gl-icon>
                        </span>
                    </div>
                </div>

            </div>
        </template>
        <div ref="containerOuter" class="card-content-outer" :class="{active: setHeight}">
            <!-- Lazy: until the card has been expanded at least once,
                 don't render the content container at all. This avoids
                 the container's top/bottom padding (~28 px) taking space
                 in the collapsed state — the old adaptWidth() negative-
                 margin trick depended on a real offsetHeight measurement
                 that's 0 while the parent is display:none. -->
            <div v-if="everExpanded" ref="container" class="card-content-container" :class="{collapsed: !expanded, active: setHeight}">
                <slot name="content" v-bind="card || {}"></slot>

                <div v-if="_children.length > 0">
                    <!-- could also be v-bind="$attrs" -->
                    <oc-card
                            v-for="card in _children"
                            :key="card.name"
                            :card="card"
                            @deleteNode="onDeleteNode"
                            v-bind="childAttrs"
                            :class="childClass"
                    >
                        <template #child-controls="card">
                            <slot name="child-controls" v-bind="card || {}" />
                        </template>
                        <template #child-content="card">
                            <slot name="child-content" v-bind="card || {}"/>
                        </template>
                        <template #controls="card">
                            <slot name="child-controls" v-bind="card || {}" />
                        </template>
                        <template #content="card">
                            <slot name="child-content" v-bind="card || {}"/>
                        </template>
                    </oc-card>
                </div>
            </div>
        </div>
        <template v-if="$slots['footer-controls']" #footer>
            <div class="gl-flex gl-justify-end">
                <slot class="float-right" name="footer-controls" />
            </div>
        </template>
    </gl-card>
</template>
<style >
.oc_card_title {
    font-style: normal;
    font-weight: 700;
    font-size: 14px;
}
.card_advance_view {
    font-size: 14px;
    line-height: 16px;
    text-align: right;
}
.flex-one {
    flex: 1;
}
.primary-card ~ .gl-card-body {
	background-color: #EEEEEE38 !important;
}
.primary-card .oc_card_title {
	font-size: 18px !important;
}
</style>

<style scoped>
/*issue with line height on other header items*/
.dropdown-container :deep(button.dropdown-toggle) {
    margin: -0.5rem 0;
}
.card-content-outer {
    overflow-y: hidden;
    max-width: 100%;
}

.card-content-container {
    /* I'm not sure why this was important */
    /*padding-top: 2em !important;*/

    padding: 1em;
    max-width: 100%;
}

.card-toggle {
    margin-left: 0.5em;
    display: inline-flex;
}

/* Whole header bar toggles the card on non-primary cards. Cursor hint
   so users know it's clickable, not just the chevron. */
.oc-card-header-clickable {
    cursor: pointer;
}

@media only screen and (max-width: 768px) {
    .card-content-container {
        padding: 1em 0;
    }
    .card-toggle {
        margin-left: 0;
    }
    .oc-card.primary {
        margin-left: -1em;
        margin-right: -1em;
    }

    .oc-card :deep(.gl-card-body) {
        padding: 0
    }
    .oc-card.primary :deep(.gl-card-footer) {
        /* TODO move this into global css */
        background: rgb(227, 247, 255);
    }
    .gl-dark .oc-card.primary :deep(.gl-card-footer) {
        background:  transparent !important;
    }
}

.oc-card:not(.primary) :deep(.gl-card-body) {
    background-color: white;
    /* sorry Mathew */
}
.gl-dark .oc-card:not(.primary) :deep(.gl-card-body) {
    background-color: transparent;
}


.oc-card:not(.primary) h4 {
    font-size: 1rem !important;
}

.oc-card.primary h4 {
    font-size: 1.25rem;
    margin-bottom: -0.1em;
    display: inline-flex;
    align-items: center;
}

.oc-card :deep(.gl-card-body) {
    background-color: #FBFBFB;
}
.gl-dark .oc-card :deep(.gl-card-body) {
    background-color: transparent;
}
.oc-card {
    border-color: #DBDBDB !important;
}
.gl-dark .oc-card {
    border-color: #777 !important;
}
:global(.gl-dark .oc-inputs label) {
    color: #999 !important;
}

.card-content-container.active {
    transition: margin-top 0.5s;
}

/*
.card-content-container.collapsed {
    transform: translate(0%, -100%);
}
*/

.card-content-container :deep(.gl-card-body) {
    padding: 0 1em;
}

.controls {
    padding: 0.4em;
    margin: 0 0.25em;
}

.oc-card :deep(.oc-card-header > *) {
  min-height: 32px;
  margin-bottom: -0.914px;
}

/* @gitlab/ui 136 dropped the size prop, so the .md class this used to key on
   is gone; the padding trim is still wanted. */
.oc-card :deep(.oc-card-header .gl-badge) {
  padding-top: 0.125rem;
  padding-bottom: 0.125rem;
}

.oc-card :deep(.gl-card-header) {
  display: flex;
  align-items: center;
}

.oc-card.primary > .gl-card-header .badges-container {
    transform: scale(1.1);
    border-style: solid;
    border-width: 0 1em;
    border-color: transparent;
}

</style>
