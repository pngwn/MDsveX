import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { PFMParser, WireEmitter } from '@mdsvex/parse';
import type { ParsePlugin } from '@mdsvex/parse';
import { TreeBuilder } from '@mdsvex/parse/tree-builder';
import { ComponentRenderer } from '@mdsvex/render/component';
import { CursorHTMLRenderer } from '@mdsvex/render/html-cursor';
import { PluginStream } from '@mdsvex/render/stream';
import type { Component } from 'svelte';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { make_heading_ids } from '../src/heading_ids';
import {
	HtmlStream,
	MarkdownStream,
	render_html,
	render_html_async,
} from '../src/runtime';
import type { HtmlOptions, HtmlUpdate } from '../src/runtime';

const HERE = dirname(fileURLToPath(import.meta.url));
// inside the package, so the compiled modules find its svelte and parse
const DIR = join(HERE, '.runtime');

const SOURCE = `# A "title" -- here

Some *text* with a [link](https://example.com) and \`code {x}\`.

## A "title" -- here

- one
- two[^note]

> quoted... $\`x^2\`$

\`\`\`js
const a = { b: 1 };
\`\`\`

\`\`\`math
a < b
\`\`\`

| a | b |
| - | - |
| 1 | 2 |

[^note]: The note.
`;

const SIZES = [1, 3, 7, 64, SOURCE.length];

const highlight = (code: string, { lang }: { lang: string }) =>
	lang === 'js' ? `<pre class="hl">${code.length} {}</pre>` : null;
const math = (latex: string, { display }: { display: boolean }) =>
	`<math${display ? ' display="block"' : ''}>${latex.replace(/</g, '&lt;')}</math>`;

/** each heading gets a class at once, and a title later, as a slow lookup would give it */
const marks = (gate?: Promise<void>): ParsePlugin => ({
	name: 'marks',
	heading: {
		parse(node, ctx) {
			return () => {
				node.attrs.class = 'marked';
				ctx.add('headings', node.attrs.id ?? null);
				if (gate !== undefined)
					ctx.defer(node, async (node) => {
						await gate;
						node.attrs.title = 'looked up';
					});
			};
		},
	},
});

let Node: Component<any>;
let Markdown: Component<any>;

beforeAll(async () => {
	mkdirSync(DIR, { recursive: true });
	const files: [string, string][] = [
		['Node', join(HERE, '../../render/src/Node.svelte')],
		['Markdown', join(HERE, '../src/Markdown.svelte')],
	];
	for (const [name, file] of files) {
		const js = compile(readFileSync(file, 'utf8'), {
			generate: 'server',
			filename: name + '.svelte',
		})
			.js.code.replace("'./Node.svelte'", "'./Node.js'")
			.replace("'@mdsvex/render/Node.svelte'", "'./Node.js'")
			.replace("'mdsvex/runtime'", "'../../src/runtime'");
		writeFileSync(join(DIR, name + '.js'), js);
	}
	Node = (await import(pathToFileURL(join(DIR, 'Node.js')).href)).default;
	Markdown = (await import(pathToFileURL(join(DIR, 'Markdown.js')).href))
		.default;
});
afterAll(() => rmSync(DIR, { recursive: true, force: true }));

const body = (html: string) => html.replace(/<!--[^]*?-->/g, '');

function drawn(doc: MarkdownStream, props: object = {}): string {
	let out = '';
	for (const block of doc.blocks)
		out += body(
			render(Node, {
				props: {
					buf: doc.buffer,
					idx: block.idx,
					source: doc.source,
					footnotes: doc.footnotes,
					text: doc.text,
					...props,
				},
			}).body
		);
	return out;
}

