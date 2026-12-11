---
'@mdsvex/parse': minor
'mdsvex': minor
---

A plugin can add fields to the `metadata` export of a page with `ctx.metadata(key, value)`. A key the frontmatter has, or that two plugins write, fails the compile with an error that names the key. Pages whose plugins add no field compile exactly as before.
