# mdsvex for Zed

A [Zed](https://zed.dev) extension for `.svx` and `.pfm` files. It highlights with the tree-sitter grammar in `../tree-sitter` and runs `@mdsvex/language-server`, the server the VS Code extension uses.

## Layout

- `extension.toml`: the manifest. `[grammars.mdsvex]` points at this repo, a commit and `path = "language-tools/tree-sitter"`, and Zed clones that commit and compiles `src/parser.c` and `src/scanner.c` to wasm itself.
- `languages/mdsvex/config.toml`: file types, brackets, comments, list continuation
- `languages/mdsvex/highlights.scm`: Zed's capture names. Markdown constructs take the `.markup` captures Zed's own markdown uses (`title.markup`, `emphasis.markup`, `link_uri.markup` and so on), so themes style both the same. The grammar's `queries/highlights.scm` uses nvim style names Zed themes don't know.
- `languages/mdsvex/injections.scm`: a copy of the grammar's `queries/injections.scm`. Keep the two in step.
- `outline.scm`, `brackets.scm`, `overrides.scm`: the outline panel (headings, flat, since the grammar has no sections), bracket pairs, and the comment and string scopes `config.toml` brackets refer to
- `src/mdsvex.rs`: installs and starts the language server

## Language server

The extension installs `@mdsvex/language-server` from npm at the version of its `latest` tag. It checks the tag once a session and keeps the installed server when offline.

The server reads templates, components and plugins from `node_modules/.mdsvex/manifest.json`, which the Vite plugin writes when `vite dev` or `vite build` runs, or else from a `mdsvex.config.json`. A project configured only in `vite.config` has no templates in the editor until Vite has run once there. Run `editor: restart language server` afterwards.

Two things differ from Zed's defaults:

- The LSP language id is `pfm` (`language_ids` in `extension.toml`). With Zed's default, the language name, the server ignores the document.
- The server loads TypeScript from `initializationOptions.typescript.tsdk` and fails to start without it. VS Code passes its own; here it is the project's `node_modules/typescript/lib`, or else the TypeScript npm installed beside the server as its peer.

Zed settings override both:

```json
{
	"lsp": {
		"mdsvex-language-server": {
			"binary": {
				"path": "/path/to/MDsveX/language-tools/language-server/dist/server.cjs"
			},
			"initialization_options": {
				"typescript": { "tsdk": "/path/to/typescript/lib" }
			}
		}
	}
}
```

`binary.path` runs a local build of the server instead of the npm one, with `--stdio` unless `binary.arguments` says otherwise.

## Formatting

Zed formats with Prettier only for languages a user allows, and an extension can't allow it. To format `.svx` files with [`@mdsvex/prettier-plugin`](https://www.npmjs.com/package/@mdsvex/prettier-plugin), add this to Zed's settings:

```json
{
	"languages": {
		"mdsvex": {
			"prettier": {
				"allowed": true,
				"plugins": ["@mdsvex/prettier-plugin"]
			}
		}
	}
}
```

Zed installs the plugin beside its own Prettier. In a project with Prettier in its `node_modules`, Zed uses that Prettier and looks for the plugin there, so install `@mdsvex/prettier-plugin` in the project too.

## Trying it

In Zed, run `zed: install dev extension` and pick this directory. Zed compiles `src/mdsvex.rs` with the Rust it finds through rustup. Zed builds the grammar from the `rev` in `extension.toml`, so a change to the grammar shows up only after that commit is pushed and `rev` points at it. To try an unpushed grammar, set `repository` to `file:///absolute/path/to/MDsveX` and `rev` to a local commit for the session, and set them back before committing.

Zed's log (`zed: open log`) shows grammar compile errors and query errors. A query that names a node the grammar lacks disables that whole file, so after a grammar change run each query against it:

```bash
cd language-tools/tree-sitter && for q in ../zed/languages/mdsvex/*.scm; do npx tree-sitter query "$q" test/highlight/document.svx > /dev/null || echo "$q"; done
```

Embedded languages come from Zed: JavaScript, TypeScript, CSS and YAML are built in, LaTeX for math and other fence languages need their own extensions.

## Publishing

Zed publishes extensions from [zed-industries/extensions](https://github.com/zed-industries/extensions), which holds this repo as the submodule `extensions/mdsvex`. Its entry in `extensions.toml` points into this directory:

```toml
[mdsvex]
submodule = "extensions/mdsvex"
path = "language-tools/zed"
version = "0.0.1"
```

To release a change, bump `version` here and in `Cargo.toml`, bump the grammar `rev` if the grammar changed, and merge into `main`. Then open a PR there that moves the submodule to that commit and sets the same `version`. Their CI checks the `LICENSE` in this directory (the root one doesn't count), builds the grammar and the Rust with their CLI, and rejects a version that doesn't match `extension.toml`. Their [publishing docs](https://zed.dev/docs/extensions/publishing/overview) and [AI policy](https://github.com/zed-industries/extensions/blob/main/AI_POLICY.md) apply, so PR text and replies there are written by a person.
