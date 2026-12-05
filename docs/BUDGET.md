# Budget du projet Micromouse (équipe, décembre 2026)

**Robot : 1 552 DH · Labyrinthe : 3 609 DH · Total : 5 161 DH TTC.** Ce sont les valeurs par défaut de
Micromouse Studio (séquence d'assemblage), avec les murs comptés sur le labyrinthe de la présentation (seed 2026,
diaporama de 19 slides : 274 murs).

Ce budget réunit les trois relevés de l'équipe : le diaporama v12c, le classeur `micromouse_prices_MAD.xlsx` et
le relevé fait avec Micromouse Studio. Pour chaque ligne, on garde le prix lu directement sur la page du vendeur,
sinon le plus prudent.

- **Robot** : conception Micromouse d'IEEE at UCLA (https://projects.ieeebruins.com/micromouse/), avec une seule
  différence : les **moteurs N20 à encodeur vendus au Maroc** remplacent les moteurs Pololu importés (voir
  « Version performance »).
- **Change** : 1 USD = 10,09 DH (cours de référence Bank Al-Maghrib, 2 décembre 2026).
- ⚠ Certaines pages de vendeurs sont anciennes ou en rupture de stock : **confirmer chaque ligne avant achat** et
  noter la date. « Estimation » = aucun prix public trouvé.

## Robot (1 552 DH)

