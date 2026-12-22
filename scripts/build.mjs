import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function build(root = '.') {
  const output = join(root, '_site');
  await mkdir(join(output, 'data'), { recursive: true });
  await cp(join(root, 'site'), output, { recursive: true });
  const files = (await readdir(join(root, 'data')))
    .filter(name => /^(0[1-9]|1[0-2])\.\d{4}\.json$/.test(name))
    .sort((a, b) => (a.slice(3, 7) + a.slice(0, 2)).localeCompare(b.slice(3, 7) + b.slice(0, 2)));
  for (const file of files) {
    const raw = await readFile(join(root, 'data', file), 'utf8');
    const data = JSON.parse(raw);
    if (data.month !== file.slice(0, -5) || !Array.isArray(data.rankings)) throw new Error(`Invalid snapshot: ${file}`);
    await writeFile(join(output, 'data', file), raw);
  }
  await writeFile(join(output, 'data', 'index.json'), JSON.stringify(files) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  build().catch(error => {
    console.error('Site build failed:', error);
    process.exitCode = 1;
  });
}
