# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.4.0] - 2026-12-24

### Added

- **Test TIDAL streaming** button: asks TIDAL for one track's stream and logs what it answers (refusal, DRM, format), to find out whether speakers could play TIDAL.

### Changed

- The widget says where to start a track when the queue is empty, and the documentation explains that the player does not follow the TIDAL apps.

## [1.3.0] - 2026-12-24

### Security

- Runtime dependency `ws` updated to 8.23.4 (GHSA-37g9-w4hg-h9qr: memory exhaustion through unbounded automatic pong replies).

### Changed

- The TIDAL account is now linked through the TIDAL sign-in page (OAuth2 authorization code with PKCE): TIDAL reserves the device login used so far to its own applications, so "Connect" always failed with an application of the TIDAL developer portal. Add the redirect URI Gladys shows under the Connect button to your TIDAL application, then click Connect again.
- The library, search and playlists are read from the TIDAL API v2 (openapi.tidal.com), the API TIDAL opens to third-party applications; the former API refused their tokens.

### Fixed

- A failed TIDAL sign-in is now written in the integration logs with the reason TIDAL gives, instead of failing silently.
- A TIDAL server that never answers no longer blocks the integration for up to five minutes: every request now gives up after 15 seconds.

## [1.2.0] - 2026-12-21

### Fixed

- Minimum Gladys version lowered from 5.5.0, which does not exist yet, to 5.3.0, the first release with music players: the integration can now be installed.

## [1.1.0] - 2026-12-03

### Added

- First version of the Tidal integration: a TIDAL music player in Gladys with library browsing (playlists, favorite albums and tracks), search, queue and playback controls.
- Account linking through the TIDAL device authorization (`account_link`), tokens kept in `/data`.
- Scene triggers (track started, queue finished), scene actions (play a search, pause, resume, next, stop) and the "now playing" dashboard widget.
- Manifest texts, documentation and cover in English, French, German and Spanish.

### Changed

- Upgraded `@gladysassistant/integration-sdk` to the latest version (0.16.1).

### Removed

- The template's demo devices, weather example, scenes and widget.

[Unreleased]: https://github.com/gboulvin/gladys-tidal/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/gboulvin/gladys-tidal/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/gboulvin/gladys-tidal/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/gboulvin/gladys-tidal/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/gboulvin/gladys-tidal/releases/tag/v1.1.0
