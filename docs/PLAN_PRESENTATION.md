# Plan de la présentation : projet Micromouse (15 min, 3 personnes)

Version actuelle (4 décembre 2026) : deux diaporamas qui se suivent, plus Micromouse Studio (assemblage 3D,
parcours du labyrinthe, simulation).

- **Partie 1 : la v21 de l'équipe** (`micromouse-presentation-v21-89848ac3.pptx`, 15 slides), **utilisée telle
  quelle**, sans rien modifier : définition, règles, phases, compétitions, records, dimensions, algorithmes,
  Flood Fill, plus court vs plus rapide, « Vers notre solution ». Sa slide 14 annonce la suite : « Des questions
  avant de passer à notre solution ? ».
- **Partie 2 : « Notre solution »** (`Presentation_finale/Micromouse_partie2_notre_solution.pptx`, 10 slides,
  générée par `build_partie2.js`), dans le style de la v21 et dans l'ordre des 4 points de sa slide 13 :
  architecture et capteurs (10, 10+), contrôle et asservissement (11), navigation orientée vitesse avec la
  démonstration (12, 12+), budget (13), bilan (14), merci, sources. Budget en DH : [BUDGET.md](BUDGET.md).
- L'ancien diaporama sombre (`Micromouse_presentation_finale.pptx`, plan v13 ci-dessous) est conservé ; la
  partie 2 reprend le contenu de ses slides 6 à 9 et 15 à 18, la v21 couvre les autres.

**Fil rouge** : *un robot autonome, un labyrinthe inconnu, le chrono.* On commence par **construire** le robot et
le labyrinthe sous les yeux du public, avec leur coût. Ensuite le robot entre dans le labyrinthe, et chaque arrêt
répond à une question : quelles sont les règles ? comment le robot perçoit-il ? comment décide-t-il ?

## 1. Déroulé (15 min)

