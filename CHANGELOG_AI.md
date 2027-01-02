# CHANGELOG_AI.md

## Мета
Виправлено UX-пастку на сторінці `DevicesPage.tsx`: при помилці `control_not_connected` під час прив’язки/відв’язки вузла банер `bindFeedback` став інтерактивним і відкриває модалку входу `ControlLoginModal` з автоматичним повтором останньої команди після успішного входу. Додано дублюючу кнопку «Увійти для керування» поруч із банером і підсилено перевірку живого читального сокета в `connectControl()`.

## Змінені файли
- `src/components/DevicesPage.tsx` — розширено стан `bindFeedback` полями `errorCode`, `retryAction`, `retryLabel`. У `handleBindNode()` і `handleConfirmUnbind()` при `res.error === 'control_not_connected'` зберігається callback повтору команди та використовується актуальна перевірка режиму (`liveMqtt && !liveWifi`). Додано `openControlAuthForRetry()` (викликає `mqttCloudService.runWithControlAuth()` із відкладеною дією), банер для `control_not_connected` зроблено клікабельним із підкресленням, `cursor-pointer`, підтримкою клавіш `Enter`/`Space` і підказкою `tAuth.tapToSignIn`, а також додано компактну кнопку з іконкою `Lock` (`tAuth.signInToControl`).
- `src/lib/mqttCloudService.ts` — у `connectControl()` підсилено guard `ensureReader`: тепер `ensureReaderConnected(10000)` викликається, якщо `this.connectionState !== 'connected' || !this.client?.connected`, що гарантує живий читальний сокет перед підключенням `ctrlClient` і подальшим викликом `sendBindNodeCommand()` / `sendUnbindNodeCommand()`. Не зачіпає прошивку (`hub`/`node`/`repeater`, `s3`/`c3`) і збереження пароля керування.
- `src/lib/i18n.ts` — у блок `controlAuth` для обох мов (`uk`/`en`) додано ключі `tapToSignIn` («Натисніть, щоб увійти» / «Tap to sign in») та `signInToControl` («Увійти для керування» / «Sign in to control»).

## Що перевірити
1. У режимі MQTT без підключеного акаунта керування натиснути «Прив’язати до #2» на `DevicesPage` — червоний банер має показати «Підключіть акаунт керування MQTT — Натисніть, щоб увійти» (підкреслений, `cursor-pointer`) та кнопку «Увійти для керування».
2. Натиснути на текст банера (або на кнопку «Увійти для керування» на мобільному) — відкривається `ControlLoginModal` із підписом «Прив’язати до #2» і кнопкою «Підключити та виконати».
3. Після введення логіна/пароля `admin_user` (пароль не зберігається в `localStorage`) `connectControl` викликає `ensureReaderConnected` (якщо читального з’єднання ще не було або сокет закрито), переводить `ctrlClient` у `connected`, після чого `runPendingControlAction()` автоматично повторює `sendBindNodeCommand(2, mac)` без повторного натискання «Прив’язати».
4. Перевірити аналогічну поведінку для `handleConfirmUnbind()` при `control_not_connected` та перемикання мов `uk`/`en`.
