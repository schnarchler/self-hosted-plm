# Konzept: Offertenrechner (Vorkalkulation im Angebot)

Stand: 26.12.2026 · Status: Phase 1 umgesetzt (siehe Abschnitt 7)

## 1. Ziel

Heute zeigt PLM bei einer Angebotsposition die **Herstellkosten**. Den **Preis** muss man aber
von Hand eintragen. Der Offertenrechner soll das schliessen:

- Preis pro Position **nachvollziehbar aus Kosten + Zuschlägen** herleiten (Vorschlag, jederzeit
  überschreibbar)
- **Mengenstaffel** (1 / 10 / 50 / 100 Stk) – beim 3D-Druck sinkt der Stückpreis stark mit der Menge
- **Marge vor dem Versand sehen** und warnen, wenn sie unter einem Minimum liegt
- **Erfahrung nutzen**: Ist-Werte aus der Nachkalkulation fliessen in neue Offerten zurück
- **Kalkulation einfrieren**: eine verschickte Offerte rechnet sich nicht still neu, wenn der
  Filamentpreis steigt

---

## 2. Was andere Lösungen können

### 2.1 Kostenrechner für den 3D-Druck
*Prusa-Kostenrechner, OctoPrint-Plugin „Cost Estimation“, Kostenanzeige in Orca/Bambu/PrusaSlicer, Spoolman (Filamentpreise)*

| Funktion | Bemerkung |
|---|---|
| Filament = Gramm × Preis/kg | Gramm aus dem Slicer, **inkl. Stützen und Purge** |
| Strom = Leistung (W) × Druckzeit × kWh-Preis | |
| Drucker-Abschreibung = Kaufpreis / Lebensdauer (h) | dazu Wartung (Düsen, PEI-Platten) pro Stunde |
| **Fehldruckquote** (z. B. 5–10 %) | schlägt auf Material und Maschine auf |
| Arbeitszeit: Vorbereiten, Nachbearbeiten | |
| Aufschlag % | einfacher Gewinnaufschlag |

→ Einfach und speziell für den 3D-Druck, aber ohne Stückliste, Menge, Kunde und Beleg.

### 2.2 Instant-Quoting-Plattformen
*Xometry, Protolabs, Craftcloud, DigiFabster, 3YOURMIND/AMFG; für Lohnfertiger: Paperless Parts*

| Funktion | Bemerkung |
|---|---|
| Datei hochladen → Preis sofort | Volumen, Bounding Box und Druckzeit werden automatisch ermittelt |
| **Mengenstaffel** | Preis pro Stück für mehrere Mengen nebeneinander |
| Optionen pro Position | Material, Farbe, Oberfläche, Toleranz, Gewindeeinsätze |
| **Lieferzeit-Optionen** | Standard / Express mit Zuschlag |
| Mindestpreis pro Position, Mindestbestellwert | |
| Kalkulationsregeln pro Arbeitsgang (Paperless Parts) | Formeln, die der Betrieb selbst pflegt |
| Gewonnen/Verloren-Auswertung | welche Preise und Margen gewinnen |

### 2.3 Open-Source-ERP
*Odoo, ERPNext, Dolibarr, InvenTree*

| Funktion | Bemerkung |
|---|---|
| Kosten aus der Stückliste (Kosten-Rollup) | Odoo „Kosten aus Stückliste berechnen“, InvenTree-Preisübersicht |
| Preislisten mit **Mengenstaffel** und Kundenregeln | Odoo-Preislisten, ERPNext „Pricing Rules“, InvenTree „Price Breaks“ |
| **Marge pro Angebotszeile** | Odoo `sale_margin`, Dolibarr Margen-Modul |
| Optionale Positionen, Angebotsvorlagen | |
| Angebotsversionen | |

→ Starke Stückliste und starke Preislisten, aber keine Fertigungslogik für den 3D-Druck.

### 2.4 Klassische Fertigungs-ERP im DACH-Raum
*Abacus, proALPHA u. a.*

