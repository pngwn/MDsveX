import { describe, expect, test } from 'vitest';

import {
	CompilerSession,
	FrontmatterError,
	PluginDataError,
	PluginMetadataError,
	compile,
	compile_async,
	compile_inputs,
} from '../src/main';
import type { Bundle, CompileOptions, Json } from '../src/main';
import { data_module } from '../src/query_modules';
import { toc } from './toc_plugin';

const POST = '---\ntitle: Hello\n---\n\n# Intro\n\n## Setup\n';
const HEADINGS =
	'[{"depth":1,"text":"Intro","id":"intro"},{"depth":2,"text":"Setup","id":"setup"}]';
const TEMPLATES = { default: { specifier: './Post.svelte' } };

/** the headings of the page in its metadata, from the document hook */
function outline(name = 'outline', key = 'headings'): Bundle {
	return {
		name,
		parse: {
			document(root, ctx) {
				const headings: Json[] = [];
				for (let node = root.first_child; node !== null; node = node.next)
					if (node.type === 'heading')
						headings.push({
							depth: node.depth!,
							text: ctx.text(node),
							id: node.attrs.id as string,
						});
				ctx.metadata(key, headings);
			},
		},
	};
}

/** a plugin that writes value under key of the metadata for every heading */
function writes(key: string, value: unknown, name = 'writes'): Bundle {
	return {
		name,
		parse: {
			heading: {
				parse(_node, ctx) {
					ctx.metadata(key, value);
				},
			},
		},
	};
}

const options: CompileOptions = { heading_ids: true, plugins: [outline()] };

