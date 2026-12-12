from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
import uuid
from collections import Counter, deque
from dataclasses import dataclass
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / "workflows"
ARCHITECTURE = ROOT / "docs" / "sanitized-architecture.md"
DEMO = ROOT / "demo"
NODE_PREFIX = "n8n-nodes-base."
VERSIONS = {
    "code": {2}, "crypto": {2}, "dataTable": {1.1}, "httpRequest": {4.5},
    "if": {2.3, 2.4}, "jwt": {1}, "manualTrigger": {1}, "respondToWebhook": {1.5},
    "scheduleTrigger": {1.4}, "set": {3.5}, "stickyNote": {1}, "switch": {3.4},
    "telegram": {1.2}, "telegramTrigger": {1.5}, "webhook": {2.2},
}


@dataclass(frozen=True)
class Workflow:
    option: str
    slug: str
    title: str
    edge_count: int
    nodes: tuple[tuple[str, str], ...]


def spec(option, slug, title, edge_count, nodes):
    entries = [line.strip().split("|", 1) for line in nodes.strip().splitlines()]
    return Workflow(option, slug, title, edge_count, tuple((kind, label) for kind, label in entries))


SPECS = (
    spec("backup", "backup", "Backup and notification", 6, """
        scheduleTrigger|Scheduled Backup
        manualTrigger|Manual Backup
        code|Build Snapshot
        dataTable|Check Snapshot
        dataTable|Write Snapshot
        telegram|Notify Backup
        dataTable|Read Source Rows
    """),
    spec("manual", "cash-and-manual", "Cash and manual entries", 21, """
        telegramTrigger|Receive Chat Event
        code|Normalize Entry
        dataTable|Store Entry
        dataTable|Table Setup Helper
        if|Check Normalized Entry
        telegram|Confirm Entry
        switch|Route Chat Event
        code|Parse Callback
        dataTable|Look Up Entry
        code|Prepare Entry Update
        dataTable|Write Entry Update
        dataTable|Update Entry State
        telegram|Acknowledge Callback
        telegram|Confirm Callback
        switch|Route Request
        dataTable|Read Report Rows
        code|Prepare Report Inputs
        telegram|Send Report
        httpRequest|Request Report Processing
        httpRequest|Request Entry Parsing
        scheduleTrigger|Scheduled Report
    """),
    spec("statement", "statement-sync", "Statement synchronization", 12, """
        manualTrigger|Manual Sync
        httpRequest|Read Source Context
        httpRequest|Fetch Statement
        code|Normalize Transactions
        dataTable|Check Existing Transaction
        httpRequest|Request Category Classification
        code|Process Category Result
        dataTable|Write Transaction
        scheduleTrigger|Scheduled Sync
        if|Route Transaction
        dataTable|Table Setup Helper
        dataTable|Check Secondary Route
        dataTable|Write Secondary Transaction
        telegram|Send Transaction Notification
    """),
    spec("api", "bank-api-prototype", "Bank API prototype", 6, """
        manualTrigger|Manual API Start
        jwt|Prepare Request Token
        httpRequest|Request API Resource
        crypto|Apply Cryptographic Transform
        dataTable|Write API State
        httpRequest|Submit API Request
        httpRequest|Detached Followup Request
        code|Transform Followup Response
    """),
    spec("authorization", "authorization-callback", "Authorization callback", 17, """
        webhook|Receive Authorization Callback
        code|Parse Callback Payload
        respondToWebhook|Return Alternative Response
        if|Check Callback Input
        dataTable|Look Up Authorization State
        if|Check Authorization State
        dataTable|Update Authorization State
        if|Check Next Step
        jwt|Prepare Request Token
        httpRequest|Submit Authorization Request
        code|Process Authorization Response
        dataTable|Write Authorization State
        respondToWebhook|Return Completion Response
        code|Prepare State Check
        stickyNote|Omitted Note
        crypto|Apply Cryptographic Transform
        set|Prepare State Fields
    """),
)

PUBLIC_FILES = {
    ".gitattributes", ".github/workflows/ci.yml", ".gitignore", "CHANGELOG.md", "README.md",
    "config.example.json", "docs/architecture.md",
    "docs/sanitized-architecture.md", "docs/setup.md",
    "demo/finance.cjs", "demo/personal-finance-demo.json", "demo/transactions.json",
    "scripts/build-demo.cjs", "scripts/sanitize.py",
    "tests/finance.test.mjs", "tests/workflow.test.mjs",
    *(f"workflows/{workflow.slug}.json" for workflow in SPECS),
}