/** the page the hand wiring of the docs draws, the parser fed in pieces over the wire */
function wired(source: string, chunk: number, props: object = {}): string {
	const renderer = new ComponentRenderer();
	const stream = new PluginStream({ headings: make_heading_ids() });
	stream.renderers.push(renderer);
	stream.on_change(() => renderer.update(stream.buffer, ''));
	const emitter = new WireEmitter();
	const parser = new PFMParser(emitter);
	parser.init();
	for (let i = 0; i < source.length; i += chunk) {
		emitter.set_source(source.slice(0, i + chunk));
		parser.feed(source.slice(i, i + chunk));
		stream.apply(emitter.flush());
	}
	emitter.set_source(source);
	parser.finish();
	stream.apply(emitter.flush());
	stream.end();
	let out = '';
	for (const block of renderer.blocks)
		out += body(
			render(Node, {
				props: {
					buf: stream.buffer,
					idx: block.idx,
					source: '',
					footnotes: renderer.footnotes,
					...props,
				},
			}).body
		);
	return out;
}

/** what a page that patches only the changed blocks holds */
function page() {
	const held: string[] = [];
	return {
		held,
		patch({ blocks, changed }: HtmlUpdate) {
			for (const at of changed) held[at] = blocks[at].html;
			held.length = blocks.length;
		},
	};
}

describe('render_html', () => {
	test('a whole string is what the hand wiring gives', () => {
		const tree = new TreeBuilder(128);
		new PFMParser(tree).parse(SOURCE);
		const renderer = new CursorHTMLRenderer({ cache: false });
		renderer.code_braces = false;
		renderer.update(tree.get_buffer(), SOURCE);
		const html = render_html(SOURCE);
		expect(html).toBe(renderer.html);
		expect(html).toContain('<code>code {x}</code>');
		expect(html).toContain('{ b: 1 }');
	});

	test('takes heading_ids and smart_punctuation as compile does', () => {
		const html = render_html(SOURCE, {
			heading_ids: true,
			smart_punctuation: true,
		});
		expect(html).toContain('<h1 id="a-title----here">A “title” – here</h1>');
		expect(html).toContain('<h2 id="a-title----here-1">');
		expect(html).toContain('quoted…');
		expect(render_html('# One', { heading_ids: { slug: () => 'x' } })).toBe(
			'<h1 id="x">One</h1>'
		);
		expect(() => render_html('', { heading_ids: 1 as any })).toThrow(
			'heading_ids must be'
		);
	});

	test('takes highlight and math as compile does', () => {
		const html = render_html(SOURCE, { highlight, math });
		expect(html).toContain('<pre class="hl">19 &#123;&#125;</pre>');
		expect(html).toContain('<math display="block">a &lt; b</math>');
		expect(html).toContain('<math>x^2</math>');
		expect(html).toContain('<code>code {x}</code>');
	});

	test('runs plugins, and throws for one that waits', async () => {
		expect(render_html('# One\n', { plugins: [marks()] })).toBe(
			'<h1 class="marked">One</h1>'
		);
		const options = { plugins: [marks(Promise.resolve())], heading_ids: true };
		expect(() => render_html('# One\n', options)).toThrow('render_html_async');
		expect(await render_html_async('# One\n', options)).toBe(
			'<h1 class="marked" id="one" title="looked up">One</h1>'
		);
	});

	test('reads any line end', () => {
		expect(render_html('# One\r\n\r\ntext\r\n')).toBe(render_html('# One\n\ntext\n'));
	});
});

