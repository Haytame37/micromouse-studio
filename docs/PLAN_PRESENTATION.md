# Plan de la présentation : projet Micromouse (15 min, 3 personnes)

Ce document fixe **le contenu de chaque slide**, **qui parle, et quand**, et **comment la simulation s'intègre**.
Le projet repose sur la conception Micromouse d'IEEE at UCLA (https://projects.ieeebruins.com/micromouse/), avec
carte STM32 Nucleo-F411RE, capteurs infrarouges, moteurs à encodeurs et batterie LiPo 2S. Budget détaillé avec sources :
[BUDGET.md](BUDGET.md).

## 1. Répartition (15 min + questions)

| Personne | Partie | Durée | Slides |
|---|---|---|---|
| **A** | Introduction : la compétition, le labyrinthe, nos objectifs | 3 min | 1 à 4 |
| **B** | Le robot : matériel, assemblage et coût (séquence 3D) | 4 min 30 | assemblage + 5 à 8 |
| **C** | Le cerveau : capteurs, contrôle, algorithme, puis **simulation en direct** | 5 min 30 | 9 à 13 + démo |
| **A** | Conclusion : résultats, difficultés, suite | 1 min 30 | 14 et clôture |

- La personne C est celle qui a fait la simulation : c'est elle qui l'explique le mieux.
- A ouvre et ferme : une même voix pour l'accroche et la conclusion.
- Chacun connaît **toutes** les slides, pour remplacer un absent et répondre aux questions.
- Une seule personne tient le clicker. Le relais se fait à voix haute (« B va vous montrer comment on l'a construit »).

## 2. Déroulé slide par slide

Pour chaque slide : **le message à retenir** (une phrase), ce qu'elle contient, et le visuel. Règle d'or :
**une idée par slide**, 3 à 5 lignes maximum, des schémas plutôt que du texte. La révélation bloc par bloc
de l'application fait apparaître une ligne à chaque clic : prévoir des lignes courtes.

### Partie A : Introduction (3 min)

**0. Slide de garde** (plein écran, labyrinthe 3D en incrustation)
- Titre du projet, noms des 3 membres, filière, établissement, encadrant, date.

**1. Qu'est-ce qu'un Micromouse ?**
- Message : *un petit robot entièrement autonome qui doit trouver seul le centre d'un labyrinthe inconnu, puis
  y retourner le plus vite possible.*
- Contenu : compétition née dans les années 1970-80, toujours pratiquée (IEEE, All Japan Micromouse Contest…).
- Visuel : photo d'un micromouse en compétition (citer la source).

**2. Les règles du jeu**
- Message : *le robot découvre le labyrinthe en l'explorant, sans télécommande et sans carte.*
- Contenu : labyrinthe 16 × 16 cases de 18 cm, murs de 5 cm de haut ; départ dans un coin, arrivée au carré
  central de 2 × 2 cases ; temps limité (≈ 10 min) avec plusieurs essais ; robot autonome de taille limitée
  (≈ 25 × 25 cm).
- ⚠ Vérifier les chiffres exacts sur le règlement de la compétition visée (ils varient légèrement : IEEE Region 1,
  APEC, All Japan).
- Visuel : schéma du labyrinthe vu du dessus, départ et arrivée marqués.

**3. Le défi technique**
- Message : *trois problèmes à résoudre en même temps : percevoir, décider, se déplacer.*
- Contenu : **percevoir** (où sont les murs ?), **décider** (quel chemin ?), **bouger** (avancer droit, tourner
  de 90° pile, sans toucher les murs).
- Visuel : 3 icônes : capteur, cerveau, roue.

**4. Nos objectifs**
- Message : *concevoir un robot fiable à un coût maîtrisé, et valider l'algorithme en simulation.*
- Contenu : 3 objectifs mesurables (par exemple : explorer et atteindre le centre, coût < X DH, simulation
  validée sur N labyrinthes).
- ➜ Transition vers B : « Voyons maintenant comment on construit ce robot. »

### Partie B : Le robot et son coût (4 min 30)

**Séquence d'assemblage 3D (≈ 1 min 30)** : B commente en direct pendant que les composants s'ajoutent.
- Avant : régler l'avancement sur **« au clic »** (Paramètres → Assemblage), pour que B maîtrise le rythme.
- À dire : un mot par famille de composants, pas par composant : *« la carte… le cerveau STM32… les capteurs de
  rotation… la motorisation… les yeux infrarouges… l'énergie »*. Puis le labyrinthe : *« et il lui faut un terrain :
  256 cases, environ 300 murs… »*
- Écran du total : annoncer le coût du robot, celui du labyrinthe, et le total.
- ⚠ **Les prix par défaut sont indicatifs.** Les remplacer par les vrais prix (devis, factures, sites de
  fournisseurs marocains) dans « Composants et prix… » **avant** la présentation, et noter les sources.

**5. Architecture du robot**
- Message : *chaque composant a un rôle précis dans la chaîne percevoir, décider, agir.*
- Visuel : schéma-bloc : batterie LiPo 7,4 V → régulateur 3,3 V → STM32 (Nucleo) ; capteurs IR + gyroscope + encodeurs
  → STM32 → driver L293DD → 2 moteurs.

**6. Les capteurs**
- Message : *le robot « voit » les murs par infrarouge et mesure ses propres mouvements.*
- Contenu : 4 paires émetteur/récepteur IR (2 vers l'avant, 2 en diagonale) : la lumière réfléchie indique la
  distance au mur. Encodeurs : distance parcourue par chaque roue. Gyroscope : angle de rotation.
- Visuel : vue de dessus du robot avec les faisceaux IR.

**7. Motorisation et énergie**
- Message : *deux roues motrices à vitesse indépendante : le robot tourne sur place.*
- Contenu : micromoteurs 30:1 avec encodeurs, driver en pont en H, batterie LiPo 2S (avec ses règles de sécurité).

**8. Budget**
- Message : *X DH pour le robot, Y DH pour le labyrinthe : où va l'argent, et comment réduire.*
- Contenu : diagramme (répartition par poste) ; les 3 postes les plus chers ; pistes d'économie (labyrinthe
  partagé avec le club, PCB groupé…).
- ➜ Transition vers C : « Le matériel est prêt. Reste à lui donner un cerveau. »

### Partie C : Le cerveau et la simulation (5 min 30)

**9. Se repérer dans le labyrinthe**
- Message : *le robot construit sa propre carte, case par case.*
- Contenu : position (x, y) et orientation mises à jour à chaque case ; à chaque case, lecture des murs gauche,
  avant et droit ; carte en mémoire (16 × 16 cases, 4 murs possibles par case).

**10. Avancer droit : la régulation**
- Message : *le robot se recale en permanence entre les murs.*
- Contenu : erreur = différence entre capteur gauche et droit ; correction PID sur la vitesse des roues ;
  encodeurs pour la distance, gyroscope pour les virages de 90°.
- Visuel : schéma de boucle fermée (consigne → PID → moteurs → capteurs → retour).

**11. Trouver le chemin : le Flood Fill**
- Message : *chaque case reçoit sa distance au centre ; le robot descend toujours vers la plus petite valeur.*
- Contenu : départ en supposant qu'il n'y a aucun mur ; quand un mur est découvert, on recalcule les distances
  (parcours en largeur depuis le centre) ; on se déplace vers le voisin accessible de plus petite distance.
- Visuel : grille avec les valeurs de distance (animation en 2 ou 3 étapes : avant et après la découverte d'un mur).

**12. Exploration puis course**
- Message : *d'abord explorer pour connaître le labyrinthe, ensuite foncer sur le meilleur chemin.*
- Contenu : exploration (aller au centre, revenir au départ en explorant d'autres zones), puis course rapide sur le
  plus court chemin connu.

**13. Simulation** (≈ 2 min de démonstration en direct, voir la section 3)
- Message : *on valide l'algorithme sur ordinateur avant de risquer le robot.*
- Démo : un labyrinthe, le robot simulé qui explore (carte qui se remplit), puis le parcours final ; chiffres :
  nombre de cases explorées, longueur du chemin trouvé.
- ➜ Transition vers A : « Pour conclure… »

### Partie A : Conclusion (1 min 30)

**14. Bilan et perspectives**
- Fait : conception, chiffrage, algorithme validé en simulation, outil de présentation 3D.
- Difficultés rencontrées (une ou deux, honnêtes).
- Suite : fabrication du PCB, tests réels, diagonales et course plus rapide.

**15. Slide de clôture** (grand panneau au centre du labyrinthe) : « Merci, questions ? » et les noms.

## 3. La simulation : intégration dans Micromouse Studio

L'objectif est qu'elle tourne **dans l'application**, sur **le même labyrinthe** que celui de la présentation : le
robot de la présentation arrive au centre, et la simulation montre comment il a trouvé ce chemin.

**Étape 1 (ce que le camarade fournit) : un module dans `src/sim/`, ajouté par Pull Request**
```ts
// src/sim/index.ts
import type { Maze } from '../core/maze.ts';

export interface SimHandle {
  start(): void;   // lance (ou relance) la simulation
  pause(): void;
  dispose(): void; // retire tout du DOM, arrête les animations
}

/** Affiche la simulation dans `container`, sur le labyrinthe donné. */
export function mountSimulation(container: HTMLElement, maze: Maze): SimHandle;
```
- Le labyrinthe vient de `src/core/maze.ts` : `maze.walls[idx(x, y)]` est un masque de bits (bit 0 = Nord,
  1 = Est, 2 = Sud, 3 = Ouest) ; départ en (0, 0), arrivée au carré central (7..8, 7..8). `generateMaze(seed)`
  produit un labyrinthe à partir de la seed, et `hasWall(m, cellule, direction)` teste un mur.
- Le module ne doit dépendre ni de la 3D ni du reste de l'application : on peut le tester tout seul.
- Ajouter des tests unitaires de l'algorithme dans `tests/` (par exemple : le flood fill atteint le centre sur
  50 seeds).

**Étape 2 (intégration, côté application)** : un type d'arrêt « Simulation » dans le plan, ouvert en plein écran
au clic, avec l'avancement au clicker comme les autres slides.

**Plan B obligatoire** : une **vidéo de la simulation** (enregistrement d'écran, 1 min 30) importée comme slide,
au cas où.

## 4. Planning

| Quand | Quoi | Qui |
|---|---|---|
| J+2 | Valider ce plan, fixer qui est A, B et C | tous |
| J+5 | Vrais prix des composants avec sources ; textes des slides de sa partie | B ; chacun |
| J+7 | Slides en brouillon (un seul modèle commun : polices, couleurs) ; module de simulation en PR | chacun ; C |
| J+9 | Première répétition chronométrée **dans l'application** | tous |
| J+11 | Corrections, vidéo de secours de la simulation, export PDF des slides | tous |
| Veille | Répétition générale sur le PC de la soutenance (vidéoprojecteur, clicker, mode hors-ligne) | tous |

## 5. Règles pour les slides

- Format **16:9**, export en **PDF** (une page par slide), importé dans « Bibliothèque ».
- Un seul modèle pour les 3 parties : même fond, mêmes polices, mêmes couleurs.
- Gros caractères : titre ≥ 40 pt, texte ≥ 24 pt (la salle doit pouvoir lire de loin).
- Lignes séparées et bien espacées : la révélation bloc par bloc les fait apparaître une par une. Une image à côté
  du texte apparaît en même temps que lui.
- Citer les sources des images et des chiffres (règlements, IEEE at UCLA, fiches techniques).
- Chaque chiffre affiché doit pouvoir être justifié à l'oral.
