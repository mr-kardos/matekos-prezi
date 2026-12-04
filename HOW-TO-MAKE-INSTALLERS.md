# Making the installers – no terminal needed

GitHub builds the Windows and Mac installers for you, for free, in about 20 minutes.
You only do this once per new version.

## Before: the automatic checks
Every push to GitHub runs the **Tests** workflow (Actions tab): lint, the unit tests, the whole app in a headless
Chrome and the desktop app's own tests. Build installers only from a commit with a green tick.
The installer workflow runs the lint and the unit tests again, and stops if they fail.

## 1. Set the new version
The version is written in `package.json`; the installers take it from there (`src-tauri/tauri.conf.json` points to
it). To change it everywhere at once (package.json, package-lock.json, src-tauri/Cargo.toml, the title of README.md):

```
npm run set-version -- 1.6.0
```

Without a terminal: change `"version"` in `package.json` and `version` in `src-tauri/Cargo.toml` on GitHub
(pencil icon), to the same number. Add a line about the new version to the **Changes** part of README.md.
Commit, and wait for the green tick of the **Tests** workflow.

## 2. Build
1. Open the **Actions** tab.
2. Click **Build installers** on the left → **Run workflow** → **Run workflow**.
3. Wait for both green ticks (Windows and macOS), about 15–25 minutes.

## 3. Share
Open **Releases** (right side of the repository's main page). The newest release (`v1.6.0`) has:
* `Matekos.Prezi_1.6.0_x64-setup.exe` – Windows installer wizard
* `Matekos.Prezi_1.6.0_universal.dmg` – Mac (Apple Silicon and Intel)

Send your peers the link to that Releases page. The installation steps are written there in Hungarian and English.
The release is marked "pre-release" (`prerelease: true` in `.github/workflows/build.yml`) – set it to `false` there,
or untick it on the release page, when a version is meant for everyone.

## 4. Tell the installed apps
Only now – when the installers are on the Releases page – change `update.json` (version and message). The
installed apps read it at start-up and show a "new version" notice with a link to the Releases page.

## About the security warnings (signing)
The installers are not "signed", so Windows and macOS show a one-time warning on first launch
(Windows: "More info → Run anyway"; Mac: System Settings → Privacy & Security → "Open Anyway").
To remove it you need code-signing certificates – they cost money and are tied to a person or organisation,
so they cannot be set up for you:
* **Mac:** Apple Developer Program (99 USD / year) – a "Developer ID Application" certificate, then notarization.
  In GitHub: Settings → Secrets → add `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`,
  `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`; tauri-action uses them automatically.
* **Windows:** a code-signing certificate from a provider (an EV or OV certificate, or Azure Trusted Signing);
  see https://v2.tauri.app/distribute/sign/windows/ for how it is passed to the build.

## Automatic updates (not set up yet)
Today the app shows a notice and the user installs the new version by hand. Tauri can also download and install
updates itself (the "updater" plugin), but every update must then be signed with a key that only you hold:
1. `npx tauri signer generate -w matekos-prezi.key` – keep the `.key` file and its password safe and private
   (never in the repository); losing it means the installed apps can no longer be updated automatically.
2. Put the private key and its password into GitHub secrets (`TAURI_SIGNING_PRIVATE_KEY`,
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`); the public key goes into `tauri.conf.json` (`plugins.updater.pubkey`).
3. Add the updater plugin to the app and `includeUpdaterJson: true` to the build workflow.
Ask for it when you have the key – the code side is a small change.
