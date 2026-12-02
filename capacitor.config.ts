import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.ussuqpussu.subscriptiontracker',
  appName: 'Подписки',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
}

export default config
