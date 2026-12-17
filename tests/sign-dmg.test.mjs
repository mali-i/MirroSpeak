import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createDmgHook } from '../scripts/sign-dmg.js';

const env = {
  APPLE_CERTIFICATE_IDENTITY: 'Developer ID Application: Example',
  APPLE_ID: 'test@example.org',
  APPLE_APP_SPECIFIC_PASSWORD: 'mock-password',
  APPLE_TEAM_ID: 'EXAMPLE',
};
const outputs = [
  { platform: 'darwin', artifacts: ['out/example arm64.dmg', 'out/example.zip'] },
  { platform: 'mas', artifacts: ['out/example.pkg'] },
  { platform: 'darwin', artifacts: ['out/example x64.dmg'] },
];

test('sign and notarize only the current Darwin images, then verify both signatures and tickets', async () => {
  const calls = [];
  const hook = createDmgHook(env, (cmd, args) => calls.push([cmd, ...args]), async opts => {
    assert.equal(opts.appleId, env.APPLE_ID);
    assert.equal(opts.appleIdPassword, env.APPLE_APP_SPECIFIC_PASSWORD);
    assert.equal(opts.teamId, env.APPLE_TEAM_ID);
    calls.push(['notarize', opts.appPath]);
  });
  assert.equal(await hook({}, outputs), outputs);
  assert.deepEqual(calls, ['arm64', 'x64'].flatMap(arch => {
    const file = path.resolve('out/example ' + arch + '.dmg');
    return [
      ['codesign', '--timestamp', '--sign', env.APPLE_CERTIFICATE_IDENTITY, file],
      ['notarize', file],
      ['codesign', '--verify', '--strict', file],
      ['xcrun', 'stapler', 'validate', file],
    ];
  }));
});

test('reject incomplete credentials or missing images', async () => {
  assert.throws(() => createDmgHook({ ...env, APPLE_TEAM_ID: ' ' }), /APPLE_TEAM_ID/);
  await assert.rejects(createDmgHook(env, assert.fail, assert.fail)({}, []), /没有生成 DMG/);
});

test('abort immediately on signing, notarization or verification failure', async () => {
  for (const failAt of [1, 2, 3, 4]) {
    let calls = 0;
    const step = () => { if (++calls === failAt) throw new Error('failed'); };
    const hook = createDmgHook(env, step, async () => step());
    await assert.rejects(hook({}, outputs), /failed/);
    assert.equal(calls, failAt);
  }
});
