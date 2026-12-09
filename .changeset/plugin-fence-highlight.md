---
'mdsvex': patch
---

A code fence that a parse plugin makes is now highlighted with its own code. A fence a plugin makes has no place in the source, so it starts at offset 0. Each such fence used to show the highlighted code of the first fence at that offset: the first fence a plugin made, or a fence typed at the very start of the document.
