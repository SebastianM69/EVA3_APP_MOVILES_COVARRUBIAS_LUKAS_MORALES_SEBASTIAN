import { randomBytes, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { connect } from 'node:net';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  mkdir,
  readdir,
  readFile,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';

import {
  aplicarCodigoOob,
  aplicarResetClave,
  createTestAccount,
  deleteTestAccount,
  eliminarTestAccountPorCredenciales,
  obtenerCodigoOob,
} from '../e2e/auth-emulator.mjs';
import {
  cleanupLegacyAppium,
  prepareLegacyAppium,
} from '../e2e/prepare-legacy-appium.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_ID = 'com.sebastianm69.eva2todo';
const AUTH_TIMEOUT_MS = 10_000;
const PLATFORM = process.argv[2];
const RUN_MODE = process.argv[3] ?? 'suite';
const FLOW_ROOT = join(ROOT, 'e2e', 'maestro');
const ARTIFACT_ROOT = join(ROOT, 'e2e', 'artifacts', 'maestro');
const TEXT_ARTIFACT_EXTENSIONS = new Set([
  '.json',
  '.log',
  '.txt',
  '.xml',
  '.yaml',
  '.yml',
]);
const SECRETS = [];

function redact(text) {
  const sanitized = SECRETS.reduce(
    (result, secret) =>
      secret ? result.split(secret).join('[REDACTED]') : result,
    text,
  );
  return sanitized.replace(
    /Inputting text:.*$/gm,
    'Inputting text: [REDACTED]',
  );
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

function requireSuccess(result, command) {
  const output = redact(`${result.stdout ?? ''}${result.stderr ?? ''}`);
  if (output.trim()) process.stdout.write(output);
  if (result.status !== 0) {
    throw new Error(
      `${command} terminó con código ${result.status ?? 'desconocido'}.`,
    );
  }
  return output;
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
  const result =
    platform === 'android'
      ? run('adb', ['shell', 'am', 'force-stop', APP_ID])
      : run('xcrun', ['simctl', 'terminate', udid, APP_ID]);
  if (result.status !== 0) {
    process.stderr.write('No se pudo confirmar el cierre de la aplicación.\n');
  }
}

function maestroEnvironment(credentials) {
  const credentialKey = /^(E2E_|MAESTRO_E2E_|MAESTRO_AUTH_|MAESTRO_PERF_)/;
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !credentialKey.test(key)),
  );
  return { ...environment, ...credentials };
}

function junitCounts(xml) {
  const suites = [...xml.matchAll(/<testsuite\b([^>]*)>/g)];
  if (suites.length === 0) {
    throw new Error('Maestro no generó ningún testsuite en el reporte JUnit.');
  }
  const total = { tests: 0, failures: 0, errors: 0 };
  for (const [, attributes] of suites) {
    for (const key of Object.keys(total)) {
      const value = attributes.match(new RegExp(`\\b${key}="(\\d+)"`));
      if (value) total[key] += Number(value[1]);
    }
  }
  if (total.tests < 1 || total.failures > 0 || total.errors > 0) {
    throw new Error(
      `Reporte JUnit inválido: tests=${total.tests}, failures=${total.failures}, errors=${total.errors}.`,
    );
  }
  return total;
}

async function runMaestroFlow(
  relativePath,
  platform,
  udid,
  credentials,
  outputName,
) {
  const flowPath = join(FLOW_ROOT, relativePath);
  const flowName = basename(relativePath, '.yaml');
  const outputRoot = join(ARTIFACT_ROOT, platform, outputName ?? flowName);
  const junitPath = join(outputRoot, 'junit.xml');
  const testOutputDir = join(outputRoot, 'test-output');
  const debugOutputDir = join(outputRoot, 'debug');
  await unlink(junitPath).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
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
  let result;
  try {
    result = run('maestro', args, { env: maestroEnvironment(credentials) });
  } finally {
    await sanitizeArtifactTree(outputRoot);
  }
  const output = requireSuccess(result, `Maestro ${flowName}`);
  const counts = junitCounts(await readFile(junitPath, 'utf8'));
  const displayName = outputName ?? flowName;
  console.log(
    `Maestro ${platform}/${displayName}: PASS (${counts.tests} test, ${counts.failures} failure, ${counts.errors} errors).`,
  );
  return { output, counts, junitPath };
}

