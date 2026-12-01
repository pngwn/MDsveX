---
'@mdsvex/parse': patch
---

`ctx.set` and `ctx.add` copy plugin data faster. The path that a `PluginDataError` names, such as `headings[2].id`, is now built only when a value can not be copied, not for every key of every value. A compile with `@mdsvex/plugin-toc` is about 4% faster.
