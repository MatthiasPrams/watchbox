# WatchBox

Verwaltung der eigenen Uhrensammlung – als installierbare Web-App (PWA), verteilt über GitHub Pages.
Keine Server, keine Anmeldung: alle Daten liegen lokal auf dem Gerät (IndexedDB).

## Funktionen

- **Sammlung**: Uhren mit Foto (Ausschnitt frei wählbar), Bezeichnung, Hersteller, Modellname, Referenz- und Seriennummer,
  Kaufpreis, Kaufdatum, aktuellem Marktwert mit Stand-Datum, Herstellungsdatum und Notizen.
  Ein Link öffnet die passende Chrono24-Suche, um den Marktwert nachzusehen (Eintrag von Hand).
- **Zeitwaage**: Messungen je Lage (CH, CB, 12H, 3H, 6H, 9H) mit Gangabweichung (s/Tag), Beat Error (ms) und Amplitude (°).
  Verlauf über die Zeit als Diagramm – Mittelwert und Lagendifferenz oder alle Lagen einzeln.
- **Messläufe**: Die App nennt eine Uhrzeit ca. 10 s in der Zukunft; man tippt, sobald die Uhr diese Zeit zeigt.
  Aus beliebig vielen Messungen über beliebig lange Zeit berechnet die App per linearer Regression
  die Gangabweichung (s/Tag) und die Streuung (σ der Residuen um die Ausgleichsgerade).
  Mehrere Messungen innerhalb von 10 Minuten werden zu einem Messzeitpunkt gemittelt.
- **Übersicht**: Summen von Kaufpreis und Marktwert, je Uhr das Ergebnis des letzten Laufs und die Entwicklung
  der Gangabweichung über die letzten 12 Monate; je Kachel der Marktwert mit Gewinn/Verlust in Prozent.
  Das Augen-Symbol blendet Beträge und Seriennummern aus.
- **Sicherung**: Export/Import aller Daten als JSON (Einstellungen). Automatische Sicherung in eine gewählte Datei
  oder einen Ordner, wo der Browser es erlaubt (Chrome/Edge am Computer); auf iPhone/iPad stattdessen eine
  einstellbare Erinnerung mit Export über das Teilen-Menü.
- **Trageverhalten**: Getragene Uhr auf der Kachel an- und ablegen. Auswertung nach Tragetagen (1M, 3M, YTD, 1 Jahr,
  alles, von/bis) mit Wertverlust pro Tragetag; Einträge lassen sich korrigieren und nachtragen.
- **Bearbeiten**: Beim Verlassen eines Formulars mit ungespeicherten Änderungen fragt die App nach.

## Veröffentlichen über GitHub Pages

1. Auf GitHub ein neues Repository anlegen, z. B. `watchbox` (öffentlich, oder privat mit GitHub Pro).
2. Den Inhalt dieses Ordners (nicht den Ordner selbst) in das Repository hochladen:
   ```powershell
   git init
   git add .
   git commit -m "WatchBox 1.0"
   git branch -M main
   git remote add origin https://github.com/matthiasprams/watchbox.git
   git push -u origin main
   ```
   Alternativ auf github.com: *Add file → Upload files* und alle Dateien hineinziehen.
3. Im Repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   Branch `main`, Ordner `/ (root)` → **Save**.
4. Nach ca. 1 Minute ist die App erreichbar unter `https://matthiasprams.github.io/watchbox/` (genau wie WinStock unter `https://matthiasprams.github.io/winstock/`).

## Auf dem Handy installieren

- **iPhone (Safari)**: Seite öffnen → Teilen-Symbol → **Zum Home-Bildschirm**.
- **Android (Chrome)**: Seite öffnen → Menü ⋮ → **App installieren**.

Danach startet WatchBox wie eine normale App im Vollbild und funktioniert auch offline.

## Updates

Neue Version hochladen und in `sw.js` die Konstante `VERSION` erhöhen (z. B. `watchbox-v2`).
Die App sucht bei jedem Start und beim Zurückkehren nach einer neuen Version und lädt sie automatisch neu (nicht während einer Zeitmessung oder eines offenen Formulars).

## Wichtig zu den Daten

Die Daten liegen nur im Speicher der installierten App auf dem jeweiligen Gerät – sie werden nicht
zwischen Geräten synchronisiert. Bitte regelmäßig unter **Einstellungen → Sicherung exportieren**
eine Sicherung ablegen (z. B. in iCloud Drive/OneDrive). Mit **Sicherung importieren** lassen sich
die Daten auf ein anderes Gerät übertragen.

## Hinweise zur Zeitmessung

- Referenz ist die Uhrzeit des Smartphones; diese wird automatisch über das Netz synchronisiert.
- Positive Werte: die Uhr geht vor. Negative Werte: die Uhr geht nach.
- Die Uhr während eines Laufs nicht stellen – nach dem Stellen einen neuen Lauf beginnen.
- Weicht eine Messung um mehr als 5 s von der Erwartung ab, warnt die App und bietet „Rückgängig“ an.
- Die Reaktionszeit beim Tippen ist bei jeder Messung ähnlich und hebt sich in der Gangabweichung weitgehend auf;
  zufällige Schwankungen zeigen sich in der Streuung σ.

## Lokal testen

```powershell
python -m http.server 8765
```
Dann `http://localhost:8765` im Browser öffnen.
