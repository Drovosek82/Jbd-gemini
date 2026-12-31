# CHANGELOG_AI.md

## Мета
Автоматична передача введених налаштувань Wi-Fi/MQTT по USB одразу після успішного завершення прошивки в `BoardsPage.tsx` (аналогічно `OnboardingWizard.tsx`), локалізація проміжних станів (`provStage`) для `uk`/`en` та явне попередження для `hub`, якщо Wi-Fi підключився, а MQTT — ні.

## Змінені файли
- `src/components/BoardsPage.tsx` —
  - `executeUsbFlash()`: результат `espWebFlasher.flashBinary(...)` тепер зберігається у `flashOk`; `firmwareUpdates.recordLocalDevice(...)` викликається лише при `flashOk && !customFile`; після успішної прошивки (`flashOk && effectiveRole !== 'repeater' && (connectionMode === 'wifi' || connectionMode === 'wifi_mqtt') && wifiSsid.trim()`) автоматично викликається `await handleProvisionUsb(true)`.
  - `handleProvisionUsb(autoMode: boolean = false)`: при `autoMode === true` і відсутності `espWebFlasher.lastFlashedPort` замість виклику `requestSerialPort()` без жесту користувача виставляє `provStage = 'error'` і локалізоване повідомлення з підказкою натиснути «Надіслати по USB» / «Надіслати по Bluetooth»; у `provisionBoardOverSerial(...)` передає `rebootDelayMs: autoMode ? 500 : 0`.
  - Кнопки «Надіслати по USB» (`onClick={() => handleProvisionUsb(false)}`) та «Надіслати по Bluetooth» отримали блокування `disabled` під час `isFlashing`.
  - Блок статусу `provStage`: додано кольорове виділення (`text-emerald-500` для `done`, `text-rose-400` для `error`), попередження `text-amber-400` для `effectiveRole === 'hub' && connectionMode === 'wifi_mqtt' && !provResult.mqtt` (`provResult.errorText || provResult.error` або локалізований текст `uk`/`en`), а також словник локалізації проміжних етапів (`waiting_reboot`, `opening`, `waiting_boot`, `board_replied`, `sending`, `waiting`, `connecting`) для `uk`/`en`. Вплив: `hub`/`node` (для `repeater` автопередача не виконується), `s3`/`c3`, обидві мови `uk`/`en`; правила безпеки (`allowMosfet`/`allowOta`/`allowEeprom`, EEPROM rate-limit, OTA вузла, MQTT-акаунти) не змінювались.

## Що перевірити
1. Прошити `node` (`s3` або `c3`) з введеним `wifiSsid` у режимі `wifi`: після завершення прошивки й перевірки MD5 має автоматично стартувати `handleProvisionUsb(true)` із `rebootDelayMs: 500`, показувати локалізовані `uk`/`en` етапи (`waiting_reboot` → `waiting_boot` → `board_replied` → `sending` → `waiting`) і зберегти Wi-Fi без ручного натискання кнопки.
2. Прошити `hub` (`s3`) у режимі `wifi_mqtt` із некоректними MQTT-обліковими даними при робочому Wi-Fi: має показатись зелений рядок із IP плати та жовте попередження про відсутність MQTT-з’єднання (`!provResult.mqtt`).
3. Перевірити граничні випадки: при порожньому `wifiSsid`, для ролі `repeater` або при неуспішній прошивці (`flashOk === false`) автопередача не викликається; якщо `espWebFlasher.lastFlashedPort` порожній після прошивки, з’являється повідомлення про помилку без автовиклику `requestSerialPort()`; кнопки USB/BLE заблоковані під час `isFlashing`.
