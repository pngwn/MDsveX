#!/usr/bin/env node
// @ts-check
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const ATTEMPTS = 3;

const dir = dirname(
	createRequire(import.meta.url).resolve('tree-sitter-cli/package.json')
);
const binary = join(
	dir,
	process.platform === 'win32' ? 'tree-sitter.exe' : 'tree-sitter'
);

// a download that failed leaves an empty file behind
const ready = () => existsSync(binary) && statSync(binary).size > 0;

for (let attempt = 1; !ready(); attempt++) {
	const { status } = spawnSync(process.execPath, ['install.js'], {
		cwd: dir,
		stdio: 'inherit',
	});
	if (ready() && status === 0) break;
	if (attempt === ATTEMPTS) {
		console.error(
			`could not download the tree-sitter binary after ${ATTEMPTS} attempts`
		);
		process.exit(1);
	}
}

const { status } = spawnSync(binary, process.argv.slice(2), {
	stdio: 'inherit',
});
process.exit(status ?? 1);
