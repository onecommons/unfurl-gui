<script lang="ts">
import _ from 'lodash';
import {__} from '~/locale';
import {nextTick, defineComponent} from 'vue'
import type {PropType} from 'vue'
import type {Form} from '@formily/core'
import {mapActions, mapMutations, mapGetters} from 'vuex'
import {GlCard} from '@gitlab/ui'
import {resolverName, tryResolveDirective} from 'oc_vue_shared/lib'
import {fields, schemaFieldComponents, FormProvider, FormLayout, getCustomTooltip, getUiDirective} from './oc_inputs/index.js'
import { GlTabs } from '@gitlab/ui';

import OcTab from 'oc_vue_shared/components/oc/oc-tab.vue'


type Json = Record<string, any>

const ComponentMap: Record<string, string> = {
  string: 'Input',
  textarea: 'Input',
  file: 'FileSelector',
  boolean: 'Checkbox',
  number: 'InputNumber',
  enum: 'Select',
  object: 'Editable.Popover',
  array: 'ArrayItems',
  password: 'FakePassword',
};

export default defineComponent({
  name: 'OcInputs',
  components: {
    FormProvider,
    FormLayout,
    OcTab,
    GlTabs,
    GlCard,
    ...schemaFieldComponents
  },

  props: {
    propertyPath: {
      type: Array as PropType<string[]>,
      default: () => []
    },
    card: {
      type: Object,
      required: true
    },
    wrapper: {
      type: String,
      default: () => 'gl-card'
    }
  },

  emits: ['setInputLength'],

  data() {
    return {
      form: null as Form | null,
      mainInputs: [] as Json[],
      saveTriggers: {} as Record<string, (deploymentName: unknown, field: Json, value: unknown, disregardUncommitted?: boolean) => void>,
      currentTabTitle: null as string | null,
      closed: false,
    }
  },

  computed: {
    ...mapGetters(['resourceTemplateInputsSchema', 'resolveResourceTemplateType', 'cardInputsAreValid', 'lookupEnvironmentVariable', 'userCanEdit']),

    isNested() {
      return this.propertyPath.length > 0
    },

    inputsSchema() {
      let schema = this.resourceTemplateInputsSchema(this.card)
      for(const component of this.propertyPath) {
        schema = schema.properties[component]
      }

      return schema
    },

    schemaFields() {
      // `|| {}`: resourceTemplateInputsSchema returns undefined for a type that
      // isn't resolved yet, and reading .properties off that threw during render
      // -- which Vue reports as nothing at all, so the card just looked empty.
      const schema = _.cloneDeep(this.inputsSchema) || {}

      if(!schema.properties) schema.properties = {}
      if(schema.additionalProperties) {
        schema.properties['$additionalProperties'] = {
          additionalProperties: schema.additionalProperties,
          default: {}, // This default should be fine because we are using the base prop (or it's default) to determine the current value
          title: '',
          type: 'object',
          additionalPropertiesAddLabel: schema.additionalPropertiesAddLabel

        }
      }
      return schema.properties
    },

    formValues() {
      // element formily needs ?? undefined for some reason
      const result = this.mainInputs.reduce((a, b) => Object.assign(a, {[b.name]: b.value ?? b.default ?? undefined}), {})
      return result
    },

    schema() {
      return {
        type: this.inputsSchema?.type,
        // seeded with propertyPath so a nested tab's field can't collide
        // with a same-named top-level one (both stay in the DOM under v-show)
        properties: this.convertProperties(this.schemaFields, this.propertyPath),
      }
    },

    innerTabs() {
      if(!this.isNested) return []
      const tabs = Object.entries(this.schemaFields).filter(([_, value]: [string, any]) => value.tab_title
      ).map(([name, value]) => ({[name]: value}))

      return Object.assign({}, ...tabs)
    },

    tabTitles() {
      return Object.assign({}, ...Object.entries(this.innerTabs).map(([name, value]: [string, any]) => ({[value.tab_title]: name})))
    },

    displayForm() {
      return this.form && this.currentTabTitle == null
    },

    tabTooltip() {
      const last = _.last(this.propertyPath)
      if(!getCustomTooltip(last)) return null
      return {...getCustomTooltip(last), f: () => ({$store: this.$store, card: this.card, large: true})}
    }
  },

  methods: {
    ...mapMutations([
      'pushPreparedMutation', 'setInputValidStatus', 'clientDisregardUncommitted'
    ]),
    ...mapActions([
      'updateProperty'
    ]),
    async validate() {
      let status = 'valid'
      let path
      try {
        // was using this because without the onMount => validate() setup validating individual fields did nothing
        // await this.form.validate()

        for(const key of Object.keys(this.formValues)) {
          const formField = this.form?.fields[key]
          // objects that are only parents of $additionalProperties have no data and can be skipped for validation
          // keyed by property name, so a data field, never a void (layout) one
          if (formField && formField.data && 'validate' in formField) {
            path = [...this.propertyPath, key].join('.')

            const {data, value} = formField
            if(value?.length === 0 && data.required && data.type == 'object' && data.additionalProperties?.required) {
              // skip validating empty required object
            } else {
              await formField.validate()
            }
            // per field: the status this loop used to carry marked every
            // field after an invalid one invalid too
            const fieldStatus = formField.invalid? 'error': 'valid'
            if(fieldStatus == 'error') status = 'error'
            this.updateFieldValidation(
              path,
              fieldStatus
            )
          }
        }
      } catch(e) {
        status = 'error'
        this.updateFieldValidation(
          path || 'all',
          status
        )
      }
    },
    selectTab(index: number) {
      // tab 0 is Properties, the form itself; the rest follow tabTitles
      this.currentTabTitle = index > 0 ? Object.keys(this.tabTitles)[index - 1] ?? null : null
    },
    inputTestid(namePath: string[]) {
      return `oc-input-${this.card.name}-${namePath.join('.')}`
    },

    // namePath is the chain of parent property names. It only affects test
    // ids: nested properties would otherwise collide with same-named
    // top-level ones, which is why specs used to scope by .el-popover.
    convertProperties(properties: Record<string, Json>, namePath: string[] = []) {
      return _.mapValues(properties, (value: Json, name: string) => {
        const currentValue: Json = {...value, name};
        const testid = this.inputTestid([...namePath, name])

        if(currentValue.sensitive && !this.userCanEdit) return null
        // user_settable but not for the GUI to show: its default is often a
        // server-side expression the export drops, so the field would render
        // empty and required and block deploy
        if(currentValue.visibility == 'hidden') return null

        if(!currentValue.type) {
          currentValue.type = 'string'
        }

        currentValue.title = currentValue.title ?? name;
        currentValue['x-decorator'] = 'FormItem'
        // the decorator wraps label, tooltip, addonAfter and feedback; the
        // widget itself carries data-testid
        currentValue['x-decorator-props'] = {'data-testid': `${testid}-item`}

        if(currentValue.type == 'number') {
          currentValue['x-decorator-props'].className = 'oc-input-number'
        }
        if(getCustomTooltip(name)) {
          currentValue['x-decorator-props'].tooltip = {...getCustomTooltip(name), f: () => ({$store: this.$store, card: this.card})}
        }
        if(currentValue.default?._generate) {
          currentValue['x-decorator-props'].addonAfter = {...getUiDirective('generate'), f: () => ({$store: this.$store, card: this.card, property: currentValue, inputsSchema: this.inputsSchema})}
        }

        currentValue.default = undefined
        currentValue['x-data'] = value

        let componentType = currentValue.type;

        currentValue['x-component-props'] = {
          placeholder: currentValue.placeholder || ' ',
          'data-testid': testid,
          componentType,
          name,
          schema: value,
        }

        if(currentValue.input_type) {
          currentValue['x-component-props']['type'] = currentValue.input_type
        }

        if (currentValue.tab_title) {
          // we haven't figured out recursion yet
          return null;
        }
        if (componentType === 'object' && currentValue.properties) {
          currentValue.properties = this.convertProperties(currentValue.properties, [...namePath, name])
        } else if (componentType === 'object' && currentValue.additionalProperties) {
          currentValue.items = {
            type: 'object',
            'x-decorator': 'ArrayItems.Item',
            properties: {
              space: {
                type: 'void',
                'x-component': 'Space',
                properties: {
                  key: {
                    'x-decorator': 'FormItem',
                    'x-component': 'Input',
                    'x-component-props': {
                      placeholder: 'key',
                      'data-testid': `${testid}-key`,
                      'data-input-type': 'string'
                    }
                  },
                  value: {
                    'x-decorator': 'FormItem',
                    'x-component': ComponentMap[currentValue.additionalProperties.type],
                    'x-component-props': {
                      placeholder: 'value',
                      'data-testid': `${testid}-value`,
                      'data-input-type': currentValue.additionalProperties.type || 'string'
                    }
                  },
                  remove: {
                    type: 'void',
                    'x-decorator': 'FormItem',
                    'x-component': 'ArrayItems.Remove',
                    'x-component-props': {
                      'data-testid': `${testid}-remove`
                    }
                  }
                }
              }
            }
          }
          currentValue.properties = {
            add: {
              type: 'void',
              title: currentValue.additionalPropertiesAddLabel || 'Add',
              'x-component': 'ArrayItems.Addition',
              'x-component-props': {
                'data-testid': `${testid}-add`
              }
            }
          }

          currentValue['x-decorator'] = 'FormItem'
          currentValue['x-component'] = 'ArrayItems'
          currentValue['x-component-props']['data-input-type'] = 'array'
          currentValue['type'] = 'array'

          // NOTE since this has 'type: object' but using the array component
          // return is needed here to avoid assigning ComponentMap['object'] to x-component
          return currentValue
        } else if (componentType === 'array') {
          const items = currentValue.items
          //items['x-decorator'] = 'ArrayItems.Item'
          //items['x-component'] = ComponentMap[items.type]
          currentValue.items = {
            type: 'object',
            'x-decorator': 'ArrayItems.Item',
            properties: {
              space: {
                type: 'void',
                'x-component': 'Space',
                properties: {
                  input: {
                    ...items,
                    'x-decorator': 'FormItem',
                    'x-component': ComponentMap[items.type],
                    'x-component-props': {
                      'data-testid': `${testid}-value`,
                      'data-input-type': items.type || 'string'
                    }
                  },
                  remove: {
                    type: 'void',
                    'x-decorator': 'FormItem',
                    'x-component': 'ArrayItems.Remove',
                    'x-component-props': {
                      'data-testid': `${testid}-remove`
                    }
                  }
                }
              }
            }
          }
          currentValue.properties = {
            add: {
              type: 'void',
              title: 'Add',
              'x-component': 'ArrayItems.Addition',
              'x-component-props': {
                'data-testid': `${testid}-add`
              }
            }
          }
        } else {
          if (currentValue.enum) {
            componentType = 'enum';
          } else if (currentValue.sensitive) {
            componentType = 'password';
          } else if (currentValue.const) {
            if (name[0] == "$") {  // internal properties like $toscatype
              currentValue['x-hidden'] = true;
            } else {
              currentValue['x-read-only'] = true;
            }
          }
        }

        if(currentValue.input_type) {
          componentType = currentValue.input_type
        }

        // set after componentType is final so enum/password/textarea report the
        // widget actually rendered; specs branch on this instead of the widget
        // library's own classes
        currentValue['x-component-props']['data-input-type'] = componentType

        // a sensitive textarea is masked too; its `type` prop makes the field multi-line
        currentValue['x-component'] = ComponentMap[currentValue.sensitive && componentType == 'textarea' ? 'password' : componentType]
        return currentValue;
      });
    },

    updateFieldValidation(path: string, status: string) {
      if(!path) return
      this.setInputValidStatus({card: this.card, path, status})
    },

    triggerSave(field: Json, value: unknown, disregardUncommitted?: boolean) {
      // mounted() can finish after the editor has been left, and would save the starting values to nothing
      if(this.closed) return
      const propertyName = field.name
      // debounce each property of a form separately in for autocomplete
      let triggerFn
      if(!(triggerFn = this.saveTriggers[propertyName])) {
        this.saveTriggers[propertyName] = triggerFn = _.debounce((deploymentName: unknown, field: Json, value: unknown, disregardUncommitted=false) => {
          // the editor has been left, perhaps for another deployment with a template of the same name
          if(this.$route.params.slug != deploymentName) return

          let schemaDefinition: Json | undefined
          try {
            schemaDefinition = this.schema.properties[field.name] ?? undefined
          } catch(e) {
            console.warn(`Couldn't look up schema definition for ${field.name}`)
          }

          // TODO move cloneDeep/serializer into another function
          let propertyValue = _.cloneDeepWith(value, function(value: unknown) {
            if(Array.isArray(value)) {
              if (value.length == 0) {
                return null
              }
              if (value.some((o: Json) => o?.input !== undefined)) {
                // I'm guessing we want to fall back on 'o' in case it's a new value, but this seems fragile
                return value.map((o: Json) => o?.input ?? o)
              } else if (value.some((o: Json) => o?.key !== undefined)) {
                const result: Json = {}
                const defaultValue = schemaDefinition?.additionalProperties?.type == 'string'? '': undefined
                for(const entry of value)  {
                  result[entry.key] = entry.value ?? defaultValue
                }
                return result
              }
            }
          })

          if(_.isEqual(propertyValue, [{}]) && schemaDefinition?.additionalProperties) {
            propertyValue = {}
          }


          const propertyPath = [...this.propertyPath]
          let propertyName = field.name

          if(propertyName == '$additionalProperties') {
            const values = {...this.form!.values} // set before any field can change

            delete values.$toscatype
            delete values.$additionalProperties

            propertyName = propertyPath.pop()

            propertyValue = {...propertyValue, ...values}
          }

          this.updateProperty({deploymentName, templateName: this.card.name, propertyName, propertyValue, propertyPath})
          if(disregardUncommitted && !this.card._uncommitted) this.clientDisregardUncommitted()

        }, 200)
      }

      triggerFn(this.$route.params.slug, field, value, disregardUncommitted)
    },

    cloneInner(next: Json, value: any) {
      if(Array.isArray(value) && value.length > 0 && !next.isMap) {
        return value.map(input => ({input}))
      }

      if(value?.get_env) {
          return this.lookupEnvironmentVariable(value.get_env) || ''
      }

      const resolvedDirective = tryResolveDirective(value)
      if(resolvedDirective) {
        next.dirty = true

        if(resolverName(value) == '_generate') {
          return ''
        }

        return resolvedDirective
      }
    },

    getMainInputs() {
      const result: Json[] = []

      const properties: Json[] = this.card.properties || []

      for (const [name, definition] of Object.entries(this.schemaFields) as [string, any][]) {
        try {
          if(definition.sensitive && !this.userCanEdit) continue
          if(definition.tab_title && !this.isNested) continue
          if(name == '$toscatype') continue

          const fullPropertyPath = [...this.propertyPath, name]
          const firstComponent = fullPropertyPath.shift()

          let firstComponentProperty
          let property = firstComponentProperty = properties.find(prop => prop.name == firstComponent)?.value

          for(const component of fullPropertyPath) {
            property = (property || {})[component]
          }

          if(name == '$additionalProperties') {
            let baseProp = firstComponentProperty
            for(const component of this.propertyPath.slice(1)) {
              baseProp = baseProp[component]
            }

            baseProp = {...baseProp}

            for(const field of Object.keys(this.schemaFields)) {
              delete baseProp[field]
            }

            property = baseProp
          }

          property = {fullPropertyPath: [...this.propertyPath, name], value: property, name, definition}

          const next = {...property, ...definition}

          if(next.isMap = next.additionalProperties && _.isObject(next.value)) {
            next.value = Object.entries(next.value).map(([key, value]) => ({key, value}))
          }

          const cloneInner = this.cloneInner.bind(this, next)

          next.value = _.cloneDeepWith(next.value, cloneInner)
          next.default = _.cloneDeepWith(next.default, cloneInner)

          result.push(next)
        } catch (e) {
          console.error(e)
        }
      }

      let len = 0
      for(const item of result) {
        if(item.name == '$additionalProperties') {
          len += item.value.length
        } else {
          len += 1
        }
      }

      this.$emit('setInputLength', len)
      return result
    }
  },
  beforeUnmount() {
    this.closed = true
  },
  async mounted() {
    const {createForm, onFieldInputValueChange} = await import("@formily/core")
    this.mainInputs = this.getMainInputs()
    const form = createForm({
        //initialValues: this.initialFormValues,
      values: this.formValues,
      effects: () => {
        onFieldInputValueChange('*', async (field, ...args) => {
          // I'm not sure this would work for autocomplete if we did on validate
          // on the other hand if we check valid here, I'm not sure whether it's updated or not yet
          // if(form.valid) this.triggerSave({...field.data, name: field.path.entire}, field.value);
          this.validate()
          const name = field.path.segments[0]
          const value = form.values[name]

          this.triggerSave({...field.data, name}, value);
        })
      }
    })
    this.form = form

    for(const input of this.mainInputs) {
      if(input.dirty) {
        this.triggerSave(input, input.value ?? input.initialValue, true)
      }
    }
    form.onMount = async () => {
      // we have to wait for the components to exist for formily to validate?
      await fields()
      await nextTick()
      this.validate()
    }
  }
})
</script>
<template>
<!-- Gate on the schema, not on the card's properties. The fields come from
     schemaFields; card.properties only supplies their current *values*, and a
     provider that was just created has none yet -- so gating on it rendered an
     "Inputs 4" tab with an empty body for every new DigitalOcean, Azure and
     K8s environment. getPrimaryCard is also {} when the route names a draft
     the store has no template for, hence the optional chaining. -->
