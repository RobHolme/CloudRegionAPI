const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const {
  TestIPv4Address,
  TestIPv4Subnet,
  TestIpInSubnet,
  TestPrivateAddress
} = require('../release/util/ip-utils.js');
const { SearchAllCloudProviders } = require('../release/util/cloudprovider-utils.js');

test('validates IPv4 addresses and rejects malformed octets or separators', () => {
  assert.equal(TestIPv4Address('192.0.2.1'), true);
  assert.equal(TestIPv4Address('255.255.255.255'), true);
  assert.equal(TestIPv4Address('256.0.2.1'), false);
  assert.equal(TestIPv4Address('192x0x2x1'), false);
  assert.equal(TestIPv4Address('192.0.2'), false);
});

test('validates IPv4 CIDR prefixes from /0 through /32', () => {
  assert.equal(TestIPv4Subnet('0.0.0.0/0'), true);
  assert.equal(TestIPv4Subnet('192.0.2.0/24'), true);
  assert.equal(TestIPv4Subnet('192.0.2.1/32'), true);
  assert.equal(TestIPv4Subnet('192.0.2.1/33'), false);
  assert.equal(TestIPv4Subnet('192x0x2x1/24'), false);
});

test('matches subnet boundaries and identifies reserved address ranges', () => {
  assert.equal(TestIpInSubnet('192.0.2.255', '192.0.2.0/24'), true);
  assert.equal(TestIpInSubnet('192.0.3.0', '192.0.2.0/24'), false);
  assert.equal(TestPrivateAddress('10.255.0.1'), true);
  assert.equal(TestPrivateAddress('172.15.255.255'), false);
  assert.equal(TestPrivateAddress('8.8.8.8'), false);
});

test('searches the bundled cloud provider ranges for an address', () => {
  const awsPath = path.join(__dirname, '..', 'release', 'cloudproviders', 'AWS.json');
  const awsRanges = JSON.parse(fs.readFileSync(awsPath, 'utf8'));
  const awsRange = awsRanges.find((range) => typeof range.Subnet === 'string' && range.Subnet.includes('/'));
  assert.ok(awsRange, 'AWS range data should include a CIDR subnet');

  const address = awsRange.Subnet.split('/')[0];
  const results = SearchAllCloudProviders(address);
  assert.ok(results.some((result) => result.Subnet === awsRange.Subnet && result.CloudProvider === 'AWS'));
});
