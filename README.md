[![Website](https://img.shields.io/website?up_message=online&url=https%3A%2F%2Fpvtools.sektorsonne.de%2F)](https://pvtools.sektorsonne.de)

# PVTools
PV Auslegungsrechner für mit Support für
- Batteriespeicher
- Mehrere Dachflächen

## API-Foundation:
https://re.jrc.ec.europa.eu/api/v5_3/

https://re.jrc.ec.europa.eu/api/v5_3/SHScalc?lat=45&lon=8&outputformat=json&peakpower=10&batterysize=50&consumptionday=200&cutoff=40

Dokumentation:

https://joint-research-centre.ec.europa.eu/pvgis-photovoltaic-geographical-information-system/getting-started-pvgis/api-non-interactive-service_en

Frontend fragt Backend an mit:

Anfrage Body:
- Link für die Abfrage
- Body für die Abfrage
- HTTP Method


Backend nimmt die Daten und fragt bei "Link" mit "Body" an

Backend schickt Antwort von "Link" an Frontend zurück

## Szenarien (Fork) und Home-Assistant-Add-on

Die Seite **/szenarien** plant den nächsten Schritt für mehrere PV-Anlagen:
Bestand erfassen (je Anlage Dachflächen, Wechselrichter, Speicher,
Einspeisegrenze, Vergütung), mögliche Anlagen und Erweiterungen mit Kosten
anlegen, ein- und ausschalten. Die Rangliste „Bester nächster Schritt“
vergleicht jede Option nach Amortisation, Rendite und Gesamtgewinn.
Rechenkern: `pvtools/functions/scenarios/` (Annahmen in `simulate.js`).

### Installation in Home Assistant (HA OS / Supervised)

1. Einstellungen → Add-ons → Add-on Store → ⋮ → **Repositories**
2. URL eintragen: `https://github.com/cls-jns/PVTools`
3. Add-on **PVTools Szenarien** installieren (baut einige Minuten), starten,
   „In Seitenleiste anzeigen“ aktivieren.
4. Neue Version aus GitHub holen: im Add-on **Neu erstellen** (Rebuild).

Das Add-on liest die Energie-Statistik von Home Assistant und speichert die
Szenarien in `/data` (Teil der HA-Backups).
