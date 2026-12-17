require('dotenv').config();
const path = require('node:path');
const { productName } = require('./package.json');

const platformArgIndex = process.argv.findIndex((arg) => arg === '--platform');
const platformFromArgs = platformArgIndex >= 0
  ? process.argv[platformArgIndex + 1]
  : process.argv.find((arg) => arg.startsWith('--platform='))?.split('=')[1];
const forgePlatform = process.env.FORGE_PLATFORM || process.env.npm_config_platform || platformFromArgs;
const isMasBuild = forgePlatform === 'mas';
const forgeOutDir = process.env.FORGE_OUT_DIR;
const buildVersion = '5';
const signingIdentity = isMasBuild
  ? process.env.APPLE_MAS_CERTIFICATE_IDENTITY
  : process.env.APPLE_CERTIFICATE_IDENTITY;
const masInstallerIdentity = process.env.APPLE_MAS_INSTALLER_CERTIFICATE_IDENTITY;
const provisioningProfile = isMasBuild && process.env.APPLE_MAS_PROVISIONING_PROFILE
  ? path.isAbsolute(process.env.APPLE_MAS_PROVISIONING_PROFILE)
    ? process.env.APPLE_MAS_PROVISIONING_PROFILE
    : path.join(__dirname, process.env.APPLE_MAS_PROVISIONING_PROFILE)
  : undefined;
const entitlementsFile = path.resolve(__dirname, isMasBuild ? 'entitlements.mas.plist' : 'entitlements.plist');
const entitlementsInheritFile = path.resolve(__dirname, isMasBuild ? 'entitlements.mas.inherit.plist' : 'entitlements.inherit.plist');
const isTopLevelAppBundle = (filePath) => filePath.endsWith('.app') && !filePath.includes('.app/');
function entitlementsForFile(filePath) {
  if (isTopLevelAppBundle(filePath)) return entitlementsFile;
  if (!isMasBuild && filePath.endsWith(' Helper (Renderer).app')) {
    return path.resolve(__dirname, 'entitlements.renderer.plist');
  }
  return entitlementsInheritFile;
}

module.exports = {
  outDir: forgeOutDir,
  hooks: {
    ...require('./scripts/build-compressor'),
    ...(process.env.SIGN_WEBSITE_DMG === '1' && !isMasBuild
      ? { postMake: require('./scripts/sign-dmg').createDmgHook(process.env) }
      : {}),
  },
  packagerConfig: {
    asar: true,
    executableName: productName,
    appBundleId: 'cn.com.mirrospeak',
    buildVersion,
    icon: path.join(__dirname, 'assets', 'icons', 'icon'),
    extendInfo: {
      CFBundleName: productName,
      CFBundleDisplayName: productName,
      ITSAppUsesNonExemptEncryption: false,
      NSCameraUsageDescription: 'Application needs access to the camera for video recording.',
      NSMicrophoneUsageDescription: 'Application needs access to the microphone for audio recording.',
      NSCameraUseContinuityCameraDeviceType: true
    },
    osxSign: signingIdentity ? {
      identity: signingIdentity,
      continueOnError: false,
      hardenedRuntime: !isMasBuild,
      provisioningProfile,
      entitlements: entitlementsFile,
      entitlementsInherit: entitlementsInheritFile,
      optionsForFile: (filePath) => ({
        entitlements: entitlementsForFile(filePath),
        hardenedRuntime: !isMasBuild,
      }),
    } : undefined,
    osxNotarize: !isMasBuild && process.env.APPLE_CERTIFICATE_IDENTITY && process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID ? {
      appleId: process.env.APPLE_ID,
      appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
      teamId: process.env.APPLE_TEAM_ID,
      appBundleId: 'cn.com.mirrospeak',
    } : undefined,
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-zip',
      platforms: ['darwin'],
    },
    {
      name: '@electron-forge/maker-dmg',
      platforms: ['darwin'],
      config:{}
    },
    {
      name: '@electron-forge/maker-pkg',
      platforms: ['mas'],
      config: {
        identity: masInstallerIdentity,
      }
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-vite',
      config: {
        // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
        // If you are familiar with Vite configuration, it will look really familiar.
        build: [
          {
            // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
            entry: 'src/main.js',
            config: 'vite.main.config.mjs',
            target: 'main',
          },
          {
            entry: 'src/preload.js',
            config: 'vite.preload.config.mjs',
            target: 'preload',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.renderer.config.mjs',
          },
        ],
      },
    },
  ],
  publishers: [
    {
      name: '@electron-forge/publisher-github',
      config: {
        repository: {
          owner: 'mali-i',
          name: 'MirroSpeak'
        },
        prerelease: false,
        draft: true
      }
    }
  ]
};
