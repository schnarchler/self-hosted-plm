# PLM & ERP – Produktionsverwaltung

**Deutsch** · [English](README.md)

Teamcenter-inspiriertes PLM- und ERP-System.  
Läuft lokal auf Linux/Windows – kein Internet, kein Cloud-Zwang.

## Was es besonders macht

- **🔌 Dein PC, deine Daten** — läuft komplett offline auf einem PC, ohne Cloud, Konto oder
  Abo. Mehrere PCs können die Daten auf einem Netzlaufwerk teilen.
- **🖨 Für den 3D-Druck gemacht** — eine `.3mf` hochladen, und PLM übernimmt Schichthöhe,
  Füllung, Temperaturen, Material und Drucker und rechnet die Kosten aus Gewicht und Druckzeit.
- **🏷 Ein Kurzcode auf jedem Teil** — `9U7-1` aufs Teil drucken; eintippen oder scannen öffnet
  genau dieses Teil in genau dieser Revision. 3 Zeichen reichen für rund 10'000 Teile, bis 6
  Zeichen gibt es rund 118 Millionen Codes.
- **🚚 Weiss, was jeder Kunde bekommen hat** — beim Liefern hält PLM die Revision jedes Teils
  fest, bis in die ganze Baugruppe: „Welcher Kunde hat welchen Stand?“ ist ein Klick.
- **🔎 Rückverfolgung für den Rückruf** — welche Material-Charge in welchem Produktionsauftrag,
  bei welchem Kunden und in welchem Teil steckt, und umgekehrt.
- **📐 CAD auschecken / einchecken** (für Solid Edge gebaut) — nur geänderte Dateien kommen
  zurück, freigegebene Revisionen bleiben gesperrt, Änderungen laufen über einen ECO.
- **📄 PLM und ERP in einem** — vom Teil über Angebot, Auftrag und Produktion bis zu Lieferschein
  und Rechnung. Oberfläche Deutsch oder Englisch, Belege in eigener Sprache.

![Projektbaum und Datenblatt mit 3D-Vorschau, Kurzcode und Druckparametern](docs/images/de/item.png)

<table>
  <tr>
    <td width="50%"><img src="docs/images/de/dashboard.png" alt="Dashboard: was offen und fällig ist"></td>
    <td width="50%"><img src="docs/images/de/mindmap.png" alt="Mindmap: Stückliste und Verwendung als Graph"></td>
  </tr>
  <tr>
    <td align="center"><sub>Dashboard: was offen und fällig ist</sub></td>
    <td align="center"><sub>Mindmap: Stückliste und Verwendung als Graph</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/de/order.png" alt="Auftrag mit Positionen und Produktion"></td>
    <td width="50%"><img src="docs/images/de/invoice.png" alt="Rechnung, als PDF erzeugt"></td>
  </tr>
  <tr>
    <td align="center"><sub>Auftrag mit Positionen und Produktion</sub></td>
    <td align="center"><sub>Rechnung, als PDF erzeugt</sub></td>
  </tr>
</table>

> **🚀 [Schnellstart](SCHNELLSTART.md)** — das Wichtigste auf einer Seite  
> **📖 [Handbuch](HANDBUCH.md)** — Bedienung Schritt für Schritt

---

## Installation und Start

**Linux:**
```bash
cd backend && npm install && node server.js
```

**Windows:**  
Doppelklick auf **`START-PLM.bat`**  
Desktop-Verknüpfung mit Logo: einmal **`VERKNUEPFUNG-ERSTELLEN.bat`** ausführen

→ Browser öffnet sich von selbst, auf `http://localhost:3000` oder, wenn der Port belegt
ist, auf dem nächsten freien (wird in `plm.config` als `port=` gemerkt)  
Beim ersten Start werden alle Node-Pakete automatisch installiert.  
`plm.config` wird automatisch erstellt wenn sie fehlt.

### Windows-Sicherheitswarnung vermeiden

Windows markiert alles, was aus dem Internet heruntergeladen wurde, und fragt beim Starten
einer `.bat`-Datei nach („Der Herausgeber konnte nicht verifiziert werden“). Die Dateiendung
spielt keine Rolle — `.cmd` oder `.exe` warnen genauso. Abhilfe: die ZIP-Datei **vor dem
Entpacken** freigeben, dann trägt keine der entpackten Dateien die Markierung.

1. Heruntergeladene ZIP-Datei mit der rechten Maustaste anklicken → **Eigenschaften**
2. Im Reiter **Allgemein** ganz unten bei *Sicherheit: Die Datei stammt von einem anderen
   Computer …* das Häkchen **Zulassen** setzen
3. **OK** klicken, erst dann die ZIP-Datei entpacken

Wurde schon entpackt, ohne freizugeben: Die Warnung einmal mit **Ausführen** bestätigen.
`START-PLM.bat` entfernt die Markierung danach bei sich selbst, sie warnt nicht mehr.
Ohne Warnung von Anfang an geht es auch mit `git clone` statt ZIP-Download — Git markiert
keine Dateien.

### Daten auf einem Netzlaufwerk (mehrere PCs)

Die Daten können auf einem Netzlaufwerk liegen und PLM auf jedem PC selbst laufen — dann
checkt jeder PC in einen eigenen, lokalen Ordner aus, und das CAD arbeitet mit lokalen Dateien.
In `plm.config` jedes PCs:

```
data_dir=Z:\PLM-Daten              ← der gemeinsame Datenordner, wie er auf diesem PC heisst
checkout_dir=C:\CAD\Checkout       ← nur dieser PC (auch über Einstellungen → CAD & Checkout)
```

Es arbeitet immer nur ein PLM zur Zeit mit den Daten: Jedes hält die Datenbank im Speicher
und schreibt sie als Ganzes zurück. `plm.lock` im Datenordner sagt, welches PLM sie hat
(PC, Prozess, Lebenszeichen alle zwei Minuten). Läuft beim Start schon eines, lädt PLM nichts
und fragt im Browser, ob es übernehmen soll; das andere speichert danach nichts mehr und
bietet „Hier weiterarbeiten“ an. Eine Sperre ohne Lebenszeichen seit 10 Minuten (PC aus, im
Ruhezustand) gilt als verwaist. Zusätzlich vergleicht PLM vor jedem Speichern `plm.db` mit dem
Stand, den es zuletzt gelesen oder geschrieben hat: Hat jemand anderes sie geändert, wird sie
nicht überschrieben, und Ungespeichertes landet als `…-nicht-gespeichert.db` in `backups/`.
Fehlt der eingetragene Datenordner oder liegt darin keine `plm.db` (Netzlaufwerk nicht
verbunden, Sync noch nicht fertig), legt PLM nicht still eine leere Datenbank an, sondern fragt
im Browser (erneut versuchen / neu anlegen); ein leerer Ordner und `backend/data` gelten als neu.
Den Ordner legt deshalb nicht mehr `START-PLM.bat` an, sondern der Server. Jeder Checkout steht
zusätzlich mit dem PC-Namen in der Tabelle `checkouts`, damit die anderen PCs ihn sehen. Und die
Datenbank merkt sich in `settings.data_stand`, welcher PLM-Stand sie zuletzt geöffnet hat
(verglichen wird das Commit-Datum): Ein älterer Stand öffnet sie erst nach Rückfrage.
Ein echtes Netzlaufwerk (SMB/NAS) ist dafür sicherer als ein Sync-Ordner (Proton Drive,
OneDrive), der verzögert abgleicht. Bedienung siehe [HANDBUCH.md](HANDBUCH.md), Kapitel 2.

