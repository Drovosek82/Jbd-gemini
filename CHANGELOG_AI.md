# CHANGELOG_AI.md

## Мета
Додано кнопку відновлення прихованих/видалених MQTT-хабів (`deletedHubIds`) прямо на банер `isStale` (`sourceKind === 'mqtt_offline'`) у `FleetDashboard.tsx`, оскільки `MqttCloudTab.tsx` не підключений у UI та відновити хаб з екрана було неможливо.

## Змінені файли
- `src/components/FleetDashboard.tsx` — усередині банера `isStale` (`mqtt_offline`) поруч із кнопкою «Перевірити з’єднання» додано умовну кнопку, яка показується лише при `diagDeleted > 0` (`mqttCloudService.getDeletedHubIds().length > 0`) і викликає існуючий `mqttCloudService.restoreAllDeletedHubs()` (очищає `deletedHubIds`, видаляє `jbd_mqtt_deleted_hubs_v1` з `localStorage` і перепідписується на топіки хабів). Текст локалізовано для `uk` і `en`. Поведінка `hub`/`node`/`repeater`, `s3`/`c3`, облікових записів (`hub_user`/`viewer_user`/`admin_user`) і захистів `allowMosfet`/`allowOta`/`allowEeprom` не змінена.

## Що перевірити
1. При `Приховано: N` (`N > 0`) у жовтому банері показується зелена кнопка «Відновити приховані хаби (N)» / «Restore hidden hubs (N)».
2. Після натискання кнопки `deletedHubIds` і ключ `jbd_mqtt_deleted_hubs_v1` очищаються, виконується повторна підписка, і хаб `jbd-hub-cc5f1c` одразу з’являється в селекторі шапки та переходить у статус онлайн при отриманні повідомлень.
3. При `diagDeleted === 0` кнопка відновлення не відображається.
