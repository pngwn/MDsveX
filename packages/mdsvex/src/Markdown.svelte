<script lang="ts">
	import type { DirectiveTable, ParsePlugin } from '@mdsvex/parse';
	import type { Highlight, MathRenderer } from '@mdsvex/render/component';
	import Node from '@mdsvex/render/Node.svelte';
	// by the name of the package, this file ships as source and that one built
	import { MarkdownStream } from 'mdsvex/runtime';
	import type { RuntimeOptions } from 'mdsvex/runtime';
	import { onDestroy } from 'svelte';
	import type { Component } from 'svelte';

	type ComponentMap = Record<string, Component<any>>;

	let {
		source = '',
		streaming = false,
		components,
		component_mode = 'all',
		directives,
		highlight,
		math,
		plugins,
		directive_handlers,
		heading_ids,
		smart_punctuation,
	}: {
		/**
		 * the document, a string is all of it, or with streaming what has
		 * arrived of it, an async iterable gives its pieces and is read once,
		 * in the browser only
		 */
		source?: string | AsyncIterable<string>;
		/** the string is not complete, it grows at its end, false once the last piece is in */
		streaming?: boolean;
		/** a component for an element by its tag, with the props a replacement gets in a compiled document */
		components?: ComponentMap;
		/** markdown keeps the lowercase html in the source as elements, as the option of compile */
		component_mode?: 'markdown' | 'all';
		/** a component for a directive by its name, args are its props, label and children snippets */
		directives?: ComponentMap;
		/** highlights code fences, takes what the highlight option of compile takes */
		highlight?: Highlight | false | null;
		/** renders math fences and inline math, takes what the math option of compile takes */
		math?: MathRenderer | false | null;
		/** as compile takes them, other plugins start the document again */
		plugins?: ParsePlugin[];
		directive_handlers?: DirectiveTable[];
		/** as the option of compile */
		heading_ids?: RuntimeOptions['heading_ids'];
		/** as the option of compile */
		smart_punctuation?: RuntimeOptions['smart_punctuation'];
	} = $props();

	const options = (): RuntimeOptions => ({
		plugins,
		directive_handlers,
		heading_ids,
		smart_punctuation,
	});

	const doc = new MarkdownStream(options());

	const view = () => ({
		buf: doc.buffer,
		source: doc.source,
		blocks: doc.blocks,
		footnotes: doc.footnotes,
		generation: doc.generation,
		data: doc.data,
	});

	// here and not in the effect, so a string is drawn on the server too
	// svelte-ignore state_referenced_locally
	if (typeof source === 'string') doc.set(source, streaming);

	let shown = $state.raw(view());
	doc.on_change(() => {
		shown = view();
	});

	// what a component reads from the context, the same key a compiled document sets
	const plugin_data = {
		get current() {
			return shown.data;
		},
	};

	// ahead of the source, other options write again what is written
	$effect(() => doc.configure(options()));

	$effect(() => {
		const from = source;
		const open = streaming;
		if (typeof from === 'string') {
			doc.set(from, open);
			return;
		}
		let stopped = false;
		doc.reset();
		(async () => {
			for await (const chunk of from) {
				// leaving the loop returns the iterator, which cancels a body
				if (stopped) return;
				doc.write(chunk);
			}
			if (!stopped) await doc.end();
		})();
		return () => {
			stopped = true;
		};
	});

	onDestroy(() => doc.destroy());
</script>

{#if shown.buf !== null}
	{#key shown.generation}
		{#each shown.blocks as block (block.idx)}
			{#key block.v}
				<Node
					buf={shown.buf}
					idx={block.idx}
					source={shown.source}
					{components}
					{component_mode}
					{directives}
					{plugin_data}
					{highlight}
					{math}
					footnotes={shown.footnotes}
					text={doc.text}
				/>
			{/key}
		{/each}
	{/key}
{/if}