PATTERNS = {
    "private key block": r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----",
    "credential value": (
        r"\b(?:Bearer\s+[A-Za-z0-9._~+/-]{16,}|AKIA[A-Z0-9]{16}|"
        r"(?:gh[pousr]_|github_pat_|sk_(?:live|test)_|sk-(?:proj-)?)[A-Za-z0-9_-]{20,}|"
        r"[0-9]{6,12}:AA[A-Za-z0-9_-]{25,})\b"
    ),
    "JWT": r"\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{12,}\b",
    "email address": r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b",
    "IBAN-like value": r"\b[A-Z]{2}[0-9]{2}(?:[ ]?[A-Z0-9]){11,30}\b",
    "long account or card number": r"(?<![A-Za-z0-9])(?:[0-9][ -]?){12,18}[0-9](?![A-Za-z0-9])",
    "private webhook path": r"/webhook(?:-test)?/[A-Za-z0-9_-]{8,}",
    "credential or bank identifier field": (
        r"""(?i)["'](?:password|client_secret|access_token|refresh_token|api_key|"""
        r"""private_key|account_number|iban|bic|swift|card_number|chat_id|customer_id)"""
        r"""["']\s*:\s*["'][^"'\s]+["']"""
    ),
}

URL = re.compile(r"""https?://[^\s"'<> \x60)\]]+""", re.IGNORECASE)
OFFICIAL_DOCS = {
    "https://docs.n8n.io/build/manage-workflows/export-and-import.md",
    "https://docs.n8n.io/hosting/installation/docker/",
    "https://docs.n8n.io/workflows/export-import/",
}
MOCK_URL = re.compile(r"https?://(?:[a-z0-9-]+\.)*example\.invalid(?:/[a-zA-Z0-9_./-]*)?$")


class AuditError(Exception):
    pass


def require(condition, message):
    if not condition:
        raise AuditError(message)


def unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "A JSON object contains duplicate keys.")
        result[key] = value
    return result


def reject_constant(_value):
    raise AuditError("A JSON file contains a non-finite numeric constant.")


def read_json(path):
    try:
        require(path.stat().st_size <= 20 * 1024 * 1024, "A JSON file exceeds the size limit.")
        return json.loads(
            path.read_text(encoding="utf-8-sig"),
            object_pairs_hook=unique_pairs,
            parse_constant=reject_constant,
        )
    except (OSError, ValueError, RecursionError):
        raise AuditError("A JSON file could not be read as strict UTF-8 JSON.") from None


def exact_keys(value, expected):
    return type(value) is dict and value.keys() == expected


def node_version(kind, version):
    require(type(version) in (int, float) and version in VERSIONS[kind],
            "A node version differs from the reviewed allowlist.")
    return version


def project_connections(raw, name_map, workflow):
    require(type(raw) is dict, "Expected an n8n connections object.")
    rebuilt = {}
    count = 0
    for source, outputs in raw.items():
        require(source in name_map and name_map[source] is not None,
                "A connection source is missing or excluded.")
        require(exact_keys(outputs, {"main"}), "Only main connections are expected in these exports.")
        slots = outputs["main"]
        require(type(slots) is list and 1 <= len(slots) <= 8,
                "A connection has an unexpected output slot layout.")
        new_slots = []
        for edges in slots:
            require(type(edges) is list, "A connection output must contain a list of links.")
            new_edges = []
            for edge in edges:
                require(exact_keys(edge, {"node", "type", "index"}),
                        "A link has an unexpected structure.")
                target = edge["node"]
                require(type(target) is str and target in name_map and name_map[target] is not None,
                        "A connection target is missing or excluded.")
                require(edge["type"] == "main" and type(edge["index"]) is int and edge["index"] == 0,
                        "A link has an unexpected type or destination port.")
                new_edges.append({"node": name_map[target], "type": "main", "index": 0})
                count += 1
            new_slots.append(new_edges)
        rebuilt[name_map[source]] = {"main": new_slots}
    require(count == workflow.edge_count, f"Unexpected connection count for {workflow.slug}.")
    return rebuilt


