// Converts technical BLE / Wi-Fi / MQTT / USB / OTA errors into plain-language guidance
import {
  detectUserOs,
  getOpenPortTipsForOs,
  getSerialUserOsLabel,
  isSerialOpenPortError,
} from './espWebFlasher';

export type ErrorDomain = 'ble' | 'wifi' | 'mqtt' | 'usb' | 'ota';

export interface FriendlyErrorInfo {
  title: string;
  whatHappened: string;
  whatToDo: string;
  techDetail?: string;
}

export interface FriendlyErrorInput {
  domain: ErrorDomain;
  rawError?: string | null;
  errorCode?: string | null;
  errorText?: string | null;
  cmdTopic?: string | null;
  lang: 'uk' | 'en';
}

export function getFriendlyError(input: FriendlyErrorInput): FriendlyErrorInfo {
  const { domain, rawError, errorCode, errorText, cmdTopic, lang } = input;
  const uk = lang === 'uk';
  const combined = [errorCode, errorText, rawError].filter(Boolean).join(' ').trim();
  const low = combined.toLowerCase();
  const techDetail = combined ? combined.slice(0, 220) : undefined;

  if (domain === 'ble') {
    if (low.includes('cancel') || low.includes('chosen') || low.includes('aborted')) {
      return {
        title: uk ? 'Вибір пристрою скасовано' : 'Device selection canceled',
        whatHappened: uk
          ? 'Вікно пошуку Bluetooth було закрито до вибору батареї.'
          : 'The Bluetooth chooser was closed before selecting a battery.',
        whatToDo: uk
          ? 'Натисніть «Спробувати ще раз», виберіть свою батарею (BMS) зі списку та натисніть «Спарувати».'
          : 'Tap "Try again", pick your battery (BMS) from the list, and confirm pairing.',
        techDetail,
      };
    }
    if (low.includes('not supported') || low.includes('no bluetooth') || low.includes('unavailable')) {
      return {
        title: uk ? 'Браузер не підтримує Bluetooth' : 'Bluetooth is not supported here',
        whatHappened: uk
          ? 'Поточний браузер або пристрій не дозволяє напряму підключатися по Bluetooth.'
          : 'This browser or device does not support direct Web Bluetooth connections.',
        whatToDo: uk
          ? 'Відкрийте додаток у Chrome або Edge (на Android/ПК) або підключіться через Wi-Fi чи Хмару (MQTT).'
          : 'Open this app in Chrome or Edge (Android/desktop), or connect via Wi-Fi or Cloud (MQTT).',
        techDetail,
      };
    }
    return {
      title: uk ? 'Плату не знайдено по Bluetooth' : 'Board not found over Bluetooth',
      whatHappened: uk
        ? 'Не вдалося встановити пряме Bluetooth-з’єднання з керуванням батареєю (BMS).'
        : 'Could not establish a direct Bluetooth connection to the battery (BMS).',
      whatToDo: uk
        ? 'Перевірте, що Bluetooth увімкнено, плата поруч (до 3–5 м) і до неї зараз не підключений інший телефон.'
        : 'Check that Bluetooth is on, the board is nearby (3–5 m), and no other phone is currently connected to it.',
      techDetail,
    };
  }

  if (domain === 'wifi') {
    if (low.includes('password') || low.includes('auth') || low.includes('wrong_pass') || low.includes('bad_auth')) {
      return {
        title: uk ? 'Невірний пароль Wi-Fi' : 'Incorrect Wi-Fi password',
        whatHappened: uk
          ? 'Плата не змогла підключитися до роутера через помилку входу.'
          : 'The board could not sign in to your router.',
        whatToDo: uk
          ? 'Перевірте правильність пароля та назви мережі. Плата підтримує Wi-Fi лише 2,4 ГГц (не 5 ГГц).'
          : 'Double-check the password and network name. The board supports 2.4 GHz Wi-Fi only (not 5 GHz).',
        techDetail,
      };
    }
    if (low.includes('no_ap') || low.includes('not found') || low.includes('ssid')) {
      return {
        title: uk ? 'Мережу Wi-Fi не знайдено' : 'Wi-Fi network not found',
        whatHappened: uk
          ? 'Плата не бачить вказану мережу Wi-Fi.'
          : 'The board cannot see the entered Wi-Fi network.',
        whatToDo: uk
          ? 'Перевірте назву мережі (з урахуванням великих/малих літер) і переконайтеся, що увімкнено діапазон Wi-Fi лише 2,4 ГГц.'
          : 'Check the network name (case-sensitive) and ensure a 2.4 GHz Wi-Fi band is enabled.',
        techDetail,
      };
    }
    if (low.includes('cors') || low.includes('mixed') || low.includes('https')) {
      return {
        title: uk ? 'Браузер заблокував локальний запит' : 'Browser blocked local request',
        whatHappened: uk
          ? 'Сторінка, відкрита через захищене з’єднання (HTTPS), не завжди може звертатися до локальної IP-адреси.'
          : 'A page opened over HTTPS may be blocked from contacting a local HTTP IP address.',
        whatToDo: uk
          ? 'Спробуйте підключитися через Хмару (MQTT) або відкрийте веб-інтерфейс плати напряму за її IP-адресою в новій вкладці.'
          : 'Use Cloud (MQTT) instead, or open the board web interface directly at its IP address in a new tab.',
        techDetail,
      };
    }
    return {
      title: uk ? 'Не вдалося з’єднатися по Wi-Fi' : 'Could not connect over Wi-Fi',
      whatHappened: uk
        ? 'Хаб або вузол не відповів за вказаною адресою.'
        : 'The Hub or Node did not respond at that address.',
      whatToDo: uk
        ? 'Перевірте, що телефон і плата в одній мережі Wi-Fi (лише 2,4 ГГц), живлення увімкнено, а IP-адреса правильна.'
        : 'Make sure your phone and board are on the same 2.4 GHz Wi-Fi network, the board is powered on, and the IP is correct.',
      techDetail,
    };
  }

  if (domain === 'mqtt') {
    if (low.includes('auth') || low.includes('not authorized') || low.includes('bad user') || low.includes('bad_pass') || low.includes('connack 4') || low.includes('connack 5')) {
      return {
        title: uk ? 'Невірний логін або пароль брокера' : 'Wrong broker username or password',
        whatHappened: uk
          ? 'Хмарний сервер (MQTT) відхилив облікові дані.'
          : 'The cloud server (MQTT) rejected your login credentials.',
        whatToDo: uk
          ? 'Перевірте логін і пароль у налаштуваннях кластера EMQX Cloud та введіть їх без зайвих пробілів.'
          : 'Check your username and password in EMQX Cloud and re-enter them without extra spaces.',
        techDetail,
      };
    }
    if (low.includes('1883') || low.includes('8883') || low.includes('tcp') || low.includes('websocket')) {
      return {
        title: uk ? 'Потрібен порт WebSocket (WSS)' : 'WebSocket (WSS) port required',
        whatHappened: uk
          ? 'Браузер не може підключатися через звичайний TCP-порт (1883/8883).'
          : 'Browsers cannot connect over a plain TCP port (1883/8883).',
        whatToDo: uk
          ? 'Вкажіть порт WebSocket TLS — для EMQX Cloud це зазвичай 8084.'
          : 'Use the WebSocket TLS port — for EMQX Cloud this is usually 8084.',
        techDetail,
      };
    }
    if (low.includes('offline')) {
      return {
        title: uk ? 'Брокер працює, але хаб не в мережі' : 'Broker connected, Hub is offline',
        whatHappened: uk
          ? 'Додаток успішно підключився до хмари, але від хаба зараз немає свіжих даних.'
          : 'The app reached the cloud broker, but the Hub is not sending live data right now.',
        whatToDo: uk
          ? 'Перевірте живлення хаба, його домашній Wi-Fi (лише 2,4 ГГц) та чи однаковий префікс теми в хабі й додатку.'
          : 'Check Hub power, its 2.4 GHz home Wi-Fi connection, and confirm the topic prefix matches on both sides.',
        techDetail,
      };
    }
    return {
      title: uk ? 'Не вдалося підключитися до Хмари (MQTT)' : 'Could not connect to Cloud (MQTT)',
      whatHappened: uk
        ? 'З’єднання з хмарним сервером перервано або не встановлено.'
        : 'Connection to the cloud server failed or timed out.',
      whatToDo: uk
        ? 'Перевірте доступ до інтернету, адресу брокера (без https://), порт 8084 і правильність пароля.'
        : 'Check your internet connection, broker host (without https://), port 8084, and password.',
      techDetail,
    };
  }

  if (domain === 'usb') {
    if (low.includes('not responding') || low.includes('pong') || low.includes('не відповідає')) {
      return {
        title: uk ? 'Плата не відповідає по USB' : 'Board not responding over USB',
        whatHappened: uk
          ? 'Кабель підключено, але плата не повернула сигнал готовності.'
          : 'The port opened, but the board did not send a ready reply.',
        whatToDo: uk
          ? 'Натисніть кнопку RESET на платі, перевірте, що вибрано правильний COM-порт і кабель передає дані (не лише зарядка).'
          : 'Press RESET on the board, verify you picked the right serial port, and ensure the USB cable supports data.',
        techDetail,
      };
    }
    if (isSerialOpenPortError(combined)) {
      const os = detectUserOs();
      const osLabel = getSerialUserOsLabel(os);
      const tips = getOpenPortTipsForOs(uk ? 'uk' : 'en', os);
      return {
        title: uk
          ? `Не вдалося відкрити USB-порт плати${osLabel ? ` (${osLabel})` : ''}`
          : `Could not open the board USB port${osLabel ? ` (${osLabel})` : ''}`,
        whatHappened: uk
          ? 'Браузер не зміг відкрити порт: він може бути зайнятий, бракує драйвера або потрібні права доступу.'
          : 'The browser could not open the port: it may be busy, missing a driver, or lacking permission.',
        whatToDo: tips.join(' '),
        techDetail,
      };
    }
    if (low.includes('busy') || low.includes('in use') || low.includes('locked')) {
      return {
        title: uk ? 'Порт USB зайнятий іншою програмою' : 'USB port is busy',
        whatHappened: uk
          ? 'Інша вкладка браузера або програма (наприклад, Arduino IDE) зараз використовує цей порт.'
          : 'Another browser tab or app (such as Arduino IDE) is holding this port open.',
        whatToDo: uk
          ? 'Закрийте інші програми/вкладки, що працюють із платою, перепідключіть кабель і спробуйте ще раз.'
          : 'Close other apps or tabs using the board, replug the cable, and try again.',
        techDetail,
      };
    }
    return {
      title: uk ? 'Помилка підключення по USB' : 'USB connection failed',
      whatHappened: uk
        ? 'Не вдалося відкрити з’єднання з платою або передати налаштування.'
        : 'Could not open the USB connection or send settings to the board.',
      whatToDo: uk
        ? 'Використовуйте Chrome або Edge на комп’ютері, перевірте кабель із передачею даних і натисніть «Спробувати ще раз».'
        : 'Use Chrome or Edge on desktop, check your data USB cable, and press "Try again".',
      techDetail,
    };
  }

  // OTA domain
  if (low.includes('hub battery') || low.includes('батарея хаба') || low.includes('hub_battery')) {
    return {
      title: uk ? 'Оновлюється разом із хабом' : 'Updates together with Hub',
      whatHappened: uk
        ? 'Слот №1 — це вбудована батарея самого хаба.'
        : 'Slot #1 is the Hub’s own local battery.',
      whatToDo: uk
        ? 'Оновіть прошивку хаба — батарея №1 отримає оновлення автоматично.'
        : 'Update the Hub firmware — battery #1 updates automatically with it.',
      techDetail,
    };
  }
  if (low.includes('legacy_mqtt_format')) {
    return {
      title: uk ? 'Старий формат MQTT (до 1.0.56)' : 'Legacy MQTT format (before 1.0.56)',
      whatHappened: uk
        ? 'Хаб працює на прошивці зі старим форматом MQTT (до 1.0.56).'
        : 'The Hub is running firmware with the legacy MQTT topic format (before 1.0.56).',
      whatToDo: uk
        ? 'Віддалені команди для нього недоступні: оновіть хаб локально (Оновлення Wi-Fi → відкрити плату) або по USB.'
        : 'Remote commands are unavailable for it: update the Hub locally (Wi-Fi Update → open board) or via USB.',
      techDetail,
    };
  }
  if (low.includes('cmd_not_subscribed')) {
    return {
      title: uk ? 'Підписка на команди не працює' : 'Command subscription failed',
      whatHappened: uk
        ? 'Хаб не отримав власний пробний пакет у темі команд.'
        : 'The Hub did not receive its own probe packet on the command topic.',
      whatToDo: uk
        ? 'Підписка на команди не працює: перевірте права облікового запису хаба на підписку jbd/+/hubs/+/cmd (або замініть jbd на свій префікс).'
        : 'Command subscription failed: check the Hub account subscribe permission for jbd/+/hubs/+/cmd (or replace jbd with your prefix).',
      techDetail,
    };
  }
  if (low.includes('no_hub_selected')) {
    return {
      title: uk ? 'Не обрано конкретний хаб' : 'No specific Hub selected',
      whatHappened: uk
        ? 'Не можна відправити команду, поки не вибрано цільовий хаб.'
        : 'Cannot send a command until a target Hub is selected.',
      whatToDo: uk
        ? 'Дочекайтеся появи хаба у верхньому списку та виберіть його.'
        : 'Wait for a Hub to appear in the header selector and choose it.',
      techDetail,
    };
  }
  if (low.includes('hub_version_unknown')) {
    return {
      title: uk ? 'Версія прошивки хаба ще не відома' : 'Hub firmware version unknown',
      whatHappened: uk
        ? 'Додаток ще не отримав версію прошивки обраного хаба.'
        : 'The app has not received the firmware version of the selected Hub yet.',
      whatToDo: uk
        ? 'Зачекайте оновлення статусу хаба (кілька секунд) і повторіть спробу.'
        : 'Wait a few seconds for the Hub status update and try again.',
      techDetail,
    };
  }
  if (low.includes('hub_no_response')) {
    const targetCmdTopic = cmdTopic?.trim() || '<prefix>/hubs/<hubId>/cmd';
    return {
      title: uk ? 'Хаб не відповів на команду оновлення' : 'The Hub did not respond to the update command',
      whatHappened: uk
        ? 'За 15 секунд не надійшов ні реальний статус оновлення, ні відповідь на команду від хаба.'
        : 'No real update status or command reply was received from the Hub within 15 seconds.',
      whatToDo: uk
        ? `Перевірте: дозвіл віддаленого оновлення на сторінці хаба, права акаунта керування (публікація в ${targetCmdTopic}), що хаб онлайн.`
        : `Check: remote update permission on the Hub page, control account permissions (publish to ${targetCmdTopic}), and that the Hub is online.`,
      techDetail,
    };
  }
  if (low.includes('allowota') || low === 'disabled' || low.includes('disabled')) {
    return {
      title: uk ? 'Хаб не дозволяє віддалене оновлення' : 'The Hub does not allow remote updates',
      whatHappened: uk
        ? 'На хабі вимкнено дозвіл на прийом команд оновлення з хмари (allowOta=false).'
        : 'Remote update permission is turned off on the Hub (allowOta=false).',
      whatToDo: uk
        ? 'Відкрийте веб-інтерфейс хаба → «Хмара (MQTT)» і увімкніть дозвіл на віддалене OTA.'
        : 'Open the Hub web interface → "MQTT Cloud" and enable remote OTA updates.',
      techDetail,
    };
  }
  if (low.includes('hub_offline')) {
    return {
      title: uk ? 'Хаб офлайн' : 'Hub is offline',
      whatHappened: uk
        ? 'Хаб втратив підключення до Wi-Fi або MQTT-брокера (код: hub_offline).'
        : 'The Hub lost Wi-Fi or MQTT broker connectivity (code: hub_offline).',
      whatToDo: uk
        ? 'Перевірте живлення хаба, домашній Wi-Fi роутер і доступ до інтернету, потім повторіть спробу.'
        : 'Check Hub power, Wi-Fi router, and internet access, then retry.',
      techDetail,
    };
  }
  if (low.includes('clock_not_synced')) {
    return {
      title: uk ? 'Годинник хаба ще не синхронізований' : 'The Hub clock is not synced yet',
      whatHappened: uk
        ? 'Хаб ще не отримав точний час (NTP), тому відхилив команду оновлення.'
        : 'The Hub has not synced its clock (NTP) yet, so it rejected the update command.',
      whatToDo: uk
        ? 'Перевірте доступ хаба до інтернету, зачекайте кілька секунд і спробуйте ще раз.'
        : 'Check the Hub internet access, wait a few seconds, and try again.',
      techDetail,
    };
  }
  if (low.includes('expired')) {
    return {
      title: uk ? 'Команда застаріла (перевірте час на телефоні)' : 'Command expired (check the time on your phone)',
      whatHappened: uk
        ? 'Мітка часу команди відрізняється від годинника хаба.'
        : 'The command timestamp differs too much from the Hub clock.',
      whatToDo: uk
        ? 'Увімкніть автоматичний час на телефоні/ПК і повторіть спробу.'
        : 'Enable automatic date & time on your phone/PC and try again.',
      techDetail,
    };
  }
  if (low.includes('missing_id') || low.includes('missing_ts')) {
    return {
      title: uk ? 'Некоректна команда' : 'Invalid command',
      whatHappened: uk
        ? 'Команда оновлення не містила обов’язкового ідентифікатора або мітки часу.'
        : 'The update command was missing a required id or timestamp.',
      whatToDo: uk
        ? 'Оновіть сторінку додатка і спробуйте ще раз.'
        : 'Refresh the app and try again.',
      techDetail,
    };
  }
  if (low.includes('control_not_connected')) {
    return {
      title: uk ? 'Не підключено обліковий запис керування' : 'Control MQTT account not connected',
      whatHappened: uk
        ? 'Для запуску OTA через MQTT потрібне підключення з правами керування (publish у /cmd).'
        : 'Triggering OTA via MQTT requires the control account connection (publish to /cmd).',
      whatToDo: uk
        ? 'У вкладці «Хмара (MQTT)» увійдіть у панель керування або відкрийте локальний веб-інтерфейс Хаба.'
        : 'Sign in inside the "Cloud (MQTT)" control panel, or open the Hub web interface directly.',
      techDetail,
    };
  }
  if (low.includes('ota_in_progress')) {
    return {
      title: uk ? 'Оновлення вже триває' : 'Update is already in progress',
      whatHappened: uk
        ? 'Хаб зараз завантажує або передає іншу прошивку.'
        : 'The Hub is currently busy downloading or transferring another firmware.',
      whatToDo: uk
        ? 'Зачекайте завершення поточного оновлення і повторіть спробу.'
        : 'Wait for the current update to complete, then try again.',
      techDetail,
    };
  }
  if (low.includes('already_latest')) {
    return {
      title: uk ? 'Вже встановлено останню версію' : 'Already on latest firmware',
      whatHappened: uk
        ? 'На платі вже працює найновіша версія з manifest.json.'
        : 'The board is already running the latest version from manifest.json.',
      whatToDo: uk
        ? 'Додаткових дій не потрібно.'
        : 'No further action is required.',
      techDetail,
    };
  }
  if (low.includes('no_previous_version')) {
    return {
      title: uk ? 'Немає попередньої версії для відкату' : 'No previous version for rollback',
      whatHappened: uk
        ? 'У manifest.json відсутнє поле previousVersion або посилання на попередній бінарник.'
        : 'manifest.json does not contain previousVersion or a valid binary URL.',
      whatToDo: uk
        ? 'Зачекайте наступної збірки прошивки в CI або прошийте потрібну версію через USB.'
        : 'Wait for the next CI firmware build or flash the required version via USB.',
      techDetail,
    };
  }
  if (low.includes('already_on_previous')) {
    return {
      title: uk ? 'Вже встановлено попередню версію' : 'Already on previous version',
      whatHappened: uk
        ? 'Плата вже працює на тій версії, що вказана в previousVersion.'
        : 'The board is already running the version listed in previousVersion.',
      whatToDo: uk
        ? 'Відкат не потрібен.'
        : 'No rollback is required.',
      techDetail,
    };
  }
  if (low.includes('unknown_image_key')) {
    return {
      title: uk ? 'Невідомий тип прошивки плати' : 'Unknown firmware imageKey',
      whatHappened: uk
        ? 'Вузол має застарілу прошивку або не передав свій imageKey для вибору бінарного файлу.'
        : 'The node did not report its firmware imageKey.',
      whatToDo: uk
        ? 'Оновіть цей вузол один раз через USB (або локальний /update), щоб увімкнути віддалене OTA.'
        : 'Update this node once via USB (or local /update) to enable remote OTA.',
      techDetail,
    };
  }
  if (low.includes('md5_mismatch')) {
    return {
      title: uk ? 'Пошкоджений файл прошивки (MD5)' : 'Firmware checksum mismatch (MD5)',
      whatHappened: uk
        ? 'Контрольна сума завантаженої прошивки не збіглася з еталоном із manifest.json.'
        : 'Downloaded firmware MD5 did not match the manifest.json checksum.',
      whatToDo: uk
        ? 'Перевірте стабільність Wi-Fi/інтернету на хабі та повторіть оновлення.'
        : 'Check Hub Wi-Fi/internet stability and try updating again.',
      techDetail,
    };
  }
  if (low.includes('psram_not_available') || low.includes('out_of_psram')) {
    return {
      title: uk ? 'Недостатньо PSRAM на хабі' : 'Insufficient PSRAM on Hub',
      whatHappened: uk
        ? 'Хаб не зміг виділити буфер у PSRAM для тимчасового зберігання прошивки вузла.'
        : 'Hub could not allocate PSRAM memory to stage node firmware.',
      whatToDo: uk
        ? 'Переконайтеся, що на хабі ESP32-S3 увімкнено PSRAM (OPI), або перезавантажте хаб і спробуйте ще раз.'
        : 'Ensure OPI PSRAM is enabled on the ESP32-S3 Hub, or reboot the Hub and try again.',
      techDetail,
    };
  }
  if (low.includes('heap') || low.includes('out_of_memory') || low.includes('low_mem')) {
    return {
      title: uk ? 'Недостатньо оперативної пам’яті (heap)' : 'Insufficient RAM (heap)',
      whatHappened: uk
        ? 'На платі забракло суцільної вільної пам’яті для завантаження прошивки або TLS-сесії.'
        : 'The board did not have enough contiguous free RAM for the firmware download or TLS session.',
      whatToDo: uk
        ? 'Перезавантажте плату, щоб звільнити пам’ять, і повторіть спробу або оновіть локально (Wi-Fi/USB).'
        : 'Reboot the board to free RAM and retry, or update locally (Wi-Fi/USB).',
      techDetail,
    };
  }
  if (low.includes('tls') || low.includes('ssl') || low.includes('cert')) {
    return {
      title: uk ? 'Помилка TLS/HTTPS-з’єднання' : 'TLS/HTTPS connection error',
      whatHappened: uk
        ? 'Не вдалося встановити захищене HTTPS-з’єднання з сервером прошивок (TLS/сертифікат/час NTP).'
        : 'Could not establish a secure HTTPS connection to the firmware server (TLS/certificate/NTP time).',
      whatToDo: uk
        ? 'Перевірте інтернет/DNS та синхронізацію часу (NTP) на платі, перезавантажте її і повторіть спробу.'
        : 'Check internet/DNS and NTP time sync on the board, reboot it, and try again.',
      techDetail,
    };
  }
  if (low.includes('manifest_fetch_failed') || low.includes('manifest_https_begin_failed') || low.includes('manifest_json_error') || low.includes('manifest_missing_url')) {
    return {
      title: uk ? 'Не вдалося отримати manifest.json' : 'Failed to fetch manifest.json',
      whatHappened: uk
        ? 'Хаб не зміг завантажити або прочитати список версій прошивки з GitHub.'
        : 'Hub could not download or parse the firmware manifest from GitHub.',
      whatToDo: uk
        ? 'Перевірте вихід у інтернет на Wi-Fi роутері хаба та системний час (NTP).'
        : 'Check internet access on the Hub Wi-Fi router and NTP clock sync.',
      techDetail,
    };
  }
  const httpCodeMatch = /http_code=(-?\d+)/i.exec(low);
  const bytesRatioMatch = /(\d+\s*\/\s*\d+)/.exec(combined);
  const bytesSuffix = bytesRatioMatch
    ? (uk ? ` (передано ${bytesRatioMatch[1]} байт)` : ` (transferred ${bytesRatioMatch[1]} bytes)`)
    : '';
  if (httpCodeMatch) {
    const httpCode = httpCodeMatch[1];
    const isClientErr = httpCode.startsWith('-');
    return {
      title: uk
        ? (isClientErr ? `Помилка HTTP-клієнта (${httpCode})` : `Сервер повернув помилку HTTP ${httpCode}`)
        : (isClientErr ? `HTTP client error (${httpCode})` : `Server returned HTTP ${httpCode}`),
      whatHappened: uk
        ? `Передача файлу прошивки перервалася з кодом ${httpCode}${bytesSuffix}.`
        : `Firmware transfer failed with code ${httpCode}${bytesSuffix}.`,
      whatToDo: uk
        ? (httpCode === '-11'
            ? 'Таймаут читання потоку: підсуньте вузол ближче до хаба й повторіть спробу.'
            : isClientErr
              ? 'Перевірте сигнал між вузлом і тимчасовою Wi-Fi точкою хаба та повторіть спробу.'
              : 'Перевірте наявність файлу прошивки та повторіть спробу.')
        : (httpCode === '-11'
            ? 'Read timeout: move the node closer to the Hub and try again.'
            : isClientErr
              ? 'Check signal quality between the Node and Hub temporary Wi-Fi AP and retry.'
              : 'Verify the firmware file is available and retry.'),
      techDetail,
    };
  }
  const httpMatch = /http_status_(\d+)/i.exec(low) || /(?:manifest|firmware)_http_(\d+)/i.exec(low);
  if (httpMatch) {
    const httpCode = httpMatch[1];
    return {
      title: uk ? `Сервер повернув помилку HTTP ${httpCode}` : `Server returned HTTP ${httpCode}`,
      whatHappened: uk
        ? `Не вдалося завантажити файл оновлення з сервера (код відповіді HTTP ${httpCode}).`
        : `Failed to download update file from server (HTTP status ${httpCode}).`,
      whatToDo: uk
        ? 'Перевірте наявність релізу на GitHub (код 404 означає відсутній файл) і спробуйте пізніше.'
        : 'Check if the firmware release file exists on GitHub (404 = file missing) and retry.',
      techDetail,
    };
  }
  if (low.includes('node_unreachable') || low.includes('node_offline') || low.includes('node_timeout')) {
    return {
      title: uk ? 'Вузол недосяжний або не відповів' : 'Node unreachable or did not respond',
      whatHappened: uk
        ? 'Вузол не підтвердив запуск OTA за виділений час або втратив зв’язок із хабом.'
        : 'The node did not acknowledge the OTA request or lost connection to the Hub.',
      whatToDo: uk
        ? 'Перевірте живлення вузла, канал ESP-NOW та відстань до хаба (чи репітера) і повторіть спробу.'
        : 'Check node power, ESP-NOW channel, and range to Hub/Repeater, then try again.',
      techDetail,
    };
  }
  if (low.includes('node_ap_connect_failed') || low.includes('node_http_connect_failed')) {
    return {
      title: uk ? 'Вузол не зміг підключитися до Wi-Fi точки хаба' : 'Node failed to connect to Hub OTA Wi-Fi AP',
      whatHappened: uk
        ? 'Під час передачі прошивки вузол не зумів під’єднатися до тимчасової Wi-Fi мережі хаба або HTTP-сервера.'
        : 'The node could not join the Hub temporary Wi-Fi AP or open the HTTP firmware stream.',
      whatToDo: uk
        ? 'Розмістіть вузол ближче до хаба на час оновлення та переконайтеся, що на каналі немає сильних перешкод.'
        : 'Move the node closer to the Hub during OTA and reduce 2.4 GHz Wi-Fi interference.',
      techDetail,
    };
  }
  if (low.includes('flash_write_error') || low.includes('invalid_magic_byte') || low.includes('chip_id_mismatch')) {
    return {
      title: uk ? 'Помилка запису прошивки у флеш-пам’ять' : 'Flash write or firmware image error',
      whatHappened: uk
        ? 'Запис бінарного образу перервався або файл не підходить для цього чипа ESP32.'
        : 'Writing to flash failed or the firmware binary does not match this ESP32 chip.',
      whatToDo: uk
        ? 'Перевірте стабільність живлення плати та відповідність imageKey (S3 vs C3), потім повторіть спробу.'
        : 'Check board power stability and verify imageKey (S3 vs C3), then try again.',
      techDetail,
    };
  }
  if (low.includes('firmware_https_begin_failed')) {
    return {
      title: uk ? 'Хаб не зміг підключитися до GitHub по HTTPS' : 'Hub could not connect to GitHub over HTTPS',
      whatHappened: uk
        ? 'Це помилка HTTPS-підключення самого хаба до raw.githubusercontent.com (TLS, DNS або брак суцільної RAM на платі), а не слабкий Wi-Fi біля вузла.'
        : 'The Hub failed to open an HTTPS connection to raw.githubusercontent.com (TLS, DNS, or low contiguous RAM on the Hub), not weak Wi-Fi near the node.',
      whatToDo: uk
        ? 'Перевірте інтернет/DNS на хабі та діагностичний лог OTA (heap/max/tls), перезавантажте хаб і повторіть спробу або оновіть локально (Wi-Fi/USB).'
        : 'Check internet/DNS on the Hub and the OTA diagnostic log (heap/max/tls), reboot the Hub and retry, or update locally (Wi-Fi/USB).',
      techDetail,
    };
  }
  if (low.includes('http_drop') || low.includes('bytes=') || low.includes('download_truncated') || low.includes('size_mismatch') || low.includes('invalid_firmware_size') || low.includes('firmware_download_failed')) {
    return {
      title: uk ? 'Передача прошивки обірвалася' : 'Firmware transfer interrupted',
      whatHappened: uk
        ? `Завантаження бінарного файлу обірвалося або розмір не збігся з manifest.json${bytesSuffix}.`
        : `Binary download was interrupted or its size did not match manifest.json${bytesSuffix}.`,
      whatToDo: uk
        ? 'Перевірте стабільність Wi-Fi (підсуньте вузол ближче до хаба), після чого повторіть оновлення.'
        : 'Check Wi-Fi stability (move the node closer to the Hub), then retry the update.',
      techDetail,
    };
  }
  if (low.includes('node_ota_timeout') || low.includes('timeout')) {
    return {
      title: uk ? 'Перевищено час очікування оновлення' : 'Update timed out',
      whatHappened: uk
        ? 'Пристрій не встиг завершити передачу або перезапуск у відведений час.'
        : 'The device did not finish transferring or rebooting in time.',
      whatToDo: uk
        ? 'Перевірте живлення та відстань між хабом і вузлом, зачекайте хвилину й спробуйте ще раз.'
        : 'Check power and distance between Hub and Node, wait a minute, and try again.',
      techDetail,
    };
  }
  return {
    title: uk ? 'Не вдалося виконати оновлення' : 'Update failed',
    whatHappened: uk
      ? 'Під час оновлення прошивки сталася помилка.'
      : 'An error occurred while updating firmware.',
    whatToDo: uk
      ? 'Перевірте інтернет-з’єднання хаба та живлення пристрою, після чого повторіть спробу.'
      : 'Check the Hub internet connection and device power, then try again.',
    techDetail,
  };
}

