import { bench, describe } from 'vitest';

import { fixtures, pipelines } from './plugin-pipelines.ts';

function suite(name: string, docs: string[]) {
	const bytes = docs.reduce((n, s) => n + s.length, 0);
	describe(`plugin pipeline: ${name} (${bytes} bytes)`, () => {
		for (const [label, run] of pipelines) {
			bench(label, () => {
				for (let i = 0; i < docs.length; i++) run(docs[i]);
			});
		}
	});
}

suite('corpus, 4 docs', Object.values(fixtures));
for (const [name, source] of Object.entries(fixtures)) suite(name, [source]);
