// Internationalization (i18n) Manager for JBD Smart BMS BLE Manager

export type Language = 'uk' | 'en';

type Listener = () => void;

class LanguageManager {
  private currentLang: Language = 'uk';
  private listeners: Set<Listener> = new Set();

  constructor() {
    const saved = localStorage.getItem('jbd_app_lang') as Language | null;
    if (saved === 'uk' || saved === 'en') {
      this.currentLang = saved;
    }
  }

  public get lang(): Language {
    return this.currentLang;
  }

  public setLanguage(lang: Language) {
    if (this.currentLang === lang) return;
    this.currentLang = lang;
    localStorage.setItem('jbd_app_lang', lang);
    this.notify();
  }

  public toggleLanguage() {
    this.setLanguage(this.currentLang === 'uk' ? 'en' : 'uk');
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((l) => l());
  }
}

export const langManager = new LanguageManager();

export const translations = {
  uk: {
    // Header & Tabs
    appName: 'JBD Smart BMS',
    appSub: 'Моніторинг BLE, ESP-NOW Mesh на 10 батарей та ESPTunnel',
    demoMode: 'Демо / Симуляція',
    bleDevice: 'BLE Пристрій',
    connected: 'Підключено',
    connecting: "З'єднання...",
    reconnecting: 'Перепідключення',
    connectBle: 'Підключити BLE',
    bmsOk: 'BMS в нормі',
    protectionActive: 'Захист',

    tabs: {
      dashboard: 'Головна Панель',
      fleet: '🔋 Мережа (10 BMS)',
      cells: 'Осередки (Cells)',
      charts: 'Графіки & Історія',
      notifications: 'Сповіщення та Пороги',
      parameters: 'Налаштування BMS',
      flasher: '⚡ Прошивка ESP32',
      logs: 'Діагностика & BLE',
      about: 'ℹ️ Про додаток',
    },

    footer: {
      version: 'JBD Smart BMS BLE Manager v2.0',
      voltage: 'Вольтаж',
      current: 'Струм',
      delta: 'ΔV',
      demo: 'Демо-режим',
      bleConnected: "BLE З'єднано",
      disconnected: 'Непідключено',
    },

    // About App Page
    aboutPage: {
      title: 'Про додаток JBD Smart BMS Manager',
      subtitle: 'Професійна веб-платформа для моніторингу, керування, хмарної синхронізації та прошивки мікроконтролерів ESP32 для плати керування батареями JBD Smart BMS.',
      versionBadge: 'Версія 1.2 • Open Hardware & BLE Gateway',
      
      quickStats: {
        bleProtocol: 'JBD BLE Protocol',
        bleDesc: 'Пряме чисте зчитування по Bluetooth 5.0 LE без каблевого зєднання',
        esp32Boards: '5+ ESP32 Моделей',
        esp32Desc: 'C3 Super Mini, S3 Super Mini, S3 FH4R2 (2MB PSRAM), S3/C3 Standard',
        cloudSync: 'ESP-NOW Mesh & ESPTunnel',
        cloudDesc: 'Бездротова мережа до 10 батарей, репітери та віддалений доступ через тунель',
        displaySupport: 'ST7789 TFT Дисплей',
        displayDesc: 'Повна підтримка екранів SPI (240x240, 135x240, 170x320) або режим Headless',
      },

      featuresTitle: 'Ключові Функціональні Модулі',

      feat1Title: '1. Моніторинг Телеметрії Реального Часу',
      feat1Desc: 'Отримання напруги батареї, загального струму (заряд/розряд), розрахованої потужності (Вт), рівня заряду (SOC %), температурних датчиків NTC та різниці напруг осередків (Delta V).',

      feat2Title: '2. Поосередковий Аналіз (Cell Voltages)',
      feat2Desc: 'Візуалізація стану кожного окремого елемента (до 32 осередків). Індикація активного балансування осередків, найвищої та найнижчої напруги з підсвічуванням критичних відхилень.',

      feat3Title: '3. Графіки та Аналітика в Реальному Часі',
      feat3Desc: 'Інтерактивні графіки Recharts з часовою шкалою для моніторингу динаміки напруги, струму та температури з підтримкою збереження логів та експорту в CSV.',

      feat4Title: '4. ESP32 USB CDC Прошиватор & Firmware Generator',
      feat4Desc: 'Вбудована консоль Web Serial (Direct USB CDC) для прошивання плат ESP32 безпосередньо з браузера! Автоматична генерація C++ коду Arduino з підтримкою NimBLE-Arduino, бездротового BLE підключення до BMS та підтримки TFT екранів ST7789.',

      feat5Title: '5. Підтримка ESP32-S3 FH4R2 (2MB PSRAM)',
      feat5Desc: 'Спеціалізована підтримка популярного чіпа ESP32-S3FH4R2 із 4MB Flash та 2MB Quad PSRAM прямо на чіпі. Автоматичне налаштування пінів CDC, BLE та SPI для роботи з графічним дисплеєм або у режимі шлюзу.',

      feat6Title: '6. Розподілена Мережа 10 Батарей (ESP-NOW + ESPTunnel)',
      feat6Desc: 'Об’єднання до 10 акумуляторних систем у єдину бездротову mesh-мережу з ретрансляторами та центральним Wi-Fi Хабом.',

      feat7Title: '7. Налаштування Параметрів EEPROM BMS',
      feat7Desc: 'Пряме зчитування та запис регістрів захисту JBD BMS: пороги Overvoltage (OVP), Undervoltage (UVP), Overcurrent (OCP), розрахована ємність та примусове керування ключами Charge/Discharge MOSFET.',

      feat8Title: '8. Сигналізації та Звукові Сповіщення',
      feat8Desc: 'Акустичні та візуальні тривоги у разі спрацювання захистів BMS (коротке замикання, перегрів, перенапруга) із можливістю гнучкого налаштування індивідуальних звукових сигналів.',

      hardwareSectionTitle: 'Підтримуване Апаратне Забезпечення',
      boardC3SuperMini: 'ESP32-C3 Super Mini (RISC-V, USB CDC, Bluetooth LE)',
      boardS3SuperMini: 'ESP32-S3 Super Mini (Dual-Core 240MHz, USB CDC/OTG)',
      boardS3FH4R2: 'ESP32-S3 FH4R2 (4MB Flash + 2MB Embedded PSRAM)',
      boardS3Standard: 'ESP32-S3 Standard DevKit (Dual USB, 44 GPIOs)',
      boardC3Standard: 'ESP32-C3 Standard DevKit (USB-UART / CDC Bridge)',

      techStackTitle: 'Технологічний Стек',
      techReact: 'React 18 + TypeScript + Vite',
      techTailwind: 'Tailwind CSS z високою контрастністю та темами',
      techWebSerial: 'Web Serial API (Direct USB CDC Flashing)',
      techWebBle: 'Web Bluetooth API (JBD BMS Protocol 0xDD 0xA5)',
      techLucide: 'Lucide React + Recharts + NimBLE Arduino',

      howToStartTitle: 'Як Розпочати Роботу',
      step1: '1. Натисніть кнопку "Підключити BLE" у правому верхньому куті.',
      step2: '2. Виберіть пристрій JBD-BMS з списку Bluetooth пристроїв поблизу або увімкніть "Демо-режим" для ознайомлення.',
      step3: '3. Переходьте між вкладками для моніторингу осередків, перегляду графіків або генерації прошивки для ESP32.',

      authorFooter: 'Розроблено для спільноти автономних систем живлення, інверторів та сонячних електростанцій.',
    },

    flasherPage: {
      tabUsb: 'Перше встановлення (USB)',
      tabWifi: 'Оновлення (Wi-Fi)',
      tabTunnel: 'Тунель',
      useTunnelAddressBtn: 'Використати адресу тунелю',
      tunnelStep1Title: '1. Домен',
      tunnelStep1Hint: 'Створіть безкоштовний піддомен (No-IP, ClouDNS) або використайте власний домен.',
      tunnelStep2Title: '2. Сервіс',
      tunnelStep2Hint: 'Додайте домен у сервіс і отримайте secret key.',
      tunnelStep3Title: '3. Налаштування тунелю',
      tunnelDomainLabel: 'Домен',
      tunnelDomainPlaceholder: 'jbd.ddns.net',
      tunnelDomainHint: 'Без http://, без слешів і пробілів — зайве буде обрізано автоматично.',
      tunnelDomainErr: 'Вкажіть коректний домен без http://, слешів та пробілів (наприклад jbd.ddns.net).',
      tunnelDeviceLabel: 'ID пристрою',
      tunnelDeviceHint: 'Латиниця, цифри, дефіс, до 24 символів (за замовчуванням jbd-hub).',
      tunnelDeviceErr: 'ID має містити лише латинські літери, цифри та дефіс (1–24 символи).',
      tunnelSecretLabel: 'Secret key',
      tunnelSecretPlaceholder: 'Введіть secret key із сервісу',
      tunnelSecretErr: 'Secret key не може бути порожнім.',
      tunnelShowSecret: 'Показати',
      tunnelHideSecret: 'Сховати',
      tunnelAutoStartLabel: 'Автозапуск тунелю',
      tunnelLocalNote: 'Примітка: secret зберігається лише в браузері цього пристрою (localStorage).',
      tunnelClearBtn: 'Очистити збережене',
      tunnelCopyBtn: 'Скопіювати',
      tunnelCopiedBtn: 'Скопійовано',
      tunnelOpenBoardBtn: 'Відкрити плату з налаштуваннями',
      tunnelOpenBoardHint: 'Використовується адреса плати зі вкладки «Оновлення (Wi-Fi)»:',
      tunnelStep4Title: '4. Перевірка тунелю',
      tunnelCheckBtn: 'Перевірити тунель',
      tunnelChecking: 'Перевірка...',
      tunnelCheckOk: 'Тунель працює',
      tunnelCheckAuth: 'Потрібна авторизація: для приватного тунелю увійдіть у свій обліковий запис device-tunnel.top у браузері.',
      tunnelCheckFail: 'Немає відповіді: перевірте, що на платі увімкнено тунель, роль Wi-Fi Хаб і домашній WiFi з інтернетом.',
      tunnelCheckPrivateNote: 'Для приватного тунелю без входу в device-tunnel.top може бути вимога авторизації.',
      tunnelFooterTitle: 'Важливо для роботи тунелю',
      tunnelFooterTip1: 'Плата має бути в ролі «Wi-Fi Хаб» (ESP32-S3) і підключена до домашнього Wi-Fi з доступом в інтернет.',
      tunnelFooterTip2: 'У приватний тунель потрапляє лише обліковий запис із доступом у device-tunnel.top.',
      boardLabel: 'Плата',
      boardS3: 'ESP32-S3 Super Mini',
      boardC3: 'ESP32-C3 Super Mini',
      displayLabel: 'Дисплей',
      displayWith: 'З дисплеєм (ST7789)',
      displayWithout: 'Без дисплея',
      c3DisplayLockedHint: 'Для ESP32-C3 доступний лише варіант без дисплея.',
      c3RolesNote: 'На ESP32-C3 доступні лише ролі «Вузол» та «Репітер» (без Wi-Fi Хаба через відсутність PSRAM).',
      fileReady: 'Готово',
      fileUnavailable: 'Файл ще недоступний',
      fileChecking: 'Перевірка доступності файлу...',
      recheckBtn: 'Перевірити знову',
      githubReleasesLink: 'GitHub Releases',
      usbWarningTitle: 'Важливо перед прошивкою по USB',
      usbWarningBrowser: 'Потрібен браузер Google Chrome або Microsoft Edge на комп’ютері.',
      usbWarningBrowserUnsupported: 'Ваш поточний браузер не підтримує USB-прошивку (Web Serial API). Відкрийте цю сторінку в Chrome або Edge на комп’ютері.',
      usbWarningReset: 'Прошивка по USB може скинути збережені налаштування плати.',
      step1Label: 'Крок 1',
      step1Title: 'Підключіть плату кабелем із передачею даних',
      step1Hint: 'Підказка: якщо порт не з’являється, утримуйте кнопку BOOT, натисніть й відпустіть RESET, відпустіть BOOT.',
      step2Label: 'Крок 2',
      step2Title: 'Запишіть прошивку на плату',
      step2DescPrefix: 'Завантажить свіжий файл',
      step2DescSuffix: 'і запише з адреси 0x0000.',
      flashBtn: 'Прошити',
      flashingDownloading: 'Завантаження прошивки з GitHub...',
      flashingConnecting: 'Підключення до плати...',
      flashingErasing: 'Очищення флеш-пам’яті...',
      flashingWriting: 'Запис прошивки',
      flashingResetting: 'Перезавантаження плати...',
      flashDoneTitle: 'Готово',
      flashDoneDesc: 'Прошивку успішно записано на плату. Переходьте до Кроку 3.',
      step3Label: 'Крок 3',
      step3Title: 'Перший запуск і підключення по Wi-Fi',
      step3Desc: 'Натисніть RESET, підключіться до Wi-Fi мережі плати JBD-Node-… (пароль 12345678) та відкрийте 192.168.4.1.',
      advancedToggle: 'Додатково',
      localFileLabel: 'Вибір файлу .bin з диска',
      pickLocalBtn: 'Обрати .bin з диска',
      resetToGithubBtn: 'Використовувати GitHub merged.bin',
      usingGithubAuto: 'Автоматично з GitHub:',
      addressLabel: 'Адреса запису',
      addressMerged: '0x0000 (Повний образ merged.bin)',
      addressApp: '0x10000 (Тільки програма app.bin)',
      baudLabel: 'Швидкість',
      baudFast: '921600 (Швидко)',
      baudStable: '460800 (Стабільно)',
      eraseAllLabel: 'Стерти всю флеш-пам’ять',
      logLabel: 'Журнал прошивки (esptool)',
      clearLog: 'Очистити',
      emptyLog: 'Журнал esptool з’явиться під час прошивки...',
      wifiStep1Title: '1. Завантажте файл оновлення',
      wifiStep1Desc: 'Отримайте актуальний файл програми (app.bin) для бездротового оновлення по Wi-Fi (OTA) відповідно до обраної плати й дисплея.',
      downloadUpdateBtn: 'Завантажити оновлення',
      wifiStep2Title: '2. Відкрийте веб-інтерфейс плати',
      wifiIpLabel: 'Адреса плати (IP або домен тунелю)',
      wifiTunnelHint: 'Для віддаленого оновлення вкажіть адресу тунелю (https://ваш-домен).',
      openBoardBtn: 'Відкрити плату',
      wifiInstrTitle: 'Інструкція',
      wifiInstrText: 'На сторінці плати в блоці «OTA Оновлення» виберіть app.bin і натисніть «Зашити OTA». Файл не надсилається напряму з додатка (HTTPS → HTTP).',
      wifiInstrWarn: 'Файл merged.bin для оновлення по Wi-Fi не підходить.',
      wifiPartitionNote: 'Примітка: після зміни таблиці розділів (min_spiffs) перше оновлення робиться по USB.',
      githubProject: 'Проект на GitHub',
      errCancelled: 'Вибір USB-порту скасовано.',
      errNoWebSerial: 'Потрібен браузер Google Chrome або Microsoft Edge на комп’ютері.',
    },

    theme: {
      light: 'Світла тема',
      dark: 'Темна тема',
      toggleTheme: 'Змінити тему (Світла/Темна)',
      language: 'Мова',
    },
  },

  en: {
    // Header & Tabs
    appName: 'JBD Smart BMS',
    appSub: 'BLE Monitoring, 10-Battery ESP-NOW Mesh & ESPTunnel',
    demoMode: 'Demo / Simulation',
    bleDevice: 'BLE Device',
    connected: 'Connected',
    connecting: 'Connecting...',
    reconnecting: 'Reconnecting',
    connectBle: 'Connect BLE',
    bmsOk: 'BMS Normal',
    protectionActive: 'Protection',

    tabs: {
      dashboard: 'Dashboard',
      fleet: '🔋 Mesh Fleet (10 BMS)',
      cells: 'Cells Status',
      charts: 'Charts & Logs',
      notifications: 'Alerts & Thresholds',
      parameters: 'BMS Parameters',
      flasher: '⚡ ESP32 Flasher',
      logs: 'Diagnostics & BLE',
      about: 'ℹ️ About App',
    },

    footer: {
      version: 'JBD Smart BMS BLE Manager v2.0',
      voltage: 'Voltage',
      current: 'Current',
      delta: 'ΔV',
      demo: 'Demo Mode',
      bleConnected: 'BLE Connected',
      disconnected: 'Disconnected',
    },

    // About App Page
    aboutPage: {
      title: 'About JBD Smart BMS Manager',
      subtitle: 'A professional web platform for telemetry monitoring, hardware control, cloud fleet sync, and in-browser ESP32 micro-controller USB CDC flashing for JBD Smart Battery Management Systems.',
      versionBadge: 'Version 1.2 • Open Hardware & BLE Gateway',

      quickStats: {
        bleProtocol: 'JBD BLE Protocol',
        bleDesc: 'Direct wireless telemetry reading via Bluetooth 5.0 LE without serial cables',
        esp32Boards: '5+ ESP32 Models',
        esp32Desc: 'C3 Super Mini, S3 Super Mini, S3 FH4R2 (2MB PSRAM), S3/C3 Standard',
        cloudSync: 'ESP-NOW Mesh & ESPTunnel',
        cloudDesc: 'Wireless network for up to 10 batteries with repeaters and secure tunnel access',
        displaySupport: 'ST7789 TFT Display',
        displayDesc: 'Full SPI screen support (240x240, 135x240, 170x320) or Headless gateway mode',
      },

      featuresTitle: 'Core Functional Modules',

      feat1Title: '1. Real-Time Telemetry Monitoring',
      feat1Desc: 'Live acquisition of battery pack voltage, total current (charge/discharge), calculated power (W), State of Charge (SOC %), NTC temperature sensors, and cell voltage delta.',

      feat2Title: '2. Cell-by-Cell Voltage Analysis',
      feat2Desc: 'Detailed status visualization for up to 32 individual battery cells. Displays active cell balancing flags, highest/lowest cell voltages, and highlights critical imbalances.',

      feat3Title: '3. Interactive Live Charts & History',
      feat3Desc: 'Timeline charts powered by Recharts for tracking voltage, current, and temperature dynamics over time, complete with log recording and CSV export capability.',

      feat4Title: '4. ESP32 USB CDC Flasher & Code Generator',
      feat4Desc: 'Built-in Web Serial (Direct USB CDC) console for flashing ESP32 boards directly from your browser! Auto-generates Arduino C++ code with NimBLE-Arduino BLE central connection to JBD BMS and ST7789 display support.',

      feat5Title: '5. ESP32-S3 FH4R2 Support (2MB PSRAM)',
      feat5Desc: 'Dedicated configuration for the popular ESP32-S3FH4R2 chip featuring 4MB Flash + 2MB embedded Quad PSRAM inside the chip package. Preset pinouts for Native USB CDC, BLE, and SPI TFT display.',

      feat6Title: '6. 10-Battery Mesh Network (ESP-NOW + ESPTunnel)',
      feat6Desc: 'Combines up to 10 BMS battery packs into a unified wireless mesh with repeaters and central Wi-Fi Hub.',

      feat7Title: '7. BMS EEPROM Parameters Configuration',
      feat7Desc: 'Read and update hardware protection registers on the JBD BMS: Overvoltage (OVP), Undervoltage (UVP), Overcurrent (OCP), rated capacity, and direct manual toggle of Charge/Discharge MOSFETs.',

      feat8Title: '8. Safety Alerts & Sound Alarms',
      feat8Desc: 'Audible and visual notifications triggered on BMS protection faults (Short Circuit, Over-temperature, Cell Overvoltage) with custom threshold setup.',

      hardwareSectionTitle: 'Supported Micro-Controller Hardware',
      boardC3SuperMini: 'ESP32-C3 Super Mini (RISC-V, Native USB CDC, Bluetooth LE)',
      boardS3SuperMini: 'ESP32-S3 Super Mini (Dual-Core 240MHz, Native USB CDC/OTG)',
      boardS3FH4R2: 'ESP32-S3 FH4R2 (4MB Flash + 2MB Embedded PSRAM)',
      boardS3Standard: 'ESP32-S3 Standard DevKit (Dual USB Ports, 44 GPIOs)',
      boardC3Standard: 'ESP32-C3 Standard DevKit (USB-UART / CDC Bridge)',

      techStackTitle: 'Technology Stack',
      techReact: 'React 18 + TypeScript + Vite',
      techTailwind: 'Tailwind CSS with Dark/Light Theme Support',
      techWebSerial: 'Web Serial API (Direct USB CDC Flashing)',
      techWebBle: 'Web Bluetooth API (JBD BMS Protocol 0xDD 0xA5)',
      techLucide: 'Lucide React + Recharts + NimBLE-Arduino',

      howToStartTitle: 'Quick Start Guide',
      step1: '1. Click "Connect BLE" in the top right header.',
      step2: '2. Select your nearby JBD-BMS Bluetooth device or activate "Demo Mode" for testing.',
      step3: '3. Navigate between tabs to analyze cell voltages, view live charts, or flash an ESP32 gateway.',

      authorFooter: 'Designed for energy storage systems, solar off-grid setups, and battery builders.',
    },

    flasherPage: {
      tabUsb: 'First Install (USB)',
      tabWifi: 'WiFi Update (OTA)',
      tabTunnel: 'Tunnel',
      useTunnelAddressBtn: 'Use tunnel address',
      tunnelStep1Title: '1. Domain',
      tunnelStep1Hint: 'Create a free subdomain (No-IP, ClouDNS) or use your own domain.',
      tunnelStep2Title: '2. Service',
      tunnelStep2Hint: 'Add your domain to the service and get your secret key.',
      tunnelStep3Title: '3. Tunnel settings',
      tunnelDomainLabel: 'Domain',
      tunnelDomainPlaceholder: 'jbd.ddns.net',
      tunnelDomainHint: 'No http://, slashes, or spaces — extras are stripped automatically.',
      tunnelDomainErr: 'Enter a valid domain without http://, slashes, or spaces (e.g. jbd.ddns.net).',
      tunnelDeviceLabel: 'Device ID',
      tunnelDeviceHint: 'Latin letters, digits, hyphen, up to 24 chars (default jbd-hub).',
      tunnelDeviceErr: 'Device ID must contain only Latin letters, digits, and hyphens (1–24 chars).',
      tunnelSecretLabel: 'Secret key',
      tunnelSecretPlaceholder: 'Enter secret key from the service',
      tunnelSecretErr: 'Secret key cannot be empty.',
      tunnelShowSecret: 'Show',
      tunnelHideSecret: 'Hide',
      tunnelAutoStartLabel: 'Auto-start tunnel',
      tunnelLocalNote: 'Note: secret is stored only in this device’s browser (localStorage).',
      tunnelClearBtn: 'Clear saved',
      tunnelCopyBtn: 'Copy',
      tunnelCopiedBtn: 'Copied',
      tunnelOpenBoardBtn: 'Open board with settings',
      tunnelOpenBoardHint: 'Uses the board address from the "WiFi Update (OTA)" tab:',
      tunnelStep4Title: '4. Verify tunnel',
      tunnelCheckBtn: 'Check tunnel',
      tunnelChecking: 'Checking...',
      tunnelCheckOk: 'Tunnel is working',
      tunnelCheckAuth: 'Authorization required: for a private tunnel, sign in to your device-tunnel.top account in the browser.',
      tunnelCheckFail: 'No response: verify the tunnel is enabled on the board, role is Wi-Fi Hub, and home Wi-Fi has internet.',
      tunnelCheckPrivateNote: 'For a private tunnel, authorization may be required if you are not signed in to device-tunnel.top.',
      tunnelFooterTitle: 'Important requirements',
      tunnelFooterTip1: 'The board must be in "Wi-Fi Hub" role (ESP32-S3) and connected to home Wi-Fi with internet access.',
      tunnelFooterTip2: 'Only an account with access in device-tunnel.top can reach a private tunnel.',
      boardLabel: 'Board',
      boardS3: 'ESP32-S3 Super Mini',
      boardC3: 'ESP32-C3 Super Mini',
      displayLabel: 'Display',
      displayWith: 'With display (ST7789)',
      displayWithout: 'Without display',
      c3DisplayLockedHint: 'Only the headless (no display) build is available for ESP32-C3.',
      c3RolesNote: 'On ESP32-C3 only Node and Repeater roles are available (no Wi-Fi Hub due to no PSRAM).',
      fileReady: 'Ready',
      fileUnavailable: 'File not available yet',
      fileChecking: 'Checking file availability...',
      recheckBtn: 'Check again',
      githubReleasesLink: 'GitHub Releases',
      usbWarningTitle: 'Before USB Flashing',
      usbWarningBrowser: 'Google Chrome or Microsoft Edge on a desktop computer is required.',
      usbWarningBrowserUnsupported: 'Your current browser does not support USB flashing (Web Serial API). Open this page in Chrome or Edge on a computer.',
      usbWarningReset: 'Flashing over USB may reset saved board settings.',
      step1Label: 'Step 1',
      step1Title: 'Connect your board with a data-capable USB cable',
      step1Hint: 'Tip: if the port does not appear, hold BOOT, press and release RESET, then release BOOT.',
      step2Label: 'Step 2',
      step2Title: 'Flash firmware to the board',
      step2DescPrefix: 'Fetches the latest',
      step2DescSuffix: 'and writes from address 0x0000.',
      flashBtn: 'Flash',
      flashingDownloading: 'Downloading firmware from GitHub...',
      flashingConnecting: 'Connecting to board...',
      flashingErasing: 'Erasing flash memory...',
      flashingWriting: 'Writing firmware',
      flashingResetting: 'Restarting board...',
      flashDoneTitle: 'Done',
      flashDoneDesc: 'Firmware has been flashed successfully. Continue to Step 3.',
      step3Label: 'Step 3',
      step3Title: 'First boot and Wi-Fi connection',
      step3Desc: 'Press RESET, connect to board WiFi JBD-Node-… (password 12345678), and open 192.168.4.1.',
      advancedToggle: 'Advanced',
      localFileLabel: 'Choose .bin from disk',
      pickLocalBtn: 'Select .bin from disk',
      resetToGithubBtn: 'Use GitHub merged.bin',
      usingGithubAuto: 'Automatic from GitHub:',
      addressLabel: 'Flash address',
      addressMerged: '0x0000 (Full image merged.bin)',
      addressApp: '0x10000 (App only app.bin)',
      baudLabel: 'Baud rate',
      baudFast: '921600 (Fast)',
      baudStable: '460800 (Stable)',
      eraseAllLabel: 'Erase entire Flash',
      logLabel: 'esptool log',
      clearLog: 'Clear',
      emptyLog: 'esptool output will appear here during flashing...',
      wifiStep1Title: '1. Download the update file',
      wifiStep1Desc: 'Get the latest app.bin for wireless OTA update matching your selected board and display.',
      downloadUpdateBtn: 'Download update',
      wifiStep2Title: '2. Open the board web page',
      wifiIpLabel: 'Board address (IP or tunnel domain)',
      wifiTunnelHint: 'For remote updates, enter your tunnel address (https://your-domain).',
      openBoardBtn: 'Open board',
      wifiInstrTitle: 'Instructions',
      wifiInstrText: 'On the board page under "OTA Оновлення" (OTA Update), select app.bin and click "Зашити OTA". The file is not uploaded directly from this app (HTTPS → HTTP).',
      wifiInstrWarn: 'Do NOT use merged.bin for OTA updates.',
      wifiPartitionNote: 'Note: after changing the partition table (min_spiffs), the first update must be performed over USB.',
      githubProject: 'Project on GitHub',
      errCancelled: 'USB port selection was cancelled.',
      errNoWebSerial: 'Google Chrome or Microsoft Edge on a desktop computer is required.',
    },

    theme: {
      light: 'Light Theme',
      dark: 'Dark Theme',
      toggleTheme: 'Toggle Theme (Light/Dark)',
      language: 'Language',
    },
  },
};
