# Contribuer à Micromouse Studio

## Installation
Prérequis : Node 22.18 ou plus récent (24 recommandé), git.

```bash
git clone <url-du-depot>
cd micromouse-studio
npm install        # installe aussi les dépendances de equipe/ (application de l'équipe)
npm run dev        # serveur de développement (rechargement auto)
```

Autres commandes : `npm test` (tests unitaires), `npm run build` (vérification des types + build),
`npm run present` (build + ouverture de la présentation).

## Façon de travailler
1. Ne jamais pousser directement sur `main` : créer une branche par tâche.
   ```bash
   git switch main && git pull
   git switch -c feature/nom-court      # ou fix/nom-court
   ```
2. Faire des commits petits et clairs (`git add -p`, `git commit -m "Ajoute …"`).
3. Pousser la branche et ouvrir une Pull Request :
   ```bash
   git push -u origin feature/nom-court
   ```
4. La CI (tests + build) doit être verte, et un autre membre relit avant la fusion.
5. Après la fusion : `git switch main && git pull`, puis supprimer la branche.

## Repères dans le code
- `src/core/` : logique pure, testée (labyrinthe, navigation, nomenclature et prix, détection des blocs).
- `src/play/` : rendu 3D (three.js) : robot, monde, slides, assemblage, HUD.
- `equipe/` : l'application de simulation d'un membre de l'équipe, **ses fichiers tels quels. Ne rien y modifier,
  ajouter ni retirer** (`tests/equipe.test.ts` vérifie leurs empreintes). Une évolution se fait par son auteur,
  dans son dépôt, puis on recopie ses fichiers et on met à jour `tests/fixtures/equipe.sha256`.
- `src/equipe/` : son serveur rendu au navigateur (`api.ts`, `analyze.ts`, `imageMaze.ts`, chargés par
  `navigateur.ts`) et l'ouverture en plein écran (`ouvrir.ts`). **Même JSON que son serveur** : ne pas changer
  le comportement (`tests/equipe.test.ts`, `tests/analyze.test.ts`, `tests/imageMaze.test.ts`).
- `src/core/grid.ts` et `src/core/solvers.ts` : grille N × N, formats mms (.txt, .num), règles, course
  chronométrée (exploration, speed run, chrono et score APEC ; testée dans `tests/sim.test.ts`).
- `src/sim/` : interface et vue 3D du simulateur, labyrinthes de compétition (`src/sim/mazes/`).
- `src/config/` : écrans de préparation (bibliothèque, plan, paramètres, éditeur de composants).
- `src/storage/` : stockage local (IndexedDB) et import des slides.
- `tests/` : tests unitaires (`node --test`).

Le suivi des travaux est dans `PROGRESS.md`, les questions ouvertes dans `QUESTIONS.md`.
