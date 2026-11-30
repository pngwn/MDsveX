import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { PFMParser, WireEmitter } from '@mdsvex/parse';
import { TreeBuilder } from '@mdsvex/parse/tree-builder';
import type { Component } from 'svelte';
import { compile } from 'svelte/compiler';
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { ComponentRenderer } from '../src/component';
import { is_entity_name } from '../src/entities';
import { CursorHTMLRenderer } from '../src/html_cursor';
import { PluginStream } from '../src/stream';

const HERE = dirname(fileURLToPath(import.meta.url));
// inside the package, so the compiled module finds its svelte and parse
const DIR = join(HERE, '.node-parity');

let Node: Component<any>;

beforeAll(async () => {
	mkdirSync(DIR, { recursive: true });
	const js = compile(readFileSync(join(HERE, '../src/Node.svelte'), 'utf8'), {
		generate: 'server',
		filename: 'Node.svelte',
	}).js.code.replace("'./Node.svelte'", "'./Node.js'");
	writeFileSync(join(DIR, 'Node.js'), js);
	Node = (await import(pathToFileURL(join(DIR, 'Node.js')).href)).default;
});
afterAll(() => rmSync(DIR, { recursive: true, force: true }));

/** what compile writes */
function html_of(source: string): string {
	const tree = new TreeBuilder(128);
	new PFMParser(tree).parse(source);
	const renderer = new CursorHTMLRenderer({ cache: false });
	renderer.update(tree.get_buffer(), source);
	return renderer.html.trim();
}

/** Node.svelte on the server, less the comments svelte writes */
function node_html(props: Record<string, unknown>): string {
	return render(Node, { props })
		.body.replace(/<!--[^]*?-->/g, '')
		.trim();
}

/** Node.svelte over a tree built from the wire, which has no source */
function wire(source: string, props?: Record<string, unknown>): string {
	const emitter = new WireEmitter();
	const parser = new PFMParser(emitter);
	const stream = new PluginStream();
	parser.init();
	for (let i = 0; i < source.length; i += 7) {
		emitter.set_source(source.slice(0, i + 7));
		parser.feed(source.slice(i, i + 7));
		stream.apply(emitter.flush());
	}
	emitter.set_source(source);
	parser.finish();
	stream.apply(emitter.flush());
	return node_html({ buf: stream.buffer, idx: 0, source: '', ...props });
}

/** Node.svelte over a tree a TreeBuilder made, which reads the source */
function direct(source: string, props?: Record<string, unknown>): string {
	const tree = new TreeBuilder(128);
	new PFMParser(tree).parse(source);
	return node_html({ buf: tree.get_buffer(), idx: 0, source, ...props });
}

/** svelte leaves > and " in text as they are, the same text to a browser */
function shown(html: string): string {
	return html.replace(/&gt;/g, '>').replace(/&quot;/g, '"');
}

const TREES = [
	['over the wire', wire],
	['over a TreeBuilder', direct],
] as const;

