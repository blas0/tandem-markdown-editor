import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { generateProtocol } from './generate-protocol';

process.chdir(new URL('..', import.meta.url).pathname);
await generateProtocol();
async function run(command: string[]) {
  const child = Bun.spawn(command, { stdout: 'inherit', stderr: 'inherit' });
  if ((await child.exited) !== 0) throw new Error(`Build failed: ${command[0]}`);
}
await run(['bun', 'run', 'typecheck']);
await run(['bun', 'x', 'vite', 'build']);
const root = 'src-tauri/resources';
await mkdir(root, { recursive: true });
const built = await Bun.build({
  entrypoints: ['apps/helper/main.ts'],
  outdir: root,
  naming: 'helper.mjs',
  target: 'node',
  external: ['@anthropic-ai/claude-agent-sdk'],
});
if (!built.success) throw new Error(built.logs.join('\n'));
// Use the same locked production graph as development, including native addon ABI dependencies.
await cp('package.json', join(root, 'package.json'));
await cp('bun.lock', join(root, 'bun.lock'));
// Bun can retain packages removed from the manifest in an existing installation.
// This directory is generated exclusively for packaging, so rebuild it from the lockfile.
await rm(join(root, 'node_modules'), { recursive: true, force: true });
await run([
  'bun',
  'install',
  '--cwd',
  root,
  '--production',
  '--frozen-lockfile',
  '--ignore-scripts',
]);
// Earlier builds bundled Node here. The app now runs on the Mac's Homebrew Node.
await rm(join(root, 'node'), { recursive: true, force: true });
console.log('Frontend and helper are ready.');
