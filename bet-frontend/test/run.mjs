import { rolldown } from 'rolldown';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const path = await mkdtemp(join(tmpdir(), '1x-tools-tests-'));
try {
  for (const name of (await readdir('test')).filter(n => n.endsWith('.test.ts')).sort()) {
    const bundle = await rolldown({ input: `test/${name}`, platform: 'node',
      external: [/^node:/], transform: { define: { 'import.meta.env': '{VITE_LOCAL_RECORD_LIMIT: 2}' } } });
    const output = join(path, name.replace('.ts', '.mjs'));
    await bundle.write({ file: output, format: 'esm' });
    await bundle.close();
    await import(pathToFileURL(output).href);
  }
} finally { await rm(path, { recursive: true, force: true }); }
