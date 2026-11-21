#!/bin/bash

# currently only used by cypress due to limitations of cy.exec

cmd=${UNFURL_CMD:-unfurl}
tfdir=$(dirname $(realpath $DASHBOARD_DEST))
export TF_PLUGIN_CACHE_DIR="$tfdir/plugincache"
export TF_DATA_DIR="$tfdir/.terraform"
export TF_PLUGIN_CACHE_MAY_BREAK_LOCK_FILE="1"
export UNFURL_LOGGING='trace'
export UNFURL_HOME=''
export UNFURL_SKIP_SAVE='never'
# The project token a deploy job would have. A dry run never sends it, but
# std's Unfurl DNS configurator asserts it is set.
if [[ " $* " == *" --dryrun "* ]]; then
  export UNFURL_PROJECT_TOKEN=${UNFURL_PROJECT_TOKEN:-dry-run-placeholder}
fi

pushd $DASHBOARD_DEST
# When UNFURL_CMD is a `docker run` invocation, its `-w <dir>` flag was baked
# in with the workflow cwd, not $DASHBOARD_DEST — the shell's pushd doesn't
# carry into the container. Rewrite `-w <dir>` so the container's cwd matches
# the shell's, so relative path args (e.g. the deployment dir) resolve correctly.
adjusted_cmd=$(echo "$cmd" | sed -E "s| -w [^ ]+| -w $(pwd)|")
# One log per run, named for the spec and deployment cypress passes in
# RUN_UNFURL_LOG_NAME; /tmp/dryrun-unfurl.log points at the latest, to tail live.
log_name=$(printf '%s' "${RUN_UNFURL_LOG_NAME:-run}" | tr -c 'A-Za-z0-9._-' '-')
log_file="/tmp/dryrun-unfurl-${log_name}-$(date +%Y%m%dT%H%M%S).log"
ln -sf "$log_file" /tmp/dryrun-unfurl.log
$adjusted_cmd $@ 2>&1 | tee "$log_file"
popd
