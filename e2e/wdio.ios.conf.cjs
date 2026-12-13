const { resolve } = require('node:path');
const { pathToFileURL } = require('node:url');
const { SevereServiceError } = require('webdriverio');

const LEGACY_HELPERS_URL = pathToFileURL(
  resolve(process.cwd(), 'e2e', 'prepare-legacy-appium.mjs'),
).href;
const APP_ID = 'com.sebastianm69.eva2todo';

const iosCapabilities = {
  platformName: 'iOS',
  'appium:automationName': 'XCUITest',
  'appium:deviceName': process.env.E2E_IOS_DEVICE_NAME || 'iOS Simulator',
  'appium:bundleId': APP_ID,
  'appium:autoAcceptAlerts': false,
  'appium:autoLaunch': false,
  'appium:noReset': true,
  'appium:fullReset': false,
  'appium:newCommandTimeout': 180,
  'appium:wdaLaunchTimeout': 300_000,
  'appium:wdaStartupRetries': 1,
};

if (process.env.IOS_SIMULATOR_UDID) {
  iosCapabilities['appium:udid'] = process.env.IOS_SIMULATOR_UDID;
}

exports.config = {
  runner: 'local',
  specs: ['./ios.e2e.test.mjs'],

  maxInstances: 1,
  capabilities: [iosCapabilities],
  logLevel: 'info',
  bail: 0,
  baseUrl: 'http://127.0.0.1',
  waitforTimeout: 30_000,
  connectionRetryTimeout: 480_000,
  connectionRetryCount: 0,
  services: [
    [
      'appium',
      {
        command: 'appium',
        args: {
          address: '127.0.0.1',
          port: 4723,
          logLevel: 'info',
          logTimestamp: true,

          logNoColors: true,
        },
        logPath: './e2e/artifacts',
        appiumStartTimeout: 60_000,
      },
    ],
  ],
  port: 4723,
  path: '/',
  framework: 'mocha',
  reporters: [
    [
      'junit',
      {
        outputDir: './e2e/artifacts/junit/ios',
        outputFileFormat: ({ cid }) => `results-${cid}.xml`,
      },
    ],
  ],
  onPrepare: async () => {
    try {
      const { prepareLegacyAppium } = await import(LEGACY_HELPERS_URL);
      await prepareLegacyAppium('ios');
    } catch (error) {
      throw new SevereServiceError(
        error instanceof Error ? error.message : 'iOS setup failed.',
      );
    }
  },
  onComplete: async () => {
    const { cleanupLegacyAppium } = await import(LEGACY_HELPERS_URL);
    await cleanupLegacyAppium();
  },
  mochaOpts: {
    ui: 'bdd',
    timeout: 480_000,
  },
};
