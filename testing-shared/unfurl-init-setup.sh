#!/bin/bash

if [ -z ${UNFURL_SERVER_CWD+x} ]; then echo UNFURL_SERVER_CWD must be set; exit 1; fi
rm -rf $UNFURL_SERVER_CWD
mkdir -p $(dirname $UNFURL_SERVER_CWD)
if [ -n "$UFSV_LOCAL" ]; then
  local_unfurl_yaml=$(realpath "$UFSV_LOCAL") #safe with cd
fi
unfurl_cmd=${UNFURL_CMD:-unfurl}

$unfurl_cmd init $UNFURL_SERVER_CWD

# the server's own cloudmap: with no upstream cloudmap server configured, the
# GUI's /cloudmap reads name no project and are answered from this file.
# By default the real one, so a change in what the cloudmap records shows up here
# (testing-shared/fixtures/cloudmap.yaml missed one: library types recording their
# library as their source), with the fixture's test-only records added
# (merge-cloudmap.mjs). UFSV_CLOUDMAP is a path or a URL; "fixture" names the fixture alone.
cloudmap_host=unfurl.cloud
# where package rules send onecommons' packages, as they do a deploy's
if [[ "${UNFURL_PACKAGE_RULES:-}" =~ unfurl\.cloud/onecommons/\*[[:space:]]+([^/[:space:]]+)/onecommons/\* ]]; then
  cloudmap_host=${BASH_REMATCH[1]}
fi
scheme=https
case "$cloudmap_host" in *.test|*.test:*) scheme=http ;; esac  # gdk
cloudmap=${UFSV_CLOUDMAP:-$scheme://$cloudmap_host/onecommons/cloudmap/-/raw/main/cloudmap.yaml}
[ "$cloudmap" = fixture ] && cloudmap=testing-shared/fixtures/cloudmap.yaml
fixture=testing-shared/fixtures/cloudmap.yaml
case "$cloudmap" in
  http://*|https://*)
    # unfurl.cloud answers a second request within a few seconds with 429 and a Retry-After, which --retry waits for;
    # over HTTP/2, curl 8.7 doesn't see that as an HTTP error, and hangs if made to retry
    if ! curl -fsS -m 120 --http1.1 --retry 8 --retry-max-time 120 -o "$UNFURL_SERVER_CWD/cloudmap.real.yaml" "$cloudmap"; then
      echo "couldn't fetch the cloudmap from $cloudmap: set UFSV_CLOUDMAP=fixture to test offline" >&2
      exit 1
    fi
    node testing-shared/merge-cloudmap.mjs "$UNFURL_SERVER_CWD/cloudmap.real.yaml" "$fixture" "$UNFURL_SERVER_CWD/cloudmap.yaml" || exit 1
    rm "$UNFURL_SERVER_CWD/cloudmap.real.yaml" ;;
  "$fixture") cp "$fixture" "$UNFURL_SERVER_CWD/cloudmap.yaml" ;;
  *) node testing-shared/merge-cloudmap.mjs "$cloudmap" "$fixture" "$UNFURL_SERVER_CWD/cloudmap.yaml" || exit 1 ;;
esac
echo "cloudmap: $cloudmap"

if [ -n "$UFSV_LOCAL" ]
then
  # $UNFURL_SERVER_CWD-relative: cwd here is the checkout, not the project, so
  # the bare `local/unfurl.yaml` this used to name never existed.
  cp "$local_unfurl_yaml" "$UNFURL_SERVER_CWD/local/unfurl.yaml"
fi
