import { readFileSync } from 'node:fs';

import { unified, type Processor } from 'unified';
import remark_parse from 'remark-parse';
import remark_gfm from 'remark-gfm';
import remark_smartypants from 'remark-smartypants';
import remark_rehype from 'remark-rehype';
import rehype_slug from 'rehype-slug';
import rehype_autolink_headings from 'rehype-autolink-headings';
import rehype_toc from '@jsdevtools/rehype-toc';
import rehype_external_links from 'rehype-external-links';
import rehype_stringify from 'rehype-stringify';
import rehype_shiki from '@shikijs/rehype/core';
import { createHighlighter } from 'shiki';
import rehype_twinkleplop from '@twinkleplop/rehype';
import * as typescript from '@twinkleplop/typescript';
import * as javascript from '@twinkleplop/javascript';

import { CompilerSession, type CompileOptions } from 'mdsvex';
import { create_highlight } from 'mdsvex/highlight';
import { anchors } from '@mdsvex/plugin-anchors';
import { toc } from '@mdsvex/plugin-toc';
import { external_links } from '@mdsvex/plugin-external-links';

function load(name: string): string {
	return readFileSync(new URL(`./${name}`, import.meta.url), 'utf8');
}

export const fixtures = {
	prose: load('fixture.md'),
	tables: load('fixture-tables.md'),
	html: load('fixture-html.md'),
	code: load('fixture-code.md'),
};

const shiki = await createHighlighter({
	themes: ['github-light'],
	langs: ['typescript', 'javascript'],
});

// the plugin set of a typical docs site, highlighting is added per row
function remark_base(): Processor<any, any, any, any, any> {
	return unified()
		.use(remark_parse)
		.use(remark_gfm)
		.use(remark_smartypants)
		.use(remark_rehype, { allowDangerousHtml: true })
		.use(rehype_slug)
		.use(rehype_autolink_headings, { behavior: 'wrap' })
		.use(rehype_toc)
		.use(rehype_external_links, { rel: ['noopener', 'noreferrer'] });
}

const remark_plain = remark_base()
	.use(rehype_stringify, { allowDangerousHtml: true })
	.freeze();

const remark_shiki = remark_base()
	.use(rehype_shiki, shiki, { theme: 'github-light' })
	.use(rehype_stringify, { allowDangerousHtml: true })
	.freeze();

const remark_twinkleplop = remark_base()
	.use(rehype_twinkleplop, {
		languages: {
			typescript: typescript.language(),
			javascript: javascript.language(),
			ts: 'typescript',
			js: 'javascript',
		},
	})
	.use(rehype_stringify, { allowDangerousHtml: true })
	.freeze();

const mdsvex_base: CompileOptions = {
	heading_ids: true,
	smart_punctuation: true,
	plugins: [anchors(), toc(), external_links()],
};
const mdsvex_highlight: CompileOptions = {
	...mdsvex_base,
	highlight: create_highlight({ languages: { typescript, javascript } }),
};

const session = new CompilerSession();

export const pipelines: [string, (s: string) => string][] = [
	['remark, no highlighting', (s) => String(remark_plain.processSync(s))],
	['remark + shiki', (s) => String(remark_shiki.processSync(s))],
	['remark + twinkleplop', (s) => String(remark_twinkleplop.processSync(s))],
	['mdsvex, no highlighting', (s) => session.compile(s, mdsvex_base).code],
	['mdsvex + twinkleplop', (s) => session.compile(s, mdsvex_highlight).code],
];