async function runPerformanceBenchmark() {
  const account = await createTestAccount({ verifyEmail: false });
  const credentials = {
    MAESTRO_PERF_EMAIL: account.email,
    MAESTRO_PERF_FIREBASE_PASSWORD: account.password,
  };
  SECRETS.push(account.email, account.password, account.idToken);
  let failure;

  try {
    const { output } = await runMaestroFlow(
      'performance/android.yaml',
      'android',
      undefined,
      credentials,
      'performance',
    );
    const prefix = 'MAESTRO_PERFORMANCE_JSON:';
    const line = output.split(/\r?\n/).find((entry) => entry.includes(prefix));
    if (!line) {
      throw new Error('Maestro no emitió MAESTRO_PERFORMANCE_JSON.');
    }
    const result = JSON.parse(
      line.slice(line.indexOf(prefix) + prefix.length).trim(),
    );
    if (
      !result ||
      typeof result !== 'object' ||
      !Array.isArray(result.runsMs)
    ) {
      throw new Error(
        'El benchmark Maestro no entregó la lista de mediciones.',
      );
    }
    const sortedRunsMs = [...result.runsMs].sort((left, right) => left - right);
    if (
      result.platform !== 'android' ||
      result.taskCount !== 100 ||
      result.runsMs.length !== 3 ||
      result.runsMs.some(
        (duration) => !Number.isFinite(duration) || duration < 0,
      ) ||
      !Number.isFinite(result.medianMs) ||
      result.medianMs !== sortedRunsMs[1] ||
      !result.measurement ||
      !result.note
    ) {
      throw new Error(
        'El resultado del benchmark Maestro no cumple su contrato.',
      );
    }
    const resultPath = join(
      ROOT,
      'e2e',
      'artifacts',
      'performance-android.json',
    );
    await mkdir(dirname(resultPath), { recursive: true });
    await writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
    console.log(
      `Maestro Android performance: PASS; median=${result.medianMs} ms.`,
    );
  } catch (error) {
    failure = error;
  } finally {
    try {
      await deleteTestAccount(account.idToken);
    } catch (cleanupError) {
      if (failure) {
        process.stderr.write(
          `Limpieza de Auth Emulator también falló: ${redact(cleanupError.message)}\n`,
        );
      } else {
        failure = cleanupError;
      }
    }
  }

  if (failure) throw failure;
}

async function runAccountLifecycle(platform, udid) {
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
  let failure;

  try {
    await runMaestroFlow(
      'flows/auth-register.yaml',
      platform,
      udid,
      credentials,
    );
    const verificationCode = await obtenerCodigoOob(email, 'VERIFY_EMAIL');
    await aplicarCodigoOob(verificationCode);
    await runMaestroFlow('flows/auth-verify.yaml', platform, udid, credentials);
    await runMaestroFlow(
      'flows/auth-reset-request.yaml',
      platform,
      udid,
      credentials,
    );
    const resetCode = await obtenerCodigoOob(email, 'PASSWORD_RESET');
    await aplicarResetClave(resetCode, resetPassword);
    cleanupPassword = resetPassword;
    await runMaestroFlow('flows/auth-reset-login.yaml', platform, udid, {
      ...credentials,
      MAESTRO_AUTH_PASSWORD: resetPassword,
    });
  } catch (error) {
    failure = error;
  } finally {
    try {
      await eliminarTestAccountPorCredenciales(email, cleanupPassword);
    } catch (cleanupError) {
      if (failure) {
        process.stderr.write(
          `Limpieza de Auth Emulator también falló: ${redact(cleanupError.message)}\n`,
        );
      } else {
        failure = cleanupError;
      }
    }
  }

  if (failure) throw failure;
}

async function main() {
  if (!['android', 'ios'].includes(PLATFORM)) {
    throw new Error(
      'Uso: node scripts/run-maestro-suite.mjs <android|ios> [suite|performance]',
    );
  }
  if (!['suite', 'performance'].includes(RUN_MODE)) {
    throw new Error('El modo debe ser suite o performance.');
  }
  if (RUN_MODE === 'performance' && PLATFORM !== 'android') {
    throw new Error('El benchmark Maestro solo se ejecuta en Android.');
  }

  const udid = PLATFORM === 'ios' ? resolveIosUdid() : undefined;
  await assertEmulatorPreconditions();
  if (RUN_MODE === 'performance') {
    await runPerformanceBenchmark();
    return;
  }
  let prepared = false;
  let failure;
  try {
    await prepareLegacyAppium(PLATFORM);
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
    SECRETS.push(...required);

    const flows = [
      'login-link.yaml',
      'flows/tasks-crud-import.yaml',
      'flows/camera-permissions.yaml',
      'flows/location-denied.yaml',
    ];
    if (PLATFORM === 'android') {
      flows.splice(2, 0, 'flows/offline-sync.android.yaml');
    }
    for (const flow of flows) {
      await runMaestroFlow(flow, PLATFORM, udid, credentials);
    }
    await runAccountLifecycle(PLATFORM, udid);
    console.log(`Maestro ${PLATFORM} full E2E suite: PASS.`);
  } catch (error) {
    failure = error;
  } finally {
    try {
      terminateApp(PLATFORM, udid);
    } catch (cleanupError) {
      if (failure) {
        process.stderr.write(
          `Cierre de app también falló: ${redact(cleanupError.message)}\n`,
        );
      } else {
        failure = cleanupError;
      }
    }
    if (prepared) {
      try {
        await cleanupLegacyAppium();
      } catch (cleanupError) {
        if (failure) {
          process.stderr.write(
            `Limpieza de cuenta legacy también falló: ${redact(cleanupError.message)}\n`,
          );
        } else {
          failure = cleanupError;
        }
      }
    }
  }
  if (failure) throw failure;
}

main().catch((error) => {
  console.error(redact(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
