import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kwakkit.laundrycast.console',
  appName: '런디캐스트 콘솔',
  // 웹(dist, GitHub Pages 용 경로)과 따로 만든다 — scripts/build-app.mjs
  webDir: 'dist-app',
};

export default config;
