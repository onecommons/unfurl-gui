<script lang="ts">
import {defineComponent} from 'vue'
import { GlModal, GlModalDirective, GlSkeletonLoader, GlFormGroup, GlFormInput } from '@gitlab/ui';
import { mapState, mapGetters, mapActions, mapMutations } from 'vuex';
import { FLASH_TYPES, hideFlash } from 'oc_vue_shared/client_utils/oc-flash';
import { projectPathToHomeRoute } from 'oc_vue_shared/client_utils/dashboard';
import _ from 'lodash'
import type {LocationQueryRaw} from '@gitlab/vue-router-vue3'
import { __ } from '~/locale';
import OcCard from '../../components/shared/oc_card.vue';
import OcList from '../../components/shared/oc_list.vue';
import OcInputs from '../../components/shared/oc_inputs.vue'
import OcListResource from '../../components/shared/oc_list_resource.vue';
import OcTemplateHeader from '../../components/shared/oc_template_header.vue';
import TemplateButtons from '../../components/template/template_buttons.vue';
import { listenWhileMounted } from 'oc_vue_shared/bus';
import { slugify, generateCardId } from 'oc_vue_shared/util'
import { deleteDeploymentTemplate } from '../../store/modules/deployment_template_updates'
import {fetchUserHasWritePermissions, setMergeRequestReadyStatus, createMergeRequest, listMergeRequests} from 'oc_vue_shared/client_utils/projects'
import {normpath} from 'oc_vue_shared/lib/normalize'
import {blueprintDefaultBranch, homeProjectDefaultBranch} from 'oc_vue_shared/mixins/default-branch'
import * as routes from '../../router/constants'
import { returnToBlueprint } from '../../router/open-editor'
import type {NavigationGuardNext, RouteLocationNormalized} from '@gitlab/vue-router-vue3'

interface Modal {show(): void, hide(): void}
interface DeployOptions {forceCheck?: boolean, dryRun?: boolean}
type Json = Record<string, any>