export function formatOtaErrorWithCode(rawError: string, uk: boolean): string {
  const code = String(rawError || '').trim();
  if (!code) return uk ? 'Невідома помилка' : 'Unknown error';
  const low = code.toLowerCase();
  if (low === 'disabled' || low.includes('disabled') || low.includes('allowota')) {
    return uk ? `Віддалене OTA вимкнено (${code})` : `Remote OTA disabled (${code})`;
  }
  if (low.includes('hub_offline')) {
    return uk ? `Хаб офлайн (${code})` : `Hub offline (${code})`;
  }
  if (low.includes('node_offline') || low.includes('node_unreachable')) {
    return uk ? `Вузол офлайн (${code})` : `Node offline (${code})`;
  }
  if (low.includes('unknown_image_key')) {
    return uk ? `Невідомий тип прошивки (${code})` : `Unknown imageKey (${code})`;
  }
  if (low.includes('already_latest')) {
    return uk ? `Вже остання версія (${code})` : `Already latest (${code})`;
  }
  if (low.includes('no_previous_version')) {
    return uk ? `Немає попередньої версії (${code})` : `No previous version (${code})`;
  }
  if (low.includes('already_on_previous')) {
    return uk ? `Вже на попередній версії (${code})` : `Already on previous (${code})`;
  }
  if (low.includes('tls') || low.includes('ssl') || low.includes('cert')) {
    return uk ? `Помилка TLS/HTTPS (${code})` : `TLS/HTTPS error (${code})`;
  }
  if (low.includes('heap') || low.includes('psram') || low.includes('out_of_memory')) {
    return uk ? `Недостатньо пам’яті (${code})` : `Low memory (${code})`;
  }
  if (low.includes('ota_in_progress')) {
    return uk ? `Оновлення вже триває (${code})` : `Update in progress (${code})`;
  }
  if (low.includes('invalid_node')) {
    return uk ? `Некоректний номер вузла (${code})` : `Invalid node (${code})`;
  }
  return code;
}
