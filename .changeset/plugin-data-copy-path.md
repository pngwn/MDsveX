---
'@mdsvex/parse': minor
---

`ctx.set` and `ctx.add` keep the value a plugin writes as it is, checked as JSON but no longer copied or frozen, which makes writing plugin data several times faster. Change no object after writing it, or the data changes with it. The lists in `ctx.data` are still frozen.