describe('HtmlStream', () => {
	const all: HtmlOptions[] = [
		{},
		{ heading_ids: true, smart_punctuation: true },
		{ highlight, math, plugins: [marks()], heading_ids: true },
	];
	for (const [n, options] of all.entries())
		test.each(SIZES)(`chunks of %i end as the whole string, options ${n}`, (size) => {
			const doc = new HtmlStream(options);
			const { held, patch } = page();
			for (let i = 0; i < SOURCE.length; i += size)
				patch(doc.write(SOURCE.slice(i, i + size)));
			patch(doc.end());
			expect(doc.html).toBe(render_html(SOURCE, options));
			expect(held.join('')).toBe(doc.html);
		});

	test('a write names only the blocks that changed, and draws the open line', () => {
		const doc = new HtmlStream();
		expect(doc.write('# One\n\nfirst ').changed).toEqual([0, 1]);
		expect(doc.blocks[1].html).toBe('<p>first</p>');
		const update = doc.write('line');
		expect(update.changed).toEqual([1]);
		expect(update.blocks[1].html).toBe('<p>first line</p>');
		expect(doc.end().changed).toEqual([]);
	});

	test('a line end split over two chunks is one line end', () => {
		const doc = new HtmlStream();
		doc.write('# One\r');
		doc.write('\n\r\ntext\r');
		doc.end();
		expect(doc.html).toBe('<h1>One</h1><p>text</p>');
	});

	test('a highlighter that throws draws the fence plain', () => {
		const doc = new HtmlStream({
			highlight: () => {
				throw new Error('no');
			},
		});
		doc.write('```js\na\n```\n');
		expect(doc.end().blocks[0].html).toBe(
			'<pre><code class="language-js">a</code></pre>'
		);
	});

	test('work a plugin deferred changes its block when it settles', async () => {
		let open!: () => void;
		const gate = new Promise<void>((resolve) => (open = resolve));
		const doc = new HtmlStream({ plugins: [marks(gate)] });
		const { held, patch } = page();
		const late: HtmlUpdate[] = [];
		doc.on_change((update) => {
			late.push(update);
			patch(update);
		});
		patch(doc.write('# One\n\ntext\n\n'));
		expect(held[0]).toBe('<h1 class="marked">One</h1>');
		open();
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(late.map((update) => update.changed)).toEqual([[0]]);
		expect(held[0]).toBe('<h1 class="marked" title="looked up">One</h1>');
		patch(await doc.settle());
		expect(held.join('')).toBe(doc.html);
		expect(doc.data).toEqual({ marks: { headings: [null] } });
	});
});

