# CHANGELOG_AI.md

## Мета
Виправлено помилки компіляції C++ у прошивці: прибрано дубльовані аргументи за замовчуванням у обох гілках визначення `otaDirectCheck` в `firmware/ota_direct.h` та замінено тернарний оператор із різними типами ArduinoJson (`MemberProxy` і `JsonVariantConst`) на явний `if/else` у `firmware/mqtt_cloud.h`.

## Змінені файли
- `firmware/ota_direct.h` — у визначеннях `otaDirectCheck(bool force, uint32_t otaId, uint8_t replyNodeId)` в обох гілках (`#if defined(FW_ROLE_NODE)` на рядку 240 та `#else` для `hub`/`repeater` на рядку 608) прибрано дубльовані default values (`= false`, `= 0`, `= 0`); значення за замовчуванням залишено лише в оголошенні `firmware/GLOBAL_STATE.h:854`. Вплив: `hub`/`node`/`repeater`, `s3`/`c3`, `uk`/`en`.
- `firmware/mqtt_cloud.h` — у обробнику `eeprom == "write"` (ряди ~2999–3003) замінено `newValuesDoc[k] = verifyJson.containsKey(k) ? verifyJson[k] : kv.value();` на явний блок `if (verifyJson.containsKey(k)) { newValuesDoc[k] = verifyJson[k]; } else { newValuesDoc[k] = kv.value(); }`, щоб усунути конфлікт типів ArduinoJson (`MemberProxy` vs `JsonVariantConst`). Вплив: `hub`, `s3`/`c3`, `uk`/`en`.

## Що перевірити
1. Локальна або CI-збірка PlatformIO для всіх 6 конфігурацій (`hub`/`node`/`repeater` × `esp32-s3`/`esp32-c3`) має пройти без помилок дубльованих default arguments і тернарних типів ArduinoJson (у цьому середовищі `pio` / ESP32 toolchain відсутні, виконано лише статичну перевірку всіх заголовків).
2. Перевірено, що жодна інша функція в `firmware/*.h` не дублює default arguments із `firmware/GLOBAL_STATE.h` (зокрема `otaDirectTrigger`, `otaDirectSendStatus`, `mqttPublishUnifiedOtaStatus`).
3. Перевірено, що у `firmware/mqtt_cloud.h` та `firmware/ota_direct.h` немає інших тернарних операторів, які змішують `JsonDocument`/`MemberProxy` і `JsonVariantConst`.
