"""Regenerate packages/oc-pages/vue_shared/client_utils/cloudmap-services.fixture.json.

Run with the python unfurl is installed in:

    /path/to/unfurl/.tox/py314/bin/python -I testing-shared/cloudmap-services-fixture.py \
        /path/to/unfurl/tests/fixtures/expected_cloudmap.yaml \
        packages/oc-pages/vue_shared/client_utils/cloudmap-services.fixture.json

Each response is what GET /cloudmap?kind=services&type=<TYPE>&follow=1000
&rels=instantiated_by&select=<SELECT> answers, from the handler's own matcher,
walk and projection. `response` has today's records; `labelledResponse` the
records the analyzer is to write: the root node's name labelling the
instantiation's `instantiated` edge, and the deploy status on the service's
type ref.
"""

import copy
import json
import sys

from unfurl.cloudmap.db import CloudMapDB, _record_matcher
from unfurl.reporting import CollectVisitor, walk_cloudmap_graph_from
from unfurl.server.cloudmap import _parse_select, _project_document
from unfurl.yamlloader import yaml

# must match CLOUDMAP_SERVICES_SELECT in unfurl-server.ts
SELECT = (
    "/type,/status,/metadata/title,/metadata/description,"
    "/instantiated_by,/instantiated,/source,/instantiates"
)
TYPE = "SoftwareService@unfurl.cloud/onecommons/std:generic_types"
ODOO = "Odoo@unfurl.cloud/onecommons/blueprints/odoo"
ODOO_SERVICE = "https://example.com/oodo"
ODOO_ENSEMBLE = (
    "git://unfurl.cloud/feb20a/dashboard.git#:environments/aws/onecommons/blueprints/odoo/odoo-aws-1/ensemble.yaml"
)


def add_service(doc, service_url, ensemble_url, status=None, instantiation=True):
    doc["services"][service_url] = {"type": {ODOO: None}, "instantiated_by": {ensemble_url: None}}
    if not instantiation:
        return
    ensemble_type = {"cloudmap.artifacts.unfurl.Ensemble": {"status": status} if status else None}
    doc["instantiations"][ensemble_url] = {
        "type": ensemble_type,
        "source": "git://unfurl.cloud/onecommons/blueprints/odoo.git#:ensemble-template.yaml%23spec/service_template",
        "instantiated": {service_url: None},
    }
    doc["artifacts"][ensemble_url] = {
        "type": {"cloudmap.artifacts.unfurl.Ensemble": None},
        "instantiates": {"the_app": {ODOO: None}},
        "metadata": {"title": "Odoo"},
    }


def add_edge_cases(doc):
    # in the dashboard the GUI is serving
    add_service(
        doc, "https://example.com/home-odoo",
        "git://unfurl.cloud/home/dashboard.git#:environments/aws/x/home-odoo/ensemble.yaml",
    )
    # its instantiation is missing from the response
    add_service(
        doc, "https://example.com/orphan",
        "git://unfurl.cloud/other/dashboard.git#:environments/gcp/y/orphan/ensemble.yaml",
        instantiation=False,
    )
    add_service(
        doc, "https://example.com/broken",
        "git://unfurl.cloud/other/dashboard.git#:environments/gcp/y/broken/ensemble.yaml",
        status="failed",
    )
    return doc


def analyzed(doc):
    doc["services"][ODOO_SERVICE]["type"] = {ODOO: {"status": "present"}}
    doc["instantiations"][ODOO_ENSEMBLE]["instantiated"] = {"the_app": {ODOO_SERVICE: None}}
    del doc["artifacts"][ODOO_ENSEMBLE]["instantiates"]
    return doc


def walked_response(doc):
    db = CloudMapDB("cloudmap.yaml", doc, validate=False)
    matcher = _record_matcher(doc.get("types") or {}, [TYPE], [])
    services = {k: v for k, v in doc["services"].items() if matcher(v)}
    roots = [("services", k) for k in services]
    visitor = CollectVisitor(set(roots), 1000)
    walk_cloudmap_graph_from(db, visitor, roots, {"instantiated_by"})
    select = _parse_select(SELECT)
    return {
        "result": _project_document({"services": services}, select),
        "followed": _project_document(visitor.result, select),
    }


def main(src, dest):
    with open(src) as f:
        doc = add_edge_cases(yaml.load(f))
    fixture = {
        "type": TYPE,
        "response": walked_response(copy.deepcopy(doc)),
        "labelledResponse": walked_response(analyzed(copy.deepcopy(doc))),
    }
    with open(dest, "w") as f:
        json.dump(fixture, f, indent=2, sort_keys=True)
        f.write("\n")


if __name__ == "__main__":
    main(*sys.argv[1:3])
