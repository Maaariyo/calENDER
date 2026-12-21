# Releasing the Android and iOS apps

The Android and iOS apps are the same Groupy website packaged with [Capacitor](https://capacitorjs.com). GitHub Actions builds both on GitHub's computers (a Mac for iOS) and publishes them on the repository's [Releases page](https://github.com/Maaariyo/calENDER/releases). You don't need Android Studio, Xcode or a Mac.

| You push | GitHub builds | You get |
| --- | --- | --- |
| a tag such as `v0.1.0` | the site, an Android APK, an iOS IPA | Release **"Groupy 0.1.0"** with `Groupy-0.1.0.apk`, `Groupy-0.1.0-unsigned.ipa` and `SHA256SUMS.txt` |
| nothing: you click **Run workflow** | the same, from the branch you pick | release **v&lt;version in package.json&gt;** (new, or its files replaced) |

The workflow is [`.github/workflows/release.yml`](../.github/workflows/release.yml). A release takes about 20-30 minutes, mostly the iOS build.

---

## 1. One-time setup

### 1a. Repository secrets

The apps get their settings **when they are built**, not when they run: the values are compiled into the app. So they come from GitHub **repository secrets**:

**GitHub → your repository → Settings → Secrets and variables → Actions → New repository secret**, one per row (name exactly as shown):

| Secret | Value | If it's missing |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://<your-ref>.supabase.co` ([`SUPABASE.md`](SUPABASE.md) step 4) | The apps run in **demo mode**: sample groups, data only on that phone, nothing shared |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | the **publishable** key `sb_publishable_...` (never a secret key) | Demo mode, as above |
| `NEXT_PUBLIC_SITE_URL` | your website, e.g. `https://groupy.pages.dev` ([`HOSTING.md`](HOSTING.md)) | Invite links shared from the apps can't point at your website (the build log warns) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | the public web-push key ([`HOSTING.md`](HOSTING.md) section 4) | Nothing visible: the apps use phone notifications; kept for parity with the website |
| `ANDROID_KEYSTORE_BASE64` | your signing key, base64-encoded (1b) | The APK is **debug-signed** (see 1b for why that matters) |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password | Debug-signed |
| `ANDROID_KEY_ALIAS` | `groupy` (the alias used in 1b) | Debug-signed |
| `ANDROID_KEY_PASSWORD` | the same password as the keystore (1b) | Debug-signed |

With the [GitHub CLI](https://cli.github.com) you can set them from a terminal instead: `gh secret set NEXT_PUBLIC_SUPABASE_URL` (it asks for the value).

The Supabase publishable key and URL are public by design (they are in every copy of the website too); Row Level Security protects the data. They are stored as secrets only so that one place holds the build settings.

### 1b. Android signing key (recommended before you share the APK)

Android only installs an update over an existing app when both are signed with the **same key**. Without your own key, GitHub signs each build with a throw-away debug key, so every new version has to be uninstalled and reinstalled (losing demo data on the phone). Google's developer verification also ties your app to its signing key ([`HOSTING.md`](HOSTING.md) section 8). Make the key once:

1. You need Java's `keytool` (any JDK 17 or newer, or the one inside Android Studio). Run, **outside the repository folder**:

   ```bash
   keytool -genkeypair -v -keystore groupy-release.jks -storetype PKCS12 -alias groupy -keyalg RSA -keysize 4096 -validity 10000 -dname "CN=Groupy"
   ```

   It asks for a password twice. Use a long one from your password manager. In this keystore format the key's password **is** the keystore password, so both password secrets get the same value.

2. Turn the file into text for the secret:

   | Computer | Command (copies or saves the text) |
   | --- | --- |
   | macOS | `base64 -i groupy-release.jks \| pbcopy` |
   | Linux | `base64 -w0 groupy-release.jks > groupy-release.b64` |
   | Windows (PowerShell) | `[Convert]::ToBase64String([IO.File]::ReadAllBytes("groupy-release.jks")) \| Set-Clipboard` |

3. Add the four secrets from the table in 1a: `ANDROID_KEYSTORE_BASE64` (the text), `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_PASSWORD` (the password, both the same), `ANDROID_KEY_ALIAS` (`groupy`).

4. **Back up `groupy-release.jks` and its password** (password manager plus an offline copy). If you lose either, no future APK can install over the apps people already have. **Never commit the `.jks` file**: anyone with it and the password can publish "updates" as you. Delete any `.b64` text file after adding the secret.

The first release-signed APK can't install over an earlier debug-signed one: uninstall the old app once.

---

## 2. Cut a release

1. Make sure **CI** is green on `main` (**Actions → CI**).
2. Set the version in `package.json` (for example `"version": "0.1.0"`), commit and push. The tag decides the apps' version; keeping `package.json` in step makes manual builds and the website show the same number.
3. Tag the commit and push the tag:

   ```bash
   git tag v0.1.0 && git push --tags
   ```

4. Open **Actions → Release apps** to watch it. Four jobs run: *Work out the version*, *Android APK*, *iOS IPA (unsigned)*, then *Publish on Releases*.
5. When it finishes, the release is on the [Releases page](https://github.com/Maaariyo/calENDER/releases): **Groupy 0.1.0** with the APK, the IPA and `SHA256SUMS.txt`. Its notes say whether the apps are **connected** or in **demo mode**, and whether the APK is **release-signed** or **debug-signed**, with install steps.

Share [`https://github.com/Maaariyo/calENDER/releases/latest`](https://github.com/Maaariyo/calENDER/releases/latest): it always opens the newest full release.

More ways to release:

- **Release without a tag**: **Actions → Release apps → Run workflow →** branch `main` **→ Run workflow**. It publishes `v` + the version in `package.json` (creating the tag). "Require signed APK" is on by default: if the Android signing secrets aren't visible to the run, it stops instead of publishing a debug-signed APK. Pushing the `release` branch does the same without that check.
- **Beta**: a tag with a suffix, such as `v0.2.0-beta.1`, is published as a **pre-release** (it doesn't become "latest").
- **A job failed**: open the run and click **Re-run failed jobs**. If the release already exists, the files and notes are replaced.
- **Bad release**: versions should only go up, so fix the problem and tag `v0.1.1`. To remove the bad one: `gh release delete v0.1.0 --cleanup-tag`.

How version numbers are set:

| | Android | iOS |
| --- | --- | --- |
| Version people see | `versionName` = the tag without `v` (`0.2.0-beta.1`) | `CFBundleShortVersionString` = the numbers only (`0.2.0`; Apple allows nothing else) |
| Build number | `versionCode` = the workflow's run number | `CFBundleVersion` = the run number |

The run number goes up on every run, so a newer build always counts as an update.

---

### Publishing an APK signed outside GitHub Actions

**Simplest:** commit the signed APK as `Groupy-<version>.apk` to the `signed-apks` branch (a branch that holds only signed APKs), then push `main` to the `release` branch (or click **Run workflow**). The release workflow uses that APK only if its certificate is Groupy's release certificate (SHA-256 `31:53:08:68:…:23:AB:C0:22`) and its package and version match the release; otherwise the run stops. It still builds the iPhone IPA and publishes both.

**By hand:** if the signing secrets aren't available to Actions, sign the APK on a computer that has the key (`zipalign -p 4`, then `apksigner sign --ks groupy-release.jks --ks-key-alias groupy`), then publish it by hand: **Releases → Draft a new release →** tag `v<version>` on `main` **→** attach the APK and `SHA256SUMS.txt` **→ Publish**. The new tag starts the release workflow, which keeps every file already on the release (it never replaces a hand-signed APK) and only adds what's missing, such as the iPhone IPA.

## 3. Install the Android APK

1. On the Android phone, open the release and tap **`Groupy-<version>.apk`** under **Assets**.
2. Open the downloaded file. Android asks to allow installs from your browser (or Files app): tap **Settings**, turn on **Allow from this source**, go back and tap **Install**.
3. If **Play Protect** warns about an unknown app, tap **More details → Install anyway**. It warns because the app isn't from the Play Store, not because something was found.
4. Open **Groupy**. In **Settings → About**, *Mode* says **Connected** or **Demo**, and *Running as* says **Android app**.

Updating: a release-signed APK installs straight over the previous one and keeps everything. A debug-signed APK needs **uninstall first** (demo data on the phone is lost; connected accounts keep their data on the server).

Google is rolling out **developer verification** for apps installed outside the Play Store, country by country; see [`HOSTING.md`](HOSTING.md) section 8 for what it means and what to do before it reaches India.

---

## 4. Install the iOS IPA

iPhones only run apps signed for an Apple ID. The IPA from GitHub is **unsigned**, so it gets signed while you install it. Pick one:

### Free Apple ID with Sideloadly (Windows or Mac, USB cable)

1. Install [Sideloadly](https://sideloadly.io). On Windows, also install iTunes and iCloud **from apple.com** as Sideloadly's site explains.
2. Connect the iPhone by cable, unlock it and tap **Trust**.
3. Drag `Groupy-<version>-unsigned.ipa` into Sideloadly, enter an Apple ID and click **Start**. Consider a separate free Apple ID for this: its password goes to Apple through Sideloadly.
4. On the iPhone: **Settings → General → VPN & Device Management →** your Apple ID **→ Trust**.
5. iOS 16 or newer: **Settings → Privacy & Security → Developer Mode → On**, restart, confirm.
6. **Every 7 days** the app stops opening until you sign it again: repeat step 3 (your groups are on the server if connected; demo data stays on the phone as long as you don't delete the app).

### Free Apple ID with AltStore

1. Install **AltServer** from [altstore.io](https://altstore.io) on a Mac or Windows PC and use it to install **AltStore** onto the iPhone (the site walks you through it).
2. Get the IPA onto the iPhone (AirDrop, Files, or download it in Safari), then in AltStore open **My Apps → +** and choose it.
3. Trust the developer and turn on Developer Mode as in Sideloadly steps 4-5.
4. AltStore re-signs the app in the background every few days while the phone and the computer running AltServer are on the same Wi-Fi.

Free Apple ID limits: apps last **7 days** between re-signs, **3** sideloaded apps at a time (AltStore counts as one), and a limited number of new app IDs a week.

### Paid Apple Developer account (US$99 a year)

Register the iPhones' UDIDs in your account, create an **Ad Hoc** provisioning profile for `app.groupy.calendar`, and re-sign the IPA with your distribution certificate (Sideloadly accepts a `.p12` certificate and `.mobileprovision` profile; `fastlane resign` does the same from a terminal). Builds signed this way last a year. For more people, use **TestFlight** (see section 7).

### No computer

Use the website instead: open it in **Safari → Share → Add to Home Screen**, then open Groupy from that icon. Reminders work there too on iOS 16.4 or newer (connected mode).

---

## 5. Which mode is my build in?

- The **release notes** say *connected* or *demo mode*.
- In the app: **Settings → About → Mode** (*Connected* or *Demo*).
- The build log: the *Build the site* step prints "Building in hosted mode" or a notice that it's demo mode.

To switch a release from demo to connected, add the Supabase secrets (1a) and build again (a new tag, or **Run workflow**).

---

## 6. Troubleshooting

| You see | Cause and fix |
| --- | --- |
| The apps open in demo mode although Supabase is set up | The secrets are missing or misnamed (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, exactly). Secrets are read at build time: build again after adding them. |
| "App not installed" / "package conflicts with an existing package" | The installed Groupy was signed with a different key (a debug build, or a build from someone else's repository). Uninstall it, then install. |
| Android: "There was a problem parsing the package" | The download didn't finish. Download the APK again; compare its checksum with `SHA256SUMS.txt` if unsure. |
| iPhone: "Untrusted Developer" | Settings → General → VPN & Device Management → Trust (section 4). |
| iPhone: Groupy stopped opening after a week | Free Apple ID signatures last 7 days: re-sign with Sideloadly or refresh in AltStore. |
| Invite links shared from the app open `localhost` | `NEXT_PUBLIC_SITE_URL` wasn't set when the app was built. Add the secret and build again. |
| Sign-in emails link to the wrong place | Supabase **Authentication → URL Configuration** (Site URL, Redirect URLs); see [`SUPABASE.md`](SUPABASE.md) step 3. |
| The iOS job fails in *Build the app* | Open the log: usually an Xcode problem on GitHub's Mac image. The workflow picks the newest stable Xcode installed; if GitHub changed the image, re-run the job, or change `runs-on: macos-15` to a newer macOS image. |
| The Android job fails at *Sign a release APK* | One of the four Android secrets is wrong. `apksigner` says which: a wrong password, or an alias that isn't in the keystore (`keytool -list -keystore groupy-release.jks` shows the alias). |
| *Publish on Releases* fails with 403 | Your organisation limits what workflows may do. **Settings → Actions → General → Workflow permissions**: allow read and write, or ask an organisation owner. |
| The run waits in "Queued" | Another release for the same tag or branch is still running; runs for the same ref wait for each other on purpose. |

---

## 7. Publishing to the stores later

Neither store is needed for a pilot, and both cost money ([`HOSTING.md`](HOSTING.md) section 8). Before you submit to either:

- **Add in-app account deletion.** Both stores require apps that let people create an account to also let them delete it from inside the app (and Google also asks for a web link). Groupy has "Download my data" but no "Delete my account" yet, so this needs a database function, a Repo method and a Settings button first.
- **Publish a privacy policy page** on your website: what Groupy stores (name, email, events, lists, calendars you connect), who sees it (your group members, by your share mode), where (Supabase, region), how to delete it.
- Prepare screenshots ([`docs/screens/`](screens/)) and a support email.

### Google Play (US$25 once)

1. Create a developer account at [play.google.com/console](https://play.google.com/console) and verify your identity.
2. **Create app**: name Groupy, package `app.groupy.calendar`.
3. Play needs an **Android App Bundle** (`.aab`), not an APK. Add a step to the Android job after *Build the debug APK*: `./gradlew bundleRelease`, then sign `android/app/build/outputs/bundle/release/app-release.aab` with your key (`jarsigner -keystore ... app-release.aab groupy`), and upload it as an artifact. Enrol in **Play App Signing** and use your keystore as the **upload key**.
4. Fill in the store listing, the **Data safety** form, content rating and target audience.
5. Personal accounts made after 13 November 2023: run a **closed test with at least 12 testers for 14 days in a row**, then apply for production.

People who installed the APK from GitHub will need to uninstall it once to switch to the Play version (Play signs with Google's app-signing key).

### Apple App Store (US$99 a year)

1. Enrol in the [Apple Developer Program](https://developer.apple.com/programs/).
2. **Certificates, Identifiers & Profiles → Identifiers**: register `app.groupy.calendar`. In [App Store Connect](https://appstoreconnect.apple.com), **Apps → + → New App** with that bundle ID.
3. Signing in GitHub Actions: create an **Apple Distribution** certificate (`.p12`) and an **App Store** provisioning profile, store them as base64 secrets, and change the iOS job to import them into a temporary keychain, run `xcodebuild archive` and `xcodebuild -exportArchive` (export method App Store Connect), and upload the result with Transporter or fastlane. A Mac is useful for the first certificate request, but GitHub's Mac can do the builds.
4. Test with **TestFlight** (friends join by link after a short beta review).
5. Submit for review with a **demo account** for the reviewer (an account already in a sample group). Expect questions under guideline 4.2 (apps that only wrap a website); Groupy's phone notifications and offline use help.

Out of scope for this workflow on purpose: store uploads need paid accounts and long-lived credentials, so they are left for when you decide to publish.
