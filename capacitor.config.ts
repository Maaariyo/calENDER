import type { CapacitorConfig } from "@capacitor/cli";

// The Android and iOS apps bundle the static site from out/ (run `npm run build` first).
const config: CapacitorConfig = {
  appId: "app.groupy.calendar",
  appName: "Groupy",
  webDir: "out",
  backgroundColor: "#000000",
  android: { backgroundColor: "#000000" },
  ios: { backgroundColor: "#000000", contentInset: "never" },
  plugins: {
    LocalNotifications: { iconColor: "#A78BFA" },
    StatusBar: { style: "DARK", backgroundColor: "#000000", overlaysWebView: false },
  },
};

export default config;