def graph_layout(names, connections):
    successors = {name: [] for name in names}
    inbound = dict.fromkeys(names, 0)
    depth = dict.fromkeys(names, 0)
    for name, outputs in connections.items():
        for edges in outputs["main"]:
            for edge in edges:
                target = edge["node"]
                successors[name].append(target)
                inbound[target] += 1
    queue = deque(name for name in names if inbound[name] == 0)
    visited = 0
    while queue:
        name = queue.popleft()
        visited += 1
        for target in successors[name]:
            depth[target] = max(depth[target], depth[name] + 1)
            inbound[target] -= 1
            if inbound[target] == 0:
                queue.append(target)
    require(visited == len(names), "The reviewed workflow graph must be acyclic.")
    rows = Counter()
    positions = {}
    for name in names:
        column = depth[name]
        positions[name] = [column * 280, rows[column] * 180]
        rows[column] += 1
    return positions


def retained_nodes(workflow):
    return [(index, kind, label) for index, (kind, label) in enumerate(workflow.nodes)
            if kind != "stickyNote"]


def assemble(workflow, versions, connections):
    retained = retained_nodes(workflow)
    positions = graph_layout([label for _, _, label in retained], connections)
    nodes = [
        {
            "parameters": {},
            "id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"finance-automation/{workflow.slug}/{index}")),
            "name": label,
            "type": NODE_PREFIX + kind,
            "typeVersion": versions[index],
            "position": positions[label],
            "disabled": True,
        }
        for index, kind, label in retained
    ]
    return {"name": workflow.title, "nodes": nodes, "connections": connections, "settings": {}, "active": False}


def project(source, workflow):
    require(type(source) is dict and type(source.get("nodes")) is list
            and len(source["nodes"]) == len(workflow.nodes),
            f"Input does not match the reviewed workflow for {workflow.slug}.")
    versions = {}
    name_map = {}
    for index, (node, (kind, label)) in enumerate(zip(source["nodes"], workflow.nodes, strict=True)):
        require(type(node) is dict and node.get("type") == NODE_PREFIX + kind,
                f"Input node types or order changed for {workflow.slug}.")
        name = node.get("name")
        require(type(name) is str and name and name not in name_map,
                "Input node names must be unique nonempty strings.")
        name_map[name] = None if kind == "stickyNote" else label
        versions[index] = node_version(kind, node.get("typeVersion"))
    return assemble(workflow, versions, project_connections(source.get("connections"), name_map, workflow))


def json_text(data, canonical=False):
    return json.dumps(data, ensure_ascii=True, indent=2, sort_keys=canonical, allow_nan=False) + "\n"


def validate_public(data, workflow):
    require(exact_keys(data, {"name", "nodes", "connections", "settings", "active"})
            and data["active"] is False and data["settings"] == {},
            f"Unexpected workflow fields or activation state for {workflow.slug}.")
    nodes = data["nodes"]
    expected = retained_nodes(workflow)
    require(type(nodes) is list and len(nodes) == len(expected), f"Invalid node count for {workflow.slug}.")
    versions = {}
    name_map = {}
    for node, (index, kind, label) in zip(nodes, expected, strict=True):
        require(type(node) is dict and node.get("disabled") is True
                and node.get("parameters") == {} and node.get("name") == label,
                f"Unexpected node content for {workflow.slug}.")
        versions[index] = node_version(kind, node.get("typeVersion"))
        name_map[label] = label
    connections = project_connections(data["connections"], name_map, workflow)
    expected_data = assemble(workflow, versions, connections)
    require(json_text(data, canonical=True) == json_text(expected_data, canonical=True),
            f"Workflow does not match the public schema for {workflow.slug}.")