---

## Nummernschema

```
Projekt:              0028
Baugruppe:            0028-asm-001
Unter-Baugruppe:      0028-asm-002
Part in Baugruppe:    0028-asm-001-prt-001
Part im Projekt:      0028-prt-001
Dokument:             0028-doc-001

Aufträge / Angebote:  AUF-2026-0001
Produktionsauftrag:   LS-2026-0001
Einkauf:              EK-2026-0001
Kunden:               KD-0001
Lieferanten:          LF-0001
```

Präfixe, Stellen und Revisionsformat sind unter **Einstellungen → Nummerierung** konfigurierbar.

---

## Freigabe-Workflow

```
DFT ──────────► REL ──► ECO ──► (neue Revision in DFT)
 │               ▲        └──► OBS (veraltet)
 └──► REV ───────┘   (nur mit Vier-Augen-Prinzip)
       └──► DFT (zurück)
```

Allein oder ohne Vier-Augen-Prinzip gibt man direkt aus dem Entwurf frei. Mit
Vier-Augen-Prinzip (Einstellungen → Freigabe, ab zwei Personen) geht eine Revision erst
in Review (REV) und ist dort gesperrt; freigeben darf dann nur eine andere Person als die,
die eingereicht hat — Admins dürfen auch selbst freigeben.

| Status | Bedeutung |
|--------|-----------|
| DFT | Entwurf – in Bearbeitung |
| REV | In Prüfung |
| REL | Freigegeben – produktiv |
| ECO | Änderung (Engineering Change Order) – Revision bleibt gültig und gesperrt, geändert wird in einer neuen DFT |
| OBS | Veraltet (Obsolete) – abgelöst, archiviert |

Bei ECO: Dateien, Stückliste und Druckparameter der freigegebenen Revision werden in
die neue DFT-Revision übernommen — genau wie bei „＋ Neue Revision“.  
Wird die DFT-Revision gelöscht, kehrt das ECO automatisch auf REL zurück.  
Wird die neue Revision freigegeben, geht die bisherige (REL oder ECO) auf OBS.

**Prüfung vor der Freigabe** (Einstellungen → Freigabe): wählbare Pflichtpunkte — mindestens
eine Datei, CAD-Datei, Zeichnung (PDF), Beschreibung, Klassifizierung, Gewicht (Standard:
Datei und Gewicht) — plus die als Pflicht markierten
Eigenschaften der Klassifizierung. Fehlt etwas, nennt PLM es und sperrt „Freigeben“.

**Ohne Freigabe arbeiten:** Unter **Einstellungen → Freigabe** lässt sich
auf den einfachen Modus umstellen. Dann bleiben alle Revisionen im Status DFT und
bearbeitbar; statt „Freigeben“ steht dort **„＋ Neue Revision“**, die Dateien,
Druckparameter und Stückliste der bisherigen Revision übernimmt. Für die Arbeit allein,
ohne Prüfschritt. Bestehende freigegebene Revisionen bleiben unangetastet, und der
ECO-Weg steht dort weiterhin zur Verfügung.

---

## Features

### PLM
- Projekte mit konfigurierbarer Nummer (Standard 4-stellig)
- Baugruppen (ASM), Parts (PRT) und Dokumente (DOC) mit sprechenden Nummern
- Beliebige Hierarchietiefe (ASM in ASM)
- **Projektfarben** – jedem Projekt eine Farbe geben; sie erscheint als Streifen in der
  Liste, färbt die Nummernkachel und markiert das offene Projekt im Brotkrumenpfad
- **Projekt, Kunde und Auftrag verknüpft** – Kunde des Projekts aus der Kundenliste, Auftrag mit
  Projekt (auch bevor es Teile gibt); das Projekt zeigt seine Aufträge, der Kunde seine Projekte;
  „📁 Projekt anlegen“ macht aus einem Auftrag direkt das Konstruktionsprojekt
- **Konstruktionspositionen im Auftrag** – was zu konstruieren ist, mit interner Beschreibung,
  wahlweise verrechnet (Stunden × Satz) oder nur als Gedankenstütze; abhakbar, offene im Dashboard;
  **Soll/Ist** mit der am Bauteil oder Projekt gebuchten Zeit, „Ist übernehmen“ für die Rechnung
- **Konstruktionsplanung** (Aufträge → Konstruktion) – offene Konstruktionsstunden aus Aufträgen und
  Angeboten, ausgelastet bis, frühester Start und Termin für eine neue Offerte
- Revisionsverwaltung rev1, rev2, … (alle alten Revisionen bleiben erhalten)
- Freigabe-Workflow: DFT → REL → ECO → neue Revision, optional mit Vier-Augen-Prüfung (REV)
- Stückliste (BOM) pro Revision – mehrere Positionen gleichzeitig hinzufügen (Warenkorb)
- Normteile in BOM einsetzbar
- Dateien pro Revision: CAD, GCODE, PDF, Bilder, Dokumente …
- Automatische Dateityp-Erkennung (STL/3MF/STEP → CAD, .gcode → GCODE …)
- Gewicht pro Part (direkt inline editierbar); Baugruppen ohne eigenes Gewicht summieren Teile
  und Normteile der Stückliste
- **Zeiterfassung pro Person** – jede Zeit mit Person und dem Stundensatz beim Erfassen;
  Datenblatt mit **Entwicklungszeit** und **Entwicklungskosten** (samt Stückliste, nur das Total);
  im Tab Zeiten die **Übersicht nach Person** (Kosten nur für Admins); im Team erfassen nur
  Admins Zeiten für andere, alle anderen nur für sich selbst; **⏱ Schnellerfassung** oben,
  **Stoppuhr** pro Person (läuft auch nach Neuladen weiter), Frage nach der Zeit beim Check-in, **Erinnerung an Tage ohne erfasste Zeit**; Zeit auch **direkt am Projekt**
  (Besprechung, Konzept), die Übersicht dort samt allen Teilen
- Checkout-Import: neues Item auf Wunsch gleich öffnen
- **Virtuelle Baugruppen (Phantom)** – ordnen nur die Stückliste: kein Kurzcode, nicht in Aufträgen;
  in Kalkulation und auf Belegen stehen direkt ihre Teile
- **Klassifizierung** – farbige Chips, konfigurierbar unter Einstellungen → Klassifizierungen
- **Eigenschaften je Klassifizierung** – z. B. Werkstoff, Oberfläche, Hersteller; im Datenblatt,
  auf der PDF und in der Suche, optional Pflicht für die Freigabe
- **Vorschaubilder** – in Projektbaum, Stückliste und Suche beim Überfahren einer Zeile mit der
  Maus: die STL oder STEP der neusten Revision isometrisch gezeichnet (bei Baugruppen die STEP
  zuerst, sonst das Bild aus der 3MF oder ein hochgeladenes Bild), einmal berechnet und unter
  `thumbs/` im Datenordner zwischengespeichert
- **3D-Vorschau für STL und STEP** – STEP wird mit OpenCascade (`occt-import-js`, offline)
  einmal vernetzt und ebenfalls unter `thumbs/` abgelegt
- **PDF-Vorschau bei Dokumenten** direkt im Datenblatt, mehrere PDFs zur Auswahl
- **Datenblatt-Tab** – Beschreibung, Quelle, Kennzahlen, Druckparameter, Stücklisten-Kurzfassung,
  Lagerbestand, freie Notizen, QR-Code der Item-Nummer und letzte Änderung auf einen Blick
