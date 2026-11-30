import { describe, expect, it } from 'vitest';

import { PFMParser } from '../src/main';
import { TreeBuilder } from '../src/tree_builder';
import { type NodeBuffer, kind_to_string } from '../src/utils';

const NONE = 0xffffffff;
/** a parse that never stops opens nodes without end */
const NODE_CAP = 500;

function print(nodes: NodeBuffer, source: string, index = 0): string {
	const kind = kind_to_string(nodes.kind_at(index));
	if (kind === 'text') {
		const stored = nodes._strings[index];
		return JSON.stringify(
			stored ??
				source.slice(nodes.value_start_at(index), nodes.value_end_at(index))
		);
	}
	const kids: string[] = [];
	for (let child = nodes.first_child_at(index); child !== NONE; ) {
		if (kind_to_string(nodes.kind_at(child)) !== 'line_break')
			kids.push(print(nodes, source, child));
		const next = nodes.next_at(child);
		child = next !== NONE && nodes.parent_at(next) === index ? next : NONE;
	}
	return kids.length === 0 ? kind : `${kind}(${kids.join(' ')})`;
}

/** the tree of a whole parse, or of a char at a time feed, neighbouring text joined */
function tree_of(source: string, fed: boolean): string {
	const tree = new TreeBuilder(64);
	let nodes = 0;
	for (const method of ['open', 'leaf'] as const) {
		const call = tree[method].bind(tree) as (...args: unknown[]) => void;
		(tree as unknown as Record<string, unknown>)[method] = (
			...args: unknown[]
		) => {
			if (++nodes > NODE_CAP) throw new Error('the parse does not stop');
			call(...args);
		};
	}
	const parser = new PFMParser(tree);
	if (fed) {
		parser.init();
		for (const ch of source) parser.feed(ch);
		parser.finish();
	} else parser.parse(source);
	let out = print(tree.get_buffer(), source);
	for (;;) {
		const next = out.replace(
			/"((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)"/g,
			'"$1$2"'
		);
		if (next === out) return out;
		out = next;
	}
}

const CASES: [string, string][] = [
	[
		'> ::::n[__\\\n]  \n> Body _x_\n> \n> more\n> :::\n\nafter\n',
		'root(block_quote(paragraph("::::n[__\\\\")) paragraph("]  ") block_quote(paragraph("Body " emphasis("x")) paragraph("more") paragraph(":::")) paragraph("after"))',
	],
	[
		'> ::n[a\\\n]\n',
		'root(block_quote(paragraph("::n[a\\\\")) paragraph("]"))',
	],
	[
		'> ::n[a\\\n> b\\\nc]\n',
		'root(block_quote(paragraph("::n[a" hard_break "b\\\\")) paragraph("c]"))',
	],
	[
		'- > ::n[a\\\n  b]\n',
		'root(list(list_item(block_quote(paragraph("::n[a\\\\")) "b]")))',
	],
	[
		'> ::n[a\\\n> b]\n',
		'root(block_quote(directive_leaf(directive_label("a" hard_break "b"))))',
	],
	[
		'> ::n[a\\\n> b\\\n> c]\n> next\n',
		'root(block_quote(directive_leaf(directive_label("a" hard_break "b" hard_break "c")) paragraph("next")))',
	],
	[
		'> :::n[a\\\n> b](k=1)\n> Body\n> :::\n',
		'root(block_quote(directive_container(directive_label("a" hard_break "b") paragraph("Body"))))',
	],
	[
		'> - ::n[a\\\n>   b]\n',
		'root(block_quote(list(list_item(directive_leaf(directive_label("a" hard_break "b"))))))',
	],
	[
		'- > ::n[a\\\n  > b]\n',
		'root(list(list_item(block_quote(directive_leaf(directive_label("a" hard_break "b"))))))',
	],
	[
		'::n[a\\\n# b]\n',
		'root(directive_leaf(directive_label("a" hard_break "# b")))',
	],
	[
		'- ::n[a\\\n  b]\n',
		'root(list(list_item(directive_leaf(directive_label("a" hard_break "b")))))',
	],
];

describe('a block directive label a backslash carries over a line end', () => {
	for (const [source, tree] of CASES) {
		it(`stops and reads the next line in its block quote: ${JSON.stringify(source)}`, () => {
			expect(tree_of(source, false)).toBe(tree);
			expect(tree_of(source, true)).toBe(tree);
		});
	}
});
