# Changelog

All notable changes to the **TaliaLink** project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.6.0] - 2024-12-06

### Added
- **Site Audit Feature:** Recursive crawler for deep site analysis.
- **Visual Graph:** Interactive node-link diagram for visualizing site structure (using HTML5 Canvas).
- **Broken Link Detection in Audit:** Crawler now explicitly checks and reports broken links per page.
- **Security:**
  - Content Security Policy (CSP) added to `manifest.json`.
  - Rate Limiting logic (`RateLimiter`) in `background.js` to prevent excessive requests.
  - SSRF Protection in `crawler.js` to block private/local IP ranges.
  - Response size limit (10MB) to prevent DoS.
- **Configuration:** Centralized `js/config.js` for easier management of constants.
- **Logging:** Structured logging utility `js/logger.js`.
- **Documentation:** Added `SECURITY.md`, `CONTRIBUTING.md`, `TERMS_OF_SERVICE.md`, and GitHub templates.

### Changed
- **Security:** Migrated sensitive API tokens (Moz, EmailJS) from `local` to `chrome.storage.sync`.
- **UI:** Interactive "Delete" buttons in monitoring list now use safer event handling.
- **Performance:** Added debouncing to search filters in Popup.
- **Fixes:**
  - Fixed XSS vulnerability in Dashboard URL rendering.
  - Fixed memory leak in Graph component (`ResizeObserver` cleanup).
  - Improved Crawler reliability (retries, delays, base tag support).

## [1.5.0] - 2024-11-20
### Added
- Initial "Broken Link Monitor" feature with EmailJS integration.
- Automated daily background checks.

## [1.0.0] - 2024-10-01
### Added
- Initial release with standard Page Analyzer.
- Redirect Chain detection.
- Wayback Machine lookup.
