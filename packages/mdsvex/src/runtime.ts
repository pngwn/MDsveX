/**
 * a document rendered at runtime, with no compile and no svelte compiler,
 * whole or as it arrives, nothing of it runs, no script, expression or block
 *
 *   element.innerHTML = render_html(source, { heading_ids: true });
 *
 *   const doc = new HtmlStream({ highlight });
 *   for await (const chunk of chunks) patch(doc.write(chunk));
 *   patch(await doc.settle());
 *
 *   const doc = new MarkdownStream({ plugins });
 *   doc.on_change(() => draw(doc));
 *   doc.set(text, still_arriving);
 *
 * the Markdown component of mdsvex/Markdown.svelte is a MarkdownStream and
 * the keyed each over the Node component, this module imports no svelte
 */

import {
	normalize_newlines,
	PFMParser,
	PluginDispatcher,
	reader_text,
	SourceTextSource,
} from '@mdsvex/parse';
import type {
	DataChange,
	DirectiveTable,
	HeadingIds,
	ParsePlugin,
	PluginData,
} from '@mdsvex/parse';
import type { FootnoteIndex } from '@mdsvex/parse/buf-utils';
import { TreeBuilder } from '@mdsvex/parse/tree-builder';
import type { NodeBuffer } from '@mdsvex/parse/utils';
import { ComponentRenderer } from '@mdsvex/render/component';
import type { ComponentBlock } from '@mdsvex/render/component';
import { CursorHTMLRenderer } from '@mdsvex/render/html-cursor';
import { make_heading_ids, slug_of } from './heading_ids.js';
import type { HeadingOptions } from './heading_ids.js';
import { custom_config, HighlightRun } from './highlight_run.js';
import type {
	HighlightConfig,
	HighlightOption,
	MathOption,
	MathRenderer,
} from './highlight_run.js';
import { smart_of } from './smart_punctuation.js';
import type { SmartOptions, SmartPunctuation } from './smart_punctuation.js';

const NONE = 0xffffffff;

/** what a document is parsed with, under the names compile gives them */
export interface RuntimeOptions extends HeadingOptions, SmartOptions {
	plugins?: ParsePlugin[];
	directive_handlers?: DirectiveTable[];
}

/** what html is rendered with, highlight and math take what those of compile take */
export interface HtmlOptions extends RuntimeOptions {
	/** create_highlight from mdsvex/highlight or a highlighter function */
	highlight?: HighlightOption;
	/** a math renderer, load_math from mdsvex/math gives one */
	math?: MathOption;
}

/** a renderer that caches blocks, a patched node renders its block again */
interface Patched {
	invalidate(buf: NodeBuffer, nodes: readonly number[]): void;
}

const ASYNC_HINT =
	'render_html() is synchronous, use render_html_async() for a document whose plugins wait';

/**
 * one document, the parser, its tree, the plugins and the ids, fed in pieces
 * over a source that grows, both streams are a view of it
 */
class Document {
	readonly tree: TreeBuilder;
	readonly dispatcher: PluginDispatcher | null;
	readonly text = new SourceTextSource('');
	readonly smart: SmartPunctuation | undefined;
	/** everything fed, with the line ends the parser reads */
	source = '';
	ended = false;
	/** what plugins wrote, a new object after each change, undefined for nothing */
	data: PluginData | undefined = undefined;
	private parser: PFMParser;
	private headings: HeadingIds | null;
	/** a chunk ended in a carriage return, the next one may start with its line feed */
	private cr = false;
	private stops: (() => void)[] = [];

