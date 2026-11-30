import { defineConfig } from "vite";
import { resolve } from "path";

// the runtime entry is built apart, its parser and renderers stay imports,
// so the Markdown component and the Node it draws with read one copy of them
export default defineConfig({
	build: {
		lib: {
			entry: { runtime: resolve(__dirname, "tsc/runtime.js") },
			formats: ["es"],
		},
		outDir: "dist",
		emptyOutDir: false,
		reportCompressedSize: true,
		rollupOptions: {
			external: [/^@mdsvex\//],
			output: { entryFileNames: "[name].js" },
		},
	},
});
