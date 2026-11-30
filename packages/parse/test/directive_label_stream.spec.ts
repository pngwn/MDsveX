import { describe, expect, it } from 'vitest';

import { PFMParser } from '../src/main';
import { SourceTextSource } from '../src/node_view';
import { PluginDispatcher } from '../src/plugin_dispatch';
import { TreeBuilder } from '../src/tree_builder';
import { type NodeBuffer, kind_to_string } from '../src/utils';

const NONE = 0xffffffff;

/**
 * the tree on one line, an open node has a star, a text node its value in quotes
 * line breaks are left out, meta prints the name and args of a directive
 */
function print(
	nodes: NodeBuffer,
	source: string,
	meta = false,
	index = 0
): string {
	const kind = kind_to_string(nodes.kind_at(index));
	const open = nodes.end_at(index) === NONE ? '*' : '';
	if (kind === 'text') {
		const stored = nodes._strings[index];
		const start = nodes.value_start_at(index);
		const end = nodes.value_end_at(index);
		const value = stored ?? (end > start ? source.slice(start, end) : '');
		return `"${value}"${open}`;
	}
	let out = kind + open;
	if (meta) {
		const data = nodes.metadata_at(index);
		if (data && 'name' in data) out += ` ${data.name}`;
		if (data && 'args' in data) out += ` ${JSON.stringify(data.args)}`;
	}
	const kids: string[] = [];
	for (let child = nodes.first_child_at(index); child !== NONE; ) {
		if (kind_to_string(nodes.kind_at(child)) !== 'line_break')
			kids.push(print(nodes, source, meta, child));
		const next = nodes.next_at(child);
		child = next !== NONE && nodes.parent_at(next) === index ? next : NONE;
	}
	return kids.length === 0 ? out : `${out}(${kids.join(' ')})`;
}

/** the tree after each char, as a page that calls show_open_text draws it */
function steps(source: string): string[] {
	const tree = new TreeBuilder(64);
	const parser = new PFMParser(tree);
	parser.init();
	const out: string[] = [];
	for (let n = 0; n < source.length; n++) {
		tree.hide_open_text();
		parser.feed(source[n]);
		const so_far = source.slice(0, n + 1);
		tree.show_open_text(so_far);
		out.push(print(tree.get_buffer(), so_far));
	}
	return out;
}

function batch(source: string): string {
	const tree = new TreeBuilder(64);
	new PFMParser(tree).parse(source);
	return print(tree.get_buffer(), source, true);
}

/** fed in the chunks given, or a char at a time */
function streamed(source: string, cuts?: number[]): string {
	const tree = new TreeBuilder(64);
	const parser = new PFMParser(tree);
	parser.init();
	if (cuts === undefined) for (const ch of source) parser.feed(ch);
	else {
		let from = 0;
		for (const cut of [...cuts, source.length]) {
			if (cut > from) parser.feed(source.slice(from, cut));
			from = Math.max(from, cut);
		}
	}
	parser.finish();
	return print(tree.get_buffer(), source, true);
}

/** joins neighbouring text, a feed and a whole parse split text around a revoke at different chars */
function merged(printed: string): string {
	let out = printed;
	for (;;) {
		const next = out.replace(/"([^"]*)" "([^"]*)"/g, '"$1$2"');
		if (next === out) return out;
		out = next;
	}
}

