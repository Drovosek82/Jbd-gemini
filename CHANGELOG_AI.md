# CHANGELOG_AI.md

## Мета
Додано діагностику MQTT-підключення на головний банер `mqtt_offline` (для ПК і мобільної версії без DevTools) та дедупліковане логування помилок підписки, ACL, відкинутих топіків і JSON `/state` у консоль браузера, не змінюючи протокол, ACL, облікові записи чи логіку безпеки.

## Змінені файли
- `src/lib/mqttCloudService.ts` — додано поля `warnedDropTopics: Set<string>` і `warnedDeletedHubs: Set<string>` (очищаються в `client.on('connect')`); у callback `client.subscribe()` додано `console.warn` для `err` та `granted` з `qos === 128` (відмова ACL); у `handleMessage()` додано одноразовий `console.warn` для топіків, які не починаються з `${prefix}/hubs/`, та для `hubId` із `deletedHubIds`; у `catch` блоці розбору `/state` додано `console.warn` із `this.lastParseError`. Поведінка `hub`/`node`/`repeater`, `s3`/`c3`, `allowMosfet`/`allowOta`/`allowEeprom`, облікових записів (`hub_user`/`viewer_user`/`admin_user`) і двомовності (`uk`/`en`) не змінена.
- `src/components/FleetDashboard.tsx` — імпортовано `sanitizeMqttPrefix`; у існуючий банер `isStale` (`sourceKind === 'mqtt_offline'`) додано компактний двомовний (`uk`/`en`) діагностичний блок, що показує активний префікс, `rxCount`, кількість знайдених хабів (`getHubList().length`), кількість прихованих/видалених хабів (`getDeletedHubIds().length`, якщо `> 0`), `lastRxTopic`, `lastError` і `lastParseError`.

## Що перевірити
1. На опублікованій версії (ПК і телефон) при статусі `Хмара: підключено` + `Хмара (MQTT) · офлайн` у жовтому банері видно рядок із префіксом, кількістю повідомлень, кількістю хабів, прихованими хабами (якщо є) та останньою темою.
2. При відмові підписки / ACL (`qos === 128`) або помилці `JSON /state` текст помилки відображається і в банері, і одноразово через `console.warn` у DevTools (без спаму при нормальному трафіку).
3. Якщо повідомлення мають префікс, що не збігається з `${prefix}/hubs/`, або стосуються видаленого хаба з `deletedHubIds`, попередження виводиться один раз за унікальний топік/`hubId` після кожного підключення.