describe.each(TREES)('Node.svelte draws what compile writes, %s', (_, node) => {
	test('character references in text', () => {
		const source = 'a &amp; b &copy; c &#65; d &#x1F600; e &lt;b&gt;\n';
		expect(html_of(source)).toBe(
			'<p>a &amp; b &copy; c &#65; d &#x1F600; e &lt;b&gt;</p>'
		);
		expect(node(source)).toBe(html_of(source));
	});

	test('what is no character reference stays text', () => {
		const source = 'AT&T &copy x &#65 y &#xZZ; <b> &notit; &ampx; "q"\n';
		expect(html_of(source)).toBe(
			'<p>AT&amp;T &amp;copy x &amp;#65 y &amp;#xZZ; &lt;b&gt; &amp;notit; &amp;ampx; &quot;q&quot;</p>'
		);
		expect(shown(node(source))).toBe(shown(html_of(source)));
	});

	test('a name no browser knows is the same text, written without the escape', () => {
		expect(html_of('a &foo; b\n')).toBe('<p>a &amp;foo; b</p>');
		expect(node('a &foo; b\n')).toBe('<p>a &foo; b</p>');
	});

	test('text with markup around a reference is not html', () => {
		const out = node('\\<img src=x onerror=alert(1)> &amp; "q"\n');
		expect(out).toBe(
			'<p>&lt;img src=x onerror=alert(1)&gt; &amp; &quot;q&quot;</p>'
		);
	});

	test('every named reference, and every longer name that starts as one', () => {
		const names = readFileSync(join(HERE, '../src/entities.ts'), 'utf8')
			.split('`')[1]
			.trim()
			.split(/\s+/);
		expect(names.length).toBe(2125);
		const words: string[] = [];
		for (const name of names) {
			words.push('&' + name + ';');
			// a browser reads a name such as not in the front of a longer one
			for (const tail of ['x', 'it', '1']) {
				if (!is_entity_name(name + tail)) words.push('&' + name + tail + ';');
			}
		}
		// what a browser would not read either way may differ
		const known = (html: string) =>
			html.replace(/&amp;([A-Za-z][A-Za-z0-9]+;)/g, '&$1');
		for (let i = 0; i < words.length; i += 500) {
			const source = words.slice(i, i + 500).join(' ') + '\n';
			const written = html_of(source);
			const drawn = node(source);
			expect(known(drawn)).toBe(known(written));
			// each name a browser reads in front of a longer one is escaped
			for (const word of written.match(/&amp;[A-Za-z0-9]+;/g) ?? []) {
				if (LEGACY.some((name) => word.startsWith('&amp;' + name)))
					expect(drawn).toContain(word);
			}
		}
	});

	test('character references in the attributes of typed html', () => {
		const source =
			'<span title="a &amp; b &lt;c&gt; &quot;d&quot; &#65;&#x42;&apos;">s</span>\n';
		expect(html_of(source)).toContain(
			'title="a &amp; b &lt;c&gt; &quot;d&quot; &#65;&#x42;&apos;"'
		);
		expect(node(source)).toContain(
			'<span title="a &amp; b &lt;c> &quot;d&quot; AB\'">s</span>'
		);
	});

	test('an ampersand that starts no reference in an attribute', () => {
		const source = '<a href="/?a=1&b=2&amp;c=3">s</a>\n';
		expect(html_of(source)).toContain('href="/?a=1&b=2&amp;c=3"');
		expect(node(source)).toContain('href="/?a=1&amp;b=2&amp;c=3"');
	});

	test('a fence writes its language as the class, not its meta', () => {
		const source = '```js title="x" {1,3}\nlet a = 1;\n```\n';
		expect(html_of(source)).toBe(
			'<pre><code class="language-js">let a = 1;</code></pre>'
		);
		expect(node(source)).toBe(html_of(source));
	});

	test('a fence with a language alone and one with none', () => {
		for (const source of ['```js\na\n```\n', '```\na\n```\n'])
			expect(node(source)).toBe(html_of(source));
	});
});

test('a character reference in a footnote', () => {
	const source = 'text[^a]\n\n[^a]: note &copy; here\n';
	const tree = new TreeBuilder(128);
	new PFMParser(tree).parse(source);
	const renderer = new ComponentRenderer();
	const blocks = renderer.update(tree.get_buffer(), source);
	const html = blocks
		.map((block) =>
			node_html({
				buf: tree.get_buffer(),
				idx: block.idx,
				source,
				footnotes: renderer.footnotes,
			})
		)
		.join('');
	expect(html).toContain('note &copy; here');
});

// the names html reads without a semicolon, from character-entities-legacy 3.0.0
const LEGACY = (
	'AElig AMP Aacute Acirc Agrave Aring Atilde Auml COPY Ccedil ETH Eacute ' +
	'Ecirc Egrave Euml GT Iacute Icirc Igrave Iuml LT Ntilde Oacute Ocirc ' +
	'Ograve Oslash Otilde Ouml QUOT REG THORN Uacute Ucirc Ugrave Uuml Yacute ' +
	'aacute acirc acute aelig agrave amp aring atilde auml brvbar ccedil cedil ' +
	'cent copy curren deg divide eacute ecirc egrave eth euml frac12 frac14 ' +
	'frac34 gt iacute icirc iexcl igrave iquest iuml laquo lt macr micro ' +
	'middot nbsp not ntilde oacute ocirc ograve ordf ordm oslash otilde ouml ' +
	'para plusmn pound quot raquo reg sect shy sup1 sup2 sup3 szlig thorn ' +
	'times uacute ucirc ugrave uml uuml yacute yen yuml'
).split(' ');