	/** @param settled runs when work a plugin deferred changed a node between two feeds */
	constructor(
		options: RuntimeOptions,
		private renderer: Patched,
		settled: () => void,
		awaits = true
	) {
		const { plugins, directive_handlers } = options;
		const plugged =
			(plugins !== undefined && plugins.length > 0) ||
			(directive_handlers !== undefined && directive_handlers.length > 0);
		const dispatcher = (this.dispatcher = plugged
			? new PluginDispatcher(plugins, this.text, directive_handlers)
			: null);
		this.tree = new TreeBuilder(128, dispatcher ?? undefined);
		const slug = slug_of(options.heading_ids);
		const headings = (this.headings =
			slug === undefined ? null : make_heading_ids(slug));
		if (headings !== null) {
			this.tree.set_headings(headings);
			headings.start();
		}
		const smart = (this.smart = smart_of(options.smart_punctuation));
		if (dispatcher !== null) {
			dispatcher.allow_async = awaits;
			dispatcher.async_hint = ASYNC_HINT;
			dispatcher.set_document(
				smart === undefined ? undefined : { smart_punctuation: smart }
			);
			this.stops.push(
				dispatcher.on_data((change) => this.change(change)),
				dispatcher.on_settled(() => {
					if (this.patch()) settled();
				})
			);
		}
		this.parser = new PFMParser(this.tree);
		this.parser.init();
	}

	get buffer(): NodeBuffer {
		return this.tree.get_buffer();
	}

	/** the next piece, then the deferred work that is ready */
	feed(chunk: string): void {
		if (this.ended) throw new Error('[mdsvex] write after end');
		let text = chunk;
		if (this.cr) {
			text = '\r' + text;
			this.cr = false;
		}
		// the offsets of the tree index the source with every line end a line feed
		if (text.indexOf('\r') !== -1) {
			if (text.charCodeAt(text.length - 1) === 13) {
				this.cr = true;
				text = text.slice(0, -1);
			}
			text = normalize_newlines(text);
		}
		if (text === '') return;
		// the parser must not see the ends show gave
		this.tree.hide_open_text();
		const source = (this.source += text);
		this.text.set_source(source);
		if (this.headings !== null) this.headings.extend(source);
		this.parser.feed(text);
		this.patch();
	}

	/** the line being written gets its text, for a render between two feeds */
	show(): void {
		this.tree.show_open_text(this.source);
	}

	/**
	 * the document is complete, the sequential passes and the document hooks
	 * run, a promise when a plugin has work that waits
	 */
	finish(): Promise<void> | undefined {
		if (this.ended) return undefined;
		if (this.cr) this.feed('\n');
		this.ended = true;
		this.tree.hide_open_text();
		this.parser.finish();
		const buf = this.buffer;
		if (this.headings !== null) this.headings.finish(buf);
		const dispatcher = this.dispatcher;
		if (dispatcher === null) return undefined;
		dispatcher.run_sequential(buf);
		const finished = dispatcher.finish(buf);
		this.everything();
		if (finished === undefined) return undefined;
		return finished.then(() => this.everything());
	}

	/** stops following the plugins, work still running applies nowhere */
	stop(): void {
		for (const stop of this.stops) stop();
		this.stops.length = 0;
	}

	/** applies the deferred tasks that are ready, true when one patched a node */
	private patch(): boolean {
		const dispatcher = this.dispatcher;
		if (dispatcher === null) return false;
		const nodes = dispatcher.apply_ready();
		if (nodes === null) return false;
		this.renderer.invalidate(this.buffer, nodes);
		return true;
	}

	/** a pass or a hook may have changed any block, every one renders again */
	private everything(): void {
		const buf = this.buffer;
		const blocks: number[] = [];
		let child = buf.first_child_at(0);
		while (child !== NONE && buf.parent_at(child) === 0) {
			blocks.push(child);
			child = buf.next_at(child);
		}
		if (blocks.length !== 0) this.renderer.invalidate(buf, blocks);
	}

	private change({ plugin, key, value }: DataChange): void {
		const data = this.data;
		const next: Record<string, unknown> = { ...data?.[plugin] };
		if (value === undefined) delete next[key];
		else next[key] = value;
		const all: Record<string, any> = { ...data };
		if (Object.keys(next).length === 0) delete all[plugin];
		else all[plugin] = next;
		this.data = Object.keys(all).length === 0 ? undefined : all;
	}
}

