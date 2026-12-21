window.SKLAD = window.SKLAD || {};
const SKLAD = window.SKLAD;
SKLAD.CONSTANTS = {};

SKLAD.CONSTANTS.OBJECT_TYPES_DEFAULT = [
    { code: 'courier', name: 'Курьер', prefix: '#K#', dictId: 'couriers' },
    { code: 'cargo', name: 'Груз', prefix: '#GM#', dictId: 'cargos' },
    { code: 'office', name: 'Офис', prefix: '#OFS#', dictId: 'offices' },
    { code: 'warehouse', name: 'Склад', prefix: '#WH#', dictId: 'warehouses' },
    { code: 'user', name: 'Пользователь', prefix: '#USER#', dictId: 'users' },
    { code: 'client', name: 'Клиент', prefix: '#CL#', dictId: 'clients' }
];

SKLAD.CONSTANTS.MAX_TABS = 5;
SKLAD.CONSTANTS.DRAFT_LIFETIME_DAYS = 7;
SKLAD.CONSTANTS.UNKNOWN_CLIENT_ID = 'client_unknown';
SKLAD.CONSTANTS.UNKNOWN_OFFICE_ID = 'office_unknown';
SKLAD.CONSTANTS.UPLOAD_LIMIT = 1000;

SKLAD.CONSTANTS.DEFAULT_USER_PERMISSIONS = {
    blocks_view: true, operations_view: true, operations_create: true,
    documents_view: true, documents_delete: false,
    dictionaries_view: true, dictionaries_edit: false,
    registers_view: true,
    settings_view: false, users_manage: false
};

SKLAD.CONSTANTS.PERMISSION_LABELS = {
    blocks_view: '📦 Видеть блоки склада',
    operations_view: '📋 Видеть операции',
    operations_create: '➕ Создавать документы',
    documents_view: '📄 Видеть журнал документов',
    documents_delete: '🗑️ Удалять документы',
    dictionaries_view: '📚 Видеть справочники',
    dictionaries_edit: '✏️ Редактировать справочники',
    registers_view: '📊 Видеть регистры (остатки)',
    settings_view: '⚙️ Видеть настройки',
    users_manage: '👥 Управлять пользователями'
};

SKLAD.CONSTANTS.DEFAULT_DATA = {
    users: [],
    blocks: [
        { id: 'main', name: 'Основной склад', operations: [
            { id: 'receiving', name: 'Прием на склад', icon: '📥', docTypeId: 'pr', help: 'Приёмка товаров.\n1. Укажите источник\n2. Добавьте грузы\n3. Нажмите "Завершить"', fields: [
                { name: 'Источник поступления', type: 'scanner', modes: ['scan','select'], allowedObjectTypes: ['courier', 'warehouse', 'client'], required: true },
                { name: 'Грузы', type: 'scannerItems', modes: ['scan','select'], allowedObjectTypes: ['cargo'], required: true }
            ]},
            { id: 'movement', name: 'Перемещение на склад', icon: '📦', docTypeId: 'pm', help: 'Перемещение между складами.', fields: [
                { name: 'Откуда', type: 'select', modes: ['select'], dictionaryId: 'warehouses', required: true },
                { name: 'Куда', type: 'select', modes: ['select'], dictionaryId: 'warehouses', required: true },
                { name: 'Артикул', type: 'text', modes: ['manual'], required: true },
                { name: 'Количество', type: 'number', modes: ['manual'], required: true }
            ]},
            { id: 'shipping', name: 'Выдача на доставку', icon: '🚚', docTypeId: 'pd', help: 'Передача заказов в доставку.', fields: [
                { name: 'Номер заказа', type: 'text', modes: ['manual'], required: true },
                { name: 'Получатель', type: 'text', modes: ['manual'], required: true },
                { name: 'Адрес', type: 'text', modes: ['manual'], required: true },
                { name: 'Транспортная компания', type: 'select', modes: ['manual'], options: ['СДЭК', 'Почта России'], required: true }
            ]}
        ]},
        { id: 'software', name: 'Склад ПО', operations: [] },
        { id: 'goods', name: 'Склад товаров', operations: [] },
        { id: 'storage', name: 'Склад хранения', operations: [] }
    ],
    dictionaries: [
        { id: 'objects', name: 'Объекты', icon: '📦', fields: [
            {name: 'Код', type: 'text'}, {name: 'Наименование', type: 'text'}, {name: 'Префикс', type: 'text'},
            {name: 'Связанный справочник', type: 'dictionary', refDictId: 'self'}
        ], items: SKLAD.CONSTANTS.OBJECT_TYPES_DEFAULT.map(t => ({ id: 'obj_' + t.code, values: { 'Код': t.code, 'Наименование': t.name, 'Префикс': t.prefix, 'Связанный справочник': t.dictId } }))},
        { id: 'docTypes', name: 'Типы документов', icon: '📄', fields: [
            {name: 'Код', type: 'text'}, {name: 'Наименование', type: 'text'}, {name: 'Префикс', type: 'text'}
        ], items: [
            { id: 'pr', values: { 'Код': 'pr', 'Наименование': 'Поступление', 'Префикс': 'PR' } },
            { id: 'pm', values: { 'Код': 'pm', 'Наименование': 'Перемещение', 'Префикс': 'PM' } },
            { id: 'pd', values: { 'Код': 'pd', 'Наименование': 'Списание', 'Префикс': 'PD' } }
        ]},
        { id: 'cargos', name: 'Грузы', icon: '📦', fields: [
            {name: 'Код', type: 'text'}, {name: 'Наименование', type: 'text'}, {name: 'Вес (кг)', type: 'number'},
            {name: 'Клиент', type: 'dictionary', refDictId: 'clients', required: true}
        ], items: [] },
        { id: 'offices', name: 'Офисы', icon: '🏢', fields: [{name: 'Код', type: 'text'}, {name: 'Наименование', type: 'text'}, {name: 'Адрес', type: 'text'}], items: [
            { id: 'office_unknown', values: { 'Код': 'UNKNOWN', 'Наименование': 'Неизвестный офис' } }
        ]},
        { id: 'warehouses', name: 'Склады', icon: '🏭', fields: [
            {name: 'Код', type: 'text'},
            {name: 'Наименование', type: 'text'},
            {name: 'Офис', type: 'dictionary', refDictId: 'offices', required: true}
        ], items: [] },
        { id: 'couriers', name: 'Курьеры', icon: '🚴', fields: [{name: 'Код', type: 'text'}, {name: 'ФИО', type: 'text'}, {name: 'Телефон', type: 'text'}], items: [] },
        { id: 'users', name: 'Пользователи', icon: '👤', fields: [{name: 'Код', type: 'text'}, {name: 'ФИО', type: 'text'}, {name: 'Должность', type: 'text'}], items: [] },
        { id: 'clients', name: 'Клиенты', icon: '🏛️', fields: [{name: 'Код', type: 'text'}, {name: 'Наименование', type: 'text'}], items: [
            { id: 'client_unknown', values: { 'Код': 'UNKNOWN', 'Наименование': 'Неизвестный клиент' } }
        ]}
    ],
    documents: [],
    docCounters: { PR: 0, PM: 0, PD: 0 },
    tabs: [],
    activeTabId: null
};

// Совместимость: константы доступны и коротко (OBJECT_TYPES_DEFAULT, MAX_TABS и т.д.)
Object.assign(window, SKLAD.CONSTANTS);
