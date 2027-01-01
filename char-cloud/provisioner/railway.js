const API_URL = "https://backboard.railway.com/graphql/v2";

function requiredString(value, name) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${name} is required`);
  }
  return value.trim();
}

export async function railwayGraphql(env, query, variables = {}, fetchImpl = fetch) {
  const token = requiredString(env?.RAILWAY_API_TOKEN, "RAILWAY_API_TOKEN");
  if (typeof query !== "string" || !query.trim()) throw new TypeError("query is required");

  const response = await fetchImpl(API_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(15000),
  });

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Railway API returned non-JSON (HTTP ${response.status})`);
  }

  // Railway can return HTTP 200 with GraphQL errors, including authorization failures.
  if (!response.ok || (Array.isArray(payload?.errors) && payload.errors.length)) {
    const messages = (payload?.errors || [])
      .map((item) => String(item?.message || "GraphQL error").slice(0, 240))
      .join("; ");
    throw new Error(`Railway API request failed (HTTP ${response.status})${messages ? `: ${messages}` : ""}`);
  }
  if (!payload || !Object.prototype.hasOwnProperty.call(payload, "data")) {
    throw new Error("Railway API response did not contain data");
  }
  return payload.data;
}

export async function createTenantService(env, { projectId, name, repo, branch, environmentId }, fetchImpl = fetch) {
  const input = {
    projectId: requiredString(projectId, "projectId"),
    name: requiredString(name, "name"),
    source: { repo: requiredString(repo, "repo") },
    branch: requiredString(branch, "branch"),
    environmentId: requiredString(environmentId, "environmentId"),
  };
  const data = await railwayGraphql(
    env,
    "mutation CreateTenantService($input: ServiceCreateInput!) { serviceCreate(input: $input) { id } }",
    { input },
    fetchImpl,
  );
  const id = data?.serviceCreate?.id;
  if (!id) throw new Error("Railway did not return a service ID");
  return { id };
}

export async function createTenantVolume(env, { projectId, serviceId, environmentId, mountPath = "/data", region }, fetchImpl = fetch) {
  const input = {
    projectId: requiredString(projectId, "projectId"),
    serviceId: requiredString(serviceId, "serviceId"),
    environmentId: requiredString(environmentId, "environmentId"),
    mountPath: requiredString(mountPath, "mountPath"),
  };
  if (region) input.region = requiredString(region, "region");
  const data = await railwayGraphql(
    env,
    "mutation CreateTenantVolume($input: VolumeCreateInput!) { volumeCreate(input: $input) { id name } }",
    { input },
    fetchImpl,
  );
  const volume = data?.volumeCreate;
  if (!volume?.id) throw new Error("Railway did not return a volume ID");
  return { id: volume.id, name: volume.name || null };
}

export async function setTenantServiceVariables(env, { projectId, serviceId, environmentId, variables }, fetchImpl = fetch) {
  const input = {
    projectId: requiredString(projectId, "projectId"),
    serviceId: requiredString(serviceId, "serviceId"),
    environmentId: requiredString(environmentId, "environmentId"),
    variables,
    skipDeploys: true,
  };
  if (!variables || typeof variables !== "object" || Array.isArray(variables) ||
      Object.keys(variables).length === 0 ||
      Object.entries(variables).some(([key, value]) => !/^[A-Z][A-Z0-9_]{0,127}$/.test(key) || typeof value !== "string")) {
    throw new TypeError("variables must be a non-empty object of string values with valid environment variable names");
  }
  // Never use replace:true: it would delete variables managed elsewhere on this service.
  const data = await railwayGraphql(
    env,
    "mutation SetTenantVariables($input: VariableCollectionUpsertInput!) { variableCollectionUpsert(input: $input) }",
    { input },
    fetchImpl,
  );
  if (data?.variableCollectionUpsert === false) throw new Error("Railway rejected the service variable update");
  return { updated: Object.keys(variables).length };
}

