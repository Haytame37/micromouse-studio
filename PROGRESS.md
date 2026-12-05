# PROGRESS — Micromouse Studio

Légende : ✅ fait · 🧪 testé (comment) · ⚠️ non testé / limite connue.
Environnement de test : Fedora 44, Node 24.22, Chrome 158 headless piloté par Playwright (installé hors projet),
GPU réel AMD Radeon Vega 8 (iGPU, ANGLE/OpenGL), 1920 × 1080 et 1600 × 900, DPR 1.

## Résumé des vérifications

| Vérification | Résultat |
|---|---|
| `npm run build` (tsc strict + Vite) | 🧪 passe, sans erreur |
| `npm test` (node:test, sans dépendance) | 🧪 **82 / 82** verts |
| Scripts dans un chemin avec « & » et espaces | 🧪 `build`, `test`, `dev`, `preview` OK sous Linux (`…/R&D Projets & Tests/…`) · ⚠️ Windows cmd non testé (aucune machine Windows) |
| Requêtes réseau externes | 🧪 **0** (configuration, import PDF, présentation complète, mode dev et build) |
| Erreurs console | 🧪 0 sur tous les parcours automatisés |

## Étapes

1. **Fondations** ✅ — Vite 8.4.0, TypeScript 7.0.2 (strict, `erasableSyntaxOnly`), three 0.187.0, pdfjs-dist 6.5.438
   (versions épinglées, aucune autre dépendance). IndexedDB (assets, blobs, miniatures, projet). Import :
   - 🧪 PNG, JPG, PDF 4 pages (rendu 1920 px), tri naturel (Slide1, Slide2, Slide10), PPTX refusé avec le message
     demandé, PDF corrompu et .txt signalés sans bloquer les autres fichiers.
   - 🧪 dossier : sélecteur `webkitdirectory` et glisser-déposer récursif implémentés · ⚠️ glisser-déposer de dossier
     réel non automatisable (testé : sélecteur de fichiers).
   - ✅ annulation d'import (bouton « Annuler ») · ⚠️ non testée automatiquement.
   - ✅ slides de démonstration 2–60 (thème Micromouse tiré de la référence IEEE UCLA) 🧪.
2. **Écran de configuration** ✅ 🧪 — bibliothèque (vignettes paresseuses : 27 images chargées sur 300 tuiles,
   rafraîchissement 23 ms), sélection clic / Maj / Ctrl+A, suppression avec confirmation ; plan (garde, arrêts,
   clôture), liste déroulante à vignettes, glisser-déposer (bibliothèque → emplacement, ligne → arrêt), ↑/↓,
   Alt+↑/↓, options (label, ajustement, note), modes auto / manuel (fusionner, scinder, ajouter, revenir à l'auto),
   validation en ligne (arrêt vide, capacité, clôture, plafond par arrêt, ratios mixtes), aperçu 2D en direct,
   paramètres, raccourcis, export / import JSON (P2 ; export 🧪, import ⚠️ non automatisé). Mise en page à
   onglets sous 1100 px 🧪.
3. **Labyrinthe, monde, robot, navigation, panneaux** ✅ 🧪 — DFS Mulberry32 (centre 2×2 fusionné, une
   seule entrée, départ ouvert au nord) rendu « de compétition » (boucles, but en île, un mur par poteau), BFS, arrêts = virages face à un mur (écart ≥ 2), recherche de seed
   (≤ 2000), trajectoire à virages lissés + pivots sur place, plusieurs slides par arrêt (fondu 400 ms, pastilles).
4. **Scénario complet** ✅ 🧪 — couverture + incrustation 3D (coins arrondis, rotation lente, LED qui respire),
   cinématique 4,5 s une seule fois (Maj+Début la rejoue), arrêts en lecture, arrivée + célébration (rotation,
   LED arc-en-ciel, zone verte pulsante, 300 confettis, étincelles) uniquement en séquence, grue 3 s → vue
   d'ensemble (trajet coloré par tronçon, marqueurs cliquables 🧪, vignette de clôture), menu Échap (retour à la
   configuration puis relance à la même slide 🧪), timeline (saut 🧪, Maj+clic animé 🧪, chiffres + Entrée 🧪).
