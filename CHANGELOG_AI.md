# CHANGELOG_AI.md

## Мета
Перевести смужки рівня комірок («Заряд комірки») у React-додатку (`src/`), вбудованому вебінтерфейсі (`firmware/index.html` → `firmware/html_page.h`) та на дисплеї ESP32 (`firmware/display.h`) на розрахунок виключно за кривою напруги SoC з EEPROM BMS (`CELL 100% (0x47)` … `CELL 10% (0x46)` і комірковий `end_of_voltage (0x13)`), із читанням EEPROM при підключенні, після тривалої відсутності BMS (≥ 5 хв) та після зчитування й збереження в налаштуваннях EEPROM. Поки крива не зчитана — відображається порожня смужка, «—» (`--` на TFT) і підказка очікування EEPROM BMS без жорстко заданих меж.

## Змінені файли
- `firmware/GLOBAL_STATE.h`, `firmware/bms.h`, `firmware/espnow_mesh.h`, `firmware/main.cpp`, `firmware/web_server.h`, `firmware/mqtt_cloud.h` — додано читання й валідацію 11-точкової кривої SoC з EEPROM (при підключенні, після відсутності BMS ≥ 5 хв та після запису/читання EEPROM), передачу `socCurveMv` / `socCurveRead` через ESP-NOW, HTTP API і MQTT.
- `firmware/strings.h`, `firmware/display.h`, `firmware/index.html`, `firmware/html_page.h` — відображення рівня комірки за кривою EEPROM (або порожня шкала, `--`/`—` і повідомлення очікування EEPROM) на TFT-екрані та у вбудованому вебінтерфейсі; оновлено локалізації `uk`/`en` із розмежуванням «Заряд комірки» та «Дельта».
- `src/types/bms.ts`, `src/lib/batteryChemistry.ts`, `src/lib/bleManager.ts`, `src/lib/esp32WifiService.ts`, `src/lib/mqttCloudService.ts`, `src/components/ParameterSettings.tsx` — збереження, очищення при тривалій відсутності (≥ 5 хв) та оновлення кривої EEPROM після зчитування/збереження налаштувань.
- `src/lib/i18n.ts`, `src/components/InfoTip.tsx`, `src/components/CellVoltages.tsx` — смужки заряду комірок за кривою EEPROM BMS, двомовні (`uk`/`en`) підписи та підказки («Заряд комірки» / «Cell charge» vs «Дельта» / «Delta»), стан очікування («—» + «Очікування даних з EEPROM BMS» / «Waiting for BMS EEPROM data»). Рядок «Мін / Макс / Дельта», підсвітка балансування, нумерація батарей (`1` — хаб, `2–10` — ноди) та дефолтні вимкнені прапорці безпеки (`allowMosfet`, `allowOta`, `allowEeprom`) збережено без змін.

## Що перевірити
1. При підключенні до BMS (BLE / Wi-Fi / MQTT), після ≥ 5 хв відсутності BMS або після явного читання й збереження EEPROM налаштувань смужки під комірками будуються строго за точками кривої SoC з EEPROM BMS (включно з рівними сусідніми точками на зразок `10%=3300`, `20%=3300`).
2. До отримання кривої з EEPROM BMS у вебінтерфейсі та на дисплеї показується порожня смужка і `—` (`--`) з підказкою «Очікування даних з EEPROM BMS» / «Waiting for BMS EEPROM data»; просте відкриття вкладки EEPROM без читання/збереження не запускає перечитування.
3. Показники «Мін / Макс / Дельта», підсвітка MAX/MIN/балансування та пояснення різниці між «Заряд комірки» і «Дельта» працюють коректно в `uk` та `en`; `tsc --noEmit`, `lint_applet` і `compile_applet` проходять без помилок.

