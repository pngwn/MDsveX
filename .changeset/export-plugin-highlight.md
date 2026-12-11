---
'mdsvex': minor
---

`mdsvex` now exports `create_plugin_highlight`, which takes the `highlight` options of the Vite plugin, `twoslash` included, and returns the highlight config the plugin builds from them. A tool that calls `compile` itself can now highlight fences as the plugin does without copying its setup. It runs in Node, so `mdsvex/highlight` stays light for the browser. `PluginHighlightOptions` is now also exported from `mdsvex/highlight`.
