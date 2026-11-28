// APP_URL (aapki user wali site, https://...) se capacitor.config.json banata hai
const fs = require('fs');
const url = (process.env.APP_URL || '').trim().replace(/\/$/, '');
if (!/^https:\/\/[^\s/]+/.test(url)) { console.error('APP_URL https:// se shuru hona chahiye (jaise https://aapki-site.com)'); process.exit(1); }
fs.writeFileSync('capacitor.config.json', JSON.stringify({
  appId: 'com.gamearena.app',
  appName: process.env.APP_NAME || 'GameArena',
  webDir: 'www',
  appendUserAgent: 'GameArenaApp/1.0',
  server: { url, cleartext: false, errorPath: 'index.html' },
  android: { allowMixedContent: false }
}, null, 2));
console.log('capacitor.config.json ban gaya ->', url);
