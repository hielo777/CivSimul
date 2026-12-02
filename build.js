/**
 * Bundles the viewer and the simulation into ONE self-contained HTML file, dist/civ-simul.html,
 * that opens straight from disk or can be shared (no server, no dependencies).
 *   npm run build
 *
 * Each module is wrapped in its own scope and its imports become plain variable lookups,
 * so names can't clash between modules.
 */
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const IMPORT = /import\s*\{([\s\S]*?)\}\s*from\s*'([^']+)';?/g;
const EXPORT = /^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;

const modules = new Map(); // absolute path → { id, code, imports: [{names, from}], exports: [] }

async function load(file) {
  if (modules.has(file)) return;
  const code = await readFile(file, 'utf8');
  const imports = [...code.matchAll(IMPORT)].map(m => ({
    names: m[1].split(',').map(s => s.trim()).filter(Boolean),
    from: resolve(dirname(file), m[2]),
  }));
  const exports = [...code.matchAll(EXPORT)].map(m => m[1]);
  const id = '__' + relative(root, file).replace(/[^\w]/g, '_');
  modules.set(file, { id, code, imports, exports });
  for (const imp of imports) if (!imp.from.endsWith('index.js')) await load(imp.from);
}

// Every src module (so index.js re-exports resolve), then the viewer
for (const f of (await readdir(join(root, 'src'))).filter(f => f.endsWith('.js'))) await load(join(root, 'src', f));
await load(join(root, 'viewer', 'app.js'));

// Which module exports each name (for imports that go through index.js)
const owner = new Map();
for (const [file, m] of modules) for (const name of m.exports) {
  if (owner.has(name)) throw new Error(`"${name}" is exported twice: ${relative(root, owner.get(name))} and ${relative(root, file)}`);
  owner.set(name, file);
}

// Order modules so dependencies come first
const ordered = [];
const seen = new Set();
function visit(file, trail = []) {
  if (seen.has(file)) return;
  if (trail.includes(file)) throw new Error(`Import cycle: ${[...trail, file].map(f => relative(root, f)).join(' → ')}`);
  const m = modules.get(file);
  for (const imp of m.imports) {
    const deps = imp.from.endsWith('index.js') ? imp.names.map(n => owner.get(n)) : [imp.from];
    for (const d of deps) visit(d, [...trail, file]);
  }
  seen.add(file);
  ordered.push(file);
}
for (const file of modules.keys()) visit(file);

const wrapped = ordered.map(file => {
  const m = modules.get(file);
  let body = m.code.replace(IMPORT, (_, names, from) => {
    const list = names.split(',').map(s => s.trim()).filter(Boolean);
    const target = resolve(dirname(file), from);
    if (target.endsWith('index.js')) {
      return list.map(n => {
        if (!owner.has(n)) throw new Error(`${relative(root, file)} imports unknown "${n}"`);
        return `const { ${n} } = ${modules.get(owner.get(n)).id};`;
      }).join('\n');
    }
    return `const { ${list.join(', ')} } = ${modules.get(target).id};`;
  });
  body = body.replace(/^export\s+/gm, '');
  return `// ---- ${relative(root, file)}\nconst ${m.id} = (() => {\n${body}\nreturn { ${m.exports.join(', ')} };\n})();`;
}).join('\n\n');

let html = await readFile(join(root, 'viewer', 'index.html'), 'utf8');
const css = await readFile(join(root, 'viewer', 'style.css'), 'utf8');
if (wrapped.includes('</script')) throw new Error('Bundle contains "</script", which would end the script tag early');
html = html
  .replace('<link rel="stylesheet" href="./style.css">', () => `<style>\n${css}\n</style>`)
  .replace('<script type="module" src="./app.js"></script>', () => `<script type="module">\n${wrapped}\n</script>`);
await mkdir(join(root, 'dist'), { recursive: true });
await writeFile(join(root, 'dist', 'civ-simul.html'), html);
console.log(`dist/civ-simul.html — ${ordered.length} modules, ${(html.length / 1024).toFixed(0)} KB`);
