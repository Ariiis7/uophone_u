import {
  createTenantService,
  createTenantVolume,
  setTenantServiceVariables,
  updateTenantService,
  createTenantDomain,
  deployTenantService,
  getTenantServiceInstance,
  findTenantServiceByName,
  findTenantDomain,
} from "./railway.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
});

function config(env) {
  const required = ["RAILWAY_API_TOKEN", "RAILWAY_PROJECT_ID", "RAILWAY_ENVIRONMENT_ID", "RAILWAY_REPO", "RAILWAY_BRANCH", "CHAR_CLOUD_URL", "PROVISIONING_SECRET"];
  const missing = required.filter((key) => typeof env[key] !== "string" || !env[key].trim());
  if (missing.length || env.RAILWAY_REPO !== "Ariiis7/uophone_u" || env.PROVISIONING_SECRET.length < 32 || !/^https:\/\//i.test(env.CHAR_CLOUD_URL)) throw new Error("provisioning_not_configured");
  return {
    projectId: env.RAILWAY_PROJECT_ID,
    environmentId: env.RAILWAY_ENVIRONMENT_ID,
    repo: env.RAILWAY_REPO,
    branch: env.RAILWAY_BRANCH,
    cloudUrl: env.CHAR_CLOUD_URL.replace(/\/$/, ""),
    pollMinutes: /^(?:[5-9]|[1-9][0-9]|1[0-9]{2}|2[0-3][0-9]|240)$/.test(env.DEFAULT_POLL_MINUTES || "30") ? (env.DEFAULT_POLL_MINUTES || "30") : "30",
    sources: (env.DEFAULT_SOURCES || "x,reddit").split(",").map((source) => source.trim()).filter((source) => ["x", "reddit"].includes(source)).join(",") || "x,reddit",
  };
}

async function hash(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function derivedBrowserPassword(qq, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("uouo-char-browser:" + qq));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

function newCredential() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "uuc_" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function saveState(db, qq, fields) {
  const allowed = ["state", "service_id", "volume_id", "domain", "deployment_id", "last_error"];
  const entries = Object.entries(fields).filter(([key]) => allowed.includes(key));
  if (!entries.length) return;
  const assignments = entries.map(([key]) => `${key} = ?`).join(", ");
  await db.prepare(`UPDATE char_provisioning SET ${assignments}, updated_at = datetime('now') WHERE qq = ?`)
    .bind(...entries.map(([, value]) => value), qq).run();
}

async function readState(db, qq) {
  return db.prepare(
    "SELECT state, service_id, volume_id, domain, deployment_id, updated_at FROM char_provisioning WHERE qq = ? LIMIT 1",
  ).bind(qq).first();
}

function publicState(row, browserUrl) {
  return {
    ok: true,
    state: row?.state || "not_started",
    browser_url: row?.domain ? browserUrl : null,
    deployment_id: row?.deployment_id || null,
  };
}

export async function startTenantProvisioning(qq, env) {
  let cfg;
  try { cfg = config(env); } catch { return json({ ok: false, error: "provisioning_not_configured" }, 503); }
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);

  await env.DB.prepare(
    "INSERT OR IGNORE INTO char_provisioning (qq, state, created_at, updated_at) VALUES (?, 'requested', datetime('now'), datetime('now'))",
  ).bind(qq).run();
  const row = await readState(env.DB, qq);
  if (row?.state === "awaiting_social_login" || row?.state === "ready") {
    const password = await derivedBrowserPassword(qq, env.PROVISIONING_SECRET);
    return json({ ...publicState(row, `https://${row.domain}/vnc.html?autoconnect=true&resize=remote&path=websockify`), browser_username: "char-owner", browser_password: password });
  }
  if (row?.state === "provisioning") return json({ ok: true, state: "provisioning", message: "Provisioning is already running." }, 202);

  const lock = await env.DB.prepare(
    "UPDATE char_provisioning SET state = 'provisioning', last_error = NULL, updated_at = datetime('now') WHERE qq = ? AND (state IN ('requested', 'failed') OR (state = 'provisioning' AND updated_at < datetime('now', '-10 minutes')))",
  ).bind(qq).run();
  if (!lock?.meta?.changes) {
    const current = await readState(env.DB, qq);
    return json({ ok: true, state: current?.state || "provisioning" }, 202);
  }

  let current = await readState(env.DB, qq);
  try {
    const name = "char-" + (await hash(qq)).slice(0, 12);
    if (!current.service_id) {
      const existingService = await findTenantServiceByName(env, { projectId: cfg.projectId, name });
      const service = existingService || await createTenantService(env, {
        projectId: cfg.projectId, name, repo: cfg.repo, branch: cfg.branch, environmentId: cfg.environmentId,
      });
      await saveState(env.DB, qq, { service_id: service.id });
      current = await readState(env.DB, qq);
    }

    if (!current.volume_id) {
      const volume = await createTenantVolume(env, {
        projectId: cfg.projectId, serviceId: current.service_id, environmentId: cfg.environmentId, mountPath: "/data",
      });
      await saveState(env.DB, qq, { volume_id: volume.id });
      current = await readState(env.DB, qq);
    }

    const collectorToken = newCredential();
    const tokenHash = await hash(collectorToken);
    await env.DB.prepare(
      "INSERT INTO collector_credentials (token_hash, qq, created_at) VALUES (?, ?, datetime('now')) ON CONFLICT(qq) DO UPDATE SET token_hash=excluded.token_hash, created_at=excluded.created_at",
    ).bind(tokenHash, qq).run();

    const browserPassword = await derivedBrowserPassword(qq, env.PROVISIONING_SECRET);
    await setTenantServiceVariables(env, {
      projectId: cfg.projectId,
      serviceId: current.service_id,
      environmentId: cfg.environmentId,
      variables: {
        CHAR_CLOUD_URL: cfg.cloudUrl,
        CHAR_COLLECTOR_TOKEN: collectorToken,
        BROWSER_PROFILE: "/data/browser-profile",
        HEADLESS: "false",
        POLL_MINUTES: cfg.pollMinutes,
        SOURCES: cfg.sources,
        VNC_WEB_USER: "char-owner",
        VNC_WEB_PASSWORD: browserPassword,
      },
    });
    await updateTenantService(env, {
      serviceId: current.service_id,
      environmentId: cfg.environmentId,
      input: { rootDirectory: "/char-cloud/agent" },
    });

    let domain = current.domain;
    if (!domain) {
      const existingDomain = await findTenantDomain(env, {
        projectId: cfg.projectId, serviceId: current.service_id, environmentId: cfg.environmentId, targetPort: 8080,
      });
      const created = existingDomain || await createTenantDomain(env, {
        serviceId: current.service_id, environmentId: cfg.environmentId, targetPort: 8080,
      });
      domain = created.domain;
      await saveState(env.DB, qq, { domain });
    }

    const deployment = await deployTenantService(env, {
      serviceId: current.service_id, environmentId: cfg.environmentId,
    });
    await saveState(env.DB, qq, { deployment_id: deployment.deploymentId, state: "awaiting_social_login" });
    const finalRow = await readState(env.DB, qq);
    return json({
      ...publicState(finalRow, `https://${domain}/vnc.html?autoconnect=true&resize=remote&path=websockify`),
      browser_username: "char-owner",
      browser_password: browserPassword,
      message: "Private browser provisioned. Sign in to X/Reddit through this protected browser; no passwords are collected by Uouo.",
    }, 201);
  } catch (error) {
    await saveState(env.DB, qq, { state: "failed", last_error: String(error?.message || "provisioning_failed").slice(0, 500) });
    // Never expose Railway API errors, resource IDs, or secret values to the tenant.
    return json({ ok: false, state: "failed", error: "provisioning_failed", retryable: true }, 502);
  }
}

export async function getTenantProvisioning(qq, env) {
  if (!env.DB) return json({ ok: false, error: "storage_unavailable" }, 503);
  const row = await readState(env.DB, qq);
  if (!row) return json({ ok: true, state: "not_started" });
  let deploymentStatus = null;
  if (row.service_id && env.RAILWAY_API_TOKEN && env.RAILWAY_ENVIRONMENT_ID) {
    try {
      const instance = await getTenantServiceInstance(env, {
        serviceId: row.service_id, environmentId: env.RAILWAY_ENVIRONMENT_ID,
      });
      deploymentStatus = instance.latestDeployment?.status || null;
      if (deploymentStatus === "SUCCESS" && row.state === "awaiting_social_login") {
        await saveState(env.DB, qq, { state: "awaiting_social_login" });
      }
    } catch {
      // Status checks are best-effort; never leak provider errors.
    }
  }
  const browserUrl = row.domain
    ? `https://${row.domain}/vnc.html?autoconnect=true&resize=remote&path=websockify`
    : null;
  return json({ ...publicState(row, browserUrl), deployment_status: deploymentStatus });
}