- **Mindmap** – Abhängigkeiten als Graph: links die Baugruppen, die das Item verwenden,
  rechts die Teile, aus denen es besteht (siehe unten)
- **Revisionsstand in der Stückliste** – folgt standardmässig automatisch der aktuellen
  Revision, pro Position optional fest fixierbar (siehe unten)
- **Gelieferter Stand** – beim Liefern wird die Revision jeder Position fixiert, bei
  Baugruppen die ganze Struktur; gelieferte Revisionen sind gesperrt (siehe unten)
- **Revisionen vergleichen** – zwei Revisionen eines Items gegenüberstellen: Kopfdaten,
  Druckparameter, Stückliste, Normteile und Dateien (siehe unten)
- **Freigabe-Workflow abschaltbar** – unter Einstellungen → Freigabe wählbar zwischen
  Freigabelauf (DFT → REL → ECO, optional mit Prüfung REV) und einfachem Betrieb ohne Freigabe
- **Druckparameter aus 3MF** – beim Hochladen einer `.3mf` an eine Revision werden
  Schichthöhe, Füllung, Füllmuster, Temperaturen, Material und Drucker automatisch übernommen;
  **↻ Aus 3MF neu einlesen** im Datenblatt liest die Datei noch einmal, falls etwas fehlt
- **Klassifizierung automatisch** – neue Items werden anhand der Quelle als Eigen-
  oder Kaufteil eingestuft (Vorgaben unter Einstellungen → Klassifizierungen)
- **Freie Notizen** pro Item – für alles was nicht in die Beschreibung gehört
- **Verwendung** – zeigt alle Revisionen der Baugruppen, in denen ein Item verbaut ist,
  inklusive des Standes, auf den die jeweilige Verwendung fixiert ist
- **Variantenverwaltung** – Items als Varianten verknüpfen; Navigation zwischen Varianten direkt im Detail
- **Dokumentvorlagen** – PDF-Vorlagen aus dem Item-Detail: Datenblatt, Stückliste, Prüfprotokoll
- **Itemvergleich** – zwei Items nebeneinander vergleichen (Kopfdaten, BOM-Diff, Dateien)
- **BOM-Import aus STEP** – Stückliste automatisch aus Solid Edge STEP-Export einlesen
- **Normteilverwaltung** – eigene Datenbank für Normteile (DIN/ISO/EN) mit Dateien
- Checkout/Check-in Funktion für CAD-Dateien
- Vollständige **Historie** aller Änderungen (Navigation → Historie, als CSV exportierbar)

### ERP
- Kundenverwaltung (KD-0001) – die Übersicht zeigt offene Angebote und Aufträge und was der
  Kunde bisher bestellt hat (fakturiert, abgelehnt, storniert)
- Kunde als Freitext eingeben möglich
- **Angebot als Auftragsphase** – ein Vorgang statt zwei Datensätze (siehe unten)
- Aufträge mit Rechnungs-PDF inkl. Arbeitszeit als Position (zum Standard-Stundensatz); der
  Auftragsrabatt gilt auch für die Arbeitszeit
- Auftrags-PDF zum Bestätigen: Kunde kreuzt „bestätigt“ oder „abgelehnt“ an und unterschreibt
- Angebot annehmen heisst Phasenwechsel — gleiche Nummer, gleiche Positionen
- **Kunde löschen behält die Belege**: der Name wandert ins Freitextfeld, Rechnungen
  bleiben vollständig nachdruckbar
- PLM-Items in Positionen verknüpfen
- Lagerbestandsprüfung beim Abbuchen
- **Produktion im Auftrag**: Tab „Produktion" im Auftragsdetail — Positionen, Rohmaterial,
  Druckparameter, Lieferschein und Status ohne Wechsel in die Produktionsliste
- **Status läuft mit**: Produktionsauftrag erzeugen bestätigt den Auftrag, der letzte
  gelieferte Produktionsauftrag setzt ihn auf „Geliefert", nach dem Rechnungsdruck
  wird „Fakturiert" angeboten
- **Ab Lager ohne Produktion** – Position aus dem Lager abbuchen und die Produktion überspringen:
  sie steht gleich auf „Hergestellt“ und lässt sich liefern
- **Druckdateien in einen Ordner** – alle Teile eines Produktionsauftrags (Baugruppen aufgelöst)
  als 3MF/STL/STEP mit Stückzahl im Dateinamen, samt Inhaltsliste
- **Materialabzug beim Abschliessen** – verbrauchtes Rohmaterial wird beim Setzen auf
  „Geliefert" vorgerechnet und nach Bestätigung vom Lot abgebucht (siehe unten)

### Einkauf / Bestellwesen
- **Lieferantenverwaltung** (LF-0001) mit Kontakt, Adresse, verknüpften Lagerartikeln
- **Einkaufsbestellungen** (EK-2026-001): ENTWURF → BESTELLT → ERHALTEN / STORNIERT
- Positionen mit Menge, Einheit, Einzelpreis — verknüpfbar mit Lagerartikel, Rohmaterial oder **Normteil**
- Normteile: beim ersten Wareneingang wird automatisch ein Lagerartikel angelegt und
  fest verknüpft — keine doppelte Pflege
- **Bestellungs-PDF** direkt druckbar / an Lieferant sendbar
- **Wareneingang**: automatische Einbuchung von Lagerartikel und Rohmaterial
- Bei Rohmaterial: Lot-Nr.-Abfrage pro Material, wählbar ob gleiche oder individuelle Lot-Nr.
- Bei Menge > 1: Lot-Nr. pro Einheit einzeln erfassbar

### Angebots-Kalkulation
Beim Hinzufügen einer Position können folgende Kosten automatisch berechnet werden:
- **Material** – Bauteilgewicht × Rohmaterialpreis/Gewicht (Lot-spezifisch)
- **Arbeitszeit** – geschätzte Stunden × Stundenansatz
- **Druckzeit** – Druckstunden × Drucker CHF/h
- **Aus BOM** – Button „📦 Aus BOM kalkulieren" im Auftrag (auch in der Angebotsphase) expandiert eine Baugruppe in Einzelpositionen

### Rohmaterial
- Eigene Verwaltung mit Materialtyp, Farbe, Abmessungen, Gewicht, Druckparametern
- Lot-Tracking: jede Einbuchung mit Lot-Nr. und Einkaufspreis
- Remaining-Qty pro Lot, aufgebrauchte Lots durchgestrichen/ausgeblendet
- Bei Auswahl in Produktion: Drucktemperatur und Betttemperatur automatisch übernommen

### Normteile
- Katalog für genormte Bauteile (DIN, ISO, EN, …)
- Auto-Bezeichnung aus Norm + Nummer + Grösse + Material
- Gewicht pro Stück — zählt ins Gewicht der Baugruppe
- Dateien (STEP, PDF, …) pro Normteil hinterlegbar
- Als BOM-Positionen in Baugruppen einsetzbar
- **⬇ Auschecken** – alle Normteil-Dateien in festen `normteile/`-Ordner kopieren

### Produktion
- Eigenständig oder mit Auftrag verknüpft
- Rohmaterial pro Position zuweisbar (übernimmt Druckparameter)
- Druckparameter direkt aus 3MF-Datei auslesen (PrusaSlicer, SuperSlicer, OrcaSlicer, BambuStudio)
- **Lieferschein-PDF** mit Positionen, Revision, Druckparametern, Unterschriftsfeldern
- **Gelieferter Stand** – jede Position zeigt ihre Revision; beim Liefern wird sie fixiert
- Belegdruck auf **Pipsta Classic Thermodrucker**

