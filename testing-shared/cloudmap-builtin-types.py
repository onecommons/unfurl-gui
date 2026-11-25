"""Add unfurl's built-in cloudmap artifact types to a cloudmap file as type records.

A record's type such as ``cloudmap.artifacts.tosca.ServiceTemplate`` is defined
in unfurl/tosca_plugins/cloudmap_types.yaml, not by any analyzed package, so no
cloudmap records it and the GUI's type cards for them had nothing to show.
Until the official cloudmap carries them, this writes them into a cloudmap:

    /path/to/unfurl/.tox/py314/bin/python -I testing-shared/cloudmap-builtin-types.py \\
        /path/to/unfurl/unfurl/tosca_plugins/cloudmap_types.yaml \\
        testing-shared/fixtures/cloudmap.yaml

Existing records with the same names are replaced; nothing else changes.
"""

import sys

from ruamel.yaml import YAML


def local_title(name: str) -> str:
    return name.split(".")[-1]


def builtin_types(definitions: dict) -> dict:
    artifact_types = definitions.get("artifact_types") or {}

    def ancestors(name: str) -> list:
        chain = [name]
        parent = (artifact_types.get(name) or {}).get("derived_from")
        while parent:
            chain.append(parent)
            parent = (artifact_types.get(parent) or {}).get("derived_from")
        return chain

    records = {}
    for name, definition in artifact_types.items():
        metadata = {"title": local_title(name)}
        description = " ".join((definition.get("description") or "").split())
        if description:
            metadata["description"] = description
        records[name] = {
            "name": name,
            "kind": "artifact",
            "extends": ancestors(name),
            "metadata": metadata,
        }
    return records


def main(definitions_path: str, cloudmap_path: str) -> None:
    yaml = YAML()
    yaml.preserve_quotes = True
    # cloudmap urls are long keys; keep them simple keys, as CloudMapDB writes them
    yaml.Emitter.MAX_SIMPLE_KEY_LENGTH = 1024
    with open(definitions_path) as f:
        definitions = YAML(typ="safe").load(f)
    with open(cloudmap_path) as f:
        cloudmap = yaml.load(f)
    types = cloudmap.setdefault("types", {})
    added = builtin_types(definitions)
    for name, record in added.items():
        types[name] = record
    with open(cloudmap_path, "w") as f:
        yaml.dump(cloudmap, f)
    print(f"wrote {len(added)} built-in types to {cloudmap_path}")


if __name__ == "__main__":
    main(*sys.argv[1:3])
