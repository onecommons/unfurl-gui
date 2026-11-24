"""Regenerate packages/oc-pages/vue_shared/client_utils/cloudmap-types.fixture.json.

Run with the python unfurl is installed in:

    /path/to/unfurl/.tox/py314/bin/python -I testing-shared/cloudmap-types-oracle.py \
        /path/to/unfurl/tests/fixtures/expected_cloudmap.yaml \
        packages/oc-pages/vue_shared/client_utils/cloudmap-types.fixture.json

`response` is what GET /cloudmap?kind=artifacts&type=<CloudBlueprint>
&follow=1000&rels=instantiates,repository&select=<SELECT> answers for the
document, from the handler's own matcher, walk and projection;
`unrestrictedResponse` the same without `rels`, `truncatedResponse` with
follow=3; `expected` is unfurl's own _get_cloudmap_types for the document.
"""

import copy
import json
import sys

from unfurl.cloudmap.db import CloudMapDB
from unfurl.server.cache import _get_cloudmap_types
from unfurl.cloudmap.db import _record_matcher
from unfurl.reporting import CollectVisitor, walk_cloudmap_graph_from
from unfurl.server.cloudmap import _parse_select, _project_document
from unfurl.tosca_plugins.cloudmap_defs import EntitySchema
from unfurl.yamlloader import yaml

# must match CLOUDMAP_SELECT in unfurl-server.ts
SELECT = (
    "/instantiates,/dependencies,/metadata/title,/metadata/description,"
    "/metadata/thumbnail_url,/name,/extends,/protocols,/unfurl.tosca.metadata/implementations"
)

BLUEPRINT = {"cloudmap.artifacts.tosca.ServiceTemplate": {"version": 0.1}}


def blueprint(instantiates, **extra):
    return {"type": copy.deepcopy(BLUEPRINT), "instantiates": instantiates, **extra}


def add_edge_cases(doc):
    repos, artifacts, types = doc["repositories"], doc["artifacts"], doc["types"]
    repos["git://example.com/org/sshfirst.git"] = {
        "path": "org/sshfirst",
        "name": "sshfirst",
        "protocols": ["ssh", "https"],
    }
    # a bare name, qualified with the repository's package id
    artifacts["git://example.com/org/sshfirst.git#:ensemble-template.yaml"] = blueprint(
        {"app": {"LocalApp": None}},
        dependencies={"db": {"PostgresDB@example.com/org/types": None}, "empty": None},
        metadata={"description": "A local app", "thumbnail_url": "https://example.com/icon.png"},
    )
    types["LocalApp"] = {
        "name": "LocalApp",
        "kind": "component",
        # TOSCA_DEF holds only the normative tosca.* types, so a bare unfurl.* name is qualified too
        "extends": ["LocalApp", "OtherLocal", "unfurl.nodes.Installer", "tosca.nodes.Root"],
        "metadata": {"title": "Local App"},
    }
    # no repository record: the url falls back to the artifact's own
    artifacts["git://example.com/org/norepo.git#:ensemble-template.yaml%23spec/service_template"] = (
        blueprint({"app": {"NoRepoApp@example.com/org/norepo": None}})
    )
    # no title
    types["NoRepoApp@example.com/org/norepo"] = {
        "name": "NoRepoApp@example.com/org/norepo",
        "kind": "component",
        "extends": ["NoRepoApp@example.com/org/norepo", "BareBase", "tosca.nodes.Root"],
    }
    repos["git://example.com/org/refs.git"] = {
        "path": "org/refs",
        "name": "refs",
        "protocols": ["https"],
    }
    # a string type ref, a type ref carrying metadata, and a type absent from `types`
    artifacts["git://example.com/org/refs.git#:a.yaml"] = blueprint(
        {
            "one": "StringRef@example.com/org/refs",
            "two": {"MetaRef@example.com/org/refs": None, "metadata": {"note": "x"}},
            "three": {"Missing@example.com/org/refs": None},
        }
    )
    for name in ("StringRef@example.com/org/refs", "MetaRef@example.com/org/refs"):
        types[name] = {"name": name, "kind": "component", "extends": [name], "metadata": {"title": name.split("@")[0]}}
    # what the analyzer records now: the type's own implementations and thumbnail
    repos["git://example.com/org/recorded.git"] = {
        "path": "org/recorded",
        "name": "recorded",
        "protocols": ["https"],
    }
    artifacts["git://example.com/org/recorded.git#:ensemble-template.yaml"] = blueprint(
        {"app": {"Recorded@example.com/org/recorded": None}},
        metadata={"thumbnail_url": "https://example.com/repo.png"},
    )
    types["Recorded@example.com/org/recorded"] = {
        "name": "Recorded@example.com/org/recorded",
        "kind": "component",
        "extends": ["Recorded@example.com/org/recorded"],
        "metadata": {"title": "Recorded", "thumbnail_url": "https://example.com/type.png"},
        "unfurl.tosca.metadata": {"implementations": ["create"]},
    }
    # a second artifact instantiating a type the first one also does: the last one wins
    artifacts["git://example.com/org/refs.git#:b.yaml"] = blueprint(
        {"again": {"MetaRef@example.com/org/refs": None}},
        metadata={"description": "second"},
    )
    return doc


def walked_response(doc, rels=None, follow=1000):
    """GET /cloudmap's answer, from the handler's own matcher, walk and projection."""
    db = CloudMapDB("cloudmap.yaml", doc, validate=False)
    matcher = _record_matcher(doc.get("types") or {}, [EntitySchema.CloudBlueprint], [])
    artifacts = {k: v for k, v in doc["artifacts"].items() if matcher(v)}
    roots = [("artifacts", k) for k in artifacts]
    visitor = CollectVisitor(set(roots), follow)
    walk_cloudmap_graph_from(db, visitor, roots, rels)
    select = _parse_select(SELECT)
    response = {
        "result": _project_document({"artifacts": artifacts}, select),
        "followed": _project_document(visitor.result, select),
    }
    if visitor.truncated:
        response["followed_truncated"] = True
    return response


def main(src, dest):
    with open(src) as f:
        doc = add_edge_cases(yaml.load(f))
    expected = _get_cloudmap_types(CloudMapDB("cloudmap.yaml", copy.deepcopy(doc), validate=False))
    fixture = {
        "response": walked_response(copy.deepcopy(doc), {"instantiates", "repository"}),
        "unrestrictedResponse": walked_response(copy.deepcopy(doc)),
        "truncatedResponse": walked_response(copy.deepcopy(doc), {"instantiates", "repository"}, follow=3),
        "expected": expected,
    }
    with open(dest, "w") as f:
        json.dump(fixture, f, indent=2, sort_keys=True)
        f.write("\n")


if __name__ == "__main__":
    main(*sys.argv[1:3])