def validate_demo():
    fixture = read_json(DEMO / "transactions.json")
    fields = {"id", "bookedOn", "amountMinor", "direction", "currency", "description"}
    require(type(fixture) is list and fixture and all(exact_keys(row, fields) for row in fixture),
            "The demo fixture must contain transaction records.")

    data = read_json(DEMO / "personal-finance-demo.json")
    require(exact_keys(data, {"name", "nodes", "connections", "settings", "active"})
            and data["name"] == "Synthetic Personal Finance Demo" and data["active"] is False
            and data["settings"] == {"executionOrder": "v1", "timezone": "UTC"},
            "Unexpected demo workflow metadata or activation state.")
    nodes = data["nodes"]
    names = ("Manual Trigger", "Load Synthetic Transactions", "Categorize Transactions", "Generate Finance Reports")
    require(type(nodes) is list and len(nodes) == len(names), "Unexpected demo node count.")
    ids = set()
    for index, (node, name) in enumerate(zip(nodes, names, strict=True)):
        kind, version = ("manualTrigger", 1) if index == 0 else ("code", 2)
        require(exact_keys(node, {"parameters", "id", "name", "type", "typeVersion", "position"})
                and node["name"] == name and node["type"] == NODE_PREFIX + kind
                and type(node["typeVersion"]) is int and node["typeVersion"] == version
                and type(node["id"]) is str and node["id"] and node["id"] not in ids,
                "Unexpected demo node metadata or type.")
        ids.add(node["id"])
        parameters = node["parameters"]
        if kind == "manualTrigger":
            require(parameters == {}, "The demo manual trigger must have empty parameters.")
        else:
            require(exact_keys(parameters, {"mode", "language", "jsCode"})
                    and parameters["mode"] == "runOnceForAllItems" and parameters["language"] == "javaScript"
                    and type(parameters["jsCode"]) is str and parameters["jsCode"].strip(),
                    "Unexpected demo Code node parameters.")

    expected_connections = {
        source: {"main": [[{"node": target, "type": "main", "index": 0}]]}
        for source, target in zip(names[:-1], names[1:], strict=True)
    }
    require(data["connections"] == expected_connections, "The demo must form a single manual reporting path.")
    return len(nodes), len(fixture)


def diagram(public):
    lines = [
        "# Sanitized workflow diagrams",
        "",
        "These diagrams show the five sanitized exports. Each box represents a retained node.",
        "Branch labels identify the original output slots, starting at 1.",
        "Detached nodes and branches appear where they were present in the source exports.",
        "Each workflow is inactive and its nodes are disabled.",
        "",
    ]
    for workflow in SPECS:
        data = public[workflow.slug]
        ids = {node["name"]: f"N{index}" for index, node in enumerate(data["nodes"], 1)}
        lines.extend([f"## {workflow.title}", "", "~~~mermaid", "flowchart LR"])
        for node in data["nodes"]:
            name = node["name"]
            lines.append(f'    {ids[name]}["{name}"]')
        for origin, outputs in data["connections"].items():
            slots = outputs["main"]
            for index, edges in enumerate(slots, 1):
                port = f"|output {index}|" if len(slots) > 1 else ""
                for edge in edges:
                    lines.append(f"    {ids[origin]} -->{port} {ids[edge['node']]}")
        lines.extend(["~~~", ""])
    return "\n".join(lines)


def read_sources(args):
    supplied = [getattr(args, workflow.option) for workflow in SPECS]
    require(all(supplied), "Supply all five source-file options together.")
    paths = [path.resolve(strict=True) for path in supplied]
    require(len(set(paths)) == len(paths)
            and all(path.suffix.lower() == ".json" and not path.is_relative_to(ROOT) for path in paths),
            "Use five distinct source JSON files outside the project.")
    return {workflow.slug: read_json(path) for workflow, path in zip(SPECS, paths, strict=True)}


def write_generated(public):
    for directory in (WORKFLOWS, ARCHITECTURE.parent):
        require(not directory.is_symlink() and not directory.is_junction(),
                "The output directory must be a regular directory.")
        directory.mkdir(exist_ok=True)
    outputs = {WORKFLOWS / f"{slug}.json": json_text(data) for slug, data in public.items()}
    outputs[ARCHITECTURE] = diagram(public)
    for path in outputs:
        require(not path.is_symlink(), "The output file must be a regular file.")
    for path, content in outputs.items():
        # Replace generated files atomically so an existing link cannot redirect writes.
        temporary_path = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=path.parent, delete=False
            ) as temporary:
                temporary_path = Path(temporary.name)
                temporary.write(content)
            temporary_path.replace(path)
        finally:
            if temporary_path is not None:
                temporary_path.unlink(missing_ok=True)


