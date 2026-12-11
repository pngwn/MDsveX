import { compile as svelte_compile } from 'svelte/compiler';
import { describe, expect, test } from 'vitest';

import { compile } from '../src/main';

function rejected(code: string): { code: string; at: string } {
	try {
		svelte_compile(code, { filename: 'doc.svelte' });
	} catch (error) {
		const found = error as { code: string; position: [number, number] };
		const at = found.position[0] - 1;
		return { code: found.code, at: code.slice(at, at + 7) };
	}
	throw new Error('svelte compiled it');
}

describe('a close token of another name than its block', () => {
	test('is written as it was, so svelte reports it', () => {
		const { code } = compile('{#if a}\nx\n{/each}\n{/if}\n');
		expect(code).toBe('{#if a}\n<p>x\n{/each}</p>{/if}');
		expect(rejected(code)).toEqual({
			code: 'block_unexpected_close',
			at: '{/each}',
		});
	});

	test('two blocks closed in the wrong order do not compile', () => {
		const { code } = compile(
			'{#if ready}\n{#each items as item}\n{item}\n{/if}\n{/each}\n'
		);
		expect(code).toContain('{item}\n{/if}</p>{/each}');
		expect(rejected(code).code).toBe('block_unexpected_close');
	});

	test('two blocks closed in order compile', () => {
		const { code } = compile(
			'{#if ready}\n{#each items as item}\n{item}\n{/each}\n{/if}\n'
		);
		expect(code).toBe(
			'{#if ready}\n{#each items as item}\n<p>{item}</p>{/each}{/if}'
		);
		expect(() =>
			svelte_compile(code, { filename: 'doc.svelte' })
		).not.toThrow();
	});
});

describe('a block opened and closed on one line', () => {
	test.each([
		[
			'{#each [1,2] as i}<i>{i}</i>{/each}',
			'{#each [1,2] as i}\n<i>{i}</i>{/each}',
		],
		['{#if a}<b>x</b>{/if}', '{#if a}\n<b>x</b>{/if}'],
		['{#if a}x{/if}', '{#if a}\n<p>x</p>{/if}'],
		['{#each [1,2] as i}{i}{/each}', '{#each [1,2] as i}\n<p>{i}</p>{/each}'],
		[
			'{#if a}x{:else if b}y{:else}z{/if}',
			'{#if a}\n<p>x</p>{:else if b}\n<p>y</p>{:else}\n<p>z</p>{/if}',
		],
		[
			'{#await p}w{:then v}{v}{:catch e}{e}{/await}',
			'{#await p}\n<p>w</p>{:then v}\n<p>{v}</p>{:catch e}\n<p>{e}</p>{/await}',
		],
		['{#key k}x{/key}', '{#key k}\n<p>x</p>{/key}'],
		['{#snippet s()}x{/snippet}', '{#snippet s()}\n<p>x</p>{/snippet}'],
		['{#if a}{#if b}x{/if}{/if}', '{#if a}\n{#if b}\n<p>x</p>{/if}{/if}'],
		['{#if a}x{/if} after', '{#if a}\n<p>x</p>{/if}<p>after</p>'],
		['{#if a}x{/if}\nnext', '{#if a}\n<p>x</p>{/if}<p>next</p>'],
		['{#if a}\nx {/if}', '{#if a}\n<p>x </p>{/if}'],
		['{#if a}*x{/if}', '{#if a}\n<p>*x</p>{/if}'],
		['{#if a}x {#if b}y{/if} z{/if}', '{#if a}\n<p>x {#if b}y{/if} z</p>{/if}'],
		['{#if a}# h {/if}', '{#if a}\n<h1>h </h1>{/if}'],
		['- {#if a}x{/if}', '<ul>\n<li>{#if a}\n<p>x</p>{/if}</li>\n\n</ul>'],
	])('%j closes once', (source, expected) => {
		const { code } = compile(source);
		expect(code).toBe(expected);
		expect(() =>
			svelte_compile(code, { filename: 'doc.svelte' })
		).not.toThrow();
	});
});
