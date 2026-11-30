---
'@mdsvex/render': patch
---

`Node.svelte` now draws three things as `compile` does. A character reference in text, such as `&amp;`, `&copy;` or `&#65;`, shows as its character and no longer as it is written. A reference in an attribute of typed HTML, such as `title="a &amp; b"`, is read once and no longer escaped a second time. A code fence with no highlighter has only its language in the class of its `code` element, so ```` ```js title="x" ```` is `class="language-js"`.
