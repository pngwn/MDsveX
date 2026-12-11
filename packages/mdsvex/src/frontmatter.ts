import { parse_yaml, YamlError } from './yaml.js';

/** what a frontmatter parser learns about the document besides its text */
export interface FrontmatterFile {
	/** the path of the document, undefined when whoever compiles it gave none */
	filename: string | undefined;
}

export interface FrontmatterOptions {
	/**
	 * replaces the built in yaml parser, null or undefined means no metadata,
	 * file tells it which document the text came from
	 * @example parse: (raw) => yaml.parse(raw)
	 */
	parse?: (
		raw: string,
		file: FrontmatterFile
	) => Record<string, unknown> | null | undefined;
}

/** line and column index the document */
export class FrontmatterError extends Error {
	/** 1 based line in the document */
	line: number;
	/** 1 based column */
	column: number;

	constructor(message: string, line: number, column: number) {
		super(message);
		this.name = 'FrontmatterError';
		this.line = line;
		this.column = column;
	}
}

const HINT =
	"mdsvex's built-in parser handles common YAML. For anything else pass a parser, for example frontmatter: { parse: (raw) => yaml.parse(raw) }";

/** start and end index the normalized source */
export function parse_frontmatter(
	source: string,
	start: number,
	end: number,
	parse: FrontmatterOptions['parse'],
	filename: string | undefined
): Record<string, unknown> {
	const raw = source.slice(start, end);
	if (parse === undefined) {
		try {
			return parse_yaml(raw);
		} catch (e) {
			if (!(e instanceof YamlError)) throw e;
			const line = e.line + lines_before(source, start);
			throw new FrontmatterError(
				`Unsupported frontmatter at line ${line}: ${e.reason}. ${HINT}`,
				line,
				e.column
			);
		}
	}
	const metadata = parse(raw, { filename });
	if (metadata == null) return {};
	if (typeof metadata !== 'object' || Array.isArray(metadata)) {
		throw new FrontmatterError(
			`frontmatter.parse must return an object of metadata, it returned ${
				Array.isArray(metadata) ? 'an array' : typeof metadata
			}`,
			1,
			1
		);
	}
	return metadata;
}

/**
 * the 1 based line of a top level key in the frontmatter from start to end,
 * its first line when no line starts with the key, as with another format
 */
export function key_line(
	source: string,
	start: number,
	end: number,
	key: string
): number {
	const re = new RegExp(`^["']?${key}["']?[ \\t]*[:=]`, 'm');
	const found = re.exec(source.slice(start, end));
	return lines_before(source, start + (found === null ? 0 : found.index)) + 1;
}

function lines_before(source: string, offset: number): number {
	let n = 0;
	let i = source.indexOf('\n');
	while (i !== -1 && i < offset) {
		n++;
		i = source.indexOf('\n', i + 1);
	}
	return n;
}

// a literal "__proto__": sets the prototype, a computed key is an own key
const PROTO_KEY = /([{,])"__proto__":/g;

// svelte and preprocessors find script and style tags even inside strings
const TAG = /<(?=\/?(?:script|style))/gi;

/** json as the code of a script */
export function script_json(value: unknown): string {
	let json = JSON.stringify(value);
	// < only occurs in a json string, where \u003c reads the same
	if (json.indexOf('<') !== -1) json = json.replace(TAG, '\\u003c');
	// a quote after { or , starts a key, as a quote in a string is escaped
	return json.indexOf('"__proto__":') === -1
		? json
		: json.replace(PROTO_KEY, '$1["__proto__"]:');
}

export function metadata_export(metadata: Record<string, unknown>): string {
	return 'export const metadata = ' + script_json(metadata) + ';';
}
