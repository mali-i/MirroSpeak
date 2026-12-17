const { execFileSync } = require('node:child_process');
const { mkdirSync } = require('node:fs');
const path = require('node:path');

function buildAudioExtractor(directory, arch) {
  const target = { arm64: 'arm64', x64: 'x86_64' }[arch];
  if (!target) throw new Error('Unsupported macOS architecture: ' + arch);
  mkdirSync(directory, { recursive: true });
  execFileSync('xcrun', ['swiftc', '-O', '-target', target + '-apple-macos12.0',
    path.resolve(__dirname, '../native/AudioExtractor.swift'),
    '-o', path.join(directory, 'MirroAudioExtractor')], { stdio: 'inherit' });
}

module.exports = {
  preStart: async () => {
    if (process.platform === 'darwin') buildAudioExtractor(path.resolve(__dirname, '../native/.build'), process.arch);
  },
  packageAfterCopy: async (_config, appDir, _version, platform, arch) => {
    if (platform === 'darwin' || platform === 'mas') {
      // Contents/MacOS is outside app.asar and covered by the existing nested-code signing pass.
      buildAudioExtractor(path.resolve(appDir, '../../MacOS'), arch);
    }
  },
};
