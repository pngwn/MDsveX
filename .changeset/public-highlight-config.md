---
'mdsvex': minor
'@mdsvex/render': patch
---

`HighlightConfig`, the `highlight` option of `compile` and `compile_async`, is now public and documented, so an integration can write its own config and rely on it. `mdsvex/highlight` now exports `HighlightContext`, `HighlightedBlock`, `HighlightedCode`, `HighlightWarning` and `HighlightWarningCode`, and `block`, `inline` and every member of the context (`filename`, `unknown_language`, `warn`, `open`) are documented. Nothing changes at runtime.
