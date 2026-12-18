// The app runs its helper on the Mac's Homebrew Node (or TANDEM_NODE), and
// validation runs on the same one. Node 24 is the first with node:sqlite stable.
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';

export const MINIMUM_NODE_MAJOR = 24;

export function appNode(env = process.env): string {
  return env.TANDEM_NODE || '/opt/homebrew/bin/node';
}

/** The app's Node and its version; throws when it's missing or too old. */
export function checkedAppNode(env = process.env): { node: string; bin: string; version: string } {
  const node = appNode(env);
  if (!existsSync(node))
    throw new Error(
      `Tandem runs on the Node at ${node}, which is missing. Install it with \`brew install node\`.`,
    );
  const version = Bun.spawnSync([node, '--version']).stdout.toString().trim();
  if (Number(version.match(/^v(\d+)\./)?.[1] ?? 0) < MINIMUM_NODE_MAJOR)
    throw new Error(
      `Tandem needs Node ${MINIMUM_NODE_MAJOR} or later; ${node} is ${version || 'unreadable'}. Run \`brew upgrade node\`.`,
    );
  return { node, bin: dirname(node), version };
}
