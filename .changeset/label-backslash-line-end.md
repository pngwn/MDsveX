---
'@mdsvex/parse': patch
---

A block directive label that a backslash carries over a line end works inside a block quote. `> ::note[a\` followed by `> b]` is a directive whose label is `a`, a hard break and `b`, and the parse of it ends. When the second line leaves the quote the first line is a paragraph.
