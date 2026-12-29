# CHANGELOG_AI.md

## Мета
Перероблено вкладку `BoardsPage` (`src/components/BoardsPage.tsx`) у графічний покроковий майстер з окремими вікнами-кроками, inline SVG-схемами та автоматичним блокуванням несумісних або невикористаних параметрів залежно від вибору на попередніх кроках. Логіка керування MOSFET, `allowMosfet` і правила нумерації батарей (`hub = #1`, `node = #2–10`) не змінювалися.

## Змінені файли
- `src/components/BoardsPage.tsx` — замість верхнього блока з 5 одночасними `<select>` реалізовано окремі вікна-кроки (`WizardStepId`: `action` → `board` → `connection` → динамічні кроки `repeater_info` / `ble_diagram` / `wifi_creds` / `mqtt_creds` / `flash_action` / `ble_connect` / `wifi_test` / `update_action`); додано SVG-компоненти `ActionModeSvg`, `RoleCardSvg`, `ChipModelSvg`, `ConnectionModeSvg`, `UsbCableDiagramSvg` і `BoardTopologySvg`; реалізовано прапорці блокування `boardAutoLocked` (автопідстановка з вибраної знайденої плати з кнопкою «Змінити вручну»), `c3Locked` (`effectiveRole === 'hub'`), `hubLocked` (`board === 'c3'`), `mqttLocked` (`effectiveRole !== 'hub'`) і `bleModeLocked` (`effectiveRole === 'repeater'`), а також блок `lockedReasons` і автокорекцію `connectionMode` при зміні ролі (`repeater` → `wifi`, `node` + `wifi_mqtt` → `wifi`); збережено двомовність `uk`/`en`, діалог підтвердження перезапису плати та всі обробники USB/BLE/Wi-Fi/MQTT (порт `8084` за замовчуванням).

## Що перевірити
1. При виборі `hub` картка `ESP32-C3` заблокована (`disabled`, іконка `Lock`), а при виборі `ESP32-C3` заблокована картка `hub`; роль `repeater` блокує `Bluetooth` і `Wi-Fi + MQTT` та автоматично залишає локальну точку `AP`, а роль `node` блокує `Wi-Fi + MQTT`.
2. У режимі «Оновити наявну плату» при виборі знайденої плати її роль/модель/мова автоматично підставляються й блокуються (`boardAutoLocked`), а кнопка «Змінити вручну» розблоковує редагування.
3. У режимі `Bluetooth` та `Wi-Fi` невикористовувані кроки (`wifi_creds`, `mqtt_creds`) відсутні у ланцюжку вікон і позначені як заблоковані; підтвердження «Ви впевнені? Плата буде перезаписана» спрацьовує перед `executeUsbFlash` та `executeHubMqttOta`; обидві мови (`uk`/`en`) і обидві теми (`light`/`dark`) відображаються коректно.
