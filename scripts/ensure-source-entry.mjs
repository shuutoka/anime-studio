import { access, readFile, writeFile } from 'node:fs/promises';

// Restore only a known generated Vite entry (or a missing entry).
const root = new URL('../', import.meta.url);
const entry = new URL('index.html', root);
const main = new URL('src/main.tsx', root);
const canonical = `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#171b20" />
    <meta name="description" content="Créez des animations pédagogiques et exportez-les en MP4 directement dans votre navigateur." />
    <title>Animation Studio — Science & Découverte</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
try { await access(main); }
catch { throw new Error('src/main.tsx est absent : recopiez les dossiers de l’archive Sources à la racine du dépôt en conservant leur structure.'); }
let html;
try { html = await readFile(entry, 'utf8'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const isSource = html && /<script\b[^>]*\bsrc\s*=\s*["'](?:\/|\.\/)?src\/main\.tsx["']/i.test(html);
const isCompiled = html && /<script\b[^>]*\bsrc\s*=\s*["'][^"']*assets\/index-[^"'\s]+\.js["']/i.test(html);
if (isCompiled || html === undefined) {
  await writeFile(entry, canonical, 'utf8');
  console.log('[Animation Studio] index.html source restauré : le build ne dépend plus des anciens fichiers assets.');
} else if (!isSource) {
  throw new Error('index.html ne référence pas /src/main.tsx. Remplacez-le par le fichier index.html de l’archive Sources.');
} else {
  console.log('[Animation Studio] index.html source vérifié.');
}
