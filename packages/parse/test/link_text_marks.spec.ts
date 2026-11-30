import { describe, expect, test } from 'vitest';

import { parse_markdown_svelte } from '../src/main';
import { every_path } from './stream_shape';
import { inline_shape } from './utils';

/** the shape whole and fed in chunks of one to three, each the same */
const shape = (input: string): string => {
	const whole = inline_shape(input);
	for (const chunk of [1, 2, 3]) {
		expect(inline_shape(input, chunk), `fed ${chunk}`).toBe(whole);
	}
	every_path(input + '\n');
	return whole;
};

const link_attrs = (input: string): Record<string, unknown> => {
	const { nodes } = parse_markdown_svelte(input + '\n');
	const paragraph = nodes.get_node(nodes.get_node().children[0]);
	return nodes.get_node(paragraph.children[0]).metadata;
};

describe('a mark left open in link text', () => {
	test.each<[string, string]>([
		['[~/dir](https://example.com)', 'link("~/dir")'],
		['[see *this link](https://example.com)', 'link("see " "*this link")'],
		['[see _this link](https://example.com)', 'link("see " "_this link")'],
		['[a ~~b link](https://example.com)', 'link("a " "~~b link")'],
		['[a ^b link](https://example.com)', 'link("a " "^b link")'],
		['[a **b link](https://example.com)', 'link("a " "**b link")'],
		['![a ~/toolbox window](./x.png)', 'image("a " "~/toolbox window")'],
		['![see *this](./x.png)', 'image("see " "*this")'],
		['![a ^b](./x.png)', 'image("a " "^b")'],
	])('%s', (input, expected) => {
		expect(shape(input)).toBe(expected);
	});

	test('the link keeps its destination', () => {
		expect(link_attrs('[~/dir](https://example.com)').href).toBe(
			'https://example.com'
		);
		expect(link_attrs('![a ~/toolbox window](./x.png)').src).toBe('./x.png');
		expect(link_attrs('[a *b](<c d> "t")')).toMatchObject({
			href: 'c d',
			title: 't',
		});
	});

	test('beside a mark that closes', () => {
		expect(shape('[*a* *b](c)')).toBe('link(strong_emphasis("a") " " "*b")');
		expect(shape('[*a* ~b ~~c~~](d)')).toBe(
			'link(strong_emphasis("a") " " "~" "b " strikethrough("c"))'
		);
		expect(shape('[_a ~b~](c)')).toBe('link("_" "a " subscript("b"))');
	});

	test('nested in another mark left open', () => {
		expect(shape('[*a ~b](c)')).toBe('link("*" "a " "~b")');
		expect(shape('[*a ~~b ^c](d)')).toBe('link("*" "a " "~~" "b " "^c")');
	});

	test('the link ends before a mark could close past it', () => {
		expect(shape('[a *b](c) d*')).toBe('link("a " "*b") " d" "*"');
		expect(shape('[a ~b](c)~')).toBe('link("a " "~b") "~"');
		expect(shape('[**a](b)**')).toBe('link("**a") "*" "*"');
	});

	test('a reference link, full and collapsed', () => {
		const source = '[a *b][ref] and [c ~d][]\n\n[ref]: /u\n[c ~d]: /v';
		const { nodes } = parse_markdown_svelte(source + '\n');
		const paragraph = nodes.get_node(nodes.get_node().children[0]);
		const [first, , second] = paragraph.children.map((id) =>
			nodes.get_node(id)
		);
		expect(first.kind).toBe('link');
		expect(first.metadata.href).toBe('/u');
		expect(second.kind).toBe('link');
		expect(second.metadata.href).toBe('/v');
		expect(shape('[a *b][ref]')).toBe('link("a " "*b")');
	});

	test('an image in the link text', () => {
		expect(shape('[*a ![b ~c](d)](e)')).toBe('link("*" "a " image("b " "~c"))');
	});

	test('in a table cell', () => {
		const source = '| [a *b](c) |\n|---|\n| ![x ~y](z) |';
		expect(inline_shape(source)).toBe(
			'table_header(table_cell(link("a " "*b"))) table_row(table_cell(image("x " "~y")))'
		);
		every_path(source + '\n');
	});

	test('inline directive text', () => {
		expect(shape(':name[a *b] c')).toBe('directive_inline("a " "*b") " c"');
		expect(shape(':name[a ~b](k=v)')).toBe('directive_inline("a " "~b")');
	});
});

describe('a mark in brackets that are no link', () => {
	test.each<[string, string]>([
		['[a *b] c*', '"[" "a " strong_emphasis("b" "] c")'],
		['[a *b] (c) d*', '"[" "a " strong_emphasis("b" "] (c) d")'],
		['[a *b](c d*', '"[" "a " strong_emphasis("b" "](c d")'],
		[
			'[a *b][^x] c*',
			'"[" "a " strong_emphasis("b" "]" footnote_reference() " c")',
		],
		['[a *b]', '"[" "a " "*" "b" "]"'],
		['[a ~b', '"[" "a " "~b"'],
	])('%s', (input, expected) => {
		expect(shape(input)).toBe(expected);
	});
});

describe('a mark left open outside link text', () => {
	test.each<[string, string]>([
		['see *this text', '"see " "*this text"'],
		['[home ~ dir](https://example.com)', 'link("home " "~ dir")'],
		['Open ~/toolbox in a tab.', '"Open " "~/toolbox in a tab."'],
	])('%s', (input, expected) => {
		expect(shape(input)).toBe(expected);
	});
});