describe('ctx.metadata', () => {
	test('adds a field to the metadata export after the frontmatter', () => {
		const { code, metadata, data } = compile(POST, options);
		expect(code).toBe(
			'<script module>\nexport const metadata = {"title":"Hello","headings":' +
				HEADINGS +
				'};\n</script><h1 id="intro">Intro</h1><h2 id="setup">Setup</h2>'
		);
		// the result keeps the frontmatter alone, what template selection reads
		expect(metadata).toEqual({ title: 'Hello' });
		expect(data).toBeUndefined();
	});

	test('a page without frontmatter gets a metadata export', () => {
		const { code, metadata } = compile('# Intro\n\n## Setup\n', options);
		expect(code).toBe(
			`<script module>\nexport const metadata = {"headings":${HEADINGS}};\n</script>` +
				'<h1 id="intro">Intro</h1><h2 id="setup">Setup</h2>'
		);
		expect(metadata).toBeUndefined();
	});

	test('sits beside plugin_data, which keeps only ctx.set and ctx.add', () => {
		const { code } = compile(POST, {
			heading_ids: true,
			plugins: [outline(), toc()],
		});
		expect(code).toContain(
			`export const metadata = {"title":"Hello","headings":${HEADINGS}};\n` +
				'export const plugin_data = {"toc":{"headings":'
		);
	});

	test('a key the frontmatter has is an error that names the key and its line', () => {
		const source = '---\ntitle: Hello\nheadings: []\n---\n\n# Intro\n';
		expect(() => compile(source, options)).toThrow(FrontmatterError);
		expect(() => compile(source, options)).toThrow(
			'The frontmatter key headings is also written by plugin "outline" with ctx.metadata, rename one of them (frontmatter line 3)'
		);
	});

	test('a key two plugins write is an error that names the key and both plugins', () => {
		const plugins = [outline('first'), outline('second')];
		const run = () => compile(POST, { heading_ids: true, plugins });
		expect(run).toThrow(PluginMetadataError);
		expect(run).toThrow(
			'plugins "first" and "second" both wrote "headings" with ctx.metadata'
		);
		try {
			run();
		} catch (e) {
			expect((e as PluginMetadataError).key).toBe('headings');
			expect((e as PluginMetadataError).plugins).toEqual(['first', 'second']);
		}
	});

	test('a value json can not hold is a PluginDataError at the write', () => {
		const plugins = [writes('when', { at: new Date(0) })];
		expect(() => compile('# One\n', { plugins })).toThrow(PluginDataError);
		expect(() => compile('# One\n', { plugins })).toThrow(
			'plugin "writes" wrote a Date at when.at of the metadata'
		);
	});

	test('a page whose plugins add no field compiles exactly as before', () => {
		const quiet: Bundle = { name: 'quiet', parse: { document() {} } };
		for (const source of [
			'Just words.\n',
			POST,
			'<script module>\n\texport const a = 1;\n</script>\n\n# One\n',
		])
			for (const sourcemap of [false, true])
				for (const templates of [undefined, TEMPLATES]) {
					const plain = compile(source, { sourcemap, templates });
					const plugged = compile(source, {
						sourcemap,
						templates,
						plugins: [quiet],
					});
					expect(plugged.code).toBe(plain.code);
					expect(plugged.metadata).toEqual(plain.metadata);
				}
	});

	test('a template gets the fields as props, a page without frontmatter too', () => {
		const wrapped = { ...options, templates: TEMPLATES };
		expect(compile(POST, wrapped).code).toContain(
			'<Template_MDSVEX {...metadata} '
		);
		expect(compile('# Intro\n', wrapped).code).toContain(
			'<Template_MDSVEX {...metadata} '
		);
	});

	test('a field named as a prop of the template is an error', () => {
		const wrapped = {
			plugins: [writes('children', 1)],
			templates: TEMPLATES,
		};
		expect(() => compile('# One\n', wrapped)).toThrow(
			'[mdsvex] plugin "writes" wrote children with ctx.metadata, which collides with the children prop of template "./Post.svelte", rename it'
		);
		// without a template nothing spreads it
		expect(
			compile('# One\n', { plugins: [writes('children', 1)] }).code
		).toContain('export const metadata = {"children":1};');
	});

	test('a write from a revoked node is taken back', () => {
		const plugins: Bundle[] = [
			{
				name: 'strong',
				parse: {
					strong_emphasis: {
						parse(_node, ctx) {
							ctx.metadata('strong', true);
						},
					},
				},
			},
		];
		// the emphasis never closes, so the parser takes it back
		expect(compile('x *y [z](w) v\n', { plugins }).code).not.toContain(
			'export const metadata'
		);
		expect(compile('x *y [z](w) v*\n', { plugins }).code).toContain(
			'export const metadata = {"strong":true};'
		);
	});

	test('every compile path prints the same module', async () => {
		const plain = compile(POST, options).code;
		expect(compile(POST, { ...options, sourcemap: true }).code).toBe(plain);
		expect((await compile_async(POST, options)).code).toBe(plain);
		const session = new CompilerSession();
		for (let i = 0; i < 2; i++) {
			expect(session.compile(POST, options).code).toBe(plain);
			expect(session.compile('Words.\n', options).code).toBe(
				compile('Words.\n', options).code
			);
		}
		const inputs = compile_inputs();
		inputs.plugins = options.plugins;
		inputs.heading_ids = (s) => s.toLowerCase();
		const out: any = {};
		session.compile_into(POST, inputs, out);
		expect(out.html).toBe(plain);
		expect(session.render(session.parse(POST, inputs), inputs).code).toBe(
			plain
		);
	});

	test('a deferred task writes the metadata once it applies', async () => {
		const plugins: Bundle[] = [
			{
				name: 'later',
				parse: {
					heading: {
						parse(node, ctx) {
							ctx.defer(node, async (_node, task) => {
								await Promise.resolve();
								task.metadata('late', true);
							});
						},
					},
				},
			},
		];
		const { code } = await compile_async('# One\n', { plugins });
		expect(code).toContain('export const metadata = {"late":true};');
	});

	test('the ?data module has the fields, after the plugins settled', async () => {
		const session = new CompilerSession();
		const inputs = compile_inputs();
		inputs.plugins = options.plugins;
		inputs.heading_ids = (s) => s.toLowerCase();
		const parsed = session.parse(POST, inputs);
		await session.settle(parsed);
		expect(data_module(parsed._metadata, parsed.data)).toBe(
			`export const metadata = {"title":"Hello","headings":${HEADINGS}};\n` +
				'export const plugin_data = undefined;\n' +
				'export default { metadata, plugin_data };\n'
		);
		expect(parsed.metadata).toEqual({ title: 'Hello' });
		session.drop(parsed);
	});

	/** the object a printed metadata export makes when the module runs */
	function run_export(code: string): Record<string, unknown> {
		const match = /export const metadata = (.*);/.exec(code);
		return new Function(`return ${match![1]}`)();
	}

	function own_proto(value: Record<string, unknown>): unknown {
		expect(Object.keys(value)).toContain('__proto__');
		expect(Object.getPrototypeOf(value)).toBe(Object.prototype);
		return Object.getOwnPropertyDescriptor(value, '__proto__')!.value;
	}

	test('a __proto__ key a plugin writes is kept as data, as the frontmatter keeps it', () => {
		const plugins = [writes('__proto__', { a: 1 })];
		const bare = compile('# hi\n', { plugins }).code;
		expect(own_proto(run_export(bare))).toEqual({ a: 1 });
		const after = run_export(compile('---\nt: 1\n---\n\n# hi\n', { plugins }).code);
		expect(Object.keys(after)).toEqual(['t', '__proto__']);
		expect(own_proto(after)).toEqual({ a: 1 });
	});

	test('a __proto__ key of the frontmatter prints as an own key', () => {
		const { code } = compile('---\n__proto__:\n  a: 1\n---\n\n# hi\n', {});
		expect(own_proto(run_export(code))).toEqual({ a: 1 });
	});

	test('a __proto__ key the frontmatter has too is the same FrontmatterError', () => {
		const plugins = [writes('__proto__', 1, 'proto')];
		expect(() =>
			compile('---\n__proto__: 2\n---\n\n# hi\n', { plugins })
		).toThrow(
			'The frontmatter key __proto__ is also written by plugin "proto" with ctx.metadata'
		);
	});

	test('the ?data module keeps a __proto__ key a plugin writes', async () => {
		const session = new CompilerSession();
		const inputs = compile_inputs();
		inputs.plugins = [writes('__proto__', { a: 1 })];
		const parsed = session.parse('---\nt: 1\n---\n\n# hi\n', inputs);
		await session.settle(parsed);
		const module = data_module(parsed._metadata, parsed.data);
		expect(own_proto(run_export(module))).toEqual({ a: 1 });
		session.drop(parsed);
	});

	test('a key a document hook and a task both write names both plugins', async () => {
		const plugins: Bundle[] = [
			outline('doc', 'k'),
			{
				name: 'task',
				parse: {
					heading: {
						parse(node, ctx) {
							ctx.defer(node, async (_node, task) => {
								await Promise.resolve();
								task.metadata('k', true);
							});
						},
					},
				},
			},
		];
		const error = await compile_async('---\nk: 1\n---\n\n# One\n', {
			plugins,
		}).catch((e: unknown) => e);
		expect(error).toBeInstanceOf(PluginMetadataError);
		expect([...(error as PluginMetadataError).plugins].sort()).toEqual([
			'doc',
			'task',
		]);
	});
});
