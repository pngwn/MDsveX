---
'@mdsvex/parse': patch
---

A link or image whose text holds a mark that never closes is still a link, and the mark is literal text. `[~/dir](https://example.com)` links `~/dir`, and `![a ~/toolbox window](./x.png)` has that alt text. The text of a link, image or inline directive ends at its `]` before a mark inside it can close, so in `[a *b](c) d*` the link ends before the second `*`.
