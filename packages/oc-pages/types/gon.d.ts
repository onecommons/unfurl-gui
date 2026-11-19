// The fields oc-pages reads from `window.gon`. The fork fills it from Rails
// (`Gitlab::GonHelper` plus oc/ additions); standalone fills it in unfurl's
// server/templates/skeleton.j2.html. Only fields both sides may set belong here.
interface Gon {
  /** true only in standalone `unfurl serve --gui`; absent in the fork */
  unfurl_gui?: boolean;
  /** path of the dashboard project; standalone uses a `local:` path or null */
  home_project?: string | null;
  /** standalone only: where /cloudmap reads, each null left out of the request; false for no cloudmap */
  cloudmap?: false | {auth_project: string | null, branch: string | null, file_path: string | null};
  working_dir_project?: string;
  gitlab_url?: string;
  relative_url_root?: string;
  unfurl_server_url?: string;
  current_username?: string;
  current_user_fullname?: string;
  projectId?: number | string;
  environmentId?: number | string;
  // the fork's dashboard page renders these as data attributes on its mount
  // element, and dashboard/index.js spreads that dataset into gon
  greetingName?: string;
  projectAvatar?: string;
  /** JSON, parsed where it is read */
  openCloudPublish?: string;
  readme?: string;
  readmeRaw?: string;
  /** set by GitLab for a signed-in user */
  current_user_id?: number;
}

interface Window {
  gon: Gon;
  /** set while Cypress drives the page */
  Cypress?: unknown;
}

// read bare in places as well as through window
declare var gon: Gon;