### Dashboard & Suche
- Dashboard mit offenen Aufträgen, Angeboten, fälligen Produktionsaufträgen, ablaufenden Angeboten
- Globale Suche (`Ctrl+K`) über Projekte, PLM-Items, Aufträge und Angebote, Produktionsaufträge,
  Kunden, Rohmaterial und Dateien — mehrere Wörter müssen alle vorkommen
- **Filter nach Klassifizierung**: Chips mit Trefferzahl, auch ohne Suchwort (siehe unten)
- PLM-Items (PRT/ASM) erscheinen in der Suche zuerst, sortiert nach Relevanz

### Navigation
- **Ctrl+K** – Suche öffnen
- **Escape** – Modal / Detail schliessen
- **Browser-Zurück-Button** – navigiert innerhalb der App
- **Zuletzt geöffnet** – zuletzt geöffnete Items und Belege in der Seitenleiste

### Einstellungen
Links die Bereiche nach Thema, rechts die Seite; jede Seite mit Eingaben hat ihren eigenen
Speichern-Knopf. Beim Öffnen erscheint die zuletzt gewählte Seite.
- **Allgemein** – **Darstellung** (Sprache, Schriftgrösse, Design), **Benutzer** (User, Superuser,
  Admin; Namen in Historie und Freigabe; Funktion, E-Mail, Telefon und Stundensatz pro Person, als Ansprechpartner auf Angebot, Auftrag und Rechnung; **⏱ Zeiten**: wer für
  welche Projekte und Aufträge wie lange gearbeitet hat, nach Zeitraum), **Version** (laufende Version, Updates, was sich geändert hat)
- **Daten** – **Datenbestand** (wie viele Projekte, Items, Aufträge, Dateien; Grösse der Datenbank,
  letzte Sicherung), **Sicherung & Export** (Sicherungen anlegen, herunterladen, wiederherstellen; Export,
  Datei-Index), **Speicherort** (Datenpfad, Daten verschieben)
- **Firma & Belege** – **Firma** (Briefkopf, Logo, Bank), **Belege & Preise** (MwSt., Standard-Stundensatz,
  Sprache der Belege, Fusszeilen), **Bon & Etiketten**, **Nummerierung** (Präfixe, Stellen, Revisionsformat)
- **PLM** – **Klassifizierungen** (Name + Farbe, Drag&Drop, Umbenennen überträgt sich auf die Items),
  **Freigabe** (Workflow, Vier-Augen-Prinzip, Prüfung vor der Freigabe), **Prüfprotokoll**
- **Werkstatt** – **3D-Druck** (Slicer, Drucker, Düsen, Materialprofile), **CAD & Checkout** (pro PC)
- **Admin** – **Datensätze löschen**

---

## Revisionsstand in der Stückliste

Eine Stücklistenposition verweist auf das **Teil**, nicht auf eine feste Revision.
Standardmässig zeigt sie deshalb immer den aktuellen Stand: wird das Teil auf rev2
gehoben, ziehen alle Baugruppen automatisch mit. Das ist für die meisten
Baugruppen richtig und bleibt unverändert.

Für Fälle, in denen ein realer, abweichender Zustand dokumentiert werden muss,
lässt sich eine Position **fest auf eine Revision setzen**. Klick auf das
Revisions-Kennzeichen in der Stücklistenzeile öffnet die Auswahl:

| Auswahl | Verhalten |
|---|---|
| **Automatisch** (Standard) | folgt immer der aktiven Revision |
| **Fest auf revN** | bleibt auf diesem Stand, auch wenn neuere Revisionen entstehen |

Fixierte Positionen sind mit einem Schloss markiert. Existiert inzwischen eine
neuere Revision, erscheint zusätzlich ein Hinweis (`↑rev2`) in Amber — der Stand
ist dann bewusst alt, nicht vergessen.

**Typischer Anwendungsfall:** Fahrzeuge oder ausgelieferte Geräte, die als
Baugruppe (ASM) angelegt sind. Wird ein Bauteil überarbeitet, bleiben die
Einheiten, die noch nicht umgerüstet sind, auf ihrem Stand. Der Tab „Verwendung“
des Bauteils zeigt dann direkt, welche Einheit auf welchem Stand ist.

Für Lieferungen an Kunden muss man das nicht mehr von Hand machen — siehe
**Gelieferter Stand**.

Wird eine fixierte Revision gelöscht, fällt die Position automatisch auf
„Automatisch" zurück — es entstehen keine toten Verweise.

---

## Gelieferter Stand

Eine Produktionsposition, die mit einem Item verknüpft ist, folgt bis zur Lieferung
der aktiven Revision (blasses Kennzeichen `rev2`). Sobald der Produktionsauftrag auf
**„Geliefert“** gesetzt wird, hält PLM fest, was tatsächlich beim Kunden ist:

| Was | Wie |
|---|---|
| Part | die Revision der Position wird fixiert (`🔒 rev2`) |
| Baugruppe | zusätzlich die **komplette Struktur** — jedes Unterteil mit seiner damaligen Revision |
| Gelieferte Revision | gesperrt: keine Datei-, Stücklisten- oder Druckparameter-Änderung, kein Löschen |
| Item mit gelieferter Revision | nur noch unter **Einstellungen → Datensätze löschen** löschbar |

Weiterarbeiten geht in einer **neuen Revision** — im Revisionen-Tab erscheint dafür
„＋ Neue Revision“, auch im Workflow mit Freigabe. Werden bei einem Check-in Dateien
einer gelieferten Revision geändert, fragt PLM nach und legt dafür eine neue Revision an.

- **Vor der Lieferung** lässt sich eine Position über das Kennzeichen von Hand auf eine
  Revision setzen (z. B. wenn bewusst noch rev1 gedruckt wird).
- **Nach der Lieferung** zeigt ein Klick auf das Kennzeichen den gelieferten Stand mit
  der Struktur. Wurde die falsche Revision erfasst, lässt sie sich dort korrigieren.
- **Status zurück** (z. B. auf „Hergestellt“): automatisch fixierte Revisionen folgen wieder
  der aktiven, von Hand gewählte bleiben.
- Gibt es inzwischen eine neuere Revision, steht `↑rev3` daneben.
- Item → Tab **Aufträge** zeigt pro Produktionsauftrag den gelieferten Stand, auch für
  Teile, die als Teil einer Baugruppe geliefert wurden (Abschnitt „Geliefert als Teil
  einer Baugruppe“). So beantwortet PLM die Frage, welcher Kunde welchen Stand hat.
- Der Lieferschein druckt die Revision zu jeder Position.

**Bestehende Lieferungen:** Beim ersten Start wird für bereits gelieferte
Produktionsaufträge die Revision ermittelt, die am Lieferdatum aktiv war. Diese
Positionen tragen den Hinweis „ermittelt“.

---

## Revisionen vergleichen

Im Revisionen-Tab eines Items mit mehreren Revisionen öffnet
**„⇄ Revisionen vergleichen“** die Gegenüberstellung. Standard ist die gewählte Revision
gegen die nächstältere; beide Seiten sind wählbar und tauschbar.

| Bereich | Verglichen wird |
|---|---|
| Kopfdaten | Status, Beschreibung, ECO-Grund, Freigabe |
| Druckparameter | jeder Wert, mit denselben Bezeichnungen wie im Datenblatt |
| Stückliste | neu, entfernt, Menge geändert, Revisionsfixierung geändert |
| Normteile | neu, entfernt, Menge geändert |
| Dateien | über den Namen ohne `_revN` zugeordnet; bei gleicher Grösse entscheidet eine Prüfsumme |

