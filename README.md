# MaBox (favori)

Page d'installation : https://fasaly.github.io/mabox-web/

MaBox s'affiche par-dessus la page d'administration d'une Flybox 4G Orange, dans Safari ou Chrome,
sans rien installer : signal et meilleure antenne, mode jeu, appareils connectés, Wi-Fi invité avec
QR code, historique et rapport pour Orange.

- `index.html` : page d'installation du favori
- `mabox.js` : MaBox, chargé par le favori (copie gardée dans le navigateur pour marcher sans internet)
- `favori.txt` : le code du favori
- `src/` : sources (`build.py` assemble les parties, les polices et le générateur de QR code)

Crédits : générateur de QR code de Kazuhiko Arase (licence MIT, inclus dans `mabox.js`),
polices Unbounded et Manrope (licence SIL Open Font License 1.1).
