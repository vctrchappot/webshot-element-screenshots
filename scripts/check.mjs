// Statische Prüfung der Erweiterung: Manifest gültig, referenzierte Dateien vorhanden, JS syntaktisch korrekt.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'extension');
const errors = [];
const fail = (msg) => errors.push(msg);

// --- Manifest ---------------------------------------------------------------
let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
} catch (e) {
  fail(`manifest.json: ${e.message}`);
}

if (manifest) {
  if (manifest.manifest_version !== 3) fail('manifest.json: manifest_version muss 3 sein');
  if (!/^\d+(\.\d+){0,3}$/.test(manifest.version || '')) fail(`manifest.json: ungültige Version "${manifest.version}"`);
  const pkg = JSON.parse(fs.readFileSync(path.join(root, '..', 'package.json'), 'utf8'));
  if (pkg.version !== manifest.version) fail(`Version in package.json (${pkg.version}) ≠ manifest.json (${manifest.version})`);

  const referenced = [
    manifest.background?.service_worker,
    manifest.action?.default_popup,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
  ].filter(Boolean);
  for (const rel of referenced) {
    if (!fs.existsSync(path.join(root, rel))) fail(`manifest.json verweist auf fehlende Datei: ${rel}`);
  }
}

// --- Dateien, die per Code geladen werden -----------------------------------
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]));
const files = walk(root);
const jsFiles = files.filter((f) => f.endsWith('.js'));

for (const file of jsFiles) {
  const src = fs.readFileSync(file, 'utf8');
  // Relative Importe und executeScript/getURL-Pfade prüfen
  for (const m of src.matchAll(/from\s+'(\.[^']+)'/g)) {
    if (!fs.existsSync(path.resolve(path.dirname(file), m[1]))) fail(`${path.relative(root, file)}: Import nicht gefunden: ${m[1]}`);
  }
  for (const m of src.matchAll(/files:\s*\['([^']+)'\]/g)) {
    if (!fs.existsSync(path.join(root, m[1]))) fail(`${path.relative(root, file)}: executeScript-Datei fehlt: ${m[1]}`);
  }
  for (const m of src.matchAll(/getURL\(`([^`$#?]+)/g)) {
    if (!fs.existsSync(path.join(root, m[1]))) fail(`${path.relative(root, file)}: getURL-Ziel fehlt: ${m[1]}`);
  }
  // Syntax (ES-Module; das Inhaltsskript ist ein klassisches Skript, aber modul-kompatibel)
  const res = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' });
  if (res.status !== 0) fail(`${path.relative(root, file)}: Syntaxfehler\n${res.stderr.trim()}`);
}

// HTML-Seiten: verlinkte Skripte/Stile vorhanden
for (const file of files.filter((f) => f.endsWith('.html'))) {
  const src = fs.readFileSync(file, 'utf8');
  for (const m of src.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
    if (!fs.existsSync(path.resolve(path.dirname(file), m[1]))) fail(`${path.relative(root, file)}: Datei fehlt: ${m[1]}`);
  }
}

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join('\n'));
  process.exit(1);
}
console.log(`✓ Manifest und ${jsFiles.length} JavaScript-Dateien geprüft`);
