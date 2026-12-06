# Apex Connector (Chrome extension)

One-click import of your logged-in Chrome sessions into the Apex app's
embedded browser. Concept ported from the Sable connector.

## How it works

1. The extension reads your Chrome cookies via Chrome's official `chrome.cookies`
   API (the only supported way past Chrome 127+ app-bound cookie encryption).
2. Chrome launches the packaged Apex native messaging host for the exact pinned
   extension ID. No localhost port or URL carries cookie bytes.
3. The app accepts one bounded host message only while a sync window is open.
   The host encrypts the staged jar, then Apex shows a per-site picker so you
   choose which logins to import. Nothing leaves your machine.

## Install (once)

1. Open Chrome &rarr; `chrome://extensions`.
2. Toggle **Developer mode** (top-right).
3. Click **Load unpacked** and select this `chrome-connector` folder.

## Use

1. In Apex, run **`/import-cookies`** (or open it from the menu). Click
   **Start sync** to open a three-minute encrypted import window.
2. Click the **Apex Connector** toolbar icon in Chrome, choose the site,
   then click **Sync logins**.
3. Back in Apex, pick the sites to import and click **Import**.

## Notes

- Read-only on the Chrome side: the extension only reads cookies and sends them
  through Chrome native messaging to the installed Apex host. It never writes,
  navigates, opens a port, or talks to any remote server.
