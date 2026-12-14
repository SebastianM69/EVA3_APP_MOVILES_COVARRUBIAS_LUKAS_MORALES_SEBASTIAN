import { spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  cleanupLegacyAppium,
  prepareLegacyAppium,
} from '../e2e/prepare-legacy-appium.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP_ID = 'com.sebastianm69.eva2todo';
const FLOW = join(ROOT, 'e2e', 'maestro', 'login-link.yaml');
const PLATFORM = process.argv[2];

function redact(text, secrets) {
  const sanitized = secrets.reduce(
    (result, secret) =>
      secret ? result.split(secret).join('[REDACTED]') : result,
    text,
  );
  return sanitized.replace(
    /Inputting text:.*$/gm,
    'Inputting text: [REDACTED]',
  );
}

const TEXT_ARTIFACT_EXTENSIONS = new Set([
  '.json',
  '.log',
  '.txt',
  '.xml',
  '.yaml',
  '.yml',
]);

async function redactArtifactTree(directory, secrets) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await redactArtifactTree(path, secrets);
      continue;
    }
    if (!TEXT_ARTIFACT_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
      continue;
    }
    const original = await readFile(path, 'utf8');
    const sanitized = redact(original, secrets);
    if (secrets.some((secret) => secret && sanitized.includes(secret))) {
      await writeFile(path, '[REDACTED: sensitive artifact omitted]\n', 'utf8');
    } else if (sanitized !== original) {
      await writeFile(path, sanitized, 'utf8');
    }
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

function requireSuccess(result, command, secrets) {
  const output = redact(
    `${result.stdout ?? ''}${result.stderr ?? ''}`,
    secrets,
  );
  if (output.trim()) process.stdout.write(output);
  if (result.status !== 0) {
    throw new Error(
      `${command} terminó con código ${result.status ?? 'desconocido'}.`,
    );
  }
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
  const environment = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('E2E_')),
  );
  return { ...environment, ...credentials };
}

async function main() {
  if (!['android', 'ios'].includes(PLATFORM)) {
    throw new Error('Uso: node scripts/run-maestro-pilot.mjs <android|ios>');
  }

  const iosUdid = PLATFORM === 'ios' ? resolveIosUdid() : undefined;
  const artifacts = join(ROOT, 'e2e', 'artifacts', 'maestro', PLATFORM);
  const junitPath = join(artifacts, 'junit.xml');
  const debugPath = join(artifacts, 'debug');
  await mkdir(debugPath, { recursive: true });

  let prepared = false;
  let flowError;
  try {
    await prepareLegacyAppium(PLATFORM);
    prepared = true;
    const credentials = {
      MAESTRO_E2E_EMAIL: process.env.E2E_TEST_EMAIL,
      MAESTRO_E2E_FIREBASE_PASSWORD: process.env.E2E_FIREBASE_PASSWORD,
      MAESTRO_E2E_LEGACY_PASSWORD: process.env.E2E_LEGACY_PASSWORD,
    };
    const secrets = [
      ...Object.values(credentials),
      process.env.E2E_FIREBASE_ID_TOKEN,
    ].filter(Boolean);
    if (Object.values(credentials).some((value) => !value)) {
      throw new Error(
        'La preparación no generó todas las credenciales de prueba.',
      );
    }

    const args = [];
    if (PLATFORM === 'ios') args.push('--device', iosUdid);
    args.push(
      'test',
      '--format',
      'junit',
      '--output',
      junitPath,
      '--test-output-dir',
      artifacts,
      '--debug-output',
      debugPath,
      FLOW,
    );

    const result = run('maestro', args, {
      env: maestroEnvironment(credentials),
    });
    await redactArtifactTree(artifacts, secrets);
    try {
      requireSuccess(result, 'Maestro', secrets);
    } catch (error) {
      flowError = error;
    }
    if (flowError) throw flowError;
    console.log(
      `Maestro ${PLATFORM} finalizó correctamente. JUnit: ${junitPath}`,
    );
  } finally {
    try {
      terminateApp(PLATFORM, iosUdid);
    } finally {
      if (prepared) {
        try {
          await cleanupLegacyAppium();
        } catch {
          throw new Error('No se pudo limpiar la cuenta de Firebase Emulator.');
        }
      }
    }
  }
}

main().catch((error) => {
  console.error(
    redact(
      error.message,
      [
        process.env.E2E_TEST_EMAIL,
        process.env.E2E_FIREBASE_PASSWORD,
        process.env.E2E_LEGACY_PASSWORD,
        process.env.E2E_FIREBASE_ID_TOKEN,
      ].filter(Boolean),
    ),
  );
  process.exitCode = 1;
});
