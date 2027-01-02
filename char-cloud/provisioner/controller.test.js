import test from "node:test";
import assert from "node:assert/strict";
import { startTenantProvisioning, getTenantProvisioning } from "./controller.js";

test("provisioning refuses to run until server-side Railway settings exist", async () => {
  const response = await startTenantProvisioning("123456", {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, error: "provisioning_not_configured" });
});

test("provisioning status fails closed without D1", async () => {
  const response = await getTenantProvisioning("123456", {});
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { ok: false, error: "storage_unavailable" });
});
