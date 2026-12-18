# Tankkarte fürs Wall Panel

Eine Seite für Home Assistant, gebaut für ein Wall Panel (1280 × 1024, quer): alle Tankstellen der Integration **Tankerkönig** auf einen Blick. Wo ist es gerade am günstigsten, wie weit ist es dorthin, was kostet die Tankfüllung, und **zu welcher Uhrzeit lohnt sich das Tanken**.

![Vorschau mit Beispieldaten, hell](docs/vorschau.png)

![Vorschau mit Beispieldaten, dunkel](docs/vorschau-dunkel.png)

*Vorschau mit Beispieldaten (Tankstellen Orte, Adressen und Preise ausgedacht).*

Gleiches Aussehen wie die anderen Wall-Panel-Karten, hell und dunkel, siehe [docs/design-system.md](docs/design-system.md).

## Was die Karte zeigt

- **Kopf:** die Lieblingstankstelle (`favorite`) und wie viel sie gerade teurer ist als die günstigste, ohne Favorit die günstigste geöffnete Tankstelle und was man gegenüber der teuersten bei einer Tankfüllung spart. Umschalter E10 / E5 / Diesel, Uhrzeit und Datum.
- **Liste links:** jede Tankstelle (Marke, darunter die Straße) mit Entfernung (Luftlinie ab Home), Preis wie an der Säule (1,68⁹) und Aufschlag gegenüber der günstigsten in Cent. Sortiert nach Preis, geschlossene Tankstellen grau am Ende. Antippen wählt die Tankstelle.
- **Rechts, für die gewählte Tankstelle:**
  - Preis, Adresse, Öffnungszeiten (über den Dienst `tankerkoenig.get_opening_times`, sofern deine Home-Assistant-Version ihn hat), geöffnet oder geschlossen, Preis für die Tankfüllung und was sie mehr kostet als bei der günstigsten. Antippen des Preises öffnet den Verlauf von Home Assistant.
  - **Verlauf der letzten 48 Stunden:** diese Tankstelle kräftig, alle anderen blass, gestrichelt der jeweils günstigste Preis im Umkreis. Ersetzt das bisherige ApexCharts-Diagramm.
  - **Wann tanken:** Wochenraster Montag bis Sonntag × 0 bis 23 Uhr, wie viele Cent der Preis üblicherweise über der günstigsten Stunde der Woche liegt. Grün = günstig, gelb = mittel, rot = teuer. Der Rahmen zeigt die aktuelle Stunde.
  - **Die nächsten Stunden:** üblicher Preis dieser Tankstelle für die nächsten 12 Stunden, die günstigste Stunde grün, die teuerste rot.

Das Wochenraster kommt aus der Langzeit-Statistik von Home Assistant (Stundenmittel, Standard: letzte 28 Tage). Neue Sensoren haben noch keine: Nach einem Tag erscheint das erste Bild, nach einer Woche ist jeder Wochentag gefüllt.

## Mehr Tankstellen aufnehmen

Die Karte zeigt jede Tankstelle, die in der Integration Tankerkönig eingerichtet ist. Der Umkreis wird nur beim Einrichten festgelegt (Standard 2 km), die Optionen bieten später nur Tankstellen in diesem Umkreis an. Für mehr Tankstellen:

1. Einstellungen → Geräte & Dienste → **Integration hinzufügen** → Tankerkönig.
2. Gleichen API-Schlüssel, Standort Home, **Radius 5 km** (oder mehr).
3. In der Liste die neuen Tankstellen ankreuzen. Die schon vorhandenen weglassen, dann behalten sie ihren Verlauf.

Die Karte bündelt alle Einträge, die Sensoren müssen nicht umbenannt werden. Für Entfernung und Adresse braucht sie die Attribute von Tankerkönig (Option „Tankstellen auf der Karte anzeigen“, Standard: an). Andere Spritpreis-Sensoren zeigt sie mit dem Namen aus Home Assistant und ohne Entfernung.

## Einbau über HACS

1. HACS → Menü oben rechts → **Benutzerdefinierte Repositories**.
2. `https://github.com/renespeaker/ha-gasstation-card` eintragen, Typ **Dashboard**.
3. „ha-gasstation-card“ herunterladen und den Browser neu laden.

Ohne HACS: `dist/ha-gasstation-card.js` nach `/config/www/` kopieren und unter Einstellungen → Dashboards → Ressourcen als `/local/ha-gasstation-card.js` (JavaScript-Modul) eintragen.

## Ansicht anlegen

Die Karte braucht eine Ansicht vom Typ **Panel (eine Karte)**:

```yaml
type: panel
title: Tanken
path: tanken
cards:
  - type: custom:ha-gasstation-card
    theme: auto
    favorite: Q1 Lindenallee
```

Das reicht: Die Karte findet alle Tankerkönig-Sensoren selbst, gibt es keine, nimmt sie jeden Sensor, der nach Spritpreis aussieht (Name mit Benzinpreis/Sprit/Tankstelle, endet auf `_super_e10`, `_super`, `_e5` oder `_diesel`, Einheit €). Sie fasst E10, E5 und Diesel je Tankstelle zusammen und nimmt Marke und Straße als Namen. Weitere Optionen ([Beispiel](examples/wandpanel.yaml)):

| Option | Bedeutung |
|---|---|
| `theme` | `light` (Standard), `dark` oder `auto` (folgt Home Assistant) |
| `title` | Überschrift, Standard „Tanken“ |
| `favorite` | Lieblingstankstelle: ein Preissensor von ihr (oder Text wie `Q1 Lindenallee`). Bekommt einen Stern, ist beim Öffnen gewählt, und der Kopf sagt, wie viel sie teurer ist als die günstigste |
| `fuel` | Sorte beim Öffnen: `e10` (Standard), `e5` oder `diesel` |
| `liters` | Tankfüllung in Litern, Standard 60 |
| `sort` | `price` (Standard) oder `distance` |
| `entities` | Liste der Preissensoren statt aller automatisch. Auch `{ entity: sensor.x, name: Q1 Lindenallee }` |
| `names` | Namen ändern: `sensor.x: Q1 Lindenallee` |
| `exclude` | Preissensoren ausblenden (Liste von Entitäts-IDs) |
| `selected` | Preissensor der Tankstelle, die beim Öffnen gewählt ist, sonst die günstigste |
| `days` | Wie viele Tage ins Wochenraster eingehen, Standard 28 |

## Entwickeln

```sh
npm test            # Logik-Tests
npm run build       # dist/ha-gasstation-card.js aus src/ bauen
node test/preview.mjs   # Vorschaubilder in docs/ (braucht Playwright)
```
