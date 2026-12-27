"""Fail-closed, read-only preflight for an operator-selected staging release."""
import ast
import hashlib
import json
import re
import sys
from pathlib import Path

SHA = re.compile(r"[a-f0-9]{64}\Z")
COMMIT = re.compile(r"[a-f0-9]{40}\Z")
SAFE_NAME = re.compile(r"[a-zA-Z0-9_.-]+(?:/[a-zA-Z0-9_.-]+)+\.sql\Z")
DIRS = {"migrations", "billing", "ai/migrations", "admin/migrations", "bot/migrations", "queue/migrations", "billing/refund-migrations", "prompts/migrations", "sources/migrations", "ai/draft-migrations", "profiles/migrations", "billing/promo-migrations", "ai/credential-migrations", "support/migrations", "media/migrations", "sources/refresh-migrations", "billing/lifecycle-migrations", "scheduling/migrations", "queue/media-migrations", "notifications/migrations", "media/admission-migrations", "billing/receipt-migrations","billing/bluepal-migrations"}
WORKFLOWS = {
    ".github/workflows/test.yml", ".github/workflows/panel.yml",
    ".github/workflows/subscription.yml",
}
APP_SECRETS = {"db_app_password", "redis_password", "session_secret",
               "customer_bot_token", "customer_webhook_secret", "saas_master_key"}
PUBLIC_ORIGIN = "https://obs.bluepanel.sbs"

def require(condition, reason):
    if not condition:
        raise ValueError(reason)

def migration_manifest(root):
    saas = Path(root) / "saas"
    source = (saas / "migrate.js").read_text(encoding="utf-8")
    match = re.search(r"\bconst\s+dirs\s*=\s*(\[[^\]\n]+\])\s*;", source)
    require(match, "Unknown migration directory declaration")
    dirs = ast.literal_eval(match.group(1))
    require(isinstance(dirs, list) and len(dirs) == len(set(dirs))
            and set(dirs) <= DIRS and "migrations" in dirs,
            "Unreviewed migration directories")
    result = {}
    for dirname in dirs:
        directory = saas / dirname
        if not directory.exists():
            continue
        require(directory.is_dir() and not directory.is_symlink()
                and directory.resolve().is_relative_to(saas.resolve()), "Unsafe migration directory")
        for file in sorted(directory.iterdir()):
            if file.suffix != ".sql":
                continue
            name = dirname + "/" + file.name
            require(SAFE_NAME.fullmatch(name) and file.is_file() and not file.is_symlink()
                    and file.resolve().is_relative_to(saas.resolve()), "Unsafe migration file")
            # Match migrate.js exactly: UTF-8 bytes hashed as decoded text.
            result[name] = hashlib.sha256(file.read_bytes().decode("utf-8").encode("utf-8")).hexdigest()
    require(result, "Missing migrations")
    return result

def parse_ledger(text):
    ledger = {}
    for line in text.splitlines():
        fields = line.split("\t")
        require(len(fields) == 2, "Malformed migration ledger")
        name, digest = fields
        require(SAFE_NAME.fullmatch(name) and SHA.fullmatch(digest)
                and name not in ledger, "Invalid or duplicate migration ledger entry")
        ledger[name] = digest
    require(ledger, "Empty migration ledger")
    return ledger

def make_plan(old, new, ledger, oldsha, newsha, approval=None):
    require(COMMIT.fullmatch(oldsha) and COMMIT.fullmatch(newsha)
            and oldsha != newsha, "Invalid release pair")
    require(old == ledger, "Current database migration ledger does not match running release")
    require(all(new.get(name) == digest for name, digest in old.items()),
            "Existing migration removed or changed")
    added = {name: digest for name, digest in new.items() if name not in old}
    if added:
        expected = {"from": oldsha, "to": newsha, "scope": "additive",
                    "oldAppCompatible": True, "migrations": added}
        require(approval == expected,
                "New migrations need exact reviewed additive/old-app-compatible approval")
    elif approval is not None:
        require(approval == {"from": oldsha, "to": newsha, "scope": "additive",
                             "oldAppCompatible": True, "migrations": {}},
                "Unexpected migration approval")
    return {"from": oldsha, "to": newsha, "old": old, "new": new,
            "added": added, "oldAppCompatible": not added or bool(approval)}

def permit_ledger(plan, ledger, mode):
    if mode == "old":
        return ledger == plan["old"]
    if mode == "new":
        return ledger == plan["new"]
    if mode == "rollback":
        return ledger == plan["old"] or (plan["oldAppCompatible"] and ledger == plan["new"])
    return False

def verify_ci(data, commit):
    require(COMMIT.fullmatch(commit), "Invalid reviewed commit")
    runs = data.get("workflow_runs")
    require(isinstance(runs, list), "Missing CI results")
    for path in WORKFLOWS:
        matching = [r for r in runs if r.get("path") == path
                    and r.get("head_sha") == commit and r.get("event") == "push"]
        require(matching, "Required exact-commit push check missing")
        latest = max(matching, key=lambda r: (r.get("updated_at", ""), r.get("id", 0), r.get("run_attempt", 0)))
        require(latest.get("status") == "completed" and latest.get("conclusion") == "success",
                "Required exact-commit push check not green")

