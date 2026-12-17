import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import esbuild from 'esbuild';

export const stylePaths = ['base', 'table', 'database'].map(name =>
  fileURLToPath(new URL('../src/' + name + '-styles.ts', import.meta.url)));

export async function minifiedEditorStyles(editorStylesPath) {
  const source = await readFile(editorStylesPath, 'utf8');
  const match = source.match(
    /export const styles(?:\s*:\s*string)?\s*=\s*(?:\/\*[\s\S]*?\*\/\s*)?`([\s\S]*)`;\s*$/
  );
  if (!match) {
    throw new Error(`Could not extract CSS template literal from ${editorStylesPath}`);
  }
  const minified = (await esbuild.transform(match[1], { loader: 'css', minify: true })).code.trim();
  return `export const styles = ${JSON.stringify(minified)};\n`;
}