Eine bei ECO oder „Neue Revision“ kopierte Datei gilt so als unverändert.
„Nur Änderungen“ blendet Gleiches aus. „⇄ Mit anderem Item vergleichen“ im Menü ⋯ der
Titelzeile vergleicht weiterhin zwei **verschiedene** Items.

---

## Mindmap – Abhängigkeiten

„⌗ Mindmap“ im Menü ⋯ in der Titelzeile eines Items öffnet den
Abhängigkeitsgraphen:

```
Baugruppen, die es verwenden  ──►  [ Item ]  ──►  Teile, aus denen es besteht
          (Verwendung)                                (Stückliste)
```

- **Ziehen** verschiebt, **Mausrad** zoomt
- **Klick** stellt die Mindmap auf das angeklickte Teil um — so navigiert man durch die
  Struktur; **Doppelklick** öffnet das Item
- Tiefe für beide Richtungen getrennt einstellbar (0–6 Ebenen)
- Normteile erscheinen als Blätter, Mengen stehen an den Kanten
- Fest fixierte Positionen zeigen die Revision in Amber; der Graph klappt dann
  die Unterstückliste **dieser** Revision auf, nicht die der aktuellsten
- Verwendungen, die nur in älteren Revisionen stehen, werden gezählt und
  in der Fusszeile gemeldet

---

## Suche und Klassifizierung

Die Suche (`Ctrl+K` oder Klick ins Suchfeld oben) findet Items, deren Nummer, Name,
Beschreibung, Notizen oder Klassifizierung **alle** eingegebenen Wörter enthalten:
„Halter PETG“ findet einen Halter, der in der Beschreibung „PETG“ stehen hat.
Gross-/Kleinschreibung spielt keine Rolle, auch nicht bei Umlauten.
Eine exakt eingegebene Item-Nummer steht immer oben.

Die **Chips** über den Ergebnissen sind ein echter Filter:

- Klick auf eine Klassifizierung zeigt nur Items dieser Klassifizierung — auch ganz
  ohne Suchwort als Liste der Klasse. Zweiter Klick hebt den Filter auf.
- Die Zahl am Chip gilt für das aktuelle Suchwort; Chips ohne Treffer sind blass.
- **ohne** zeigt Items, denen noch keine Klassifizierung zugeordnet ist.
- Gestrichelte Chips sind Werte, die an Items stehen, aber nicht (mehr) in der Liste.

Unter **Einstellungen → Klassifizierungen** steht bei jeder Klassifizierung, wie viele Items sie
tragen. Umbenennen überträgt den neuen Namen beim Speichern auf alle Items und auf
die Standard-Klassifizierung. Beim Entfernen eines benutzten Eintrags fragt PLM, ob
die Items ihn behalten oder verlieren. Werte, die an Items stehen, aber in der Liste
fehlen, lassen sich mit „＋ übernehmen“ zurückholen. Schreibweisen wie „ kaufteil “
werden beim Speichern auf den Listeneintrag „Kaufteil“ gezogen.

---

## Angebot als Auftragsphase

Angebot, Auftrag und Produktionsauftrag waren drei Datensätze in drei Listen für
denselben Vorgang. Das Angebot ist jetzt die erste **Phase** eines Auftrags:

```
Angebot ──► Bestätigt ──► Geliefert ──► Fakturiert
   │
   └──► Abgelehnt          Entwurf ──► Bestätigt   (Auftrag ohne vorheriges Angebot)
```

- Ein neuer Vorgang startet wahlweise als **Angebot** oder als **Entwurf**
- In der Phase Angebot druckt der Beleg-Knopf das **Angebots-PDF**, sonst die Rechnung — oder
  das **Auftrags-PDF** mit Feld zum Bestätigen oder Ablehnen und Unterschrift für den Kunden
- „Angebot angenommen“ wechselt die Phase — **keine neue Nummer, kein neuer Datensatz,
  Positionen bleiben stehen**
- „Gültig bis“ erscheint nur in der Angebotsphase

**Migration:** Beim ersten Start wandern bestehende Angebote automatisch in die neue
Form. Sie behalten ihre ANG-Nummer, damit gedruckte Belege zuordenbar bleiben; die
ursprüngliche Nummer steht zusätzlich im Feld `origin_quote_number`. Angebote, die
bereits in einen Auftrag umgewandelt waren, werden übersprungen — ihr Auftrag existiert
ja schon. Die alte Angebotstabelle bleibt nur für diese Migration bestehen — eine
eigene Ansicht oder API dafür gibt es nicht mehr.

---

## Produktion im Auftrag

Ein Produktionsauftrag bleibt ein eigener Datensatz mit eigener Nummer — Lieferscheine
und Historie laufen unverändert weiter. Bearbeitet wird er aber im Auftrag:

| Wo | Was |
|---|---|
| Auftrag → Tab **Produktion** | Positionen, Rohmaterial, Druckparameter, Lieferschein, Status |
| Mehrere Produktionsaufträge | als Unterreiter im selben Tab (Teillieferungen bleiben möglich) |
| Navigation **Produktion** | zeigt standardmässig nur **eigenständige** Produktionsaufträge ohne Auftrag |

Der Auftrag gilt erst als geliefert, wenn alle seine Produktionsaufträge geliefert sind.
Produktionsaufträge mit Auftragsbezug tragen in der Produktionsliste die Auftragsnummer
und springen per Klick direkt in den Tab „Produktion“ des Auftrags.

---

## Materialabzug beim Abschliessen

Rohmaterial wird in **Spulen** geführt (`stock_qty`), der Verbrauch fällt in **Gramm**
an. Über `weight_g` (Gewicht einer vollen Spule) rechnet das System um:
1840 g bei einer 1000-g-Spule sind 1.84 Stk.

Wird ein Produktionsauftrag auf „Geliefert" gesetzt, erscheint eine Aufstellung der
Positionen mit zugewiesenem Rohmaterial. Das Gewicht pro Stück kommt in dieser
Reihenfolge:

1. Filamentgewicht, das an der Produktionsposition erfasst wurde
2. `filament_weight_total` aus den Druckparametern des verknüpften Items
3. hinterlegtes Teilgewicht

Mengen und Lot sind im Dialog korrigierbar; Lots werden nach FIFO vorgeschlagen.
Erst nach Bestätigung wird gebucht — „Nicht abbuchen" lässt alles unverändert.
Positionen ohne Gewicht oder ohne Spulengewicht werden getrennt aufgeführt und
bleiben unberührt. Pro Produktionsauftrag wird nur einmal abgebucht.

---

## Checkout / Check-in (CAD-Workflow mit Solid Edge)

### Solid Edge: Standardpfad setzen

**Tools → Options → File Locations**

| Dateityp | Pfad |
|----------|------|
| Parts (.par / .psm) | Checkout-Ordner |
| Assemblies (.asm) | gleicher Pfad |
| Drafts (.dft) | gleicher Pfad |

Checkout-Pfad: **Einstellungen → CAD & Checkout** — pro PC, steht in
`plm.config` als `checkout_dir=` (leer: `[Datenverzeichnis]/checkout`). Früher stand er in
der Datenbank; gibt es den Ordner auf dem PC, übernimmt PLM ihn beim Start einmalig.

### Workflow