- **Zuschlagskalkulation** nach einem festen Kalkulationsschema (MEK + MGK + FEK + FGK = HK, + VwGK/VtGK = SK, + Gewinn, + Skonto/Rabatt = Angebotspreis)
- Vorkalkulation ↔ **Nachkalkulation** mit Abweichung nach Kostenart
- Kalkulation für mehrere Losgrössen nebeneinander

### Fazit
Keine dieser Lösungen verbindet **3D-Druck-Daten aus der .3mf, die Stückliste, Ist-Werte aus der
Produktion und den Angebotsbeleg**. PLM hat alle vier Datenquellen schon. Darin liegt der
Mehrwert gegenüber diesen Lösungen.

---

## 3. Ausgangslage in PLM

**Vorhanden:**

| Was | Wo |
|---|---|
| Angebot = Auftrag in Phase `QUOTE`, mit `valid_until` und `quote_footer` | [auftraege.js](../backend/src/auftraege.js), [schema.js](../backend/src/schema.js) |
| Herstellkosten pro Position: Material (letzter Einkaufspreis / Spulengewicht × **Teilgewicht**), Drucker (`estimated_print_hours` × `cost_per_hour`), Arbeit, Rüstzeit auf die Menge verteilt | `calcLineItemCost` in [kosten.js](../backend/src/kosten.js) |
| Kosten aus der .3mf (Filament gesamt, Druckzeit), Summe über die Stückliste | `calcItemCost` in [kosten.js](../backend/src/kosten.js) |
| Produktionskosten mit Ist-Werten (Druck-h, Filament-g, Arbeit-h) | `positionCost` in [produktion.js](../backend/src/produktion.js) |
| Nachkalkulation pro Auftrag (Plan ↔ Ist) | [auftraege.js](../backend/src/auftraege.js) |
| Entwicklungskosten, Kosten pro Stück, Break-even | `unitEconomics` in [kosten.js](../backend/src/kosten.js) |
| Dialog „Stückliste ins Angebot“ mit eigener Kostenrechnung im Browser | [07-erp-crud.js](../frontend/public/js/07-erp-crud.js) |
| Angenommene/abgelehnte Angebote zählen | [kennzahlen.js](../backend/src/kennzahlen.js) |

**Was fehlt:**

1. **Kein Weg von den Kosten zum Preis.** Es gibt keine Zuschläge, keinen Gewinnaufschlag und keine Rundung.
2. **Drei Rechenwege mit unterschiedlichen Ergebnissen.** Das Angebot rechnet mit dem *Teilgewicht* und der
   *von Hand geschätzten* Druckzeit, die Produktion mit dem *Filamentverbrauch aus der .3mf*
   (inkl. Stützen) und deren Druckzeit, und der Browser-Dialog hat eine dritte Rechnung.
   → Vorkalkulation und Nachkalkulation weichen schon ohne echte Abweichung voneinander ab.
3. **Normteile und Zukaufteile fehlen.** `standard_parts.unit_price` wird bisher nur für das Gewicht verwendet,
   nicht für die Kosten.
4. **Kosten, die nicht erfasst werden:** Fehldrucke/Ausschuss, Nachbearbeitung, Fremdleistungen, Verpackung und Versand.
5. **Keine Mengenstaffel.**
6. **Die Kosten werden bei jedem Öffnen neu gerechnet** (`manufacturing_cost` in `GET /api/orders/:id`),
   auch bei bereits verschickten Offerten.
7. Die **Marge** sieht man nur in der Gewinnübersicht, nicht im Angebot selbst.

---

## 4. Konzept

### 4.1 Kalkulationsschema

**Entschieden: Variante A, nur Gewinnaufschlag.** Die Arbeit kostet den **Stundensatz des Benutzers**
(intern). Darum gilt der Aufschlag auf **alle** Kosten, auch auf die Arbeit. Weil er Gemeinkosten
(Miete, Software, …) *und* Gewinn decken muss, liegt er eher bei 40–60 % als bei 15 %.