| Temps | Séquence | Support |
|---|---|---|
| 0:00 | Slide de garde | v21-1 |
| 0:20 | **Assemblage en direct** : robot puis labyrinthe, prix et total | séquence 3D de l'application |
| 1:50 | **Partie 1 : de la théorie à notre solution** (règles, compétitions, algorithmes) | v21-2 à v21-14 |
| 7:50 | **Partie 2 : notre solution** (architecture, capteurs, contrôle) | partie 2, slides 1 à 4 |
| 10:00 | **Démo de la simulation** (touche S, puis M pour le moteur IEEE de l'équipe) | partie 2, slide 5 + simulateur |
| 12:00 | Résultats de la simulation, budget, bilan | partie 2, slides 6 à 8 |
| 14:00 | Merci, questions | partie 2, slide 9 (centre du labyrinthe) |

Les sources de chaque partie (v21-15, partie 2 slide 10) restent en fin de fichier, à montrer si on les demande.
Le déroulé ci-dessous (plan v13) reste valable pour le contenu de l'oral.

A, B et C restent à attribuer. C devrait être le camarade qui a fait la simulation. B, celui qui a relevé les prix,
répond aux questions sur le budget.

## 2. Slide par slide (plan v13, historique)

« v13-n » et « v12c-n » renvoient aux slides des essais existants. Pour chaque slide : le message à retenir, puis
la source et ce qu'il faut changer.

### Ouverture (A, puis B)

**0. Slide de garde** : v13-1 (« MICROMOUSE, l'intelligence derrière le labyrinthe »). Ajouter les 3 noms, la
filière, l'établissement, l'encadrant et la date.

**Assemblage en direct (B, 1 min 30)** : dans l'application, avancement au clic.
- À dire : une phrase par famille de composants (« le cerveau… les yeux infrarouges… les moteurs… l'énergie »),
  puis « et il lui faut un terrain : 256 cases, 274 murs ».
- Sur l'écran du total : « **1 552 DH** pour le robot, **3 609 DH** pour le labyrinthe : **5 161 DH**. On y
  reviendra. »

### Partie 1 : le défi (A, 3 min)

**1. Trois phases, un seul chrono** : v13-4 (explorer, calculer, courir). La v13-10 (exploration / speed run) dit
la même chose : la supprimer.

**2. Le robot : règles et dimensions** : fusionner v13-2 et v13-5. Message : *autonome, ≤ 25 cm au sol même en
virage, hauteur libre.*

**3. Le labyrinthe : un piège réglé au millimètre** : v13-3, à garder telle quelle.

**4. Trois pays, trois concours** : fusionner v13-6, v13-7 et v13-8 en **un seul tableau** (Japon, USA, UK :
catégorie, case, grille, durée, runs). ⚠ Corriger la durée All Japan classique, qui vaut 7 min sur v13-7 et
5 min sur v13-8 : vérifier sur ntf.or.jp.

**5. La notation : la recherche coûte des secondes** : v13-9, à garder.

### Partie 2 : le robot (B, 3 min)

**6. Voir, mesurer, décider, piloter** : v12c-24 (chaîne de la boucle de contrôle) + photo annotée v12c-25
(Green Giant, CC BY-SA). Message : *chaque tour de boucle se termine par une commande aux moteurs.*

**7. Comment un capteur IR voit un mur** : schéma de v12c-32 (LED, mur, phototransistor). Retirer TCRT5000 et
SFH4550, sauf si on les explique : notre robot utilise des LED IR et des phototransistors séparés.

**8. Glissement : quand les roues comptent faux** : v13-12. C'est pour ça que notre robot a un gyroscope
MPU-6050.

**9. Budget** (nouvelle slide), contenu tiré de BUDGET.md :
- deux gros chiffres, **robot 1 552 DH** et **labyrinthe 3 609 DH** ;
- les postes les plus chers : plateau MDF (1 360), découpe et montage (1 000) et peinture (550) pour le
  labyrinthe ; carte Nucleo (280), PCB (250), batterie et chargeur (220 chacun) pour le robot ;
- **notre choix** : moteurs N20 achetés au Maroc (240 DH) plutôt que Pololu importés (≈ 1 130 DH avec la douane
  et le port), donc un robot 2 fois moins cher ;
- une ligne de sources (boutiques marocaines, relevé du 3 décembre 2026).

### Partie 3 : le cerveau (C, 3 min 30 + démo 2 min)

**10. Le labyrinthe est un graphe** : v13-16 (V = 256, E ≤ 480).

**11. Suivre un mur ne suffit pas** : v13-17. Annoncer la démo : « on l'a simulé sur notre labyrinthe ».

**12. Floodfill : numéroter, avancer, corriger** : v13-18, à garder (c'est la slide-clé).

**13. Dijkstra et A\*** : fusionner v13-19 et v13-20 sur une seule slide (graphe à gauche, f = g + h à droite).

**14. Comparaison des algorithmes** : v13-21.

**Démo de la simulation (2 min)** : touche **S** sur la slide 15, le simulateur s'ouvre sur le labyrinthe de la
présentation (Échap pour revenir). Touche 1 : la main gauche visite 202 cases et revient au départ. Touche 3 :
le floodfill atteint le but après 123 cases, revient, puis fait son speed run (79 cases, 45 virages, 32,0 s ;
score 35,8 s). Touche C : le tableau comparatif. Vitesse de lecture ×5 ou ×10 (touches + / −). Vidéo de secours
importée comme slide.

### Conclusion (A, 1 min 30)

**15. Ce que font les meilleurs** : fusionner v13-11 (diagonales), v13-13 (aspiration) et v13-15 (records) en
une slide de 3 cartes. ⚠ Corriger « Min7.1 · JP » : Min7 est le robot de Ng Beng Kiat, de **Singapour** (à
vérifier dans le rapport NTF 2011). ⚠ « Virages à 6 g » n'a pas de source : retirer le chiffre, garder 38 g de
robot pour 150 g d'appui.

**16. Bilan et suite** (nouvelle slide) : ce qu'on a fait (règles étudiées, robot conçu et chiffré, algorithmes
comparés, simulation) ; la suite (commander les pièces, fabriquer le PCB, tests réels, diagonales).

**Slide de clôture** : v13-22 (« Merci ! Des questions ? »), affichée au centre du labyrinthe.

**Retirées** : v13-7, v13-8 et v13-10 (fusionnées), v13-14 (photos Green Giant, réutilisées en 6), et toute la
partie coûts de la v12c (remplacée par l'assemblage 3D et la slide 9).

## 3. Règles de forme (pour les 3 parties)

- **Style de la v21** pour les deux parties : fond crème, bandeau sarcelle à gauche avec le numéro de partie,
  titre souligné de jaune, sous-titre en italique, Arial. **« Ping-pong » clair / sombre** dans la partie 2 :
  ouverture, démonstration et remerciements en sombre, le reste en clair.
- Taille du texte : celle de la v21 (titres 24 pt, texte 13,5 à 16,5 pt), pour que les deux parties se
  ressemblent. Vérifier la lisibilité du fond de la salle à la répétition.
- Une idée par slide. Les sources en bas, en petit : c'est le point fort de nos essais, à garder.
- Export en **PDF 16:9** (une page par slide), puis import dans Micromouse Studio (Bibliothèque → Importer).
- Les cartes côte à côte apparaissent ensemble avec la révélation bloc par bloc ; les lignes empilées
  apparaissent une par une.

## 4. Simulation : intégrée dans Micromouse Studio ✅

L'application de simulation réalisée par un membre de l'équipe (`final-project/micromouse-app` : FastAPI + OpenCV
+ React, pipeline en 3 étapes) est intégrée dans le Studio, **avec toutes ses fonctionnalités** : plus de serveur
ni de Docker à lancer, tout marche hors-ligne et sur Vercel, sur le labyrinthe de la présentation.

- **Son moteur, porté fonction par fonction** : `src/core/analyze.ts` (4 algorithmes BFS, Dijkstra pondéré, A*
  pondéré virages, Flood Fill IEEE ; exploration ON / OFF ; Score MMS /2000 ; contrôle IEEE et Half-Size) et
  `src/core/imageMaze.ts` (conversion d'une photo en grille : Otsu, contour, perspective, détection 16 / 32).
  Mêmes résultats que l'original, vérifiés automatiquement : 132 analyses comparées au moteur Python
  (`tests/analyze.test.ts`) et 27 conversions d'images identiques sur ses images d'exemple.
- **Son interface** : les 3 étapes (Import & Validation IEEE, Labyrinthe 3D Interactif, Dashboard & KPIs), la zone
  d'import par glisser-déposer, l'image de contrôle des murs, Runs (1–5) et Temps max (s) avec enchaînement sur le
  Fast Run, les jauges, la carte « Plus court vs Plus rapide », les barres par algorithme, ses couleurs (Open Colors)
  et ses exports (.num, .txt, CSV « 2 modes inclus »), et son thème clair, par défaut (bouton Sombre / Clair).
- **Ajouts du Studio**, à côté de son moteur (touche M) : une « course chronométrée » avec suivi de mur (main gauche /
  droite), floodfill avec numéros au sol, exploration complète, temps simulés de notre robot et score APEC, plus le
  générateur de labyrinthes de compétition. Les deux scores se complètent : le Score MMS reprend la logique du
  simulateur mms (coût du meilleur run + 1/10 de l'exploration), le score APEC celle du règlement américain cité
  dans le diaporama.
- **À dire à l'oral (partie C)** : le pipeline et le moteur IEEE sont le travail de notre camarade ; montrer
  l'étape 1 (photo → grille → règles IEEE) puis le tableau de bord. Hypothèses (de sa spécification) : capteurs
  parfaits, pas d'inertie ni de glissement, extension 32 × 32 en plus du 16 × 16.
- Crédit : le simulateur et le README indiquent que le moteur IEEE, la conversion d'images et le tableau de bord
  viennent de l'application de simulation de l'équipe.

## 5. Planning

| Quand | Quoi | Qui |
|---|---|---|
| J+2 | Valider ce plan, fixer A, B et C | tous |
| J+5 | Relire la partie 2 « Notre solution » (`build_partie2.js`) ; la v21 reste telle quelle | chacun sa partie |
| J+5 | Confirmer les prix marqués « estimation » (PCB, découpe, peinture) | B |
| J+7 | Répéter la démo dans le simulateur ; enregistrer la vidéo de secours | C |
| J+9 | Première répétition chronométrée dans l'application | tous |
| Veille | Répétition générale sur le PC de la soutenance (projecteur, clicker, hors-ligne) | tous |
