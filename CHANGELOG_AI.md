# CHANGELOG_AI.md

## Мета
Переведено керування MOSFET на реальне підтвердження від JBD BMS: прошивка перевіряє відповідь `0xE1`, перечитує `0x03` і звіряє фактичний `fetStatus`, повертаючи точну причину блокування з `protectionStatus`. Оновлено ESP-NOW, веб-сервер плат, MQTT і веб-додаток так, щоб перемикачі не змінювали стан без підтвердження, а помилки лишалися на екрані до ручного закриття.

## Змінені файли
- `firmware/strings.h` — додано локалізовані (`uk`/`en`) повідомлення результатів MOSFET і причин захисту
- `firmware/GLOBAL_STATE.h` — додано `MosfetResultCode`, `MosfetExecResult`, `canWriteMosfet`, `formatMosfetProtectionCauses`, `formatMosfetErrorMsg` та оновлено прототипи `controlMOSFET` і `sendMeshMosfetAndWait`
- `firmware/bms.h` — реалізовано окремий ліміт 3 с (`canWriteMosfet`), перевірку кадру `0xE1`, повторне читання `0x03` і розбір бітів `protectionStatus`
- `firmware/espnow_mesh.h` — додано `MeshMosfetAckPayload`, прибрано блокування `bmsDataMutex` на ноді та оновлено `sendMeshMosfetAndWait` на хабі
- `firmware/web_server.h` — оновлено `/api/nodes`, `/api/bms/mosfet` і `/control?cmd=mos` з локальним керуванням батареєю №1 на хабі, реальним `fetStatus`/`protectionStatus` і захистом збірки Repeater
- `firmware/mqtt_cloud.h` — додано `protectionStatus` у телеметрію, локальне керування батареєю №1 на хабі та сувору перевірку підтвердження MOSFET у MQTT
- `firmware/index.html` — оновлено перемикачі MOSFET (без завчасного перемикання, статус виконання, причина захисту під ключем, незникаючий блок помилки з закриттям)
- `firmware/html_page.h` — перегенеровано вбудовану веб-сторінку з `firmware/index.html`
- `src/lib/esp32WifiService.ts` — прокинуто `protectionStatus` і оновлення реального `fetStatus` із телеметрії ESP32
- `src/lib/mqttCloudService.ts` — додано зчитування `protectionStatus` у списку вузлів MQTT
- `src/lib/bleManager.ts` — прибрано фіктивну відповідь `DD E1 00 00 FF 1D 77`, додано реальне очікування `0xE1` + перечитування `0x03` у BLE та прокидання помилок у Wi-Fi
- `src/lib/useEnergySource.ts` — додано стан очікування MOSFET, причини захисту, декодування помилок MQTT і ручне закриття помилки
- `src/components/FleetDashboard.tsx` — прив'язано перемикачі до реального стану BMS, додано показ причин захисту та банера помилки з кнопкою закриття
- `src/components/Dashboard.tsx` — оновлено керування MOSFET через BLE/Wi-Fi/MQTT з реальним підтвердженням, показом причин захисту й закриттям помилки
- `CHANGELOG_AI.md` — створено новий файл (журнал останніх змін проєкту для синхронізації контексту)

## Що перевірити
1. Збірка прошивки ESP32 (`hub_s3`, `node_s3`, `node_c3`, `repeater_s3`, `repeater_c3` × `uk`/`en`) у середовищі з `arduino-cli` / CI
2. Керування ключами заряду й розряду на реальній JBD BMS по BLE, Wi-Fi (локально на хабі для №1 і через ESP-NOW для нодів) та MQTT, включно зі спробою увімкнення за активного захисту
3. Відображення стану «Виконується…», причин захисту під ключем, паузи 3 с між командами та ручного закриття помилки в інтерфейсі ESP32 і React-додатку
