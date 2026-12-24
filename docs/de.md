# Tidal

Durchsuchen Sie Ihre TIDAL-Bibliothek und spielen Sie sie in Gladys ab.

## Installation

1. Öffnen Sie in Gladys **Integrationen** und dann den Store für externe Integrationen.
2. Suchen Sie **Tidal** und klicken Sie auf **Installieren**.
3. Warten Sie, bis der Container gestartet ist: Die Integration erscheint in der Liste.

## Konfiguration

1. Erstellen Sie im [TIDAL-Entwicklerportal](https://developer.tidal.com) eine Anwendung und kopieren Sie Client-ID und Client-Secret.
2. Tragen Sie in den Einstellungen der Anwendung die Redirect-URI ein, die Gladys unter der Schaltfläche **Verbinden** der Integration anzeigt (standardmäßig `https://my.gladysassistant.com/redirect/oauth`), und erlauben Sie die Scopes `user.read`, `collection.read`, `playlists.read` und `search.read`.
3. Öffnen Sie den Tab **Konfiguration** der Integration, tragen Sie **Client-ID**, **Client-Secret** und Ihren **Ländercode** ein (zwei Buchstaben, der Katalog hängt davon ab) und speichern Sie.
4. Klicken Sie neben **TIDAL-Konto** auf **Verbinden**: Die TIDAL-Anmeldung öffnet sich, geben Sie den Zugriff frei, und TIDAL bringt Sie zu Gladys zurück. Der Status wechselt auf verbunden.

Schlägt die Anmeldung fehl, nennen die Protokolle der Integration den Grund, den TIDAL zurückgibt (meist eine Redirect-URI, die von der in der Anwendung eingetragenen abweicht).

Drei Schaltflächen helfen: **TIDAL-Verbindung testen**, **TIDAL-Stream testen** (fragt TIDAL nach dem Stream eines Titels und schreibt die Antwort in die Protokolle: so lässt sich klären, ob Lautsprecher TIDAL künftig abspielen könnten) und **TIDAL-Konto trennen**. Die Tokens liegen nur im privaten Datenvolumen der Integration.

## Verwendung

Der Player **Tidal** erscheint unter den gefundenen Geräten. Fügen Sie ihn hinzu und öffnen Sie sein Musikpanel: Durchsuchen Sie **Meine Playlists**, **Lieblingsalben** und **Lieblingstitel**, suchen Sie im Katalog, spielen Sie ab, reihen Sie Titel ein („als Nächstes“ / „zur Warteschlange“) und springen Sie weiter.

**Grenzen:** TIDAL bietet keine öffentliche API, um Audio auf einen Lautsprecher zu streamen, und der Container hat keinen Audioausgang. Der Player verwaltet die Warteschlange und die Wiedergabeuhr (der nächste Titel startet, wenn der aktuelle endet) und zeigt sie in Gladys an, erzeugt aber selbst keinen Ton. Er folgt auch nicht dem, was in den TIDAL-Apps (Telefon, Desktop, Webplayer) läuft: TIDAL gibt Drittanwendungen keinen Zugriff auf diese Wiedergabe. Starten Sie Titel im Musikbereich des Players in Gladys.

## Szenen und Dashboards

- **Auslöser:** _Titel gestartet_ (Variablen: Titel, Künstler, Album) und _Warteschlange beendet_.
- **Aktionen:** _TIDAL-Suche abspielen_ (Ausgaben: Ergebnis gefunden, gespielter Titel), _Player pausieren_, _Wiedergabe fortsetzen_, _Nächster Titel_, _Stoppen und Warteschlange leeren_.
- **Widget:** _Tidal läuft gerade_ zeigt den aktuellen Titel, den Playerstatus, die Kontoverbindung, die Warteschlange sowie Tasten für Pause/Fortsetzen und Weiter.

## Hilfe

Eine Frage oder ein Problem? Fragen Sie im [Gladys-Community-Forum](https://community.gladysassistant.com) oder eröffnen Sie ein Issue im [GitHub-Repository](https://github.com/gboulvin/gladys-tidal/issues).
