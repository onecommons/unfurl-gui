/*
 * Copied verbatim from the unfurl.cloud GitLab fork:
 *   app/assets/javascripts/lib/utils/vue3compat/compat_config.js
 *
 * Keep it byte-identical so a refresh from the fork stays a clean diff.
 */
export const compatConfig = {
  MODE: 2,

  GLOBAL_MOUNT: 'suppress-warning',
  GLOBAL_EXTEND: 'suppress-warning',
  GLOBAL_PROTOTYPE: 'suppress-warning',
  RENDER_FUNCTION: 'suppress-warning',

  INSTANCE_DESTROY: 'suppress-warning',
  INSTANCE_DELETE: 'suppress-warning',

  INSTANCE_ATTRS_CLASS_STYLE: 'suppress-warning',
  INSTANCE_CHILDREN: 'suppress-warning',
  INSTANCE_SCOPED_SLOTS: 'suppress-warning',
  INSTANCE_LISTENERS: 'suppress-warning',
  INSTANCE_EVENT_EMITTER: 'suppress-warning',
  INSTANCE_EVENT_HOOKS: false,
  INSTANCE_SET: 'suppress-warning',
  GLOBAL_OBSERVABLE: 'suppress-warning',
  GLOBAL_SET: 'suppress-warning',
  COMPONENT_FUNCTIONAL: 'suppress-warning',
  COMPONENT_V_MODEL: 'suppress-warning',
  COMPONENT_ASYNC: 'suppress-warning',
  CUSTOM_DIR: 'suppress-warning',
  OPTIONS_BEFORE_DESTROY: 'suppress-warning',
  OPTIONS_DATA_MERGE: false,
  OPTIONS_DATA_FN: false,
  OPTIONS_DESTROYED: 'suppress-warning',
  ATTR_ENUMERATED_COERCION: 'suppress-warning',
  ATTR_FALSE_VALUE: 'suppress-warning',

  CONFIG_WHITESPACE: 'suppress-warning',
  CONFIG_OPTION_MERGE_STRATS: 'suppress-warning',
  PRIVATE_APIS: 'suppress-warning',
  WATCH_ARRAY: 'suppress-warning',
};

/**
 * Compat keys that Jest enforces for our own components. When a component under
 * `(ee/|jh/)?app/assets/javascripts/` uses one of these keys, its spec fails. Warnings from
 * dependencies are ignored. See spec/frontend/__helpers__/vue_compat_warnings.js.
 *
 * Each key here must be `'suppress-warning'` in `compatConfig`, so specs keep the same behaviour.
 * A component that still needs an enforced key declares it in its own options with
 * `compatConfig: { KEY: 'suppress-warning' }`. To enforce a new key, add that marker to every
 * component that still uses it, then add the key here.
 */
export const jestCompatConfig = {
  COMPONENT_ASYNC: true,
  GLOBAL_PROTOTYPE: true,
  GLOBAL_SET: true,
  INSTANCE_ATTRS_CLASS_STYLE: true,
  INSTANCE_CHILDREN: true,
  INSTANCE_DELETE: true,
  INSTANCE_DESTROY: true,
  INSTANCE_EVENT_EMITTER: true,
  INSTANCE_SET: true,
  OPTIONS_BEFORE_DESTROY: true,
  OPTIONS_DESTROYED: true,
  PRIVATE_APIS: true,
};