<component :is="wrapper" ref="container" v-if="Object.keys(schemaFields || {}).length" class="oc-inputs" data-testid="oc_inputs">
  <component :is="tabTooltip" v-if="tabTooltip" />
  <!-- TODO display description here as well -->
  <!-- by GlTabs' index: oc-tab declares no click event, so a @click on it
       lands on the tab's hidden panel, never on the tab title clicked -->
  <gl-tabs v-if="Object.keys(tabTitles).length > 0" @input="selectTab">
    <oc-tab title="Properties"/>
    <oc-tab v-for="title in Object.keys(tabTitles)" :key="title" :title="title"/>
  </gl-tabs>
  <!-- v-show belongs on FormLayout, not FormProvider: the provider renders a
       fragment, and Vue 3 cannot apply a runtime directive to one. FormLayout
       renders the form's own div, which is what was being hidden anyway. -->
  <FormProvider v-if="form" :form="form">
    <FormLayout
        v-show="displayForm"
        data-testid="oc-inputs-form"
        :breakpoints="[680]"
        :layout="['vertical', 'horizontal']"
        :label-align="['left', 'left']"
        :label-wrap="true"
        feedback-layout="popover"
        tooltip-layout="icon"
    >
      <SchemaField :schema="schema"/>
    </FormLayout>
  </FormProvider>

  <div v-for="title in Object.keys(tabTitles)" :key="title" >
    <oc-inputs v-if="currentTabTitle == title" :card="card" :property-path="[...propertyPath, tabTitles[title]]" wrapper="div"/>
  </div>