```
  Material         Filament g (inkl. Stützen/Purge) × Preis/g (letzter Einkauf)
+ Normteile        Σ Stückliste × unit_price
+ Zukauf/Fremd     Fremdleistungen pro Stück (Lackieren, Einsätze, …)
+ Maschine         Druck-h × Maschinensatz (Drucker)
+ Arbeit           Nachbearbeitung + Montage pro Stück × Satz des Benutzers
+ Rüsten           Rüstzeit × Satz des Benutzers / Menge   (einmal pro Position bzw. pro Bauplatte)
+ Ausschuss %     auf Material und Maschine (Fehldrucke)    (Phase 1: eine Vorgabe in den Einstellungen)
= Herstellkosten / Stk
  (Konstruktion steht NICHT im Stückpreis, sondern als eigene Position auf der Offerte)
+ Aufschlag %      Standard aus den Einstellungen, pro Kunde oder Position überschreibbar
+ Express %        optional
= Nettopreis
÷ (1 − Kundenrabatt %)                                      vorwärts gerechnet: nach dem Rabatt bleibt der Zielpreis
→ Rundung (z. B. auf 0.05 / 0.50 / 1.00), Mindestpreis pro Position
= Angebotspreis / Stk
```

**Rückwärts rechnen:** Gibt man einen Preis ein, zeigt der Rechner die Marge (CHF und %) und den
Deckungsbeitrag. Das braucht man, wenn der Kunde einen Zielpreis nennt.

**Welcher Benutzer:** der Satz des Benutzers, der kalkuliert; hat er keinen, gilt der
Standard-Stundensatz (wie `rateForUser` heute). Der Satz wird in der Momentaufnahme festgehalten.

**Konstruktionsposition:** Die Konstruktion wird dem Kunden nach Stunden verrechnet. Rechnung und
`billableTimeOfOrder` rechnen dabei mit dem **Standard-Stundensatz** (Kundensatz). Die Position
bleibt darum beim Kundensatz, sonst stimmen Offerte und Rechnung nicht überein. Der Satz des
Benutzers erscheint dort nur als interne Kosten, für die Marge.

**Spätere Erweiterung (Variante B):** Die Felder für Gemeinkosten-Zuschläge (MGK/VVGK) werden
nicht gebaut. Weil die Momentaufnahme JSON ist, lassen sie sich später ohne Migration ergänzen.

### 4.2 Mengenstaffel und Bauplatten-Logik

Beim 3D-Druck ist die Druckzeit nicht einfach Zeit pro Teil × Menge. Mehrere Teile liegen auf
einer Bauplatte, und gerüstet wird pro Platte (Platte reinigen, Start, Entnahme).

- Eingaben: **Teile pro Platte** und **Druckzeit pro Platte** (aus einer .3mf mit voller Platte oder von Hand)
- `Platten = ceil(Menge / Teile pro Platte)`
- Maschine = Platten × Zeit pro Platte × Satz; Rüsten = Platten × Rüstzeit pro Platte + einmalige Rüstzeit
- Der Rechner zeigt die Staffel gleichzeitig für z. B. **1 / 10 / 50 / 100**, je Spalte mit Stückpreis, Total und Marge
- Optional kommt die Staffel auf die Offerte („ab 10 Stk. CHF 12.40 / Stk.“)

### 4.3 Datenquellen (vorbelegt, jede überschreibbar, Quelle sichtbar)

| Eingabe | Vorbelegung | Badge im Dialog |
|---|---|---|
| Filament g, Druck-h | `print_settings` der aktiven Revision (.3mf) | „aus .3mf Rev. B“ |
| Preis/g | letzter Wareneingang Rohmaterial (wie heute) | „Einkauf 24.10.“ |
| Maschinensatz | `printers.cost_per_hour` | „Drucker P1S“ |
| Normteile | `flatBom` + `standard_parts.unit_price` | „Stückliste, 12 Normteile“ |
| Baugruppe | Summe über die Stückliste (Teile + Normteile) + Montagezeit | |
| Stundensatz | **ein** Satz für alle Tätigkeiten (Rüsten, Nachbearbeitung, Montage, Konstruktion) – welcher, siehe 6.1 | |
| **Erfahrungswerte** | Ø der Ist-Werte aus der Nachkalkulation früherer Aufträge desselben Teils | „Ist Ø 3 Aufträge: 3.2 h statt 2.5 h“ → *Übernehmen* |
| Entwicklung | `calcDevCost` / geplante Konstruktionsstunden | |

