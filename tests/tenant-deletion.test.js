import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAccountsFixtureApp } from './helpers/accounts-fixture.js';

const { app, state, cleanup } = createAccountsFixtureApp();
const { default: mongoose } = await import('../src/lib/db.js');
const { default: Tenant } = await import('../src/models/Tenant.js');
const { default: TenantSettings } = await import('../src/models/TenantSettings.js');
const { deleteEmptySuspendedTenant } = await import('../src/services/tenantDeletionService.js');
const models = await Promise.all(['User', 'Event', 'MediaAsset', 'Category', 'Audience', 'EventCharacter', 'ApiToken', 'ShareLink', 'Notification'].map(async (name) => (await import(`../src/models/${name}.js`)).default));
const harishId = '111111111111111111111111';
const temporaryId = '888888888888888888888888';
const session = {};
let tenants, settings, blockers, queries, failDelete, server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((resolve) => server.once('listening', resolve)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((resolve) => server.close(resolve)); cleanup(); });
beforeEach(() => {
  tenants = [{ _id: harishId, slug: 'harish', name: 'חריש', status: 'active' }, { _id: temporaryId, slug: 'release-check-test', name: 'בדיקה', status: 'suspended' }];
  settings = [{ tenantId: harishId, description: 'Keep Harish settings' }, { tenantId: temporaryId }];
  blockers = new Map(); queries = []; failDelete = false; state.audits.length = 0;
});
mongoose.connection.transaction = async (run) => {
  const previousTenants = structuredClone(tenants), previousSettings = structuredClone(settings);
  try { return await run(session); } catch (error) { tenants = previousTenants; settings = previousSettings; throw error; }
};
Tenant.findOne = (query) => ({ session: async (value) => {
  assert.equal(value, session);
  return tenants.find((tenant) => Object.entries(query).every(([key, wanted]) => String(tenant[key]) === String(wanted))) || null;
} });
for (const Model of models) Model.exists = (query) => ({ session: async (value) => {
  assert.equal(value, session); queries.push({ model: Model.modelName, query });
  const id = query.tenantId || query['tenantMemberships.tenantId'];
  return blockers.get(Model.modelName) === String(id) ? { _id: 'reference' } : null;
} });
TenantSettings.deleteOne = async (query, options) => {
  assert.equal(options.session, session);
  const before = settings.length; settings = settings.filter((item) => String(item.tenantId) !== String(query.tenantId));
  return { deletedCount: before - settings.length };
};
Tenant.deleteOne = async (query, options) => {
  assert.equal(options.session, session);
  if (failDelete) return { deletedCount: 0 };
  const before = tenants.length; tenants = tenants.filter((item) => !Object.entries(query).every(([key, wanted]) => String(item[key]) === String(wanted)));
  return { deletedCount: before - tenants.length };
};

test('only the confirmed empty suspended tenant and its settings are deleted', async () => {
  const beforeTenant = structuredClone(tenants[0]), beforeSettings = structuredClone(settings[0]);
  await deleteEmptySuspendedTenant(temporaryId, 'release-check-test');
  assert.deepEqual(tenants, [beforeTenant]); assert.deepEqual(settings, [beforeSettings]);
  assert.equal(queries.length, models.length);
  assert.ok(queries.every(({ query }) => String(query.tenantId || query['tenantMemberships.tenantId']) === temporaryId));
});

test('active Harish, a wrong slug, a foreign ID and malformed IDs are rejected without changes', async () => {
  const original = JSON.stringify({ tenants, settings });
  for (const [id, slug] of [[harishId, 'harish'], [temporaryId, 'harish'], ['999999999999999999999999', 'release-check-test'], ['invalid', 'release-check-test']]) {
    await assert.rejects(deleteEmptySuspendedTenant(id, slug), { code: 'TENANT_DELETE_REFUSED' });
    assert.equal(JSON.stringify({ tenants, settings }), original);
  }
});

test('any existing content or membership blocks deletion, regardless of its status', async () => {
  for (const Model of models) {
    blockers.clear(); blockers.set(Model.modelName, temporaryId);
    await assert.rejects(deleteEmptySuspendedTenant(temporaryId, 'release-check-test'), { code: 'TENANT_DELETE_REFUSED' });
    assert.equal(tenants.length, 2); assert.equal(settings.length, 2);
  }
});

test('references in Harish do not affect deletion of the separate empty tenant', async () => {
  for (const Model of models) blockers.set(Model.modelName, harishId);
  await deleteEmptySuspendedTenant(temporaryId, 'release-check-test');
  assert.equal(tenants[0]._id, harishId); assert.equal(settings[0].tenantId, harishId);
});

test('a failed tenant deletion rolls back settings removal', async () => {
  failDelete = true;
  await assert.rejects(deleteEmptySuspendedTenant(temporaryId, 'release-check-test'), { code: 'TENANT_DELETE_REFUSED' });
  assert.equal(tenants.length, 2); assert.equal(settings.length, 2);
});

test('the web deletion action is super-admin-only and records an audit after success', async () => {
  const post = (role) => fetch(`${base}/platform/tenants/${temporaryId}/delete`, { method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/json', 'X-Test-Permissions': role }, body: JSON.stringify({ confirmSlug: 'release-check-test' }) });
  for (const role of ['manager', 'publisher', 'scopeAll']) assert.equal((await post(role)).status, 403);
  assert.equal(tenants.length, 2);
  assert.equal((await post('superadmin')).status, 302);
  assert.equal(tenants.length, 1);
  assert.equal(state.audits.at(-1).action, 'tenant.deleted');
  assert.equal(String(state.audits.at(-1).entityId), temporaryId);
});
