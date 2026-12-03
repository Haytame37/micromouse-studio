# QUESTIONS — choix pris faute de pouvoir demander (option la plus conservatrice)

1. **« Au moins 2 cellules d'écart » entre arrêts** : interprété comme un écart d'indice ≥ 2 le long du trajet,
   y compris avec le départ et l'arrivée (le robot roule toujours au moins 2 cellules entre deux arrêts).
2. **« Virages » de la recherche de seed** : on compte la capacité réelle en arrêts (virages face à un mur,
   écart respecté), pas tous les changements de direction. C'est plus strict, donc toujours suffisant.
3. **Poteau central omis** : dans un vrai labyrinthe un poteau occupe le centre de la zone 2×2 ; il masquerait le
   robot et la slide de clôture. Les 288 autres poteaux sont présents.
4. **Hauteur des murs** : 0,95 u (bas du panneau, au-dessus du robot) + hauteur du panneau (3,6 u ÷ ratio) +
   0,38 u. En 16:9 : 3,18 u ≈ 143 mm (au lieu de 50 mm réels) — c'est la « hauteur stylisée » demandée, pour que
   le robot ne masque jamais la slide.
5. **État READY** : après la cinématique (ou au lancement sans couverture), le robot attend au départ ; le
   « suivant » suivant le fait partir. L'URL utilise `s=0` pour ce départ et `s=S+1` pour la vue d'ensemble.
6. **« Précédent » entre deux arrêts** : le robot revient en marche arrière animée (LED bleue, roues inversées) ;
   les sauts (timeline, chiffres, Début / Fin) restent des téléportations.
7. **Appuis répétés pendant un trajet** : chaque « suivant » avance la cible ; le robot ne s'arrête pas aux arrêts
   intermédiaires et s'arrête sur la dernière cible demandée (aucun empilement d'animations).
8. **Retour à la couverture** : par « précédent » depuis le départ = fondu de 0,5 s ; par la timeline = fondu court
   (≤ 300 ms) pour respecter le budget des sauts.
9. **Maj+clic dans la timeline** (trajet animé) vers la clôture : pas de célébration (c'est un saut, pas la séquence).
10. **Touche O** : bascule la vue du dessus sans changer de slide ; O ou Échap pour revenir.
11. **Panneau de clôture** : 7,0 u de large, monté sur pieds devant le mur du fond (il dépasse des murs),
    comme un écran posé au centre.
12. **Mode manuel** : un arrêt peut dépasser « slides max par arrêt » (avertissement, pas d'erreur) ; un arrêt vide
    ou un nombre d'arrêts supérieur à la capacité bloquent le lancement.
13. **Faisceaux IR** : invisibles en réalité ; affichés en rose discret (atténués en lecture) pour l'effet.
14. **Robot** : 4 paires IR (bas de la fourchette 4 à 6) comme le robot « Rat » de la référence IEEE UCLA
    (L, FL, FR, R). Logo et inscriptions du PCB originaux, sans marque réelle.
15. **Plein écran par défaut** : à chaque arrêt, la slide passe en plein écran une fois apparue sur le mur ; pendant la
    célébration au centre, elle reste sur le grand panneau (pour voir le robot), puis passe en plein écran.
16. **« Plusieurs slides sur le même mur »** : interprété comme une option à deux niveaux — l'autoriser ou non, et
    choisir l'affichage « une à la fois » (fondu sur le même mur) ou « côte à côte » (mosaïque, la courante mise
    en avant). Désactivée, le nombre max d'arrêts est ignoré : une slide par arrêt.
17. **Prix des composants (DH)** : les prix par défaut sont des **ordres de grandeur indicatifs**, pas des devis.
    À remplacer dans « Composants et prix… » par vos prix réels (fournisseurs, factures). Les quantités de murs et de
    poteaux sont comptées sur le labyrinthe généré (elles changent avec la seed) ; un vrai labyrinthe de compétition
    a tous les murs amovibles (on peut saisir la quantité achetée à la place).
18. **Révélation bloc par bloc** : activée par défaut. Si une slide est mal découpée (blocs côte à côte sur les mêmes
    lignes, par exemple texte à gauche et image à droite), ils sont révélés ensemble ; mettre « Révélation du
    contenu : non » dans ⚙ pour cette slide.
19. **Transition sans cinématique** : si la cinématique d'immersion est désactivée, le total enchaîne sur le départ
    par un fondu (pas de mise sous tension animée).
