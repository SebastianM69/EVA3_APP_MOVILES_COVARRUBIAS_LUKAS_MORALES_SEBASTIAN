import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const packageJsonPath =
  require.resolve('expo-modules-autolinking/package.json');
const packageRoot = path.dirname(packageJsonPath);
const targets = [
  'src/platforms/apple/moduleScanner.ts',
  'build/platforms/apple/moduleScanner.js',
];

for (const relativePath of targets) {
  const filePath = path.join(packageRoot, relativePath);
  const source = readFileSync(filePath, 'utf8');
  const matches = [...source.matchAll(/timeout:\s*(\d+)\b/g)];

  if (matches.length !== 1) {
    throw new Error(
      `Expected one scanner timeout in ${relativePath}; found ${matches.length}.`,
    );
  }

  const [match] = matches;
  if (match[1] === '60000') {
    console.log(`Expo scanner timeout already patched: ${relativePath}`);
    continue;
  }

  if (match[1] !== '5000') {
    throw new Error(
      `Unexpected scanner timeout ${match[1]} in ${relativePath}; review the upstream package.`,
    );
  }

  const replacement = match[0].replace('5000', '60000');
  writeFileSync(filePath, source.replace(match[0], replacement));
  console.log(`Raised Expo scanner timeout to 60000 ms: ${relativePath}`);
}
