# Micromouse Studio

**Plateforme 3D autour du robot Micromouse**, dans le navigateur : présentation interactive, assemblage du robot
et du labyrinthe avec leur coût, et simulateur des algorithmes d'exploration.

🔗 **Démo en ligne : [micromouse-studio.vercel.app](https://micromouse-studio.vercel.app)** (une présentation de démonstration est prête dès la première visite) · Stack : TypeScript · three.js (WebGL 2) · Vite · pdf.js

## Fonctionnalités

- **Présentation dans un labyrinthe 3D** : un robot Micromouse parcourt un labyrinthe 16 × 16 réaliste et, à chaque
  arrêt, projette tes slides sur le mur en face de lui (plein écran net ou projection 3D, plusieurs slides par mur).
- **Assemblage en direct et coûts** : le robot puis le labyrinthe se construisent composant par composant, avec le
  prix de chacun et le total qui monte (nomenclature modifiable, devise au choix).
- **Application de simulation de l'équipe**, réalisée par un membre de l'équipe et **intégrée telle quelle**
  (voir [Crédits](#crédits)) : import d'une photo ou d'un labyrinthe et validation IEEE, labyrinthe 3D interactif,
  dashboard et KPIs. En plein écran depuis l'écran principal, le simulateur ou **la présentation (touche M)**.
- **Simulateur** : la souris explore le labyrinthe à l'aveugle (suivi de mur, floodfill, exploration complète),
  revient au départ puis fait son speed run (BFS, Dijkstra ou A* avec coût des virages). Chrono, score de
  compétition (APEC), carte mentale au sol (murs découverts, numéros du floodfill), comparaison des algorithmes,
  vrais labyrinthes de compétition (UK, All America, Japon 32 × 32), import / export au format du simulateur mms.
  Accessible depuis l'écran principal ou **en pleine présentation (touche S)**, sur le même labyrinthe.
- **Animations des slides** : transitions variées et révélation du contenu bloc par bloc, détectée automatiquement
  sur l'image (aucun réglage à refaire quand les slides changent).
- **Sans code et hors-ligne** : tout se règle dans l'interface, tout est sauvegardé dans le navigateur ; aucune
  requête réseau une fois installé.
- **Qualité** : logique testée (93 tests unitaires), CI GitHub Actions, typage strict.

## Feuille de route

- [x] Présentation interactive dans le labyrinthe
- [x] Assemblage du robot et du labyrinthe, coûts en DH
- [x] Animations des slides et révélation bloc par bloc
- [x] Simulateur : exploration à l'aveugle, speed run, chrono et score, comparaison des algorithmes
- [x] Labyrinthes de compétition : import / export .txt et .num (simulateur mms), contrôle des règles
- [x] Application de simulation de l'équipe intégrée telle quelle, utilisable hors-ligne
- [ ] Éditeur de labyrinthes (dessin des murs)
- [ ] Diagonales et virages lissés dans le speed run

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
   total. Prix par défaut **relevés au Maroc en décembre 2026** (robot 1 552 DH ; labyrinthe 3 609 DH avec les
   274 murs du labyrinthe de la présentation), détail et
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
| S | Simulateur, sur le labyrinthe de la présentation (Échap pour revenir à la même slide) |
| . ou B | Écran noir |
| Échap | Menu pause (reprendre, simulation, retour à la configuration sans perdre l'état, plein écran, qualité) |

Déroulé : slide de garde plein écran avec le robot fini en incrustation (il tourne sur son podium) → **zoom
continu** vers le robot, dont les composants se retirent, puis **assemblage en direct** (chaque composant se pose sur
le PCB avec sa fiche et son prix, le ticket de caisse s'imprime à droite et le total défile ; ensuite le sol se déploie
depuis la case de départ, les poteaux et les murs poussent en vague, la peinture se répand, les **barrières
infrarouges** de départ et d'arrivée se posent sur leurs poteaux et le **chronomètre à afficheur 7 segments** sort du
plateau et démarre ; écran du coût total avec la répartition micromouse / labyrinthe) → **mise sous tension** :
la LED verte s'allume, les LED d'état démarrent, les faisceaux infrarouges s'activent, une onde d'énergie parcourt
le sol et le parcours de la souris se dessine en lumière pendant que la caméra plonge vers le départ →
arrêts (le chronomètre affiche le temps de course : il part quand le nez du robot coupe la barrière de départ,
s'arrête à la barrière d'arrivée, et ne compte pas les arrêts de lecture) : la slide apparaît sur le mur puis **sort du mur et passe en plein écran** (image 2D nette, couleurs exactes ;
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

## Application de simulation de l'équipe

Bouton **Application de l'équipe** de l'écran principal ou du simulateur, touche **M** pendant la présentation (ou
dans le simulateur), entrée du menu Pause. Elle s'ouvre en plein écran, **exactement comme l'original** (rien n'est
ajouté par-dessus) ; **Échap** ramène là où on était.

- `equipe/` contient les fichiers de son frontend (React + Vite + three.js) **sans aucune modification**, construits
  avec ses propres dépendances (`equipe/node_modules`, installées par `npm install`). `tests/equipe.test.ts`
  vérifie leurs empreintes SHA-256 : rien de plus, rien de moins que l'original.
- Son serveur (FastAPI + OpenCV) est remplacé par un équivalent qui tourne dans le navigateur
  (`src/equipe/` : son moteur et sa conversion d'images portés fonction par fonction), pour que le Studio reste
  100 % hors-ligne. Il renvoie le même JSON que son serveur : vérifié sur 43 cas (labyrinthes, photos, erreurs,
  paramètres) et écran par écran, en pixels, sur son application branchée sur son vrai serveur.
- Seule différence connue : sur une photo **JPEG**, le fond gris de l'image « Vérification Visuelle des Murs » peut
  différer d'un ou deux niveaux de gris (le navigateur ne décode pas le JPEG exactement comme OpenCV) ; les murs
  détectés et tous les résultats sont identiques.

## Simulateur

Bouton **Simulateur** de l'écran principal (URL `#/sim`), ou touche **S** pendant la présentation.

1. **Exploration à l'aveugle** : la souris ne connaît que le bord. *Main gauche / droite* : longe toujours le même
   mur (échoue quand le but est une « île », comme en compétition). *Floodfill* : numérote les cases jusqu'au but en
   supposant ouverts les murs inconnus, avance vers le plus petit numéro, recalcule à chaque mur découvert, puis revient
   au départ en continuant d'apprendre. *Exploration complète* : visite toutes les cases avant de courir.
2. **Speed run** sur la carte apprise : *BFS* (moins de cases), *Dijkstra* et *A\** (cases + virages ; même chemin,
   A* développe moins d'états).
3. **Score** = temps du run + temps passé à explorer ÷ 30 (règle APEC). Le temps vient d'un modèle de notre robot
   (0,5 m/s en exploration, 1,5 m/s et 2 m/s² en ligne droite, virages à 0,5 m/s), réglable dans « Hypothèses du
   robot ». Capteurs parfaits et pas de glissement : la simulation est optimiste.

| Touche | Action |
|---|---|
| Espace | Lecture / pause |
| ← / → | Étape précédente / suivante |
| Début / Fin | Recommencer / aller à la fin |
| + / − | Vitesse de lecture (×1 à ×20) |
| 1 à 4 | Main gauche, main droite, floodfill, exploration complète |
| V | Caméra : ensemble → dessus → suivre le robot |
| C | Tableau comparatif (export CSV) |
| M | Application de simulation de l'équipe |
| Échap | Fermer |

Thème **clair** par défaut (palette Open Color, scène 3D sur fond gris clair), avec le bandeau sarcelle du
diaporama ; bouton **☾ Sombre / ☀ Clair** en haut à droite, choix mémorisé dans le navigateur. Le sol du labyrinthe
reste noir dans les deux thèmes, comme en compétition.

Le générateur produit des labyrinthes **de compétition** : un seul accès au but, un mur sur chaque poteau, des
boucles (le plus court n'est pas toujours le plus rapide) et des murs du but qui ne touchent rien (les suiveurs de
mur échouent). Le moteur de cette course (`src/core/solvers.ts`) est une extension du Studio, inspirée du moteur
Python de l'équipe, testée sur 13 labyrinthes de compétition réels.

### Crédits

L'application de simulation (`equipe/`, et son moteur Python et son convertisseur OpenCV, portés dans
`src/equipe/` pour fonctionner hors-ligne) est le travail d'un membre de l'équipe. Elle est intégrée telle quelle :
toute évolution se décide avec son auteur, dans son propre dépôt.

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
src/core/     logique pure testée sous Node (labyrinthe, répartition, navigation, validation,
              grille et formats mms, course chronométrée)
src/sim/      simulateur (interface, vue 3D, labyrinthes de compétition)
equipe/       application de simulation de l'équipe : ses fichiers, sans modification
src/equipe/   son serveur rendu au navigateur (moteur, conversion d'images, API) et ouverture en plein écran
src/storage/  IndexedDB, bibliothèque d'assets, imports (images, PDF via pdfjs local, démo)
src/config/   écran de configuration (bibliothèque, plan, paramètres, aperçu 2D, styles)
src/play/     présentation 3D (moteur, monde, textures, robot, panneaux, caméra, effets, HUD, timeline, perf)
tests/        node:test
```

Références techniques du robot (moteurs 30:1 à encodeurs magnétiques, 4 paires IR, LiPo 2S, STM32, pont en H
L293DD, régulateur 3,3 V) : documentation Micromouse d'IEEE at UCLA, https://projects.ieeebruins.com/micromouse/
