# Micromouse Studio

**Plateforme 3D autour du robot Micromouse**, dans le navigateur : présentation interactive, assemblage du robot
et du labyrinthe avec leur coût, et à terme simulation.

🔗 **Démo en ligne : [micromouse-studio.vercel.app](https://micromouse-studio.vercel.app)** (une présentation de démonstration est prête dès la première visite) · Stack : TypeScript · three.js (WebGL 2) · Vite · pdf.js

## Fonctionnalités

- **Présentation dans un labyrinthe 3D** : un robot Micromouse parcourt un labyrinthe 16 × 16 réaliste et, à chaque
  arrêt, projette tes slides sur le mur en face de lui (plein écran net ou projection 3D, plusieurs slides par mur).
- **Assemblage en direct et coûts** : le robot puis le labyrinthe se construisent composant par composant, avec le
  prix de chacun et le total qui monte (nomenclature modifiable, devise au choix).
- **Animations des slides** : transitions variées et révélation du contenu bloc par bloc, détectée automatiquement
  sur l'image (aucun réglage à refaire quand les slides changent).
- **Sans code et hors-ligne** : tout se règle dans l'interface, tout est sauvegardé dans le navigateur ; aucune
  requête réseau une fois installé.
- **Qualité** : logique testée (76 tests unitaires), CI GitHub Actions, typage strict.

## Feuille de route

- [x] Présentation interactive dans le labyrinthe
- [x] Assemblage du robot et du labyrinthe, coûts en DH
- [x] Animations des slides et révélation bloc par bloc
- [ ] Simulateur : exploration du labyrinthe par le robot (algorithme flood fill), vitesse et temps de course
- [ ] Éditeur de labyrinthes (dessin des murs, import des labyrinthes de compétition)

Contribuer : voir [CONTRIBUTING.md](CONTRIBUTING.md). Plan de la présentation et répartition de l'équipe : [docs/PLAN_PRESENTATION.md](docs/PLAN_PRESENTATION.md).

## Démarrer (3 commandes)

Prérequis : **Node.js ≥ 22.18** (LTS 22 ou 24) et Chrome / Edge récents (WebGL 2).

```bash
npm install          # une seule fois (connexion requise uniquement pour cette étape)
npm run present      # vérifie les types, construit, puis ouvre la présentation (http://127.0.0.1:4173)
npm test             # tests de la logique (labyrinthe, répartition, navigation, validation)
```

Autres scripts : `npm run dev` (développement, http://127.0.0.1:5173), `npm run build`, `npm run preview`.
Les scripts appellent les outils via `node ./node_modules/...` : ils fonctionnent aussi dans un dossier dont le chemin
contient des espaces ou « & ».

Une fois installé, **aucune requête réseau** n'est faite : polices système, textures procédurales, worker et données
pdfjs servis localement.

## Préparer la présentation (écran de configuration)

1. **Bibliothèque** : glisse tes slides (PNG, JPG, WebP, PDF — une slide par page — ou un dossier entier), ou clique
   « Slides de démonstration » pour tester. Tri naturel des noms (Slide2 avant Slide10).
   PowerPoint : *Fichier > Exporter > PDF* (ou PNG), puis importe le résultat.
2. **Plan** : « Tout ajouter dans l'ordre », ou sélectionne des slides puis « Ajouter à la présentation ».
   Slide de garde (optionnelle), arrêts, slide de clôture (obligatoire). Réordonne par glisser-déposer, ↑ / ↓ ou
   Alt+↑ / Alt+↓. ⚙ = label (timeline), ajustement (contenir / remplir), note.
   - **Auto** : les slides sont réparties équitablement sur les arrêts (ex. 25 slides, 10 arrêts max → 5 arrêts de 3 et
     5 de 2). Au-delà du nombre d'arrêts, plusieurs slides s'enchaînent sur le même mur (« suivant » change la slide
     sans bouger le robot ; pastilles « 2/3 »).
   - **Manuel** : une carte par arrêt ; glisse les slides d'un arrêt à l'autre, ajoute, fusionne ou scinde des arrêts.
     « Répartir automatiquement » revient à l'auto.
3. **Paramètres** : seed du labyrinthe (aperçu 2D en direct), nombre max d'arrêts, **vitesse du robot**
   (×0,5 lente → ×2,5 très rapide), **affichage des slides** (plein écran net, ou projetées sur le mur en 3D),
   **plusieurs slides sur le même mur** (activé / désactivé, nombre max par mur, disposition « une à la fois » ou
   « côte à côte » en mosaïque), **animation des slides** (variée, projection laser, tuiles, zoom, fondu, aucune),
   **révélation bloc par bloc**, qualité, réactions du robot, cinématique d'immersion. Export / import JSON.
4. **Assemblage et coûts** (dans Paramètres) : avant d'entrer dans le labyrinthe, le micromouse puis le labyrinthe se construisent en
   3D, composant par composant, avec le prix de chacun et le total qui monte. « Composants et prix… » ouvre la
   nomenclature : nom, précision, catégorie (micromouse / labyrinthe), quantité (saisie, ou **comptée sur le
   labyrinthe généré** pour les murs et les poteaux), prix unitaire, ordre d'apparition (↑ ↓), pièces 3D animées
   avec la ligne. Avancement automatique (durée par composant) ou au clic, devise (DH par défaut), mention sous le
   total. Prix par défaut **relevés au Maroc en décembre 2026** (robot 1 552 DH, labyrinthe 3 622 DH), détail et
   sources dans [docs/BUDGET.md](docs/BUDGET.md) ; à confirmer par devis.

Tout est sauvegardé automatiquement dans le navigateur (IndexedDB) et restauré à la réouverture.
**Entrée** ou le gros bouton lance la présentation. L'URL `#/play?s=n` (slide) ou `#/play?b=k` (étape de
l'assemblage) garde la position (rechargement sans perte).

## Pendant la présentation

| Touche | Action |
|---|---|
| → Espace PgDn Entrée, clic sur la scène | Suivant (compatible clickers) ; révèle d'abord le bloc suivant de la slide |
| ← PgUp | Précédent (masque le dernier bloc révélé, sinon le robot repart en marche arrière) |
| P | Assemblage : pause / reprise de l'avancement automatique |
| Début / Fin | Première / dernière slide |
| Maj + Début | Rejouer la cinématique d'immersion |
| chiffres puis Entrée | Aller directement à la slide n |
| + / − | Vitesse du robot, en direct (sauvegardée) |
| V | Slides en plein écran ↔ projetées sur le mur |
| T (ou survol du bord bas) | Timeline : clic = saut immédiat, Maj+clic = trajet animé |
| O | Vue du dessus (O pour revenir) |
| H | Masquer / afficher le HUD |
| F | Plein écran |
| Q | Qualité : auto → haute → basse |
| D | Mesures de performance (FPS, 1 % low, draw calls, triangles, mémoire, temps JS) |
| C | Activer / désactiver « clic = suivant » |
| . ou B | Écran noir |
| Échap | Menu pause (reprendre, retour à la configuration sans perdre l'état, plein écran, qualité) |

Déroulé : slide de garde plein écran avec le labyrinthe vivant en incrustation → **assemblage en direct** (le PCB
arrive sur un podium, puis chaque composant se pose avec sa fiche et son prix, le ticket de caisse s'imprime à droite
et le total défile ; ensuite le sol se déploie depuis la case de départ, les poteaux et les murs poussent en vague,
la peinture se répand ; écran du coût total avec la répartition micromouse / labyrinthe) → **mise sous tension** :
la LED verte s'allume, les LED d'état démarrent, les faisceaux infrarouges s'activent, une onde d'énergie parcourt
le sol et le parcours de la souris se dessine en lumière pendant que la caméra plonge vers le départ →
arrêts : la slide apparaît sur le mur puis **sort du mur et passe en plein écran** (image 2D nette, couleurs exactes ;
le rendu 3D est mis en pause pendant ce temps) ; elle y retourne quand le robot repart. En mode « sur le mur »,
la slide reste en 3D et occupe ~82 % de l'écran. Mosaïque : toutes les slides de l'arrêt s'affichent ensemble sur
le mur, la courante est encadrée, puis passe en plein écran. → arrivée au centre avec célébration → « suivant » :
vue d'ensemble du trajet coloré, marqueurs d'arrêts cliquables.

**Animations dans les slides** (aucun réglage par slide nécessaire, donc tu peux changer le contenu des slides
quand tu veux) :
- **Apparition** de chaque slide sur le mur et **transition** entre slides d'un même mur : projection laser
  (balayage), assemblage en tuiles, zoom en ouverture circulaire, fondu, ou aucune. « Variée » alterne les trois
  premières. Réglage global, et réglage par slide dans ⚙.
- **Révélation bloc par bloc**, comme les animations de puces de PowerPoint : les blocs (paragraphes, lignes de
  tableau, groupes de puces) sont **détectés automatiquement sur l'image** de la slide ; le titre et le pied de page
  restent visibles, chaque « suivant » balaie le bloc suivant, « précédent » le masque à nouveau. Les blocs masqués
  sont remplacés par le fond reconstruit de la slide (invisible). Une slide atteinte en reculant s'affiche en entier.
  Les photos pleine page et les slides à un seul bloc s'affichent directement. Aperçu des blocs détectés dans ⚙.

## Conseils pour la salle

- **Teste sur le projecteur de la salle**, en plein écran (F), avec la touche D : la qualité « Auto » ajuste
  bloom, ombres, détails puis résolution pour viser 60 images/s. Si la machine est faible, choisis « Basse ».
- Exporte tes slides en **PDF ou PNG 1920 × 1080** (16:9) : c'est le format le plus lisible sur les panneaux.
  Évite de mélanger les formats (un avertissement s'affiche si c'est le cas).
- Lance la présentation une fois avant la séance : les slides sont décodées à la volée, la première ouverture
  initialise le navigateur.
- Un clicker de présentation (PgUp / PgDn) fonctionne directement ; désactive « clic = suivant » (C) si tu
  manipules la souris pendant l'oral.

## Mode inspection

`http://127.0.0.1:4173/?debug&closeup` : le robot seul, à faire tourner à la souris (molette = zoom).

## Structure

```
src/core/     logique pure testée sous Node (labyrinthe, répartition, navigation, validation)
src/storage/  IndexedDB, bibliothèque d'assets, imports (images, PDF via pdfjs local, démo)
src/config/   écran de configuration (bibliothèque, plan, paramètres, aperçu 2D, styles)
src/play/     présentation 3D (moteur, monde, textures, robot, panneaux, caméra, effets, HUD, timeline, perf)
tests/        node:test
```

Références techniques du robot (moteurs 30:1 à encodeurs magnétiques, 4 paires IR, LiPo 2S, STM32, pont en H
L293DD, régulateur 3,3 V) : documentation Micromouse d'IEEE at UCLA, https://projects.ieeebruins.com/micromouse/