export async function updateTenantService(env, { serviceId, environmentId, input }, fetchImpl = fetch) {
  const data = await railwayGraphql(
    env,
    "mutation UpdateTenantService($serviceId: String!, $environmentId: String!, $input: ServiceInstanceUpdateInput!) { serviceInstanceUpdate(serviceId: $serviceId, environmentId: $environmentId, input: $input) }",
    {
      serviceId: requiredString(serviceId, "serviceId"),
      environmentId: requiredString(environmentId, "environmentId"),
      input,
    },
    fetchImpl,
  );
  if (data?.serviceInstanceUpdate === false) throw new Error("Railway rejected the service configuration update");
  return { updated: true };
}

export async function createTenantDomain(env, { serviceId, environmentId, targetPort = 8080 }, fetchImpl = fetch) {
  const input = {
    serviceId: requiredString(serviceId, "serviceId"),
    environmentId: requiredString(environmentId, "environmentId"),
    targetPort,
  };
  if (!Number.isInteger(targetPort) || targetPort < 1 || targetPort > 65535) {
    throw new TypeError("targetPort must be a valid TCP port");
  }
  const data = await railwayGraphql(
    env,
    "mutation CreateTenantDomain($input: ServiceDomainCreateInput!) { serviceDomainCreate(input: $input) { id domain } }",
    { input },
    fetchImpl,
  );
  const domain = data?.serviceDomainCreate;
  if (!domain?.id || !domain?.domain) throw new Error("Railway did not return a service domain");
  return { id: domain.id, domain: domain.domain };
}

export async function deployTenantService(env, { serviceId, environmentId }, fetchImpl = fetch) {
  const data = await railwayGraphql(
    env,
    "mutation DeployTenantService($serviceId: String!, $environmentId: String!) { serviceInstanceDeployV2(serviceId: $serviceId, environmentId: $environmentId) }",
    { serviceId: requiredString(serviceId, "serviceId"), environmentId: requiredString(environmentId, "environmentId") },
    fetchImpl,
  );
  const deploymentId = data?.serviceInstanceDeployV2;
  if (!deploymentId) throw new Error("Railway did not return a deployment ID");
  return { deploymentId };
}

export async function getTenantServiceInstance(env, { serviceId, environmentId }, fetchImpl = fetch) {
  const data = await railwayGraphql(
    env,
    "query TenantServiceInstance($serviceId: String!, $environmentId: String!) { serviceInstance(serviceId: $serviceId, environmentId: $environmentId) { id serviceName rootDirectory healthcheckPath latestDeployment { id status } } }",
    { serviceId: requiredString(serviceId, "serviceId"), environmentId: requiredString(environmentId, "environmentId") },
    fetchImpl,
  );
  const instance = data?.serviceInstance;
  if (!instance) throw new Error("Railway service instance was not found");
  return instance;
}


export async function findTenantServiceByName(env, { projectId, name }, fetchImpl = fetch) {
  const data = await railwayGraphql(
    env,
    "query FindTenantService($id: String!) { project(id: $id) { services { edges { node { id name } } } } }",
    { id: requiredString(projectId, "projectId") },
    fetchImpl,
  );
  const nodes = data?.project?.services?.edges?.map((edge) => edge?.node).filter(Boolean) || [];
  const matches = nodes.filter((service) => service.name === requiredString(name, "name"));
  if (matches.length > 1) throw new Error("Multiple Railway services match the tenant's deterministic service name");
  return matches[0] ? { id: matches[0].id, name: matches[0].name } : null;
}


export async function findTenantDomain(env, { projectId, serviceId, environmentId, targetPort = 8080 }, fetchImpl = fetch) {
  const data = await railwayGraphql(
    env,
    "query FindTenantDomains($projectId: String!, $environmentId: String!, $serviceId: String!) { domains(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId) { serviceDomains { id domain targetPort } } }",
    {
      projectId: requiredString(projectId, "projectId"),
      environmentId: requiredString(environmentId, "environmentId"),
      serviceId: requiredString(serviceId, "serviceId"),
    },
    fetchImpl,
  );
  const matches = (data?.domains?.serviceDomains || []).filter((domain) => domain.targetPort === targetPort);
  if (matches.length > 1) throw new Error("Multiple Railway domains match this tenant browser port");
  return matches[0] ? { id: matches[0].id, domain: matches[0].domain } : null;
}