</component>
</template>
<style scoped>
.oc-inputs :deep(.formily-element-array-items-card) {
  border: unset;
  background: unset;
}
.gl-dark .oc-inputs :deep(input::placeholder) {
    opacity: 0.7;
}
.oc-inputs {
  max-width: max(100%, 800px);
  overflow: hidden;
}

.formily-element-form-default {
  display: inline-flex;
  flex-direction: column;
}

.formily-element-form-default :deep(:not([role="tooltip"]), [role="button"]) {
}

.formily-element-form-default :deep([class^="formily-element-form-item"]) {
  display: inline-flex !important;
  justify-content: space-between;
  gl-flex-wrap: wrap;
}

.oc-inputs :deep(.formily-element-form-item-label) {
  flex-basis: fit-content;
}


.oc-inputs :deep(.formily-element-form-item-control) {
  flex-basis: content;
  flex-grow: 0;
}

.oc-inputs :deep(.formily-element-form-item-label-content) {
  /* required asterisk after label */
  display: flex;
  flex-direction: row-reverse;
}

.oc-inputs :deep(.formily-element-form-item-asterisk) {
  /* required asterisk after label */
  margin: 0 0 0 4px;
}

.gl-dark .oc-inputs :deep(.formily-element-form-item-label-content > label) {
  color: white;
}

