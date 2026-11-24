"""Regenerate packages/oc-pages/public_cloud/cloud-catalog-parity.fixture.json.

/cloud's catalog two ways, for the same std checkout: `typesExport`, what the
/types export gives (trimmed to the fields /cloud reads), and `cloudmapTypes`,
the type records an analysis of that checkout writes, as GET
/cloudmap?kind=types&select=<CATALOG_SELECT> returns them. Run with the python
unfurl is installed in, after analyzing the checkout into the cloudmap:

    /path/to/unfurl/.tox/py314/bin/python -I testing-shared/cloud-catalog-parity.py \\
        STD_CHECKOUT CLOUDMAP_YAML \\
        packages/oc-pages/public_cloud/cloud-catalog-parity.fixture.json

The checkout's origin must be its canonical url (types are named for it), and
the running unfurl must satisfy the version std pins.
"""

import json
import os
import sys

from unfurl.localenv import LocalEnv
from unfurl.server.cloudmap import _parse_select, _project_document
from unfurl.to_json import to_blueprint
from unfurl.yamlloader import yaml

# must match CATALOG_SELECT in cloudmap-catalog.ts
SELECT = (
    "/name,/extends,/source,/metadata/title,/metadata/description,"
    "/metadata/thumbnail_url,/metadata/topics,/metadata/documentation_url,"
    "/dependencies/implementation_requirements,/unfurl.tosca.metadata/implementations,"
    "/unfurl.tosca.metadata/operations"
)
# what formatted-data.js and the chart read of a /types ResourceType
READ = (
    "name", "title", "description", "icon", "details_url", "extends",
    "implementations", "implementation_requirements", "metadata", "_sourceinfo",
)


def main(checkout, cloudmap, dest):
    localenv = LocalEnv(os.path.join(checkout, "dummy-ensemble.yaml"), can_be_empty=True)
    localenv.overrides["format"] = "blueprint"
    db = to_blueprint(localenv, include_all=True)
    package = "onecommons/std"
    exported = {
        name: {k: t[k] for k in READ if k in t}
        for name, t in db["ResourceType"].items()
        if package in name
    }
    with open(cloudmap) as f:
        doc = yaml.load(f)
    types = {k: v for k, v in doc["types"].items() if package in k}
    fixture = {
        "typesExport": {"ResourceType": exported, "Overview": db["Overview"]},
        "cloudmapTypes": _project_document({"types": types}, _parse_select(SELECT))["types"],
    }
    with open(dest, "w") as f:
        json.dump(fixture, f, indent=2, sort_keys=True, default=str)
        f.write("\n")


if __name__ == "__main__":
    main(*sys.argv[1:4])
