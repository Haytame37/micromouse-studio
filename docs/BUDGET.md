# Budget du projet Micromouse (relevé de décembre 2026)

**Robot : 2 498 DH · Labyrinthe : 3 042 DH · Total : 5 540 DH TTC.** Ce sont les valeurs par défaut de l'application.

- **Méthode** : prix des boutiques marocaines en ligne quand le composant y est vendu ; sinon prix officiel du
  fabricant (Pololu, JLCPCB) converti à **1 USD ≈ 10,08 DH** (taux de marché du 3 décembre 2026), avec les frais
  d'importation comptés à part.
- **Référence technique** : conception Micromouse d'IEEE at UCLA (https://projects.ieeebruins.com/micromouse/). Ce
  site estime le robot à **100-150 $** (≈ 1 000-1 500 DH) aux États-Unis, sans import ni chargeur. L'écart avec notre
  total robot vient surtout de l'importation des moteurs, du chargeur et du prix local de la carte Nucleo.
- ⚠ Les prix en ligne changent et certains produits étaient en rupture : **confirmer chaque ligne par un devis**
  avant achat, et noter la date. Les lignes marquées « estimation » n'ont pas de prix public trouvé.

## Robot (2 498 DH)

| Composant | Qté | Prix unit. (DH) | Total (DH) | Source |
|---|---|---|---|---|
| PCB 2 couches (lot de 5, port et taxes) | 1 | 250 | 250 | JLCPCB : 2 $ les 5 PCB ≤ 10 × 10 cm ; port vers le Maroc **estimation** (devis sur jlcpcb.com) |
| Carte STM32 Nucleo-F411RE (ST-Link intégré) | 1 | 320 | 320 | ElectroMaroc (electroniquemorocco.com) ; prix ST officiel 18,53 $ |
| Driver moteurs L293D(D) + support | 1 | 30 | 30 | estimation (modules L293D à 40-50 DH sur Jumia ; puce ≈ 4 € en Europe) |
| Régulateur 3,3 V AMS1117 / AZ1117 | 1 | 10 | 10 | Shop4makers (10 DH) |
| MOSFET BS170 | 4 | 4 | 16 | MicroPlanet (4 DH) |
| Résistances et condensateurs | 1 | 40 | 40 | estimation à l'unité (kit 600 résistances : 75 DH chez Shop4makers) |
| Connecteurs JST, interrupteur, barrettes | 1 | 60 | 60 | estimation |
| LED d'état et buzzer | 1 | 15 | 15 | estimation |
| Gyroscope MPU-6050 (recommandé, absent de la conception UCLA) | 1 | 40 | 40 | Shop4makers 36 DH, MicroPlanet 45 DH |
| Micromoteur Pololu 30:1 MP 6V (réf. 2378) + ½ kit encodeurs (réf. 4760) | 2 | 296 | 592 | Pololu : 24,95 $ le moteur, 8,95 $ la paire d'encodeurs |
| Supports moteurs Pololu (réf. 1086, la paire) | 1 | 30 | 30 | Pololu : 2,95 $ |
| Roues Pololu 32 × 7 mm (réf. 1088, la paire) | 1 | 45 | 45 | Pololu : 4,45 $ |
| Émetteurs IR 5 mm 850-880 nm | 4 | 2 | 8 | MicroPlanet (2 DH) |
| Récepteurs IR (phototransistors) | 4 | 3 | 12 | MicroPlanet 2 DH, Shop4makers 2,3 DH (marge pour l'assortiment) |
| Batterie LiPo 2S 7,4 V 1300-1500 mAh | 1 | 220 | 220 | A2itronic 1500 mAh 220 DH ; Microcell 1300 mAh 200 DH |
| Chargeur équilibreur LiPo B3 | 1 | 220 | 220 | A2itronic (iMax B3 Pro 220 DH) |
| Frais d'importation de la commande Pololu | 1 | 540 | 540 | **estimation** : port ≈ 25 $ ; achats en ligne taxés dès le 1er dirham depuis 2022 (droits de douane + TVA 20 %) |
| Visserie, entretoises, fils, étain | 1 | 50 | 50 | estimation |

Outillage non compté : fer à souder, multimètre, imprimante 3D.

## Labyrinthe 16 × 16 (3 042 DH)

Dimensions officielles : cases de 18 cm, murs de 5 cm de haut et 1,2 cm d'épaisseur, donc une base d'environ
2,9 × 2,9 m (≈ 8,4 m²).

| Élément | Qté | Prix unit. (DH) | Total (DH) | Source / calcul |
|---|---|---|---|---|
| Plateau MDF 18 mm brut 122 × 244 cm | 4 | 340 | 1 360 | 114 DH/m² TTC (relevé du 19/11/2026), fourchette 250-420 DH le panneau |
| Poteaux 12 × 12 × 50 mm | 288 | 0,6 | 173 | 14,4 m de tasseau 12 × 12 ; **estimation** (tasseau 18 × 18 de 2,40 m : 41,90 DH chez Mr.Bricolage) |
| Murs MDF 168 × 50 × 12 mm | 288 | 0,9 | 259 | un panneau de 12 mm donne ≈ 300 murs ; prix du 12 mm **estimé** entre 6 et 18 mm |
| Peinture (sol noir mat, murs blancs, dessus rouges) | 1 | 550 | 550 | blanc acrylique 4 kg ≈ 235 DH (Bricoma) ; noir mat et rouge **estimés** |
| Découpe en atelier, colle, transport | 1 | 700 | 700 | **estimation** : ≈ 70 m de coupe ; aucun tarif CNC public trouvé, demander 2-3 devis |

Les quantités de murs et de poteaux sont calculées par l'application sur le labyrinthe généré (≈ 288 murs,
dont les 64 du bord, pour un labyrinthe à chemin unique). Un labyrinthe de compétition reconfigurable demande le jeu complet,
soit environ 544 murs : prévoir un 2e panneau de 12 mm.

