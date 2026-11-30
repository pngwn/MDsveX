---
'mdsvex': patch
---

mdsvex compiles a document before any other Vite plugin transforms it, whatever their order in `plugins`. A plugin such as `@sveltejs/enhanced-img` that transforms Svelte files with `order: 'pre'` used to get the markdown, so a code block showing `<enhanced:img>` became a `<picture>`, and one with braces, such as CSS, failed the build. Images in markdown are still enhanced.