Für eine **freie Position ohne Teil** (Kunde schickt eine Datei) gilt:
**.3mf hochladen**, auslesen wie heute (`dateiformate.js`), sofort kalkulieren, ohne dass ein Teil
angelegt wird. Wird die Offerte angenommen, kann daraus ein Teil werden.

### 4.4 Datenmodell

**Neue Tabelle `order_item_calcs`** (Momentaufnahme, nicht live):

| Spalte | Zweck |
|---|---|
| `id`, `order_item_id`, `created_at`, `user_id` | |
| `inputs_json` | alle Eingaben **mit Quelle** (Wert, `source`, `overridden`) |
| `params_json` | Zuschläge, Sätze, Rundung zum Zeitpunkt der Kalkulation |
| `result_json` | Aufschlüsselung pro Kostenart, pro Staffelmenge |
| `qty_breaks_json` | Staffelmengen, ob sie auf dem Beleg erscheinen |
| `superseded_at` | gesetzt, wenn ein neuerer Stand gilt; die neuste ohne gilt |

Eine eigene Tabelle statt neuer Spalten in `order_items`, weil:
- eine Position mehrere Kalkulationsstände haben kann (Historie, „Neu rechnen“ erzeugt einen neuen Stand)
- sich viele Eingaben ändern werden, ohne dass jedes Mal das Schema migriert werden muss (JSON)

**Neue Einstellungen** (`settings`): `calc_scrap_pct`, `calc_margin_pct` (Aufschlag), `calc_min_margin_pct` (Warnschwelle), `calc_round_to`, `calc_min_line_price`,
`calc_min_order_value`, `calc_express_pct`, `calc_qty_breaks` (z. B. `1,10,50,100`).

**Optional:**
- `customers.margin_pct`, `customers.discount_pct` (Kundenkonditionen)
- `raw_materials.scrap_pct` (TPU, CF-Filament usw. haben mehr Fehldrucke)
- `printers`: Hilfsfelder Kaufpreis, Lebensdauer h, Watt, Wartung/h → schlagen `cost_per_hour` vor
- `order_items.parts_per_plate`, `order_items.hours_per_plate`

### 4.5 Ein einziger Rechenkern

Neues Modul `backend/src/kalkulation.js` mit einer **reinen Funktion**:

```js
calculate(inputs, params, qty) → { lines: [{ key, label, amount, per_piece }], unit_cost, unit_price, margin, … }
```

Dazu Funktionen, die die Eingaben aus der Datenbank sammeln (`inputsForItem`, `inputsForOrderItem`,
`inputsFromActuals`). Der Kern wird verwendet von:

- **Angebot** (Vorkalkulation)
- **Auftrag/Produktion** (Plan → ersetzt `calcLineItemCost` und den Plan-Teil von `positionCost`)
- **Nachkalkulation** (gleiche Funktion, aber mit Ist-Werten; Abweichung pro Kostenart)
- **Gewinnübersicht**

Die Kostenrechnung im Browser im Dialog „Stückliste ins Angebot“ fällt weg. Der Dialog fragt
den Server.

**Folge für die Auswertungen:** Produktion, Nachkalkulation und Gewinnübersicht rechnen die Arbeit
heute zum Standard-Stundensatz (Kundensatz). Mit dem gemeinsamen Kern rechnen sie zum Satz
des Benutzers. Die Herstellkosten werden dort also **tiefer**, weil sie nun Kosten und keine
Verkaufspreise mehr enthalten. Das ist richtiger, verschiebt aber die Zahlen gegenüber heute.

### 4.5a Preise: wo sie entstehen

**Kosten**: ein Rechenweg (oben).

**Preise** entstehen heute an drei Stellen:
1. **Artikel-Verkaufspreis** (`default_price`, pro Revision, mit Begründung): füllt Auftrags-,
   Produktions- und Lagerpositionen vor
