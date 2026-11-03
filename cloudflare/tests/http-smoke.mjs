/**
 * Black-box Relay HTTP contract tests, using disposable mock devices only.
 * Run: BASE_URL=http://127.0.0.1:8791 RELAY_TEST_OWNER_TOKEN=<fixture> node --test tests/http-smoke.mjs
 * Never use an existing owner token or production hub. Remote targets additionally
 * require RELAY_TEST_ALLOW_REMOTE=1. No PC agent, shell, model or capture is started.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = new URL(process.env.BASE_URL || 'http://127.0.0.1:8791');
const token = process.env.RELAY_TEST_OWNER_TOKEN;
assert.ok(token, 'Set RELAY_TEST_OWNER_TOKEN to the disposable hub fixture token.');
assert.ok(['http:', 'https:'].includes(base.protocol), 'Use an HTTP(S) fixture origin.');
assert.ok(!base.username && !base.password && !base.search && !base.hash && base.pathname === '/', 'BASE_URL must be an origin without credentials.');
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) || process.env.RELAY_TEST_ALLOW_REMOTE === '1', 'Remote fixture requires RELAY_TEST_ALLOW_REMOTE=1; never target production.');
const fixture = `relay-smoke-${randomUUID()}`;
const root = `D:\\RelaySmoke\\${fixture}`;
let cookie = '';

async function call(path, { body, owner = false, agent, headers = {}, method = body === undefined ? 'GET' : 'POST', requestHeader = true, expected = 200 } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders['Content-Type'] ??= 'application/json';
  if (owner) requestHeaders.Cookie = cookie;
  if (agent) requestHeaders.Authorization = `Bearer ${agent.token}`;
  if (method === 'POST' && requestHeader) requestHeaders['X-Relay-Request'] = '1';
  const response = await fetch(new URL(path, base), {
    method, headers: requestHeaders, body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, expected, `${method} ${path} returned unexpected status`);
  assert.match(response.headers.get('cache-control') || '', /no-store/i, `${path} must not be cached`);
  const data = await response.json();
  return { data, response };
}
async function owner(path, body, options = {}) { return call(path, { owner: true, body, ...options }); }
async function agentPost(device, path, body = {}, expected = 200) { return call(`/api/agent/${path}`, { agent: device, body, expected }); }
async function pair(name) {
  const { data: code } = await owner('/api/pair-code', {});
  assert.equal(code.expires_in, 600);
  const { data: credentials } = await call('/api/pair', { body: { code: code.code, name, platform: 'MockWindows' } });
  assert.match(credentials.id, /^[a-f0-9]{24}$/);
  assert.equal(typeof credentials.token, 'string');
  assert.ok(credentials.token.length >= 40);
  await call('/api/pair', { body: { code: code.code, name, platform: 'MockWindows' }, expected: 401 });
  return credentials;
}

await test('Relay HTTP compatibility and security using mock agents', { timeout: 120000 }, async (t) => {
  let device, otherDevice, project;
  const createdTasks = new Set();
  t.after(async () => {
    // Cleanup stays scoped to identities created by this test, even after a failed assertion.
    for (const id of createdTasks) {
      try {
        await owner(`/api/tasks/${id}/cancel`, {});
        const task = (await owner('/api/state')).data.tasks.find((value) => value.id === id);
        if (task?.status === 'running' && device && task.device_id === device.id) {
          await agentPost(device, 'progress', { id, lease: task.lease, done: true, exit_code: -1, output: 'Fixture cleanup' });
        }
      } catch {}
    }
    for (const identity of [device?.id, otherDevice?.id].filter(Boolean)) {
      try { await owner(`/api/devices/${identity}/revoke`, {}); } catch {}
    }
    if (cookie) { try { await owner('/api/logout', {}); } catch {} }
  });

  await t.test('health is public; API, origin and request-header checks fail closed', async () => {
    assert.equal((await call('/health')).data.ok, true);
    await call('/api/state', { expected: 401 });
    await call('/api/pair-code', { body: {}, expected: 401 });
    await call('/api/agent/claim', { body: {}, expected: 401 });
    await call('/api/login', { body: { token }, requestHeader: false, expected: 403 });
    await call('/api/login', { body: { token }, headers: { Origin: 'https://untrusted.invalid' }, expected: 403 });
    await call('/api/login', { body: { token: 'deliberately-invalid-fixture-token' }, expected: 401 });
    const login = await call('/api/login', { body: { token } });
    const setCookie = login.response.headers.get('set-cookie') || '';
    assert.match(setCookie, /^relay_session=[^;]+/);
    assert.match(setCookie, /;\s*HttpOnly(?:;|$)/i);
    assert.match(setCookie, /;\s*SameSite=Strict(?:;|$)/i);
    assert.match(setCookie, /;\s*Path=\/(?:;|$)/i);
    assert.match(setCookie, /;\s*Max-Age=43200(?:;|$)/i);
    if (base.protocol === 'https:') assert.match(setCookie, /;\s*Secure(?:;|$)/i);
    cookie = setCookie.split(';')[0];
    await owner('/api/pair-code', {}, { requestHeader: false, expected: 403 });
    await owner('/api/state', undefined, { headers: { Origin: 'https://untrusted.invalid' }, expected: 403 });
  });

  await t.test('single-use pairing and heartbeat preserve discovered project and capabilities', async () => {
    device = await pair(fixture);
    otherDevice = await pair(`${fixture}-other`);
    await agentPost(device, 'heartbeat', {
      roots: [root], shell_enabled: true,
      coding_tools: { codex: true, claude: true, gemini: true },
      projects: [{ path: root, name: fixture, branch: 'fixture', changed: 2 }],
      native_desktop: { enabled: true, supported: true, video_supported: false, error: '' },
    });
    const state = (await owner('/api/state')).data;
    const row = state.devices.find((value) => value.id === device.id);
    assert.ok(row, 'New mock device is present');
    assert.equal(row.online, true);
    assert.equal(row.shell_enabled, true);
    assert.deepEqual(row.roots, [root]);
    assert.deepEqual(row.coding_tools, { codex: true, claude: true });
    assert.equal(row.remote.enabled, true);
    assert.equal(row.remote.supported, true);
    assert.equal(row.remote.video_supported, false);
    for (const secret of ['token', 'token_hash', 'desktop_config', 'desktop_report', 'remote_report']) assert.equal(secret in row, false, `Snapshot must omit ${secret}`);
    project = state.projects.find((value) => value.device_id === device.id && value.path === root);
    assert.ok(project, 'Heartbeat discovers mock project');
    assert.equal(project.name, fixture);
    assert.equal(project.branch, 'fixture');
    assert.equal(project.changed, 2);
  });

  await t.test('Codex and Claude list requests autoqueue, lease once, and return results', async () => {
    for (const provider of ['codex', 'claude']) {
      const task = (await owner('/api/tasks', { kind: 'coding', provider, operation: 'list', project_id: project.id }, { expected: 201 })).data;
      createdTasks.add(task.id);
      assert.equal(task.status, 'queued');
      assert.equal(task.payload.cwd, root);
      const claimed = (await agentPost(device, 'claim')).data.task;
      assert.equal(claimed.id, task.id);
      assert.equal(claimed.status, 'running');
      assert.match(claimed.lease, /^[a-f0-9]{24}$/);
      const again = (await agentPost(device, 'claim')).data;
      assert.equal(again.task, null);
      assert.deepEqual(again.active, { id: task.id, lease: claimed.lease });
      await agentPost(otherDevice, 'progress', { id: task.id, lease: claimed.lease }, 403);
      await agentPost(device, 'progress', { id: task.id, lease: 'wrong' }, 409);
      await agentPost(device, 'progress', { id: task.id, lease: claimed.lease, output: 'Mock session inventory', coding_result: { sessions: [] }, done: true, exit_code: 0 });
      const completed = (await owner('/api/state')).data.tasks.find((value) => value.id === task.id);
      assert.equal(completed.status, 'succeeded');
      assert.deepEqual(completed.coding_result, { sessions: [] });
      createdTasks.delete(task.id);
    }
    await owner('/api/tasks', { kind: 'coding', provider: 'gemini', operation: 'list', project_id: project.id }, { expected: 400 });
    await owner('/api/tasks', { kind: 'coding', provider: 'codex', operation: 'read', session_id: '../../secret', project_id: project.id }, { expected: 400 });
  });

  await t.test('coding runs require approval; tool answers are current and single-use; cancellation reaches agent', async () => {
    const task = (await owner('/api/tasks', { kind: 'coding', provider: 'codex', operation: 'run', prompt: 'Fixture only; no real execution', project_id: project.id }, { expected: 201 })).data;
    createdTasks.add(task.id);
    assert.equal(task.status, 'pending');
    assert.equal((await agentPost(device, 'claim')).data.task, null);
    await owner(`/api/tasks/${task.id}/approve`, {});
    await owner(`/api/tasks/${task.id}/approve`, {}, { expected: 409 });
    const claimed = (await agentPost(device, 'claim')).data.task;
    assert.equal(claimed.id, task.id);
    const approval = { id: 'fixture-tool-approval', method: 'item/fileChange/requestApproval', details: { path: 'fixture.txt' } };
    const progress = { id: task.id, lease: claimed.lease, output: 'Waiting for fixture decision', coding_approval: approval };
    await agentPost(device, 'progress', progress);
    await owner(`/api/devices/${device.id}/revoke`, {}, { expected: 409 });
    await owner(`/api/tasks/${task.id}/answer`, { request_id: 'stale', decision: 'accept' }, { expected: 409 });
    await owner(`/api/tasks/${task.id}/answer`, { request_id: approval.id, decision: 'acceptForSession' }, { expected: 400 });
    await owner(`/api/tasks/${task.id}/answer`, { request_id: approval.id, decision: 'decline' });
    await owner(`/api/tasks/${task.id}/answer`, { request_id: approval.id, decision: 'accept' }, { expected: 409 });
    for (let i = 0; i < 2; i++) assert.deepEqual((await agentPost(device, 'progress', progress)).data.coding_answer, { request_id: approval.id, decision: 'decline' });
    await owner(`/api/tasks/${task.id}/cancel`, {});
    await owner(`/api/tasks/${task.id}/answer`, { request_id: approval.id, decision: 'accept' }, { expected: 409 });
    assert.equal((await agentPost(device, 'progress', progress)).data.cancel, true);
    await agentPost(device, 'progress', { id: task.id, lease: claimed.lease, output: 'Fixture stopped', done: true, exit_code: -1 });
    const stopped = (await owner('/api/state')).data.tasks.find((value) => value.id === task.id);
    assert.equal(stopped.status, 'cancelled');
    assert.equal(stopped.exit_code, -1);
    assert.equal('coding_approval' in stopped, false);
    assert.equal('coding_answer' in stopped, false);
    createdTasks.delete(task.id);
  });

  await t.test('remote sessions are owner-bound and revocation denies agent and remote access', async () => {
    // Refresh the mock desktop report in case earlier checks took more than 20 seconds.
    await agentPost(device, 'heartbeat', { roots: [root], shell_enabled: true, coding_tools: { codex: true, claude: true }, projects: [{ path: root, name: fixture }], native_desktop: { enabled: true, supported: true, video_supported: false } });
    const session = (await owner('/api/remote/start', { device_id: device.id }, { expected: 201 })).data;
    assert.match(session.id, /^[a-f0-9]{48}$/);
    assert.equal((await owner(`/api/remote/${session.id}/poll`, {})).data.status, 'active');
    await owner(`/api/remote/${session.id}/input`, { event: { type: 'key', key: 'Enter', modifiers: [] } }, { expected: 409 });
    const second = await call('/api/login', { body: { token } });
    const secondCookie = second.response.headers.get('set-cookie').split(';')[0];
    await call(`/api/remote/${session.id}/poll`, { body: {}, headers: { Cookie: secondCookie }, expected: 404 });
    await call('/api/logout', { body: {}, headers: { Cookie: secondCookie } });
    await owner(`/api/devices/${device.id}/revoke`, {});
    await agentPost(device, 'heartbeat', {}, 401);
    await agentPost(device, 'claim', {}, 401);
    await agentPost(device, 'remote-poll', {}, 401);
    await owner(`/api/remote/${session.id}/poll`, {}, { expected: 404 });
    await owner('/api/remote/start', { device_id: device.id }, { expected: 409 });
    const state = (await owner('/api/state')).data;
    assert.equal(state.devices.some((value) => value.id === device.id), false);
    assert.equal(state.projects.some((value) => value.device_id === device.id), false);
    await owner(`/api/devices/${otherDevice.id}/revoke`, {});
    device = null; otherDevice = null;
  });

  await t.test('logout revokes the owner session', async () => {
    await owner('/api/logout', {});
    await owner('/api/state', undefined, { expected: 401 });
    cookie = '';
  });
});