.gl-dark .oc-inputs :deep(.formily-element-form-item-colon) {
  color: white;
}

.oc-inputs :deep(.formily-element-form-item-control-content) { justify-content: flex-end; }
.oc-inputs :deep(.formily-element-form-item-extra) {
  left: calc(100% - 350px);
  position: absolute;
  font-size: 0.8em;
  line-height: 1.1;
  max-height: 2.2em;
  overflow: hidden;
  margin-top: 0.1em;
  bottom: 0;
}

.oc-inputs :deep(.formily-element-form-item-control-content-component) {
  width: 350px !important;
  max-width: 350px;
}

.oc-inputs :deep(.formily-element-array-items-card) {
  padding: 0;
}

.oc-inputs :deep(.formily-element-array-base-addition) {
  margin-bottom: 8px;
}

.oc-inputs :deep(.formily-element-form-item-addon-after) {
  margin-bottom: 8px;
}

.oc-inputs :deep(.formily-element-form-item-control-content-component > :not(.formily-element-array-base-remove)) {
  width: 100%;
}

.oc-inputs :deep(.gl-card-body) {
  overflow: hidden;
  /* where el-card put it, so the form's inner width is unchanged */
  padding: 20px;
}

@media only screen and (min-width: 430px) {
    .oc-inputs :deep(.oc-input-number .formily-element-form-item-control-content-component) {
      width: 150px !important;
      max-width: 150px;
      margin-right: 200px;
    }
}

.oc-inputs :deep(.formily-element-form-item) {
  font-size: 1rem !important;
  position: relative;
  padding-bottom: 1.6em;
  margin-bottom: 1em;
}
.oc-inputs :deep(.formily-element-form-item-control .formily-element-form-item-control-content .formily-element-form-item-addon-after) {
  margin-left: 0;
}

/* hide the colon */
.oc-inputs :deep(.formily-element-form-item-colon) {
  opacity: 0;
}
</style>
