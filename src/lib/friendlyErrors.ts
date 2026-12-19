// Converts technical BLE / Wi-Fi / MQTT / USB / OTA errors into plain-language guidance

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
  lang: 'uk' | 'en';
}

export function getFriendlyError(input: FriendlyErrorInput): FriendlyErrorInfo {
  const { domain, rawError, errorCode, errorText, lang } = input;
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
  if (low.includes('hub battery') || low.includes('батарея хаба')) {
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
  if (low.includes('allowota') || low.includes('disabled')) {
    return {
      title: uk ? 'Віддалене оновлення вимкнено' : 'Remote updates are disabled',
      whatHappened: uk
        ? 'На хабі вимкнено дозвіл на прийом команд оновлення з хмари.'
        : 'Remote update permission is turned off on the Hub.',
      whatToDo: uk
        ? 'Відкрийте веб-інтерфейс хаба → «Мережа та Хмара» і увімкніть дозвіл на віддалене оновлення.'
        : 'Open the Hub web interface → "Network & Cloud" and enable remote updates.',
      techDetail,
    };
  }
  if (low.includes('timeout')) {
    return {
      title: uk ? 'Перевищено час очікування оновлення' : 'Update timed out',
      whatHappened: uk
        ? 'Пристрій не встиг завершити завантаження або перезапуск.'
        : 'The device did not finish downloading or rebooting in time.',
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
      ? 'Перевірте інтернет-з’єднання хаба та живлення пристрою, після чого натисніть «Спробувати ще раз».'
      : 'Check the Hub internet connection and device power, then press "Try again".',
    techDetail,
  };
}