/** the html of one child of the root */
export interface HtmlBlock {
	/** stays the same while the block grows, -1 for the footnotes section */
	idx: number;
	html: string;
}

/** the document after a write, and what of it to draw again */
export interface HtmlUpdate {
	/** every block in order, a block the page has past its end is gone */
	blocks: readonly HtmlBlock[];
	/** the places in blocks that are new or hold other html than the update before */
	changed: readonly number[];
}

/** a config that draws code plain where the highlighter throws, as a stream has no build to fail */
function quiet_config(config: HighlightConfig): HighlightConfig {
	return {
		block(code, lang, meta, ctx) {
			try {
				return config.block(code, lang, meta, ctx);
			} catch {
				return null;
			}
		},
		inline(code, lang, ctx) {
			try {
				return config.inline(code, lang, ctx);
			} catch {
				return null;
			}
		},
	};
}

function escape_text(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

/** a renderer that shows the latex where the library throws, a half written formula does */
function quiet_math(math: MathRenderer): MathRenderer {
	return (latex, info) => {
		try {
			const html = math(latex, info);
			if (typeof html === 'string') return html;
		} catch {}
		return '<code>' + escape_text(latex) + '</code>';
	};
}

const PLAIN: HighlightConfig = { block: () => null, inline: () => null };

/** the html renderer of a document and what gives it a highlighter for each render */
class HtmlView {
	readonly renderer: CursorHTMLRenderer;
	private config: HighlightConfig | null = null;
	private math: MathRenderer | null = null;

	/** @param quiet a highlighter or a math renderer that throws draws plain */
	constructor(options: HtmlOptions, cache: boolean, quiet: boolean) {
		const renderer = (this.renderer = new CursorHTMLRenderer({ cache }));
		// the html is for a page, svelte never reads it, a brace is a brace
		renderer.code_braces = false;
		const smart = smart_of(options.smart_punctuation);
		if (smart !== undefined) renderer.smart_punctuation = smart;
		const { highlight, math } = options;
		if (highlight !== undefined && highlight !== false && highlight !== null) {
			if (typeof highlight === 'function') this.config = custom_config(highlight);
			else if (typeof highlight === 'object' && typeof highlight.block === 'function')
				this.config = highlight;
			else
				throw new TypeError(
					'[mdsvex] highlight must be create_highlight() from mdsvex/highlight, a highlighter function or false'
				);
			if (quiet) this.config = quiet_config(this.config);
		}
		if (math !== undefined && math !== false && math !== null) {
			if (typeof math !== 'function')
				throw new TypeError(
					'[mdsvex] math must be a math renderer, load_math() from mdsvex/math gives one, or false'
				);
			this.math = quiet ? quiet_math(math) : math;
		}
	}

	update(doc: Document): readonly HtmlBlock[] {
		const renderer = this.renderer;
		const { config, math } = this;
		if (config !== null || math !== null) {
			// a run keeps each fence by its offset, an open fence grows, so each render has its own
			const run = new HighlightRun(config ?? PLAIN, undefined, doc.source);
			if (math !== null) run.with_math(math);
			renderer.highlight = run;
		}
		return renderer.update(doc.buffer, doc.source);
	}
}

/**
 * a document that arrives in pieces as html, each write gives every block
 * and which of them changed, so a page patches only those
 */
export class HtmlStream {
	private view: HtmlView;
	private doc: Document;
	private shown: string[] = [];
	private waiting: Promise<void> | undefined = undefined;
	private listeners: ((update: HtmlUpdate) => void)[] = [];

	constructor(options: HtmlOptions = {}) {
		this.view = new HtmlView(options, true, true);
		this.doc = new Document(options, this.view.renderer, () => {
			// between two writes, nobody is there to take the update
			if (this.listeners.length === 0) return;
			const update = this.draw();
			for (const listener of this.listeners.slice()) listener(update);
		});
	}

	/** every block in order, as the last update left them */
	get blocks(): readonly HtmlBlock[] {
		return this.view.renderer.blocks;
	}

	/** the whole document, the html of every block joined */
	get html(): string {
		return this.view.renderer.html;
	}

	/** what plugins wrote, by plugin name, undefined for nothing */
	get data(): PluginData | undefined {
		return this.doc.data;
	}

	/** the next piece of the document, the line being written is drawn too */
	write(chunk: string): HtmlUpdate {
		this.doc.feed(chunk);
		this.doc.show();
		return this.draw();
	}

	/**
	 * the document is complete, with plugins that defer work the update holds
	 * what is ready, settle gives the rest
	 */
	end(): HtmlUpdate {
		if (!this.doc.ended) this.waiting = this.doc.finish();
		return this.draw();
	}

	/** ends the document and waits for what its plugins deferred, the update is what changed since the last one */
	async settle(): Promise<HtmlUpdate> {
		this.end();
		await this.waiting;
		return this.draw();
	}

	/**
	 * listener gets an update when work a plugin deferred changes a block
	 * between two writes, returns what stops it
	 */
	on_change(listener: (update: HtmlUpdate) => void): () => void {
		this.listeners.push(listener);
		return () => {
			const at = this.listeners.indexOf(listener);
			if (at !== -1) this.listeners.splice(at, 1);
		};
	}

	/** stops following the plugins, work still running applies nowhere */
	destroy(): void {
		this.doc.stop();
		this.listeners.length = 0;
	}

	private draw(): HtmlUpdate {
		const blocks = this.view.update(this.doc);
		const shown = this.shown;
		const changed: number[] = [];
		for (let i = 0; i < blocks.length; i++) {
			const html = blocks[i].html;
			if (shown[i] === html) continue;
			shown[i] = html;
			changed.push(i);
		}
		shown.length = blocks.length;
		return { blocks, changed };
	}
}

const NOTHING = () => {};

function whole(
	source: string,
	options: HtmlOptions,
	awaits: boolean
): [HtmlView, Document, Promise<void> | undefined] {
	const view = new HtmlView(options, false, false);
	const doc = new Document(options, view.renderer, NOTHING, awaits);
	doc.feed(source);
	return [view, doc, doc.finish()];
}

/**
 * a whole document as html, the html of the document is kept as it is,
 * sanitize the result of a source that is not trusted, an expression and a
 * block of the document show as written, it throws for a plugin that waits
 * and where a highlighter or a math renderer throws
 */
export function render_html(source: string, options: HtmlOptions = {}): string {
	const [view, doc] = whole(source, options, false);
	view.update(doc);
	return view.renderer.html;
}

/** render_html for a document whose plugins defer work or have hooks that wait */
export async function render_html_async(
	source: string,
	options: HtmlOptions = {}
): Promise<string> {
	const [view, doc, waiting] = whole(source, options, true);
	try {
		await waiting;
	} finally {
		doc.stop();
	}
	view.update(doc);
	return view.renderer.html;
}

/** true for the same option, a new array or object that holds the same is the same */
function same(a: unknown, b: unknown): boolean {
	// off is off, written or left out
	if (a === false) a = undefined;
	if (b === false) b = undefined;
	if (a === b) return true;
	if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
		return false;
	if (Array.isArray(a) !== Array.isArray(b)) return false;
	const keys = Object.keys(a);
	if (keys.length !== Object.keys(b).length) return false;
	for (const key of keys)
		if (!same((a as any)[key], (b as any)[key])) return false;
	return true;
}

/**
 * a document drawn with the Node component of @mdsvex/render, whole or as
 * it arrives, after each change every Node takes buffer, source, footnotes
 * and text, keyed by the idx of its block and then by its v
 */
export class MarkdownStream {
	/** a new array of new entries after each change, for a keyed each */
	blocks: ComponentBlock[] = [];
	/** null until the first write */
	buffer: NodeBuffer | null = null;
	/** a new object whenever the document has a footnote */
	footnotes: FootnoteIndex | null = null;
	/** goes up each time the document starts again, a key for the whole view */
	generation = 0;

	private options: RuntimeOptions;
	private doc!: Document;
	private renderer = new ComponentRenderer();
	private listeners: (() => void)[] = [];

	constructor(options: RuntimeOptions = {}) {
		this.options = options;
		this.start();
	}

	/** everything written since the document started, the source of every Node */
	get source(): string {
		return this.doc.source;
	}

	/** true once end ran, a write then needs a reset */
	get ended(): boolean {
		return this.doc.ended;
	}

	/** what plugins wrote, by plugin name, a new object after each change, undefined for nothing */
	get data(): PluginData | undefined {
		return this.doc.data;
	}

	/**
	 * the text of a text node as the page shows it, the text of every Node,
	 * quotes are curled here and a character reference is its character
	 */
	text = (node: number): string =>
		reader_text(this.doc.buffer, this.doc.text, node, this.doc.smart);

	/** the next piece of the document */
	write(chunk: string): void {
		if (chunk === '') return;
		this.doc.feed(chunk);
		this.doc.show();
		this.draw();
	}

	/**
	 * the document is complete, a promise when a plugin has work that waits,
	 * the view changes once more when it settles
	 */
	end(): Promise<void> | undefined {
		const doc = this.doc;
		if (doc.ended) return undefined;
		const waiting = doc.finish();
		this.draw();
		return waiting?.then(() => {
			// a reset since then left this document behind
			if (this.doc === doc) this.draw();
		});
	}

	/**
	 * the document as one string that may still grow, open is true until its
	 * last character is in, a string that starts with the last one feeds only
	 * what is new, any other string starts again, the same string does nothing
	 */
	set(source: string, open = false): void {
		const text = source.indexOf('\r') === -1 ? source : normalize_newlines(source);
		const doc = this.doc;
		if (doc.ended) {
			if (text === doc.source && !open) return;
			this.reset();
		} else if (!text.startsWith(doc.source)) this.reset();
		this.write(text.slice(this.doc.source.length));
		if (!open) void this.end();
	}

	/**
	 * other options, the document starts again and what was written is
	 * written again, options that hold the same as the last change nothing
	 */
	configure(options: RuntimeOptions): void {
		const last = this.options;
		if (
			same(options.plugins, last.plugins) &&
			same(options.directive_handlers, last.directive_handlers) &&
			same(options.heading_ids, last.heading_ids) &&
			same(options.smart_punctuation, last.smart_punctuation)
		)
			return;
		const { source, ended } = this.doc;
		this.options = options;
		this.clear();
		if (source !== '') {
			this.doc.feed(source);
			if (!ended) this.doc.show();
		}
		if (ended) void this.end();
		else this.draw();
	}

	/** nothing written, for the next document */
	reset(): void {
		this.clear();
		this.changed();
	}

	/** listener runs after each change to blocks, buffer, footnotes or data */
	on_change(listener: () => void): () => void {
		this.listeners.push(listener);
		return () => {
			const at = this.listeners.indexOf(listener);
			if (at !== -1) this.listeners.splice(at, 1);
		};
	}

	/** stops following the plugins, work still running applies nowhere */
	destroy(): void {
		this.doc.stop();
		this.listeners.length = 0;
	}

	private start(): void {
		this.doc = new Document(this.options, this.renderer, () => this.draw());
	}

	private clear(): void {
		this.doc.stop();
		this.renderer.reset();
		this.start();
		this.generation++;
		this.blocks = [];
		this.buffer = null;
		this.footnotes = null;
	}

	private draw(): void {
		const doc = this.doc;
		const buffer = (this.buffer = doc.buffer);
		const blocks = this.renderer.update(buffer, doc.source);
		// the renderer bumps v in place, a keyed each needs new entries to see it
		const next: ComponentBlock[] = new Array(blocks.length);
		for (let i = 0; i < blocks.length; i++)
			next[i] = { idx: blocks[i].idx, v: blocks[i].v };
		this.blocks = next;
		this.footnotes = this.renderer.footnotes;
		this.changed();
	}

	private changed(): void {
		for (const listener of this.listeners.slice()) listener();
	}
}
