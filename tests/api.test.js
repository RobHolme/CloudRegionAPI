const assert = require('node:assert/strict');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const net = require('node:net');
const path = require('node:path');
const test = require('node:test');

const root = path.join(__dirname, '..');
const awsRanges = JSON.parse(fs.readFileSync(path.join(root, 'release', 'cloudproviders', 'AWS.json'), 'utf8'));
const awsRange = awsRanges.find((range) => typeof range.Subnet === 'string' && range.Subnet.includes('/'));
let server;
let baseUrl;

async function getFreePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(0, '127.0.0.1', resolve);
  });
  const address = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return address.port;
}

async function waitForServer() {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null) {
      throw new Error(`API process exited with status ${server.exitCode}`);
    }
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error('API did not start within 10 seconds');
}

test.before(async () => {
  assert.ok(awsRange, 'AWS range data should include a CIDR subnet');
  const port = await getFreePort();
  baseUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ['release/index.js'], {
    cwd: root,
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore'
  });
  await waitForServer();
});

test.after(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    await new Promise((resolve) => {
      server.once('exit', resolve);
      server.kill();
    });
  }
});

test('health endpoint returns a healthy status', async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { message: 'healthy' });
});

test('info endpoint reports connection details', async () => {
  const response = await fetch(`${baseUrl}/api/v1/info`);
  assert.equal(response.status, 200);
  const info = await response.json();
  assert.equal(typeof info.BuildDate, 'string');
  assert.equal(info.Protocol, 'http');
  assert.equal(typeof info.ClientIP, 'string');
  assert.equal(typeof info.Headers, 'object');
});

test('root page includes security headers and non-GET methods are blocked', async () => {
  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');

  const blocked = await fetch(`${baseUrl}/health`, { method: 'POST' });
  assert.equal(blocked.status, 405);
  assert.match((await blocked.json()).message, /not allowed/i);
});

test('subnet endpoint returns provider data and rejects unknown providers', async () => {
  const response = await fetch(`${baseUrl}/api/v1/subnets/aws`);
  assert.equal(response.status, 200);
  const subnets = await response.json();
  assert.ok(Array.isArray(subnets));
  assert.ok(subnets.length > 0);

  const notFound = await fetch(`${baseUrl}/api/v1/subnets/unsupported`);
  assert.equal(notFound.status, 404);
  assert.match((await notFound.json()).message, /not found/i);
});

test('hostname endpoint resolves an address found in bundled provider data', async () => {
  const address = awsRange.Subnet.split('/')[0];
  const response = await fetch(`${baseUrl}/api/v1/hostname/${address}`);
  assert.equal(response.status, 200);
  const results = await response.json();
  assert.ok(results.some((result) => result.Subnet === awsRange.Subnet && result.CloudProvider === 'AWS'));
});

test('hostname endpoint rejects reserved addresses', async () => {
  const response = await fetch(`${baseUrl}/api/v1/hostname/10.0.0.1`);
  assert.equal(response.status, 404);
  assert.match((await response.json()).message, /reserved address/i);
});
