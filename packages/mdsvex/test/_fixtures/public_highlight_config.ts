// a highlight config written only against the public types of mdsvex/highlight,
// highlight_config_public.spec.ts type checks it against the built declarations

import type {
	HighlightConfig,
	HighlightContext,
	HighlightedBlock,
	HighlightedCode,
	HighlightWarning,
} from 'mdsvex/highlight';

const KNOWN = new Set(['shout']);

function escape(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/\{/g, '&#123;')
		.replace(/\}/g, '&#125;');
}

/** every context the config saw, open included */
export const seen: { lang: string; open: boolean | undefined }[] = [];

export function shout_config(): HighlightConfig {
	return {
		block(
			code: string,
			lang: string,
			meta: string,
			ctx: HighlightContext
		): HighlightedBlock | null {
			seen.push({ lang, open: ctx.open });
			if (!KNOWN.has(lang)) {
				ctx.unknown_language(lang);
				return null;
			}
			if (meta !== '') {
				const code_of_warning: HighlightWarning = 'meta_prop_ignored';
				ctx.warn(code_of_warning, `shout ignores ${meta}`);
			}
			const text = ctx.open === true ? code + '…' : code;
			return {
				before: '',
				attributes: ` class="shout" data-file="${ctx.filename ?? ''}"`,
				body: `<code>${escape(text.toUpperCase())}</code>`,
				after: '',
				props: '',
				code,
				code_template: null,
				live: null,
				dropped: null,
			};
		},
		inline(
			code: string,
			lang: string,
			ctx: HighlightContext
		): HighlightedCode | null {
			if (!KNOWN.has(lang)) {
				ctx.unknown_language(lang);
				return null;
			}
			return {
				attributes: ' class="shout"',
				body: escape(code.toUpperCase()),
			};
		},
	};
}