describe('MarkdownStream', () => {
	test.each(SIZES)('chunks of %i draw what the hand wiring draws', (size) => {
		const doc = new MarkdownStream({ heading_ids: true });
		let changes = 0;
		doc.on_change(() => changes++);
		for (let i = 0; i < SOURCE.length; i += size)
			doc.write(SOURCE.slice(i, i + size));
		doc.end();
		expect(changes).toBeGreaterThan(0);
		const html = drawn(doc);
		expect(html).toBe(wired(SOURCE, size));
		expect(html).toBe(wired(SOURCE, SOURCE.length));
		expect(html).toContain('<h2 id="a-title----here-1">');
	});

	test('curls the text every Node draws, as render_html does', () => {
		const source =
			'# "Hi" -- there...\n\nit\'s *"quoted"* `"code"` &amp; &#65; --flag\n';
		const options = { smart_punctuation: true };
		const doc = new MarkdownStream(options);
		doc.set(source);
		const html = drawn(doc);
		expect(html).toBe(
			'<h1>“Hi” – there…</h1><p>it’s <strong>“quoted”</strong> <code>"code"</code> &amp; &#65; --flag</p>'
		);
		expect(render_html(source, options)).toBe(
			html.replace('"code"', '&quot;code&quot;')
		);
		const french = new MarkdownStream({
			smart_punctuation: { quotes: ['«', '»', '‹', '›'], dashes: false },
		});
		french.set('"a" -- b\n');
		expect(drawn(french)).toBe('<p>«a» -- b</p>');
	});

	test('the line being written is curled as it arrives', () => {
		const doc = new MarkdownStream({ smart_punctuation: true });
		doc.write('say "hel');
		expect(drawn(doc)).toBe('<p>say “hel</p>');
		doc.write('lo" now');
		expect(drawn(doc)).toBe('<p>say “hello” now</p>');
	});

	test('a string that grows feeds what is new, any other string starts again', () => {
		const doc = new MarkdownStream();
		doc.set('# One\n\nfir', true);
		const first = doc.blocks;
		doc.set('# One\n\nfir', true);
		expect(doc.blocks).toBe(first);
		doc.set('# One\n\nfirst line\n', true);
		expect(doc.generation).toBe(0);
		expect(doc.ended).toBe(false);
		doc.set('# One\n\nfirst line\n');
		expect(doc.ended).toBe(true);
		expect(drawn(doc)).toBe('<h1>One</h1><p>first line</p>');
		doc.set('# Two\n');
		expect(doc.generation).toBe(1);
		expect(drawn(doc)).toBe('<h1>Two</h1>');
	});

	test('other options write the document again, the same options do nothing', () => {
		const doc = new MarkdownStream({ plugins: [] });
		doc.set('# "One"\n\nmo', true);
		doc.configure({ plugins: [], smart_punctuation: false });
		expect(doc.generation).toBe(0);
		doc.configure({ smart_punctuation: true, heading_ids: true });
		expect(doc.generation).toBe(1);
		expect(doc.ended).toBe(false);
		expect(drawn(doc)).toBe('<h1 id="one">“One”</h1><p>mo</p>');
		doc.set('# "One"\n\nmore\n');
		expect(doc.generation).toBe(1);
		doc.configure({});
		expect(doc.ended).toBe(true);
		expect(drawn(doc)).toBe('<h1>"One"</h1><p>more</p>');
	});

	test('plugins run and their data follows, deferred work draws again', async () => {
		const doc = new MarkdownStream({
			plugins: [marks(Promise.resolve())],
			heading_ids: true,
		});
		doc.write('# One\n\n## Two\n\n');
		expect(doc.data).toEqual({ marks: { headings: ['one', 'two'] } });
		const before = doc.data;
		doc.write('text\n');
		expect(doc.data).toBe(before);
		await doc.end();
		expect(drawn(doc)).toBe(
			'<h1 class="marked" id="one" title="looked up">One</h1><h2 class="marked" id="two" title="looked up">Two</h2><p>text</p>'
		);
	});
});

describe('Markdown.svelte', () => {
	test('a whole string on the server is the hand wired each over Node', () => {
		const html = body(
			render(Markdown, { props: { source: SOURCE, heading_ids: true } }).body
		);
		expect(html).toBe(wired(SOURCE, SOURCE.length));
		expect(html).toContain('<section');
	});

	test('passes highlight and math to every Node', () => {
		const props = { highlight, math };
		const html = body(
			render(Markdown, {
				props: { source: SOURCE, heading_ids: true, ...props },
			}).body
		);
		expect(html).toBe(wired(SOURCE, SOURCE.length, props));
		expect(html).toContain('<pre class="hl">');
		expect(html).toContain('<math>x^2</math>');
	});

	test('takes smart_punctuation and plugins', () => {
		const html = body(
			render(Markdown, {
				props: {
					source: '# "One"\n',
					smart_punctuation: true,
					plugins: [marks()],
				},
			}).body
		);
		expect(html).toBe('<h1 class="marked">“One”</h1>');
	});

	test('a character reference is read once, with smart punctuation too', () => {
		const source = 'a &amp;lt; b &copy; &#65;\n\n"curled"\n';
		for (const smart_punctuation of [false, true]) {
			const html = body(
				render(Markdown, { props: { source, smart_punctuation } }).body
			);
			expect(html).toContain('<p>a &amp;lt; b &copy; &#65;</p>');
		}
		expect(
			body(render(Markdown, { props: { source, smart_punctuation: true } }).body)
		).toContain('<p>“curled”</p>');
	});

	test('a string still streaming draws what has arrived', () => {
		const html = body(
			render(Markdown, {
				props: { source: '# One\n\nfirst li', streaming: true },
			}).body
		);
		expect(html).toBe('<h1>One</h1><p>first li</p>');
	});
});
