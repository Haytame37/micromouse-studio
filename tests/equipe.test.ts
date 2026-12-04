// Application de simulation de l'équipe, intégrée telle quelle.
// 1) Le dossier equipe/ contient exactement ses fichiers d'origine (empreintes SHA-256 relevées sur son dépôt),
//    rien de plus, rien de moins.
// 2) Le remplaçant de son serveur dans le navigateur (src/equipe/api.ts) répond comme son serveur FastAPI :
//    tests/fixtures/api-equipe.json contient les réponses de son vrai serveur (statut, message d'erreur mot pour mot,
//    ou empreinte de tout le JSON hors temps de calcul) pour des labyrinthes .txt / .num, des fichiers invalides et
//    des champs de formulaire invalides ou absents.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { analyzeRequest, type ImageTools } from '../src/equipe/api.ts';

const root = new URL('../', import.meta.url);
const sha256 = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');

test('equipe/ : les fichiers de l\'application de l\'équipe, sans aucune modification ni ajout', () => {
  const manifest = readFileSync(new URL('./fixtures/equipe.sha256', import.meta.url), 'utf8').trim().split('\n').map((l) => {
    const [hash, ...rest] = l.split(/\s+/);
    return [rest.join(' '), hash] as const;
  });
  const want = new Map(manifest);
  const found: string[] = [];
  const walk = (rel: string) => {
    for (const name of readdirSync(new URL(`equipe/${rel}`, root))) {
      if (!rel && name === 'node_modules') continue; // dépendances installées (non versionnées)
      const path = rel + name;
      if (statSync(new URL(`equipe/${path}`, root)).isDirectory()) walk(`${path}/`);
      else found.push(path);
    }
  };
  walk('');
  assert.deepEqual(found.sort(), [...want.keys()].sort(), 'mêmes fichiers que l\'original');
  for (const [path, hash] of want) assert.equal(sha256(readFileSync(new URL(`equipe/${path}`, root))), hash, `${path} modifié`);
});

interface Case {
  name: string;
  form: Record<string, string>;
  status: number;
  detail?: unknown;
  text?: string;
  sha256?: string;
}
const fixture = JSON.parse(readFileSync(new URL('./fixtures/api-equipe.json', import.meta.url), 'utf8')) as {
  fichiers: Record<string, { repo?: string; base64?: string }>;
  cases: Case[];
};
const bytesOf = (name: string): Uint8Array => {
  const f = fixture.fichiers[name];
  return f.repo ? new Uint8Array(readFileSync(new URL(f.repo, root))) : new Uint8Array(Buffer.from(f.base64 ?? '', 'base64'));
};

/** Mêmes règles que la comparaison avec le serveur : sans time_ms, sans l'image de contrôle, sans la colonne Temps_ms du CSV. */
const canon = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(canon).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).filter((k) => k !== 'time_ms' && k !== 'debug_image').sort().map((k) => {
        const x = (v as Record<string, unknown>)[k];
        return `${JSON.stringify(k)}:${k === 'csv_content' ? JSON.stringify(String(x).split('\r\n').map((l) => l.replace(/,[^,]*$/, ',<temps>')).join('\r\n')) : canon(x)}`;
      }).join(',')}}`
      : JSON.stringify(v);

// sous Node, aucun décodeur d'images : les cas enregistrés n'en ont pas besoin (fichiers texte ou octets illisibles)
const noImages: ImageTools = {
  decodeGray: async () => null,
  encodeDebugPng: async () => {
    throw new Error('pas d\'image attendue ici');
  },
};

test('API : mêmes réponses que le serveur FastAPI de l\'équipe (labyrinthes, erreurs, formulaire)', async () => {
  assert.equal(fixture.cases.length, 39);
  for (const c of fixture.cases) {
    const label = `${c.name} ${JSON.stringify(c.form)}`;
    const res = await analyzeRequest({
      fileName: c.name,
      bytes: bytesOf(c.name),
      size: c.form.size ?? null,
      forwardCost: c.form.forward_cost ?? null,
      turnCost: c.form.turn_cost ?? null,
      exploration: c.form.exploration ?? null,
    }, noImages);
    assert.equal(res.status, c.status, `${label} : statut`);
    if (c.detail !== undefined) assert.deepEqual(res.body, { detail: c.detail }, `${label} : message`);
    else if (c.text !== undefined) assert.equal(res.text, c.text, label);
    else assert.equal(sha256(canon(res.body)), c.sha256, `${label} : contenu`);
  }
});
