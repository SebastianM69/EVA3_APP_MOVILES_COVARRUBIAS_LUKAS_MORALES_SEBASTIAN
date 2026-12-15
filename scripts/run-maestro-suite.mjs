import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { connect } from 'node:net';
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';

import {
  aplicarCodigoOob,
  aplicarResetClave,
  createTestAccount,
  deleteTestAccount,
  eliminarTestAccountPorCredenciales,
  obtenerCodigoOob,
} from '../e2e/auth-emulator.mjs';
import {
  assertRemoteTaskContract,
  seedPerformanceTasks,
} from '../e2e/firestore-emulator-fixture.mjs';
import {
  cleanupLegacyAppium,
  prepareLegacyAppium,
} from '../e2e/prepare-legacy-appium.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_ID = 'com.sebastianm69.eva2todo';
const AUTH_TIMEOUT_MS = 10_000;
const PLATFORM = process.argv[2];
const REQUESTED_SCENARIO =
  process.argv[3] ?? process.env.MAESTRO_SCENARIO ?? 'all';
const SCENARIO = REQUESTED_SCENARIO === 'suite' ? 'all' : REQUESTED_SCENARIO;
const FLOW_ROOT = join(ROOT, 'e2e', 'maestro');
const RUN_ID = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_RUN_ID}-attempt-${process.env.GITHUB_RUN_ATTEMPT ?? '1'}`
  : `local-${Date.now()}-${randomUUID()}`;
const ARTIFACT_ROOT = join(
  ROOT,
  'e2e',
  'artifacts',
  'maestro',
  RUN_ID,
  PLATFORM ?? 'unknown',
  SCENARIO,
);
const TEXT_ARTIFACT_EXTENSIONS = new Set([
  '.json',
  '.log',
  '.txt',
  '.xml',
  '.yaml',
  '.yml',
]);
const VALID_SCENARIOS = new Set([
  'all',
  'login-link',
  'tasks-crud-import',
  'camera-permissions',
  'location-denied',
  'location-allowed',
  'offline-sync',
  'auth',
  'performance',
]);
const ANDROID_ONLY_SCENARIOS = new Set([
  'location-allowed',
  'offline-sync',
  'performance',
]);
const SECRETS = [];
const FLOW_RESULTS = [];
const SCENARIO_RESULTS = [];
const RUN_ERRORS = [];
const STARTED_AT = new Date().toISOString();
const RUN_STARTED = performance.now();

const FRESH_FLOW_SCENARIOS = {
  'tasks-crud-import': {
    flow: 'flows/tasks-crud-import.yaml',
    contract: {
      expectedCount: 11,
      expectedDeletedCount: 1,
      expectedImportedCount: 10,
      expectedTasks: [{ title: 'Maestro CRUD task editada', deleted: true }],
    },
  },
  'camera-permissions': {
    flow: 'flows/camera-permissions.yaml',
    contract: {
      expectedCount: 1,
      expectedTasks: [
        {
          title: 'Maestro camera denied task',
          completed: false,
          deleted: false,
        },
      ],
    },
  },
  'location-denied': {
    flow: 'flows/location-denied.yaml',
    contract: {
      expectedCount: 1,
      expectedTasks: [
        { title: 'Maestro GPS denied', completed: false, deleted: false },
      ],
    },
  },
  'location-allowed': {
    flow: 'flows/location-allowed.android.yaml',
    contract: {
      expectedCount: 1,
      expectedTasks: [
        { title: 'Maestro GPS allowed', completed: false, deleted: false },
      ],
    },
  },
  'offline-sync': {
    flow: 'flows/offline-sync.android.yaml',
    contract: {
      expectedCount: 1,
      expectedTasks: [
        { title: 'Maestro offline task', completed: false, deleted: false },
      ],
    },
  },
};

function redact(text) {
  const sanitized = SECRETS.reduce(
    (result, secret) =>
      secret ? result.split(secret).join('[REDACTED]') : result,
    String(text ?? ''),
  );
  return sanitized
    .replace(
      /To verify the email address .*$/gm,
      'Auth verification link [REDACTED]',
    )
    .replace(/To reset the password for .*$/gm, 'Auth reset link [REDACTED]')
    .replace(/\boobCode=[^&\s"'<>]+/g, 'oobCode=[REDACTED]')
    .replace(/\bidToken=[^&\s"'<>]+/g, 'idToken=[REDACTED]')
    .replace(/\brefreshToken=[^&\s"'<>]+/g, 'refreshToken=[REDACTED]')
    .replace(/\bnewPassword=[^&\s"'<>]+/g, 'newPassword=[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/g, 'Bearer [REDACTED]')
    .replace(/Inputting text:.*$/gm, 'Inputting text: [REDACTED]')
    .replace(/[A-Za-z0-9._%+-]+@example\.test/g, '[TEST_EMAIL]');
}

async function redactArtifactTree(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await redactArtifactTree(path);
      continue;
    }
    if (!TEXT_ARTIFACT_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      continue;
    }
    const original = await readFile(path, 'utf8');
    const sanitized = redact(original);
    if (SECRETS.some((secret) => secret && sanitized.includes(secret))) {
      await writeFile(path, '[REDACTED: sensitive artifact omitted]\n', 'utf8');
    } else if (sanitized !== original) {
      await writeFile(path, sanitized, 'utf8');
    }
  }
}

async function sanitizeArtifactTree(directory) {
  try {
    await redactArtifactTree(directory);
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(
      () => undefined,
    );
    throw new Error(
      'No se pudieron redactar los artifacts Maestro; se descartó el directorio.',
      { cause: error },
    );
  }
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function assertLocalPort(port, service) {
  return new Promise((resolvePromise, reject) => {
    const socket = connect({ host: '127.0.0.1', port });
    const timeout = setTimeout(() => {
      socket.destroy();
      reject(new Error(`${service} no respondió en 127.0.0.1:${port}.`));
    }, AUTH_TIMEOUT_MS);

    socket.once('connect', () => {
      clearTimeout(timeout);
      socket.destroy();
      resolvePromise();
    });
    socket.once('error', () => {
      clearTimeout(timeout);
      reject(new Error(`${service} no está disponible en 127.0.0.1:${port}.`));
    });
  });
}

async function assertEmulatorPreconditions() {
  await Promise.all([
    assertLocalPort(9099, 'Firebase Auth Emulator'),
    assertLocalPort(8080, 'Firestore Emulator'),
  ]);
}

function resolveIosUdid() {
  if (process.env.IOS_SIMULATOR_UDID) return process.env.IOS_SIMULATOR_UDID;
  const result = run('xcrun', ['simctl', 'list', 'devices', 'booted', '-j']);
  if (result.status !== 0) {
    throw new Error('No se pudo identificar el simulador iOS iniciado.');
  }
  const devices = JSON.parse(result.stdout).devices;
  const booted = Object.values(devices)
    .flat()
    .filter((device) => device.state === 'Booted');
  if (booted.length !== 1) {
    throw new Error(
      'Inicia exactamente un simulador iOS o define IOS_SIMULATOR_UDID.',
    );
  }
  process.env.IOS_SIMULATOR_UDID = booted[0].udid;
  return booted[0].udid;
}

function terminateApp(platform, udid) {
  try {
    const result =
      platform === 'android'
        ? run('adb', ['shell', 'am', 'force-stop', APP_ID])
        : run('xcrun', ['simctl', 'terminate', udid, APP_ID]);
    if (result.status !== 0) {
      process.stderr.write(
        'No se pudo confirmar el cierre de la aplicación.\n',
      );
    }
  } catch {
    process.stderr.write('No se pudo confirmar el cierre de la aplicación.\n');
  }
}

function maestroEnvironment(credentials) {
  const safeKeys = [
    'ANDROID_HOME',
    'ANDROID_SDK_ROOT',
    'ANDROID_API_LEVEL',
    'HOME',
    'IOS_SIMULATOR_UDID',
    'JAVA_HOME',
    'MAESTRO_CLI_NO_ANALYTICS',
    'MAESTRO_DRIVER_STARTUP_TIMEOUT',
    'MAESTRO_VERSION',
    'PATH',
    'RUNNER_TEMP',
    'TMPDIR',
  ];
  const environment = Object.fromEntries(
    safeKeys
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  );
  return {
    ...environment,
    MAESTRO_DISABLE_UPDATE_CHECK: 'true',
    ...credentials,
  };
}

function junitCounts(xml) {
  const suites = [...xml.matchAll(/<testsuite\b([^>]*)>/g)];
  const total = { tests: 0, failures: 0, errors: 0 };
  for (const [, attributes] of suites) {
    for (const key of Object.keys(total)) {
      const value = attributes.match(new RegExp(`\\b${key}="(\\d+)"`));
      if (value) total[key] += Number(value[1]);
    }
  }
  return { ...total, present: suites.length > 0 };
}

function xmlText(value) {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function junitFirstFailure(xml) {
  const match = xml.match(/<(failure|error)\b[^>]*>([\s\S]*?)<\/\1>/);
  return match ? xmlText(match[2]) : null;
}

async function findFiles(directory, fileName, matches = []) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return matches;
    throw error;
  }
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await findFiles(path, fileName, matches);
    } else if (entry.name === fileName) {
      matches.push(path);
    }
  }
  return matches.sort();
}

async function firstFailedCommand(testOutputDir) {
  const files = await findFiles(testOutputDir, 'commands.json');
  for (const path of files) {
    try {
      const commands = JSON.parse(await readFile(path, 'utf8'));
      if (!Array.isArray(commands)) continue;
      const failed = commands.find(
        (entry) => entry?.metadata?.status === 'FAILED',
      );
      if (!failed) continue;
      const command = Object.keys(failed.command ?? {})[0] ?? 'unknown';
      return {
        sequenceNumber: failed.metadata.sequenceNumber ?? null,
        command,
        message: redact(
          failed.metadata.error?.message ?? 'Comando Maestro fallido.',
        ),
        artifacts: (failed.metadata.artifacts ?? []).map((artifact) => ({
          type: artifact.type,
          path: artifact.path,
        })),
        commandsPath: relative(ROOT, path).replaceAll('\\', '/'),
      };
    } catch {
      continue;
    }
  }
  return null;
}

async function runMaestroFlow(relativePath, platform, udid, credentials) {
  const flowPath = join(FLOW_ROOT, relativePath);
  const flowName = basename(relativePath, '.yaml');
  const outputRoot = join(ARTIFACT_ROOT, flowName);
  const junitPath = join(outputRoot, 'junit.xml');
  const testOutputDir = join(outputRoot, 'test-output');
  const debugOutputDir = join(outputRoot, 'debug');
  const startedAt = new Date().toISOString();
  const started = performance.now();
  let processStatus = null;
  let processError = null;
  let output = '';

  await rm(outputRoot, { recursive: true, force: true });
  await Promise.all([
    mkdir(testOutputDir, { recursive: true }),
    mkdir(debugOutputDir, { recursive: true }),
  ]);

  const args = [];
  if (platform === 'ios') args.push('--device', udid);
  args.push(
    'test',
    '--format',
    'JUNIT',
    '--output',
    junitPath,
    '--test-output-dir',
    testOutputDir,
    '--debug-output',
    debugOutputDir,
    flowPath,
  );

  try {
    const processResult = run('maestro', args, {
      env: maestroEnvironment(credentials),
    });
    processStatus = processResult.status;
    output = redact(
      `${processResult.stdout ?? ''}${processResult.stderr ?? ''}`,
    );
  } catch (error) {
    processError = redact(
      error instanceof Error ? error.message : String(error),
    );
    output = processError;
  }

  let sanitizationError = null;
  try {
    await sanitizeArtifactTree(outputRoot);
  } catch (error) {
    sanitizationError = redact(
      error instanceof Error ? error.message : String(error),
    );
  }
  await writeFile(join(outputRoot, 'runner.log'), output, 'utf8').catch(
    () => undefined,
  );

  let xml = '';
  try {
    xml = await readFile(junitPath, 'utf8');
  } catch {
    // Missing JUnit remains a hard flow failure and is recorded below.
  }
  const counts = junitCounts(xml);
  const commandFailure = await firstFailedCommand(testOutputDir);
  const junitFailure = junitFirstFailure(xml);
  const passed =
    !processError &&
    !sanitizationError &&
    processStatus === 0 &&
    counts.present &&
    counts.tests > 0 &&
    counts.failures === 0 &&
    counts.errors === 0;
  const result = {
    name: flowName,
    path: relative(ROOT, flowPath).replaceAll('\\', '/'),
    platform,
    status: passed ? 'passed' : 'failed',
    startedAt,
    durationMs: Math.round(performance.now() - started),
    processExitCode: processStatus,
    junit: {
      path: relative(ROOT, junitPath).replaceAll('\\', '/'),
      ...counts,
    },
    testOutputPath: relative(ROOT, testOutputDir).replaceAll('\\', '/'),
    debugOutputPath: relative(ROOT, debugOutputDir).replaceAll('\\', '/'),
    firstFailedCommand: commandFailure,
    error:
      processError ??
      sanitizationError ??
      commandFailure?.message ??
      junitFailure ??
      (passed ? null : 'Maestro no generó un JUnit aprobado.'),
  };
  FLOW_RESULTS.push(result);

  const label = `${platform}/${flowName}`;
  if (passed) {
    console.log(
      `Maestro ${label}: PASS (${counts.tests} test; ${result.durationMs} ms).`,
    );
  } else {
    console.error(
      `Maestro ${label}: FAIL; ${result.error ?? 'sin detalle'}; primer comando=${commandFailure?.sequenceNumber ?? 'no disponible'}.`,
    );
  }
  return { result, output };
}

async function loadBuildManifest(platform) {
  const manifestPath = process.env.MOBILE_BUILD_MANIFEST;
  if (!manifestPath) {
    if (process.env.GITHUB_ACTIONS === 'true') {
      throw new Error('Falta MOBILE_BUILD_MANIFEST para el binario de CI.');
    }
    return null;
  }
  const path = isAbsolute(manifestPath)
    ? manifestPath
    : resolve(ROOT, manifestPath);
  const manifest = JSON.parse(await readFile(path, 'utf8'));
  const expectedConfiguration =
    platform === 'android' ? 'release-apk' : 'release-ios-simulator-app';
  if (
    manifest.platform !== platform ||
    manifest.configuration !== expectedConfiguration ||
    !/^[0-9a-f]{64}$/.test(manifest.inputHash ?? '') ||
    !/^[0-9a-f]{64}$/.test(manifest.binarySha256 ?? '')
  ) {
    throw new Error(
      'El manifiesto de build no identifica un binario compatible.',
    );
  }
  return manifest;
}

function makeScenarioResult(name) {
  return {
    name,
    status: 'failed',
    flows: [],
    startedAt: new Date().toISOString(),
  };
}

async function runFreshFlowScenario(name, platform, udid) {
  const definition = FRESH_FLOW_SCENARIOS[name];
  const scenario = makeScenarioResult(name);
  let account;
  try {
    account = await createTestAccount({ verifyEmail: true });
    const credentials = {
      MAESTRO_E2E_EMAIL: account.email,
      MAESTRO_E2E_FIREBASE_PASSWORD: account.password,
    };
    SECRETS.push(account.email, account.password, account.idToken);

    const { result: flowResult } = await runMaestroFlow(
      definition.flow,
      platform,
      udid,
      credentials,
    );
    scenario.flows.push(flowResult);
    try {
      scenario.remoteContract = await assertRemoteTaskContract(
        account.idToken,
        definition.contract,
      );
    } catch (error) {
      scenario.remoteContractError = redact(
        error instanceof Error ? error.message : String(error),
      );
    }
    scenario.status =
      flowResult.status === 'passed' && !scenario.remoteContractError
        ? 'passed'
        : 'failed';
  } catch (error) {
    scenario.error = redact(
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    if (account) await deleteTestAccount(account.idToken);
    terminateApp(platform, udid);
  }
  scenario.durationMs = Date.now() - Date.parse(scenario.startedAt);
  SCENARIO_RESULTS.push(scenario);
  return scenario;
}

async function runLegacyLinkScenario(platform, udid) {
  const scenario = makeScenarioResult('login-link');
  let prepared = false;
  try {
    await prepareLegacyAppium(platform);
    prepared = true;
    const credentials = {
      MAESTRO_E2E_EMAIL: process.env.E2E_TEST_EMAIL,
      MAESTRO_E2E_FIREBASE_PASSWORD: process.env.E2E_FIREBASE_PASSWORD,
      MAESTRO_E2E_LEGACY_PASSWORD: process.env.E2E_LEGACY_PASSWORD,
    };
    const required = Object.values(credentials);
    if (required.some((value) => !value)) {
      throw new Error('La preparación no generó todas las credenciales E2E.');
    }
    SECRETS.push(...required, process.env.E2E_FIREBASE_ID_TOKEN);

    const { result: flowResult } = await runMaestroFlow(
      'login-link.yaml',
      platform,
      udid,
      credentials,
    );
    scenario.flows.push(flowResult);
    try {
      scenario.remoteContract = await assertRemoteTaskContract(
        process.env.E2E_FIREBASE_ID_TOKEN,
        {
          expectedCount: 2,
          expectedTasks: [
            { title: 'Legacy E2E task', completed: false, deleted: false },
            { title: 'Legacy E2E second', completed: true, deleted: false },
          ],
        },
      );
    } catch (error) {
      scenario.remoteContractError = redact(
        error instanceof Error ? error.message : String(error),
      );
    }
    scenario.status =
      flowResult.status === 'passed' && !scenario.remoteContractError
        ? 'passed'
        : 'failed';
  } catch (error) {
    scenario.error = redact(
      error instanceof Error ? error.message : String(error),
    );
  } finally {
    terminateApp(platform, udid);
    if (prepared) {
      try {
        await cleanupLegacyAppium();
      } catch (error) {
        scenario.cleanupError = redact(
          error instanceof Error ? error.message : String(error),
        );
        scenario.status = 'failed';
      }
    }
  }
  scenario.durationMs = Date.now() - Date.parse(scenario.startedAt);
  SCENARIO_RESULTS.push(scenario);
  return scenario;
}

async function runAccountLifecycle(platform, udid) {
  const scenario = makeScenarioResult('auth');
  const email = `register-${randomUUID()}@example.test`;
  const password = `E2e!${randomBytes(24).toString('base64url')}`;
  const resetPassword = `Reset!${randomBytes(24).toString('base64url')}`;
  const credentials = {
    MAESTRO_AUTH_EMAIL: email,
    MAESTRO_AUTH_PASSWORD: password,
    MAESTRO_AUTH_RESET_PASSWORD: resetPassword,
  };
  SECRETS.push(email, password, resetPassword);
  let cleanupPassword = password;

  const execute = async (flow, values = credentials) => {
    const { result } = await runMaestroFlow(flow, platform, udid, values);
    scenario.flows.push(result);
    if (result.status !== 'passed') {
      throw new Error(
        `${flow} falló: ${result.firstFailedCommand?.message ?? result.error ?? 'sin detalle'}`,
      );
    }
  };

  try {
    await execute('flows/auth-register.yaml');
    const verificationCode = await obtenerCodigoOob(email, 'VERIFY_EMAIL');
    await aplicarCodigoOob(verificationCode);
    await execute('flows/auth-verify.yaml');
    await execute('flows/auth-reset-request.yaml');
    const resetCode = await obtenerCodigoOob(email, 'PASSWORD_RESET');
    await aplicarResetClave(resetCode, resetPassword);
    cleanupPassword = resetPassword;
    await execute('flows/auth-reset-login.yaml', {
      ...credentials,
      MAESTRO_AUTH_PASSWORD: resetPassword,
    });
    scenario.status = 'passed';
  } catch (error) {
    scenario.error = redact(
      error instanceof Error ? error.message : String(error),
    );
    scenario.status = 'failed';
  } finally {
    await eliminarTestAccountPorCredenciales(email, cleanupPassword);
    terminateApp(platform, udid);
  }
  scenario.durationMs = Date.now() - Date.parse(scenario.startedAt);
  SCENARIO_RESULTS.push(scenario);
  return scenario;
}

function performanceResultIsValid(result) {
  const sortedRunsMs = [...result.runsMs].sort((left, right) => left - right);
  return (
    result.platform === 'android' &&
    result.taskCount === 100 &&
    result.runsMs.length === 3 &&
    result.runsMs.every(
      (duration) => Number.isFinite(duration) && duration >= 0,
    ) &&
    Number.isFinite(result.medianMs) &&
    result.medianMs === sortedRunsMs[1] &&
    result.database === 'SQLCipher' &&
    result.networkMode === 'airplane-mode' &&
    result.gpsScope === 'not-invoked-by-flow' &&
    typeof result.measurement === 'string' &&
    typeof result.note === 'string'
  );
}

async function runPerformanceBenchmark(udid) {
  const scenario = makeScenarioResult('performance');
  const resultPath = join(ROOT, 'e2e', 'artifacts', 'performance-android.json');
  await rm(resultPath, { force: true });
  let account;
  let metricResult;
  try {
    account = await createTestAccount({ verifyEmail: true });
    SECRETS.push(account.email, account.password, account.idToken);
    const seeded = await seedPerformanceTasks(account.idToken);
    scenario.fixture = seeded;
    const credentials = {
      MAESTRO_E2E_EMAIL: account.email,
      MAESTRO_E2E_FIREBASE_PASSWORD: account.password,
    };
    const { result: flowResult, output } = await runMaestroFlow(
      'performance/android.yaml',
      'android',
      undefined,
      credentials,
    );
    scenario.flows.push(flowResult);

    try {
      scenario.remoteContract = await assertRemoteTaskContract(
        account.idToken,
        {
          expectedCount: 100,
          expectedTasks: [
            { title: 'Perf 100', completed: false, deleted: false },
          ],
        },
      );
    } catch (error) {
      scenario.remoteContractError = redact(
        error instanceof Error ? error.message : String(error),
      );
    }

    const prefix = 'MAESTRO_PERFORMANCE_JSON:';
    const line = output.split(/\r?\n/).find((entry) => entry.includes(prefix));
    if (line) {
      metricResult = JSON.parse(
        line.slice(line.indexOf(prefix) + prefix.length).trim(),
      );
      metricResult.apiLevel = process.env.ANDROID_API_LEVEL ?? null;
      if (!performanceResultIsValid(metricResult)) {
        throw new Error(
          'El resultado del benchmark Maestro no cumple su contrato.',
        );
      }
      await mkdir(dirname(resultPath), { recursive: true });
      await writeFile(
        resultPath,
        `${JSON.stringify(metricResult, null, 2)}\n`,
        'utf8',
      );
      scenario.metric = metricResult;
    } else {
      throw new Error('Maestro no emitió MAESTRO_PERFORMANCE_JSON.');
    }
    scenario.status =
      flowResult.status === 'passed' && !scenario.remoteContractError
        ? 'passed'
        : 'failed';
  } catch (error) {
    scenario.error = redact(
      error instanceof Error ? error.message : String(error),
    );
    scenario.status = 'failed';
  } finally {
    if (account) await deleteTestAccount(account.idToken);
    terminateApp('android', udid);
  }
  scenario.durationMs = Date.now() - Date.parse(scenario.startedAt);
  SCENARIO_RESULTS.push(scenario);
  return scenario;
}

function scenariosForRun(platform) {
  if (SCENARIO === 'all') {
    return [
      'login-link',
      'tasks-crud-import',
      'camera-permissions',
      'location-denied',
      ...(platform === 'android' ? ['location-allowed', 'offline-sync'] : []),
      'auth',
    ];
  }
  return [SCENARIO];
}

function overallStatus() {
  return RUN_ERRORS.length === 0 &&
    SCENARIO_RESULTS.length > 0 &&
    SCENARIO_RESULTS.every((result) => result.status === 'passed') &&
    FLOW_RESULTS.every((result) => result.status === 'passed')
    ? 'passed'
    : 'failed';
}

async function writeSuiteSummary(metadata) {
  await mkdir(ARTIFACT_ROOT, { recursive: true });
  const finishedAt = new Date().toISOString();
  const summary = {
    schemaVersion: 1,
    runId: RUN_ID,
    commit: process.env.GITHUB_SHA ?? null,
    platform: PLATFORM,
    scenario: SCENARIO,
    status: overallStatus(),
    startedAt: STARTED_AT,
    finishedAt,
    durationMs: Math.round(performance.now() - RUN_STARTED),
    runtime: {
      node: process.version,
      maestro: metadata.maestroVersion ?? null,
      androidApi: process.env.ANDROID_API_LEVEL ?? null,
      iosSimulatorUdid:
        PLATFORM === 'ios' ? (process.env.IOS_SIMULATOR_UDID ?? null) : null,
    },
    build: metadata.buildManifest,
    scenarios: SCENARIO_RESULTS,
    flows: FLOW_RESULTS,
    errors: RUN_ERRORS,
    firstFailure:
      FLOW_RESULTS.find((flow) => flow.status !== 'passed')
        ?.firstFailedCommand ?? null,
  };
  await writeFile(
    join(ARTIFACT_ROOT, 'suite-summary.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
  return summary;
}

async function main() {
  const metadata = { maestroVersion: null, buildManifest: null };
  let udid;
  try {
    if (!['android', 'ios'].includes(PLATFORM)) {
      throw new Error(
        'Uso: node scripts/run-maestro-suite.mjs <android|ios> [all|login-link|tasks-crud-import|camera-permissions|location-denied|location-allowed|offline-sync|auth|performance].',
      );
    }
    if (!VALID_SCENARIOS.has(SCENARIO)) {
      throw new Error(`Escenario Maestro no reconocido: ${SCENARIO}.`);
    }
    if (PLATFORM === 'ios' && ANDROID_ONLY_SCENARIOS.has(SCENARIO)) {
      throw new Error(
        `El escenario ${SCENARIO} solo está disponible en Android.`,
      );
    }

    const versionResult = run('maestro', ['--version'], {
      env: { ...process.env, MAESTRO_DISABLE_UPDATE_CHECK: 'true' },
    });
    metadata.maestroVersion = redact(
      `${versionResult.stdout ?? ''}${versionResult.stderr ?? ''}`,
    ).trim();
    if (
      process.env.MAESTRO_VERSION &&
      !metadata.maestroVersion.includes(process.env.MAESTRO_VERSION)
    ) {
      throw new Error(
        `Maestro CLI instalado ${metadata.maestroVersion}; se requiere ${process.env.MAESTRO_VERSION}.`,
      );
    }
    metadata.buildManifest = await loadBuildManifest(PLATFORM);
    udid = PLATFORM === 'ios' ? resolveIosUdid() : undefined;
    await assertEmulatorPreconditions();

    if (SCENARIO === 'performance') {
      await runPerformanceBenchmark(udid);
    } else {
      for (const name of scenariosForRun(PLATFORM)) {
        if (name === 'login-link') {
          await runLegacyLinkScenario(PLATFORM, udid);
        } else if (name === 'auth') {
          await runAccountLifecycle(PLATFORM, udid);
        } else {
          await runFreshFlowScenario(name, PLATFORM, udid);
        }
      }
    }
  } catch (error) {
    RUN_ERRORS.push(
      redact(error instanceof Error ? error.message : String(error)),
    );
  } finally {
    if (['android', 'ios'].includes(PLATFORM)) terminateApp(PLATFORM, udid);
    try {
      const summary = await writeSuiteSummary(metadata);
      console.log(
        `Maestro ${PLATFORM ?? 'unknown'}/${SCENARIO}: ${summary.status.toUpperCase()} (${SCENARIO_RESULTS.filter((result) => result.status === 'passed').length}/${SCENARIO_RESULTS.length} escenarios; ${FLOW_RESULTS.length} flows).`,
      );
    } catch (error) {
      RUN_ERRORS.push(
        redact(
          `No se pudo escribir suite-summary.json: ${error instanceof Error ? error.message : String(error)}`,
        ),
      );
    }
  }

  if (overallStatus() !== 'passed') process.exitCode = 1;
}

main().catch((error) => {
  console.error(redact(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
