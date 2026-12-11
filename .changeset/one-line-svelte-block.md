---
'@mdsvex/parse': patch
'mdsvex': patch
---

A Svelte block opened at the start of a line and closed on that same line, such as `{#if a}x{/if}` or `{#each items as i}<i>{i}</i>{/each}`, now gets one closing tag and no longer two. A branch or close token after text on a line, such as `{:else}` in `{#if a}x{:else}y{/if}` or `{/if}` in `text {/if}`, now ends the paragraph or heading before it, as it does at the start of a line. A block opened after text on a line stays in the paragraph with its own branch and close tokens.
