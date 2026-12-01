<script lang="ts">
	import Markdown from 'mdsvex/Markdown.svelte';
	import { onDestroy } from 'svelte';

	const TEXT = `This text was *never compiled*. It is "parsed" as it arrives -- a few characters at a time -- and each block is drawn once it changes...

- a list item with \`code\`
- a [link](/docs/reference/packages) and a footnote[^1]

| option | on |
| --- | --- |
| \`smart_punctuation\` | "yes" |

[^1]: Numbered and collected as on a compiled page.
`;

	let source = $state(TEXT);
	let streaming = $state(false);
	let smart = $state(true);
	let timer: ReturnType<typeof setInterval> | undefined;

	function play() {
		clearInterval(timer);
		let at = 0;
		source = '';
		streaming = true;
		timer = setInterval(() => {
			at += 4;
			source = TEXT.slice(0, at);
			if (at < TEXT.length) return;
			streaming = false;
			clearInterval(timer);
		}, 30);
	}

	onDestroy(() => clearInterval(timer));
</script>

<div class="demo">
	<p class="controls">
		<button type="button" onclick={play}>Stream it again</button>
		<label><input type="checkbox" bind:checked={smart} /> <code>smart_punctuation</code></label>
	</p>
	<div class="page" aria-live="off">
		<Markdown {source} {streaming} smart_punctuation={smart} />
	</div>
</div>

<style>
	.demo {
		margin-block: 1.5rem;
		border: 1px solid var(--quiet-line);
	}
	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.25rem;
		margin: 0;
		padding: 0.6rem 1rem;
		border-bottom: 1px solid var(--quiet-line);
		font-family: var(--face-mono);
		font-size: 0.8125rem;
	}
	button {
		font: inherit;
		color: var(--paper);
		background: var(--ink);
		border: 0;
		padding: 0.3rem 0.7rem;
		cursor: pointer;
	}
	label {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		color: var(--quiet);
	}
	.page {
		min-height: 16rem;
		padding: 0.25rem 1rem 1rem;
	}
</style>