def public_paths():
    found = set()
    def directory_error(_error):
        raise AuditError("A directory could not be inspected.") from None

    for folder, directories, filenames in os.walk(ROOT, onerror=directory_error):
        current = Path(folder)
        for name in (*directories, *filenames):
            path = current / name
            require(not path.is_symlink() and not path.is_junction(),
                    "The project contains a symbolic link or junction.")
            if name in filenames and path != ROOT / ".git":
                found.add(path.relative_to(ROOT).as_posix())
        if current == ROOT and ".git" in directories:
            directories.remove(".git")
    require(found == PUBLIC_FILES, "Project file inventory differs from the public allowlist.")
    return sorted(found)


def find_sensitive_patterns(text):
    categories = [name for name, pattern in PATTERNS.items() if re.search(pattern, text)]
    urls = (url.rstrip(".,;") for url in URL.findall(text))
    if any(url not in OFFICIAL_DOCS and not MOCK_URL.fullmatch(url) for url in urls):
        categories.append("unapproved URL")
    return categories


def private_strings(value):
    if type(value) is dict:
        for child in value.values():
            yield from private_strings(child)
    elif type(value) is list:
        for child in value:
            yield from private_strings(child)
    elif type(value) is str and len(value.strip()) >= 20:
        yield value.strip()


def source_material(sources):
    for source in sources.values():
        for key in ("pinData", "staticData", "settings", "tags", "meta", "id", "versionId"):
            yield from private_strings(source.get(key))
        for node in source["nodes"]:
            for key in ("parameters", "credentials", "notes", "id", "webhookId"):
                yield from private_strings(node.get(key))


def audit(sources=None):
    files = public_paths()
    public = {}
    for workflow in SPECS:
        data = read_json(WORKFLOWS / f"{workflow.slug}.json")
        validate_public(data, workflow)
        if sources is not None:
            require(data == project(sources[workflow.slug], workflow),
                    f"Source topology comparison failed for {workflow.slug}.")
        public[workflow.slug] = data
    require(type(read_json(ROOT / "config.example.json")) is dict, "Example configuration must be a JSON object.")
    require(ARCHITECTURE.read_text(encoding="utf-8") == diagram(public),
            "Architecture diagram is out of sync with the public graphs.")
    demo_nodes, fixture_rows = validate_demo()

    fingerprints = set()
    if sources is not None:
        for value in source_material(sources):
            fingerprints.add(value)
            fingerprints.add(json.dumps(value, ensure_ascii=True)[1:-1])
    findings = 0
    for name in files:
        text = (ROOT / name).read_text(encoding="utf-8")
        categories = find_sensitive_patterns(text)
        if any(fingerprint in text for fingerprint in fingerprints):
            categories.append("source literal match")
        for category in categories:
            print(f"Finding in {name} [{category}]", file=sys.stderr)
        findings += len(categories)
    require(findings == 0, "Sensitive-pattern audit failed. No matched values were printed.")

    for workflow in SPECS:
        data = public[workflow.slug]
        print(f"{workflow.slug}.json: {len(data['nodes'])} nodes, {workflow.edge_count} connections")
    print(f"personal-finance-demo.json: {demo_nodes} nodes, {fixture_rows} synthetic transactions")
    print(f"PASS: {len(public) + 3} strict JSON files, architecture, and {len(files)} reviewed project files.")
    if sources is not None:
        print("PASS: public graphs match all five source exports; no source-literal matches.")
    print("PASS: zero sensitive-pattern findings; no files outside the public allowlist.")


def main():
    parser = argparse.ArgumentParser(description="Build or audit inactive portfolio workflow exports locally.")
    parser.add_argument("action", choices=("build", "audit"))
    for workflow in SPECS:
        parser.add_argument(f"--{workflow.option}", type=Path, metavar="PATH")
    args = parser.parse_args()
    try:
        use_sources = args.action == "build" or any(getattr(args, workflow.option) for workflow in SPECS)
        sources = read_sources(args) if use_sources else None
        if args.action == "build":
            public = {workflow.slug: project(sources[workflow.slug], workflow) for workflow in SPECS}
            for workflow in SPECS:
                validate_public(public[workflow.slug], workflow)
            write_generated(public)
        audit(sources)
    except AuditError as error:
        print(f"FAIL: {error}", file=sys.stderr)
        return 1
    except (OSError, ValueError, RecursionError):
        print("FAIL: unable to read or write a project file. Details withheld.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
