# Signed Android builds

APKs signed with Groupy's release key outside GitHub Actions (certificate SHA-256
`31:53:08:68:39:FF:31:AC:1B:C9:FF:96:51:A3:1D:4A:3B:F7:BC:80:6A:81:C7:87:CA:8C:F5:EE:23:AB:C0:22`).

The release workflow (`.github/workflows/release.yml` on `main`) uses `Groupy-<version>.apk` from this branch
when it exists, after checking its signature against that certificate and its version against the release.
Download apps from the [Releases page](https://github.com/Maaariyo/calENDER/releases), not from here.
