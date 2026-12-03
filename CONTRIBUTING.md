# Contribuer à Micromouse Studio

## Installation
Prérequis : Node 22.18 ou plus récent (24 recommandé), git.

```bash
git clone <url-du-depot>
cd micromouse-studio
npm install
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
- `src/config/` : écrans de préparation (bibliothèque, plan, paramètres, éditeur de composants).
- `src/storage/` : stockage local (IndexedDB) et import des slides.
- `tests/` : tests unitaires (`node --test`).

Le suivi des travaux est dans `PROGRESS.md`, les questions ouvertes dans `QUESTIONS.md`.
