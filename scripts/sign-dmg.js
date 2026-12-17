const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { notarize } = require('@electron/notarize');

function createDmgHook(env, run = execFileSync, submit = notarize) {
  const required = ['APPLE_CERTIFICATE_IDENTITY', 'APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'];
  const missing = required.filter(name => !env[name]?.trim());
  if (missing.length) throw new Error('官网 DMG 构建缺少配置项 ' + missing.join(', '));

  return async function postMake(_config, results) {
    const images = results.filter(result => result.platform === 'darwin')
      .flatMap(result => result.artifacts).filter(file => file.endsWith('.dmg'));
    if (!images.length) throw new Error('本次构建没有生成 DMG，无法签名和公证。');

    for (const image of images) {
      const appPath = path.resolve(image);
      console.log('正在签名并提交 Apple 公证', appPath);
      run('codesign', ['--timestamp', '--sign', env.APPLE_CERTIFICATE_IDENTITY, appPath], { stdio: 'inherit' });
      // @electron/notarize waits for acceptance and staples the ticket to the image.
      await submit({
        appPath,
        appleId: env.APPLE_ID,
        appleIdPassword: env.APPLE_APP_SPECIFIC_PASSWORD,
        teamId: env.APPLE_TEAM_ID,
      });
      run('codesign', ['--verify', '--strict', appPath], { stdio: 'inherit' });
      run('xcrun', ['stapler', 'validate', appPath], { stdio: 'inherit' });
      console.log('DMG 签名及公证票据验证通过', appPath);
    }
    return results;
  };
}

module.exports = { createDmgHook };