export default defineComponent({
  name: 'TemplatesPage',
  mixins: [blueprintDefaultBranch, homeProjectDefaultBranch],
  components: {
    GlModal,
    GlSkeletonLoader,
    GlFormGroup,
    GlFormInput,
    OcCard,
    OcList,
    OcInputs,
    OcListResource,
    OcTemplateHeader,
    TemplateButtons,
  },


  directives: {
    GlModal: GlModalDirective
  },

  data() {
    return {
      selfBranch: null as string | null,
      uiTimeout: null as ReturnType<typeof setTimeout> | null,
      createNodeResourceData: {} as Json,
      connectNodeResourceData: {} as Json,
      deleteNodeData: {} as Json,
      componentKey: 0,
      startedTriggeringDeployment: false,
      touched: false,
      dataWritten: false,
      requirementTemp: {} as Json,
      resourceName: '',
      userEditedResourceName: false,
      alertNameExists: null as boolean | null,
      titleKey: '',
      completedRequirements: false,
      completedMainInputs: false,
      activeSkeleton: true,
      failedToLoad: false,
      selected: {} as Json,
      autoSaveTime: 2000,
      nodeTitle: '',
      nodeChildren: [] as unknown[],
      nodeLevel: null,
      nodeAction: '',
      durationOfAlerts: 5000,
      checkedNode: true,
      // '' until something is picked; the connect button is disabled until then
      selectedServiceToConnect: '' as '' | Json,
      jobsData: null,
      mergeRequest: null as Json | null,
      // where the deployment being edited was when the editor opened; null for a new one
      openedDeployPath: null as string | null
    };
  },

  computed: {
    ...mapState(['project']),
    ...mapGetters([
      'pipelinesPath',
      'resolveResourceTypeFromAny',
      'getRequirementSelected',
      'getTemplate',
      'getPrimaryCard',
      'getCardsStacked',
      'getDeploymentTemplate',
      'getDeployment',
      'getDependencies',
      'hasPreparedMutations',
      'safeToNavigateAway',
      'requirementMatchIsValid',
      'resolveRequirementMatchTitle',
      'resolveRequirementMatchChildren',
      'dependenciesRemovableWith',
      'cardIsValid',
      'getUsername',
      'getHomeProjectPath',
      'getCurrentNamespace',
      'getCurrentEnvironment',
      'availableResourceTypesForRequirement',
      'getValidConnections',
      'lookupConfigurableTypes',
      'lookupEnvironment',
      'lookupDeployPath',
      'hasDeployPathKey',
      'getParentDependency',
      'getPrimary',
      'environmentsAreReady',
      'editingDeployed',
      'deployTooltip',
      'hasCriticalErrors',
      'userCanEdit',
      'getApplicationBlueprint',
      'isAcknowledged',
      'getGlobalVars',
      'providerTypesForEnvironment',
      'blueprintRepositories',
      'environmentTypeRepositories',
      'infallibleGetCardTitle',
      'getDeploymentDictionaries',
      'getDeploymentDictionary',
    ]),

    // loading a new deployment stages changes of its own, so staged changes alone don't mean there is work to lose
    wouldLoseChanges(): boolean {
      return (this.touched && !this.safeToNavigateAway) || (this.startedTriggeringDeployment && !this.dataWritten)
    },

    defaultEditBranch() {
      return this.$route.name == routes.OC_PROJECT_VIEW_CREATE_TEMPLATE?
        this.blueprintDefaultBranch : this.homeProjectDefaultBranch
    },

    deploymentDir() {
      if(!this.getDeploymentTemplate) return null
      const environment = this.$route.params.environment

      if(this.getDeployment) {
        const deployPath = this.lookupDeployPath(this.getDeployment.name, environment)
        if(deployPath) return deployPath.name
      }

      const deploymentSlug = this.$route.params.slug
      let projectPath = this.project.globalVars.projectPath

      if(window.gon.unfurl_gui && normpath(projectPath) == normpath(window.gon.working_dir_project)) {
        projectPath = 'local'
      }
      return normpath(`environments/${environment}/${projectPath}/${deploymentSlug}`)
    },
    saveStatus() {
      switch(this.$route.name) {
        case routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT:
          if(!this.mergeRequest) break
        default:
          return this.hasPreparedMutations? 'enabled': 'disabled';
      }
      return 'hidden'
    },
    saveDraftStatus() {
      return this.$route.name == routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT?
        (
         (this.mergeRequest)? 'hidden':
           (this.hasPreparedMutations? 'enabled': 'disabled')
        ) : 'hidden'
    },
    // TODO support me
    deleteStatus() {
      switch(this.$route.name) {
        case routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT:
          return 'hidden';
        default:
          return 'hidden'
      }
    },
    // TODO support me
    // not sure what this is supposed to do?
    mergeStatus() {
      switch(this.$route.name) {
        case routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT:
          return 'hidden';
        default:
          return 'hidden';
      }
    },
    deployStatus() {
      if(this.startedTriggeringDeployment) return 'disabled'
      if(this.$route.name != routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT) return 'hidden'
      return this.cardIsValid(this.getPrimaryCard)? 'enabled': 'disabled';
    },
    cancelStatus() {
      if(this.$route.name != routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT) {
        return 'hidden'
      }

      if(this.startedTriggeringDeployment) {
        return 'disabled'
      }

      return 'enabled'
    },

    shouldRenderTemplates() {
        return !this.activeSkeleton && !this.failedToLoad;
    },

    primaryPropsDelete() {
      return {
        text: this.nodeAction || __('Delete'),
        attributes: {category: 'primary', variant: 'danger'},
      };
    },

    getNameResourceModal() {
      return this.getRequirementSelected.requirement
              ? this.getRequirementSelected.requirement.name
              : __('Resource');
    },

    getRequirementResourceType() {
      const resourceTypeName = this.getRequirementSelected?.requirement?.constraint?.resourceType
      const resourceType =  this.resolveResourceTypeFromAny(resourceTypeName)
      return resourceType?.title || resourceTypeName
    },

    ocTemplateResourcePrimary() {
        return {
            text: __("Next"),
            attributes: {category: 'primary', variant: 'confirm', disabled: (this.resourceName.length === 0 || this.alertNameExists || Object.keys(this.selected).length === 0)}
        };
    },
    ocResourceToConnectPrimary() {
      return {
            text: __("Next"),
            attributes: {category: 'primary', variant: 'confirm', disabled: Object.keys(this.selectedServiceToConnect).length === 0}
        };
    },

    cancelProps() {
        return {
            text: __('Cancel'),
        };
    },

    saveTooltip() {
      if(this.saveDraftStatus == 'enabled' && this.commitBranch && this.commitBranch != this.defaultEditBranch) {
        return 'Save a draft of the edits on this deployment blueprint and open a merge request.'
      }
      return undefined
    },

    commitBranch: {
      get(): string | null {
        return this.selfBranch || this.queryValue('branch') || this.defaultEditBranch
      },

      set(commitBranch: string | null) {
        this.selfBranch = commitBranch
      }
    },

    validConnections() {
      const cardName = this.connectNodeResourceData?.dependentName
      const requirement = this.connectNodeResourceData?.requirement
      return this.getValidConnections( cardName, requirement ) || []
    },

    validResourceTypesForSelectedRequirement() {
      return this.availableResourceTypesForRequirement(this.getRequirementSelected.requirement)
    },

    deploymentParams() {
      const projectPath = this.project.globalVars.projectPath

      let projectUrl
      if(projectPath.startsWith('local:')) {
        // local: prefixes a local working directory path, ignore
        projectUrl = null
      } else if(projectPath.startsWith('remote:')) {
        projectUrl = projectPath.replace('remote:', '')
      } else {
        projectUrl = `${window.gon.gitlab_url || 'https://unfurl.cloud'}/${this.project.globalVars.projectPath}.git`
      }

      const deploymentBlueprint = this.$route.query.ts || this.getDeploymentTemplate?.source

      if(this.$route.query.bprev) {
        projectUrl += `#${this.$route.query.bprev}`
      }

      return {
        environmentName: this.$route.params.environment,
        projectUrl,
        deployPath: this.deploymentDir,
        deploymentName: this.$route.params.slug,
        deploymentBlueprint
      }
    }
  },

  watch: {
    selected: function(val) {
      if(Object.keys(val).length > 0) {
        if(!this.userEditedResourceName) {
          let dependentName = this.createNodeResourceData.dependentName
          let dependent = this.getParentDependency(dependentName)

          // check if dependent visible
          let primaryDependencies = this.getPrimary.dependencies
          let resourceParentName = ''
          for (const pd of primaryDependencies) {
            if (
              dependent &&
              dependent.dependentRequirement === pd.name &&
              pd.constraint.visibility === 'visible'
            ) {
              resourceParentName = dependent.title
            }
          }

          this.resourceName = resourceParentName ?
            this.getRequirementSelected.requirement.constraint.title + ' for ' + resourceParentName :
            this.resolveResourceTypeFromAny(val.name)?.title || val._localName
        }
      }
    },

    environmentsAreReady: {
      immediate: true,
      handler(val) {
        if(val) {
          this.fetchItems()
        }
      }
    },


    resourceName: function(val) {
      this.alertNameExists = this.requirementMatchIsValid(slugify(val));
    },

    validResourceTypesForSelectedRequirement: _.debounce(function(this: {reportMissingTypes(val: unknown[]): void}, val: unknown[]) {
      this.reportMissingTypes(val)
    }, 100),

    deploymentDir: {
      immediate: true, // force calculation
      handler(val) {
        if(val && this.$route.name != routes.OC_PROJECT_VIEW_CREATE_TEMPLATE) {
          this.setUpdateObjectPath(val);
        }
      }
    },
    deploymentParams: {
      immediate: true,
      handler(val) {
        this.setDeploymentParams(val)
      }
    }
  },

  serverPrefetch(): Promise<void> {
    return this.fetchItems();
  },

  beforeCreate() {
    const banner = document.querySelector('.js-uf-welcome-banner') as HTMLElement
    if(banner) {banner.style.display = 'none'}
  },

  created() {
    listenWhileMounted(this, 'moveToElement', (obj: any) => {
      const { elId } = obj;
      this.scrollDown(elId, 500);
    });

    listenWhileMounted(this, 'placeTempRequirement', async (obj: any) => {
      const environmentName = this.$route.params.environment
      const environment = this.lookupEnvironment(environmentName)

      const requiredType = obj.requirement.constraint.resourceType
      const implementation_requirements = environment && this.providerTypesForEnvironment(environmentName)
      const params = {'extends': requiredType, implementation_requirements}

      await this.fetchTypesForParams({params})

      const ref = this.$refs['oc-template-resource'] as Modal;
      this.createNodeResourceData = obj;
      ref.show();
    });

    listenWhileMounted(this, 'launchModalToConnect', (obj) => {
      this.connectNodeResourceData = obj as Json;
      this.launchModal('oc-connect-resource', 250);
    });

    listenWhileMounted(this, 'deleteNode', (obj: any) => {
      this.deleteNodeData = obj;
      this.nodeAction = obj.action? obj.action : __('Delete');

      this.nodeTitle = this.resolveRequirementMatchTitle(obj.name);
      this.nodeChildren = this.dependenciesRemovableWith(obj.name)
      this.launchModal('oc-delete-node', 500);
    });
  },

  beforeMount() {
    // NOTE this doesn't work without https
    window.addEventListener('beforeunload', this.unloadHandler);
    this.setRouterHook((to: RouteLocationNormalized, from: RouteLocationNormalized, next: NavigationGuardNext) => {
      if(this.wouldLoseChanges) {
        const result = confirm(__('You have unsaved changes.  Press OK to continue'));
        if(!result) { next(false); return; } // never call next twice
      }
      const banner = document.querySelector('.js-uf-welcome-banner') as HTMLElement
      if(banner) {banner.style.display = ''}
      this.clearPreparedMutations();
      next();
    });
  },

  beforeUnmount() {
    window.removeEventListener('beforeunload', this.unloadHandler);
    this.resetTemplateResourceState();
    this.setRouterHook();
  },

  methods: {
    ...mapMutations([
      'setAvailableResourceTypes',
      'resetTemplateResourceState',
      'setRouterHook',
      'clearPreparedMutations',
      'resetStagedChanges',
      'onApplicationBlueprintLoaded',
      'setUpdateObjectPath',
      'setUpdateObjectProjectPath',
      'setEnvironmentScope',
      'pushPreparedMutation',
      'setCommitMessage',
      'setUpdateType',
      'setDeploymentParams',
      'createError',
      'setCommitBranch',
      'setCommitBranchIsNew',
      'setBlueprintBranch'
    ]),
    ...mapActions([
      'syncGlobalVars',
      'createNodeResource',
      'savePrimaryCard',
      'saveCards',
      'saveTemplateResources',
      'deleteNode',
      'saveResourceInState',
      'connectNodeResource',
      'deleteDeploymentTemplate',
      'commitPreparedMutations',
      'populateTemplateResources',
      'fetchProject',
      'deployInto',
      'createDeploymentPathPointer',
      'createFlash',
      'acknowledge',
      'fetchTypesForParams',
      'useProjectState'
    ]),

    reportMissingTypes(val: unknown[]): void {
      if(!val.length && this.createNodeResourceData.requirement) {
        const environmentName = this.$route.params.environment
        this.createError({
          message: `No types found for '${this.createNodeResourceData.requirement.constraint?.title || this.createNodeResourceData.requirement.name}' for the cloud providers in this environment`,
          context: {
            blueprintRepositories: this.blueprintRepositories,
            environmentRepositories: environmentName && this.environmentTypeRepositories(environmentName),
            needed: this.createNodeResourceData.requirement.constraint.resourceType
          },
          severity: 'major'
        })
        const ref = this.$refs['oc-template-resource'] as Modal
        ref.hide()
      }
    },

    unloadHandler(e: BeforeUnloadEvent): void {
      if(this.wouldLoseChanges) {
        // NOTE most users will not see this message because browsers can override it
        e.returnValue = "You have unsaved changes.";
      }
    },

    // every route this page serves declares its params as single segments
    routeParam(name: string): string {
      return this.$route.params[name] as string
    },

    queryValue(name: string): string | undefined {
      const value = this.$route.query[name]
      return (Array.isArray(value) ? value[0] : value) ?? undefined
    },

    scrollDown(elId: string, timeOut=0): void {
      clearTimeout(this.uiTimeout ?? undefined);
      const anchorId = generateCardId(elId);
      const anchor = document.querySelector(`#${CSS.escape(anchorId)}`);
      if (!anchor) return;
      this.uiTimeout = setTimeout(
        () => {
          anchor.scrollIntoView({behavior: "smooth", block: "center", inline: "start"});
        },
        timeOut,
      );
    },

    launchModal(refId: string, timeToWait: number): void {
      const ref = this.$refs[refId] as Modal;
      setTimeout(() => {
        ref.show();
      }, timeToWait);
    },

    async fetchItems(): Promise<void> {
      // from an editor opened earlier in this page
      this.resetStagedChanges()
      // ts is only in a new deployment's url, whose name one from another blueprint may have
      const environment = this.$route.params.environment as string | undefined
      this.openedDeployPath = environment && !this.$route.query.ts
        ? this.lookupDeployPath(this.routeParam('slug'), environment)?.name ?? null
        : null
      try {
        // NOTE not sure if we should keep using this this.project.globalVars or this.$projectGlobal
        // we are currently populating the image in this.project.globalVars in a mutation

        const projectPath = this.project.globalVars.projectPath

        // call API instread of relying on environment when we're editing a blueprint
        const userCanEdit = this.$route.name == routes.OC_PROJECT_VIEW_CREATE_TEMPLATE?
          await fetchUserHasWritePermissions(projectPath):
          this.userCanEdit

        this.setCommitBranch(this.commitBranch)

        if(this.commitBranch == this.defaultEditBranch) {
          if(!userCanEdit) {
            // computed setter
            const branch = this.commitBranch = `${this.getUsername}/${this.routeParam('slug')}`
            this.setCommitBranch(this.commitBranch)
            this.setCommitBranchIsNew(true)

            const target = this.defaultEditBranch
            const labels = [ this.routeParam('slug'), 'unfurl-gui-mr' ]

            const [openedMR] = await listMergeRequests(encodeURIComponent(this.getHomeProjectPath), {branch, target: target ?? undefined, labels, state: 'opened'})

            if(openedMR) {
              this.mergeRequest = openedMR
              this.setCommitBranchIsNew(false)
            } else {
              const key = `branch ${branch}`
              if(!this.isAcknowledged(key)) {
                this.createFlash(`You are working on a new branch "${branch}". After your changes are saved, a merge request will be created automatically so they can be merged back the primary branch and deployed by a maintainer.`)
              }
              this.acknowledge(key)

            }
          }
        } else {
          const key = `branch ${this.commitBranch}`

          const target = this.defaultEditBranch
          const labels = [ this.routeParam('slug'), 'unfurl-gui-mr' ]
          const [openedMR] = await listMergeRequests(encodeURIComponent(this.getHomeProjectPath), {branch: this.commitBranch ?? undefined, target: target ?? undefined, labels, state: 'opened'})

          if(openedMR) {
            this.mergeRequest = openedMR
          }
          if(!this.isAcknowledged(key)) {
            this.createFlash(`You are working on an alternate branch "${this.commitBranch}".`)
          }
          this.acknowledge(key)
        }

        if(!projectPath) throw new Error('projectGlobal.projectPath is not defined')
        const templateSlug =  this.$route.query.ts || this.$route.params.slug;
        const renamePrimary = this.$route.query.rtn;
        const renameDeploymentTemplate = this.$route.query.fn;
        const environmentName = this.$route.params.environment
        if(this.$route.name != routes.OC_PROJECT_VIEW_CREATE_TEMPLATE) {
          this.setUpdateObjectProjectPath(this.getHomeProjectPath);
          this.setEnvironmentScope(environmentName)
        }

        let syncState = this.$route.name == routes.OC_PROJECT_VIEW_DRAFT_DEPLOYMENT
        let deployRoot

        for(const dict of this.getDeploymentDictionaries) {
          if(dict._environment != environmentName) continue
          // ts names the blueprint's template, which another deployment may share a name with
          if(this.$route.query.ts && dict != this.getDeploymentDictionary(this.routeParam('slug'), environmentName)) continue

          let dt: Json | undefined
          try {dt = Object.values<Json>(dict.DeploymentTemplate)[0]} catch(e) {}
          if(dt?.slug != templateSlug && dt?.name != templateSlug) continue

          deployRoot = _.cloneDeep(dict)

          // add deployment to the dictionary immediately so it can be used to look up repository information
          await this.useProjectState({root: {Deployment: deployRoot.Deployment}, shouldMerge: false, projectPath})
          syncState = false // override sync state if we just loaded this
          break
        }

        if(this.hasCriticalErrors) return

        const blueprintBranch = this.$route.query?.bprev
        await this.fetchProject({projectPath, blueprintPath: this.$route.query.blueprintPath, projectGlobal: this.project.globalVars, shouldMerge: true, branch: blueprintBranch, forEditing: true}); // NOTE this.project.globalVars
        if(this.hasCriticalErrors) return

        if(deployRoot) {
          await this.useProjectState({root: deployRoot, shouldMerge: true, projectPath})
        }

        if(blueprintBranch) {
          this.setBlueprintBranch(blueprintBranch)
        }

        const populateTemplateResult = await this.populateTemplateResources({
          projectPath,
          blueprintBranch,
          templateSlug,
          renamePrimary,
          renameDeploymentTemplate,
          environmentName: this.$route.params.environment,
          syncState
        })

        this.fetchTypesForParams()

      } catch (e) {
        console.error(e);
        this.createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT});
        this.failedToLoad = true;
      } finally {
        this.activeSkeleton = false;
      }
    },
    debouncedTriggerSave: _.debounce(function(this: {triggerSave(type?: string, redirect?: boolean): unknown}, type?: string, redirect?: boolean) {this.triggerSave(type, redirect)}, 250),
    leaveForDeployments(): void {
      window.location.href = `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/deployments`
    },

    async triggerSave(type?: string, redirect=true): Promise<boolean | undefined> {
      // the dashboard's list can refresh while the editor is open, and saving to a path not in it creates a deployment
      if(this.openedDeployPath && !this.hasDeployPathKey(this.openedDeployPath)) {
        const message = `${this.routeParam('slug')} was deleted after you opened it. Your changes were not saved.`
        this.createError({message, context: {deployPath: this.openedDeployPath}, severity: 'critical'}) // stops a deploy, too
        sessionStorage['oc_flash'] = JSON.stringify({message, type: FLASH_TYPES.WARNING})
        this.clearPreparedMutations()
        this.dataWritten = true // no warning about unsaved changes
        this.leaveForDeployments()
        return false
      }
      try {
        if(!this.$route.params.environment) {
          // we're editing a blueprint directly - TODO find a better way to determine this
          const name = this.$route.params.slug
          this.setCommitMessage(`Save changes to ${name}`)
          this.setUpdateType('blueprint')
          this.setUpdateObjectPath('ensemble-template.yaml')
          this.setUpdateObjectProjectPath(this.getGlobalVars.projectPath)

          await this.commitPreparedMutations();
          if(!this.hasCriticalErrors) {
            window.location.reload()
          }
        }
        else if(type == 'draft' || this.mergeRequest) {
          const name = this.$route.query.fn;
          this.setCommitMessage(`Save draft of ${name}`)
          this.setUpdateType('deployment')
          await this.commitPreparedMutations();

          if(this.hasCriticalErrors) return

          // will be handled by unfurl server
          // await this.createDeploymentPathPointer({deploymentDir: this.deploymentDir, projectPath: this.getHomeProjectPath, environmentName: this.$route.params.environment})

          sessionStorage['oc_flash'] = JSON.stringify({
            message: this.editingDeployed? __('Deployment saved!'): __('Draft saved!'),
            type: FLASH_TYPES.SUCCESS,
            duration: this.durationOfAlerts,
            linkText: 'Return to overview',
            linkTo: `/${this.project.globalVars.projectPath}#${this.$route.params.slug}` // TODO
          });

          const query = {...this.$route.query}
          delete query.ts
          // by name: a location carrying $route.path resolves to that path decoded,
          // so a dashboard such as user/dashboard spans segments no route matches
          const hrefWith = (q: LocationQueryRaw) => this.$router.resolve({name: this.$route.name!, params: this.$route.params, query: q}).href

          if(this.commitBranch != this.defaultEditBranch) {
            query.branch = this.commitBranch

            if(!this.mergeRequest) {
              const projectPath = this.project.globalVars.projectPath
              const branch = this.commitBranch
              const target = this.defaultEditBranch
              const title = `[Draft] ${this.getDeploymentTemplate.title}`
              const labels = [
                this.routeParam('slug'),
                `environment:${this.$route.params.environment}`,
                `application-blueprint-title:${this.getApplicationBlueprint.title}`,
                `application-blueprint-project-path:${projectPath}`,
                'unfurl-gui-mr'
              ]
              const dest = window.location.origin + hrefWith(query)
              const description = [
                  `[Edit Deployment Draft 🖊](${dest})`,
                  '\n',
                  `Your Deployment Template will be available as [${this.$route.params.slug}](${window.location.origin}${hrefWith({...query, branch: undefined})}) when it's been merged.`
              ].join('\n')

              try {
                const mergeRequest = await createMergeRequest(encodeURIComponent(this.getHomeProjectPath), {branch: branch ?? undefined, target: target ?? undefined, title, labels, description})
                this.mergeRequest = mergeRequest
                if(redirect) {
                  window.location.href = mergeRequest.web_url
                }
                // only return if this succeeds, otherwise we're kicking them off the draft
                return
              } catch(e) {
                const response = (e as {response?: unknown}).response
                if(response) {
                  this.createError({
                    message: `Unable to create merge request`,
                    context: response,
                    severity: 'critical'
                  })

                }
              }
            }
          }

          if(this.editingDeployed) {
              this.returnToReferrer()
              return
          }

          if(redirect) {
            window.location.href = hrefWith(query)
          }
          //window.location.href = `/${this.project.globalVars.projectPath}#${slugify(this.$route.query.fn)}`
        } else {
          await this.commitPreparedMutations();
          return !this.hasCriticalErrors;
        }
      } catch (e) {
        console.error(e)
        this.createError({
            message: `An unexpected error occurred while saving (${(e as Error).message})`,
            context: (e as Error).message,
            severity: 'critical'
        })
        return false;
      }
    },

    triggerLocalDeploy: _.debounce(function(this: {localDeploy(options: DeployOptions): Promise<void>}, options: DeployOptions) { return this.localDeploy(options) }, 250),

    async localDeploy({forceCheck, dryRun}: DeployOptions): Promise<void> {
      // TODO consolodate implementation with triggerDeployment

      this.createFlash({
        message: __('Preparing deployment...'),
        type: FLASH_TYPES.SUCCESS,
        duration: this.durationOfAlerts,
      });

      this.startedTriggeringDeployment = true;
      const name = this.$route.query.fn;
      this.setUpdateType('deployment')
      this.setCommitMessage(`Trigger deployment of ${name}`)

      await this.triggerSave();
      if(this.hasCriticalErrors) return

      const result = window.gon.unfurl_gui? {}: await this.deployInto({
        ...this.deploymentParams,
        deployOptions: {
            schedule: 'defer'
        },
        forceCheck,
        dryRun,
      })

      if(this.hasCriticalErrors) return

      if(result === false) return

      const {pipelineData} = result

      if(pipelineData) this.createFlash({ message: __('The pipeline was triggered successfully'), type: FLASH_TYPES.SUCCESS, duration: this.durationOfAlerts });

      const router = this.$router

      const {href} = router.resolve({name: routes.OC_PROJECT_VIEW_HOME , query: {}})
      window.history.replaceState({}, '', href)

      this.dataWritten = true

      if(this.hasCriticalErrors) return

      window.location.href = `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/deployments/${this.$route.params.environment}/${this.$route.params.slug}?show=local-deploy`
    },

    triggerDeployment: _.debounce(function(this: {deploy(options: DeployOptions): Promise<void>}, options: DeployOptions) { return this.deploy(options) }, 250),

    async deploy({forceCheck, dryRun}: DeployOptions): Promise<void> {
      const starting = await this.createFlash({
        message: __('Starting deployment...'),
        type: FLASH_TYPES.SUCCESS,
        duration: this.durationOfAlerts,
      });

      this.startedTriggeringDeployment = true;
      // Every way out short of leaving the page: the button stayed disabled
      // and "Starting deployment..." up beside the error, which read as a hang
      // with no way to retry.
      const giveUp = () => {
        hideFlash(starting ?? undefined)
        this.startedTriggeringDeployment = false
      }
      const name = this.$route.query.fn;
      this.setUpdateType('deployment')
      this.setCommitMessage(`Trigger deployment of ${name}`)

      await this.triggerSave();
      if(this.hasCriticalErrors) return giveUp()

      let result
      try {
        result = await this.deployInto({
          ...this.deploymentParams,
          forceCheck,
          dryRun,
        })
      } catch(e) {
        // triggerDeployment is debounced, which drops a rejection unseen
        this.createError({
          message: `Failed to deploy (${(e as Error).message})`,
          context: (e as Error).message,
          severity: 'critical'
        })
        return giveUp()
      }

      if(this.hasCriticalErrors) return giveUp()

      // a deployment hook cancelled it
      if(result === false) return giveUp()

      const {pipelineData} = result

      if(pipelineData) this.createFlash({ message: __('The pipeline was triggered successfully'), type: FLASH_TYPES.SUCCESS, duration: this.durationOfAlerts });

      const router = this.$router

      const {href} = router.resolve({name: routes.OC_PROJECT_VIEW_HOME , query: {}})
      window.history.replaceState({}, '', href)

      this.dataWritten = true

      if(this.hasCriticalErrors) return giveUp()

      window.location.href = `${projectPathToHomeRoute(this.getHomeProjectPath)}/-/deployments/${this.$route.params.environment}/${this.$route.params.slug}?show=console`
    },

    mergeRequestReady: _.debounce(function(this: {markMergeRequestReady(options: {status: boolean}): Promise<void>}, options: {status: boolean}) { return this.markMergeRequestReady(options) }, 250),

    async markMergeRequestReady({status}: {status: boolean}): Promise<void> {
      this.startedTriggeringDeployment = true;
      await this.triggerSave('draft', false);
      this.dataWritten = true

      if(this.hasCriticalErrors) return

      const branch = this.commitBranch
      const target = this.defaultEditBranch
      const labels = [this.routeParam('slug'), 'unfurl-gui-mr']

      await setMergeRequestReadyStatus(encodeURIComponent(this.getHomeProjectPath), {branch: branch ?? undefined, target: target ?? undefined, labels, state: 'opened', status})

      if(this.hasCriticalErrors) return

      // only users who can't edit get here, on a branch of their own, so the
      // draft save above opened the merge request or raised a critical error
      window.location.href = this.mergeRequest!.web_url

    },

    cleanModalResource(): void {
      this.resourceName = '';
      this.selected = {};
      this.userEditedResourceName = false;
    },

    async onSubmitDeleteTemplateModal(): Promise<void> {
      try {
        this.activeSkeleton = true;
        this.clearPreparedMutations();
        this.resetStagedChanges();
        this.pushPreparedMutation(deleteDeploymentTemplate({name: this.routeParam('slug')}))

        await this.commitPreparedMutations()
        this.activeSkeleton = false;
        this.$router.push({ name: routes.OC_PROJECT_VIEW_HOME }); // NOTE can we do this on failure too?
      }catch (e) {
        this.activeSkeleton = false;
        console.error(e);
        this.createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
      }
    },

    openModalDeleteTemplate(): void {
      this.launchModal('oc-delete-template', 500);
    },

    // NOTE this kicks off instantiation of a ResourceTemplate from a ResourceType
    async onSubmitTemplateResourceModal(): Promise<void> {
      try {
        const { name } = this.selected;
        const titleCard = this.resourceName || name;
        this.createNodeResourceData.name = slugify(this.resourceName);
        this.createNodeResourceData.title = this.resourceName;
        const created = await this.createNodeResource({...this.createNodeResourceData, selection: this.selected});
        if(created){
          this.cleanModalResource();
          this.scrollDown(this.createNodeResourceData.name, 500);
        }
      }catch (e) {
        console.error(e);
        this.createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
      }
    },

    async onSubmitModalConnect(): Promise<void> {
      //throw new Error('connectNodeResource needs to be reimplemented')
      // the connect button is disabled until something is picked
      if(!this.selectedServiceToConnect) return
      try {
        if(this.selectedServiceToConnect.__typename == 'Resource') {
            await this.connectNodeResource({ resource: this.selectedServiceToConnect, ...this.connectNodeResourceData });
        } else if(this.selectedServiceToConnect._cloudmap) {
            // passed whole: its name can repeat across dashboards
            await this.connectNodeResource({ cloudmapInstance: this.selectedServiceToConnect, ...this.connectNodeResourceData });
        } else {
            const { name } = this.selectedServiceToConnect;
            await this.connectNodeResource({ externalResource: name, ...this.connectNodeResourceData });
        }
      }catch(e) {
        console.error(e);
        this.createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
      }
    },

    async handleDeleteNode(): Promise<void> {
      try {
        //this.clearPreparedMutations()
        const deleted = await this.deleteNode(this.deleteNodeData);
      } catch (e) {
        console.error(e);
        this.createFlash({ message: (e as Error).message, type: FLASH_TYPES.ALERT });
      }
    },

    checkAllRequirements(): boolean {
      return this.completedRequirements && this.completedMainInputs;
    },

    getLegendOfModal(): string {
      const gerundize = (word: string) => {
        let nword = word.toLowerCase();
        if ( nword.match( /[^aeiou]e$/i ) ) {
            nword = nword.slice(0, nword.length-1);
        } else if ( nword.match( /[^aeiou][aeiou][^aeiou]$/i ) ) {
            nword = nword + nword.slice(nword.length-1, nword.length);
        }
        return nword + 'ing';
      };
        return `Are you sure you want to ${this.nodeAction.toLowerCase()} <b>${this.nodeTitle}</b>?
        ${this.nodeChildren.length > 0 ? `<span style="text-transform: capitalize;">${gerundize(this.nodeAction)}</span> <b>${this.nodeTitle}</b> might affect other resources that are linked to it.` : ''}`;
    },

    legendDeleteTemplate(): string {
      return `Are you sure you want to delete <b>${this.getDeploymentTemplate.title}</b> template ?`;
    },

    returnToReferrer(): void {
        const editingTarget = sessionStorage['editing-target']
        const editingDraftFrom = sessionStorage['editing-draft-from']
        // these don't need to be deleted because they will be overwritten by all current methods of editing a deployment
        //delete sessionStorage['editing-target']
        //delete sessionStorage['editing-draft-from']

        if(window.location.pathname + decodeURIComponent(window.location.search) == editingTarget) {
            const {origin, pathname, search, hash} = new URL(editingDraftFrom)
            if(this.$router.name == 'dashboard' && origin == window.location.origin) {
                this.$router.push(pathname + search + hash)
                return
            }
            window.location.href = editingDraftFrom
        } else {
            returnToBlueprint(this)
        }
    }

  },
});
</script>
<template>
  <div data-testid="project-templates-page">
    <div v-if="shouldRenderTemplates" :key="componentKey">

      <!-- Header of templates -->
      <oc-template-header />

      <!-- Content. Not the title or the buttons: the click that leaves is no edit -->
      <div class="row-fluid gl-mt-6 gl-mb-6" @click.capture="touched = true" @input.capture="touched = true">
        <div>

        </div>
        <oc-card
          :custom-title="getDeploymentTemplate.title"
          :main-card-class="'primary-card'"
          :card="getPrimaryCard"
          :tooltip="deployTooltip"
          :icon-title="true"
          :icon-color="checkAllRequirements() ? 'icon-green' : 'icon-red'"
          :icon-name="checkAllRequirements() ? 'check-circle-filled' : 'warning-solid'"
          :children="[]"
          is-primary
          >
          <template #content>
            <!-- Inputs -->
            <div class="gl-m-3">
              <oc-inputs :data-testid="`oc-inputs-${getPrimaryCard.name}`" :card="getPrimaryCard" :main-inputs="getPrimaryCard.properties" :component-key="1"  />
            </div>

            <!-- Requirements List -->
            <oc-list
              tabs-title="Components"
              :title-key="getPrimaryCard.title"
              :cloud="getDeploymentTemplate.cloud"
              :deployment-template="getDeploymentTemplate"
              :template-dependencies="getDependencies(getPrimaryCard.name)"
              :level="1"
              :show-type-first="true"
              :render-inputs="false"
              :render-input-tabs="true"
              :card="getPrimaryCard"
              />
            <div v-if="getCardsStacked.length > 0">
              <div>
                <oc-card
                  v-for="(card, idx) in getCardsStacked"
                  :key="__('levelOne-') + card.title"
                  :card="card"
                  :icon-title="true"
                  :icon-color="card._valid ? 'icon-green' : 'icon-red'"
                  :icon-name="card._valid ? 'check-circle-filled' : 'warning-solid'"
                  :actions="true"
                  :level="idx"
                  :children="[]"
                  removable
                  class="gl-mt-6">
                  <template #content>
                    <!--oc-inputs :card="card" :main-inputs="card.properties" :component-key="2" /-->

                    <oc-list
                      tabs-title="Components"
                      :template-dependencies="getDependencies(card.name)"
                      :deployment-template="getDeploymentTemplate"
                      :level="idx"
                      :title-key="card.title"
                      :show-type-first="true"
                      :render-inputs="true"
                      :card="card"
                      />

                  </template>
                </oc-card>
              </div>
            </div>
          </template>
        </oc-card>

      </div>
      <!-- End Content -->

      <!-- Buttons -->
      <template-buttons
            :loading-deployment="startedTriggeringDeployment"
            :save-status="saveStatus"
            :save-draft-status="saveDraftStatus"
            :delete-status="deleteStatus"
            :merge-status="mergeStatus"
            :cancel-status="cancelStatus"
            :deploy-status="deployStatus"
            :save-tooltip="saveTooltip"
            :mergeRequest="mergeRequest"
            @saveDraft="debouncedTriggerSave('draft', true)"
            @saveTemplate="debouncedTriggerSave"
            @triggerDeploy="triggerDeployment"
            @mergeRequestReady="mergeRequestReady"
            @triggerLocalDeploy="triggerLocalDeploy"
            @cancelDeployment="returnToReferrer"
            @launchModalDeleteTemplate="openModalDeleteTemplate"
            />


      <!-- Modal Resource Template -->
      <gl-modal
            ref="oc-template-resource"
            modal-id="oc-template-resource"
            size="lg"
            :title="`Choose a ${getRequirementResourceType} template for ${getRequirementSelected.requirement && (getRequirementSelected.requirement.constraint.title)}`"
            :action-primary="ocTemplateResourcePrimary"
            :action-cancel="cancelProps"
            @primary="onSubmitTemplateResourceModal"
            @cancel="cleanModalResource"
            >

          <oc-list-resource @input="e => selected = e" v-model="selected" :filtered-resource-by-type="[]" :deployment-template="getDeploymentTemplate" :cloud="getDeploymentTemplate.cloud" :valid-resource-types="validResourceTypesForSelectedRequirement" :resourceType="getRequirementResourceType"/>

            <gl-form-group label="Name" class="col-md-4 align_left gl-pl-0 gl-mt-4">
              <gl-form-input id="input1" data-testid="create-resource-template-title" @input="userEditedResourceName = true" v-model="resourceName" type="text"  /><small v-if="alertNameExists" class="alert-input">{{ __("The name already exists -- please choose a unique name!") }}</small>
            </gl-form-group>
      </gl-modal>

      <!-- Modal to delete -->
      <gl-modal
        ref="oc-delete-node"
        :modal-id="__('oc-delete-node')"
        size="md"
        :title="`${nodeAction} ${nodeTitle}`"
        :action-primary="primaryPropsDelete"
        :action-cancel="cancelProps"
        @primary="handleDeleteNode"
      >
        <p v-html="getLegendOfModal()"></p>
        <ul>
          <!-- @vue-expect-error `this` in a template is the instance at runtime; vue-tsc types it possibly undefined -->
          <li v-for="child in this.nodeChildren" :key="child">
            {{ infallibleGetCardTitle(child) }}
          </li>
        </ul>
      </gl-modal>

      <!-- Modal Connect -->
      <gl-modal
        ref="oc-connect-resource"
        :modal-id="__('oc-connect-resource')"
        size="lg"
        :title="`Connect to  ${getNameResourceModal} resource`" :action-primary="ocResourceToConnectPrimary"
        :action-cancel="cancelProps"
        @primary="onSubmitModalConnect"
      >
        <oc-list-resource v-model="selectedServiceToConnect" :filtered-resource-by-type="[]" :cloud="getDeploymentTemplate.cloud" :valid-resource-types="validConnections"/>
      </gl-modal>

      <!-- Modal to confirm the action to delete template -->
      <!-- Modal to delete -->
      <gl-modal
        ref="oc-delete-template"
        :modal-id="__('oc-delete-template')"
        size="md"
        :title="`Delete Template ${getTemplate.title}`"
        :action-primary="primaryPropsDelete"
        :action-cancel="cancelProps"
        @primary="onSubmitDeleteTemplateModal"
      >
        <p v-html="legendDeleteTemplate()"></p>
      </gl-modal>

    </div>
    <div v-else-if="activeSkeleton" class="gl-mt-6">
      <gl-skeleton-loader />
    </div>
  </div>
</template>
<style scoped src="./style.css">
</style>