def validate_runtime(api, worker):
    require(api == worker, "API/worker settings disagree")
    require(api.get("origin") == PUBLIC_ORIGIN and
            isinstance(api.get("legacy"), str) and re.fullmatch(r"[1-9][0-9]{4,15}", api["legacy"]),
            "Unexpected public origin or missing legacy identity")
    require(api.get("publish") == api.get("billing") == "false",
            "Live flags are enabled; automatic staging upgrade refused")
    return api["origin"], api["legacy"]

def validate_compose(config, sha, origin, legacy, private, root):
    services = config.get("services", {})
    require(set(services) == {"api", "worker", "migrate", "postgres", "redis"},
            "Unexpected Compose services")
    require(config.get("name") == "sendpost-subscription-staging", "Wrong project")
    networks = config.get("networks", {})
    require(set(networks) == {"backend", "ingress"} and networks["backend"].get("internal") is True
            and not any(n.get("external") for n in networks.values())
            and all(n.get("name") == "sendpost-subscription-staging_" + k for k,n in networks.items()),
            "Unexpected Compose networks")
    all_secrets = config.get("secrets", {})
    required = APP_SECRETS | {"db_bootstrap_password", "db_migrator_password"}
    require(set(all_secrets) == required, "Unknown or missing Compose secret")
    for name in required:
        require(all_secrets[name].get("file") == str(Path(private) / name), "Unexpected secret source")
    for name in ("api", "worker", "migrate"):
        s = services[name]
        require(s.get("image") == "sendpost-subscription:" + sha and
                s.get("read_only") is True and s.get("user") == "10001:10001" and
                set(s.get("cap_drop", [])) == {"ALL"} and not s.get("cap_add") and
                not s.get("privileged") and not s.get("network_mode") and not s.get("pid") and
                not s.get("volumes") and not s.get("devices") and not s.get("extra_hosts")
                and "no-new-privileges:true" in s.get("security_opt", []),
                "Unexpected app isolation configuration")
        build = s.get("build", {})
        require(build.get("context") == root and build.get("dockerfile") == "saas/deploy/Dockerfile"
                and not build.get("additional_contexts") and not build.get("secrets") and not build.get("ssh"),
                "Unexpected Compose build inputs")
        require(set(s.get("networks", {})) == ({"backend"} if name == "migrate" else {"backend", "ingress"}),
                "Unexpected container network scope")
        env = s.get("environment", {})
        require(env.get("SAAS_PUBLISH_ENABLED") == env.get("SAAS_BILLING_ENABLED") == "false",
                "Compose enables live actions")
        entries = s.get("secrets", [])
        require(all(isinstance(secret, dict) and secret.get("target") == "/run/secrets/" + secret.get("source", "")
                    for secret in entries), "Unexpected secret target")
        names = {secret["source"] for secret in entries}
        if name == "migrate":
            require(names == {"db_migrator_password"} and
                    set(env) <= {"PORT", "NODE_ENV", "SAAS_PUBLISH_ENABLED", "SAAS_BILLING_ENABLED"},
                    "Unexpected migration permissions")
        else:
            require(names == APP_SECRETS and env.get("SAAS_PUBLIC_ORIGIN") == origin
                    and env.get("SAAS_LEGACY_BOT_ID") == legacy and
                    set(env) <= {"PORT", "NODE_ENV", "SAAS_PUBLIC_ORIGIN", "SAAS_LEGACY_BOT_ID",
                                 "SAAS_PUBLISH_ENABLED", "SAAS_BILLING_ENABLED"},
                    "Compose changes runtime origin, identity or permissions")
        ports = s.get("ports", [])
        if name == "api":
            require(len(ports) == 1 and ports[0].get("host_ip") == "127.0.0.1"
                    and str(ports[0].get("published")) == "18768"
                    and str(ports[0].get("target")) == "8080", "Unexpected public bind")
        else:
            require(not ports, "Unexpected published port")
    return True

def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))

def main(args):
    command, *args = args
    if command == "ci":
        verify_ci(read_json(args[0]), args[1])
    elif command == "runtime":
        origin, legacy = validate_runtime(read_json(args[0]), read_json(args[1]))
        print(origin)
        print(legacy)
    elif command == "config":
        validate_compose(read_json(args[0]), *args[1:])
    elif command == "plan":
        oldroot, newroot, ledgerfile, oldsha, newsha, approval = args
        plan = make_plan(migration_manifest(oldroot), migration_manifest(newroot),
                         parse_ledger(Path(ledgerfile).read_text()), oldsha, newsha,
                         None if approval == "-" else read_json(approval))
        print(json.dumps(plan, sort_keys=True))
    elif command == "ledger":
        planfile, ledgerfile, mode = args
        require(permit_ledger(read_json(planfile), parse_ledger(Path(ledgerfile).read_text()), mode),
                "Database migration ledger not approved for " + mode)
    else:
        raise ValueError("Unknown guard command")

if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except Exception as exc:
        # Never print config values, SQL, file paths or provider credentials.
        print("Upgrade guard refused: " + (str(exc) if type(exc) is ValueError else type(exc).__name__),
              file=sys.stderr)
        sys.exit(1)
