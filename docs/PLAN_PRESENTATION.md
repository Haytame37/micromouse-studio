# Plan de la présentation : projet Micromouse (15 min, 3 personnes)

Version unifiée : elle réunit le diaporama v13 (avec des slides reprises de la v12c), le budget en DH
([BUDGET.md](BUDGET.md)) et Micromouse Studio (assemblage 3D, parcours du labyrinthe, simulation).

**Fil rouge** : *un robot autonome, un labyrinthe inconnu, le chrono.* On commence par **construire** le robot et
le labyrinthe sous les yeux du public, avec leur coût. Ensuite le robot entre dans le labyrinthe, et chaque arrêt
répond à une question : quelles sont les règles ? comment le robot perçoit-il ? comment décide-t-il ?

## 1. Déroulé (15 min)

| Temps | Séquence | Qui | Support |
|---|---|---|---|
| 0:00 | Slide de garde | A | slide 0 |
| 0:20 | **Assemblage en direct** : robot puis labyrinthe, prix et total | B | séquence 3D de l'application |
| 1:50 | Mise sous tension, le robot entre dans le labyrinthe | A | transition de l'application |
| 2:00 | **Partie 1 : le défi** (règles, compétitions, notation) | A | slides 1 à 5 |
| 5:00 | **Partie 2 : le robot** (architecture, capteurs, glissement, budget) | B | slides 6 à 9 |
| 8:00 | **Partie 3 : le cerveau** (graphe, algorithmes) | C | slides 10 à 14 |
| 11:30 | **Démo de la simulation** | C | simulateur du Studio (touche S, slide 15) |
| 13:30 | **Conclusion** (les meilleurs, bilan, suite) | A | slides 15 et 16 |
| 15:00 | Merci, questions | tous | slide de clôture (centre du labyrinthe) |

A, B et C restent à attribuer. C devrait être le camarade qui a fait la simulation. B, celui qui a relevé les prix,
répond aux questions sur le budget.

## 2. Slide par slide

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

- Garder le thème de la v13 (fond sombre, une couleur par partie) : il s'accorde avec l'application.
- **Taille du texte : au moins 24 pt** pour le texte des cartes, 36 pt pour les titres. Dans la v13, le texte
  des cartes est trop petit pour être lu du fond de la salle.
- Une idée par slide. Les sources en bas, en petit : c'est le point fort de nos essais, à garder.
- Export en **PDF 16:9** (une page par slide), puis import dans Micromouse Studio (Bibliothèque → Importer).
- Les cartes côte à côte apparaissent ensemble avec la révélation bloc par bloc ; les lignes empilées
  apparaissent une par une.

## 4. Simulation : intégrée dans Micromouse Studio ✅

Le moteur Python de l'équipe (`final-project/micromouse-app`, FastAPI + React) a été porté en TypeScript dans le
Studio : plus de serveur à lancer, tout marche hors-ligne et sur Vercel, sur le labyrinthe de la présentation.

- Moteur : `src/core/grid.ts` (grille, formats .txt / .num de mms, règles) et `src/core/solvers.ts` (main gauche /
  droite, floodfill, exploration complète ; BFS, Dijkstra, A* ; chrono et score APEC). Tests : `tests/sim.test.ts`.
- Interface : `src/sim/` (`mountSimulation(container, maze)`), bouton **Simulateur** et touche **S**.
- Corrections par rapport au prototype : le paramètre « runs » rejouait 5 fois la même exploration (maintenant :
  exploration aller-retour puis speed run, comme en compétition) ; le temps max se mesurait sur l'animation
  (maintenant : temps simulé du robot) ; le « score MMS /2000 » n'existe dans aucun règlement (remplacé par la règle
  APEC du diaporama) ; ajout du suivi de mur, absent du prototype.
- Reste dans l'outil Python : la **conversion d'une photo** de labyrinthe (OpenCV). Exporter le .txt, puis
  « Importer… » dans le simulateur.

## 5. Planning

| Quand | Quoi | Qui |
|---|---|---|
| J+2 | Valider ce plan, fixer A, B et C | tous |
| J+5 | Diaporama final à partir de la v13 (fusions, slides 9 et 16, corrections, texte agrandi) | chacun sa partie |
| J+5 | Confirmer les prix marqués « estimation » (PCB, découpe, peinture) | B |
| J+7 | Répéter la démo dans le simulateur ; enregistrer la vidéo de secours | C |
| J+9 | Première répétition chronométrée dans l'application | tous |
| Veille | Répétition générale sur le PC de la soutenance (projecteur, clicker, hors-ligne) | tous |
