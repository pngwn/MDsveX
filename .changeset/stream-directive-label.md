---
'@mdsvex/parse': minor
---

The label of a block directive is in the tree as it arrives. Fed a piece at a time, `:::step[Make the batter]` opens the directive and its label at the first character of the label, with the name set, and `show_open_text` gives the label text an end as it does for a paragraph. The args follow when the line ends.

A line that turns out to be no directive, such as one whose bracket never closes, takes the directive back out of the tree and is read again as a paragraph.

This happens only for a `TreeBuilder` with no plugins. An emitter of your own opts in with `guesses: true`, and then has to drop a block directive it is asked to revoke, with all it holds. A whole parse gives the tree it gave before.
