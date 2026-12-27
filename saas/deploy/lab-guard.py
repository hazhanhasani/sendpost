"""Validate disposable lab Compose configuration before any Docker mutation."""
import json
import re
import sys
from pathlib import Path

def need(ok):
    if not ok:
        raise ValueError("Unsafe disposable lab configuration")

def validate(config, project, root, work):
    need(re.fullmatch(r"sendpost-saas-lab-[0-9a-f]{12}", project))
    need(config.get("name") == project)
    work = Path(work)
    root = Path(root)
    services = config.get("services", {})
    need(set(services) == {"api", "worker", "migrate", "postgres", "redis"})
    networks = config.get("networks", {})
    need(set(networks) == {"backend", "ingress"})
    need(all(n.get("internal") is True and not n.get("external")
             and n.get("name") == project + "_" + name for name, n in networks.items()))
    vols = config.get("volumes", {})
    need(set(vols) == {"pgdata", "redisdata"})
    need(all(not v.get("external") and v.get("name") == project + "_" + name
             for name, v in vols.items()))
    secrets = config.get("secrets", {})
    names = {"db_bootstrap_password", "db_migrator_password", "db_app_password",
             "redis_password", "session_secret", "customer_bot_token",
             "customer_webhook_secret", "saas_master_key"}
    need(set(secrets) == names)
    need(all(s.get("file") == str(work / "private" / name) and not s.get("external")
             for name, s in secrets.items()))
    appkeys = names - {"db_bootstrap_password", "db_migrator_password"}
    for name, s in services.items():
        need(not any(s.get(k) for k in ("container_name", "ports", "network_mode", "pid",
                                       "privileged", "devices", "cap_add", "extra_hosts",
                                       "env_file", "volumes_from", "links", "external_links", "dns", "dns_search")))
        env = s.get("environment", {})
        need(not any(env.get(k) for k in ("CUSTOMER_BOT_TOKEN", "CUSTOMER_WEBHOOK_SECRET",
                                        "SAAS_PUBLIC_ORIGIN", "SAAS_LEGACY_BOT_ID",
                                        "FREEMODEL_API_KEY", "DATABASE_URL", "REDIS_URL")))
        need(not any(env.get(k) == "true" for k in ("SAAS_PUBLISH_ENABLED", "SAAS_BILLING_ENABLED")))
        attachments = s.get("secrets", [])
        need(all(isinstance(x, dict) and x.get("target") == "/run/secrets/" + x.get("source", "")
                 for x in attachments))
        used = {x["source"] for x in attachments}
        if name in {"api", "worker", "migrate"}:
            need(s.get("image") == "sendpost-subscription-lab:" + project.removeprefix("sendpost-saas-lab-"))
            need(s.get("read_only") is True and s.get("user") == "10001:10001")
            need(set(s.get("cap_drop", [])) == {"ALL"} and "no-new-privileges:true" in s.get("security_opt", []))
            need(not s.get("volumes"))
            need(s.get("build", {}).get("context") == str(root)
                 and s["build"].get("dockerfile") == "saas/deploy/Dockerfile")
            need(set(s.get("networks", {})) == ({"backend"} if name == "migrate" else {"backend", "ingress"}))
            need(used == ({"db_migrator_password"} if name == "migrate" else appkeys))
            need(env.get("SAAS_LAB_ID") == project.removeprefix("sendpost-saas-lab-"))
            need(env.get("SAAS_PUBLISH_ENABLED") == env.get("SAAS_BILLING_ENABLED") == "false")
        else:
            need(s.get("image") == ("postgres:17-alpine" if name == "postgres" else "redis:7.4-alpine") and not s.get("build"))
            need(set(s.get("networks", {})) == {"backend"})
            expected = ({"pgdata": "/var/lib/postgresql/data",
                         str(work / "init-db.sh"): "/docker-entrypoint-initdb.d/10-roles.sh"}
                        if name == "postgres" else
                        {"redisdata": "/data", str(work / "redis-start.sh"): "/redis-start.sh"})
            mounts = s.get("volumes", [])
            need(len(mounts) == 2 and {m.get("source"): m.get("target") for m in mounts} == expected)
            need(all(m.get("read_only") is True if m.get("type") == "bind" else
                     m.get("type") == "volume" and m.get("source") in vols for m in mounts))
            need(used == ({"db_bootstrap_password", "db_migrator_password", "db_app_password"}
                          if name == "postgres" else {"redis_password"}))
    return True

if __name__ == "__main__":
    try:
        validate(json.load(sys.stdin), *sys.argv[1:])
        print("Disposable lab isolation verified")
    except Exception:
        print("Lab refused: unsafe or malformed Compose configuration", file=sys.stderr)
        sys.exit(1)
