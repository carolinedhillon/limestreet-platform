import { copyFile, mkdir } from 'node:fs/promises';

const output = new URL('../dist/', import.meta.url);
await mkdir(output, { recursive: true });
await Promise.all(['index.html', 'app.js', 'styles.css'].map(file =>
  copyFile(new URL('../src/' + file, import.meta.url), new URL(file, output)),
));
console.log('Built the browser assets in dist/.');
