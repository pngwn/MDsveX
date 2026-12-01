---
'mdsvex': minor
'@mdsvex/render': minor
'@mdsvex/parse': minor
---

A document can now be rendered at runtime in one call, with no `compile` and no Svelte compiler. `mdsvex/Markdown.svelte` is a component that takes a `source` string, or a string that grows with `streaming`, or an async iterable of chunks. `mdsvex/runtime` has `render_html` and `render_html_async` for HTML with no Svelte, `HtmlStream` for HTML that arrives in pieces, and `MarkdownStream`, which the component is built on. All of them take `heading_ids`, `smart_punctuation` and `plugins` as `compile` does. The `Node` component of `@mdsvex/render` takes a `text` prop for the text of a text node, and `HeadingIds` in `@mdsvex/parse` has `extend` for a source that grows.
