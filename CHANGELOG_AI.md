# CHANGELOG_AI.md

## Мета
Розділено сутності **Нод** (плата-ретранслятор) і **Батарея / BMS** у прошивці хаба, спільних заголовках протоколу та веб-інтерфейсі: додано агрегати й окремі топіки батарей у MQTT, передачу власника слота (`ownerNodeId`, `ownerNodeName`) через ESP-NOW та HTTP API без порушення сумісності зі старими нодами й клієнтами MQTT.

## Змінені файли
- `firmware/mqtt_cloud.h` — у `mqttPublishState` додано кореневі агрегати по батареях (`avgVoltage`, `minVoltage`, `maxVoltage`, `totalCurrent`, `avgSoc`, `onlineCount`, `onlineBmsCount`, `maxBatteries`, `knownCount`, `totalCount`); масив батарей перейменовано на `"batteries"`, а `"nodes"` тимчасово залишено як застарілий псевдонім до видалення (та збільшено буфери `PSRAM_JSON_DOC` / `mqttClient`); для кожної онлайн-батареї та батареї №1 хаба публікується окремий retained-топік `mqttTopic("battery/<номер>/state")` з полями `hubId`, `id`, `batteryId`, `name`, `bmsName`, `ownerNodeId`, `ownerNodeName`, `online`, `bmsConnected`, напругою, струмом, потужністю, `soc`, ємністю, циклами, статусами MOSFET/захисту, хімією, температурами та комірками.
- `firmware/web_server.h` — у `GET /api/nodes` (`handleApiNodes`) та `GET /api/devices` (`handleApiDevices`) додано поля власника `ownerNodeId` (`1` для хаба, `2–10` для нодів) і `ownerNodeName` із реєстру слотів/пристроїв (а для нода в `/api/nodes` ще й `hubSlotOwners`), без змін POST-маршрутів.
- `firmware/espnow_mesh.h` — у кінець `MeshHeartbeatPayload` додано необов’язкове хвостове поле `slotOwners[10]` (`0` — вільно, `1` — хаб, `2–10` — номер нода-власника), у `HubDeviceEntry` збережено `nodeId` із `MSG_DEVICE_INFO` (з окремим NVS-ключем `node_ids`), додано функцію `getHubSlotOwnerInfo` для визначення власника кожного слота на хабі. Версію протоколу ESP-NOW не змінено: старі ноди продовжують читати `reservedSlotsMask` і ігнорують хвіст, а нові ноди безпечно приймають як старий, так і новий формат.
- `firmware/GLOBAL_STATE.h` — додано масив `hubSlotOwners` (під `FW_ROLE_NODE`) і оголошення `getHubSlotOwnerInfo` (під `FW_ROLE_HUB`).
- `firmware/index.html` та `firmware/html_page.h` — у виборі слота на ноді (`renderNodeSlotIdGrid`, `validateNodeSlotId`) заблоковані слоти показують «зайнято нодом #N» (або «зайнято (хаб)», якщо дані від старого хаба), а підписи власника на хабі (`fmtHubNodeOwnerLabel`) беруть `ownerNodeId` і `ownerNodeName` з API; `html_page.h` перегенеровано, усі 6 HTML-варіантів (`hub`, `node`, `repeater` × `uk`, `en`) перевірено.
- `CHANGELOG_AI.md` — оновлено журнал змін за результатами правок.

## Що перевірити
1. У MQTT-клієнті топік `state` має агрегати по батареях (`avgVoltage`, `minVoltage`, `maxVoltage`, `totalCurrent`, `avgSoc`, `onlineCount`, `totalCount`), основний масив `"batteries"` та тимчасовий застарілий псевдонім `"nodes"`.
2. Для кожної онлайн-батареї (і локальної батареї №1 хаба) є окремий retained-топік `battery/<номер>/state` з назвою BMS, власником (`ownerNodeId`, `ownerNodeName`) і станом.
3. У відповідях `GET /api/nodes` і `GET /api/devices` присутні `ownerNodeId` та `ownerNodeName`, а у веб-інтерфейсі блокований слот показує «зайнято нодом #N».
4. Старий нод (якщо є) працює з новим хабом без помилок (протокол ESP-NOW зворотно сумісний, версію не змінено).
5. Збірки `hub_s3` та `node`/`repeater` (`node_s3`, `node_c3`, `repeater_s3`, `repeater_c3`) проходять без помилок у CI (`.github/workflows/build-firmware.yml`) або через локальний `arduino-cli` (у цьому контейнері `arduino-cli` відсутній; локально перевірено всі 6 HTML-збірок через `firmware/generate_html.py` та синтаксис JS).