## Pistes d'économie (pour la slide « Budget »)

1. **Moteurs locaux au lieu de Pololu** : un moteur N20 avec encodeur magnétique (JGA12-N20) coûte 90 à 120 DH
   chez Shop4makers, et il n'y a pas d'import. Économie ≈ 950 DH, donc un robot à **≈ 1 550 DH**, avec une
   précision et une fiabilité moindres.
2. **Commande groupée** : moteurs, PCB et import partagés entre plusieurs équipes ou clubs. Le port et le lot
   de 5 PCB sont fixes, donc divisés.
3. **Labyrinthe partagé** avec le club ou l'école, ou réduit (8 × 8 pour les tests) : ≈ 800 DH.

## Sources

- IEEE at UCLA, Micromouse : https://projects.ieeebruins.com/micromouse/ (modules Power, Motors and Encoders,
  IR Sensors, Microcontroller, Q&A)
- Pololu : https://www.pololu.com/product/2378, https://www.pololu.com/product/4760,
  https://www.pololu.com/product/1088, https://www.pololu.com/product/1086
- ST eStore Nucleo-F411RE : https://estore.st.com/en/nucleo-f411re-cpn.html
- ElectroMaroc (STM) : https://electroniquemorocco.com/index.php?route=product%2Fcategory&path=62
- MicroPlanet : https://www.micro-planet.ma/produit/bs170-transistor-mosfet-a-canal-n-60v-0-5a/,
  https://www.micro-planet.ma/produit/led-infrarouge-5mm-850nm/,
  https://www.micro-planet.ma/produit/module-gyroscope-accelerometre-3-axes-mpu6050/
- Shop4makers : https://shop4makers.com/produit/regulateur-de-tension-ams1117-3-3v/,
  https://shop4makers.com/produit/moteur-jga12-n20-avec-encodeur/,
  https://shop4makers.com/produit/kit-600-resistances-30-valeurs/
- A2itronic (LiPo, chargeur) : https://a2itronic.ma/product-category/energie/lipo-batteries/
- Microcell (LiPo) : https://microcell.ma/categorie-produit/energie-robot-object-connectes/lipo-batteries/
- Jumia (L293D) : https://www.jumia.ma/generic-l293d-moteur-driver-mini-67622115.html
- JLCPCB, tarifs et port : https://jlcpcb.com/help/article/How-much-does-shipping-cost
- MDF au Maroc : https://lechantier.ma/en/prix/mdf, https://www.convxa.com/product/mdf-blanc-18-mm-2581,
  https://bigoffice.ma/panneau-mdf-prix-epaisseur-format-maroc/
- Mr.Bricolage (tasseaux) : https://mrbricolage.ma/categorie-produit/amenager/bois/accessoires-de-finition/tasseau/
- Bricoma (peinture) : https://www.bricoma.ma/odalac-4kg-blanc.html
- Taux de change : https://medias24.com/2026/12/02/le-dirham-se-deprecie-face-au-dollar-ce-mercredi-2-decembre-1797642
- Douane, achats en ligne : https://www.lesmre.com/fr/guides/envoyer-colis-maroc-depuis-etranger-douane-guide
