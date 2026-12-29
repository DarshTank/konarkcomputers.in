/**
 * Copies the picture reader (Tesseract, Apache-2.0) and its English data (MIT)
 * from node_modules to public/ocr, so the admin's browser loads them from this
 * site and customers' pictures never leave it. Runs before `dev` and `build`.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'public', 'ocr');
const require = createRequire(import.meta.url);
const folderOf = (name) => path.dirname(require.resolve(`${name}/package.json`));

const reader = folderOf('tesseract.js');
const core = path.dirname(require.resolve('tesseract.js-core/package.json', { paths: [reader] }));
const files = [
  path.join(reader, 'dist', 'worker.min.js'),
  // The browser picks one of these by what its processor supports.
  ...['', '-simd', '-relaxedsimd'].map((kind) => path.join(core, `tesseract-core${kind}-lstm.wasm.js`)),
  path.join(folderOf('@tesseract.js-data/eng'), '4.0.0_best_int', 'eng.traineddata.gz'),
];

mkdirSync(target, { recursive: true });
for (const file of files) {
  const copy = path.join(target, path.basename(file));
  if (!existsSync(copy) || statSync(copy).size !== statSync(file).size) copyFileSync(file, copy);
}
