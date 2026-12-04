// Construit l'application de simulation de l'équipe — le dossier equipe/, ses fichiers sans aucune modification —
// dans public/equipe/, avec ses propres dépendances (equipe/node_modules, mêmes versions que son package.json).
// Seul ajout : un script chargé avant son code (src/equipe/navigateur.ts) qui répond à ses appels /api/... dans le
// navigateur, avec le même JSON que son serveur FastAPI, pour que le Studio reste 100 % hors-ligne.
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const equipe = fileURLToPath(new URL('./equipe/', import.meta.url));
const api = fileURLToPath(new URL('./src/equipe/navigateur.ts', import.meta.url));
const API_ID = '/__micromouse_studio_api.ts';

/** Module ESM d'une dépendance installée dans equipe/node_modules. */
async function fromEquipe(name) {
  const dir = new URL(`./equipe/node_modules/${name}/`, import.meta.url);
  const exp = JSON.parse(readFileSync(new URL('package.json', dir), 'utf8')).exports['.'];
  const entry = typeof exp === 'string' ? exp : exp.import?.default ?? exp.import ?? exp.default;
  return import(pathToFileURL(fileURLToPath(new URL(entry, dir))).href);
}

export default async () => {
  const { default: react } = await fromEquipe('@vitejs/plugin-react');
  return {
    root: equipe,
    base: './',
    logLevel: 'warn',
    plugins: [
      react(),
      {
        name: 'micromouse-studio-api',
        resolveId: (id) => (id === API_ID ? api : undefined),
        transformIndexHtml: { order: 'pre', handler: () => [{ tag: 'script', attrs: { type: 'module', src: API_ID }, injectTo: 'head' }] },
      },
    ],
    build: { outDir: fileURLToPath(new URL('./public/equipe/', import.meta.url)), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  };
};
