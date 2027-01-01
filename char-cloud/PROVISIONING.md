# Per-account browser provisioning

## Status

**Partially implemented — adapter only.** `provisioner/railway.js` now contains a tested, server-side Railway GraphQL adapter for creating a service, attaching a volume, applying service-scoped variables, and updating service settings. It is not yet an authenticated tenant control plane: browser service orchestration, idempotency persistence, secure social-login onboarding, health verification, and automatic teardown are not live. The adapter is deliberately not exposed through the public PWA. Do not advertise the current release as automatic multi-user provisioning.

## Required topology

Provision one isolated Railway service and one persistent volume for each Uouo account. A service must have exactly one tenant owner.

- One service/container per tenant.
- One volume mounted at `/data` per tenant; never attach a volume to two tenants.
- One Chromium profile in that volume.
- One unique noVNC Basic Auth credential pair per tenant.
- One `CHAR_COLLECTOR_TOKEN` issued by the Worker for that tenant.
- One independent X/Reddit login session, entered by the tenant through the protected browser UI.
- No shared QQ, collector token, browser profile, cookies, VNC password, or AI context.

The existing `char-browser-agent` is a development instance and must not be adopted as a shared production worker.

## Control-plane responsibilities

A future provisioner must run as a separate trusted control plane. It must not run inside the public PWA and must not accept a tenant ID/QQ as proof of identity.

1. Verify the caller's current Uouo session with the same server-side identity check used by the inbox.
2. Resolve the tenant identity from that verified session only.
3. Acquire an idempotency lock for that tenant. Concurrent onboarding requests must not create duplicate services or volumes.
4. Create a dedicated Railway service from the approved agent source and pin it to a reviewed commit/image.
5. Create and attach a dedicated persistent volume at `/data`.
6. Generate unique high-entropy VNC credentials and obtain a collector credential through the Worker’s authenticated server-side issuance flow. Never log plaintext secrets.
7. Set only that tenant's service variables: `CHAR_CLOUD_URL`, `CHAR_COLLECTOR_TOKEN`, `BROWSER_PROFILE=/data/browser-profile`, `HEADLESS=false`, and its VNC credentials. Do not set tenant credentials as environment-wide shared variables.
8. Deploy, wait for health, and verify the browser endpoint is protected by Basic Auth before returning its URL to that tenant.
9. Persist the service/volume identifiers and lifecycle state against the verified tenant. Return only that tenant's own browser URL and setup instructions.
10. Let the tenant sign in to X/Reddit inside their private browser. The provisioner must never request or handle social passwords or cookies.

## Lifecycle and failure handling

Use explicit states: `requested`, `provisioning`, `awaiting_social_login`, `ready`, `suspended`, `deprovisioning`, and `failed`.

- Every operation must be idempotent and scoped to the verified tenant.
- A retry must resume or reconcile existing resources, not create duplicates.
- If service creation succeeds but volume attachment or variable setup fails, retain a recoverable state and clean up only resources created by that same request.
- Never delete a tenant's volume as an automatic rollback unless the user explicitly requests account deletion and confirms data loss.
- Credential rotation must update only the matching service. Revoke the old Worker credential if the update fails.
- Suspension stops collection but preserves the tenant's volume and browser session.
- Deprovisioning revokes the collector credential first, then removes the service. Volume deletion is a separate, explicitly confirmed destructive action.
- Add per-tenant quotas, workspace capacity checks, request throttling, audit events, and operational cost visibility before public launch.

## Railway API credentials

The provisioner needs a dedicated Railway workspace token with the narrowest available scope. It must be stored only as a server-side secret in the control plane, never in Git, the PWA, a browser agent, D1, logs, or chat. Prefer a separate Railway project/workspace for production tenants rather than mixing tenant resources with the development browser.

The Railway public API is GraphQL at `https://backboard.railway.com/graphql/v2`. The adapter uses documented `serviceCreate`, `volumeCreate`, `variableCollectionUpsert`, and `serviceInstanceUpdate` operations. It checks GraphQL errors even when HTTP returns 200, scopes variable writes to one service, uses `skipDeploys: true`, and never sets `replace: true`. The repository contains the API adapter but not yet the authenticated orchestration controller or a Railway API token. Do not substitute a global QQ or shared browser service for this missing control plane.

## Minimum acceptance tests

- Two verified Uouo accounts produce different service IDs, volume IDs, collector tokens, and browser credentials.
- Repeating onboarding for one account returns/reconciles its existing resources.
- A tenant cannot read, rotate, suspend, or delete another tenant's service.
- Collector token for tenant A can only write to tenant A's inbox.
- A failed partial provisioning run can be retried without duplicate resources or cross-tenant cleanup.
- Suspension preserves profile data; explicit deprovisioning revokes ingestion before service removal.
- No secret values appear in API responses except the one-time collector token shown to its authenticated owner, or in logs.

## Current user-facing boundary

Until the control plane and these tests exist, the UI must describe credential generation as a preparation step only. Manual one-service-per-account deployment is not an automatic onboarding flow.


## Adapter implementation boundary

`provisioner/railway.js` is a low-level server-side adapter only. It accepts explicit project, environment, service, repository, and branch identifiers from its caller; it does not decide tenant identity, expose an HTTP route, or persist tenant ownership. Its functions must only be called by a future trusted control plane after identity verification and tenant-to-resource ownership checks. Tests use a mocked GraphQL endpoint and do not create real Railway resources.

Official API references:

- [Railway Public API](https://docs.railway.com/integrations/api)
- [Manage Services](https://docs.railway.com/integrations/api/manage-services)
- [Manage Volumes](https://docs.railway.com/integrations/api/manage-volumes)
- [Manage Variables](https://docs.railway.com/integrations/api/manage-variables)
