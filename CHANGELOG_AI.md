# CHANGELOG_AI.md

## Мета
Додано повну підтримку Progressive Web App (PWA) через `vite-plugin-pwa` (режим `generateSW` із кешуванням лише оболонки додатку без перехоплення MQTT/BLE/Web Serial/LAN API), замінено ручний `public/sw.js` на автоматичну реєстрацію `virtual:pwa-register`, створено `public/manifest.json` та комплект PNG-іконок (`any`, `maskable`, `apple-touch-icon`), а також інтегровано хук `usePWAInstall`, кнопку `InstallButton` на сторінці «Ще» та ненав’язливий банер `InstallPrompt`.

## Змінені файли
- `package.json` — додано залежність розробки `vite-plugin-pwa`.
- `vite.config.ts` — `VitePWA` запускається лише під час production-збірки (`command === 'build'`), щоб повністю виключити виклик `import.meta.hot.send` у прев’ю AI Studio з вимкненим HMR; у режимі `serve` додано `pwaDevStubPlugin`, який без кешування (`Cache-Control: no-store`) віддає порожній модуль для `/@vite-plugin-pwa/pwa-entry-point-loaded` та самовидаляючий воркер для застарілого `/dev-sw.js`; `globPatterns` обмежує precache лише статичним app shell; `maximumFileSizeToCacheInBytes` = `6 MiB`; `runtimeCaching` задає `NetworkOnly` для `/api/`, `*.emqxsl.com`, `*.local` і локальних IP (`127.0.0.1`, `localhost`, `10.*`, `192.168.*`, `172.16–31.*`), `CacheFirst` для Google Fonts і `StaleWhileRevalidate` для локальної статики.
- `src/vite-env.d.ts` — додано посилання на типи `vite/client` і `vite-plugin-pwa/client` (без перевизначення `compilerOptions.types` у `tsconfig.json`, щоб зберегти `@types/web-bluetooth` і `@types/w3c-web-serial`).
- `public/manifest.json` — створено маніфест (`id: "/"`, `name: "JBD BMS Bluetooth Monitor"`, `short_name: "JBD BMS"`, `display: "standalone"`, `background_color`/`theme_color: "#0f172a"`, окремі іконки `192x192`, `512x512` `any` та `512x512` `maskable`).
- `public/icon.svg`, `public/pwa-192x192.png`, `public/pwa-512x512.png`, `public/pwa-maskable-512x512.png`, `public/apple-touch-icon.png` — створено векторну та растрові PNG-іконки додатку (із безпечною зоною для `maskable` та суцільним фоном `#0f172a` для iOS).
- `public/sw.js` — видалено старий ручний Service Worker, щоб уникнути конфлікту з `vite-plugin-pwa`.
- `src/main.tsx` — у режимі розробки (`import.meta.env.DEV`) автоматично знімає старі зареєстровані Service Worker і очищає старі dev-кеші; у production-збірці реєструє згенерований `/sw.js` (`updateViaCache: 'none'`).
- Видалено застарілу папку `dev-dist/`, створену попереднім запуском у dev-режимі.
- `index.html` — додано `<link rel="manifest" href="/manifest.json" />`, `theme-color`, `mobile-web-app-capable`, `apple-mobile-web-app-*`, `apple-touch-icon` (`180x180` PNG) та `icon.svg`/`favicon.ico`.
- `src/lib/i18n.ts` — додано двомовну секцію `pwa` (`uk` і `en`) для усіх написів встановлення та інструкції iOS.
- `src/hooks/usePWAInstall.ts` — створено хук для відстеження `beforeinstallprompt`, режиму `standalone`, `appinstalled` та пристроїв iOS.
- `src/components/InstallButton.tsx` — створено двомовний компонент кнопки/картки встановлення з модальним вікном інструкції для iOS Safari (`variant="card"` та `variant="compact"`).
- `src/components/InstallPrompt.tsx` — створено ненав’язливий нижній банер встановлення на базі `usePWAInstall` із хрестиком закриття (`sessionStorage`).
- `src/components/MorePage.tsx` — додано картку `<InstallButton variant="card" />` у меню «Ще».
- `src/App.tsx` — підключено `<InstallPrompt />` глобально поруч із `<AlertToast />`.

## Що перевірити
1. У Chrome/Edge відкрити опублікований сайт (HTTPS), перевірити DevTools → Application → Manifest і Service Workers: маніфест без помилок, усі PNG-іконки завантажуються (`192x192`, `512x512`, `maskable`, `apple-touch-icon` `180x180`), `sw.js` активний.
2. Переконатися, що запити до ESP32 у LAN (`192.168.*`, `*.local`), `/api/*` та WebSocket MQTT (`*.emqxsl.com:8084`) не кешуються Service Worker і працюють у реальному часі.
3. Перевірити кнопку «Встановити додаток» у меню «Ще» та нижній банер `InstallPrompt` (закриття хрестиком ховає банер у межах сесії; після встановлення й запуску в режимі `standalone` банер зникає, а в «Ще» видно «Додаток встановлено»).
4. На iPhone/iPad у Safari перевірити, що відкривається підказка встановлення «Поділитися → На початковий екран», а після додавання на екран використовується PNG-іконка `180x180`.
5. Перемкнути мову між `uk` і `en` і переконатися, що тексти кнопки, банера та інструкції iOS не змішуються.