describe('the label of a block directive in a stream', () => {
	it('grows a char at a time in a container', () => {
		const got = steps(':::step[Make it]\nBody\n:::\n');
		expect(got.slice(0, 8)).toEqual(new Array(8).fill('root*'));
		expect(got.slice(8, 15)).toEqual([
			'root*(directive_container*(directive_label*("M"*)))',
			'root*(directive_container*(directive_label*("Ma"*)))',
			'root*(directive_container*(directive_label*("Mak"*)))',
			'root*(directive_container*(directive_label*("Make"*)))',
			'root*(directive_container*(directive_label*("Make"*)))',
			'root*(directive_container*(directive_label*("Make i"*)))',
			'root*(directive_container*(directive_label*("Make it"*)))',
		]);
		expect(got[15]).toBe(
			'root*(directive_container*(directive_label("Make it")))'
		);
		expect(got[16]).toBe(got[15]);
		expect(got[17]).toBe(
			'root*(directive_container*(directive_label("Make it") paragraph*("B"*)))'
		);
	});

	it('grows a char at a time in a leaf', () => {
		const got = steps('::rule[Make it]\n\nNext\n');
		expect(got[7]).toBe('root*(directive_leaf*(directive_label*("M"*)))');
		expect(got[13]).toBe(
			'root*(directive_leaf*(directive_label*("Make it"*)))'
		);
		expect(got[14]).toBe('root*(directive_leaf*(directive_label("Make it")))');
		expect(got[15]).toBe('root*(directive_leaf(directive_label("Make it")))');
	});

	it('has its name from the first char and its args at the line end', () => {
		const source = ':::step[Go](n=1)\nBody\n';
		const tree = new TreeBuilder(64);
		const parser = new PFMParser(tree);
		parser.init();
		parser.feed(source.slice(0, 9));
		expect(print(tree.get_buffer(), source, true)).toBe(
			'root*(directive_container* step(directive_label*(""*)))'
		);
		parser.feed(source.slice(9, 16));
		expect(print(tree.get_buffer(), source, true)).toBe(
			'root*(directive_container* step(directive_label("Go")))'
		);
		parser.feed(source.slice(16, 17));
		expect(print(tree.get_buffer(), source, true)).toBe(
			'root*(directive_container* step {"n":"1"}(directive_label("Go")))'
		);
	});

	it('never shows the bracket or the argument list', () => {
		const got = steps(':::step[Go](n=1, kind=tip)  \nBody\n');
		for (const step of got.slice(0, 28)) {
			for (const [, text] of step.matchAll(/"([^"]*)"/g))
				expect('Go').toContain(text);
		}
		expect(got[9]).toBe('root*(directive_container*(directive_label*("Go"*)))');
		for (let i = 10; i < 28; i++) {
			expect(got[i]).toBe('root*(directive_container*(directive_label("Go")))');
		}
	});

	it('shows marks in the label as a paragraph does', () => {
		const got = steps(':::step[Make _the_ batter]\n');
		expect(got.slice(13, 18)).toEqual([
			'root*(directive_container*(directive_label*("Make ")))',
			'root*(directive_container*(directive_label*("Make " emphasis*("t"*))))',
			'root*(directive_container*(directive_label*("Make " emphasis*("th"*))))',
			'root*(directive_container*(directive_label*("Make " emphasis*("the"*))))',
			'root*(directive_container*(directive_label*("Make " emphasis*("the"))))',
		]);
		expect(got[24]).toBe(
			'root*(directive_container*(directive_label*("Make " emphasis("the") " batter"*)))'
		);
		expect(got[25]).toBe(
			'root*(directive_container*(directive_label("Make " emphasis("the") " batter")))'
		);
	});

	it('holds a code span until its closing backticks', () => {
		const got = steps(':::step[a `b` c]\n');
		expect(got[10]).toBe('root*(directive_container*(directive_label*("a"*)))');
		expect(got[11]).toBe(got[10]);
		expect(got[14]).toBe(
			'root*(directive_container*(directive_label*("a " code_span " c"*)))'
		);
	});

	it('takes the guess back when the bracket never closes', () => {
		const source = ':::step[Make it\nBody\n';
		const got = steps(source);
		expect(got[14]).toBe(
			'root*(directive_container*(directive_label*("Make it"*)))'
		);
		expect(got[15]).toBe(
			'root*(paragraph*("::" directive_inline*("Make it"*)))'
		);
		expect(streamed(source)).toBe(batch(source));
	});

	it('takes the guess back when text follows the bracket', () => {
		const source = ':::step[Make _it_] now\n';
		const got = steps(source);
		expect(got[17]).toBe(
			'root*(directive_container*(directive_label("Make " emphasis("it"))))'
		);
		expect(got[18]).toBe(got[17]);
		expect(got[19]).toBe(
			'root*(paragraph*("::" directive_inline("Make " emphasis("it")) " n"*))'
		);
		expect(streamed(source)).toBe(batch(source));
	});

	it('takes the guess back when the input ends in the label', () => {
		const source = '::rule[Make *it';
		expect(streamed(source)).toBe(batch(source));
		expect(streamed(source, [9])).toBe(batch(source));
	});

	it('draws nothing early for a label that is empty or missing', () => {
		for (const step of steps(':::step[]').concat(steps(':::step')))
			expect(step).toBe('root*');
	});

	it('gives the same tree as a whole parse', () => {
		const sources = [
			':::step[Make it]\nBody\n:::\n',
			':::step[Make it](n=1)\nBody\n:::\n',
			'::rule[Make it]\n\nNext\n',
			'::rule[ spaced out ]\n',
			':::step[Make *the* batter]\nBody\n:::\n',
			':::step[a **b** _c_ ~d~ ^e^ `f` g]\nBody\n:::\n',
			':::step[a [b] c]\n:::\n',
			':::step[a \\] b]\n:::\n',
			':::step[a `]` b]\n:::\n',
			':::step[a ` b]\n:::\n',
			':::step[a :b[c](d=1) e]\n:::\n',
			':::step[a <b>c</b> {d} $e$]\n:::\n',
			':::step[*open]\n:::\n',
			':::step[a](bad\nBody\n',
			':::step[a] b\n',
			':::step[a\nb]\n',
			'> :::step[Make it]\n> Body\n> :::\n\nAfter\n',
			'> ::rule[Make it]\n> more\n\nAfter\n',
			'- ::rule[Make it]\n- two\n',
			'- :::step[Make it]\n  Body\n  :::\n- two\n',
			'> :::step[Make it\n> Body\n',
			':::outer\n:::step[Make it]\nBody\n:::\n:::\n',
			'::::outer[One *two*]\n:::step[Three]\nBody\n:::\n::::\n',
			'Para\n:::step[Make it]\nBody\n:::\n',
			'<div>\n\n:::step[Make it]\nBody\n:::\n\n</div>\n',
			'::::n[![</b>[<b>*] \nBody _x_\n',
			'1. :::n[ ^</b>:i[z]:x[<b>]\n   Body\n   ::::\n',
			'<i>a\n:::n[b</i>c <b>d\ne</b>\n',
		];
		for (const source of sources) {
			const whole = merged(batch(source));
			expect(merged(streamed(source)), source).toBe(whole);
			for (let cut = 1; cut < source.length; cut++) {
				expect(merged(streamed(source, [cut])), `${source} cut at ${cut}`).toBe(
					whole
				);
			}
		}
	});

	it('waits for the line end when plugins run', () => {
		const source = ':::step[Make it]\n';
		const dispatcher = new PluginDispatcher(
			[{ directive_container: { step: { parse() {} } } }],
			new SourceTextSource(source)
		);
		const tree = new TreeBuilder(64, dispatcher);
		const parser = new PFMParser(tree);
		parser.init();
		parser.feed(source.slice(0, -1));
		expect(print(tree.get_buffer(), source)).toBe('root*');
		parser.feed('\n');
		expect(print(tree.get_buffer(), source)).toBe(
			'root*(directive_container*(directive_label("Make it")))'
		);
	});
});