```
1. Item → "⬇ Auschecken"
   → Dateien in <checkout-pfad>/<item-nummer>/ (kein Zeitstempel → Pfad bleibt konstant)

2. In Solid Edge bearbeiten

3. → "⬆ Einchecken" → nur geänderte Dateien werden übernommen, Ordner wird gelöscht.
   Ist das Teil inzwischen nicht mehr im Entwurf (freigegeben, in Review, veraltet,
   geliefert), fragt PLM vorher nach: als neue Revision hochladen oder verwerfen

4. Neue Dateien → PLM erkennt sie automatisch beim Öffnen der Checkout-Übersicht
```

### Normteile auschecken

Navigation → Normteile → **⬇ Auschecken** — kopiert alle Normteil-STEP-Dateien in `<checkout-pfad>/normteile/`. Ordnername ist immer gleich → einmalig in Solid Edge als Suchpfad konfigurieren.

---

## Pipsta Classic – Einrichtung (Windows, einmalig)

```
pip install pyusb
```

Zadig-Treiber installieren: [zadig.akeo.ie](https://zadig.akeo.ie) → Pipsta → WinUSB

| Fehlermeldung | Lösung |
|---|---|
| LED blinkt rot/grün | Netzteil verwenden |
| `Kein WinUSB-Gerät gefunden` | Zadig-Treiber neu installieren |
| `pyusb nicht installiert` | `pip install pyusb` |
| Zeichen `@B` am Anfang | Drucker aus- und einschalten |

---

## 3MF-Druckparameter

Beim Hinzufügen einer Produktionsposition kann eine `.3mf`-Datei hochgeladen werden.

| Slicer | Unterstützt |
|--------|-------------|
| PrusaSlicer 2.x (inkl. 2.9+) | ✓ |
| SuperSlicer | ✓ |
| OrcaSlicer | ✓ |
| BambuStudio | ✓ |

---

## Begriffe

Damit Oberfläche, Belege und das Handbuch dieselbe Sprache sprechen. Schreibweise
Schweizer Hochdeutsch (ss statt ß).

| Begriff | Bedeutung | Nicht verwenden |
|---|---|---|
| **Item** | Oberbegriff für Baugruppe, Bauteil und Dokument im PLM | Artikel, Teil (als Oberbegriff) |
| **Baugruppe** (ASM) | Item mit BOM | Assembly |
| **Part** (PRT) | einzelnes Teil; im Fliesstext auch „Bauteil“ | — |
| **Dokument** (DOC) | Item, das nicht gefertigt wird, z. B. Zeichnung | Dok |
| **Item-Nummer** | `0028-asm-001-prt-001` | Teilenummer, Artikelnummer |
| **Revision** | Stand eines Items, geschrieben `rev1`, `rev2` | Rev 1, Version |
| **BOM** / Stückliste | Positionen einer Baugruppenrevision — „BOM“ in Knöpfen und kurzen Beschriftungen, „Stückliste“ als Abschnitts- und Dokumentname | — |
| **Datei** | Datei an einer Revision (CAD, PDF, …) | Dataset |
| **Klassifizierung** | Einordnung eines Items, z. B. Eigenteil, Kaufteil | Klasse, Klassifikation |
| **Verwendung** | in welchen Baugruppen ein Item steckt | Where-Used |
| **Historie** | Protokoll aller Änderungen | Changelog |
| **Status** DFT / REV / REL / ECO / OBS | Entwurf / In Review / Freigegeben / Änderung / Veraltet | Obsolete |
| **fixiert** | fest auf eine Revision gesetzt (Stückliste, gelieferter Stand) | gepinnt |
| **Gelieferter Stand** | die beim Liefern fixierten Revisionen eines Produktionsauftrags | — |
| **Auftrag** | Vorgang mit Phasen Angebot → Bestätigt → Geliefert → Fakturiert | — |
| **Angebot** | erste Phase eines Auftrags (Status „Angebot“) | eigener Angebotsdatensatz |
| **Produktionsauftrag** | Fertigung mit Nummer `LS-…`, eigenständig oder im Auftrag (Tab „Produktion“) | Los, Fertigungslos, Lieferung |
| **Lieferschein** | Ausdruck eines Produktionsauftrags | Druckansicht, Produktionsblatt |
| **Lagerartikel** | Artikel im Lager | Artikel (allein), Item |
| **Lot-Nr.** | Charge eines Rohmaterials | LOT, Lotnummer |
| **Verkaufspreis** (VP) | Preis eines Items | Listenpreis |
| **Sicherung** | Kopie der Datenbank in `data/backups/` | Backup (in der Oberfläche) |
| **anlegen** | einen Datensatz neu erfassen | erstellen (für Datensätze) |
| **erstellen** | ein Dokument oder eine Sicherung erzeugen | generieren |

---

## Sprache der Oberfläche

Gewählt unter **Einstellungen → Darstellung** (steht auf dem Server, wie das Design). Ohne
Wahl richtet sich PLM nach der Sprache des Browsers; Installationen, die schon vor der
Übersetzung Daten hatten, bleiben auf Deutsch.

Der deutsche Text ist der Schlüssel: Im Code steht `_t('Speichern')`,
[`frontend/public/lang/en.js`](frontend/public/lang/en.js) ordnet ihm `'Save'` zu.
Platzhalter in geschweiften Klammern: `_t('… und {n} weitere', { n: 3 })`. Fehlt ein Eintrag,
erscheint der deutsche Text — so lässt sich Datei für Datei übersetzen. Statischer Text in
`index.html` (Text, `title`, `placeholder`) wird beim Laden einmal übersetzt, ohne
zusätzliche Attribute; `data-no-i18n` nimmt ein Element aus. Einheiten stehen als sprachneutraler Code in der
Datenbank (`pcs`, `set`, `flat`; physikalische wie `g`, `m`, `h` unverändert). Der Server macht
aus Eingaben wie „Stk“ oder „Stück“ `pcs`, `_unit()` zeigt den Code in der Sprache der Oberfläche. `npm test` prüft, dass jedes
`_t('…')` einen Eintrag hat. Englische Begriffe: Glossar im englischen README (Terminology).

Übersetzt sind die ganze Oberfläche, der Startbildschirm, alle Belege, die Fehlermeldungen
des Servers und die Aktionen der Historie. Der Server schreibt seine Meldungen deutsch und
übersetzt sie in die Sprache, die der Browser mitschickt (`X-PLM-Lang`) — mit derselben
`lang/en.js`; `npm test` verlangt für jede feste Servermeldung einen englischen Eintrag.
Die Historie steht weiterhin deutsch in der Datenbank; die Aktion wird bei der Anzeige
übersetzt, die Details bleiben, wie sie aufgezeichnet wurden.

**Neue Installationen:** Beim ersten Öffnen einer leeren Installation merkt sich PLM die
Sprache des Browsers. Mit Englisch beginnt sie auch mit englischen Vorgaben:
Zahlungsbedingungen, Fusszeilen von Rechnung und Angebot, Klassifizierungen (In-house part,
Purchased part, …) und Nummernpräfixe (ORD, PRD, CUS, PO, SUP). Bestehende Installationen
behalten Deutsch und ihre eigenen Texte. Das Präfix der Lieferanten steht neu in der
Einstellung `prefix_supplier` (Vorgabe LF).

**Sprache der Belege:** Gedruckte Belege (Rechnung, Angebot, Lieferschein, Bestellung,
Datenblatt, Stückliste, Prüfprotokoll, Etiketten, Belege des Thermodruckers) haben eine eigene
Sprache unter **Einstellungen → Belege & Preise**, unabhängig von der Oberfläche. Installationen, die schon
Daten hatten, bleiben auf Deutsch. Im Code übersetzt `_d('…')` in die Sprache der Belege,
`_k('…')` markiert nur einen Schlüssel für Tabellen, die Oberfläche und Belege teilen (wie
`N_()` bei gettext). Fusszeilen und Zahlungsbedingungen stehen so auf den Belegen, wie sie in
den Einstellungen eingetragen sind.

Hat dasselbe deutsche Wort zwei Bedeutungen, trennt ein Kontext die Übersetzungen:
`_t('@lock:Übernehmen')` zeigt auf Deutsch „Übernehmen“, auf Englisch den Eintrag mit `@lock:`.

---

## Dateistruktur

```
PLM/
├── backend/
│   ├── server.js          ← Start und Reihenfolge der Anfragen (Express)
│   ├── src/               ← REST-API (Express + sql.js/SQLite), ein Modul je Bereich
│   │   ├── konfig.js, datenbank.js, schema.js, sperre.js …  ← Grundlagen
│   │   └── projekte.js, teile.js, auftraege.js …            ← Routen der Bereiche
│   ├── package.json
│   ├── print_receipt.py   ← Pipsta-Druckskript (Python, ESC/POS)
│   ├── test/              ← automatische Tests (npm test)
│   └── data/              ← automatisch angelegt (nicht ins Git)
│       ├── plm.db         ← SQLite-Datenbank
│       ├── files/         ← hochgeladene Dateien (UUID-Namen)
│       ├── backups/       ← Sicherungen der Datenbank (siehe Datensicherung)
│       ├── papierkorb/    ← gelöschte Dateien, 30 Tage aufbewahrt
│       └── plm.lock       ← welches PLM die Daten gerade hat (solange es läuft)
├── frontend/
│   └── public/
│       ├── index.html     ← HTML-Grundstruktur
│       ├── launcher.html  ← Startseite: öffnet PLM, zeigt Version und Updates
│       ├── lang/en.js     ← englische Übersetzung (deutscher Text → Englisch)
│       ├── js/            ← Single-Page-App, aufgeteilt nach Domänen
│       │   ├── 00-i18n.js    ← Sprache der Oberfläche: _t(), Sprachwahl
│       │   ├── 01-core.js …  13-normteile-einkauf.js
│       │   ├── 14-qr.js      ← QR-Encoder (eigenständig, keine externe Bibliothek)
│       │   ├── 15-mindmap.js ← Abhängigkeitsgraph (SVG, Pan/Zoom)
│       │   ├── 16-benutzer.js …  20-zeiterfassung.js ← Benutzer, Änderungsanträge, Rückverfolgung, Rückmeldungen, Stoppuhr
│       │   └── (Ladereihenfolge in index.html, gemeinsamer globaler Scope)
│       └── styles.css     ← Design-System (Dark Theme, kontraststarke Palette)
├── plm.config             ← Konfiguration dieses PCs: data_dir, checkout_dir, port, cad_path, prusaslicer, bambustudio, crealityprint (wird auto-erstellt)
├── pipsta-tool/           ← eigenständiger Freitext-Drucker für den Pipsta (python pipsta_server.py)
├── docs/
│   ├── images/            ← Screenshots fürs README (en, de)
│   └── make-screenshots.js ← erzeugt sie neu aus Demo-Daten
├── HANDBUCH.md            ← Handbuch für die Bedienung (Deutsch)
├── START-PLM.bat          ← Starter für Windows (STOP-PLM.bat beendet)
├── start-plm.sh           ← Starter für Linux / macOS
├── VERKNUEPFUNG-ERSTELLEN.bat ← legt die Desktop-Verknüpfung mit Logo an (Windows)
├── PLM-ERP.ico            ← Logo als Windows-Symbol für die Verknüpfung
├── README.md              ← Englisch
└── README.de.md           ← diese Datei
```

---

## Sicherheit

PLM hat keine Anmeldung: Wer die Oberfläche erreicht, darf alles. Der Server lauscht auf
Port 3000 (oder dem gemerkten Ausweich-Port) aller Netzwerkschnittstellen. Ob andere
Geräte herankommen, entscheidet die Firewall des PCs.

- Anfragen fremder Webseiten (fremder Origin oder Host) werden abgewiesen, es gibt keine CORS-Freigabe.
- CAD, Slicer und „Ordner öffnen“ starten ohne Shell und nur für Anfragen vom PC selbst.
  Programmpfade stehen in `plm.config`, nicht in der Oberfläche.
- Check-in und Import arbeiten nur im Checkout-Verzeichnis, und dieses lässt sich nur am PC ändern
  (es steht in `plm.config`). Übernehmen der Datensperre geht ebenfalls nur am PC selbst.
- Paketlücken prüfen: `cd backend && npm audit --omit=dev`

Die Benutzer (Einstellungen → Benutzer) dienen der Nachvollziehbarkeit, nicht als Schutz:
gewählt wird ohne Passwort; jede Person kann ihre Kachel mit einer PIN oder einem Passwort schützen
(nur als scrypt-Hash gespeichert, Sperre nach 5 Fehlversuchen; Admins können sie nur zurücksetzen). Stundensätze,
Kosten und die Auswertung **⏱ Zeiten** liefert der Server nur an Admins aus. Gelöschte Items,
Projekte und Aufträge nehmen ihre Zeiten nicht mit: Die Einträge bleiben, mit Nummer und Name von
damals. Bedienung siehe
[HANDBUCH.md](HANDBUCH.md), Kapitel Einstellungen → Benutzer.

---

## Update einspielen

Am einfachsten in PLM selbst: Klick auf die Version unten in der Navigation (blauer Punkt)
→ **Jetzt installieren**. PLM holt den neuen Stand (`git merge --ff-only` bzw. die ZIP von
GitHub), führt bei geänderten Paketen `npm install` aus und startet neu; die Seite lädt
sich danach selbst neu. Das geht nur am PC, auf dem PLM läuft, und im Git-Checkout nur ohne
eigene, nicht committete Änderungen. Schlägt etwas fehl, läuft die bisherige Version weiter.
Gestartet über `START-PLM.bat` oder `start-plm.sh`, startet das Skript PLM neu (Exit-Code 75);
sonst startet PLM sich selbst und löst den alten Prozess ab.

Von Hand:

```bash
git pull
cd backend && npm install     # nur nötig wenn Pakete dazugekommen sind
node server.js
```

Datenbank und `plm.config` liegen ausserhalb des Repositories und stehen in der
`.gitignore` — ein Pull fasst sie nicht an.

Welche Version läuft, steht unten in der Navigation unter den Einstellungen und auf dem Startbildschirm:
`2.0.282` = Major.Minor aus `backend/package.json`, dahinter die Anzahl Commits.
Der Punkt an der Version: blau = Update verfügbar, grün = aktuell, grau = Stand unbekannt
(offline oder GitHub nicht erreichbar — der Grund steht im Tooltip). „geändert“ (Startbildschirm, Dashboard, Tooltip der Version) heisst,
PLM wurde mit Änderungen gestartet, die noch nicht committet sind — dann geht „Jetzt installieren“ nicht.

**Kopie aus dem ZIP-Download (ohne Git):** GitHub trägt beim Download Commit und Datum in
`backend/version.json` ein (`export-subst` in `.gitattributes`). Damit fragt PLM bei GitHub nach,
ob es Neueres gibt, und holt von dort auch die Versionsnummer — ohne Internet steht statt der
Nummer der Commit da. Aktualisieren: „Jetzt installieren“ wie oben — oder von Hand PLM beenden, neue ZIP
herunterladen, ihren Inhalt über den PLM-Ordner kopieren und neu starten. Daten und `plm.config` bleiben dabei erhalten.

Beim Start prüft PLM, ob auf dem Git-Remote neuere Commits liegen (`git fetch` im
Hintergrund, ab dem laufenden Commit). Gibt es welche, zeigt der Startbildschirm eine
Zeile „Update“ mit der neuen Versionsnummer, und an der Version in der Navigation steht ein
blauer Punkt (Klick zeigt die neuen Commits und „Jetzt installieren“). Installiert wird
nur auf Klick — PLM läuft mit
dem bisherigen Stand ganz normal weiter; im Betrieb prüft die Oberfläche alle 30 Minuten
nach. Die Prüfung fragt nie nach Passwort oder Passphrase: bei SSH-Remotes braucht es
einen Schlüssel ohne Passphrase oder einen laufenden SSH-Agent. Ist das Remote nicht
erreichbar, zählt der Stand vom letzten Abruf; ohne Git oder ohne Upstream-Branch bleibt es still.

Schemaänderungen laufen beim Serverstart automatisch: `initDb()` legt **zuerst**
eine Tageskopie unter `data/backups/` an, `applySchema()` ergänzt dann fehlende Tabellen
und Spalten und schreibt die Datei zurück. Der Vorgang ist idempotent, ein zweiter
Start ändert nichts mehr. Dasselbe läuft nach dem Wiederherstellen einer Sicherung,
damit auch ein älterer Stand das aktuelle Schema bekommt.

Neue Einstellungen (Freigabe-Workflow, Standard-Klassifizierung) starten auf den
bisherigen Werten — es ändert sich nichts, bis du sie umstellst.

Nach einem Update, das die Farbpalette betrifft, einmal
**Einstellungen → Klassifizierungen → Standardfarben** drücken: die Farben der
Klassifizierungen liegen in der Datenbank und ziehen sonst nicht mit. Namen und
Reihenfolge bleiben dabei erhalten.

---

## Datensicherung

Alles unter **Einstellungen → Sicherung & Export**, im laufenden Betrieb — ein
Neustart ist nicht nötig. Die Sicherungen liegen in `backups/` im Datenverzeichnis
(`backend/data/`, ausser `data_dir` in `plm.config` sagt etwas anderes); die
Einstellungen zeigen den vollen Pfad unter der Liste. Mit „⬇ Herunterladen“ bei einer
Sicherung holst du die Datei direkt über den Browser, ohne den Ordner zu suchen.

| Art | Name in `data/backups/` | Aufbewahrung |
|---|---|---|
| täglich, beim Serverstart und stündlich geprüft, solange PLM läuft | `plm-JJJJ-MM-TT.db` | jeden Tag der letzten 7 Tage, danach die erste jedes Monats für 6 Monate; die erste jedes Jahres, bis du sie löschst |
| „💾 Jetzt sichern“ | `plm-JJJJ-MM-TT_HHMMSS-manuell.db` | bis du sie löschst |
| vor jedem Wiederherstellen | `plm-JJJJ-MM-TT_HHMMSS-vor-wiederherstellung.db` | bis du sie löschst |
| anderes PLM hat übernommen oder `plm.db` von aussen geändert, bevor alles gespeichert war | `plm-JJJJ-MM-TT_HHMMSS-nicht-gespeichert.db` | bis du sie löschst |

**Wiederherstellen:**

1. In der Liste bei der gewünschten Sicherung „Wiederherstellen“ klicken. Der Dialog
   zeigt die Kennzahlen jetzt gegen die Sicherung (Projekte, Items, Aufträge, …).
2. PLM sichert zuerst den jetzigen Stand („vor Wiederherstellung“) — du kannst also zurück.
3. Die Datenbank wird getauscht und auf das aktuelle Schema gebracht.
4. Gelöschte Dateien, auf die die Sicherung noch verweist, holt PLM aus dem
   **Papierkorb** zurück. Fehlt eine Datei trotzdem, nennt der Abschlussdialog sie.

Über **„⬆ Aus Datei wiederherstellen…“** geht dasselbe mit einer `.db`-Sicherung oder
einem **Gesamtexport** (`.zip` mit `plm.db` und `files/`). Beim ZIP werden fehlende
Dateien gleich mit eingespielt; vorhandene Dateien bleiben unberührt.

**Papierkorb:** Gelöschte Dateien (Datei an einer Revision, Projektdokument,
Normteil-Datei, gelöschtes Item) landen in `data/papierkorb/` und werden nach 30 Tagen
beim Serverstart endgültig entfernt.

**Export:** **Einstellungen → Sicherung & Export → Gesamtexport** lädt `plm.db` + `files/` als ZIP;
„Export mit Klarnamen“ legt die Dateien nach Projekt/Item/Revision ab (zum Lesen,
nicht zum Wiederherstellen der Dateien).

---

## Tests

```bash
cd backend
npm test
```

Die wichtigsten Testdateien:

| Datei | Inhalt |
|---|---|
| `test/sperre.test.js` | geteiltes Datenverzeichnis: Warten und Übernehmen, Änderung von aussen, verwaiste Sperren, Checkout-Verzeichnis pro PC, Sperre beim Verschieben, fehlender Datenordner, Checkout-Vermerke, Datenstand |
| `test/smoke.test.js` | Aufträge, Preis-Sync Auftrag ↔ Produktion, Lagerbuchungen, Backups |
| `test/workflow.test.js` | Projektfarben, Klassifizierungs-Ableitung, 3MF-Druckparameter, Revisionsfixierung, einfacher Workflow, Normteil-Einkauf, Materialabzug, Angebotsphase, Kundenlöschung, Projekt ↔ Kunde ↔ Auftrag, Konstruktionspositionen samt Soll/Ist und Planung, Zeit am Projekt |
| `test/revisionen.test.js` | gelieferter Stand (Fixieren, Sperre, Lösen, Korrektur, Check-in), Revisionsvergleich, ECO-Übernahme, Suche mit Klassifizierung, Umbenennen von Klassifizierungen |
| `test/backup.test.js` | Sicherung anlegen, wiederherstellen (Liste, `.db`, ZIP), Papierkorb, Schema-Update älterer Sicherungen |
| `test/i18n.test.js` | Übersetzung: jeder `_t('…')`-Text hat einen englischen Eintrag, keine verwaisten Einträge, Platzhalter stimmen, Sprache für neue und bestehende Installationen |
| `test/frontend.test.js` | QR-Encoder (gegen die ISO-Referenzwerte), URL-Absicherung, Datenblatt, Stücklisten-Revisionsanzeige, Mindmap-Layout, Workflow-Umschaltung, Revisionskennzeichen in der Produktion, Revisionsvergleich |

Die Server-Tests starten jeweils einen eigenen Server (eigener Port) mit einer leeren
Wegwerf-Datenbank; `frontend.test.js` prüft reine Funktionen des Frontends ohne Server
und ohne Browser.

---

## Unterstützen

Das Projekt entsteht in der Freizeit und ist kostenlos nutzbar. Wenn es dir Arbeit abnimmt, freue ich mich über einen Kaffee:

[![ko-fi](https://img.shields.io/badge/Ko--fi-Kaffee%20spendieren-FF5E5B?logo=ko-fi&logoColor=white)](https://ko-fi.com/schnarchler)

---

## Lizenz

[MIT](LICENSE) — © 2026 Schnarchler

Nutzung, Änderung und Weitergabe sind frei, auch kommerziell. Der Copyright-Hinweis muss erhalten
bleiben. Die Software wird ohne jede Gewährleistung bereitgestellt.
