import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = 'manifest.json';
const fail = (message) => {
  console.error(`Build artifact error: ${message}`);
  process.exitCode = 1;
};

function gitFiles() {
  const result = spawnSync('git', ['ls-files', '-z'], {
    cwd: ROOT,
    encoding: 'buffer',
  });
  if (result.status !== 0)
    throw new Error('Cannot enumerate tracked build inputs with git ls-files.');
  return result.stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .filter(
      (name) =>
        !name.startsWith('e2e/') &&
        !name.startsWith('docs/') &&
        name !== 'README.md',
    );
}

async function sha256(path) {
  const hash = createHash('sha256');
  const info = await stat(path);
  if (info.isDirectory()) {
    for (const name of (await readdir(path)).sort()) {
      const child = resolve(path, name);
      hash
        .update(name)
        .update('\0')
        .update(await sha256(child))
        .update('\0');
    }
  } else {
    for await (const chunk of createReadStream(path)) hash.update(chunk);
  }
  return hash.digest('hex');
}

async function inputHash() {
  const hash = createHash('sha256');
  for (const name of gitFiles().sort()) {
    hash.update(name).update('\0');
    const contentHash = await sha256(resolve(ROOT, name));
    hash.update(contentHash).update('\0');
  }
  return hash.digest('hex');
}

function toolVersion(command, args) {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) return 'unavailable';
  return (
    `${result.stdout ?? ''}${result.stderr ?? ''}`
      .trim()
      .split(/\r?\n/)
      .slice(0, 2)
      .join('; ') || 'unavailable'
  );
}

async function main() {
  const [command, platform, binaryPathArg, artifactDirArg] =
    process.argv.slice(2);
  if (command === 'hash') {
    console.log(await inputHash());
    return;
  }
  if (
    !['create', 'verify'].includes(command) ||
    !['android', 'ios'].includes(platform) ||
    !binaryPathArg ||
    !artifactDirArg
  ) {
    throw new Error(
      'Usage: mobile-build-artifact.mjs <hash | create|verify android|ios <binary-path> <artifact-dir>>',
    );
  }
  const binaryPath = resolve(ROOT, binaryPathArg);
  const artifactDir = resolve(ROOT, artifactDirArg);
  const manifestPath = resolve(artifactDir, MANIFEST);
  if (command === 'create') {
    const manifest = {
      schemaVersion: 1,
      platform,
      sourceCommit:
        process.env.GITHUB_SHA ??
        spawnSync('git', ['rev-parse', 'HEAD'], {
          cwd: ROOT,
          encoding: 'utf8',
        }).stdout.trim(),
      configuration:
        platform === 'android' ? 'release-apk' : 'release-ios-simulator-app',
      inputHash: await inputHash(),
      binary: binaryPath.split(/[\\/]/).at(-1),
      binarySha256: await sha256(binaryPath),
      runner: process.env.RUNNER_NAME ?? 'local',
      runnerOs: process.env.RUNNER_OS ?? process.platform,
      toolchain: {
        node: process.version,
        java: toolVersion('java', ['-version']),
        gradle:
          platform === 'android'
            ? toolVersion(resolve(ROOT, 'android', 'gradlew'), ['--version'])
            : null,
        xcode:
          process.platform === 'darwin'
            ? toolVersion('xcodebuild', ['-version'])
            : null,
        androidApi: process.env.ANDROID_API_LEVEL ?? null,
      },
    };
    await mkdir(artifactDir, { recursive: true });
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    console.log(
      `Created ${manifestPath} (${platform}, ${manifest.inputHash}).`,
    );
    return;
  }
  let manifest;
  try {
    manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  } catch {
    throw new Error(
      `Missing or invalid ${MANIFEST}; artifact is incompatible.`,
    );
  }
  if (
    manifest.schemaVersion !== 1 ||
    manifest.platform !== platform ||
    manifest.configuration !==
      (platform === 'android' ? 'release-apk' : 'release-ios-simulator-app')
  ) {
    throw new Error(
      'Artifact platform/configuration mismatch; refusing to use incompatible binary.',
    );
  }
  if (manifest.binary !== binaryPath.split(/[\\/]/).at(-1))
    throw new Error(
      'Artifact binary path does not match its manifest; refusing to use incompatible artifact.',
    );
  const expectedInputHash = await inputHash();
  if (manifest.inputHash !== expectedInputHash)
    throw new Error(
      `Artifact input hash mismatch (manifest ${manifest.inputHash}, current ${expectedInputHash}).`,
    );
  const actualBinarySha = await sha256(binaryPath);
  if (!manifest.binarySha256 || manifest.binarySha256 !== actualBinarySha)
    throw new Error(
      `Artifact binary SHA-256 mismatch (manifest ${manifest.binarySha256 ?? 'missing'}, actual ${actualBinarySha}).`,
    );
  console.log(
    `Verified ${platform} artifact (${manifest.inputHash}, ${actualBinarySha}).`,
  );
}

main().catch((error) =>
  fail(error instanceof Error ? error.message : String(error)),
);
