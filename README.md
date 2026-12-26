# Wetter

Wetter-App für das Handy: https://mustix262.github.io/wetter/

Oben eine gezeichnete Landschaft, die das echte Wetter zeigt (Sonnenstand, Wolken, Regen, Schnee, Windsack), darunter Regen in den nächsten zwei Stunden, amtliche Warnungen, 24 Stunden, 7 Tage, Radar, Luft und Pollen. Ohne Werbung, ohne Cookies, ohne Anmeldung.

## Aufbau

Reines HTML, CSS und JavaScript, nichts wird gebaut. `index.html` lädt `js/app.js`, alles Weitere hängt daran:

| Datei | Aufgabe |
|---|---|
| `js/app.js` | Start, Laden, Bedienung |
| `js/api.js` | alle Anfragen an fremde Dienste, mit Zeitlimit |
| `js/weather.js`, `nowcast.js`, `outlook.js`, `warnings.js`, `air.js` | aus Antworten werden Werte und Sätze |
| `js/mix.js`, `codes.js` | sechs Wettermodelle zu einer Vorhersage mischen, Nummern der Wetterlagen |
| `js/astro.js`, `palette.js`, `scene.js`, `fall.js` | Sonne und Mond, Farben, Landschaft, Regen und Schnee |
| `js/chart.js`, `icons.js`, `views.js`, `dom.js` | Diagramm, Wettersymbole, Abschnitte der Seite |
| `js/radar.js`, `radar-data.js` | Karte, Radarbilder umrechnen |
| `js/store.js` | gemerkte Orte und letzte Wetterdaten im Browser |
| `sw.js` | Start ohne Internet |

## Ändern

1. Tests: `node --test test/*.test.js` (Node ab Version 20, keine Pakete nötig).
2. **`VERSION` in `sw.js` erhöhen**, sonst bekommen die Handys die Änderung nicht.
3. Push auf `main` veröffentlicht sofort (GitHub Pages).

Ausprobieren ohne Veröffentlichen: `python3 -m http.server` im Ordner starten und `http://localhost:8000` öffnen.

Das alte Aussehen liegt im Git-Tag `altes-design`.

## Daten

| Dienst | Wofür | Bedingung |
|---|---|---|
| [Open-Meteo](https://open-meteo.com/) | Vorhersage, Luft, Ortssuche | kostenlos nur für **werbefreie, nicht kommerzielle** Seiten; CC BY 4.0 |
| [Bright Sky](https://brightsky.dev/) | Warnungen und Radar des Deutschen Wetterdienstes, nur Deutschland | Quelle „Deutscher Wetterdienst“ nennen |
| [TopPlusOpen](https://gdz.bkg.bund.de/index.php/default/wmts-topplusopen-wmts-topplus-open.html) (BKG) | Karte unter dem Radar | dl-de/by-2-0, Quelle auf der Karte |
| [RainViewer](https://www.rainviewer.com/) | weltweites Radar, erst nach Zustimmung | nur private, nicht kommerzielle Nutzung |

Die Vorhersage mischt sechs Wettermodelle, die alle über Open-Meteo kommen. Genannt werden müssen: Deutscher Wetterdienst (ICON), ECMWF (IFS und das KI-Modell AIFS), Météo-France, NOAA (GFS) und Environment and Climate Change Canada (GEM). Das britische Modell fehlt mit Absicht: Seine Lizenz (CC BY-SA) verlangt, dass alles daraus Gemischte unter derselben Lizenz steht, und ohne es wird die Temperatur höchstens 0,03° ungenauer.

Neue Dienste brauchen drei Einträge: `js/api.js`, die Sicherheitsregel (Content-Security-Policy) in `index.html` und `datenschutz.html`. `test/offline.test.js` prüft die ersten beiden.

## Wie gut ist die Vorhersage?

Geprüft im Dezember 2026: Was haben die Modelle vorhergesagt ([Archiv von Open-Meteo](https://open-meteo.com/en/docs/previous-runs-api)), und was haben 24 Stationen des Deutschen Wetterdienstes in ganz Deutschland danach gemessen ([Messwerte](https://opendata.dwd.de/climate_environment/CDC/))? 26 Wochen, über das ganze Jahr verteilt, rund 97.000 Stunden. Gerechnet wurde mit dem echten Code aus `js/mix.js`.

| Im Mittel daneben oder falsch | nur Modell des Wetterdienstes | gemischt |
|---|---|---|
| Temperatur einer Stunde, 1 / 3 / 5 Tage voraus | 1,0° / 1,4° / 2,0° | 0,9° / 1,2° / 1,6° |
| mehr als 4° daneben, 1 / 3 / 5 Tage voraus | 1,4 % / 4,2 % / 12,3 % | 0,5 % / 2,3 % / 6,3 % |
| Regentag ja oder nein falsch, 1 / 3 / 5 Tage voraus | 14 % / 18 % / 27 % | 10 % / 14 % / 21 % |
| gemeldete Regenstunde bleibt trocken, 1 Tag voraus | 52 % | 40 % |
| Wind, 1 Tag voraus | 3,7 km/h | 3,1 km/h |
| stärkste Böe des Tages, 1 Tag voraus | 7,1 km/h | 6,0 km/h |

- **Gegenprobe:** Acht weitere Wochen, die beim Einstellen der Gewichte nie benutzt wurden, zeigen dasselbe. Temperatur 5 Tage voraus 1,5° statt 1,8° daneben, Regentag 1 Tag voraus zu 7 % statt 11 % falsch.
- **Das Regenrisiko ist ehrlich:** Von allen Stunden, für die am Vortag 30 % dastehen, waren 30 % nass, bei 70 % waren es 71 %.
- **Im Moment zählt das Radar:** Es trifft Regen am Ort besser als jedes Modell. Nur Niesel bei Kälte übersieht es oft, dann steht „Höchstens etwas Niesel“ da.
- **Nebel kann keines der Modelle.** Drei von vier Meldungen sind falsch. Deshalb gilt sie nur, wenn auch die Sichtweite dazu passt, und heißt „Nebel möglich“.
- **Grenzen:** Fünf Tage voraus bleibt Regen auf die Stunde genau ein Ratespiel. Außerhalb Deutschlands wird genauso gemischt, dort ist es aber nicht nachgemessen. Das gilt auch für Schneehöhe, UV-Index, Luft und Pollen.

Steht unter den 7 Tagen länger „Zurzeit nur aus einem Wettermodell“, hat Open-Meteo wahrscheinlich ein Modell umbenannt oder abgeschaltet. Die Namen stehen oben in `js/mix.js`, die gültigen in der [Dokumentation](https://open-meteo.com/en/docs).

## Fremde Teile

- Schrift [Jost](https://github.com/indestructible-type/Jost), SIL Open Font License (`fonts/OFL.txt`)
- Karte [Leaflet](https://leafletjs.com/) 1.9.4, BSD-2-Lizenz (`vendor/leaflet/LICENSE`)

Landschaft, Wettersymbole und App-Symbol sind selbst gezeichnet.
