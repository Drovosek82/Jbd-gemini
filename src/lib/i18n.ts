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
    if (typeof document !== 'undefined') {
      document.documentElement.lang = this.currentLang;
    }
  }

  public get lang(): Language {
    return this.currentLang;
  }

  public setLanguage(lang: Language) {
    if (this.currentLang === lang) return;
    this.currentLang = lang;
    localStorage.setItem('jbd_app_lang', lang);
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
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
    appSub: 'Моніторинг BLE, ESP-NOW Mesh на 10 батарей та MQTT Cloud',
    demoMode: 'Демо / Симуляція',
    demo: {
      bannerTitle: 'ДЕМО-РЕЖИМ (Симуляція даних)',
      bannerDesc: 'Усі показники, комірки, графіки, логи та мережа 10 BMS — тестові (не з реального обладнання).',
      exitBtn: 'Вийти з демо',
      badge: 'ДЕМО',
    },
    dashboardAgg: {
      title: 'Агреговані дані по всіх батареях',
      subtitle: 'Сумарні показники усіх онлайн-акумуляторів мережі',
      onlineBadge: 'онлайн',
      totalSoc: 'Загальний SOC',
      totalCapacity: 'Загальна ємність',
      totalPower: 'Сумарна потужність',
      totalCurrent: 'Сумарний струм',
      avgVoltage: 'Середня напруга',
      voltageRange: 'Діапазон',
      maxDelta: 'Макс. ΔV по мережі',
      globalCells: 'MAX / MIN комірка',
      tempSummary: 'Температура (сер. / макс.)',
      charging: 'Заряджання',
      discharging: 'Розряджання',
      idle: 'Спокій',
      selectedBatteryHeader: 'Обрана батарея (деталі та керування)',
      clickToSelect: 'Натисніть на батарею, щоб відкрити її деталі нижче',
    },
    bleDevice: 'BLE Пристрій',
    connected: 'Підключено',
    connecting: "З'єднання...",
    reconnecting: 'Перепідключення',
    connectBle: 'Підключити BLE',
    bmsOk: 'BMS в нормі',
    protectionActive: 'Захист',
    header: {
      batteryLabel: 'Батарея',
      networkLabel: 'Мережа',
      networkShort: '10 BMS Мережа',
      networkTooltip: 'Розподілена мережа 10 батарей через ESP-NOW та Wi-Fi Хаб',
      hubConnected: 'Хаб Підключено',
      offlineLabel: 'Офлайн',
      moreLabel: 'Інші...',
    },

    tabs: {
      dashboard: '🔋 Деталі вузла',
      fleet: '⚡ Головна (10 BMS)',
      cells: 'Осередки (Cells)',
      charts: 'Графіки & Історія',
      notifications: 'Сповіщення та Пороги',
      parameters: 'Налаштування BMS',
      flasher: '⚡ Прошивка ESP32',
      logs: 'Діагностика & BLE',
      about: 'ℹ️ Про додаток',
    },
    mobileTabs: {
      dashboard: 'Вузол',
      fleet: 'Головна',
      cells: 'Осередки',
      flasher: 'Прошивка',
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
      subtitle: 'Веб-платформа для моніторингу JBD Smart BMS через Bluetooth (BLE), керування мережею до 10 батарей через ESP-NOW Mesh, прошивки плат ESP32-S3/C3 по USB і Wi-Fi (OTA) та віддаленого моніторингу через MQTT Cloud (EMQX Cloud).',
      versionBadge: 'Версія 2.0 • Open Hardware & BLE Gateway',
      
      quickStats: {
        bleProtocol: 'JBD BLE Protocol',
        bleDesc: 'Пряме зчитування по Bluetooth 5.0 LE без кабельного з’єднання',
        esp32Boards: 'ESP32-S3 / C3',
        esp32Desc: 'Підтримка ESP32-S3 Super Mini (з/без ST7789) та ESP32-C3 Super Mini (без дисплея)',
        cloudSync: 'ESP-NOW Mesh & MQTT',
        cloudDesc: 'Бездротова мережа до 10 батарей, репітери та хмарний моніторинг через MQTT (TLS/WSS)',
        displaySupport: 'ST7789 TFT Дисплей',
        displayDesc: 'Підтримка SPI-екранів або робота у режимі без дисплея (Headless)',
      },

      featuresTitle: 'Ключові Функціональні Модулі',

      feat1Title: '1. Моніторинг Телеметрії Реального Часу',
      feat1Desc: 'Отримання напруги батареї, загального струму (заряд/розряд), розрахованої потужності (Вт), рівня заряду (SOC %), температурних датчиків NTC та різниці напруг осередків (Delta V).',

      feat2Title: '2. Поосередковий Аналіз (Cell Voltages)',
      feat2Desc: 'Візуалізація стану кожного окремого елемента (до 32 осередків). Індикація активного балансування осередків, найвищої та найнижчої напруги з підсвічуванням критичних відхилень.',

      feat3Title: '3. Графіки та Аналітика в Реальному Часі',
      feat3Desc: 'Інтерактивні графіки Recharts з часовою шкалою для моніторингу динаміки напруги, струму та температури з підтримкою збереження логів та експорту в CSV.',

      feat4Title: '4. Прошивка ESP32 по USB, Wi-Fi (OTA) та MQTT Cloud',
      feat4Desc: 'Вбудована консоль Web Serial (USB CDC) для першого встановлення прошивки (merged.bin) прямо з браузера, завантаження app.bin для оновлення по Wi-Fi (OTA) та налаштування віддаленого моніторингу через MQTT Cloud (EMQX Cloud).',

      feat5Title: '5. Підтримка ESP32-S3 та ESP32-C3',
      feat5Desc: 'Готові збірки для ESP32-S3 Super Mini (з дисплеєм ST7789 і без нього) та ESP32-C3 Super Mini (без дисплея, ролі «Вузол» та «Репітер»).',

      feat6Title: '6. Розподілена Мережа 10 Батарей (ESP-NOW + MQTT)',
      feat6Desc: 'Об’єднання до 10 акумуляторних систем у єдину бездротову mesh-мережу з ретрансляторами та центральним Wi-Fi Хабом.',

      feat7Title: '7. Налаштування Параметрів EEPROM BMS',
      feat7Desc: 'Пряме зчитування та запис регістрів захисту JBD BMS: пороги Overvoltage (OVP), Undervoltage (UVP), Overcurrent (OCP), розрахована ємність та примусове керування ключами Charge/Discharge MOSFET.',

      feat8Title: '8. Сигналізації та Звукові Сповіщення',
      feat8Desc: 'Акустичні та візуальні тривоги у разі спрацювання захистів BMS (коротке замикання, перегрів, перенапруга) із можливістю гнучкого налаштування індивідуальних звукових сигналів.',

      hardwareSectionTitle: 'Підтримуване Апаратне Забезпечення',
      boardC3SuperMini: 'ESP32-C3 Super Mini (RISC-V, USB CDC, без дисплея)',
      boardS3SuperMini: 'ESP32-S3 Super Mini (Dual-Core 240MHz, з/без ST7789)',
      boardS3FH4R2: 'ESP32-S3 FH4R2 (4MB Flash + 2MB Embedded PSRAM)',
      boardS3Standard: 'ESP32-S3 Standard DevKit (Dual USB, 44 GPIOs)',
      boardC3Standard: 'ESP32-C3 Standard DevKit (USB-UART / CDC Bridge)',

      techStackTitle: 'Технологічний Стек',
      techReact: 'React 18 + TypeScript + Vite',
      techTailwind: 'Tailwind CSS з високою контрастністю та темами',
      techWebSerial: 'Web Serial API (Direct USB CDC Flashing)',
      techWebBle: 'Web Bluetooth API (JBD BMS Protocol 0xDD 0xA5)',
      techLucide: 'Lucide React + Recharts + NimBLE Arduino',

      howToStartTitle: 'Як Розпочати Роботу',
      step1: '1. Натисніть кнопку "Підключити BLE" у правому верхньому куті.',
      step2: '2. Виберіть пристрій JBD-BMS зі списку Bluetooth пристроїв поблизу або увімкніть "Демо-режим" для ознайомлення.',
      step3: '3. Переходьте між вкладками для моніторингу осередків, перегляду графіків або прошивки ESP32 по USB / Wi-Fi.',

      authorFooter: 'Розроблено для спільноти автономних систем живлення, інверторів та сонячних електростанцій.',
    },

    flasherPage: {
      tabUsb: 'Перше встановлення (USB)',
      tabWifi: 'Оновлення (Wi-Fi)',
      tabCloud: 'Хмара (MQTT)',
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
      wifiIpLabel: 'Адреса плати (IP або домен)',
      wifiBoardHint: 'Вкажіть локальну IP-адресу плати (наприклад 192.168.4.1 або 192.168.1.50).',
      openBoardBtn: 'Відкрити плату',
      wifiInstrTitle: 'Інструкція',
      wifiInstrText: 'На сторінці плати в блоці «OTA Оновлення» виберіть app.bin і натисніть «Зашити OTA». Файл не надсилається напряму з додатка (HTTPS → HTTP).',
      wifiInstrWarn: 'Файл merged.bin для оновлення по Wi-Fi не підходить.',
      wifiPartitionNote: 'Примітка: після зміни таблиці розділів (min_spiffs) перше оновлення робиться по USB.',
      githubProject: 'Проект на GitHub',
      errCancelled: 'Вибір USB-порту скасовано.',
      errNoWebSerial: 'Потрібен браузер Google Chrome або Microsoft Edge на комп’ютері.',
    },

    fleetHome: {
      title: 'JBD BMS',
      batteriesCount: 'батарей',
      batterySingle: 'батарея',
      updatedAgo: 'оновлено',
      secAgo: 'с тому',
      waitingData: 'очікування даних',
      sources: {
        localWifi: 'Локально (Wi-Fi)',
        cloudMqtt: 'Хмара (MQTT)',
        cloudOffline: 'Хмара (MQTT) · офлайн',
        ble: 'BLE',
        demo: 'Демо',
        offline: 'Офлайн',
      },
      flow: {
        ariaLabel: 'Схема потоку енергії між батарейним банком, гібридним інвертором та будинком',
        sun: 'Сонце',
        grid: 'Мережа',
        inverterTitle: 'гібридний інвертор',
        inverterModel: 'Anenji 6.2 кВт',
        inverterPlanned: 'Anenji: підключення в планах',
        house: 'Будинок',
        batteryPowerLabel: 'потужність батарей',
        batteries: 'Батареї',
        chargingDir: 'Заряд батарей',
        dischargingDir: 'Розряд батарей → будинок',
        idleDir: 'Режим очікування',
        runtimePrefix: 'вистачить ще на ≈',
        chargeEtaPrefix: 'до 100% за ≈',
        noFlow: 'потік у спокої',
        refreshBtn: 'Оновити',
      },
      metrics: {
        voltage: 'Напруга',
        current: 'Струм',
        maxTemp: 'Макс. температура',
        charging: 'Заряд',
        discharging: 'Розряд',
        idle: 'Спокій',
      },
      warnings: {
        title: 'Попередження системи',
        offlineNodes: 'Поза мережею',
        highTemp: 'Підвищена температура',
        protectionActive: 'Активний захист BMS',
      },
      bank: {
        title: 'Батарейний банк',
        subtitle: 'Натисніть на батарею, щоб відкрити деталі вузла',
        stateOk: 'Норма',
        stateChg: 'Заряд',
        stateDsg: 'Розряд',
        stateWarn: 'Увага',
        stateOffline: 'Офлайн',
        nodeShort: '№',
      },
      chart: {
        title: 'Потужність за добу',
        subtitle: 'Заряд (зелений) / Розряд (бірюзовий)',
        chargeLegend: 'Заряд (+)',
        dischargeLegend: 'Розряд (−)',
        emptyTitle: 'Немає записаної історії потужності',
        emptyHint: 'Підключіться до Wi-Fi хаба або зачекайте накопичення 30-с точок',
      },
      controls: {
        title: 'Керування',
        subtitle: 'Силові ключі MOSFET активної батареї',
        chargeTitle: 'Заряд',
        dischargeTitle: 'Розряд',
        enabled: 'Увімкнено',
        disabled: 'Вимкнено',
        confirmChargeOff: 'Вимкнути зарядний ключ (Charge MOSFET)? Батарея перестане приймати заряд.',
        confirmChargeOn: 'Увімкнути зарядний ключ (Charge MOSFET)?',
        confirmDischargeOff: 'Вимкнути розрядний ключ (Discharge MOSFET)? Живлення навантаження зникне!',
        confirmDischargeOn: 'Увімкнути розрядний ключ (Discharge MOSFET)?',
        disabledMqtt: 'Вимкнено: підключіть обліковий запис керування MQTT та увімкніть allowMosfet на хабі.',
        disabledOffline: 'Вимкнено: немає активного з’єднання з BMS або вузол офлайн.',
        targetNode: 'Вузол',
      },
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
    appSub: 'BLE Monitoring, 10-Battery ESP-NOW Mesh & MQTT Cloud',
    demoMode: 'Demo / Simulation',
    demo: {
      bannerTitle: 'DEMO MODE (Simulated Data)',
      bannerDesc: 'All values, cells, charts, logs, and the 10-BMS mesh are simulated (not real hardware).',
      exitBtn: 'Exit Demo',
      badge: 'DEMO',
    },
    dashboardAgg: {
      title: 'Aggregated All-Batteries Summary',
      subtitle: 'Combined metrics across all online batteries in the mesh',
      onlineBadge: 'online',
      totalSoc: 'Total SOC',
      totalCapacity: 'Total Capacity',
      totalPower: 'Total Power',
      totalCurrent: 'Total Current',
      avgVoltage: 'Avg Voltage',
      voltageRange: 'Range',
      maxDelta: 'Max ΔV (Fleet)',
      globalCells: 'MAX / MIN Cell',
      tempSummary: 'Temperature (avg / max)',
      charging: 'Charging',
      discharging: 'Discharging',
      idle: 'Idle',
      selectedBatteryHeader: 'Selected Battery (Details & Controls)',
      clickToSelect: 'Click a battery to inspect its details below',
    },
    bleDevice: 'BLE Device',
    connected: 'Connected',
    connecting: 'Connecting...',
    reconnecting: 'Reconnecting',
    connectBle: 'Connect BLE',
    bmsOk: 'BMS Normal',
    protectionActive: 'Protection',
    header: {
      batteryLabel: 'Battery',
      networkLabel: 'Network',
      networkShort: '10 BMS Mesh',
      networkTooltip: 'Distributed 10-battery network via ESP-NOW and Wi-Fi Hub',
      hubConnected: 'Hub Connected',
      offlineLabel: 'Offline',
      moreLabel: 'More...',
    },

    tabs: {
      dashboard: '🔋 Node Details',
      fleet: '⚡ Home (10 BMS)',
      cells: 'Cells Status',
      charts: 'Charts & Logs',
      notifications: 'Alerts & Thresholds',
      parameters: 'BMS Parameters',
      flasher: '⚡ ESP32 Flasher',
      logs: 'Diagnostics & BLE',
      about: 'ℹ️ About App',
    },
    mobileTabs: {
      dashboard: 'Node',
      fleet: 'Home',
      cells: 'Cells',
      flasher: 'Flash',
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
      subtitle: 'Web platform for monitoring JBD Smart BMS over Bluetooth (BLE), managing a 10-battery ESP-NOW Mesh network, flashing ESP32-S3/C3 boards via USB or Wi-Fi (OTA), and remote monitoring via MQTT Cloud (EMQX Cloud).',
      versionBadge: 'Version 2.0 • Open Hardware & BLE Gateway',

      quickStats: {
        bleProtocol: 'JBD BLE Protocol',
        bleDesc: 'Direct wireless telemetry reading via Bluetooth 5.0 LE without cables',
        esp32Boards: 'ESP32-S3 / C3',
        esp32Desc: 'Supports ESP32-S3 Super Mini (with/without ST7789) and ESP32-C3 Super Mini (headless)',
        cloudSync: 'ESP-NOW Mesh & MQTT',
        cloudDesc: 'Wireless network for up to 10 batteries with repeaters and MQTT Cloud (TLS/WSS) monitoring',
        displaySupport: 'ST7789 TFT Display',
        displayDesc: 'Supports SPI screens or headless gateway mode',
      },

      featuresTitle: 'Core Functional Modules',

      feat1Title: '1. Real-Time Telemetry Monitoring',
      feat1Desc: 'Live acquisition of battery pack voltage, total current (charge/discharge), calculated power (W), State of Charge (SOC %), NTC temperature sensors, and cell voltage delta.',

      feat2Title: '2. Cell-by-Cell Voltage Analysis',
      feat2Desc: 'Detailed status visualization for up to 32 individual battery cells. Displays active cell balancing flags, highest/lowest cell voltages, and highlights critical imbalances.',

      feat3Title: '3. Interactive Live Charts & History',
      feat3Desc: 'Timeline charts powered by Recharts for tracking voltage, current, and temperature dynamics over time, complete with log recording and CSV export capability.',

      feat4Title: '4. ESP32 USB Flasher, Wi-Fi OTA & MQTT Cloud',
      feat4Desc: 'Built-in Web Serial (USB CDC) console for first-time flashing (merged.bin) directly from the browser, app.bin downloads for Wi-Fi OTA updates, and remote monitoring setup via MQTT Cloud (EMQX Cloud).',

      feat5Title: '5. ESP32-S3 and ESP32-C3 Support',
      feat5Desc: 'Ready-to-flash builds for ESP32-S3 Super Mini (with ST7789 display or headless) and ESP32-C3 Super Mini (headless, Node and Repeater roles).',

      feat6Title: '6. 10-Battery Mesh Network (ESP-NOW + MQTT)',
      feat6Desc: 'Combines up to 10 BMS battery packs into a unified wireless mesh with repeaters and a central Wi-Fi Hub.',

      feat7Title: '7. BMS EEPROM Parameters Configuration',
      feat7Desc: 'Read and update hardware protection registers on the JBD BMS: Overvoltage (OVP), Undervoltage (UVP), Overcurrent (OCP), rated capacity, and direct manual toggle of Charge/Discharge MOSFETs.',

      feat8Title: '8. Safety Alerts & Sound Alarms',
      feat8Desc: 'Audible and visual notifications triggered on BMS protection faults (Short Circuit, Over-temperature, Cell Overvoltage) with custom threshold setup.',

      hardwareSectionTitle: 'Supported Micro-Controller Hardware',
      boardC3SuperMini: 'ESP32-C3 Super Mini (RISC-V, USB CDC, headless)',
      boardS3SuperMini: 'ESP32-S3 Super Mini (Dual-Core 240MHz, with/without ST7789)',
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
      step3: '3. Navigate between tabs to analyze cell voltages, view live charts, or flash an ESP32 over USB / Wi-Fi.',

      authorFooter: 'Designed for energy storage systems, solar off-grid setups, and battery builders.',
    },

    flasherPage: {
      tabUsb: 'First Install (USB)',
      tabWifi: 'WiFi Update (OTA)',
      tabCloud: 'Cloud (MQTT)',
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
      wifiIpLabel: 'Board address (IP or domain)',
      wifiBoardHint: 'Enter your board’s local IP address (e.g. 192.168.4.1 or 192.168.1.50).',
      openBoardBtn: 'Open board',
      wifiInstrTitle: 'Instructions',
      wifiInstrText: 'On the board page under "OTA Оновлення" (OTA Update), select app.bin and click "Зашити OTA". The file is not uploaded directly from this app (HTTPS → HTTP).',
      wifiInstrWarn: 'Do NOT use merged.bin for OTA updates.',
      wifiPartitionNote: 'Note: after changing the partition table (min_spiffs), the first update must be performed over USB.',
      githubProject: 'Project on GitHub',
      errCancelled: 'USB port selection was cancelled.',
      errNoWebSerial: 'Google Chrome or Microsoft Edge on a desktop computer is required.',
    },

    fleetHome: {
      title: 'JBD BMS',
      batteriesCount: 'batteries',
      batterySingle: 'battery',
      updatedAgo: 'updated',
      secAgo: 's ago',
      waitingData: 'waiting for data',
      sources: {
        localWifi: 'Local (Wi-Fi)',
        cloudMqtt: 'Cloud (MQTT)',
        cloudOffline: 'Cloud (MQTT) · offline',
        ble: 'BLE',
        demo: 'Demo',
        offline: 'Offline',
      },
      flow: {
        ariaLabel: 'Energy flow diagram between battery bank, hybrid inverter, and house',
        sun: 'Solar',
        grid: 'Grid',
        inverterTitle: 'hybrid inverter',
        inverterModel: 'Anenji 6.2 kW',
        inverterPlanned: 'Anenji: integration planned',
        house: 'House',
        batteryPowerLabel: 'battery power',
        batteries: 'Batteries',
        chargingDir: 'Charging batteries',
        dischargingDir: 'Battery → house',
        idleDir: 'Standby',
        runtimePrefix: 'est. runtime ≈',
        chargeEtaPrefix: 'full charge in ≈',
        noFlow: 'idle',
        refreshBtn: 'Refresh',
      },
      metrics: {
        voltage: 'Voltage',
        current: 'Current',
        maxTemp: 'Max Temperature',
        charging: 'Charging',
        discharging: 'Discharging',
        idle: 'Idle',
      },
      warnings: {
        title: 'System Warnings',
        offlineNodes: 'Offline',
        highTemp: 'Elevated temperature',
        protectionActive: 'BMS protection triggered',
      },
      bank: {
        title: 'Battery Bank',
        subtitle: 'Tap a battery to open node details',
        stateOk: 'Normal',
        stateChg: 'Charging',
        stateDsg: 'Discharging',
        stateWarn: 'Warning',
        stateOffline: 'Offline',
        nodeShort: '#',
      },
      chart: {
        title: '24h Power',
        subtitle: 'Charge (green) / Discharge (cyan)',
        chargeLegend: 'Charge (+)',
        dischargeLegend: 'Discharge (−)',
        emptyTitle: 'No recorded power history',
        emptyHint: 'Connect to Wi-Fi Hub or wait for 30s samples to accumulate',
      },
      controls: {
        title: 'Controls',
        subtitle: 'Active battery power MOSFET switches',
        chargeTitle: 'Charge',
        dischargeTitle: 'Discharge',
        enabled: 'Enabled',
        disabled: 'Disabled',
        confirmChargeOff: 'Disable Charge MOSFET? The battery will stop accepting charge.',
        confirmChargeOn: 'Enable Charge MOSFET?',
        confirmDischargeOff: 'Disable Discharge MOSFET? Load power will be cut off!',
        confirmDischargeOn: 'Enable Discharge MOSFET?',
        disabledMqtt: 'Disabled: connect MQTT control credentials and enable allowMosfet on hub.',
        disabledOffline: 'Disabled: no active BMS link or selected node is offline.',
        targetNode: 'Node',
      },
    },
    theme: {
      light: 'Light Theme',
      dark: 'Dark Theme',
      toggleTheme: 'Toggle Theme (Light/Dark)',
      language: 'Language',
    },
  },
};
