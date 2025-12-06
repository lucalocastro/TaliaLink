# Privacy Policy for TaliaLink

## Data Collection
TaliaLink does NOT collect, store, or transmit any personal data to external servers.

## Local Storage
- **Scan history**: Stored locally in your browser (`chrome.storage.local`) for your convenience.
- **Settings**: Stored locally or synced across your devices (`chrome.storage.sync`) if you are signed in to Chrome.
- **Moz API Token**: Stored encrypted in `chrome.storage.sync` and only sent to Moz API for DA lookup.

## Third-Party Services
- **Moz API**: Only used if you provide a token. Data sent: URLs for Domain Authority lookup.
- **EmailJS**: Only used if configured. Data sent: Email notifications for broken links.
- **Wayback Machine**: Used to check for archived versions of broken pages.

## Permissions Explained
- `activeTab`: Required to analyze links on the current page.
- `storage`: Required to save settings and scan history.
- `alarms`: Used for scheduling daily background checks.
- `notifications`: Used to alert you of broken links found during monitoring.
- `<all_urls>`: Required to check link status codes on any website.

**Last updated:** December 06, 2024
