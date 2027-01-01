import test from "node:test";
import assert from "node:assert/strict";
import {
  railwayGraphql,
  createTenantService,
  createTenantVolume,
  setTenantServiceVariables,
} from "./railway.js";

const env = { RAILWAY_API_TOKEN: "test-token" };

function fakeFetch(payload, status = 200) {
  return async (url, init) => {
    assert.equal(url, "https://backboard.railway.com/graphql/v2");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.authorization, "Bearer test-token");
    return new Response(JSON.stringify(payload), { status });
  };
}

test("GraphQL helper returns data and sends variables separately", async () => {
  let sent;
  const result = await railwayGraphql(env, "query { me { id } }", { sample: "value" }, async (_url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ data: { me: { id: "u1" } } }));
  });
  assert.deepEqual(result, { me: { id: "u1" } });
  assert.deepEqual(sent.variables, { sample: "value" });
});

test("GraphQL helper fails closed on HTTP 200 GraphQL errors", async () => {
  await assert.rejects(
    railwayGraphql(env, "query { me { id } }", {}, fakeFetch({ errors: [{ message: "Not Authorized" }], data: null })),
    /Not Authorized/,
  );
});

test("GraphQL helper requires a server-side token", async () => {
  await assert.rejects(railwayGraphql({}, "query { me { id } }"), /RAILWAY_API_TOKEN is required/);
});

test("service creation is scoped to a repo, branch, project and environment", async () => {
  let sent;
  const result = await createTenantService(env, {
    projectId: "p1", name: "char-tenant-123", repo: "Ariiis7/uophone_u",
    branch: "char-cloud-multitenant", environmentId: "e1",
  }, async (_url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ data: { serviceCreate: { id: "s1" } } }));
  });
  assert.deepEqual(result, { id: "s1" });
  assert.deepEqual(sent.variables.input, {
    projectId: "p1", name: "char-tenant-123",
    source: { repo: "Ariiis7/uophone_u" },
    branch: "char-cloud-multitenant", environmentId: "e1",
  });
});

test("volume creation attaches only to the supplied tenant service", async () => {
  let sent;
  const result = await createTenantVolume(env, {
    projectId: "p1", serviceId: "s1", environmentId: "e1", mountPath: "/data",
  }, async (_url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ data: { volumeCreate: { id: "v1", name: "tenant-volume" } } }));
  });
  assert.deepEqual(result, { id: "v1", name: "tenant-volume" });
  assert.equal(sent.variables.input.serviceId, "s1");
  assert.equal(sent.variables.input.mountPath, "/data");
});

test("service variables are service-scoped, skip immediate deploy, and never replace unrelated values", async () => {
  let sent;
  const result = await setTenantServiceVariables(env, {
    projectId: "p1", serviceId: "s1", environmentId: "e1",
    variables: { CHAR_COLLECTOR_TOKEN: "secret", BROWSER_PROFILE: "/data/profile" },
  }, async (_url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ data: { variableCollectionUpsert: true } }));
  });
  assert.deepEqual(result, { updated: 2 });
  assert.equal(sent.variables.input.serviceId, "s1");
  assert.equal(sent.variables.input.skipDeploys, true);
  assert.equal("replace" in sent.variables.input, false);
});

test("service variable validation rejects malformed names and values", async () => {
  await assert.rejects(setTenantServiceVariables(env, {
    projectId: "p1", serviceId: "s1", environmentId: "e1",
    variables: { "bad-name": "x" },
  }), /valid environment variable names/);
});