2. **Dialog „Stückliste ins Angebot“**: setzt als Preis die *Herstellkosten* ein, also **ohne
   Aufschlag**. Das ist ein bestehender Fehler: so offerierte Positionen bringen keinen Gewinn.
3. **Von Hand** im Positionsfeld

Neu:
- Der Preis einer Position bleibt **ein Feld** (`unit_price`). Der Rechner schreibt hinein
  („Preis übernehmen“), und von Hand bleibt es möglich (Pauschale, Kundenwunsch).
- **Jeder Preis zeigt seine Marge**, auch ein von Hand eingetragener: der Rechner rechnet rückwärts
  gegen die Kosten. Was nicht aus dem Rechner kommt, bekommt das Badge „manuell“.
- Der Dialog „Stückliste ins Angebot“ benutzt den Rechner und damit auch den Aufschlag.
- Verhältnis Rechner ↔ Artikel-Verkaufspreis: siehe 6.1.

Weil der Kern eine reine Funktion ist, lässt er sich gut testen: neu `backend/test/kalkulation.test.js`
mit festen Beispielen (Teil, Baugruppe mit Normteilen, Staffel, Rabatt vorwärts, Rundung).

### 4.6 Oberfläche

**Kalkulationsdialog pro Angebotsposition** (Knopf „Kalkulieren“):

```
┌─ Eingaben ─────────────────────────┐ ┌─ Ergebnis ──────────────────────────────┐
│ Filament   48 g  [aus .3mf Rev. B] │ │            1 Stk   10 Stk   50 Stk     │
│ Material   PETG schwarz  0.028/g   │ │ Material    1.48     1.48     1.48     │
│ Drucker    P1S  2.10/h             │ │ Maschine    6.30     3.15     2.95     │
│ Teile/Platte 4 · 6.0 h/Platte      │ │ Arbeit      4.00     1.10     0.75     │
│ Nachbearb. 0.10 h  [Ist Ø 0.15 ↺]  │ │ Normteile   0.85     0.85     0.85     │
│ Rüsten     0.25 h / Platte         │ │ Ausschuss   0.63     0.33     0.30     │
│ Fremdlstg. –                       │ │ ─────────────────────────────────────  │
│ Konstruktion 2 h → eigene Position │ │ Selbstk.   13.26     6.91     6.33     │
│                                    │ │ Preis      19.90    10.40     9.50     │
│ Gewinn     35 %                    │ │ Marge       33 %     34 %     33 %     │
└────────────────────────────────────┘ └─────────────────────────────────────────┘
       [Staffel auf Offerte ☐]   [Zielpreis: ____ → Marge]   [Preis übernehmen]
```

**Im Angebot (nur intern, nie auf dem PDF):** eine Leiste mit Kosten, Erlös, Marge und Deckungsbeitrag;
Positionen ohne Kalkulation oder unter `calc_min_margin_pct` sind markiert.

**Beim Annehmen:** die Kalkulation wird gesperrt (`locked`) und gilt als **Plan** des Auftrags.
Die Nachkalkulation vergleicht dann Plan und Ist pro Kostenart, auf beiden Seiten mit
derselben Rechnung.

**PDF:** optionale Staffelpreise; später optionale Positionen („Option: Lackierung“).

### 4.7 Auswertung (Phase 3)

Die Kennzahlen zählen angenommene und abgelehnte Angebote schon. Neu kommt die Marge hinzu:
*„Angebote mit > 40 % Marge werden zu 30 % angenommen, mit 25–35 % zu 70 %.“* Daran
sieht man, wo der eigene Preis im Markt liegt.

---

## 5. Umsetzung in Phasen