5. **Réalisme** ✅ — murs : peinture blanc cassé en coordonnées monde (deux échelles non commensurables),
   veinage, patine, salissure basse, éclats rares sur les arêtes, dessus laqué rouge usé ; sol MDF noir : rayures,
   poussière au pied des murs et dans les culs-de-sac, traces de pneus le long du **trajet réel**, marques
   circulaires des pivots, jonctions tous les 4 cellules ; **600 décals** instanciés (16 variantes d'atlas, recadrage,
   rotation, échelle, opacité, miroir et teinte aléatoires par (seed, cellule, face), plus d'usure aux virages).
   Lumière clé chaude + remplissage froid + RoomEnvironment, ACES, une seule lumière à ombres (frustum serré,
   alignement texel), −0,15 EV en lecture, lueur de slide teintée, LED qui éclaire les murs, vignettage.
   Slides rendues **après** le bloom et sans tone mapping (texte net, couleurs exactes), test de profondeur manuel.
   Robot : PCB sérigraphié (pistes, vias, pastilles ENIG, logo original), 57 composants CMS (LQFP64 avec repère,
   SO-20, QFN, SOT-223, SOT-23, quartz, JST, 20 R, 14 C, 5 LED), 2 micro-moteurs 30:1 + encodeurs magnétiques,
   jantes imprimées 3D (lignes d'impression), pneus à bande de roulement, LiPo 2S sous gaine + fils, 4 paires IR sur
   ergots (faisceaux pulsés, un émetteur à la fois, longueur = distance réelle au mur), interrupteur, buzzer,
   boutons, patin arrière PTFE, vis M2, entretoises. Groupes nommés : `body`, `wheelL`, `wheelR`, `irFL`, `irFR`,
   `irL`, `irR`, `led1…4`, `ledPower`. Mode `?debug&closeup` 🧪.
6. **Animations et réactions** ✅ — accélération ×1,6 en ligne droite ≥ 3 cellules (LED cyan, FOV, poussière),
   ralentissement dans les virages enchaînés (LED ambre), cabrage / tangage (ressort amorti), scan aux
   intersections, marche arrière (LED bleue, roues inversées), repos (LED qui respire), frappe de mur
   déterministe ≤ 1 trajet sur 4 jamais deux de suite, **sans interpénétration** (🧪 sur 60 seeds : pénétration
   ajoutée ≤ 0,03 u, contact effectif), étincelles + tremblement ≤ 80 ms + recalage oscillant (🧪 1 événement observé
   en navigateur). Désactivables dans les paramètres.
7. **Performance et robustesse** ✅ — pas fixe 60 Hz + interpolation, murs/poteaux/décals instanciés, résolution
   dynamique (pixelRatio effectif ∈ [0,6 ; min(DPR, 2)], hystérésis + sondage), ordre de dégradation
   bloom → ombres douces → décals et normal maps → résolution, MSAA adaptatif (4 → 2 → 0 selon les pixels),
   ombre recalculée seulement si quelque chose bouge, fenêtre glissante de textures (précédente / courante /
   suivante, miniature en attendant la HD), overlay D. Robustesse 🧪 : WebGL indisponible (message lisible),
   perte / restauration de contexte, onglet masqué (simulation figée), URL `#/play?s=n` restaurée au rechargement,
   fichiers illisibles. ⚠️ Non testés : changement de devicePixelRatio (écouteur `matchMedia` en place), quota
   IndexedDB atteint (message prévu), slide manquante affichée en image de remplacement (logique en place,
   validée par test unitaire côté validation).
8. **Tests et documentation** ✅ — README (3 commandes, touches, conseils salle), ce fichier, QUESTIONS.md.
9. **Simulateur (4 décembre 2026)** ✅ 🧪 — course chronométrée (`src/core/grid.ts`, `src/core/solvers.ts`) :
   main gauche / droite, floodfill, exploration complète, speed run BFS / Dijkstra / A*, chrono (profil
   trapézoïdal) et score APEC ; formats mms .txt / .num ; 13 labyrinthes de compétition réels ; générateur « de
   compétition » (boucles, but en île). 🧪 `tests/sim.test.ts` (6 tests) ; parcours Playwright
   (`#/sim`, touche S en présentation puis Échap, menu pause, 3 tailles d'écran) : 0 erreur console.
10. **Application de simulation de l'équipe intégrée telle quelle (4 décembre 2026)** ✅ 🧪 — à la demande de
   son auteur, son application n'est plus réimplémentée dans le simulateur : `equipe/` contient ses fichiers sans
   modification, construits avec ses dépendances (`npm run equipe:build` → `public/equipe/`) et ouverts en plein
   écran, sans rien par-dessus (`src/equipe/ouvrir.ts` : bouton du Studio et du simulateur, touche M en
   présentation, Échap pour revenir). Son serveur FastAPI est remplacé dans le navigateur (`src/equipe/api.ts`,
   moteur `analyze.ts` et conversion d'images `imageMaze.ts` portés fonction par fonction, `navigateur.ts`).
   🧪 `tests/equipe.test.ts` (empreintes SHA-256 de ses fichiers ; 39 réponses de son vrai serveur : labyrinthes,
   erreurs mot pour mot, formulaire invalide), `tests/analyze.test.ts` (132 analyses), `tests/imageMaze.test.ts` ;
   Playwright : même JSON que son serveur sur 43 cas, images de contrôle identiques au pixel (warpPerspective et
   resize INTER_AREA d'OpenCV 5.1 reproduits) sauf le fond d'un JPEG (décodage du navigateur, ±1-2 niveaux) ;
   10 / 12 écrans identiques au pixel à son application sur son serveur (les 2 autres : ce même fond JPEG) ;
   ouverture / Échap depuis le Studio, le simulateur et la présentation : 0 erreur console.
11. **Couverture « vitrine » et chronométrage du labyrinthe (5 décembre 2026)** ✅ 🧪 — l'incrustation de la
   slide de garde montre le robot fini sur son podium (orbite lente) ; « suivant » lance un zoom continu de 2,4 s
   vers l'assemblage, sans fondu au noir (l'incrustation s'agrandit, la caméra tourne autour du robot, ses
   composants se retirent, il reste le PCB ; un « suivant » pendant le zoom attend sa fin). Nomenclature : la ligne
   « Chronomètre » devient 3 lignes avec pièces 3D (barrière infrarouge de départ 4 DH, d'arrivée 4 DH, chronomètre
   à afficheur 7 segments 272 DH : même total, 5 161,40 DH) ; un projet enregistré avant est converti à
   l'ouverture. 3D (`src/play/timing.ts`) : capteurs sur les poteaux de la sortie de la case de départ et de
   l'entrée de la zone centrale, faisceau rouge stylisé (coupé quand le robot passe), chronomètre incliné au bord
   du plateau, 4 chiffres 7 segments en géométrie (SS.cc, puis MM:SS). Temps (`src/core/timing.ts`) : course
   continue entre les deux faisceaux (nez du robot), mêmes vitesses et accélérations que le robot, sans les
   arrêts de lecture ; il ne dépend que de la position (juste après un saut ou un retour). 🧪
   `tests/timing.test.ts`, `tests/bom.test.ts`, `tests/nav.test.ts` ; Playwright : couverture, zoom, étapes des
   barrières et du chronomètre, chrono 00.00 au départ → 07.65 au 1er arrêt → 40.97 à l'arrivée (seed 2616) :
   0 erreur console.

## Mesures (navigateur headless, GPU AMD Radeon Vega 8 intégré, 1920 × 1080, DPR 1, 25 slides)

| Qualité | État | FPS moyen* | Draw calls | Triangles | Textures (estim.) | Temps JS / frame | Palier atteint |
|---|---|---|---|---|---|---|---|
| Haute | trajet | 39 | 51 | 103 660 | 269 Mo | 2,8 ms | max (MSAA 2×) |
| Haute | lecture | 43 | 38 | 21 090 | 301 Mo | 2,2 ms | max |
| Haute | vue d'ensemble | 43 | 43 | 54 870 | 280 Mo | 2,2 ms | max |
| Auto | trajet | 52 | 38 | 103 647 | 260 Mo | 2,4 ms | sans bloom |
| Auto | lecture | 55 | 25 | 21 077 | 280 Mo | 1,5 ms | sans bloom, ombres dures |
| Auto | vue d'ensemble | 59 | 29 | 53 657 | 258 Mo | 1,7 ms | + sans détails |
| Basse | trajet / lecture | 60 | 24–37 | ≤ 102 447 | 243–275 Mo | 1,5–2,1 ms | résolution 75 % |

\* **FPS réel à valider par l'utilisateur avec la touche D** : un navigateur headless n'est pas représentatif
(composition et synchronisation différentes). Les budgets mesurables sont tenus : draw calls ≤ 59 (budget 150),
triangles ≤ 104 k (budget 1,5 M), textures ≤ 350 Mo (budget 400 Mo, estimation logicielle), JS ≤ 3,3 ms (budget 4 ms).

Autres chiffres mesurés :
- Robot : **42 162 triangles, 15 draw calls** (budgets 60 000 / 25).
- Génération procédurale : textures GPU 198–275 ms, texture « macro » du sol 35–46 ms, chargement complet
  d'un labyrinthe ≈ 0,9–1,0 s (budget 2 s).
- Saut timeline mesuré dans la page : **275–282 ms** jusqu'à l'état stable avec la texture HD déjà chargée
  (critère ≤ 300 ms) ; test unitaire : ≤ 0,3 s simulées.
- Bibliothèque de 300 slides : défilement 35 ms, rafraîchissement 23 ms ; plan de 300 lignes reconstruit en 99 ms.

## Critères de réussite

1. ✅ 🧪 build et tests passent ; scripts OK dans un chemin avec « & » (Linux) · ⚠️ Windows cmd non vérifié.
2. ✅ 🧪 PNG, JPG, PDF et démonstration apparaissent dans la bibliothèque.
3. ✅ 🧪 M = 25, maxStops = 10 → 10 arrêts de 2 ou 3, ordre conservé ; M ≤ capacité → 1 slide par arrêt.
4. ✅ 🧪 clôture toujours au centre ; dernière slide de contenu sur le dernier arrêt-mur.
5. ✅ 🧪 saut timeline ≤ 300 ms sans rejouer d'animation (ni célébration).
6. ✅ usure non répétée par construction (UV monde à deux échelles + variation par instance + 600 décals uniques) ;
   🧪 captures à deux arrêts distincts comparées visuellement · ⚠️ pas de comparaison automatique d'images.
7. ✅ 🧪 aucune requête réseau externe.
8. ✅ ce rapport.

## Mise à jour 2 (2026-12-01) — vitesse, plein écran, plusieurs slides par mur, robot

- ✅ 🧪 **Vitesse du robot** : réglage ×0,5 → ×2,5 (curseur dans Paramètres) et touches + / − en direct (sauvegardé).
  Vitesses × k et accélérations × k² : même profil, durée ÷ k. Test unitaire : ×0,5 > 1,6 × durée normale,
  ×2 < 0,7 × ; arrivée exacte ; changement pendant un trajet.
- ✅ 🧪 **Slides en plein écran** (par défaut) : à l'arrêt, la slide apparaît sur le mur puis s'étend à tout l'écran
  en 2D (image d'origine, nette), fondu enchaîné entre slides d'un même mur, pastilles « 2/3 » qui s'effacent après
  2,5 s, retour vers le mur au départ. Rendu 3D suspendu quand la slide couvre l'écran (0 draw call mesuré).
  Touche V et réglage « Affichage des slides ».
- ✅ 🧪 **Plusieurs slides sur le même mur** : option explicite (désactivée = une slide par arrêt, message d'erreur
  dédié si le labyrinthe n'a pas assez d'arrêts) ; disposition « une à la fois » ou « côte à côte » (mosaïque :
  grille optimisée, slide courante encadrée et mise en avant, les autres atténuées). Tests unitaires 🧪.
- ✅ 🧪 **Robot amélioré** : occlusion ambiante cuite sur le PCB, vernis (clearcoat), marquages laser des circuits
  (STM32F405, L293DD, AZ1117, 702…) et codes des résistances, ménisques de soudure (≈ 160), réducteurs ouverts
  (engrenages laiton / acier, entretoises), cosses moteur soudées, ergots IR imprimés 3D (lignes d'impression),
  phototransistors à lentille, gaine thermo plissée, moyeux de roue côté moteur, ombre de contact au sol.
  Mesuré : **49 198 triangles, 20 draw calls** (budgets 60 000 / 25).
- 🧪 Régression complète (25 slides, parcours, timeline, célébration, frappe de mur) : 0 erreur console, 0 requête externe.
  Tests unitaires : **60 / 60**.

## Mise à jour 3 (2026-12-03) — assemblage et coûts en DH, animations dans les slides

- ✅ 🧪 **Assemblage en direct avant le labyrinthe** : 18 composants par défaut (13 micromouse, 5 labyrinthe), chacun
  avec ses pièces 3D qui arrivent sur le robot (shader d'assemblage : chute en douceur, matérialisation, lueur) puis
  sur le labyrinthe (sol qui se déploie depuis le départ, poteaux et murs qui poussent en vague dans l'ordre du
  parcours BFS, peinture qui se répand). Caméra « studio » par pièce, podium, ligne de rappel vers la pièce, fiche
  composant, ticket de caisse, compteur qui défile, badge « + prix », écran du total avec la répartition.
  Navigation : chaque étape est une position du directeur (suivant / précédent / timeline / URL `?b=k`), avancement
  automatique ou au clic, P = pause. Tests unitaires 🧪 (nomenclature, totaux, format français, navigation).
- ✅ 🧪 **Transition créative** : mise sous tension (LED d'alimentation, LED d'état, faisceaux IR), onde d'énergie
  sur le sol, parcours dessiné en lumière, caméra qui plonge depuis la vue du total jusqu'au départ.
- ✅ 🧪 **Nomenclature modifiable** : éditeur (catégorie, nom, précision, quantité saisie ou comptée sur le
  labyrinthe, prix unitaire, pièces 3D, ordre, ajout / suppression, liste par défaut) ; totaux en direct ;
  validation (prix à 0, liste vide).
- ✅ 🧪 **Animations des slides** : apparition et transition (projection, tuiles, zoom, fondu, aucune), réglage
  global + par slide, durées adaptées à chaque animation (test unitaire), en 3D et en plein écran (découpe CSS).
- ✅ 🧪 **Révélation bloc par bloc automatique** : détection sur l'image (test unitaire : titre + puces, barre
  latérale, pied de page, barre d'accent au-dessus du titre, photo), fond reconstruit ligne par ligne, balayage
  avec front lumineux, en 3D et en plein écran ; aperçu des blocs dans les options de la slide.
- Mesures (headless, 1600 × 900) : assemblage 13 à 43 draw calls, ≤ 68 000 triangles ; parcours inchangé.
  Tests unitaires : **76 / 76** ; `npm run build` ✅ ; 0 erreur console.
- ⚠️ Prix par défaut **indicatifs** (ordre de grandeur) : à remplacer par les prix réels (voir QUESTIONS.md).

## Non fait / propositions (une ligne chacune, non implémentées volontairement)

- Audio (moteurs, bip du buzzer à chaque arrêt) — interdit par le cahier des charges.
- Vue présentateur (notes + slide suivante sur un second écran) — interdit par le cahier des charges.
- Autres tailles de labyrinthe (8 × 8 pour les petites présentations, 32 × 32 « half-size ») — interdit.
- Mode « exploration floodfill » dans la présentation elle-même (aujourd'hui : dans le simulateur, touche S).
