# PLM & ERP — Handbuch

> Nur das Wichtigste auf einer Seite: **[Schnellstart](SCHNELLSTART.md)**

Dieses Handbuch erklärt die Bedienung von PLM & ERP. **Kapitel 3 „Erste Schritte“** führt einmal
durch den ganzen Ablauf, vom ersten Projekt bis zur Rechnung. Die übrigen Kapitel beschreiben die
einzelnen Bereiche zum Nachschlagen. Was sich nicht findet, steht meist unter
**[24. Häufige Fragen](#24-häufige-fragen)** oder in den **[Begriffen](#25-begriffe)**.

Knöpfe und Felder sind **fett** geschrieben, so wie sie in der Oberfläche heissen.
`A → B` bedeutet: zuerst A anklicken, dann B.

---

## Inhaltsverzeichnis

1. [Überblick](#1-überblick)
2. [Programmstart](#2-programmstart)
3. [Erste Schritte](#3-erste-schritte)
4. [Oberfläche](#4-oberfläche)
5. [Dashboard](#5-dashboard)
6. [PLM — Projekte & Items](#6-plm--projekte--items)
7. [Normteile](#7-normteile)
8. [Freigabe-Workflow](#8-freigabe-workflow)
9. [Checkout / Check-in](#9-checkout--check-in)
10. [Angebote & Kostenkalkulation](#10-angebote--kostenkalkulation)
11. [Aufträge](#11-aufträge)
12. [Produktion](#12-produktion)
13. [Rohmaterial](#13-rohmaterial)
14. [Kunden](#14-kunden)
15. [Lager](#15-lager)
16. [Einkauf / Bestellwesen](#16-einkauf--bestellwesen)
17. [Kalkulation](#17-kalkulation)
18. [Suche](#18-suche)
19. [Historie & Verlauf](#19-historie--verlauf)
20. [Einstellungen](#20-einstellungen)
21. [Datensicherung](#21-datensicherung)
22. [Update einspielen](#22-update-einspielen)
23. [Tastaturkürzel](#23-tastaturkürzel)
24. [Häufige Fragen](#24-häufige-fragen)
25. [Begriffe](#25-begriffe)
26. [Nummernkreise](#26-nummernkreise)

---

## 1. Überblick

PLM & ERP ist ein lokales System zur Verwaltung von Konstruktionsprojekten und Geschäftsvorgängen. Es läuft vollständig im eigenen Netzwerk — ohne Internet oder Cloud-Abhängigkeit.

**PLM** verwaltet: Projekte und Items (Baugruppen, Parts, Dokumente), Revisionen, Stücklisten, Dateien, Zeiten, Normteile, Varianten, Änderungsanträge.

**ERP** verwaltet: Kunden, Angebote mit Kalkulation, Aufträge, Produktion, Lager, Rohmaterial, Einkauf/Bestellwesen.

### So hängt alles zusammen

```
PLM                                   ERP
───                                   ───
Projekt                               Kunde
 └─ Item (Part / Baugruppe)            └─ Auftrag
     └─ Revision (rev1, rev2 …)            Phase Angebot ──► Bestätigt ──► Geliefert ──► Fakturiert
         ├─ Dateien (CAD, PDF …)               │
         ├─ Stückliste                         └─ Produktionsauftrag (LS-…)
         └─ Freigabe (DFT → REL)                   ├─ verbraucht Rohmaterial (Lot)
                                                   └─ hält fest, welche Revision geliefert wurde
```

Ein Item wird im PLM konstruiert und freigegeben. Im ERP wird es in Angebote und Aufträge
übernommen, in der Produktion gefertigt und geliefert. PLM merkt sich dabei, welcher Kunde
welche Revision bekommen hat.

Projekt, Kunde und Auftrag lassen sich direkt verknüpfen. Ein Projekt gehört zu einem Kunden,
ein Auftrag zu einem Projekt. So hängt ein Konstruktionsauftrag schon an seinem Projekt, bevor
es Teile gibt (siehe 6.1 und 11).

---

## 2. Programmstart

**Windows:** Doppelklick auf `START-PLM.bat`.

**Linux:**
```bash
cd PLM && bash start-plm.sh
```

**Desktop-Icon:** Unter Windows einmal `VERKNUEPFUNG-ERSTELLEN.bat` ausführen — danach liegt auf dem Desktop die Verknüpfung **PLM & ERP** mit dem Logo. Nach dem Verschieben des PLM-Ordners nochmals ausführen. Unter Linux: Doppelklick auf `PLM-ERP`.

Beim ersten Start installiert PLM die nötigen Pakete selbst; das dauert einmalig etwas länger.
Fragt Windows „Der Herausgeber konnte nicht verifiziert werden“, siehe [24. Häufige Fragen](#24-häufige-fragen).

**Schon gestartet?** PLM läuft nie doppelt: Ein zweiter Start öffnet das laufende PLM im Browser
und beendet sich gleich wieder — auch wenn das erste noch am Laden ist oder gerade beschäftigt
(z. B. mit einer STEP-Vorschau). Ein älteres PLM mit denselben Daten, etwa nach einem Update,
wird beendet und abgelöst.

**Nur ein Tab:** PLM ist im Browser nur in einem Tab aktiv. Öffnet es sich in einem neuen Tab
(zweiter Start, Strg+Klick, Adresse eingetippt), schliesst sich der bisherige. Ist dort gerade ein
Dialog offen — oder hat der Browser den Tab nicht von PLM aus geöffnet —, bleibt er stehen und
zeigt **PLM ist in einem anderen Tab offen**; **Hier weiterarbeiten** macht ihn wieder zum aktiven.
Das gilt je Browser: Von einem anderen PC aus geöffnet, stört sich nichts.

### Startbildschirm

Nach dem Start öffnet sich im Browser der Startbildschirm mit **Server läuft**, der Version
und dem Datenordner. **PLM & ERP öffnen** (oder **Enter**) öffnet die Anwendung. Steht dort
eine Zeile **Update**, gibt es eine neuere Version (siehe 22).

### Von anderen PCs zugreifen

PLM läuft auf einem PC und ist im ganzen lokalen Netz erreichbar. Auf einem anderen PC im
Browser eingeben:

```
http://<Name-oder-IP-des-PLM-PCs>:3000
```

`3000` ist der Standard. War der Port beim Start belegt, nimmt PLM den nächsten freien und merkt
ihn sich — die Adresse steht dann in der Adresszeile des Browsers auf dem PLM-PC.

> Einige Dinge gehen nur am PLM-PC selbst: Checkout-Verzeichnis ändern, Update installieren,
> CAD-Programm und Slicer starten. Die Dateien eines Checkouts liegen ebenfalls dort.

**Server beenden:** Oben rechts **■ Beenden**, dann mit **Enter** bestätigen. Bei aktiven Checkouts wird gefragt ob zuerst eingecheckt werden soll (Enter wählt dann **Einchecken & Beenden**). Ist die letzte Kopie auf die externe Festplatte länger her, erinnert der Dialog daran (siehe 21). Danach ist PLM für alle im Netz geschlossen.

### Daten auf einem Netzlaufwerk (mehrere PCs)

Statt von anderen PCs per Browser zuzugreifen, können die Daten auch auf einem Netzlaufwerk
liegen (NAS, Freigabe, unterwegs über VPN) und PLM auf jedem PC selbst laufen. Dann checkt
jeder PC in seinen eigenen, lokalen Ordner aus — das CAD arbeitet mit lokalen Dateien.

1. Auf jedem PC in `plm.config` den Datenordner eintragen, so wie er auf diesem PC heisst,
   z. B. `data_dir=Z:\PLM-Daten` oder `data_dir=/mnt/nas/plm-daten`.
2. Auf jedem PC einmal das **Checkout-Verzeichnis** setzen (siehe 9). Es gilt nur für diesen PC.

Mit den Daten arbeitet immer nur **ein** PLM zur Zeit — jedes hält die Datenbank im Speicher und
schreibt sie als Ganzes zurück, ein zweites würde Änderungen überschreiben. Welches PLM die Daten
gerade hat, steht in `plm.lock` im Datenordner:

- **Start, während PLM auf einem anderen PC noch läuft:** Im Browser erscheint **Die Daten sind in
  Benutzung** mit dem Namen des PCs. **Übernehmen**, wenn dort niemand mehr arbeitet — oder
  **PLM hier beenden**.
- **Am anderen PC** erscheint bei der nächsten Aktion **PLM arbeitet jetzt woanders**; dort wird
  nichts mehr gespeichert. **Hier weiterarbeiten** lädt den aktuellen Stand und holt die Daten
  zurück — PLM muss dafür nicht neu gestartet werden.
- **PC ausgeschaltet oder im Ruhezustand, ohne PLM zu beenden:** Nach 10 Minuten ohne Lebenszeichen
  gilt die Sperre als verwaist; ein Start auf einem anderen PC übernimmt dann ohne Rückfrage.
- **Ausgecheckte Dateien** liegen auf dem PC, auf dem ausgecheckt wurde. Vor dem Wechsel einchecken,
  sonst arbeitet der andere PC mit dem alten Stand. Damit das nicht vergessen geht, sehen alle PCs,
  was wo ausgecheckt ist (siehe 9); der Dialog beim Übernehmen nennt es ebenfalls.

Ändert etwas `plm.db` an PLM vorbei (z. B. ein Sync-Programm), überschreibt PLM die Datei nicht:
Es meldet **Daten von aussen geändert** und speichert nichts mehr. Was noch nicht gespeichert war,
liegt als Sicherung „nicht gespeichert“ vor (siehe 21).

**Netzlaufwerk nicht verbunden:** Fehlt der eingetragene Datenordner oder liegt darin keine
Datenbank, legt PLM nicht still eine neue, leere an. Im Browser erscheint **Datenordner nicht
gefunden** (bzw. **Keine Datenbank im Datenordner**): Laufwerk verbinden (NAS, VPN) und **Erneut
versuchen**. **Neue Datenbank anlegen** nur, wenn wirklich neu begonnen werden soll. Ein leerer
Ordner gilt als neu eingerichtet — dort legt PLM die Datenbank wie gewohnt selbst an.

**Unterschiedliche PLM-Versionen:** Jeder PC aktualisiert PLM für sich (siehe 22). Die Datenbank
merkt sich, mit welchem Stand sie zuletzt geöffnet wurde. Startet ein älterer, erscheint **Daten
von einem neueren PLM**: zuerst **Aktualisieren…**, nur im Notfall **Trotzdem öffnen** — ein
älterer Stand kennt die Umstellungen des neueren nicht.

> **Netzlaufwerk statt Sync-Ordner.** Proton Drive, OneDrive & Co. gleichen mit Verzögerung ab —
> die Sperre kommt dann womöglich zu spät an. Wer trotzdem einen Sync-Ordner nutzt: PLM am alten
> PC beenden und mit dem Start am anderen warten, bis alles abgeglichen ist.

---

## 3. Erste Schritte

Dieses Kapitel führt einmal durch den ganzen Ablauf. Wer es durcharbeitet, kennt die wichtigsten
Funktionen. Details stehen jeweils im verlinkten Kapitel.

### 3.1 Einmalig einrichten

1. **Firma eintragen:** Einstellungen → **Firma** → Name, Adresse, UID, Bankverbindung, optional
   **Logo hochladen…** → **Speichern**. Diese Angaben stehen auf Angeboten, Rechnungen,
   Lieferscheinen und Bestellungen.
2. **Belege & Preise:** Einstellungen → **Belege & Preise** → Stundenansatz (CHF/h), MwSt.,
   Zahlungsbedingungen, Angebotsgültigkeit.
3. **3D-Druck** (falls genutzt): Einstellungen → **3D-Druck** → **+ Drucker hinzufügen**
   (mit CHF/h), **+ Düse hinzufügen**.
4. **Benutzer:** Einstellungen → **Benutzer** → eigenen Namen eintragen. Arbeiten mehrere Personen
   mit PLM, jede Person anlegen und eine Rolle geben (siehe 20, Benutzer).
5. **Checkout-Verzeichnis** (falls mit CAD gearbeitet wird): Einstellungen → **CAD & Checkout** →
   **Pfad speichern** (siehe 9). Gilt nur für diesen PC.
6. **Freigabe-Workflow wählen:** Einstellungen → **Freigabe** → **Mit Freigabe** (Standard) oder
   **Ohne Freigabe** (siehe 8).

### 3.2 Erstes Projekt und erstes Part

1. Navigation → **Projekte** → **+ Projekt**
2. **Bezeichnung** eingeben, optional Kunde, Farbe und Beschreibung → speichern.
   Das Projekt bekommt automatisch eine Nummer, z. B. `0001`.
3. Projekt anklicken → **+ Neu** → **+ Part**
4. **Bezeichnung** eingeben (Pflicht), optional Beschreibung, Quelle / Download-Link und
   Verkaufspreis → speichern.
5. Das Part öffnet sich rechts. Es hat die Nummer `0001-prt-001`, die erste Revision **rev1** im
   Status **DFT** (Entwurf) und einen **Kurzcode** (z. B. `XHJ`).

### 3.3 Dateien und Gewicht

1. Im Part → Tab **Revisionen** → **+ Datei**
2. Dateien ins Feld ziehen oder auswählen (mehrere gleichzeitig möglich). PLM benennt sie
   einheitlich um, z. B. `0001-prt-001_rev1.stl` (eine zweite STL derselben Revision `…_rev1_2.stl`), und erkennt den Dateityp selbst
   (STL/3MF/STEP → CAD, `.gcode` → GCODE, PDF, Bild …).
   **Bilder** (JPG, PNG, WebP): Beim Hochladen fragt PLM **Originalgrösse** oder **Komprimieren** und
   zeigt, wie gross die Bilder komprimiert wären. Komprimieren verkleinert auf höchstens 2500 px an
   der längsten Kante und speichert als JPG (Bilder mit Transparenz als PNG). Ein Handyfoto wird so
   meist 80–90 % kleiner; Kamera- und Ortsangaben im Foto fallen weg. Die letzte Wahl ist beim
   nächsten Mal vorgewählt (Enter). Dieselbe Frage kommt bei Projektdokumenten, Normteil-Dateien,
   Belegen im Einkauf und beim Wareneingang.
3. Eine hochgeladene **3MF** liefert automatisch die Druckparameter (Schichthöhe, Füllung,
   Temperaturen …). Beim Hochladen füllt sie nur leere Felder; wird eine geänderte 3MF
   **eingecheckt**, gelten ihre Werte und ersetzen die bisherigen. Wurde beim Hochladen etwas
   nicht sauber gelesen: im **Datenblatt** neben **Druckparameter** auf **↻ Aus 3MF neu einlesen** —
   die Werte der neusten 3MF der Revision ersetzen dann die eingetragenen; was nicht in der Datei
   steht (z. B. Notizen), bleibt. Nur im Entwurf.
4. **Gewicht** in Gramm eintragen: Tab **Datenblatt** → **Gewicht & Masse** → **✏** neben Gewicht. Es wird für die Preiskalkulation gebraucht.
   Gewicht und Preis gelten für die gewählte Revision (siehe 6.9).

### 3.4 Freigeben

1. Im Tab **Revisionen** unten im Bereich **Freigabe-Workflow** → **✓ Freigeben**
2. Ist der Knopf gesperrt, steht darüber „Für die Freigabe fehlt noch: …“ — z. B. eine Datei
   oder das Gewicht. Das ergänzen, dann freigeben.
3. Die Revision ist jetzt **REL** (freigegeben) und gesperrt. Änderungen gehen ab hier über
   **⚡ ECO starten** in eine neue Revision (siehe 8).

### 3.5 Kunde und Angebot

1. Navigation → **Kunden** → **+ Kunde** → Name / Firma, Adresse → speichern
2. Navigation → **Aufträge** → **+ Auftrag** (oder beim Kunden **⋯ → + Angebot**)
3. Bezeichnung und Kunde eingeben, Status **Angebot** → speichern
4. **+ Position** → **PLM-Item verknüpfen** (Item-Nummer oder Name suchen), Menge eingeben.
   Mit Rohmaterial, Arbeitszeit und Druckzeit rechnet PLM einen Preis vor →
   **Als Preis übernehmen** (siehe 10).
5. **PDF** oben rechts → im Browser drucken oder als PDF speichern und dem Kunden senden.

### 3.6 Auftrag, Produktion, Lieferung, Rechnung

1. Kunde sagt zu → im Auftrag **✓ Angebot angenommen**. Nummer und Positionen bleiben, die Phase
   wechselt auf **Bestätigt**.
2. **🔧 Produktionsauftrag anlegen** → der Produktionsauftrag (`LS-…`) erscheint im Tab
   **Produktion** des Auftrags. Dort Rohmaterial und Drucker je Position eintragen.
3. Gefertigt → Status des Produktionsauftrags auf **Geliefert**. PLM schlägt vor, das verbrauchte
   Rohmaterial abzubuchen (**Abbuchen** oder **Nicht abbuchen**) und hält die gelieferte
   Revision fest. **Lieferschein** oben rechts im Produktionsauftrag druckt den Lieferschein.
4. Sind alle Produktionsaufträge geliefert, steht der Auftrag auf **Geliefert**.
5. **PDF** oben rechts (nach dem Liefern ist das die Rechnung, sonst **⋯ → 📄 Rechnung PDF**) → danach fragt PLM, ob der Auftrag **als fakturiert markiert** werden soll.

Ohne Angebot (Auftrag als **Entwurf** angelegt): **PDF** (der Auftrag zum Bestätigen) an den Kunden senden. Er kreuzt
**bestätigt** oder **abgelehnt** an und schickt es zurück → **✓ Auftrag bestätigen** bzw.
**Abgelehnt**.

Damit ist der Ablauf einmal komplett durchlaufen.

---

## 4. Oberfläche

```
┌──────────────────────────────────────────────────────────────────┐
│  Logo  │  Suchfeld (Ctrl+K)    │ ⏱ │ ? │ 💬 │ Name │ ⬆ │ ☰ │ ■ │  ← Topbar
├────────┼─────────────────────────────────────────────────────────┤
│        │  Listenbereich                       │ Detail            │
│  Nav   │  (links)                             │ (rechts)          │
└────────┴─────────────────────────────────────────────────────────┘
```

- **Navigation links:** Klick wechselt den Bereich. Die Zahlen neben den Einträgen zeigen die Anzahl.
- **Listenbereich:** Alle Einträge des aktiven Bereichs. Manche Bereiche haben oben Tabs:
  **Historie** (PLM / ERP), **Lager** (Artikel / Rohmaterial), **Aufträge** (Aufträge / Konstruktion / Kalkulation)
- **Detailbereich:** Tabs mit Informationen des gewählten Eintrags — mit **Escape** schliessen
- **Zuletzt geöffnet:** Zuletzt geöffnete Items und Belege unten in der Navigation. Ein Klick auf
  die Überschrift klappt die Liste ein oder aus.
- **Version:** ganz unten in der Navigation; ein blauer Punkt heisst „Update verfügbar“ (siehe 22)

**Topbar rechts:**

| Knopf | Funktion |
|---|---|
| **⏱** | Zeit erfassen oder Stoppuhr starten; läuft sie, steht hier die Zeit (siehe 6.14) |
| **?** | Hilfe: dieses Handbuch, beim Kapitel zur gerade offenen Ansicht (auch mit **F1**) |
| 💬 | Fehler melden oder Idee einreichen (ab zwei Personen, siehe 20) |
| Name | Wer gerade arbeitet; Klick wechselt die Person (ab zwei Personen) |
| **⬆ Checkouts** | Übersicht aller ausgecheckten Items (siehe 9) — nur sichtbar, solange etwas ausgecheckt ist |
| **☰** | Weitere Aktionen: **🖥 CAD starten** (wenn eingerichtet, siehe 20, CAD & Checkout) und **⬆ Checkouts** |
| **■ Beenden** | Server beenden (Enter bestätigt) |

**Befehlszeile im Suchfeld:** Mit zwei Buchstaben ohne Maus überall hin — wie die
Transaktionscodes in SAP. **Ctrl+K** springt ins Suchfeld.

| Eingabe | Wirkung |
|---|---|
| `AU` | Bereich **Aufträge** öffnen |
| `AU 15` | Auftrag 15 öffnen — `15`, `2026-15` oder die volle Nummer `AUF-2026-015`; gibt es die 15 in mehreren Jahren, den neusten |
| `AU+` | Neuen Auftrag anlegen |
| `/` | Alle Befehle auflisten; `/a` oder `/lief` filtert |

Unter dem Feld zeigt eine Liste, was **Enter** tut; **↑ ↓** wählt, **Esc** schliesst. Der letzte
Eintrag sucht stattdessen normal nach dem Text. Ein `/` davor geht auch (`/AU 15`). Wird die
Nummer nicht gefunden, zeigt die Suche ähnliche Treffer.

**Cheatsheet zum Ausdrucken:** **Alle Kürzel ↗** unten in dieser Liste öffnet alle Kürzel auf einer
A4-Seite, mit **🖨 Drucken** (direkt: `http://<PC>:<Port>/kuerzel.html`). Es entsteht aus denselben
Befehlen wie das Suchfeld und ist damit immer vollständig.

| Kürzel | Bereich | Nummer öffnen | `+` Neu |
|---|---|---|---|
| `DB` | Dashboard | | |
| `KZ` | Kennzahlen (nur Admin) | | |
| `PR` | Projekte | Projekt | Projekt |
| `TE` | Teile | Kurzcode (`TE K7M-2`) oder volle Teilenummer | Teil |
| `NT` | Normteile | | Normteil |
| `AE` / `ÄN` | Änderungen | Änderungsantrag | Änderungsantrag |
| `KU` | Kunden | Kunde | Kunde |
| `LA` | Lager | | Lagerartikel |
| `RM` | Rohmaterial | | Rohmaterial |
| `AU` | Aufträge | Auftrag | Auftrag |
| `AN` | Angebote (in Aufträge) | Angebot | Angebot |
| `KO` / `KA` | Konstruktion / Kalkulation | | |
| `PD` | Produktion | Produktionsauftrag | Produktionsauftrag |
| `EK` | Einkauf | Bestellung | Bestellung |
| `LF` | Lieferanten | Lieferant | Lieferant |
| `HI` | Historie | | |
| `ES` | Einstellungen | | |
| `SU` | Suche (`SU Halter PETG` sucht) | | |
| `HB` | Handbuch | | |

Kurzcodes (`K7M`), Nummern und Suchwörter funktionieren wie bisher; Werkstoffe wie `PA 12`
sind bewusst kein Befehl.

**Hilfe in der Oberfläche:** Ein **?** neben einem Feld zeigt beim Überfahren eine kurze Erklärung.

**Handbuch im Programm:** **Hilfe** unten in der Navigation, das **?** oben rechts oder **F1** öffnen
dieses Handbuch — beim Kapitel zur Ansicht, in der man gerade ist (z. B. aus **Aufträge** Kapitel 11).
- Links das Inhaltsverzeichnis; Tabs oben wechseln zwischen **Handbuch** und **Schnellstart**.
- **Im Handbuch suchen…** listet die Abschnitte mit dem Begriff und markiert ihn im Text; ein Klick
  springt zur Fundstelle, **Enter** zur ersten.
- **↗ Eigenes Fenster** öffnet die Hilfe neben dem Programm, an derselben Stelle — zum Nachlesen
  während der Arbeit. Auch der Startbildschirm hat einen Link **Handbuch & Schnellstart**.
- Die Hilfe zeigt die Dateien `HANDBUCH.md` und `SCHNELLSTART.md` aus dem PLM-Ordner; nach einem
  Update ist sie damit immer auf dem neuen Stand. In der englischen Oberfläche: Quick start und
  das (deutsche) Handbuch.

---

## 5. Dashboard

Das Dashboard zeigt auf einen Blick, wie es steht und was zu tun ist. Bereiche ohne Einträge entfallen.

**Kopf:** Begrüssung, Datum und wie viele Dinge **zu erledigen** sind; rechts **+ Auftrag**, **+ Produktion** und **+ Bestellung**. **↺** oben lädt neu.

**Zu erledigen:** das Dringendste aus allen Bereichen in einer Liste, mit dem passenden Knopf je Zeile. Rot vor gelb vor blau vor grau:

| Markierung | Wann |
|---|---|
| **ÜBERFÄLLIG** / **ZAHLEN** (rot) | Kundenrechnung bzw. Lieferantenrechnung nach der Fälligkeit; Produktionsauftrag nach dem Liefertermin |
| **HEUTE** / **MORGEN** / **LIEFERN** (gelb) | Liefertermin heute oder morgen — noch in Arbeit bzw. hergestellt und bereit |
| **KNAPP** / **LEER** | Lagerartikel oder Rohmaterial unter dem Mindestbestand, noch nicht nachbestellt (**Nachbestellen**) |
| **ANGEBOT** | Angebot läuft in den nächsten drei Tagen ab |
| **RECHNUNG** / **FREIGABE** / **RÜCKMELDUNG** (blau) | geliefert und noch nicht fakturiert; Revision wartet auf Prüfung; offene Rückmeldungen (nur Admins) |
| **CHECKOUT** / **NEU** (grau) | seit über 14 Tagen ausgecheckt; neue Dateien im Checkout-Ordner (oben am Checkout-Knopf als „+n neu“) |

Bis acht Zeilen, darunter „+ … weitere“.

**Darunter:**
- **Werkstatt** — Geplant, In Produktion, Hergestellt, je bis drei Produktionsaufträge, die fälligsten oben (**Board öffnen →**). Ein einzelner hergestellter lässt sich hier gleich **🚚 Liefern**. Daneben **Lager** — unter dem Mindestbestand, mit Füllstand; nachbestellte zeigen ihre Bestellung, **🛒 Nachbestellen** für die übrigen.
- Drei Kacheln nebeneinander:
  - **Aufträge & Angebote** — offene Angebote und Aufträge (auch geliefert, noch nicht fakturiert), je mit Betrag und Fortschrittsleiste wie oben im Auftrag (siehe 11).
  - **Geld** — oben klein die Summen *Kunden schulden* und *Zu bezahlen* (ein Klick öffnet die Liste mit dem Filter „offen“), darunter die offenen Rechnungen; überfällig rot, in den nächsten sieben Tagen gelb. Ganz unten der Umsatz des laufenden Monats mit dem Verlauf der letzten sechs Monate.
  - **PLM** — zur Freigabe, offene Änderungen, ausgecheckt, neu im Checkout; ein Klick öffnet den Bereich.

**Datenbank-Kennzahlen** stehen nicht mehr hier, sondern unter **Einstellungen → Datenbestand**: PLM (Projekte, Baugruppen, Teile, Dokumente, freigegeben, Normteile, Revisionen), ERP (Kunden, Aufträge, geliefert, erfasste Zeit), Daten (Dateien, Grösse der Datenbank, letzte Sicherung — grün, wenn sie nicht älter als 36 Stunden ist —, PLM-Version) und seit wann PLM im Einsatz ist.

### 5.1 Kennzahlen

Dashboard → Reiter **Kennzahlen** — wie das Geschäft läuft: die Zahlen, die eine Geschäftsleitung wissen will. Nur für Admins; wer allein arbeitet, sieht sie immer.

- **Zeitraum:** **Dieses Jahr**, **Letztes Jahr**, **Letzte 12 Monate**, **Alles** oder eigene Daten (Von – Bis). Mit Zeitraum steht jeweils der Vergleich zum Vorjahr (derselbe Zeitraum ein Jahr früher) dabei.
- **Auf einen Blick:** was auffällt, das Wichtigste zuerst — rot (**!**) Ergebnis negativ, Kundenrechnungen überfällig; gelb (**▲**) Lieferantenrechnungen überfällig, Umsatz deutlich unter Vorjahr, ein Kunde mit über der Hälfte des Umsatzes (Klumpenrisiko), Auftragsbestand unter einem Monat, weniger als die Hälfte der Zeit verrechenbar; blau (**i**) geliefert, aber nicht fakturiert, wie lange der Auftragsbestand reicht, abgelaufene Angebote; grün (**✓**) Umsatz über Vorjahr, Rohertrag ab 50 %.
- **Kacheln:** **Umsatz** (fakturiert, netto), **Rohertrag** (Umsatz − Einkauf), **Ergebnis** (Rohertrag − Arbeitszeit) und **Offene Posten** (was Kunden schulden minus was zu bezahlen ist).
- **Umsatz und Einkauf pro Monat:** Balken je Monat, Umsatz blau, Einkauf grau; Darüberfahren zeigt die Beträge, **Als Tabelle** alle Zahlen.
- **Vertrieb:** Auftragseingang (im Zeitraum bestätigte Aufträge), gewonnene Angebote (angenommen ÷ entschieden), offene Angebote, Aufträge in Arbeit, geliefert und noch nicht fakturiert, und wie viele Monate der Auftragsbestand beim bisherigen Umsatz reicht.
- **Geld:** was Kunden schulden und was zu bezahlen ist, Überfälliges rot, und die durchschnittliche Zahlungsdauer der im Zeitraum bezahlten Rechnungen.
- **Kunden:** die fünf mit dem meisten Umsatz und ihr Anteil, wie viele Kunden Umsatz brachten und wie viele neu erfasst wurden. Interne Stellen (Häkchen **Intern**, siehe 14) zählen hier nicht als Kunden; ihr Umsatz bleibt aber im Gesamtumsatz.
- **Arbeitszeit:** erfasste Stunden, davon verrechenbar, Umsatz pro Stunde und die Kosten (kalkulatorisch), bei mehreren Personen auch je Person.
- **Lager & Einkauf:** Lagerwert heute (Lagerartikel zum Stückpreis, Rohmaterial zum Preis des letzten Wareneingangs) und der Einkauf im Zeitraum.

Ein Klick auf eine Zeile öffnet die passende Liste — z. B. die offenen Rechnungen, die Aufträge „Geliefert“ oder die Ausgaben im Einkauf.

**So wird gerechnet:** Umsatz sind fakturierte Aufträge am Rechnungsdatum, netto ohne MwSt., mit verrechneter Arbeitszeit — wie auf der Rechnung. Einkauf ist derselbe Betrag wie unter Einkauf → **Ausgaben** (siehe 16.8). Arbeitszeit zählt zum Satz der Person, sonst zum Standard-Stundensatz; Stunden ganz ohne Satz zählen nicht mit. Offene Posten, Angebote, Auftragsbestand und Lager gelten für heute, nicht für den Zeitraum. Das ist eine vereinfachte Sicht für die Führung, keine Buchhaltung: Abschreibungen, Miete oder Steuern kennt PLM nicht.

---

## 6. PLM — Projekte & Items

### 6.1 Projekte

Projekte sind die oberste Organisationsebene mit automatischer Nummer (z.B. `0028`).

**Anlegen:** Navigation → **Projekte** → **+ Projekt** → Bezeichnung (Pflicht), Kunde, Farbe,
Beschreibung. **Ändern:** Projekt öffnen → **Bearbeiten**.

**Kunde:** Im Feld **Kunde** Name oder Nummer eingeben und den Kunden aus der Kundenliste wählen.
Steht er (noch) nicht in der Liste, **„…“ als Freitext verwenden**. Ein Kunde aus der Liste ist
im Projekt anklickbar und führt zum Kunden; dort steht das Projekt im Tab **Projekte**.
Projekte aus früheren Versionen mit einem Kunden als Text wurden beim Update mit dem Kunden
verknüpft, wenn genau ein Kunde so heisst. Die anderen bleiben Freitext.

**Projektliste:**
- **Geändert** / **Nr.** / **A–Z** sortiert nach letzter Änderung (Standard), Nummer oder Name
- **☰** zeigt die Projekte als Liste, **▦** als Kacheln
- **Suchfeld** filtert nach Name, Nummer oder Kunde; **Ausgecheckt** zeigt nur Projekte mit ausgecheckten Items, **Noch nicht freigegeben** nur solche, in denen nicht alles freigegeben ist
- **Pin** (rechts) heftet ein Projekt an: angeheftete stehen oben unter **Angeheftet**, darunter **Alle Projekte**; nochmals klicken löst es
- Jedes Projekt zeigt die Zahl der Baugruppen, Teile, Dokumente und Dateien, den **Freigabestand** (z.B. «9 von 15 freigegeben», mit grünem Balken; ein Item gilt als freigegeben, sobald es eine gültige freigegebene Revision hat), wie viele Items **ausgecheckt** sind und wann zuletzt etwas geändert wurde (Projekt, neue Items, Revisionen, hochgeladene Dateien)
- **Projektfarbe:** erscheint als Streifen oben an der Kachel bzw. links in der Liste, färbt das Nummernschild und markiert das offene Projekt im Pfad oben

**Projektdetails:**
- **Info** — Name, Kunde, Beschreibung
- **Struktur** — Baumansicht aller Items
- **Dokumente** — Projektdokumente, z. B. Anfrage, Lastenheft, Skizzen des Kunden
- **Aufträge** — **Für dieses Projekt**: mit dem Projekt verknüpfte Aufträge und Angebote.
  **Mit Teilen aus diesem Projekt**: Aufträge, in denen ein Teil des Projekts als Position steht.
  **+ Auftrag** / **+ Angebot** legen einen neuen an, schon mit Projekt, Kunde und Bezeichnung.
- **Zeiten** — Arbeitszeit direkt am Projekt, z. B. Besprechung, Konzept, Recherche, bevor es Teile
  gibt (siehe 6.14). Am Tab stehen die Stunden des Projekts samt allen seinen Teilen.
- **Log** — Historie des Projekts

**Löschen:** Ein leeres Projekt über **Löschen**. Projekte mit Inhalt nur unter **Einstellungen → Datensätze löschen**.
Verknüpfte Aufträge bleiben erhalten, nur ohne Projekt (steht in ihrem Verlauf).

**Alle Teile:** Navigation → **Teile** listet alle Parts, Baugruppen und Dokumente aus allen
Projekten, nach Nummer sortiert, mit Kurzcode, Projekt und Status. Das Feld oben filtert nach
Nummer, Name, Kurzcode, Projekt oder Klassifizierung; die Knöpfe daneben nach Typ. **Nr.** / **A–Z**
oben sortiert nach Nummer oder Name. Ein Klick öffnet das Teil rechts.

### 6.2 Items anlegen

| Was | Wo |
|---|---|
| Baugruppe, Part, Dokument im Projekt | Projekt öffnen → **+ Neu** → **+ Baugruppe** / **+ Part** / **+ Dokument** |
| Aus der Liste aller Teile | **Teile** → **+ Teil** → **Projekt** wählen (Pflicht, die Nummer hängt am Projekt). Vorgeschlagen wird das Projekt des offenen Teils, sonst das zuletzt gewählte |
| Unterbaugruppe oder Part in einer Baugruppe | Baugruppe öffnen → Tab **Revisionen** → **+ Unterbaugruppe**; im Dialog lässt sich der **Typ** auf Part umstellen |

Pflicht ist nur die **Bezeichnung**. Jedes neue Item bekommt eine Nummer (siehe 6.3), die erste
Revision im Status DFT und einen Kurzcode (siehe 6.8) — ausser einer virtuellen Baugruppe (siehe 6.4).

> Ein Teil, das in einer Baugruppe angelegt wird, steht damit noch **nicht** in deren Stückliste.
> In die Stückliste kommt es über **+ Position hinzufügen** (siehe 6.10).

**Ändern:** Item öffnen → **⋯** → **✏ Bearbeiten** (Name, Beschreibung, Quelle, Klassifizierung, Eigenschaften).
Die **Beschreibung** gehört zur Revision: Sie gilt für die gewählte Revision, die anderen behalten ihren Text. Eine neue Revision übernimmt den Text der vorherigen. Mit **✏** neben der Beschreibung im Datenblatt lässt sie sich in jeder Revision ändern, auch wenn diese freigegeben ist. Die Änderung steht in der Historie.
**Verschieben:** **⋯** → **↪ In anderes Projekt verschieben** → **Zielprojekt** wählen → **Verschieben**. Die Nummer passt sich dem neuen Projekt an.
**Kopieren / Variante:** Tab **Datenblatt** → unten bei **Varianten** → **⧉ Kopieren** → Name und Projekt wählen → **⧉ Anlegen**. Das neue Item bekommt eine neue Nummer und einen neuen Kurzcode und startet als erste Revision im Entwurf — mit dem Inhalt der angezeigten Revision: Gewicht, Preis, Beschreibung, Druckparameter, Stückliste (samt Normteilen), dazu Klassifizierung, Eigenschaften, Hinweise und Notizen. **Als Variante verknüpfen** (vorgewählt) legt es gleich in dieselbe Variantengruppe (siehe 6.15). **Dateien mitkopieren** ist aus — meist wird die Geometrie anders; mit Häkchen tragen die Dateien die neue Nummer im Namen.
**Löschen:** Tab **Revisionen** → **🗑 Item löschen**. Freigegebene oder gelieferte Items nur unter **Einstellungen → Datensätze löschen**.

### 6.3 Nummernschema

```
Projekt:           0028
Baugruppe:         0028-asm-001
Part in BG:        0028-asm-001-prt-001
Part im Projekt:   0028-prt-001
Dokument:          0028-doc-001
```

Die Nummern der ERP-Belege stehen unter [26. Nummernkreise](#26-nummernkreise).

### 6.4 Item-Typen

| Symbol | Typ | Beschreibung |
|--------|-----|-------------|
| 📦 | **ASM** | Baugruppe — enthält andere ASM und PRT |
| 🔩 | **PRT** | Part / Einzelteil |
| 📄 | **DOC** | Dokument (Zeichnung, Spezifikation) |

**Virtuelle Baugruppe (Phantom):** eine Baugruppe, die nur die Stückliste ordnet und nie als
Einheit gefertigt, gelagert oder geliefert wird — z. B. eine Unterbaugruppe aus dem CAD, die es
real nicht gibt, oder eine Gruppe „Verschraubung“ in einer grossen Stückliste. Beim Anlegen einer
Baugruppe **Virtuelle Baugruppe (Phantom)** anhaken. Die Wahl gilt nur beim Anlegen und lässt sich
später nicht mehr ändern. Im Baum, in der Stückliste und im Datenblatt steht dann **virtuell**.

| | Virtuelle Baugruppe |
|---|---|
| **Nummer** | normal, z. B. `0028-asm-004` — die Teile darin werden wie gewohnt nummeriert |
| **Kurzcode** | keiner, also auch kein Etikett |
| **Stückliste, Revisionen, Checkout** | wie bei jeder Baugruppe |
| **Gewicht, Kosten, Entwicklungszeit** | Summe der Teile darin |
| **Freigabe** | die Pflichtpunkte Datei, CAD-Datei, Zeichnung und Gewicht entfallen. Jede Position, die noch automatisch der neusten Revision folgt, wird auf ihre aktuelle Revision **fixiert** (🔒) — der freigegebene Stand bleibt so dokumentiert, auch wenn ein Teil später eine neue Revision bekommt (↑ zeigt dann, dass es eine neuere gibt). Für einen neuen Stand: ECO starten, in der neuen Revision die Positionen umstellen und wieder freigeben |
| **Aufträge, Produktion, Lager** | nicht als Position wählbar |
| **Steckt sie in einer Baugruppe** | wird sie durchgereicht: Bei **Aus BOM kalkulieren** und auf den Belegen stehen direkt ihre Teile, die Mengen multipliziert. Im gelieferten Stand erscheint sie als Gruppierung mit **virtuell**, die Teile mit ihrer Revision darunter |

Für zugekaufte Kleinteile ohne eigene Konstruktion gibt es die **Normteile** (siehe 7).

### 6.5 Item-Detailansicht

| Tab | Inhalt |
|---|---|
| **Datenblatt** | Alles Wichtige auf einen Blick (siehe 6.6); ganz unten die **Varianten** (siehe 6.15) |
| **Revisionen** | Revisionen, Dateien, Stückliste, Freigabe |
| **Verwendung** | In welchen Baugruppen das Item steckt (siehe 6.12) |
| **Aufträge** | Produktionsaufträge und gelieferte Stände (siehe 12.3) |
| **Zeiten** | Erfasste Arbeitszeit (siehe 6.14) — nicht bei Dokumenten |
| **Historie** | Alle Änderungen an diesem Item |

**Revisionen-Tab:**
- Verkaufspreis (VP) und Gewicht der gewählten Revision direkt inline editierbar
- Revisionen als Reiter — 🚚 kennzeichnet gelieferte Revisionen (siehe 12.3)
- **⇄ Revisionen vergleichen** — zwei Revisionen gegenüberstellen (siehe 6.18)
- Stückliste (BOM) mit PLM-Items und Normteilen
- Dateien: CAD, PDF, Bilder, GCode — **+ Datei** lädt hoch, **✏️** ändert die Beschreibung, **✕** löscht
- Freigabe-Workflow (siehe 8)
- **Revision löschen** — nur für eine Revision im Entwurf, die nicht geliefert ist

**Kopf:** Oben Typ, Nummer und Projekt, darunter der Name mit der gewählten Revision und ihrem
Status. Rechts:
- **PDF** — Datenblatt oder Prüfprotokoll drucken, bei Baugruppen auch die Stückliste (siehe 6.16)
- **⬇ Auschecken** bzw. **⬆ Einchecken** (siehe 9) — nicht bei Dokumenten
- **⋯** — das Seltene: **✏ Bearbeiten** (Name, Beschreibung, Quelle, Klassifizierung und
  Eigenschaften, solange keine Revision freigegeben ist), **↪ In anderes Projekt verschieben**,
  **⇄ Mit anderem Item vergleichen** (siehe 6.17), **⌗ Mindmap** (siehe 6.13) und
  **⚠ Hinweis hinzufügen** (siehe 6.7)

**Projektbaum:** Links steht jedes Item als Kästchen wie in der Teileliste — oben der Name mit
Status-Kürzel (DFT, REV, REL, ECO, OBS; Darüberfahren zeigt den ausgeschriebenen Status) und
**CO**, wenn es ausgecheckt ist; darunter Nummer und Kurzcode. Unten in der Spalte erklärt eine
Legende die Kürzel. Baugruppen klappen mit **▶** ihre Stückliste auf.

**Revisionen im Projektbaum:** Hat ein Item mehr als eine Revision, lässt es sich im Baum links mit **▶** aufklappen — wie eine Baugruppe. Jede Revision steht mit Status, Gewicht und Preis darunter; ein Klick öffnet das Item in genau dieser Revision. Bei Baugruppen stehen die Revisionen über der Stückliste.

**Vorschaubilder:** In Projektbaum, Stückliste und Suche erscheint ein Vorschaubild, wenn man kurz mit der Maus auf der Zeile verweilt. PLM zeichnet dafür die STL oder STEP der neusten Revision isometrisch, wie die 3D-Vorschau. Bei Parts geht die STL vor, bei Baugruppen die STEP — sie zeigt die Baugruppe zusammengebaut, eine 3MF meist nur die Teile verteilt auf dem Druckbett. Ohne STL und STEP dient das Bild aus einer Slicer-3MF oder ein hochgeladenes Bild (PNG, JPG) als Vorschau.

**3D-Vorschau:** Im Datenblatt und in der Revision lassen sich STL- und STEP-Dateien (`.stp`, `.step`) drehen und zoomen. Eine STEP wandelt PLM beim ersten Öffnen einmal in ein Dreiecksnetz um — bei grossen Baugruppen dauert das ein paar Sekunden, danach geht es sofort. Für eine Baugruppe genügt der STEP-Export aus Solid Edge, eine zusätzliche STL ist nicht nötig.

**PDF-Vorschau bei Dokumenten:** Liegt bei einem Dokument eine PDF in der gewählten Revision, zeigt das Datenblatt sie oben eingebettet an (blättern, zoomen und drucken mit den Knöpfen des Browsers). Bei mehreren PDFs wählt man oben rechts die Datei; **↗ Gross öffnen** zeigt sie in einem neuen Tab. Bei Parts und Baugruppen erscheint keine PDF-Vorschau, dort bleibt die 3D-Vorschau.

### 6.6 Datenblatt

Der Tab **Datenblatt** zeigt Beschreibung, Quelle, Kennzahlen (Gewicht, Preis), Druckparameter,
eine Kurzfassung der Stückliste, den Lagerbestand und die letzte Änderung.

- **Entwicklungszeit** und **Entwicklungskosten** (unter **Kaufmännisch**) — die Summe aller Zeiten
  aus dem Tab **Zeiten**, bei Baugruppen samt den Teilen der Stückliste. Die Kosten erscheinen nur,
  wenn ein Stundensatz hinterlegt ist (siehe 6.14). Wer wie lange daran gearbeitet hat, steht nicht
  im Datenblatt — auch nicht im gedruckten. Das zeigt nur der Tab **Zeiten**.

- **Geplante Losgrösse** (unter **Kaufmännisch**, auch im gedruckten Datenblatt) — für wie viele
  Stück der Verkaufspreis kalkuliert ist, z. B. `20 Stk`. Die Zeile erscheint, sobald eine
  Kalkulation gespeichert ist; **✏** öffnet sie mit Herstellkosten und Konstruktionsanteil.

**Preiskalkulation am Teil** (**✏** neben dem Verkaufspreis): Neben der **Losgrösse (Stk)** steht
**Konstruktion (h:min, einmal)** — die Konstruktionszeit, die über dieses Los hereinkommen soll.
Sie zählt einmal und verteilt sich wie das Rüsten auf die Losgrösse: 4 h zu CHF 40/h ergeben bei 10 Stk
CHF 16 pro Stück, bei 20 Stk CHF 8. Ohne gespeicherte Kalkulation ist das Feld mit der am Teil erfassten
Zeit vorbelegt (Tab **Zeiten**, bei Baugruppen samt Stückliste). Darunter steht *⏱ Am Teil erfasst: …*;
weicht das Feld davon ab, trägt **Übernehmen** die erfasste Zeit ein. Leer = keine Konstruktion im Preis.
In Angeboten und Aufträgen zählt dieses Feld nicht — dort wird Konstruktion als eigene Position
verrechnet (siehe 10, Konstruktion verrechnen).

- **QR-Code** der Item-Nummer oben rechts — ein Klick zeigt ihn gross
- **Kurzcode** mit Revision, z. B. `XHJ-1` — **⧉** kopiert ihn (siehe 6.8). Daneben die gewählte
  Revision mit Status (z. B. `rev1 · DFT`) und, falls ausgecheckt, der Checkout-Ordner.
  Revisionstext, ECO-Grund und Freigabe stehen im Tab **Revisionen**.
- **Im Slicer öffnen** — öffnet das Modell der Revision im Slicer (siehe 20, 3D-Druck)
- **Notizen** — freies Textfeld für alles, was nicht in die Beschreibung gehört (Bezugsquellen,
  Erfahrungen, offene Punkte). Wird beim Verlassen des Feldes gespeichert.

### 6.7 Hinweise

**⚠ Hinweis hinzufügen** (unter den Notizen im Datenblatt) — wichtige Hinweise, die rot über den
Tabs des Teils stehen, auf dem Datenblatt und auf dem Prüfprotokoll:

| Hinweis | Erscheint |
|---|---|
| **Konstruktionshinweis** | nur intern, nicht im Produktionsauftrag — z. B. „Nicht für tragende Anwendungen“ |
| **Fertigungshinweis** | intern und im Produktionsauftrag — z. B. „Nur mit PETG drucken“ |
| **Kundenhinweis** | im Produktionsauftrag und auf dem Lieferschein — z. B. „Max. 60 °C“ |

Ein leeres Feld entfernt den Hinweis.

### 6.8 Kurzcode

Jedes Part und jede Baugruppe bekommt automatisch einen kurzen Code, z. B. `XHJ`. Er ist zum
**Aufdrucken auf das Teil** gedacht: im Slicer mit dem Textwerkzeug, am besten vertieft auf der
Unterseite, mindestens 3 mm hoch.

Hinter dem Strich steht die Revision: `XHJ-1` = rev1. Bei einer neuen Revision nur die Zahl anpassen.

Wer den Kurzcode in die Suche eingibt (auch per Barcode-Scanner), landet direkt beim Teil in
dieser Revision (siehe 18). Gross- und Kleinschreibung spielen keine Rolle. Dokumente haben keinen Kurzcode.

**Wie viele Kurzcodes gibt es?**

Der Code besteht aus 22 Zeichen: `3 4 6 7 9 A C D E F H J K M N P R T U W X Y`. Weggelassen sind
Zeichen, die klein gedruckt leicht verwechselt werden: `0 O Q`, `1 I L`, `2 Z`, `5 S`, `8 B`, `G` und `V`.

| Länge | Mögliche Codes | Beispiel |
|---|---:|---|
| 3 Zeichen | 10'648 | `XHJ` |
| 4 Zeichen | 234'256 | `XHJ7` |
| 5 Zeichen | 5'153'632 | `XHJ7K` |
| 6 Zeichen | 113'379'904 | `XHJ7KM` |
| **Total** | **rund 118,8 Millionen** | |

- Virtuelle Baugruppen (siehe 6.4) bekommen keinen Kurzcode.
- PLM vergibt zuerst **3 Zeichen**. Das reicht für rund 10'000 Teile. Erst wenn kaum noch ein
  3-stelliger Code frei ist, kommen **4 Zeichen** dazu, und so weiter bis 6.
- Bestehende Codes bleiben gleich, auch wenn neue Teile längere Codes bekommen.
- Die Codes werden **zufällig** vergeben, nicht fortlaufend. Bei einem Tippfehler landet man so
  meist bei keinem Teil statt beim falschen. Bei 1'000 Teilen ist etwa jeder elfte 3-stellige
  Code vergeben.
- Ein Code wird **nie wiederverwendet**, auch nicht nach dem Löschen eines Teils. Ein gedrucktes
  Teil zeigt so nie auf ein anderes.

### 6.9 Gewicht

Das Gewicht eines Parts wird im Tab **Datenblatt** unter **Gewicht & Masse** mit **✏** eingetragen (in Gramm), der Verkaufspreis unter **Kaufmännisch**. Bei einer Baugruppe steht neben dem Preis **BOM … übernehmen**, um die Summe der Stückliste als Preis zu setzen. Es wird für die automatische Materialkostenkalkulation in Angeboten verwendet.

Gewicht und Verkaufspreis gehören zur **Revision**. Eine neue Revision (auch über ECO oder Check-in) übernimmt beide Werte der bisherigen; danach lassen sie sich in der neuen Revision ändern, ohne dass die alte ihren Wert verliert — z. B. wenn ein optimiertes Teil leichter wird. Das **Gewicht** ist nur in der aktuell offenen Revision änderbar: der neusten, solange sie nicht in Review, freigegeben oder veraltet ist. Ältere und gesperrte Revisionen zeigen ihr Gewicht mit 🔒 — ein neues Gewicht kommt dort über eine neue Revision. Der **Verkaufspreis** ist kaufmännisch und bleibt in jeder Revision änderbar. Jede Änderung steht in der Historie mit Revision, alt → neu. Angebote, Aufträge, Listen und Kalkulation verwenden die Werte der aktiven Revision (die freigegebene, sonst die neuste). Der **Revisionsvergleich** zeigt Gewicht und Preis mit.

Bei einer Baugruppe ohne eigenes Gewicht zählt PLM die Stückliste zusammen: Teile und Normteile mit Gewicht, jeweils mal Menge. Positionen ohne Gewicht zählen nicht mit; das Datenblatt sagt, wie viele das sind. Jede Stücklistenzeile zeigt ihr Stückgewicht. Ein eigenes Gewicht an der Baugruppe geht der Summe vor. Das Gewicht eines Normteils steht im Normteil unter **Gewicht pro Stück**.

**Gewicht ignorieren:** Ein Teil, das nie allein hergestellt wird, sondern nur in einer Baugruppe vorkommt, braucht kein eigenes Gewicht. Im Gewichtsfenster (**✏** neben Gewicht) **Gewicht ignorieren** anhaken: PLM speichert 0 g, das Datenblatt zeigt „0 g (Gewicht ignoriert, steht in der Baugruppe)“. Für die Freigabe gilt das Gewicht als hinterlegt, und in der Stückliste zählt das Teil nicht als „ohne Gewicht“. Das Gewicht dann bei der Baugruppe eintragen.

### 6.10 Stückliste (BOM)

In der aktiven Revision einer Baugruppe:
- **+ Position hinzufügen** → PLM-Item aus dem Projekt suchen. Mehrere Items lassen sich nacheinander
  auswählen und gemeinsam übernehmen.
- **⚙ Normteil** → Normteil aus dem Katalog hinzufügen
- **📐 BOM aus STEP** → Stückliste aus Solid Edge STEP-Export importieren (siehe 6.11)
- **🖨 Drucken** → Stückliste ausdrucken

**Revisionsstand einer Position:** Eine Position verweist auf das Teil, nicht auf eine feste
Revision — sie folgt automatisch der aktuellen. Klick auf das Revisions-Kennzeichen in der Zeile:

| Auswahl | Verhalten |
|---|---|
| **Automatisch** (Standard) | folgt immer der aktiven Revision |
| **Fest auf revN** | bleibt auf diesem Stand, auch wenn neuere Revisionen entstehen — 🔒 |

Gibt es zu einer fixierten Position eine neuere Revision, steht `↑rev2` in Amber daneben.
Typischer Fall: ausgelieferte Geräte, die noch nicht umgerüstet sind. Für Lieferungen an Kunden
fixiert PLM die Revision selbst (siehe 12.3).

### 6.11 BOM aus STEP importieren

1. Baugruppe in Solid Edge → **Datei → Exportieren → STEP AP214**
2. PLM → Baugruppe → BOM → **📐 BOM aus STEP**
3. STEP-Datei hochladen → **📤 Analysieren**
4. Teile werden automatisch per Namensabgleich zugeordnet (✓ = gefunden, ? = manuell zuordnen)
5. **✓ BOM übernehmen**

### 6.12 Verwendung

Tab **Verwendung** in der Item-Detailansicht zeigt alle Baugruppen, in denen dieses Item verbaut ist.

Die Ansicht gruppiert nach Baugruppe: Pro Baugruppe werden alle Revisionen aufgelistet, in denen das Item vorkommt, mit farbigem Status-Chip (DFT / REV / REL / ECO / OBS). Klick auf einen Revisions-Chip öffnet direkt diese Revision in der Detailansicht.

### 6.13 Mindmap

**⌗ Mindmap** (Item öffnen → **⋯** oben rechts) zeigt die Abhängigkeiten als Graph:

```
Baugruppen, die es verwenden  ──►  [ Item ]  ──►  Teile, aus denen es besteht
```

- **Ziehen** verschiebt, **Mausrad** zoomt
- **Klick** stellt die Mindmap auf das angeklickte Teil um, **Doppelklick** öffnet das Item
- Tiefe für beide Richtungen getrennt einstellbar (0–6 Ebenen)
- Normteile erscheinen als Endpunkte, Mengen stehen an den Verbindungen
- **Varianten** (verknüpfte Ausführungen, siehe 6.15) stehen unter dem Teil in der Mitte, mit
  **VAR** markiert und mit einer gestrichelten violetten Linie verbunden. Klick auf eine Variante
  stellt die Mindmap auf sie um
- Fest fixierte Positionen zeigen ihre Revision in Amber

### 6.14 Zeiten

Tab **Zeiten** → **+ Eintrag**: Stunden direkt eingeben oder **Von** und **Bis** — dann rechnet PLM
die Stunden selbst aus (auch über Mitternacht). Gleich funktioniert der Tab **Zeiten** eines
Projekts (6.1) und eines Auftrags (11).

**Schneller erfassen** — damit nichts vergessen geht:
- **⏱ oben in der Leiste:** Schnellerfassung von überall. Unter **Zeiterfassung** stehen das gerade
  geöffnete Teil, Projekt oder der Auftrag und die zuletzt geöffneten; **Anderes suchen** findet
  Teile, Projekte und Aufträge. Dauer oder Von–Bis eintragen → **Speichern**, oder **▶ Stoppuhr
  starten**.
- **Stoppuhr:** **▶ Stoppuhr** im Tab **Zeiten** (Teil, Baugruppe, Projekt, Auftrag) oder in der
  Schnellerfassung. Solange sie läuft, steht oben **⏱ 1:35 · Nummer ■** (gelb, mit rotem Punkt).
  Klick darauf → **Stoppuhr stoppen**: Von–Bis ist vorgeschlagen und lässt sich anpassen, dazu eine
  Beschreibung → **Speichern** legt den Eintrag an. **Weiterlaufen lassen** schliesst nur den Dialog,
  **Verwerfen** löscht die Zeit. Die Uhr gehört zur Person und liegt in der Datenbank: Sie läuft
  nach dem Neuladen und an einem anderen PC weiter. Es läuft immer nur eine Uhr pro Person; lief
  sie über 20 Stunden, schlägt PLM keine Uhrzeiten vor (wohl vergessen) — Dauer eintragen.
- **Stoppuhr ohne Zuordnung:** Entsteht die Nummer erst beim Konstruieren, in der Schnellerfassung
  **⏳ Später zuordnen** wählen → **▶ Stoppuhr starten**. Oben steht dann **⏱ … ohne Zuordnung**.
  Beim Stoppen wählst du unter **Zuordnen** das Teil, Projekt oder den Auftrag — das gerade geöffnete
  und die zuletzt geöffneten stehen zur Auswahl, **Anderes suchen** findet den Rest. Schon vorher
  zuordnen: im Tab **Zeiten** des neuen Teils **▶ Stoppuhr** — PLM fragt, ob die laufende Uhr dorthin
  gehört; sie läuft weiter. Wird während der Uhr ohne Zuordnung ein Teil eingecheckt, kommt statt
  **Arbeitszeit erfassen?** gleich **Stoppuhr stoppen** mit diesem Teil vorgewählt. Ist das Ziel
  einer Uhr inzwischen gelöscht, lässt sie sich beim Stoppen ebenso neu zuordnen.
- **Beim Auschecken** startet die Stoppuhr für das ausgecheckte Teil, wenn noch keine läuft — das
  Fenster nach dem Auschecken nennt die Startzeit. Beim Einchecken kommt dann **Stoppuhr stoppen**:
  **Speichern** legt den Eintrag an, **Verwerfen** löscht die Zeit ohne Rückfrage und ohne Spur
  (kein Eintrag, nichts in der Historie). Wurde nichts geändert, steht das im Dialog, und **Enter**
  verwirft. Beim Auschecken eines freigegebenen Stands (nur ansehen) startet keine Uhr; läuft schon
  eine für etwas anderes, bleibt sie. Abschalten unter **Einstellungen → Zeiterfassung**.
- **Nach dem Einchecken** (siehe 9) fragt PLM **Arbeitszeit erfassen?** für das eingecheckte Teil.
  Oben steht, **von wann bis wann** das Teil ausgecheckt war, die Zeitspanne und — wenn Dateien
  geändert wurden — wann **zuletzt gespeichert** wurde. So lässt sich die Zeit abschätzen, auch
  ohne auf die Uhr geschaut zu haben. Heute ausgecheckt: vorgeschlagen ist Auschecken bis jetzt;
  früher ausgecheckt: Dauer eintragen.
  **Überspringen** lässt es sein, **Nicht mehr fragen** schaltet die Frage in diesem Browser ab —
  wieder einschalten unter **Einstellungen → Zeiterfassung**. Läuft die Stoppuhr für dieses Teil, kommt
  stattdessen **Stoppuhr stoppen** — auch wenn die Frage abgeschaltet ist. Bei **⬆ Alle einchecken** und wenn der Ordner noch geöffnet
  ist, fragt PLM nicht — läuft aber die Stoppuhr für das Teil, kommt **Stoppuhr stoppen** trotzdem,
  ebenso wenn das Einchecken mit einem Fehler abbricht. Wer weiterarbeitet: **Weiterlaufen lassen**.
- **Erinnerung an vergessene Tage:** Beim Öffnen und nach dem Wechseln der Person zeigt PLM
  **Zeit nachtragen?**, wenn du in den letzten 7 Tagen (ohne heute) an einem Tag Teile, Revisionen
  oder Projekte geändert, aber keine Zeit erfasst hast. Pro Tag: wie viele Änderungen und woran.
  **Nachtragen** öffnet die Schnellerfassung mit dem Datum und den Teilen und Projekten dieses Tages
  als Vorschlag (Dokumente zählen für ihr Projekt); danach erscheinen die übrigen Tage.
  **Ignorieren** erinnert in diesem Browser nicht mehr an den Tag, **Später** beim nächsten Öffnen
  wieder. Ein Tag gilt als erledigt, sobald irgendeine Zeit der Person an dem Tag erfasst ist.
  **Nicht mehr erinnern** schaltet es in diesem Browser ab — wieder einschalten unter
  **Einstellungen → Zeiterfassung**. Aufträge und andere ERP-Änderungen zählen nicht.

**Person:** Jeder Eintrag gehört zu einer Person. Vorgewählt ist, wer gerade dran ist; im Feld
**Person** lässt sie sich ändern. Die Person steht mit ihrer Funktion unter der Beschreibung.
Arbeiten mehrere Personen mit PLM, wählen nur **Admins** eine andere Person: Alle anderen erfassen
Zeiten nur für sich selbst und bearbeiten oder löschen nur ihre eigenen Einträge (bei fremden
fehlen ✏ und ✕).

**Stundensatz:** Beim Speichern hält PLM den Satz fest, der in diesem Moment gilt: den eigenen der
Person, sonst den Standard-Stundensatz (siehe 20, Benutzer und Belege & Preise).

- Ändert sich ein Satz später, gilt das nur für **neue** Zeiten. Kalkulationen von früher bleiben gleich.
- Bekommt ein Eintrag eine andere Person, gilt deren heutiger Satz. Nur Datum oder Dauer ändern
  lässt den Satz, wie er war.
- Gab es beim Erfassen gar keinen Satz, rechnet der Eintrag mit dem heutigen.

**Übersicht nach Person:** Oben im Tab steht, wer wie lange daran gearbeitet hat: Stunden und
Anteil pro Person, darunter das Total. Bei Baugruppen zählen die Teile der Stückliste mit, wie die
Entwicklungszeit im Datenblatt; die Spalte **davon hier** zeigt, was direkt an der Baugruppe
erfasst wurde. Die Einträge darunter gehören nur zu diesem Item.

Beim **Projekt** zählt die Übersicht alle Teile des Projekts mit; **davon hier** ist die Zeit direkt
am Projekt. Die Einträge darunter stehen direkt am Projekt. In der Auswertung **⏱ Zeiten** (siehe 20)
erscheint diese Zeit unter dem Projekt als eigene Zeile **Direkt am Projekt**. Wird das Projekt
gelöscht, bleibt sie wie die Zeiten seiner Teile erhalten, unter dem Namen von damals.

**Kosten sehen nur Admins:** Die Kosten pro Person und pro Eintrag (mit Satz) erscheinen nur für
Admins. **User** und **Superuser** erfassen Zeiten genauso, sehen aber keine Sätze und keine Kosten.
Allein ist man immer Admin.

### 6.15 Variantenverwaltung

Items, die in mehreren Ausführungen existieren (z.B. `Halterung M3`, `Halterung M4`, `Halterung M5`) können als Varianten verknüpft werden.

**Neue Variante aus einem bestehenden Item:** **⧉ Kopieren** bei den Varianten mit **Als Variante verknüpfen** (siehe 6.2) — das neue Item übernimmt Stückliste, Druckparameter und Eigenschaften und ist gleich verknüpft.

**Varianten verknüpfen:**
1. Item öffnen → Tab **Datenblatt** → ganz unten **Varianten**
2. **+ Verknüpfen** → anderes Item suchen → verknüpfen
3. Alle verknüpften Items werden als Chips angezeigt

**Zwischen Varianten navigieren:** Klick auf einen Varianten-Chip öffnet direkt dieses Item.

**Variante entfernen:** **Aus Gruppe entfernen** — entfernt nur dieses Item aus der Gruppe, andere bleiben verknüpft.

> Werden zwei bereits bestehende Gruppen verknüpft, werden alle Mitglieder in eine gemeinsame Gruppe zusammengeführt.

### 6.16 Dokumentvorlagen

**PDF** oben rechts im Item öffnet die Auswahl der Vorlagen:

| Vorlage | Inhalt |
|---------|--------|
| **Datenblatt** | Item-Metadaten, Vorschaubild, aktive Revision, Klassifizierung mit Eigenschaften, Gewicht, Verkaufspreis, Hinweise |
| **Stückliste** | BOM der aktiven Revision mit Menge und Einheit |
| **Prüfprotokoll** | Formular mit Prüfpunkten, Unterschriftsfeldern und Datum — Prüfpunkte unter Einstellungen → Prüfprotokoll |

Klick auf eine Vorlage öffnet ein Druckfenster im Browser → **Drucken** oder **Als PDF speichern**.

### 6.17 Itemvergleich

**⋯** → **⇄ Mit anderem Item vergleichen** öffnet die Vergleichsansicht.

1. Erstes Item ist bereits vorgewählt
2. Zweites Item suchen → **Vergleichen**
3. Beide Items werden nebeneinander dargestellt:
   - Kopfdaten (Nummer, Name, Typ, Klassifizierung, Gewicht, Preis)
   - BOM-Vergleich: Positionen, die nur in A, nur in B oder in beiden vorkommen
   - Dateien beider Items

### 6.18 Revisionen vergleichen

Revisionen-Tab → **⇄ Revisionen vergleichen** (erscheint ab zwei Revisionen).

1. Vorgewählt ist die angezeigte Revision gegen die nächstältere; beide Seiten sind wählbar, **⇄** tauscht sie.
2. Pro Bereich steht die Zahl der Änderungen: **Kopfdaten**, **Druckparameter**, **Stückliste**, **Normteile**, **Dateien**.
3. Farben: grün = neu, rot = entfernt, gelb = geändert. **Nur Änderungen** blendet Gleiches aus.
4. Dateien werden über den Namen ohne `_revN` zugeordnet. Bei gleicher Grösse vergleicht PLM den Inhalt — eine unverändert übernommene Datei gilt als gleich.

### 6.19 Klassifizierung

Farbige Chips im Datenblatt unter **Einordnung**, z. B. Eigenteil, Kaufteil. Gesetzt unter
**✏ Bearbeiten** am Item. Neue Items werden anhand der Quelle automatisch als Eigen- oder Kaufteil
eingestuft (Vorgabe unter Einstellungen → Klassifizierungen). Je Klassifizierung lassen sich **Eigenschaften**
festlegen (Werkstoff, Oberfläche …), die dann am Item ausgefüllt werden. Konfiguration siehe 20,
Filter in der Suche siehe 18.

---

## 7. Normteile

Navigation → **Normteile** — Katalog für genormte Bauteile (DIN, ISO, EN, ASME, …).

### Neues Normteil

**+ Normteil** → Felder ausfüllen → Bezeichnung wird automatisch generiert (z.B. `DIN 912 Zylinderschraube M4x12 A2-70`), manuell überschreibbar.

| Feld | Beispiel |
|------|---------|
| Norm | DIN |
| Norm-Nr. | 912 |
| Grösse / Mass | M4x12 |
| Kurzbezeichnung | Zylinderschraube |
| Material / Güte | A2-70 |
| Stückpreis | 0.15 CHF |
| Gewicht pro Stück | 1.2 g |
| Hersteller | Bossard (bereits erfasste Hersteller werden vorgeschlagen) |

**⧉ Duplizieren** legt eine Kopie an — praktisch für dieselbe Schraube in anderer Länge.
**🗑** löscht das Normteil (auch aus allen Stücklisten) — nur Admins; anlegen und ändern dürfen alle.
**↓ Export** exportiert den Katalog.

### Dateien

Tab **Dateien** pro Normteil: STEP-Dateien, PDFs, Zeichnungen hochladen (Mehrfachauswahl).

**Bestellungen:** Tab **Bestellungen** listet jede Bestellung, in der das Normteil verknüpft ist — mit Lieferant, Datum, Menge, Preis und Zahlungsstand; ein Klick öffnet die Bestellung. Umgekehrt führt in der Bestellung die Spalte **Verknüpfung** zum Normteil.

**3D-Vorschau:** Liegt eine STL oder STEP beim Normteil, zeigt der Tab **Details** sie als 3D-Vorschau — wie das Datenblatt eines Items (ziehen: drehen, Mausrad: zoomen, Doppelklick: isometrische Ansicht). Bei mehreren Modellen wählt man oben rechts die Datei; die STL steht vor der STEP. Eine STEP wird beim ersten Anzeigen einmal vernetzt, danach geht es sofort.

### In BOM verwenden

Im BOM-Dialog einer Baugruppe → Tab **⚙ Normteil** → Normteil aus der Liste wählen.

### Bestellen

Normteile lassen sich im Einkauf bestellen. Beim ersten Wareneingang legt PLM dafür automatisch
einen Lagerartikel an (siehe 16.6).

### Normteile auschecken

**⬇ Auschecken** im Normteile-Header kopiert alle Normteil-Dateien in `<checkout-verzeichnis>/normteile/`. Ordnername ist immer gleich → einmalig in Solid Edge als Suchpfad konfigurieren.

---

## 8. Freigabe-Workflow

Unter **Einstellungen → Freigabe** gibt es zwei Betriebsarten:

| Betriebsart | Für wen | Ablauf |
|---|---|---|
| **Mit Freigabe** (Standard) | Wer freigegebene Stände sperren will | DFT → REL → ECO, optional mit Prüfung REV |
| **Ohne Freigabe** | Arbeit allein, ohne Prüfschritt | Alle Revisionen bleiben Entwurf (DFT) und bearbeitbar. Eine neue Revision legt man direkt an — Dateien, Druckparameter und Stückliste werden übernommen. |

Der Rest dieses Kapitels gilt für **Mit Freigabe**.

```
DFT ──────────► REL ──► ECO ──► (neue Revision in DFT)
 │               ▲        └──► OBS (veraltet)
 └──► REV ───────┘   (nur mit Vier-Augen-Prinzip)
       └──► DFT (zurück)
```

| Status | Farbe | Bedeutung |
|--------|-------|-----------|
| **DFT** | Blau | Entwurf — frei bearbeitbar |
| **REV** | Amber | In Prüfung — gesperrt |
| **REL** | Grün | Freigegeben — gesperrt |
| **ECO** | Lila | Änderung (Engineering Change Order) — die Revision bleibt gültig und gesperrt, in einer neuen DFT wird geändert |
| **OBS** | Grau | Veraltet (Obsolete) — abgelöst, wird nicht mehr gefertigt, bleibt zur Nachverfolgung erhalten |

Die Knöpfe stehen im Tab **Revisionen** unten im Bereich **Freigabe-Workflow** und heissen **✓ Freigeben**, **⚡ ECO starten** und **Als veraltet markieren (OBS)**. Allein oder ohne Vier-Augen-Prinzip gibt man direkt aus dem Entwurf frei.

### Ein freigegebenes Teil ändern

1. Tab **Revisionen** → **⚡ ECO starten** → **ECO-Grund** eingeben (Pflicht)
2. PLM legt eine neue Revision im Entwurf an und übernimmt Dateien, Stückliste und Druckparameter.
3. In der neuen Revision ändern (Dateien ersetzen, Stückliste anpassen …)
4. **✓ Freigeben** — die bisherige Revision wird automatisch **OBS**. Gültig ist immer genau eine Revision.

Wird die neue DFT-Revision stattdessen gelöscht, kehrt das ECO automatisch auf REL zurück.

### Vier-Augen-Prinzip

Einstellungen → Freigabe → **Vier-Augen-Prinzip: Freigabe durch eine zweite Person** (wirkt ab zwei Personen): Eine Revision geht zuerst mit **→ In Review** auf REV. Freigeben darf dann nur eine andere Person mit Freigaberecht (Superuser/Admin) als die, die sie in Review gesetzt hat; wer das war, steht in den Revisionsdetails. **Admins** sind ausgenommen: sie geben auch eigene Revisionen frei, direkt aus dem Entwurf oder nach dem Review.

**In Review ist gesperrt:** Dateien, Stückliste und Druckparameter lassen sich nicht ändern — geprüft wird, was eingereicht wurde. Für Änderungen **← Zurück zu Entwurf**. Werden geänderte Dateien eingecheckt oder aus dem Checkout angehängt, geht die Revision automatisch zurück auf Entwurf (steht in der Historie).

### Prüfung vor der Freigabe

Unter **Einstellungen → Freigabe → Prüfung vor der Freigabe** wählbar, was eine Revision mitbringen muss: mindestens eine Datei (bei Baugruppen genügen stattdessen Positionen in der Stückliste), CAD-Datei, Zeichnung als PDF, Beschreibung, Klassifizierung, Gewicht (Parts; „Gewicht ignorieren“ bzw. 0 g zählt als hinterlegt, siehe 6.9). Standard: eine Datei und das Gewicht. Dazu kommen die als Pflicht markierten Eigenschaften der Klassifizierung. Fehlt etwas, steht im Datenblatt und in der Revision „Für die Freigabe fehlt noch: …“, und **✓ Freigeben** ist gesperrt.

Freigegebene oder gelieferte Items löschen nur über **Einstellungen → Datensätze löschen**.

### Änderungsanträge (ECR)

Ein Änderungsantrag hält fest, **warum** etwas geändert werden soll, bevor jemand konstruiert.
Navigation → **Änderungen** → **+ Änderungsantrag**.

- **Titel, Begründung** (warum) und **Was wird geändert**, dazu ein oder mehrere betroffene Teile mit eigener Notiz
- **Auswirkung** je Teil: in welchen Baugruppen es verbaut ist (alle Ebenen), offene Aufträge und Angebote, offene Produktion, Lagerbestand
- **Ablauf:** Offen → **Genehmigen** oder **Ablehnen** (wie Freigeben: nur Superuser und Admins) → **⚙ Umsetzen — Revisionen anlegen** legt je Teil die Revision an, in der geändert wird (freigegebene Teile per ECO, ein offener Entwurf wird weiterverwendet) → **✓ Abschliessen**
- Solange ein Antrag offen ist, zeigt das Datenblatt des Teils „In Änderung“; offene Anträge stehen auch im Dashboard

---

## 9. Checkout / Check-in

Mit Checkout werden die Dateien eines Items in einen Ordner kopiert, damit man sie im CAD
bearbeiten kann. Check-in holt die Änderungen zurück ins PLM.

### Einmalig einrichten

1. **Einstellungen → CAD & Checkout** → Ordner eintragen → **Pfad speichern**
   (nur am PLM-PC möglich). Der Pfad steht in `plm.config` (`checkout_dir=…`) und gilt nur für
   diesen PC — liegen die Daten auf einem Netzlaufwerk, hat jeder PC seinen eigenen lokalen
   Ordner (siehe 2). Leer heisst `[Datenverzeichnis]/checkout`.
2. In Solid Edge: **Tools → Options → File Locations** → Parts, Assemblies, Drafts → denselben Ordner eintragen.

### Ablauf

**Auschecken:** Item → **⬇ Auschecken** → Dateitypen wählen → **⬇ Auschecken**. Die Dateien landen in `<checkout-pfad>/<item-nummer>/` (ohne Zeitstempel, Pfad bleibt bei jedem Checkout identisch). **📂 Ordner öffnen** (oder einfach **Enter**) öffnet ihn im Dateimanager und schliesst das Fenster, **Esc** schliesst es nur.

Die Dateinamen sind fest: `<item-nummer>_<name>.<endung>`, z. B. `0028-prt-004_Bolzen.par` — ohne
Revision. Eine Baugruppe findet ihre Teile im CAD so auch nach einer neuen Revision unter
demselben Namen.

**Baugruppe auschecken:** Jedes Teil der Stückliste (alle Ebenen) wird ausgecheckt wie beim
einzelnen Auschecken — in seinen eigenen Ordner `<checkout-pfad>/<item-nummer>/` neben dem der
Baugruppe. Ein Teil liegt damit immer am selben Ort, egal ob es allein oder mit einer Baugruppe
ausgecheckt wurde, und die Verweise im CAD bleiben gültig. Virtuelle Unterbaugruppen ohne eigene
Dateien bekommen keinen Ordner, ihre Teile schon.

- Ist ein Teil schon ausgecheckt (allein oder mit einer anderen Baugruppe), bleibt sein Ordner
  unverändert — dort laufende Änderungen gehen nicht verloren. Die Meldung nach dem Auschecken
  nennt diese Teile.
- In der Übersicht **⬆ Checkouts** stehen die Teile unter ihrer Baugruppe.
- **Ein Teil zwischendurch hochladen:** Teil öffnen → **⬆ Hochladen**. Die geänderten Dateien
  kommen in PLM, der Ordner bleibt, solange die Baugruppe ausgecheckt ist (die Baugruppe verweist
  im CAD darauf). Es gelten dieselben Regeln wie beim Einchecken (Tabelle unten).
- **Baugruppe einchecken** checkt die Ordner ihrer Teile mit ein. Ausgenommen sind Teile, die auch
  allein oder mit einer anderen noch ausgecheckten Baugruppe ausgecheckt sind — sie bleiben, bis
  auch diese eingecheckt ist.

Checkouts von früher, bei denen alle Teile im Ordner der Baugruppe liegen, checken weiterhin
richtig ein: die Dateien der Teile landen in deren Revision.

**Arbeiten im CAD:** Dateien bearbeiten oder neue erstellen.

**Einchecken:** **⬆ Einchecken** am Item oder in der Übersicht **⬆ Checkouts** (dort auch **⬆ Alle einchecken**) → übernommen werden nur **geänderte** Dateien, danach wird der Ordner gelöscht (Eintrag in der Historie). Unveränderte Dateien (gleiches Änderungsdatum oder gleicher Inhalt) bleiben in PLM unangetastet — so kann nichts versehentlich überschrieben werden. Eine geänderte Datei ersetzt genau die Datei, aus der sie ausgecheckt wurde, und behält deren Namen und Platz — auch wenn ein Item mehrere Dateien gleicher Endung hat (`…_rev1.par`, `…_rev1_2.par`); beim nächsten Auschecken heisst jede wieder gleich. Eine neue Datei im Ordner kommt mit eigenem Namen dazu und ersetzt nichts. Danach fragt PLM, ob du die Arbeitszeit erfassen willst (siehe 6.14).

**Nichts geht verloren:** Bevor PLM den Ordner löscht, legt es alles, was nicht in PLM ist, in den **Papierkorb** (siehe 21) — Dateien in Unterordnern, versteckte Dateien, verworfene Änderungen und Dateien eines Items, das inzwischen gelöscht wurde. Ihr Name beginnt dort mit Datum und Uhrzeit, z. B. `2026-12-27_1430_0028-prt-001_Halter.par`; die Meldung nach dem Einchecken nennt die Anzahl. Lässt sich eine Datei nicht in den Papierkorb legen, bleibt der Ordner stehen.

Entscheidend ist der **heutige** Stand in PLM, nicht der beim Auschecken:

| Stand des Teils | Geänderte Dateien |
|---|---|
| Entwurf (DFT), auch geliefert | direkt übernommen, gleichnamige ersetzt |
| Freigegeben (REL) | Rückfrage — hochladen: die Freigabe bleibt, die Änderung kommt per ECO in eine neue Revision |
| In Review (REV) | Rückfrage — hochladen: die Revision geht zurück auf Entwurf |
| Veraltet (OBS) | Rückfrage — hochladen: neue Revision mit dem bisherigen Inhalt |

Bei der Rückfrage: **Als neue Revision hochladen**, **Änderungen verwerfen** (die geänderten Dateien kommen in den Papierkorb, in PLM bleibt der bisherige Stand) oder **Abbrechen** (der Ordner bleibt, in PLM ändert sich nichts).

**Datei noch geöffnet:** Ist eine Datei im Checkout beim Einchecken noch in einem Programm geöffnet (unter Windows meist im CAD), lässt sie sich nicht löschen. Die Änderungen sind dann trotzdem in PLM, der Ordner bleibt aber als Checkout in der Liste — die Meldung nennt die Datei. Programm schliessen und nochmals **⬆ Einchecken**: Schon Übernommenes wird nicht doppelt hochgeladen, der Ordner wird gelöscht.

**Neue Dateien:** PLM erkennt sie automatisch beim Öffnen der Checkout-Übersicht (**⬆ Checkouts**):
- Im Unterordner eines Items → **⬇ Zum Item hinzufügen**
- Im Hauptordner → **+ Als neues Item anlegen (mit Datei)** oder **+ An Item anhängen**
- Nicht gebraucht (Zwischenstand, Export, Sicherungsdatei des CAD …) → **🗑 Löschen**: legt die
  Datei nach einer Rückfrage in den Papierkorb. Die ausgecheckten Dateien eines Items
  bleiben dabei immer stehen. Nur auf dem PC, auf dem PLM läuft.

Beim Anlegen eines neuen Items wählt **Nach dem Anlegen im PLM öffnen**, ob das neue Item gleich
geöffnet wird oder ob man in der Checkout-Übersicht bleibt. PLM merkt sich die letzte Wahl.

**Mehrere PCs:** Jeder Checkout ist zusätzlich mit dem Namen des PCs in der Datenbank vermerkt.
Am Item steht dann z. B. **ausgecheckt auf LAPTOP** (auch für die Unterteile einer ausgecheckten
Baugruppe), die Checkout-Übersicht listet sie unter **Auf anderen PCs ausgecheckt**. Wer ein solches
Item hier auscheckt, wird zuerst gefragt — was dort bearbeitet wird, ist hier nicht dabei.
Eingecheckt wird an dem PC, auf dem ausgecheckt wurde. Gibt es den PC oder den Ordner dort nicht
mehr, entfernt **Vermerk entfernen** den Eintrag; Dateien werden dabei keine gelöscht. Ordner, die
auf diesem PC von Hand gelöscht wurden, trägt PLM beim nächsten Öffnen der Übersicht selbst aus.

**Aufräumen:** Dateien im Hauptordner, die schon in PLM sind (als Item angelegt oder angehängt), bleiben zunächst liegen — falls eine Baugruppe im CAD noch auf sie verweist. Die Checkout-Übersicht listet sie unter „… sind schon in PLM“; **🧹 Aufräumen** löscht sie. Gelöscht wird nur, was inhaltlich gleich in PLM liegt (Prüfsumme). Ebenso räumt es **liegen gebliebene Ordner früherer Check-ins** weg (📁 in der Liste): Ordner mit der Nummer eines Items, aber ohne laufenden Checkout, deren Dateien alle schon in PLM sind oder die leer sind. Geänderte oder unbekannte Dateien, eigene Ordner und die Ordner aktiver Checkouts bleiben.

**Produktionsordner:** «📂 Druckdateien» im Produktionsauftrag legt je Auftrag einen Ordner unter `Produktion` an; **🧹 Aufräumen** löscht die mit unveränderten Druckdateien, die mit eigenen Dateien nur über **Produktionsordner leeren…** (siehe 12).

**Slicer-Ordner:** «Im Slicer öffnen» legt Arbeitskopien in den Ordner `Slicer` im Checkout-Verzeichnis.
Unveränderte Arbeitskopien und alles, was inhaltlich schon in PLM liegt, löscht **🧹 Aufräumen** mit.
Was der Slicer dort selbst gespeichert hat (G-Code, Slicer-Projekte mit angeordneten Teilen), ist
nicht in PLM und bleibt. Die Übersicht listet es separat; **Slicer-Ordner leeren…** legt nach einer
Rückfrage mit allen Dateinamen auch diese Dateien in den Papierkorb — nur am PC, auf dem PLM läuft. Unterordner bleiben.

**Auschecken in einen vorhandenen Ordner:** Liegt im Ordner eines Items schon eine Datei mit demselben
Namen (Ordner ohne laufenden Checkout, z. B. ein Rest oder von Hand angelegt), überschreibt PLM sie nicht
einfach: Hat PLM ihren Inhalt nicht, kommt sie vorher in den Papierkorb.

---

## 10. Angebote & Kostenkalkulation

### Angebot anlegen

Ein Angebot ist die erste **Phase eines Auftrags** — kein eigener Datensatz. Navigation → Aufträge → **+ Auftrag** mit Status **Angebot**, beim Kunden **⋯ → + Angebot** oder in der Befehlszeile `AN+`.

Felder: Bezeichnung (Pflicht), Kunde, Angebotsdatum, **Gültig bis**, Gesamtrabatt (%), Zahlungsbedingungen, MwSt. (%), geschätzte Stunden, **Ansprechpartner**, Notizen. Vorgaben kommen aus Einstellungen → Belege & Preise — bei einem neuen Angebot auch das Datum „Gültig bis“ (heute + „Angebot gültig (Tage)“).

Phasen: `Angebot → Bestätigt → Geliefert → Fakturiert` (oder `Angebot → Abgelehnt`)

- **📄 Angebot PDF** — druckt das Angebot
- **✓ Angebot angenommen** — gleiche Nummer, gleiche Positionen, die Phase wechselt auf Bestätigt
- **Abgelehnt** — schliesst das Angebot ab

### Position hinzufügen mit Kalkulation

**+ Position** öffnet das Positions-Modal:

1. **PLM-Item verknüpfen** — suche nach Item-Nummer oder Name
2. **Rohmaterial wählen** — bei mehreren aktiven Lots erscheint ein Picker zur Lot-Auswahl
3. **Arbeitszeit pro Stk (h)** — geschätzte Stunden pro Stück
4. **Drucker + Druckzeit pro Stk (h:min)** — für Druckkosten. Eingabe wie in der Zeiterfassung:
   `1:30`, `1h30`, `90 min` oder `1.5` (Stunden). Leer rechnet PLM mit der Druckzeit aus der .3mf.
   Ebenso in der Preiskalkulation am Teil und in der Produktion (Druckzeit, Druckdauer)
5. **Rüstzeit (h)** — Drucker vorbereiten, Platten einrichten, Slicen: zählt **einmal** für die
   ganze Position, nicht pro Stück. Bei mehreren Platten die Rüstzeit aller Platten zusammen eintragen.
6. System zeigt **Kostenaufstellung** live (pro Stück):
   - Material: `Bauteilgewicht × (Rohmaterialpreis / Rohmaterialgewicht)`
   - Arbeitszeit: `Stunden × Stundenansatz`
   - Rüstzeit: `Stunden × Stundenansatz ÷ Menge` — je grösser die Serie, desto weniger pro Stück
   - Druckzeit: `Stunden × Drucker CHF/h`
7. **Als Preis übernehmen** — kalkulierten Preis als Einzelpreis setzen
8. **Konstruktion verrechnen (h)** — die Konstruktionszeit, die am verknüpften Teil erfasst ist
   (Tab **Zeiten** am Teil, bei Baugruppen samt Stückliste), steht darunter: *⏱ Am Teil erfasst:
   3 h*. **Übernehmen** trägt sie ins Feld; die Stunden lassen sich anpassen — verrechnet wird, was
   im Feld steht, zum Standard-Stundensatz (der Betrag steht daneben). Beim Speichern wird daraus
   eine eigene **Konstruktionsposition**, verknüpft mit dem Teil (Soll/Ist siehe 11). Gibt es sie im
   Auftrag schon, zeigt das Feld ihre Stunden, und eine Änderung passt diese Position an statt eine
   zweite anzulegen; das Feld leeren entfernt sie nach einer Rückfrage. Geht auch beim Bearbeiten
   einer bestehenden Position.
9. Beschreibung, Menge, Einheit, Rabatt (%) prüfen → speichern

Ohne Kalkulation: nur Beschreibung, Menge und Einzelpreis ausfüllen.

> Item und Rohmaterial müssen beide ein Gewicht hinterlegt haben, sonst erscheint eine Warnmeldung.

### BOM kalkulieren (Baugruppen)

**📦 Aus BOM kalkulieren** (im Auftrag, Tab Positionen — auch in der Angebotsphase) — wähle eine Baugruppe, alle BOM-Teile werden als einzelne Positionen mit automatischen Kosten übernommen (**✓ Alle als Positionen übernehmen**).

---

## 11. Aufträge

Navigation → Aufträge → **+ Auftrag**

Status: `Angebot → Bestätigt → Geliefert → Fakturiert`, ohne vorheriges Angebot ab `Entwurf`; dazu `Abgelehnt` und `Storniert`

**Auftragsliste** — oben rechts umschalten zwischen **▤ Nach Stand** und **☰ Liste**
(die Wahl bleibt pro Person gespeichert):
- **Nach Stand** gruppiert nach dem, was als Nächstes zu tun ist, in dieser Reihenfolge:
  **In Arbeit** (Entwurf, Bestätigt) · **Geliefert — zu fakturieren** · **Fakturiert — Zahlung offen** ·
  **Offene Angebote** · **Abgeschlossen** (bezahlt) · **Abgelehnt / Storniert**.
  Jede Gruppe zeigt Anzahl, Summe und wie viele Termine überschritten sind (⚠). Innerhalb der Gruppe
  steht das Dringendste oben: In Arbeit und Geliefert nach Liefertermin, Zahlung offen nach
  Fälligkeit, Angebote nach «gültig bis» (abgelaufene danach), Abgeschlossen neueste Zahlung zuerst.
  Klick auf die Gruppenzeile klappt sie zu oder auf; Abgeschlossen und Abgelehnt/Storniert sind
  anfangs zugeklappt. Beim Suchen oder Filtern sind alle Gruppen offen.
- **Liste** zeigt alle Aufträge ohne Gruppen; Klick auf einen Spaltenkopf sortiert danach
  (nochmals Klick: umgekehrt). Leere Werte stehen immer unten.
- Die Spalte **Als Nächstes** sagt pro Auftrag, was ansteht — derselbe Schritt wie der Knopf im
  Ablauf oben im Auftrag (siehe unten):

  | Stand | Als Nächstes |
  |---|---|
  | Angebot | **Zusage abwarten**, nach «gültig bis» gelb **Nachfassen** |
  | Entwurf | **✓ Auftrag bestätigen** (ohne Positionen: **Positionen erfassen**) |
  | Bestätigt, offene Konstruktion, noch keine Produktion | **📐 Konstruieren** |
  | Bestätigt, keine Produktion | **🔧 Produktion anlegen** — **🚚 Liefern**, wenn nichts zu fertigen ist (nur Konstruktion oder alles «Nicht in die Produktion») |
  | Produktion geplant / läuft / hergestellt | **▶ Produktion starten** / **⚙ In Produktion** (bei mehreren «1 von 2 hergestellt») / **🚚 Liefern** |
  | Geliefert | **📄 Rechnung stellen** |
  | Fakturiert | **Zahlung abwarten**, nach der Fälligkeit rot **Zahlung mahnen** |

  Blau heisst: du bist dran; grau: wartet auf andere. Darunter in Gelb, was sonst noch offen ist:
  Positionen, die in der Produktion fehlen, und offene Konstruktionspositionen. In der **Liste**
  sortiert ein Klick auf den Spaltenkopf nach dem Stand im Ablauf.
- Die Spalte **Termin** zeigt je nach Stand Liefertermin, «gültig bis», Fälligkeit oder das
  Zahlungsdatum; rot mit ⚠, wenn er überschritten ist.

**Tabs im Auftrag:** **Positionen**, **Produktion**, **Zeiten**, **Details**, **Nachkalkulation**, **Verlauf**.

**Teil öffnen:** Ist eine Position mit einem PLM-Teil verknüpft, steht dessen Nummer blau vorne in
der Beschreibung. Ein Klick auf die Nummer öffnet das Teil; ein Klick daneben bearbeitet wie bisher
die Position. Dasselbe gilt für die Positionen in der Produktion.

**Nachkalkulation** — hat sich der Auftrag gelohnt? Oben **Erlös netto** (ohne MwSt., nach allen
Rabatten, mit verrechneter Arbeitszeit), **Kosten** und **Marge** (in % vom Erlös), jeweils mit dem
Plan darunter. Die Tabelle zeigt pro Position Erlös, Kosten Plan, Kosten Ist und Marge:
- **Kosten Plan** = Kalkulation der Position (Material, Druck, Arbeit, Rüstzeit) × Menge.
- **Kosten Ist** kommt aus der Produktion: **effektiv**, wo dort effektive Werte erfasst sind
  (Druckzeit, Filament, Arbeitszeit), sonst **Plan Produktion**; ohne Produktionsauftrag der Plan.
  Produktionspositionen ohne eigene Auftragsposition (z. B. eine Zusatzfarbe) stehen als eigene Zeile. Wurde eine Position direkt in der Produktion erfasst und gehört zu einer Auftragsposition ohne Produktion (gleiches Teil, ohne Teil gleiche Bezeichnung), zählt sie bei dieser Auftragsposition — nicht als Zusatzzeile ohne Erlös.
- **Konstruktion:** Soll = offerierte Stunden, Ist = am verknüpften Teil oder Projekt gebuchte Zeit.
- **Arbeitszeit am Auftrag:** alle im Tab **Zeiten** gebuchten Stunden, verrechenbar oder nicht.
- Zeit kostet den Satz der Person, sonst den Standard-Stundensatz; Material den letzten Einkaufspreis.
- Solange der Auftrag nicht geliefert ist, steht **Vorläufig** darüber. Ist Arbeitszeit sowohl in der
  Produktion als auch am Auftrag erfasst, weist ein Hinweis darauf hin — beides zählt, dieselbe
  Arbeit also nur an einem Ort erfassen.

**Projekt:** Im Auftrag unter **Projekt** suchen (Nummer, Name oder Kunde) und wählen. Ist noch
kein Kunde eingetragen, kommt der des Projekts mit. Das Projekt steht oben neben der Nummer
(📁, Klick öffnet es), in **Details** und in der Auftragsliste unter der Bezeichnung; die Suche
der Liste findet Aufträge auch über das Projekt. Beim **⧉ Duplizieren** bleibt es.

**Auftrag erhalten, jetzt konstruieren:**
1. Auftrag oder Angebot anlegen, in **Notizen** festhalten, was zu tun ist
2. **Details** → **📁 Projekt anlegen**: PLM schlägt Bezeichnung, Kunde und die Notizen als
   Beschreibung des Projekts vor. Nach dem Anlegen ist der Auftrag damit verknüpft.
3. Unterlagen des Kunden im Projekt unter **Dokumente** ablegen, dann konstruieren und freigeben
4. Die freigegebenen Teile als Positionen in den Auftrag übernehmen, weiter wie gewohnt

Umgekehrt geht es aus dem Projekt: Tab **Aufträge** → **+ Auftrag** oder **+ Angebot**.

**Konstruktionsposition** — wenn die Konstruktion kein eigenes Projekt bekommt: Tab
**Positionen** → **📐 + Konstruktion**.
- **Titel** (Pflicht) und **Was ist zu konstruieren?**: Anforderungen, Masse, Vorgaben des Kunden.
  Die Beschreibung ist nur intern. Sie erscheint nicht auf Angebot, Rechnung oder in der Produktion.
- **Stunden (geschätzt)** und **Verrechnen**: angehakt steht die Position mit Titel, Stunden und
  **Stundensatz** (vorgeschlagen: Standard-Stundensatz) auf Angebot und Rechnung. Nicht angehakt
  ist sie nur eine Gedankenstütze im Auftrag, ohne Preis («nur intern»).
- In den Produktionsauftrag geht eine Konstruktionsposition nie.
- **Erledigt** abhaken mit dem Kästchen vor dem Titel. Offene Konstruktionspositionen laufender
  Aufträge (nicht in Angeboten) stehen im Dashboard unter **Zu erledigen** (KONSTRUKTION):
  rot nach dem Liefertermin, gelb in der Woche davor. Beim **⧉ Duplizieren** sind sie wieder offen.
- **Soll/Ist:** Unter **Zeit gebucht an** das Bauteil, die Baugruppe oder das Projekt wählen, an dem du
  die Konstruktionszeit erfasst. Neu ist das Projekt des Auftrags vorgeschlagen. Die Position zeigt
  dann **Soll** (die offerierten Stunden) und **Ist** (dort gebuchte Zeit: bei einer Baugruppe samt
  Stückliste, beim Projekt samt allen Teilen und der Zeit direkt am Projekt), mit Balken; über dem
  Soll wird das Ist gelb.
  - **Ist übernehmen** setzt die Stunden der Position auf das Ist — so kommt die effektive
    Konstruktionszeit auf die Rechnung, zum Stundensatz der Position. Das Soll bleibt gespeichert.
    Kommt danach weitere Zeit dazu, erscheint der Knopf wieder.
  - **Zurück auf Soll** verrechnet wieder die offerierten Stunden.
  - Solange das Ist nicht übernommen ist, sind geänderte Stunden das neue Soll; danach bleibt das
    Soll, auch wenn die Stunden von Hand geändert werden.
  - Typischer Ablauf: Angebot mit Konstruktionsposition (Soll), Zeit am Bauteil erfassen, vor der
    Rechnung **Ist übernehmen**, mit ✓ abhaken. Nichts löschen: Ohne die Position würde die
    Konstruktion nicht verrechnet — Zeit am Bauteil kommt nie auf eine Rechnung.

**Konstruktionsplanung** — Tab **Konstruktion** unter **Aufträge**: was an Konstruktion noch
ansteht und bis wann das reicht, z. B. um bei einer Offerte einen Termin zu nennen.
- **Zeit für Konstruktion pro Woche** — wie viele Stunden du pro Woche konstruierst (Vorschlag 20,
  nur Admins ändern). Danach rechnet die Seite alle Termine.
- **Rest** jeder offenen Konstruktionsposition = **Soll** − **Ist** (siehe Soll/Ist). Ohne verknüpftes
  Bauteil oder Projekt zählt das ganze Soll. Liegt das Ist über dem Soll, steht **über Soll** — die
  Position bleibt offen, bis du sie abhakst.
- Eingeplant werden zuerst die **Aufträge** (nach Liefertermin), danach die **offenen Angebote**,
  Montag bis Freitag mit gleichmässig verteilten Wochenstunden. **Fertig ca.** zeigt pro Position,
  wann sie erledigt wäre; rot mit ⚠, wenn das nach dem Liefertermin ist. Abgelaufene Angebote
  stehen unten und werden nicht eingeplant.
- Oben: **Offen in Aufträgen** (Stunden und Wochen), **Ausgelastet bis**, **In offenen Angeboten**
  und **Neues frühestens ab** — der erste freie Tag nach den laufenden Aufträgen.
- **Neue Offerte abschätzen:** geschätzte Stunden eingeben → wann sie fertig wäre, nach den
  laufenden Aufträgen und falls auch alle offenen Angebote kommen.
- Klick auf eine Zeile öffnet den Auftrag. Sind zwei Positionen mit demselben Bauteil oder Projekt
  verknüpft, zählt dessen Zeit bei beiden als Ist.
- Die geschätzte **Arbeitszeit** im Kopf des Auftrags zählt hier nicht, nur Konstruktionspositionen.

**Kopf des Auftrags:** oben Nummer, Kunde (Klick öffnet ihn) und Projekt, darunter Bezeichnung und
Status. Rechts **PDF** (Angebot, Auftrag oder Rechnung — je nach Stand) und der **nächste Schritt**
als Hauptknopf (siehe unten); alles andere steht im Menü **⋯**: Bearbeiten, Duplizieren,
Projekt anlegen, die einzelnen PDFs, Bon, Abgelehnt und Löschen.

| Knopf | Funktion |
|---|---|
| **✏️ Bearbeiten** | Kopfdaten ändern (Kunde, Daten, Rabatt, MwSt. …) |
| **+ Position** | Position hinzufügen (siehe 10) |
| **Abgelehnt** | nur im Entwurf: der Kunde hat den Auftrag abgelehnt (Status Abgelehnt) |
| **📄 Auftrag PDF** | Auftrag zum Bestätigen an den Kunden: Positionen, geschätzte Arbeitszeit, Rabatt und Total, unten ein Feld zum Ankreuzen **Auftrag bestätigt** / **Auftrag abgelehnt** mit Ort, Datum und Unterschrift. Erfasste Zeiten stehen nicht darauf. Bestätigt der Kunde → **✓ Auftrag bestätigen**; lehnt er ab → **Abgelehnt** (Knopf bei Entwürfen) |
| **📄 Rechnung PDF** | Rechnung drucken; danach bietet PLM **Als fakturiert markieren** an |
| **🖶 Bon** | Quittung auf dem Thermodrucker: alle Positionen mit Preis und Rabatt, Zwischentotal, Auftragsrabatt, Arbeitszeit, MwSt. und Total — dieselben Beträge wie auf der Rechnung |
| **🔧 Produktionsauftrag anlegen** | Produktionsauftrag zum Auftrag anlegen; bearbeitet wird er im Tab **Produktion** (mehrere für Teillieferungen möglich) |
| **📦** an einer Position | Bestand im Lager abbuchen (nur wenn genügend Bestand). Mit **Produktion überspringen** (vorgewählt bei der vollen Menge) kommt die Position in einen Produktionsauftrag, der gleich auf **Hergestellt** steht und **📦 Aus Lager** heisst — Lieferschein und **🚚 Liefern** wie sonst, Rohmaterial wird nicht nochmals abgebucht. Weitere Positionen aus dem Lager kommen in denselben; **🔧 Produktionsauftrag anlegen** übernimmt sie nicht mehr. Nur solange die Position in keinem Produktionsauftrag steht |
| **⧉ Duplizieren** | Kopie des Auftrags mit allen Positionen anlegen |
| **🗑 Löschen** | nur im Status Entwurf; andere nur über **Einstellungen → Datensätze löschen**. Produktionsaufträge dazu bleiben erhalten (ohne Auftrag) — sie halten fest, was an wen geliefert wurde |

**Ablauf oben im Auftrag:** Über allen Reitern steht, wo der Auftrag steht — *Angebot › Bestätigt › In Produktion › Hergestellt › Geliefert › Fakturiert › Bezahlt* (erledigt grün, der laufende Schritt blau, Übersprungenes durchgestrichen, z. B. ohne Angebot oder ohne Produktion). Rechts der Knopf für den nächsten Schritt:

| Stand | Knopf |
|---|---|
| Angebot | **✓ Angebot angenommen** |
| Entwurf | **✓ Auftrag bestätigen** |
| Bestätigt, keine Produktion | **🔧 Produktionsauftrag anlegen** — gibt es nichts zu fertigen (nur Konstruktion), gleich **🚚 Liefern** |
| Produktion geplant | **▶ Produktion starten** — alle Produktionsaufträge auf *In Produktion* |
| In Produktion | **✓ Hergestellt** — alle auf *Hergestellt* (bei mehreren steht „1 von 2 hergestellt“) |
| Alles hergestellt | **🚚 Liefern** — Auftrag und Produktion geliefert, Materialabzug |
| Geliefert | **📄 Rechnung erstellen** |
| Fakturiert | **✓ Bezahlt** |

Fehlt eine Position des Auftrags in der Produktion, steht darunter ein Hinweis (siehe 12).

**Der Status läuft mit:**
- Produktionsauftrag anlegen → der Auftrag wird **Bestätigt**
- letzter Produktionsauftrag geliefert → der Auftrag wird **Geliefert**
- Auftrag geliefert → seine noch nicht gelieferten Produktionsaufträge werden **Geliefert**
- Rechnung gedruckt → PLM bietet **Fakturiert** an

**Zahlung der Rechnung:** Wird ein Auftrag **Fakturiert**, setzt PLM das Rechnungsdatum (heute) und die Fälligkeit aus den Zahlungsbedingungen („30 Tage netto“ → in 30 Tagen, „sofort“ → heute, sonst 30 Tage). Oben im Tab **Positionen** steht dann **Rechnung an Kunde** mit Betrag (wie auf der Rechnung) und **✓ Heute bezahlt**; Rechnungsdatum, Fällig am und Bezahlt am lassen sich dort ändern. In der Auftragsliste steht neben dem Status **bezahlt**, **fällig …** oder rot **überfällig**; die Auswahl **Alle Zahlungen** in der Filterzeile zeigt nur **Offen (nicht bezahlt)** — samt überfälligen —, nur **Überfällig** oder nur **Bezahlt**. Das Dashboard listet **Offene Rechnungen**, die fälligsten zuerst; **Liste →** öffnet die Aufträge gleich mit dem Filter „offen“.

**Beträge und Rundung:** Preise, Kosten und Zwischensummen stehen auf den Rappen genau — unter 1 Franken bei Bedarf mit bis zu 4 Stellen (z. B. ein Normteil zu CHF 0.035). Auf 5 Rappen gerundet wird nur der zu bezahlende Betrag: das Total des Auftrags, der Gesamtbetrag der Rechnung und das Total auf dem Bon.

**Preise und Rabatte laufen mit:** Der Produktionsauftrag übernimmt Preis und Rabatt jeder Position und den Rabatt des ganzen Auftrags. Wird im Auftrag später ein Preis oder Rabatt geändert, ändert er sich auch im Produktionsauftrag (Eintrag im Verlauf). In der Produktion steht der Preis nach Rabatt, darunter der Listenpreis durchgestrichen mit den Rabatten; auch die Belege rechnen mit dem Preis nach Rabatt. Ein in der Produktion geänderter Preis geht zurück in den Auftrag, der Rabatt wird nur im Auftrag geändert. Auch das **Material** folgt dem Auftrag: Wird es dort geändert, wechselt es im Produktionsauftrag mit (eine Lot-Nr. des alten Materials fällt weg) — solange dort noch kein Material abgebucht und nichts geliefert ist. Ein in der Produktion gewähltes Material bleibt, bis das Material im Auftrag wieder geändert wird.

**Zeit erfassen** — Tab **Zeiten** → **+ Eintrag** (wie 6.14, mit Person). Mit **Zeit verrechnen**
kommt der Eintrag als Position auf die Rechnung, zum **Standard-Stundensatz** (Kundensatz), nicht zum
Satz der Person — der ist intern und rechnet die Kosten. Satz und Betrag stehen beim Eintrag in der
Spalte **Verrechnen**, oben die Summe. Ohne Standard-Stundensatz kommt die Zeit nicht auf die
Rechnung — PLM weist im Tab darauf hin. Der Produktionsauftrag übernimmt den Satz mit
**Verrechenbare Zeiten übernehmen**.

**Rabatt auf die Arbeitszeit:** Der Gesamtrabatt des Auftrags gilt auch für die Arbeitszeit — für
die geschätzten Stunden im Kopf und für die verrechenbaren Zeiten. Bei 100 % Rabatt kostet auch die
Arbeitszeit nichts. Rechnung, Auftrags-PDF, Bon und der Tab **Zeiten** zeigen die Zeile
„Rabatt … auf Arbeitszeit“. Der Rabatt einer einzelnen Position gilt nur für diese Position.

---

## 12. Produktion

Navigation → **Produktion** — Liste der Produktionsaufträge (`LS-…`). **Alle** (Standard) zeigt alle, **Eigenständig** nur die ohne Auftrag. Produktionsaufträge zu einem Auftrag bearbeitest du im Auftrag unter **Produktion**; ein Klick in der Liste springt dorthin.

**Neuer Produktionsauftrag (ohne Auftrag):** **+ Produktionsauftrag** → Bezeichnung, Kunde (Name oder Nummer suchen, sonst als Freitext), Lieferdatum, Herstellungsdatum, Status.

Status: `Geplant → In Produktion → Hergestellt → Geliefert`

| Status | Bedeutet |
|---|---|
| **Geplant** | angelegt, noch nicht begonnen — nur in diesem Status lässt er sich löschen |
| **In Produktion** | wird gerade gedruckt oder gefertigt |
| **Hergestellt** | gefertigt, wartet auf Abholung oder Versand |
| **Geliefert** | beim Kunden — merkt sich die gelieferten Revisionen und bietet den Materialabzug an (12.3, 12.4) |

**Geliefert kommt mit dem Auftrag:** Wird ein Auftrag auf **Geliefert** gesetzt (Status oder Bearbeiten), werden alle seine noch nicht gelieferten Produktionsaufträge mitgeliefert — mit Lieferdatum und fixierten Revisionen; der Materialabzug wird danach für jeden der Reihe nach angeboten. Einzeln auf Geliefert setzen geht weiterhin, z. B. bei einer Teillieferung; sind alle Produktionsaufträge geliefert, wird der Auftrag **Geliefert**.

Tabs: **Positionen**, **Details**, **Rückverfolgung**, **Verlauf**.

**Kopf:** rechts **Lieferschein** (PDF) und der nächste Schritt als Hauptknopf (**▶ Produktion starten**, **✓ Hergestellt**, **🚚 Liefern**); im Menü **⋯** **✏️ Bearbeiten**, **📂 Druckdateien** und — nur solange er geplant ist — **🗑 Löschen**.

**Board:** Oben rechts **☰ Liste | ▦ Board** (wird pro Person gemerkt). Das Board ist ein Kanban mit den Spalten **Geplant**, **In Produktion**, **Hergestellt** und **Geliefert** (letzte 14 Tage), die fälligsten oben. Eine Karte ziehen oder mit **‹ ›** verschieben ändert den Status; in **Geliefert** werden die Revisionen fixiert und der Materialabzug angeboten — wie in der Liste. Suche, Alle/Eigenständig und Datum filtern auch das Board.

**Auftrag und Produktion bleiben gleich:**
- **Positionen, die später in den Auftrag kommen**, fehlen in der Produktion. Der Reiter **Produktion** im Auftrag meldet sie: **⬇ In … übernehmen** (in den gewählten Produktionsauftrag, solange er nicht geliefert ist), **＋ Als eigener Produktionsauftrag** (nur mit diesen Positionen) oder **Nicht in die Produktion** (z. B. Versand, Montage — danach erscheint der Hinweis für sie nicht mehr). Schneller geht es oben im Reiter **Positionen** mit **Nachtragen**: Steht dasselbe Teil schon direkt erfasst in der Produktion, wird es nur verknüpft; die übrigen kommen in den offenen Produktionsauftrag, ohne offenen in einen neuen. Eine in der Produktion neu erfasste Position verknüpft PLM von selbst mit der Auftragsposition desselben Teils, die noch in keiner Produktion steht.
- **Liefertermin:** Ändert er sich im Auftrag, ziehen die Produktionsaufträge nach, die noch den alten (oder keinen) Termin haben und nicht geliefert sind. Ein eigens gesetzter Termin bleibt.
- Preis, Rabatt und Material laufen wie bisher mit (siehe 11).
- **Menge:** Ändert sich die Menge einer Auftragsposition, kommt die Differenz in die verknüpfte Produktionsposition
  (bei mehreren in die neuste offene). Eine bewusst andere Menge in der Produktion, z. B. Reserve, bleibt so erhalten:
  Produktion 17 statt 15, Auftrag 15 → 20 ergibt 22. Nicht angepasst wird eine Position, die schon geliefert ist, deren
  Material abgebucht ist oder die aus dem Lager kam — eine Meldung sagt das beim Speichern.
- **Mengen weichen ab:** Stimmt die Menge im Auftrag nicht mit der Summe in der Produktion überein, meldet das der
  Ablauf oben im Auftrag und der Reiter **Produktion** mit beiden Zahlen. **Menge übernehmen** bringt die Produktion auf
  die Menge des Auftrags. Steht der Grund daneben (z. B. „schon geliefert“), geht das nicht — dann bei Bedarf
  **＋ Produktionsauftrag** für den Rest anlegen.
- **Teile nicht freigegeben:** Ab **Bestätigt** meldet der Ablauf oben im Auftrag **⚠ … Teile sind nicht
  freigegeben** mit ihren Nummern — auch Unterteile von Baugruppen, ohne Freitext- und Konstruktionspositionen.
  Ein Klick auf eine Nummer öffnet das Teil zum Freigeben; zurück im Auftrag ist es aus der Liste verschwunden.
  So lässt sich alles freigeben, bevor die Produktion beginnt (siehe 12.3).

### 12.1 Position hinzufügen

**+ Position**:
- **PLM-Item** verknüpfen
- **Rohmaterial** und **Lot-Nr.** — woraus das Teil gedruckt wird (statt Farbe in die Notiz). Zur Wahl stehen die Lots mit Restbestand, die älteste zuerst; die Lot-Nr. kann auch offen bleiben und erst beim Liefern gewählt werden. Das Rohmaterial füllt die manuellen Druckparameter vor (Material, Farbe, Temperaturen) und bietet den Einkaufspreis an. Kommt die Position aus einem Auftrag, ist das Rohmaterial der Auftragsposition schon eingetragen. Ist das Material abgebucht (12.4), stehen Rohmaterial und Lot-Nr. fest
- **3MF-Import** oder manuelle Druckparameter (Schichthöhe, Füllung, Stützen, Düse, Temperaturen, Filamentgewicht, Druckdauer in h:min)
- **Drucker** und **Düse** separat wählen
- **Effektive Herstellung** — was die Position wirklich gebraucht hat, als **Total für alle Stück**:
  **Druckzeit (h:min)**, **Filament (g)** und **Arbeitszeit (h)** (Rüsten, Entfernen, Nacharbeit). Darunter steht der
  Wert pro Stück und der Plan. Leer gilt der Plan (Druckparameter der Position, sonst des Teils). Die Werte lassen
  sich jederzeit ändern, auch nach der Lieferung; jede Änderung steht im Verlauf.

Fertigungs- und Kundenhinweise des Items (siehe 6.7) stehen an der Position. Rohmaterial und Lot-Nr. stehen als 🧵-Chip in der Zeile, auf dem Lieferschein, auf den Etiketten und auf dem Vollbeleg.

**Geslicte 3MF (Bambu Studio, OrcaSlicer):** Ist die Datei nach dem Slicen gespeichert, liest **3MF Import**
Druckzeit, Filament pro Farbe und die Anzahl Teile auf der Platte. PLM rechnet auf die Menge der Position um:
8 Teile auf der Platte, 6 h 30 min, 184 g → bei 40 Stück **32.5 h** und **920 g**. Ändert sich danach die Menge,
rechnen die Werte aus der 3MF mit; einen von Hand geänderten Wert lässt PLM stehen. Bei Mehrfarbendruck stehen die
Gramm pro Farbe an der Position (🎨). Abgezogen wird das Total vom Rohmaterial der Position — mehrere Rohmaterialien
pro Position gibt es noch nicht. Eine 3MF ohne Slicing-Ergebnis liefert nur die Druckparameter; aus PrusaSlicer
geht es, wenn der G-Code in der Datei steckt. Lädst du eine geslicte 3MF an der **Revision** hoch, kommen Druckdauer
und Filamentgewicht **pro Stück** (Platte ÷ Teile) in die Druckparameter des Teils — wie die übrigen Werte nur in
leere Felder.

**Wo die effektiven Werte gelten:**
- **Materialabzug** (12.4): das erfasste Filament, vor allen geplanten Werten.
- **Position:** grüne Zeile **Effektiv** mit Zeit, Filament, Arbeit und **Herstellkosten** (gesamt und pro Stück):
  Filament × Preis der letzten Lieferung des Rohmaterials, Druckzeit × Druckerkosten pro Stunde, Arbeitszeit ×
  Standard-Stundensatz. Was nicht erfasst ist, kommt aus dem Plan. Der Drucker kommt aus den Druckparametern der
  Position — auch wenn sein Name nur im Profil der 3MF steckt („P1S“ in „Bambu Lab P1S 0.4 nozzle“) —, sonst aus der
  Auftragsposition, sonst der einzige angelegte. Findet PLM keinen, steht **⚠ Druckzeit ohne Druckerkosten** da.
  Bei mehreren Positionen steht darunter das Total des Produktionsauftrags.
- **Kalkulation** (17): **Ø Herst.-kosten** rechnet mit den effektiven Kosten, sobald ein Produktionsauftrag des
  Teils welche hat (**Ist**, Tooltip mit Stückzahl und Plan), sonst mit der Schätzung aus den Aufträgen.

### 12.2 Drucken

| Knopf | Ergebnis |
|---|---|
| **📄 Lieferschein** | alle Positionen mit Revision, Druckparametern, Rohmaterial, Kundenhinweisen und Unterschriftsfeldern |
| **🏷 Etiketten** | ein Etikett pro Position mit Kurzcode und QR-Code, für Beutel oder Kiste. 24 Etiketten pro Bogen; **Erstes freies Etikett auf dem Bogen** erlaubt, einen angebrauchten Bogen weiterzuverwenden |
| **🖶** / **🖶≡** an einer Position | Kurzbeleg / Vollbeleg mit Druckparametern auf dem Thermodrucker |
| **🖶 Alle kurz** / **🖶 Alle mit Parametern** | Belege für alle Positionen auf dem Thermodrucker |

### 12.3 Gelieferter Stand

Jede Position mit PLM-Item zeigt neben der Item-Nummer ihre Revision:

| Kennzeichen | Bedeutung |
|---|---|
| `rev2` (blass) | folgt automatisch der aktiven Revision |
| `🔒 rev1` | fest gewählt bzw. geliefert |
| `↑rev3` | inzwischen gibt es eine neuere Revision |
| `3 Teile` | gelieferte Baugruppe mit festgehaltener Struktur |

- **Vor der Lieferung:** Klick auf das Kennzeichen → „Automatisch“ oder „Fest auf Revision“ wählen.
- **Beim Status „Geliefert“** fixiert PLM die Revision jeder Position, bei Baugruppen zusätzlich die Revision jedes Unterteils.
- **Festgehalten wird ein Stand nur durch die Freigabe.** Die Lieferung merkt sich, welche Revision geliefert wurde, sperrt sie aber nicht. Eine freigegebene Revision ist ohnehin unveränderlich; im Item steht **Geliefert** mit den Lieferscheinen. Ein gelieferter **Entwurf** bleibt änderbar — im Item steht **Geliefert ohne Freigabe**: Was geliefert wurde, lässt sich danach nicht mehr genau nachvollziehen. Löschen lässt sich eine gelieferte Revision nicht.
- **Nicht freigegebene Teile in der Fertigung:** Der Produktionsauftrag (auch Tab **Produktion** im Auftrag) zeigt oben **⚠ … nicht freigegeben** mit allen Teilen im Entwurf oder in Review, auch Unterteilen von Baugruppen. **📂 Druckdateien** fragt dann nach; **Trotzdem ausgeben** übersteuert das bewusst und steht im Verlauf des Produktionsauftrags.
- **Nach der Lieferung:** Klick auf das Kennzeichen zeigt den gelieferten Stand mit Struktur; eine falsch erfasste Revision lässt sich dort korrigieren.
- **Status zurück** (z. B. auf „Hergestellt“): automatisch fixierte Positionen folgen wieder der aktiven Revision, von Hand gewählte bleiben.
- Item → Tab **Aufträge** listet alle Produktionsaufträge mit ihrem Stand, auch Lieferungen als Teil einer Baugruppe. So lässt sich beantworten, welcher Kunde welchen Stand hat.

### 12.4 Materialabzug beim Abschliessen

Wird ein Produktionsauftrag auf **Geliefert** gesetzt, rechnet PLM das verbrauchte Rohmaterial vor
und zeigt eine Aufstellung. Das Gewicht kommt aus dem effektiven Filament der Position (12.1),
sonst aus dem Filamentgewicht der Position, sonst aus den Druckparametern des Items, sonst aus dem Teilgewicht.

- Mengen und Lot sind im Dialog korrigierbar; vorgeschlagen ist die Lot-Nr. der Position, sonst das älteste Lot.
- Vorgeschlagen wird nur, was Rohmaterial hat; für die Umrechnung in Spulen braucht das Rohmaterial ein **Gewicht** (volle Spule, z. B. 1000 g).
- **Abbuchen** bucht vom Lot ab, **Nicht abbuchen** lässt alles unverändert.
- Positionen ohne Gewicht werden getrennt aufgeführt und nicht gebucht.
- Pro Produktionsauftrag wird nur einmal abgebucht.

**📂 Druckdateien:** Im Produktionsauftrag (Produktion oder Tab **Produktion** im Auftrag) kopiert
**📂 Druckdateien** die Dateien aller Teile in einen Ordner: `<Checkout-Verzeichnis>/Produktion/<Nummer>/`.
- Ist ein Teil nicht freigegeben, fragt PLM vorher nach (siehe 12.3) — **Trotzdem ausgeben** druckt den aktuellen Stand.
- Dateitypen wählen: **3MF**, **STL**, **STEP** (die Wahl bleibt gespeichert).
- **Baugruppen in ihre Teile auflösen** (vorgewählt): Statt der Baugruppe kommen ihre Teile, die
  Menge × Stückliste, auch über mehrere Ebenen; dasselbe Teil zählt einmal mit der Gesamtmenge.
  Die STEP der Baugruppe (das zusammengebaute Modell) bleibt dann weg, eine 3MF oder STL der
  Baugruppe kommt mit. Dokumente und virtuelle Baugruppen werden übersprungen, Normteile gedruckt
  nicht.
- Die Stückzahl steht vorn im Dateinamen, danach Kurzcode und Name: `7x_P12-1_Fuss.stl`.
  `_Inhalt.txt` listet alle Teile mit Revision und Dateien — und welche keine Druckdatei haben.
- Revision: die der Position (von Hand gewählt oder beim Liefern fixiert), sonst die aktive; die
  Teile einer Baugruppe in ihrer aktiven Revision.
- Liegt eine Datei schon geändert im Ordner (z. B. im Slicer angeordnet und gespeichert), bleibt sie;
  eine neue Revision hat ohnehin einen neuen Namen.
- **Aufräumen:** Unter **Checkouts** löscht **🧹 Aufräumen** jeden Produktionsordner, der nur
  unveränderte Druckdateien enthält (samt `_Inhalt.txt`) — sie lassen sich jederzeit neu ausgeben.
  Ordner mit eigenen Dateien (im Slicer gespeichertes Projekt, G-Code) bleiben und stehen mit diesen
  Dateien darunter; **Produktionsordner leeren…** löscht nach Rückfrage alle; die eigenen Dateien kommen
  dabei in den Papierkorb (nur auf dem PC, auf dem das PLM läuft). Ist danach nichts mehr da, verschwindet auch der Ordner `Produktion`.
- **Ordner danach öffnen** zeigt ihn im Explorer (nur auf dem PC, auf dem das PLM läuft).

### 12.5 Thermodrucker (Pipsta)

Pro Position: **🖶** Kurzbeleg oder **🖶≡** Vollbeleg mit Druckparametern. Einstellungen unter
Einstellungen → **Bon & Etiketten**.

**Quittung oder Laufzettel:** Die Quittung für den Kunden druckt der Auftrag (**🖶 Bon**, siehe
Auftrag). Die Bons im Produktionsauftrag zeigen die Preise nach Rabatt — oder gar keine, wenn unter
Einstellungen → Bon & Etiketten → **Bons im Produktionsauftrag** „Preise drucken“ ausgeschaltet ist.
Dann dienen sie als Laufzettel zum Teil (mit Kurzcode, Revision und Druckparametern). Einrichtung unter Windows: siehe `README.de.md`, Abschnitt
„Pipsta Classic – Einrichtung“. Probleme: siehe [24. Häufige Fragen](#24-häufige-fragen).

### 12.6 Rückverfolgung

Produktionsauftrag → Tab **Rückverfolgung**: je Position die Revision, die verbrauchte Material-Charge (aus dem Materialabzug) und die Prüfung. Die Prüfung wird dort mit **✓ In Ordnung** oder **✗ Nicht in Ordnung** und einer Bemerkung erfasst — mit Name und Datum. **Zurücksetzen** löscht die Prüfung.

Umgekehrt: Rohmaterial → Tab **Verwendet in** zeigt je Charge, in welchen Produktionsaufträgen, bei welchen Kunden und in welchen Teilen sie steckt — für einen Rückruf. Ein Eintrag entsteht beim Materialabzug (12.4); Ausbuchen von Hand kennt keinen Produktionsauftrag und erscheint dort nicht. Darunter, unter **Im Lager**, die Lagerartikel aus diesem Rohmaterial mit ihrer Lot-Nr.

---

## 13. Rohmaterial

Navigation → **Lager** → Tab **Rohmaterial** — Filament, Platten, Stangen usw. Sortierbar nach **Material**, **Farbe** oder **Bestand**.

### Material erfassen

**+ Material**:

| Feld | Beschreibung |
|------|-------------|
| Materialtyp | PLA, PETG, ABS, Aluminium, … |
| Farbe | z.B. Schwarz, Galaxy Black |
| Marke | z.B. Prusament |
| Abmessungen | z.B. 2×20×200mm, Ø12mm, 1000g |
| Gewicht / Stück | Gesamtgewicht der Einheit in Gramm, z. B. 1000 für eine 1-kg-Spule (für Preiskalkulation und Materialabzug) |
| Düsentemperatur (°C) | Wird bei Zuweisung in Produktion automatisch übernommen |
| Betttemperatur (°C) | Wird bei Zuweisung in Produktion automatisch übernommen |
| Mindestbestand | Warnschwelle |

Name wird automatisch aus Typ + Farbe + Abmessungen + Marke generiert (editierbar).

Der Bestand wird in Stück (Spulen) geführt, der Verbrauch in Gramm: 1840 g bei einer 1000-g-Spule sind 1.84 Stk.

### Lot-Tracking

Jede **Einbuchung** (**+ Einbuchen**) kann eine Lot-Nr. und einen Einkaufspreis erhalten. Mehrere Lots desselben Materials werden untereinander aufgelistet:

```
LOT-2025-001    500 g    CHF 24.90/g    ● aktiv
LOT-2024-011    200 g    CHF 23.50/g    ● aktiv
LOT-2024-003      0 g    CHF 25.00/g    ● leer
```

Aktive Lots erscheinen zuerst, leere danach (ausgegraut) — innerhalb jeder Gruppe chronologisch nach dem Eingang, das älteste zuerst (so, wie sie aufgebraucht werden). In der Übersicht links werden leere Lots ausgeblendet.

**Pro Lot:**
- **+ Nr.** vergibt eine Artikelnummer (auch über die Suche auffindbar)
- **🖶** druckt ein Etikett für die Spule auf dem Thermodrucker — mit QR-Code, wenn unter
  Einstellungen → Bon & Etiketten → Rohmaterial-Etikett eingeschaltet

### Ausbuchen

**− Ausbuchen** öffnet ein Modal mit Lot-Auswahl. Leere Lots sind deaktiviert.

### Buchungshistorie

Tab **Buchungen** zeigt alle Ein- und Ausgänge mit laufendem Saldo. Ein Wareneingang aus einer Bestellung ist ein Link auf diese Bestellung.

**Bestellungen:** Tab **Bestellungen** listet jede Bestellung, in der das Rohmaterial verknüpft ist (Lieferant, Datum, Menge, Preis, Zahlungsstand); ein Klick öffnet sie. In der Bestellung führt die Spalte **Verknüpfung** zurück zum Rohmaterial.

### Verwendung in Angeboten

Im Positions-Modal eines Angebots → Rohmaterial wählen → bei mehreren aktiven Lots erscheint ein Picker. Der Lot-Preis wird für die Materialkalkulation verwendet.

---

## 14. Kunden

Navigation → **Kunden** → **+ Kunde** — jeder Kunde erhält eine automatische Nummer (`KD-0001`).

**Felder:** Name / Firma (Pflicht), Kontaktperson, E-Mail, Telefon, Adresse, Notizen und das Häkchen **Intern (eigene Firma)**.

**Interne Stellen:** Für Arbeiten für die eigene Firma — eine Abteilung, die Werkstatt, Eigenbedarf —
legt man die Stelle als Kunden an und setzt das Häkchen **Intern**. So steht am Auftrag weiterhin,
für wen er war, und Aufträge, Produktion und Lager laufen wie gewohnt (wer nichts verrechnen will,
gibt 100 % Rabatt oder lässt die Preise weg). Interne Stellen tragen in der Liste, im Kopf und
bei der Kundenwahl die Marke **Intern**; der Filter über der Liste zeigt **Nur externe Kunden**
oder **Nur interne Stellen**. In den Kennzahlen (5.1) zählen sie nicht als Kunden.

**Tabs im Kunden:** **Übersicht**, **Aufträge**, **Projekte**, **Produktion**, **Verlauf** — alles zu diesem Kunden an einem Ort.

**Übersicht:** oben Umsatz, offene Aufträge, offene Angebote und der letzte Auftrag; darunter
Adresse und Kontakt (**⧉ Adresse kopieren**). Dann **Offene Vorgänge** (Angebote und Aufträge,
die noch laufen) und **Bisherige Aufträge** — was der Kunde früher bestellt hat: fakturierte,
abgelehnte und stornierte, die neusten zuerst. Es stehen die letzten acht da; **Alle … anzeigen**
springt in den Tab **Aufträge**. Ein Klick auf eine Zeile öffnet den Auftrag.

**Kopf:** **+ Auftrag** rechts; im Menü **⋯** **+ Angebot**, **+ Projekt** (legt ein Projekt für
diesen Kunden an), **✏️ Bearbeiten** und **🗑 Löschen**.

Bei Aufträgen, Angeboten, Projekten und Produktionsaufträgen kann der Kunde per Suchfeld gefunden oder als Freitext eingegeben werden.

**Kunde löschen** (**🗑 Löschen**) behält die Belege: Der Name wandert in Aufträge und Projekte als Freitext, Rechnungen bleiben vollständig nachdruckbar.

---

## 15. Lager

Navigation → **Lager** — fertige Teile und Zukaufteile mit Bestand. Spalten sind per Klick sortierbar. Gibt es noch keine Artikel, öffnet **Lager** gleich den Tab **Rohmaterial**; der Tab **Artikel** bleibt erreichbar, um den ersten anzulegen.

**+ Artikel**: Name (Pflicht), Kategorie, SKU / Artikelnr., Farbe, Material, **Rohmaterial** und **Lot-Nr.** (woraus ein gedrucktes Teil gefertigt ist — für die Rückverfolgung; Material und Farbe werden vom Rohmaterial vorbelegt), Einheit, Mindestbestand, Preis / Einheit, Anfangsbestand, Notizen, optional **Verknüpftes PLM-Teil**. Im Artikel führt das Rohmaterial per Klick zum Rohmaterial; dort steht der Artikel unter **Verwendet in → Im Lager**.

**Buchen:** oben rechts im Artikel **+ Zugang** / **− Abgang** (im Menü **⋯**: **🛒 Nachbestellen**, **✏️ Bearbeiten**, **🗑 Löschen**) → **Typ** wählen, Menge eingeben, optional eine **Referenz** (Freitext oder Auftrag) und eine Notiz → **Buchen**.

| Typ | Wirkung |
|---|---|
| **Zugang (+)** | erhöht den Bestand um die Menge |
| **Abgang (−)** | verringert den Bestand um die Menge |
| **Korrektur (=)** | setzt den Bestand auf den eingegebenen **Neuen Bestand**, z. B. nach einer Inventur (auch 0). Gebucht wird die Differenz, sie erscheint in den Bewegungen als „Korrektur“ |

- PLM-Item verknüpfen → Bestand wird beim Abbuchen aus Aufträgen reduziert (**📦** an der Auftragsposition)
- **Geplante Menge** = Bestand der in offenen Aufträgen vorgemerkt ist
- Warnung wenn Bestand ≤ Mindestbestand, auch als Kachel im Dashboard
- Der Lagerbestand eines verknüpften Items steht in dessen Datenblatt

---

## 16. Einkauf / Bestellwesen

Navigation → **Einkauf** — verwaltet Lieferanten und Bestellungen bei externen Lieferanten.

### 16.1 Lieferanten

Navigation → Einkauf → Tab **Lieferanten** → **+ Lieferant** — jeder Lieferant erhält eine automatische Nummer (`LF-0001`).

**Felder:** Name, Kontaktperson, E-Mail, Telefon, Website, Adresse, Notizen.

**Website:** so eintragen, wie man sie kennt (`www.firma.ch` oder `https://…`). Auf der Karte und in der Detailansicht ist sie ein Link (🌐) und öffnet sich in einem neuen Tab; die Suche findet Lieferanten auch über die Website.

In der Detailansicht des Lieferanten sind alle verknüpften Bestellungen und Lagerartikel aufgelistet.

### 16.2 Bestellungen

Navigation → Einkauf → Tab **Bestellungen** — Bestellnummer nach Schema `EK-2026-0001`.

**Status-Workflow:**

```
ENTWURF ──► BESTELLT ──► ERHALTEN
                └──► STORNIERT
```

| Status | Bedeutung |
|--------|-----------|
| **Entwurf** | In Vorbereitung, noch nicht versendet |
| **Bestellt** | An Lieferant übermittelt |
| **Erhalten** | Wareneingang gebucht |
| **Storniert** | Abgebrochen |

**Kopf der Bestellung:** rechts **PDF** und je nach Stand **Bestellen →** oder **📦 Wareneingang**; im Menü **⋯** **✏ Bearbeiten**, **Stornieren** und **🗑 Löschen**.

### 16.3 Bestellung anlegen

1. Einkauf → **+ Bestellung**
2. Lieferant wählen (aus Lieferantenliste) oder als Freitext eingeben
3. Bestelldatum und erwartetes Lieferdatum eintragen
4. Positionen hinzufügen (siehe 16.4)
5. **Bestellen →** setzt den Status auf **Bestellt**

**Bestellung bearbeiten:** **✏ Bearbeiten** ändert die Kopfdaten (Lieferant, Daten, Notizen) in jedem Status. Die Positionen (✏ an der Zeile):

| Status | Was sich ändern lässt |
|---|---|
| Entwurf, Bestellt | alles — Positionen ändern, hinzufügen, entfernen |
| Erhalten | Bezeichnung, Preis, Notizen. Menge und Einheit sind im Lager eingebucht und bleiben; Korrekturen im Lager buchen. Ein korrigierter Preis gilt auch für das eingebuchte Rohmaterial (Lot-Preis, Kalkulation) |
| Storniert | nur die Kopfdaten |

### 16.4 Positionen

**+ Position** — öffnet das Positions-Modal:

| Feld | Beschreibung |
|------|-------------|
| Bezeichnung | Artikelbezeichnung (Pflichtfeld) |
| Menge | Bestellmenge |
| Einheit | Stk, kg, m, … |
| Preis / Einheit | CHF pro Einheit |
| Verknüpfung | Optional: Lagerartikel, Rohmaterial oder Normteil |
| Notizen | Interne Bemerkung |

**Verknüpfung:** Eine Position kann mit einem **Lagerartikel**, einem **Rohmaterial** oder einem **Normteil** verknüpft werden. Die Verknüpfung wird in der Bestellübersicht angezeigt (Artikelname und aktueller Bestand).

Positionen können solange bearbeitet oder gelöscht werden, wie die Bestellung noch nicht den Status **Erhalten** hat. Klick auf **✏ Bearbeiten** öffnet das Bearbeitungs-Modal für eine einzelne Position.

### 16.5 Bestellungs-PDF

**📄 PDF** — generiert ein druckbares Bestelldokument mit:
- Firmenadresse und Logo (aus Einstellungen)
- Lieferantenadresse
- Bestellnummer, Datum
- Positionstabelle mit Menge, Einheit, Beschreibung, Einzelpreis, Gesamtpreis
- Gesamtsumme

### 16.6 Wareneingang

Wenn die Ware ankommt → in der Bestellung **📦 Wareneingang**. Der Dialog ist die Lieferscheinkontrolle — mit dem Lieferschein in der Hand Position für Position durchgehen:

- **Lieferschein-Nr.** (optional) — steht danach in jeder Lagerbuchung und im Verlauf. **📎 Lieferschein anhängen** legt ihn gleich als Beleg zur Bestellung.
- **Erhalten** — vorbelegt mit der offenen Menge. Weniger eintragen, wenn weniger gekommen ist.
- **Ins Lager als** — wohin die Position gebucht wird:
  - ein bestehendes **Rohmaterial**, ein **Lagerartikel** oder ein **Normteil** (die Verknüpfung aus der Bestellung ist vorgewählt),
  - **+ Neues Rohmaterial anlegen** — z. B. ein Filament, das es im Lager noch nicht gibt: Name (aus der Position vorbelegt), Material, Farbe,
  - **+ Neuen Lagerartikel anlegen** — Name und Kategorie,
  - **— nicht ins Lager —** für Versand, Gebühren und Ähnliches (eine unverknüpfte Position ist gelb markiert).
- **Lot-Nr.** — bei Rohmaterial; erst jetzt bekannt (vom Etikett der Spule). **+ weitere Lot-Nr.** teilt die Menge auf mehrere Lots auf; die Mengen müssen zusammen die erhaltene Menge ergeben.

**Teillieferung:** Ist von einer Position weniger gekommen als offen, fragt der Dialog: **Teillieferung** (der Rest bleibt offen, die Bestellung bleibt *Bestellt* und zeigt *teilweise erhalten*; beim nächsten **📦 Wareneingang** erscheint nur noch der Rest) oder **Bestellung abschliessen** (der Rest kommt nicht mehr, Status *Erhalten*). Sind alle Positionen ganz da, wird die Bestellung *Erhalten*.

**Was gebucht wird:** Rohmaterial und Lagerartikel bekommen die erhaltene Menge, Rohmaterial je Lot eine Buchung (mit Preis aus der Bestellung). Ein Normteil bekommt beim ersten Wareneingang automatisch einen Lagerartikel und wird danach über diesen geführt. Neu angelegte Artikel sind fest mit der Bestellung verknüpft — im Rohmaterial unter **Bestellungen**, die Buchung verlinkt die Bestellung.

**Stückpreis übernehmen:** Weicht der Preis einer Position vom Stückpreis im verknüpften **Normteil** oder **Lagerartikel** ab, bietet der Dialog an, ihn zu aktualisieren (vorgewählt) — die Kalkulation von Baugruppen und Aufträgen rechnet dann mit dem bezahlten Preis. Beim Normteil gilt das auch für seinen Lagerartikel. Rohmaterial braucht das nicht: dort trägt jede Lot ihren Einkaufspreis.

**Verknüpfung vorher ändern:** Solange von einer Position nichts eingegangen ist, lässt sich ihre Verknüpfung auch in der Bestellung ändern (✏ an der Position → **Ins Lager als**). Nach einer Teillieferung bleiben Verknüpfung und Einheit; die Menge kann nicht unter das schon Eingegangene, die Position nicht mehr gelöscht werden.

### Nachbestellen

**🛒 Nachbestellen** — im Lagerartikel, Rohmaterial und Normteil sowie auf dem Dashboard unter *Lager nachbestellen* (dort auch für alle knappen auf einmal). PLM legt eine **Bestellung im Entwurf** an und füllt sie aus der **letzten Bestellung** des Artikels: Lieferant, Bezeichnung, Menge und Preis, verknüpft mit dem Artikel (der Wareneingang bucht also ohne Nacharbeit). Ohne frühere Bestellung: der Lieferant des Lagerartikels, die Menge bis zum Mindestbestand und der Preis aus dem Artikel.

- Artikel desselben Lieferanten kommen in **eine** Bestellung; gibt es bei ihm schon eine im Entwurf, kommen sie dorthin.
- Ist ein Artikel schon offen bestellt (Entwurf oder bestellt, noch nicht ganz erhalten), fragt PLM nach, statt doppelt zu bestellen. Das Dashboard zeigt bei ihm die Bestellnummer.
- Vor dem Bestellen den Entwurf prüfen (Mengen, Preise) und dann **Bestellen →**.

### 16.7 Zahlung und Belege

**Rechnung vom Lieferanten:** Ab **Bestellt** zeigt die Bestellung einen Block mit **Rechnungs-Nr.**, **Fällig am** und **Bezahlt am**; **✓ Heute bezahlt** erledigt sie mit einem Klick. In der Bestellliste steht **bezahlt**, **fällig …** oder rot **überfällig**. Über der Liste: Suche (Nummer, Lieferant, Rechnungs-Nr.), Status und **Zahlung** (offen, überfällig, bezahlt) — wie bei den Aufträgen. Das Dashboard listet unter **Zu bezahlen** alle bestellten oder erhaltenen, noch nicht bezahlten Bestellungen, die fälligsten zuerst; oben steht, was Kunden schulden und was zu bezahlen ist, Überfälliges in Rot.

**Belege:** Unten in der Bestellung → **📎 Beleg anhängen** — Rechnung als PDF oder Foto, Lieferschein, Auftragsbestätigung (Mehrfachauswahl). Ein Klick auf den Namen zeigt PDF und Bilder im Browser, **⬇** lädt herunter. Gelöschte Belege — auch mit der ganzen Bestellung — kommen in den Papierkorb. Belege sind in jeder Sicherung enthalten und im benannten Export unter `Einkauf/<Bestellnummer>/`.

Geschäftsbelege müssen in der Schweiz 10 Jahre aufbewahrt werden — mit dem Beleg an der Bestellung liegen sie beim Vorgang und in der Sicherung.

### 16.8 Ausgaben

Navigation → **Einkauf** → Reiter **Ausgaben** — was im Einkauf ausgegeben wurde.

- **Zeitraum:** **Dieses Jahr** (1. Januar bis heute), **Letztes Jahr**, **Letzte 12 Monate**, **Alles** oder eigene Daten (Von – Bis).
- **Kacheln:** Ausgaben im Zeitraum, davon **offen bestellt** (bestellt, noch nicht erhalten), **Ø pro Monat** und der **Vorjahr**-Vergleich (derselbe Zeitraum ein Jahr früher).
- **Verlauf:** ein Balken pro Monat; Darüberfahren zeigt den Betrag.
- **Nach Kategorie** (Rohmaterial, Normteile, Kategorie des Lagerartikels, sonst Sonstiges), **Nach Lieferant** (Klick öffnet den Lieferanten) und **Grösste Posten**.
- **Alle Ausgaben:** jede Position mit Datum, Bestellung, Lieferant, Menge, Preis und Betrag; Klick öffnet die Bestellung.
- **⬇ CSV** (oben rechts): alle Ausgaben des Zeitraums als Tabelle für Excel oder die Buchhaltung, mit Fällig am und Bezahlt am.
- **Noch nicht bezahlt:** Summe der Bestellungen im Zeitraum ohne Zahlung, Überfälliges in Rot; in der Liste steht bei jeder Bestellung bezahlt, fällig oder überfällig.

**Was zählt:** Bestellungen ab **Bestellt** am Bestelldatum — Entwürfe und stornierte nicht (Entwürfe stehen als Hinweis darüber). Dazu Rohmaterial, das **mit Preis direkt im Lager** gebucht wurde, also ohne Bestellung; ein Wareneingang aus einer Bestellung zählt nicht ein zweites Mal. Positionen ohne Preis zählen nicht mit — die Übersicht sagt, wie viele es sind. Die Beträge sind so, wie sie in der Bestellung stehen (MwSt. wird nicht getrennt ausgewiesen).

---

## 17. Kalkulation

Navigation → **Aufträge** → Tab **Kalkulation** — Übersicht aller Parts und Baugruppen mit Kostenvergleich. Klick auf einen Spaltenkopf sortiert.

| Spalte | Bedeutung |
|--------|-----------|
| **Verkaufspreis** | Verkaufspreis (VP) aus dem PLM |
| **Stk. verkauft** | Gesamtmenge aus allen Aufträgen |
| **Umsatz** | Gesamtumsatz dieses Items |
| **Gewinn total** | Umsatz − (Kosten × verkaufte Stück) |
| **Entwicklung** | Erfasste Zeit am Teil zum Stundensatz der Person, darunter die Stunden. Bei Baugruppen zählt die Zeit an allen Teilen der Stückliste mit. Stunden ohne Satz stehen orange mit „ohne Stundensatz“ |
| **Absatz** | Mit wie vielen Stück du rechnest. Leer = die verkauften Stück (stehen grau im Feld). Eintippen und Enter — die Zeile rechnet neu, der Wert bleibt gespeichert |
| **Kosten/Stk.** | Herstellkosten + Entwicklung pro Stück (Entwicklung ÷ Absatz, darunter „davon … Entw.“). Rot, wenn das über dem Verkaufspreis liegt |
| **Geht auf ab** | Ab so vielen Stück deckt der Verkaufspreis auch die Entwicklung: Entwicklung ÷ (Verkaufspreis − Herstellkosten), aufgerundet. Grün = der Absatz reicht, orange = noch nicht (Tooltip: wie viele fehlen), **nie** = der Preis deckt nicht einmal die Herstellkosten |

**Ohne Aufträge** rechnen die neuen Spalten mit den Herstellkosten aus den Druckeinstellungen (Filament + Maschine, ohne Arbeit) und dem Verkaufspreis des Artikels — so lässt sich ein Preis schon vor dem ersten Auftrag prüfen. Der Tooltip auf **Kosten/Stk.** sagt, woher die Zahlen kommen.

**CSV-Export** — oben links → **↓ CSV** (z. B. für Excel)

---

## 18. Suche

**Öffnen:** Suchfeld oben — oder `Ctrl+K`. Ein Klick ins leere Suchfeld öffnet die Suche mit den Filtern nach Klassifizierung.

Durchsucht gleichzeitig: Projekte, PLM-Items, Aufträge und Angebote, Produktionsaufträge, Kunden, Rohmaterial, Dateien.

- **Mehrere Wörter** müssen alle vorkommen, egal in welchem Feld: „Halter PETG“ findet einen Halter mit „PETG“ in der Beschreibung.
- Gross-/Kleinschreibung spielt keine Rolle, auch nicht bei Umlauten („öse“ findet „Öse“).
- Eine exakt eingegebene Item-Nummer steht oben.
- **Kurzcode** (z. B. `XHJ-1`, auch per Barcode-Scanner): oben erscheint der Kurzcode-Treffer; **Teil öffnen ↵** (Klick oder Enter) öffnet das Teil in dieser Revision.
- **Aufträge, Angebote und Produktionsaufträge** werden auch über ihre Positionen gefunden — Teilenummer, Kurzcode, Teilename oder Positionstext. Unter dem Titel steht, welche Position passt („enthält 001-prt-001 Kabelhalter × 12“).
- Auch die Werte der **Eigenschaften** einer Klassifizierung (z. B. Werkstoff) sind durchsuchbar.

**Filter nach Klassifizierung:** Die Chips über den Ergebnissen zeigen pro Klassifizierung die Zahl der Treffer.

- Klick auf einen Chip zeigt nur Items dieser Klassifizierung — auch ohne Suchwort als ganze Liste. Zweiter Klick (oder **✕ Filter aufheben**) hebt ihn auf.
- **ohne** zeigt Items ohne Klassifizierung.
- Gestrichelte Chips: Werte, die an Items stehen, aber nicht in der Liste unter Einstellungen → Klassifizierungen.

---

## 19. Historie & Verlauf

### Historie (PLM)

Navigation → **Historie** (Tab **PLM**) — vollständiges Protokoll aller Änderungen im PLM, nach Tag gruppiert. Klick auf die Nummer öffnet das betroffene Item, Projekt, den Auftrag oder Produktionsauftrag. **↺ Aktualisieren** lädt neu.

Sind Personen angelegt (Einstellungen → **Benutzer**), steht neben jedem Eintrag, wer ihn gemacht hat — auch in der Historie eines Items oder Projekts und unter „Letzte Änderung“ im Datenblatt. Ältere Einträge haben keinen Namen.

**⬇ CSV** exportiert die Einträge, mit der Person als eigener Spalte.

### ERP-Verlauf (nur Admins)

Navigation → **Historie** → Tab **ERP** — dasselbe für Kunden, Aufträge, Produktionsaufträge, Lieferanten und
Bestellungen. Nur für Admins sichtbar. Den Verlauf eines einzelnen Auftrags, Kunden oder Produktionsauftrags sieht jede
Person im Tab **Verlauf** dort.

---

## 20. Einstellungen

Navigation → Einstellungen (Zahnrad-Symbol). Links stehen die Bereiche nach Thema, rechts die
gewählte Seite. Seiten mit Eingabefeldern haben unten einen eigenen **Speichern**-Knopf, der nur
diese Seite speichert. Listen wie Drucker, Personen oder Sicherungen ändern sich sofort. Beim
nächsten Öffnen erscheint die zuletzt gewählte Seite.

> Arbeiten mehrere Personen mit PLM, sehen **User** und **Superuser** hier nur ihre persönlichen
> Einstellungen: Darstellung, Zeiterfassung, Person wechseln, eigene PIN und Version. Alle übrigen Seiten verwaltet ein Admin.

| Gruppe | Seite | Inhalt |
|---|---|---|
| Allgemein | **Darstellung** | Sprache, Schriftgrösse, Farbdesign |
| | **Zeiterfassung** | ob PLM nach dem Einchecken nach der Zeit fragt und an Tage ohne Zeit erinnert (pro Browser) |
| | **Benutzer** | wer mit PLM arbeitet, Rollen, PIN, Funktion, Stundensatz, Zeiten pro Person |
| | **Version** | laufende Version, nach Updates suchen, Änderungen |
| Daten | **Datenbestand** | wie viel in PLM steckt: Projekte, Items, Aufträge, Dateien, Grösse der Datenbank, letzte Sicherung (siehe 5) |
| | **Sicherung & Export** | Sicherungen, Papierkorb, Export, Datei-Index (siehe 21) |
| | **Speicherort** | Speicherbelegung, Datenpfad, Daten verschieben |
| Firma & Belege | **Firma** | Briefkopf, Logo, Bankangaben |
| | **Belege & Preise** | MwSt., Angebotsgültigkeit, Zahlungsbedingungen, Standard-Stundensatz, Sprache der Belege, Fusszeilen |
| | **Bon & Etiketten** | Kassabon und Rohmaterial-Etikett (Thermodrucker) |
| | **Nummerierung** | Präfixe und Stellen der Nummern, Revisionsformat |
| PLM | **Klassifizierungen** | Liste, Eigenschaften, Standard für neue Teile |
| | **Freigabe** | Freigabe-Workflow, Vier-Augen-Prinzip, Prüfung vor der Freigabe |
| | **Prüfprotokoll** | Vorlage für das Prüfprotokoll |
| Werkstatt | **3D-Druck** | Slicer, Drucker, Düsen, Material-Vorlagen |
| | **CAD & Checkout** | CAD-Programm und Checkout-Verzeichnis dieses PCs |
| Admin | **Datensätze löschen** | was sonst gesperrt ist |

### Darstellung
Sprache der Oberfläche, Schriftgrösse (Klein bis Sehr gross) und Farbdesign (**Standard** oder
**Helleres Design**). Wird auf dem Server gespeichert und gilt für alle.

### Zeiterfassung
**Beim Auschecken die Stoppuhr starten**, **Nach dem Einchecken nach der Arbeitszeit fragen** und
**An Tage ohne erfasste Zeit erinnern** (siehe 6.14). Alle gelten in diesem Browser und wirken sofort; **Nicht mehr fragen** bzw.
**Nicht mehr erinnern** in den Dialogen schaltet dasselbe Häkchen ab.

### Benutzer
Wer was gemacht hat — für die Nachvollziehbarkeit, nicht als Schutz. Ohne Passwort.

- **Allein:** Namen eintragen („Dein Name“). PLM fragt nie, wer dran ist; der Name steht in der Historie und bei Freigaben.
- **Team (ab zwei Personen):** Beim Öffnen erscheint **Wer ist dran?** — ein Klick auf die eigene Kachel. Die Kacheln zeigen Name und Funktion, aber nicht, wer welche Rolle hat; **PIN** heisst, dass danach die PIN abgefragt wird. Der Name steht oben rechts (ohne Rolle), ein Klick darauf wechselt die Person. Nach einer Pause (einstellbar, Standard 30 Minuten, 0 = nie) fragt PLM bei der nächsten Änderung einmal **Weiter als …?**; danach wird die Änderung ausgeführt.
- **Rollen:**

  | Rolle | Darf |
  |---|---|
  | **User** | ändern, aber nicht freigeben |
  | **Superuser** | zusätzlich freigeben (REL), als veraltet markieren (OBS), Änderungsanträge genehmigen |
  | **Admin** | alles: Einstellungen, Personen, Stammdaten und Normteile löschen, Sicherungen zurückspielen, ERP-Verlauf |

- **PIN oder Passwort:** Jede Person kann unter Einstellungen eine eigene PIN setzen, ändern oder entfernen (mit der bisherigen PIN). Erlaubt sind 4 bis 64 Zeichen — Ziffern, Buchstaben und Sonderzeichen, also auch ein normales Passwort. Sie wird beim Wechsel zu dieser Person abgefragt, nicht beim Weitermachen nach einer Pause.
  - **Niemand kennt die PIN eines anderen:** PLM speichert nur einen nicht umkehrbaren Hash (scrypt mit eigenem Salt), nie den Text — auch nicht in Sicherungen oder in der Historie. Admins können die PIN einer anderen Person nur **zurücksetzen** (z. B. wenn sie vergessen ist); eine neue setzt die Person danach selbst. Eine E-Mail braucht es dafür nicht.
  - **Zurücksetzen:** Admin → **Einstellungen → Benutzer** → **PIN zurücksetzen** bei der Person. Sie wählt danach bei **Wer ist dran?** ihre Kachel ohne PIN und setzt sofort eine neue (**PIN setzen**). Bis dahin kann jede Person die Kachel wählen.
  - **Die Admin-PIN ist vergessen** und es gibt keinen zweiten Admin: siehe 24. Häufige Fragen.
  - **Sperre nach Fehlversuchen:** Nach 5 falschen Eingaben für eine Person muss man 30 Sekunden warten, jeder weitere Fehlversuch verdoppelt die Wartezeit (höchstens 15 Minuten). Eine richtige Eingabe, ein Zurücksetzen durch den Admin oder ein Neustart von PLM setzt den Zähler zurück.
- **Farbe:** Jede Person bekommt automatisch eine eigene Farbe. Sie erscheint auf der Kachel bei **Wer ist dran?** (Streifen oben, Kreis mit den Initialen) und oben beim Namen — so findet man sich schneller. Ändern: unter Einstellungen → Benutzer auf den farbigen Kreis klicken (nur Admins).
- **Funktion:** z. B. Entwicklungsingenieur, Konstrukteur, Projektleiter — aus der Vorschlagsliste oder frei eingetippt, auch gleich beim Anlegen. Sie steht auf der Kachel bei **Wer ist dran?**, in der Personenliste und bei den Zeiteinträgen. Ändern nur Admins; sehen dürfen sie alle.
- **E-Mail und Telefon:** in der Zeile der Person (nur Admins). Mit Funktion stehen sie als **Ihr Ansprechpartner** auf Angebot, Auftrag und Rechnung; leere Felder fehlen dort einfach.
- **Ansprechpartner im Auftrag:** Feld **Ansprechpartner** im Auftrag (**✏️ Bearbeiten**). Bei einem neuen Auftrag ist die angemeldete Person vorgewählt, bei **⧉ Duplizieren** wer die Kopie anlegt. Steht dort «— wer den Beleg erstellt —» (z. B. bei älteren Aufträgen), kommt die Person aufs PDF, die es gerade erstellt.
- **Reihenfolge:** Die Kacheln bei **Wer ist dran?** und die Personenliste stehen immer alphabetisch — jede Kachel bleibt an ihrem Platz, die bisherige Person ist nur hervorgehoben.
- **Stundensatz (CHF/h):** pro Person, intern: für ihre Zeiten und die Entwicklungskosten im Datenblatt (siehe 6.14). Auf Rechnungen steht immer der Standard-Stundensatz. Leer heisst: Es gilt der **Standard-Stundensatz** unter Belege & Preise. Sätze sehen und ändern nur Admins.
- **⏱ Zeiten:** zeigt, für welche Projekte und Aufträge eine Person wie viel gearbeitet hat (nur Admins).
  - Zeitraum: **Dieser Monat**, **Letzter Monat**, **Dieses Jahr**, **Letztes Jahr**, **Alles** oder ein eigenes Von–Bis.
  - Oben Stunden, Kosten, Anzahl Projekte und Aufträge, verrechenbare Stunden; über mehrere Monate auch der **Verlauf** pro Monat.
  - **Projekte (PLM):** Stunden, Anteil und Kosten pro Projekt. Ein Klick klappt die Teile auf, ein Klick auf ein Teil öffnet es.
  - **Aufträge (ERP):** Stunden, davon verrechenbar, und Kosten. Ein Klick öffnet den Auftrag.
  - Gelöschte Teile, Projekte und Aufträge bleiben drin, mit Nummer und Name von damals und dem Vermerk **gelöscht**.
  - **Zeiten ohne Person anzeigen** (unter der Personenliste) zeigt Einträge, die keiner Person gehören — z. B. solche von vor der Personenzuordnung.
- **Deaktivieren** statt löschen: Die Person bleibt in der Historie, steht aber nicht mehr zur Auswahl. Es braucht immer mindestens einen aktiven Admin.
- **Rückmeldung (ab zwei Personen):** Das Sprechblasen-Symbol oben rechts meldet einen **Fehler** oder reicht eine **Idee** ein. Mitgeschickt werden Name, aktuelle Ansicht, geöffnetes Item, Version, Browser und die letzten Fehlermeldungen. Admins sehen offene Rückmeldungen oben auf dem **Dashboard**; ein Klick zeigt die Details, dort **✓ Erledigt** oder **Löschen**. **Liste →** zeigt alle, auch die erledigten — sind alle erledigt, steht dafür eine Zeile „Rückmeldungen: alle … erledigt · Liste →“ auf dem Dashboard. Wer im Alltag nicht als Admin arbeitet, sieht offene Rückmeldungen in **Wer ist dran?** (beim Öffnen, beim Wechseln und nach einer Pause): Die Kachel jedes Admins trägt dann oben rechts eine gelbe Markierung **✉** mit der Zahl — als Admin anmelden, um sie zu bearbeiten. Die Markierung zeigt nur die Zahl, nicht den Inhalt.

> Die Benutzerverwaltung schützt nicht vor Absicht: Wer im Netz Zugriff auf PLM hat, kann ohne
> PIN jede Kachel wählen. Sie dient der Nachvollziehbarkeit. PLM läuft ohne Verschlüsselung (HTTP):
> Im eigenen Netz geht die PIN beim Wechseln lesbar über die Leitung — ein Passwort, das auch
> anderswo verwendet wird, gehört deshalb nicht hierher.

### Version
- **Installiert** — laufende Version mit Commit, Datum und Art der Installation (Git oder ZIP-Download). Darunter der Update-Stand: **↻ Nach Updates suchen** fragt sofort nach; gibt es Neues, öffnet sich das Update-Fenster (**Details und installieren**).
- **Änderungen** — was sich bis zur laufenden Version geändert hat, nach Tagen gruppiert, das Neuste zuoberst, mit der Versionsnummer jeder Änderung. **Ältere anzeigen** lädt weitere (bis 200). Eine ZIP-Kopie holt die Liste von GitHub und kennt nur die Nummer des laufenden Stands.

Auch User und Superuser sehen diese Angaben in ihren persönlichen Einstellungen.

### Speicherort
- Oben die Speicherbelegung (Datenbank, Dateien, Papierkorb) und die Pfade von Datenbank, Dateien und Konfigdatei.
- **Anderen Ordner verwenden** — ändert nur, wo PLM beim nächsten Start sucht; vorhandene Daten bleiben am alten Ort.
- **Daten verschieben** — zieht das komplette Datenverzeichnis (Datenbank, alle Dateien, Sicherungen, Papierkorb) an einen neuen Ort um: kopieren → prüfen → sofort umschalten (kein Neustart nötig) → alten Ordner löschen. Das Ziel muss ein leerer oder neuer Ordner sein; optional lassen sich die Daten am alten Ort behalten (kopieren statt verschieben). Während des Vorgangs sind Schreibzugriffe gesperrt; schlägt die Prüfung fehl, bleibt alles am alten Ort.

### Firma
Name, Adresse, UID, Bankverbindung — erscheinen auf Rechnungen, Angeboten, Lieferscheinen und Bestellungs-PDFs.
**Logo hochladen…** (PNG, JPG, WebP, SVG) setzt das Logo auf diese Belege; ohne Logo steht der Firmenname.

### Belege & Preise
- Standard-MwSt., Angebotsgültigkeit (Tage), Zahlungsbedingungen
- **Standard-Stundensatz (CHF/h)** — für die Arbeitszeit in Angeboten und Rechnungen (Kundensatz), als Vorschlag in Konstruktionspositionen und für alle Personen ohne eigenen Stundensatz (siehe Benutzer)
- **Sprache der Belege** — für alle Belege und Etiketten, unabhängig von der Sprache der Oberfläche
- **Fusszeilen** für Rechnung, Angebot und Auftrag (Auftrags-PDF zum Bestätigen)

### Bon & Etiketten
Einstellungen für den Pipsta-Thermodrucker: Fusszeile und Aufbau des **Kassabons** (Zeilenbreite,
Datum, Kunde, Item-Nummer, Notizen) und das **Rohmaterial-Etikett** (z. B. **QR-Code auf Etikett drucken**).

### Nummerierung
Präfixe und Stellen für Aufträge, Produktion, Kunden und Projekte, Jahreszahl in der Nummer,
Aufbau der Item-Nummern (Kürzel, Stellen, Trennzeichen) und Revisionsformat (1, 2, 3 oder A, B, C).
Die **Vorschau** zeigt, wie neue Nummern aussehen. Gilt nur für neu angelegte Datensätze;
**Speichern** fragt zur Sicherheit nach.

### Klassifizierungen
Klassifizierungsliste — Namen und Farben bearbeiten, per Drag&Drop sortieren, **+ Hinzufügen**.

- Neben jedem Eintrag steht, wie viele Items ihn tragen.
- **Umbenennen** überträgt den neuen Namen beim Speichern auf alle Items (und auf die Standard-Klassifizierung).
- **Entfernen** eines benutzten Eintrags fragt, ob die Items ihn behalten oder verlieren.
- Werte, die an Items stehen, aber in der Liste fehlen, erscheinen darunter — **＋ übernehmen** holt sie zurück.
- **Eigenschaften** je Klassifizierung — Felder wie Werkstoff, Oberfläche oder Hersteller (**+ Feld**), optional als **Pflicht** für die Freigabe. Die Werte trägt man unter **✏ Bearbeiten** am Item ein; sie stehen im Datenblatt (auch als PDF) und sind durchsuchbar. Ein entferntes Feld löscht beim Speichern auch seine Werte an den Items.
- **Standardfarben** setzt die Farben auf die aktuelle Palette; Namen und Reihenfolge bleiben.
- **Standard für neue Teile** — Klassifizierung für neue Items, getrennt für Items mit und ohne Quelle (Eigen- / Kaufteil).

### Freigabe
- **Freigabe-Workflow** und **Vier-Augen-Prinzip** (siehe 8)
- **Prüfung vor der Freigabe** (siehe 8)

### Prüfprotokoll
Prüfpunkte der Vorlage mit Soll-Wert, Reihenfolge; **Vorschau** zeigt das Ergebnis, **Standard einsetzen** stellt die Vorgabe wieder her.

### 3D-Druck
Slicer, Drucker (mit CHF/h), Düsen und Materialprofile (**+ Drucker hinzufügen**, **+ Düse hinzufügen**, **+ Vorlage hinzufügen**).
Name und Kosten eines Druckers lassen sich jederzeit ändern: ✏️ öffnet die Zeile, **✓ Speichern** (oder Enter) übernimmt. Auftragspositionen mit diesem Drucker folgen einer Umbenennung.

**Slicer** — PrusaSlicer, Bambu Studio oder Creality Print für „Im Slicer öffnen“ (Datenblatt und Dateien einer Revision). Das Programm wird an den üblichen Orten gesucht (**↻ Neu suchen**); ist keiner installiert, bleibt der Knopf grau. Liegt es woanders: in `plm.config` `prusaslicer=…`, `bambustudio=…` bzw. `crealityprint=…` eintragen. Die Arbeitskopie landet als `<Kurzcode>_<Name>.stl` im Unterordner `Slicer` des Checkout-Verzeichnisses; eine im Slicer gespeicherte Kopie wird nicht überschrieben.

> Druckparameter einer Revision kommen aus der hochgeladenen 3MF-Datei (PrusaSlicer, SuperSlicer, OrcaSlicer, BambuStudio); in der Produktion lassen sie sich pro Position erfassen. Materialtemperaturen werden direkt im Rohmaterial hinterlegt.

### CAD & Checkout
Gilt nur für diesen PC (steht in `plm.config`) und ist nur dort änderbar.
- **CAD-Programm** — zeigt, ob das Programm für **☰ → 🖥 CAD starten** gefunden wird (**↻ Neu prüfen**). Der Pfad steht in `plm.config` (`cad_path=…`, eine auskommentierte Vorlage steht in neuen Dateien schon drin), nicht in der Oberfläche: Die Einstellungen sind ohne Anmeldung im ganzen Netz erreichbar
- **Checkout-Verzeichnis** — Zielordner für Checkouts. War früher ein Ordner eingetragen, den es auf diesem PC nicht gibt, steht er darunter als Hinweis

### Datensätze löschen
**Vorsicht — Löschen ist endgültig.** Vorher unter **Sicherung & Export** sichern.

In den Tabs **Items**, **Projekte**, **Aufträge**, **Produktion**: freigegebene oder gelieferte Items, Projekte mit Inhalt, abgeschlossene Aufträge, Produktionsaufträge.

**Erfasste Zeiten bleiben:** Wird ein Item, ein Projekt oder ein Auftrag gelöscht — hier oder
direkt —, löscht PLM die Zeiten nicht mit. Sie gelten als geleistete Arbeit und erscheinen unter
**Benutzer → ⏱ Zeiten** mit Nummer und Name von damals, als **gelöscht** markiert.

---

## 21. Datensicherung

**Einstellungen → Sicherung & Export**

- PLM sichert die Datenbank einmal pro Tag (beim Start und, solange es läuft, stündlich geprüft). Es bleiben die Tagessicherungen der letzten 7 Tage, danach die erste Sicherung jedes Monats für 6 Monate. Die erste Sicherung jedes Jahres bleibt, bis du sie von Hand löschst.
- Die Sicherungen liegen im Ordner `backups/` im Datenverzeichnis; der volle Pfad steht unter der Liste. **⬇ Herunterladen** bei einer Sicherung speichert die Datei direkt über den Browser.
- **💾 Jetzt sichern** legt eine zusätzliche Sicherung an — z. B. vor grösseren Änderungen.
- **Wiederherstellen** bei einer Sicherung: der Dialog zeigt, was sich ändert (Projekte, Items, Aufträge … jetzt gegen Sicherung). Vorher sichert PLM den jetzigen Stand als „vor Wiederherstellung“ — du kannst also zurück. Danach lädt die Oberfläche neu.
- **⬆ Aus Datei wiederherstellen…** nimmt eine Sicherung (`.db`) oder einen Gesamtexport (`.zip`).
- Gelöschte und ersetzte Dateien kommen in den **Papierkorb**; eine wiederhergestellte Sicherung holt sie von dort zurück. Fehlt eine Datei, nennt der Abschlussdialog sie. Endgültig gelöscht wird eine Datei frühestens nach 30 Tagen — und erst, wenn keine Sicherung mehr auf sie verweist. Auch eine Monats- oder Jahressicherung findet ihre Dateien also wieder; der Papierkorb wächst dafür, solange es solche Sicherungen gibt.
- Stürzt PLM ab oder fällt der Strom aus, fehlen höchstens die Änderungen der letzten Sekunden (PLM speichert nach 0.5 s, spätestens nach 5 s). Beim Einchecken speichert PLM sofort, bevor es den Ordner löscht. Verweist die Datenbank nach einem Absturz auf eine Datei im Papierkorb, holt PLM sie beim nächsten Start zurück.
- Die Sicherungen enthalten nur die Datenbank, die Dateien liegen im Datenverzeichnis. Gegen einen Defekt der Festplatte hilft nur eine Kopie an einem anderen Ort — siehe **Kopie auf externe Festplatte** unten.
- **📂 Papierkorb öffnen** (Einstellungen → Sicherung & Export) öffnet den Ordner im Dateimanager — für einen Stand, der ersetzt oder gelöscht wurde. Dateien aus PLM heissen dort nach dem Zeitpunkt des Hochladens (`1798361234567-ab12cd34.par`), Dateien aus dem Checkout-Ordner beginnen mit Datum und Uhrzeit (`2026-12-27_1430_…`); nach Änderungsdatum sortiert stehen alle in der Reihenfolge, in der sie im Papierkorb landeten. Herauskopieren, nicht verschieben, und im Teil wieder hochladen. Öffnen geht nur auf dem PC, auf dem PLM läuft; sonst kopiert der Knopf den Pfad.
- **nicht gespeichert:** Hat ein anderes PLM die Daten übernommen oder wurde `plm.db` von aussen geändert, bevor alles gespeichert war, legt PLM den Stand von hier als Sicherung ab, statt die Datei zu überschreiben (siehe 2, Daten auf einem Netzlaufwerk). Sie enthält die Änderungen von hier, aber nicht die des anderen — zum Nachschauen, nicht zum blinden Wiederherstellen.

### Kopie auf externe Festplatte

Die Sicherungen liegen im Datenordner, also auf derselben Festplatte wie die Daten. Gegen einen
Festplattenschaden, Diebstahl oder Brand hilft nur eine Kopie, die woanders liegt. So geht's:

1. Externe Festplatte anschliessen.
2. **Einstellungen → Sicherung & Export → Kopie auf externe Festplatte**. Beim ersten Mal den Ordner
   wählen: Angeschlossene Laufwerke stehen unter **Angeschlossen** zum Anklicken (oder den Pfad
   eintippen, z. B. `E:\` oder `/run/media/name/Backup`). PLM merkt sich den Ordner. Einen Ordner,
   den es noch nicht gibt (z. B. `E:\Sicherungen\PLM`), legt **Jetzt kopieren** samt Zwischenordnern an —
   nur nicht, wenn die Festplatte selbst fehlt: Ist sie nicht angeschlossen, meldet PLM das, statt den
   Ordner auf der internen Platte anzulegen.
3. **💽 Jetzt kopieren** — ein Balken zeigt den Fortschritt. Weiterarbeiten geht dabei.
4. Bei **✓ Fertig** die Festplatte auswerfen und abziehen.

PLM legt auf der Festplatte den Ordner `PLM-Kopie` an: Datenbank, alle Dateien, Sicherungen und
Papierkorb — ein vollständiges Datenverzeichnis. Das erste Mal dauert es je nach Datenmenge, danach
kopiert PLM nur, was neu oder geändert ist. Auf der Festplatte wird **nie etwas gelöscht**: Auch eine
Datei, die in PLM inzwischen gelöscht ist, bleibt dort. Die Datenbank kommt zuletzt, nachdem alle
Dateien kopiert und geprüft sind; wird die Festplatte mittendrin abgezogen, bleibt die vorige Kopie
brauchbar. Ordner und Zeitpunkt der letzten Kopie stehen in `plm.config` dieses PCs. Den
Checkout-Ordner kopiert PLM nicht — dort liegt nur, was noch eingecheckt wird.

**Erinnerung:** Ist die letzte Kopie 7 Tage oder länger her, steht das beim **■ Beenden** im Dialog,
mit **💽 Jetzt kopieren** (öffnet die Seite und startet die Kopie). Danach nochmals **■ Beenden**.

**Im Notfall:** `PLM-Kopie` auf den neuen PC kopieren, in `plm.config` `data_dir=` auf diesen
Ordner setzen und PLM starten. Die Anleitung liegt auch als `LIESMICH.txt` in der Kopie.

**Gesamtexport:** Einstellungen → Sicherung & Export → Export → ZIP mit `plm.db` + `files/`, lässt sich über „Aus Datei wiederherstellen“ komplett zurückspielen — praktisch, um die Daten weiterzugeben.

---

## 22. Update einspielen

Welche Version läuft, steht unten in der Navigation und auf dem Startbildschirm. Der Punkt an der Version:

| Punkt | Bedeutung |
|---|---|
| blau | Update verfügbar |
| grün | aktuell |
| grau | Stand unbekannt (offline oder GitHub nicht erreichbar — der Grund steht im Tooltip) |

**Installieren:** Klick auf die Version → die neuen Änderungen werden aufgelistet → **Jetzt installieren**.
PLM holt den neuen Stand, startet neu und lädt die Seite selbst neu. Das geht nur am PLM-PC.
Schlägt etwas fehl, läuft die bisherige Version weiter. Daten und `plm.config` bleiben erhalten;
vor jeder Änderung an der Datenbank legt PLM eine Sicherung an.

Steht bei der Version „geändert“, wurde PLM mit eigenen Änderungen am Programm gestartet — dann
geht „Jetzt installieren“ nicht. Weitere Wege (von Hand, ZIP ohne Git): siehe `README.de.md`,
Abschnitt „Update einspielen“.

Nach einem Update, das die Farbpalette betrifft: einmal **Einstellungen → Klassifizierungen → Standardfarben**.

---

## 23. Tastaturkürzel

| Kürzel | Aktion |
|--------|--------|
| `F1` | Hilfe zur aktuellen Ansicht |
| `Ctrl+K` | Suche öffnen |
| `Enter` im Suchfeld | Kurzcode-Treffer öffnen |
| `Escape` | Modal / Detail schliessen |
| `Enter` auf dem Startbildschirm | PLM & ERP öffnen |
| Browser-Zurück | Zur vorherigen Ansicht |

---

## 24. Häufige Fragen

**„✓ Freigeben“ ist gesperrt.**
Darüber steht „Für die Freigabe fehlt noch: …“ — das Fehlende ergänzen (oft Datei oder Gewicht).
Steht kein solcher Hinweis da: Die Rolle **User** darf nicht freigeben, oder beim Vier-Augen-Prinzip
hat man die Revision selbst in Review gesetzt — dann gibt eine andere Person frei (siehe 8).

**Ich kann keine Datei hochladen, kein „+ Datei“ zu sehen.**
Die Revision ist gesperrt (freigegeben oder in Review). Freigegeben → **⚡ ECO starten**;
in Review → **← Zurück zu Entwurf**.

**Ein Item, Projekt oder Auftrag lässt sich nicht löschen.**
Freigegebene oder gelieferte Items, Projekte mit Inhalt und abgeschlossene Aufträge löscht nur ein
Admin unter **Einstellungen → Datensätze löschen**. Das schützt vor versehentlichem Datenverlust.

**Die Preiskalkulation zeigt eine Warnung.**
Item und Rohmaterial brauchen beide ein Gewicht: am Item im **Datenblatt** unter **Allgemein**, am
Rohmaterial **Gewicht / Stück**.

**Kein Vorschaubild / keine 3D-Vorschau.**
Die neuste Revision hat weder STL noch STEP noch eine 3MF mit Bild noch ein Bild. Eine solche Datei hochladen.

**„Im Slicer öffnen“ oder „🖥 CAD starten“ (im Menü ☰) ist grau.**
Das Programm wurde nicht gefunden. Pfad in `plm.config` eintragen (siehe 20, 3D-Druck bzw. CAD & Checkout).
Beides funktioniert nur am PLM-PC.

**Nach dem Einchecken bleibt der Ordner stehen.**
Eine Datei darin war noch geöffnet (meist im CAD) — die Meldung nennt sie. Programm schliessen und
nochmals einchecken. Ältere Reste ohne Checkout entfernt **⬆ Checkouts → 🧹 Aufräumen**.

**Beim Einchecken kommt eine Rückfrage.**
Das Teil ist inzwischen nicht mehr im Entwurf. Die Tabelle in Kapitel 9 sagt, was „Als neue
Revision hochladen“ jeweils bewirkt.

**Etwas falsch gemacht — wie zurück?**
Einzelne Änderungen stehen in der Historie, werden dort aber nicht rückgängig gemacht. Grössere
Fehler: **Einstellungen → Sicherung & Export → Wiederherstellen** mit einer Sicherung von vorher
(siehe 21). Der jetzige Stand wird vorher gesichert.

**Der Browser öffnet sich nach dem Start nicht.**
Auf dem Startbildschirm **PLM & ERP öffnen** klicken, oder `http://localhost:3000` von Hand eingeben.

**Beim Start erscheint „Die Daten sind in Benutzung“.**
Auf einem anderen PC läuft PLM noch mit denselben Daten — oder wurde dort nicht beendet, etwa weil
der PC im Ruhezustand ist. Dort beenden, oder hier **Übernehmen**: Das andere PLM speichert danach
nichts mehr (siehe 2, Daten auf einem Netzlaufwerk).

**„PLM arbeitet jetzt woanders“ oder „Daten von aussen geändert“.**
Ein anderes PLM hat die Daten übernommen, oder `plm.db` wurde an PLM vorbei geändert. Hier wird
nichts mehr gespeichert, damit nichts verloren geht. **Hier weiterarbeiten** lädt den aktuellen
Stand. Was noch nicht gespeichert war, liegt als Sicherung „nicht gespeichert“ vor (siehe 21).

**Beim Start erscheint „Datenordner nicht gefunden“.**
Der Ordner aus `plm.config` (`data_dir=`) ist nicht erreichbar — meist ist das Netzlaufwerk nicht
verbunden oder der Sync-Ordner noch nicht abgeglichen. Verbinden, dann **Erneut versuchen**. Stimmt
der Pfad nicht, in `plm.config` korrigieren und PLM neu starten.

**Beim Start erscheint „Daten von einem neueren PLM“.**
Auf einem anderen PC läuft eine neuere Version und hat die Daten schon geöffnet. Hier zuerst
aktualisieren (**Aktualisieren…** im Dialog), danach startet PLM normal.

**Windows warnt „Der Herausgeber konnte nicht verifiziert werden“.**
Die heruntergeladene ZIP vor dem Entpacken freigeben: rechte Maustaste → **Eigenschaften** →
**Zulassen** anhaken → OK, dann entpacken. Schon entpackt: einmal **Ausführen** bestätigen,
danach warnt `START-PLM.bat` nicht mehr.

**Im Datenblatt fehlen die Entwicklungskosten.**
Sie erscheinen erst mit einem Stundensatz: bei der Person (**Einstellungen → Benutzer**) oder als
**Standard-Stundensatz** (**Einstellungen → Belege & Preise**). Steht daneben „+ … ohne Satz“, fehlt
für diese Stunden beides.

**Ich habe den Stundensatz erhöht, die alten Kosten bleiben gleich.**
So gewollt: Jede Zeit behält den Satz, der beim Erfassen galt (siehe 6.14). Der neue Satz gilt für
neue Zeiten. Für einen einzelnen Eintrag: im Tab **Zeiten** mit ✏ eine andere Person wählen und
wieder zurück — dann gilt der heutige Satz.

**Ich habe die Admin-PIN vergessen.**
Gibt es einen zweiten Admin, setzt er sie unter **Einstellungen → Benutzer → PIN zurücksetzen** zurück.
Sonst geht es über die Konfigurationsdatei — das braucht Zugriff auf die Dateien des PCs, auf dem
PLM läuft, und geht nicht über den Browser:

1. `plm.config` öffnen. Sie liegt im PLM-Ordner neben `START-PLM.bat`; der genaue Pfad steht unter
   **Einstellungen → Speicherort**.
2. Eine Zeile `reset_admin_pin=1` anfügen und speichern.
3. PLM beenden (**■ Beenden**) und neu starten.

PLM entfernt beim Start die PINs aller Admins, löscht die Zeile wieder aus `plm.config` und
vermerkt es in der Historie. Danach die Admin-Kachel ohne PIN wählen und gleich eine neue setzen.
Die PINs der übrigen Personen bleiben.

> Vorsorge: zwei Personen mit der Rolle Admin. Dann braucht es den Weg über die Datei nicht.

**„Wer ist dran?“ erscheint jedes Mal.**
Das ist so gewollt, sobald zwei oder mehr Personen angelegt sind. Allein arbeiten: die übrigen
Personen unter Einstellungen → Benutzer deaktivieren.

**Die Farben der Klassifizierungen passen nach einem Update nicht.**
**Einstellungen → Klassifizierungen → Standardfarben.**

**Thermodrucker (Pipsta) druckt nicht.**

| Fehlermeldung | Lösung |
|---|---|
| LED blinkt rot/grün | Netzteil verwenden |
| `Kein WinUSB-Gerät gefunden` | Zadig-Treiber neu installieren |
| `pyusb nicht installiert` | `pip install pyusb` |
| Zeichen `@B` am Anfang | Drucker aus- und einschalten |

---

## 25. Begriffe

| Begriff | Bedeutung |
|---|---|
| **Item** | Oberbegriff für Baugruppe, Part und Dokument im PLM |
| **Baugruppe** (ASM) | Item mit Stückliste |
| **Part** (PRT) | einzelnes Teil, auch „Bauteil“ |
| **Dokument** (DOC) | Item, das nicht gefertigt wird, z. B. Zeichnung |
| **Item-Nummer** | z. B. `0028-asm-001-prt-001` |
| **Kurzcode** | kurzer Code zum Aufdrucken aufs Teil, z. B. `XHJ-1` (mit Revision); 3 bis 6 Zeichen (siehe 6.8) |
| **Entwicklungszeit** / **Entwicklungskosten** | Summe der erfassten Zeiten eines Items samt Stückliste, mit dem Satz von damals (siehe 6.14) |
| **Funktion** | Aufgabe einer Person, z. B. Konstrukteur |
| **Virtuelle Baugruppe** (Phantom) | Baugruppe, die nur die Stückliste ordnet; ohne Kurzcode, nicht in Aufträgen (siehe 6.4) |
| **Standard-Stundensatz** | gilt für Angebote, Rechnungen und Personen ohne eigenen Satz |
| **Revision** | Stand eines Items: `rev1`, `rev2` … Alte Revisionen bleiben erhalten |
| **BOM** / Stückliste | Positionen einer Baugruppenrevision |
| **Datei** | Datei an einer Revision (CAD, PDF, …) |
| **Klassifizierung** | Einordnung eines Items, z. B. Eigenteil, Kaufteil |
| **Verwendung** | in welchen Baugruppen ein Item steckt |
| **Historie** | Protokoll aller Änderungen |
| **Status** DFT / REV / REL / ECO / OBS | Entwurf / In Review / Freigegeben / Änderung / Veraltet |
| **ECO** | Änderung eines freigegebenen Items über eine neue Revision |
| **ECR** / Änderungsantrag | Antrag, etwas zu ändern — mit Begründung und Auswirkung |
| **fixiert** | fest auf eine Revision gesetzt (Stückliste, gelieferter Stand) |
| **Gelieferter Stand** | die beim Liefern fixierten Revisionen eines Produktionsauftrags |
| **Checkout** / Check-in | Dateien zum Bearbeiten in einen Ordner kopieren / zurückholen |
| **Auftrag** | Vorgang mit Phasen Angebot → Bestätigt → Geliefert → Fakturiert |
| **Angebot** | erste Phase eines Auftrags |
| **Produktionsauftrag** | Fertigung mit Nummer `LS-…`, eigenständig oder im Auftrag |
| **Lieferschein** | Ausdruck eines Produktionsauftrags |
| **Lagerartikel** | Artikel im Lager |
| **Rohmaterial** | Ausgangsmaterial wie Filament, in Lots geführt |
| **Lot-Nr.** | Charge eines Rohmaterials |
| **Normteil** | genormtes Bauteil aus dem Katalog (DIN, ISO …) |
| **Verkaufspreis** (VP) | Preis eines Items |
| **Sicherung** | Kopie der Datenbank |

---

## 26. Nummernkreise

```
Projekte:      0001 – 9999
Baugruppen:    0028-asm-001, 0028-asm-002, …
Parts:         0028-prt-001 / 0028-asm-001-prt-001
Dokumente:     0028-doc-001
Aufträge:      AUF-2026-0001   (auch Angebote — sie sind eine Phase des Auftrags)
Produktionsauftrag: LS-2026-0001
Einkauf:       EK-2026-0001
Kunden:        KD-0001
Lieferanten:   LF-0001
```

Präfixe, Stellen und Revisionsformat sind unter **Einstellungen → Nummerierung** konfigurierbar.

---

*Technische Details (Installation, Update von Hand, Tests): siehe `README.de.md`*
