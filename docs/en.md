# Tidal

Browse your TIDAL library and play it from Gladys.

## Installation

1. In Gladys, open **Integrations**, then the external integrations store.
2. Search for **Tidal** and click **Install**.
3. Wait for the container to start: the integration shows up in the list.

## Configuration

1. Create an application on the [TIDAL developer portal](https://developer.tidal.com) and copy its client ID and client secret.
2. In the application settings, add the redirect URI Gladys shows under the **Connect** button of the integration (by default `https://my.gladysassistant.com/redirect/oauth`) and allow the scopes `user.read`, `collection.read`, `playlists.read` and `search.read`.
3. Open the **Configuration** tab of the integration, fill in **Client ID**, **Client secret** and your **Country code** (two letters, the catalog depends on it), then save.
4. Click **Connect** next to **TIDAL account**: the TIDAL sign-in opens, approve the access and TIDAL brings you back to Gladys. The status turns to connected.

If the sign-in fails, the integration logs give the reason TIDAL returned (most often a redirect URI that differs from the one declared in the application).

Three buttons help you: **Test the TIDAL connection**, **Test TIDAL streaming** (asks TIDAL for one track's stream and writes what it answers in the logs: it tells whether speakers could play TIDAL one day) and **Unlink the TIDAL account**. The tokens are stored in the integration's private data volume only.

## Usage

The **Tidal** player appears in the discovered devices. Add it, then open its music panel: browse **My playlists**, **Favorite albums** and **Favorite tracks**, search the catalog, play, queue ("play next" / "add to queue") and skip tracks.

**Limits:** TIDAL offers no public API to stream audio to a speaker, and the container has no sound output. The player keeps the queue and the playback clock (the next track starts when the current one ends) and shows them in Gladys, but it does not produce sound by itself. It does not follow what plays in the TIDAL apps (phone, desktop, web player) either: TIDAL gives third-party applications no access to that playback. Start tracks from the player's music panel in Gladys.

## Scenes and dashboards

- **Triggers:** _Track started_ (variables: title, artist, album) and _Queue finished_.
- **Actions:** _Play a TIDAL search_ (outputs: result found, title played), _Pause the player_, _Resume playback_, _Next track_, _Stop and clear the queue_.
- **Widget:** _Tidal now playing_ shows the current track, the player state, the account link, the queue size and pause/resume and next buttons.

## Help

A question or a problem? Ask on the [Gladys community forum](https://community.gladysassistant.com) or open an issue on the [GitHub repository](https://github.com/gboulvin/gladys-tidal/issues).
