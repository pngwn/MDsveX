import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, test } from 'vitest';

import { compile } from '../src/compile';
import { seen, shout_config } from './_fixtures/public_highlight_config';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const fixture = join(here, '_fixtures', 'public_highlight_config.ts');

const PUBLIC = [
	'HighlightConfig',
	'HighlightContext',
	'HighlightedBlock',
	'HighlightedCode',
	'HighlightWarning',
	'HighlightWarningCode',
];

function program() {
	const dts = join(pkg, 'dist', 'highlight.d.ts');
	if (!existsSync(dts))
		throw new Error('build mdsvex first, this checks the declarations in dist');
	const options: ts.CompilerOptions = {
		strict: true,
		noEmit: true,
		skipLibCheck: true,
		target: ts.ScriptTarget.ES2022,
		module: ts.ModuleKind.Preserve,
		moduleResolution: ts.ModuleResolutionKind.Bundler,
		paths: { 'mdsvex/highlight': [dts] },
		types: [],
	};
	return { program: ts.createProgram([fixture], options), dts };
}

describe('a highlight config written against mdsvex/highlight', () => {
	test('type checks against the built declarations with no internal import', () => {
		const { program: p } = program();
		const diagnostics = ts
			.getPreEmitDiagnostics(p)
			.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
		expect(diagnostics).toEqual([]);
	});

	test('its types and their members are public and documented', () => {
		const { program: p, dts } = program();
		const checker = p.getTypeChecker();
		const entry = checker.getSymbolAtLocation(p.getSourceFile(dts)!)!;
		const exports = new Map(
			checker.getExportsOfModule(entry).map((s) => [s.name, s])
		);
		const problems: string[] = [];
		for (const name of PUBLIC) {
			const symbol = exports.get(name);
			if (symbol === undefined) {
				problems.push(`${name} is not exported`);
				continue;
			}
			const target = checker.getAliasedSymbol(symbol);
			if (target.getDocumentationComment(checker).length === 0)
				problems.push(`${name} has no doc`);
			const type = checker.getDeclaredTypeOfSymbol(target);
			if (type.isUnion()) continue;
			for (const member of type.getProperties()) {
				if (member.getJsDocTags(checker).some((t) => t.name === 'internal'))
					problems.push(`${name}.${member.name} is internal`);
				if (member.getDocumentationComment(checker).length === 0)
					problems.push(`${name}.${member.name} has no doc`);
			}
		}
		expect(problems).toEqual([]);
	});

	test('renders, warns and reports unknown languages through compile', () => {
		const source = [
			'```shout title="x"',
			'let a = {};',
			'```',
			'',
			'```nope',
			'b',
			'```',
			'',
			'```nope',
			'c',
			'```',
			'',
			'`#!shout d` `#!nope e`',
		].join('\n');
		const out = compile(source, {
			highlight: shout_config(),
			filename: 'post.svx',
		});
		expect(out.code).toContain(
			'<pre class="shout" data-file="post.svx"><code>LET A = &#123;&#125;;</code></pre>'
		);
		expect(out.code).toContain('<code class="shout">D</code>');
		expect(out.code).toContain('<code>e</code>');
		expect(
			(out.warnings ?? []).map((w) => [w.code, w.start.line, w.message])
		).toEqual([
			['meta_prop_ignored', 1, 'shout ignores title="x"'],
			[
				'unknown_language',
				5,
				'no highlighter for the language nope, its code renders plain',
			],
		]);
	});

	test('sees open only from a caller that renders a fence still being written', () => {
		seen.length = 0;
		const config = shout_config();
		const ctx = {
			filename: undefined,
			unknown_language() {},
			warn() {},
		};
		const open = config.block('let a', 'shout', '', { ...ctx, open: true })!;
		expect(open.body).toBe('<code>LET A…</code>');
		compile('```shout\nb\n```', { highlight: config });
		expect(seen).toEqual([
			{ lang: 'shout', open: true },
			{ lang: 'shout', open: undefined },
		]);
	});
});