| Composant | Qté | Prix unit. (DH) | Total (DH) | Source |
|---|---|---|---|---|
| PCB 2 couches (lot de 5, port et taxes) | 1 | 250 | 250 | JLCPCB : 2 $ les 5 PCB ≤ 10 × 10 cm ; port vers le Maroc : **estimation** (devis sur jlcpcb.com) |
| Carte STM32 Nucleo-F411RE (ST-Link intégré) | 1 | 280 | 280 | ElectroMaroc (lu sur la page produit) ; ST eStore 18,53 $ + port, ≈ 327 DH une fois importée |
| Driver moteurs L293D + support DIP | 1 | 15 | 15 | Moussasoft (relevé v12c : 12 + 3 DH) |
| Régulateur 3,3 V AMS1117 | 1 | 10 | 10 | Shop4makers |
| MOSFET BS170 | 4 | 4 | 16 | MicroPlanet (392 en stock) ; en acheter 5 (1 de rechange) |
| Résistances et condensateurs | 1 | 40 | 40 | estimation à l'unité (kit 600 résistances : 75 DH chez Shop4makers) |
| Connecteurs, interrupteur, barrettes | 1 | 40 | 40 | relevé v12c : prises batterie 12, interrupteur 2, barrettes 10, prise de code 5 ; marge pour un XT30 |
| LED d'état et buzzer | 1 | 15 | 15 | estimation |
| Gyroscope MPU-6050 | 1 | 40 | 40 | Shop4makers 36 DH, MicroPlanet 45 DH, MicroCell 55 DH. Optionnel chez UCLA, mais utile contre le glissement |
| Moteur JGA12-N20 + encodeur Hall, roue et support | 2 | 120 | 240 | Shop4makers, 90 à 120 DH selon la variante (haut de fourchette retenu) |
| Émetteurs IR 5 mm | 4 | 2 | 8 | MicroPlanet |
| Récepteurs IR (phototransistors) | 4 | 2 | 8 | MicroPlanet. ⚠ Émetteur 850 nm et récepteur 940 nm sur ces pages : prendre la **même longueur d'onde** |
| Batterie LiPo 2S 7,4 V 1500 mAh 25C | 1 | 220 | 220 | A2itronic (page ancienne, en rupture) ; Microcell 1300 mAh 200 DH |
| Chargeur équilibreur LiPo B3 | 1 | 220 | 220 | A2itronic. Un chargeur 2S simple existe à 140 DH, mais l'équilibrage des cellules évite les accidents LiPo |
| Livraisons (3 à 4 boutiques) | 1 | 100 | 100 | estimation (Shop4makers : livraison gratuite au-delà d'un montant) |
| Visserie, entretoises, fils, étain | 1 | 50 | 50 | estimation |

Outillage non compté : fer à souder, multimètre, adaptateur USB-série (la Nucleo sert déjà de liaison série).

### Version performance (moteurs Pololu, comme chez UCLA) : ≈ 2 450 DH

Moteurs Pololu 2378 (24,95 $ pièce), kit d'encodeurs 4760 (8,95 $), roues 1088 (4,45 $) et supports 1086
(2,95 $) : 66,25 $, soit **≈ 880 DH une fois dédouanés** (droits ≈ 10 %, à vérifier, puis TVA 20 %), **plus le
port** (prix inconnu, à lire au moment de payer sur pololu.com, ≈ 250 DH estimés). Ce kit remplace les 240 DH du
kit N20, ce qui donne un robot à environ 2 450 DH. Avantages : moteurs plus réguliers, encodeurs mieux documentés.
Inconvénients : délai, douane, et deux références en rupture de stock (commande en attente acceptée).

## Labyrinthe 16 × 16 (3 609 DH)

Format officiel : cases de 18 cm, murs de 5 cm de haut et 1,2 cm d'épaisseur. Base d'environ 2,9 × 2,9 m
(≈ 8,4 m²).

| Élément | Qté | Prix unit. (DH) | Total (DH) | Source / calcul |
|---|---|---|---|---|
| Plateau MDF 18 mm brut 122 × 244 cm | 4 | 340 | 1 360 | Le Chantier : 250 à 420 DH le panneau (85 à 140 DH/m²). L'offre Convxa (114 DH/m²) impose 176 m² minimum |
| Poteaux 12 × 12 × 50 mm | 288 | 0,6 | 172,80 | 14,4 m de tasseau 12 × 12 ; **estimation** (tasseau 18 × 18 de 2,40 m : 41,90 DH chez Mr.Bricolage) |
| Murs MDF 168 × 50 × 12 mm | 274 | 0,9 | 246,60 | un panneau de 12 mm donne ≈ 300 murs ; prix du 12 mm **estimé** entre le 6 et le 18 mm |
| Peinture (sol noir mat, murs blancs, dessus rouges) | 1 | 550 | 550 | blanc acrylique 4 kg ≈ 235 DH (Bricoma) ; noir mat et rouge **estimés** |
| Barrière infrarouge de départ (émetteur + récepteur) | 1 | 4 | 4 | relevé v12c |
| Barrière infrarouge d'arrivée (émetteur + récepteur) | 1 | 4 | 4 | relevé v12c |
| Chronomètre à afficheur 7 segments (Arduino, afficheur 4 chiffres, bip, câbles) | 1 | 272 | 272 | relevé v12c : chrono 170, écran + bip 58, câbles 46 (274 DH) ; afficheur 7 segments au lieu du LCD 16 × 2, poste arrondi pour garder 280 DH avec les barrières |
| Découpe en atelier, montage, transport | 1 | 1 000 | 1 000 | **provision** : ≈ 70 m de coupe, colle, livraison ; aucun tarif public, demander 2 ou 3 devis |

L'application calcule les quantités de murs et de poteaux sur le labyrinthe généré : de 267 à 276 murs selon la
seed (dont les 64 du bord), car le labyrinthe a des boucles et un but isolé, comme en compétition. Un labyrinthe de compétition reconfigurable demande le jeu
complet, soit 544 emplacements de murs : prévoir un 2e panneau de 12 mm.

## Pistes d'économie (pour la slide « Budget »)

1. **Labyrinthe partagé** avec le club ou l'école, ou réduit à 8 × 8 pour les tests : environ 800 DH au lieu de 3 609.
2. **Commande groupée** entre équipes : le port et le lot de 5 PCB sont fixes, leur coût se partage.
3. **Chargeur et batterie** mutualisés entre plusieurs robots.

## Sources

- IEEE at UCLA, Micromouse : https://projects.ieeebruins.com/micromouse/
- Pololu : https://www.pololu.com/product/2378, https://www.pololu.com/product/4760,
  https://www.pololu.com/product/1088, https://www.pololu.com/product/1086
- ST eStore : https://estore.st.com/en/nucleo-f411re-cpn.html · ElectroMaroc : http://electromaroc.com/26-stm/568-nucleo-f411re.html
- MicroPlanet : https://www.micro-planet.ma/produit/bs170-transistor-mosfet-a-canal-n-60v-0-5a/,
  https://www.micro-planet.ma/produit/led-infrarouge-5mm-850nm/, https://www.micro-planet.ma/produit/led-infrarouge-5mm-940nm/
- Shop4makers : https://shop4makers.com/produit/moteur-jga12-n20-avec-encodeur/,
  https://shop4makers.com/produit/regulateur-de-tension-ams1117-3-3v/,
  https://shop4makers.com/produit/capteur-gyroscope-et-accelerometre-mpu6050/
- A2itronic : https://a2itronic.ma/product-category/energie/lipo-batteries/
- JLCPCB : https://jlcpcb.com/help/article/How-much-does-shipping-cost
- MDF : https://lechantier.ma/en/prix/mdf · Mr.Bricolage : https://mrbricolage.ma/categorie-produit/amenager/bois/accessoires-de-finition/tasseau/
  · Bricoma : https://www.bricoma.ma/odalac-4kg-blanc.html
- Change : https://medias24.com/2026/12/02/le-dirham-se-deprecie-face-au-dollar-ce-mercredi-2-decembre-1797642
- Douane : https://www.lesmre.com/fr/guides/envoyer-colis-maroc-depuis-etranger-douane-guide