| Phase | Inhalt | Nutzen |
|---|---|---|
| **1 – Kern** | `kalkulation.js` + Tests; Filament aus .3mf statt Teilgewicht; Normteile; Arbeit zum Satz des Benutzers; Aufschlag/Ausschuss/Rundung in den Einstellungen; Kalkulationsdialog mit einer Menge; „Stückliste ins Angebot“ über den Rechner (mit Aufschlag); Momentaufnahme `order_item_calcs`; Marge im Angebot | Preisvorschlag, gleiche Rechnung für Vor- und Nachkalkulation |
| **2 – Staffel** | Bauplatten-Logik, Staffeltabelle, Staffel auf PDF, Erfahrungswerte aus der Nachkalkulation, Hilfsrechner für den Maschinensatz | bessere Preise bei Serien, aus Erfahrung lernen |
| **3 – Komfort** | Schnellkalkulation aus .3mf ohne Teil, Kundenkonditionen, Express-Zuschlag, Angebotsversionen, Marge ↔ Annahmequote | schneller offerieren, Preisstrategie |

---

## 6. Entscheide

| # | Frage | Entscheid |
|---|---|---|
| 1 | Gemeinkosten-Zuschläge oder nur Gewinnaufschlag? | **Variante A, nur Gewinnaufschlag**, auf alle Kosten |
| 2 | Konstruktionsaufwand | **eigene Position** auf der Offerte; der Stückpreis enthält ihn nicht. „Kalkulieren“ legt die Konstruktionsposition (`kind='design'`, Stunden × Kundensatz) gleich mit an |
| 3 | Stundensatz | **Satz des Benutzers** (intern) für alle Tätigkeiten; ohne eigenen Satz gilt der Standard |
| 4 | Materialpreis | **letzter Einkauf** (wie heute) |
| 5 | Bestehende Angebote | **ohne Kalkulation lassen**; keine Migration. Sie zeigen weiter die heutigen Live-Kosten |

### 6.1 Rechner und Artikel-Verkaufspreis (entschieden: Vorschlag)

Der Artikelpreis bleibt der **Listenpreis** für Standardartikel (Lager, Bon, Wiederholaufträge).
Der Rechner zeigt ihn zum Vergleich und bietet „Preis als Artikelpreis speichern“ an, mit Grund
„aus Kalkulation <Auftragsnummer>“ im Preisverlauf. Eine Position wird weiterhin mit dem
Artikelpreis vorbelegt; ihre Marge ist sofort sichtbar.

---

## 7. Umsetzung Phase 1

- **`backend/src/kalkulation.js`**: der Rechenkern (`calculate`, `suggestPrice`, `marginOf`),
  die Eingaben aus Teil, Stückliste, Rohmaterial, Drucker und Benutzer, die festgehaltene
  Kalkulation (`order_item_calcs`) und `POST /api/calc/preview` für den Dialog.
- **Ein Rechenweg:** Auftrag (`GET /api/orders/:id`), Nachkalkulation, Produktion (`positionCost`),
  Gewinnübersicht und Teilesuche/Stückliste (`calcItemCost`) rechnen alle über den Kern.
  `calcLineItemCost` und die beiden Rechnungen im Browser sind weg.
- **Stundensatz:** der des Ansprechpartners des Auftrags (unter Benutzer), sonst der
  Standard-Stundensatz. Nicht-Admins sehen den Satz einer Person nicht, nur die Kosten.
- **Festhalten:** Beim Speichern einer Position wird die Kalkulation festgehalten, solange der
  Auftrag Angebot oder Entwurf ist. Ab Bestätigung steht sie fest und ist der Plan der
  Nachkalkulation. Bestehende Positionen ohne Kalkulation rechnen weiter live.
- **Oberfläche:** Der Rechner sitzt im Positionsdialog (Filament, Fremdleistung, Aufschlag,
  Konstruktion als eigene Position, Artikelpreis). Die Positionsliste zeigt die Marge in % vom Preis
  und „kalkuliert“ bzw. „manuell“, darunter eine Zeile mit Kosten, Erlös und Marge (nur intern).
  „Aus BOM kalkulieren“ übernimmt den Vorschlag mit Aufschlag statt der Herstellkosten.
- **Einstellungen** (Belege & Preise → Kalkulation): Aufschlag, Ausschuss, Aufrunden, Mindestmarge.
- **Tests:** `backend/test/kalkulation.test.js` und `frontend.test.js` (Rechner im Dialog).
