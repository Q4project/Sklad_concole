import { DEFAULT_DATA, DEFAULT_USER_PERMISSIONS, OBJECT_TYPES_DEFAULT, MAX_TABS, DRAFT_LIFETIME_DAYS, UNKNOWN_CLIENT_ID, UNKNOWN_OFFICE_ID, UPLOAD_LIMIT, PERMISSION_LABELS } from './constants.js';
import { Storage } from './storage.js';

async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

class App {
    constructor() {
        this.currentUser = null;
        this.currentBlock = null;
        this.currentView = 'login';
        this.settingsTab = 'blocks';
        this.editingBlock = null;
        this.editingOperation = null;
        this.editingDictionary = null;
        this.editingUser = null;
        this.dictSubTab = 'items';
        this.docsFilters = { dateFrom: '', dateTo: '', type: '', search: '' };
        this.stockFilters = { client: '', block: '', search: '' };
        this._saveDebounce = null;
        this._pickerRender = null;
        this._pickerField = null;
        this._pickerTarget = null;
        this._pickerTabs = [];
        this._pickerActiveTab = 0;
        this._currentSourceField = null;
        this._currentItemsField = null;
        this._loginError = '';
        this.data = null;
    }

    async init() {
        if ('serviceWorker' in navigator) {
            navigator.serviceWorker.register('./sw.js').catch(() => {});
        }
        this.data = await this.loadData();
        const session = Storage.getSession();
        if (session) {
            try {
                const user = this.data.users.find(u => u.id === session.userId);
                if (user) { this.currentUser = user; this.currentBlock = this.data.blocks[0]?.id || null; this.currentView = 'blocks'; }
            } catch(e) {}
        }
        this.render();
    }

    async loadData() {
        const saved = Storage.loadData();
        if (saved) { try { const data = JSON.parse(saved); await this.migrateData(data); return data; } catch(e) {} }
        const data = JSON.parse(JSON.stringify(DEFAULT_DATA));
        data.users = [
            { id: 'admin', login: 'admin', passwordHash: await hashPassword('admin123'), name: 'Администратор', role: 'admin', permissions: { all: true }, warehouseId: null },
            { id: 'user1', login: 'user', passwordHash: await hashPassword('user123'), name: 'Оператор', role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS }, warehouseId: null }
        ];
        return data;
    }

    async migrateData(data) {
        data.blocks.forEach(b => b.operations.forEach(o => {
            if (o.docType && !o.docTypeId) {
                const map = { 'PR': 'pr', 'PM': 'pm', 'PD': 'pd' };
                o.docTypeId = map[o.docType] || 'pr';
                delete o.docType;
            }
            if (!o.docTypeId) o.docTypeId = 'pr';
        }));
        data.dictionaries.forEach(dict => {
            dict.fields.forEach(f => { if (f.name === 'Название') f.name = 'Наименование'; });
            dict.items.forEach(item => {
                if (item.values['Название'] !== undefined) {
                    item.values['Наименование'] = item.values['Название'];
                    delete item.values['Название'];
                }
            });
            if (!dict.icon) {
                const icons = { 'objects': '📦', 'cargos': '📦', 'offices': '🏢', 'warehouses': '🏭', 'couriers': '🚴', 'users': '👤', 'clients': '🏛️', 'docTypes': '📄' };
                dict.icon = icons[dict.id] || '📋';
            }
        });
        if (!data.dictionaries.find(d => d.id === 'docTypes')) {
            data.dictionaries.push(JSON.parse(JSON.stringify(DEFAULT_DATA.dictionaries.find(d => d.id === 'docTypes'))));
        }
        if (!data.users || data.users.length === 0) {
            data.users = [
                { id: 'admin', login: 'admin', passwordHash: await hashPassword('admin123'), name: 'Администратор', role: 'admin', permissions: { all: true }, warehouseId: null },
                { id: 'user1', login: 'user', passwordHash: await hashPassword('user123'), name: 'Оператор', role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS }, warehouseId: null }
            ];
        } else {
            data.users.forEach(u => { if (u.warehouseId === undefined) u.warehouseId = null; });
        }
        if (!data.dictionaries.find(d => d.id === 'clients')) data.dictionaries.push(JSON.parse(JSON.stringify(DEFAULT_DATA.dictionaries.find(d => d.id === 'clients'))));
        const clientsDict = data.dictionaries.find(d => d.id === 'clients');
        if (clientsDict && !clientsDict.items.find(i => i.id === UNKNOWN_CLIENT_ID)) clientsDict.items.unshift({ id: UNKNOWN_CLIENT_ID, values: { 'Код': 'UNKNOWN', 'Наименование': 'Неизвестный клиент' } });
        const cargosDict = data.dictionaries.find(d => d.id === 'cargos');
        if (cargosDict) {
            if (!cargosDict.fields.find(f => f.name === 'Клиент')) cargosDict.fields.push({ name: 'Клиент', type: 'dictionary', refDictId: 'clients', required: true });
            cargosDict.items.forEach(item => { if (!item.values['Клиент']) item.values['Клиент'] = UNKNOWN_CLIENT_ID; });
        }
        const officesDict = data.dictionaries.find(d => d.id === 'offices');
        if (officesDict && !officesDict.items.find(i => i.id === UNKNOWN_OFFICE_ID)) {
            officesDict.items.unshift({ id: UNKNOWN_OFFICE_ID, values: { 'Код': 'UNKNOWN', 'Наименование': 'Неизвестный офис' } });
        }
        const warehousesDict = data.dictionaries.find(d => d.id === 'warehouses');
        if (warehousesDict) {
            if (!warehousesDict.fields.find(f => f.name === 'Офис')) {
                warehousesDict.fields.push({ name: 'Офис', type: 'dictionary', refDictId: 'offices', required: true });
            }
            warehousesDict.items.forEach(item => { if (!item.values['Офис']) item.values['Офис'] = UNKNOWN_OFFICE_ID; });
        }
        const objectsDict = data.dictionaries.find(d => d.id === 'objects');
        if (objectsDict) {
            if (!objectsDict.fields.find(f => f.name === 'Связанный справочник')) objectsDict.fields.push({name:'Связанный справочник', type:'dictionary', refDictId: 'self'});
            else objectsDict.fields.find(f => f.name === 'Связанный справочник').refDictId = 'self';
            if (!objectsDict.items || objectsDict.items.length === 0) objectsDict.items = OBJECT_TYPES_DEFAULT.map(t => ({ id: 'obj_' + t.code, values: { 'Код': t.code, 'Наименование': t.name, 'Префикс': t.prefix, 'Связанный справочник': t.dictId } }));
        }
        data.blocks.forEach(b => b.operations.forEach(o => {
            o.fields.forEach(f => {
                if (!f.modes) { if (f.type === 'scanner') f.modes = ['scan']; else if (f.type === 'scannerItems') f.modes = ['scan']; else if (f.source === 'dictionary') f.modes = ['select']; else f.modes = ['manual']; }
                if ((f.type === 'scanner' || f.type === 'scannerItems') && f.dictionaryId && !f.allowedObjectTypes) {
                    const objType = objectsDict.items.find(i => i.values['Связанный справочник'] === f.dictionaryId);
                    if (objType) f.allowedObjectTypes = [objType.values['Код']];
                    delete f.dictionaryId;
                }
            });
        }));
        if (!data.documents) data.documents = [];
        if (!data.docCounters) data.docCounters = { PR: 0, PM: 0, PD: 0 };
        ['PR','PM','PD'].forEach(p => { if (data.docCounters[p] === undefined) data.docCounters[p] = 0; });
        if (!data.tabs) data.tabs = [];
        if (data.activeTabId === undefined) data.activeTabId = null;
        const now = Date.now(); const cutoff = now - DRAFT_LIFETIME_DAYS * 24 * 60 * 60 * 1000;
        data.tabs = data.tabs.filter(t => t.updatedAt > cutoff);
        if (data.activeTabId && !data.tabs.find(t => t.id === data.activeTabId)) data.activeTabId = data.tabs[0]?.id || null;
    }

    saveData() { Storage.saveData(this.data); }
    scheduleSave() { clearTimeout(this._saveDebounce); this._saveDebounce = setTimeout(() => this.saveData(), 2000); }
    generateId() { return 'id_' + Math.random().toString(36).substr(2, 9); }
    getNextCode(dict, fieldName) {
        const items = dict.items;
        if (items.length === 0) return '000001';
        let maxNum = 0;
        items.forEach(item => {
            const val = item.values[fieldName];
            if (val && /^\d+$/.test(val)) {
                const num = parseInt(val, 10);
                if (num > maxNum) maxNum = num;
            }
        });
        return String(maxNum + 1).padStart(6, '0');
    }
    getBlock(id) { return this.data.blocks.find(b => b.id === id); }
    getOperation(blockId, opId) { return this.getBlock(blockId)?.operations.find(o => o.id === opId); }
    getDictionary(id) { return this.data.dictionaries.find(d => d.id === id); }
    getDictionaryName(id) { const d = this.getDictionary(id); return d ? d.name : id; }
    getObjTypeByDictId(dictId) { const od = this.getDictionary('objects'); return od ? od.items.find(i => i.values['Связанный справочник'] === dictId) : null; }
    getObjTypeByCode(code) { const od = this.getDictionary('objects'); return od ? od.items.find(i => i.values['Код'] === code) : null; }
    getDictIdsFromAllowedTypes(allowedTypes) {
        return (allowedTypes || []).map(code => {
            const objType = this.getObjTypeByCode(code);
            return objType ? { code, objType, dict: this.getDictionary(objType.values['Связанный справочник']) } : null;
        }).filter(x => x && x.dict);
    }
    getDocTypeByOp(op) {
        const docTypeId = op.docTypeId || 'pr';
        const docTypesDict = this.getDictionary('docTypes');
        if (docTypesDict) {
            const dt = docTypesDict.items.find(i => i.id === docTypeId);
            if (dt) return { prefix: dt.values['Префикс'], name: dt.values['Наименование'] };
        }
        const fallback = { 'pr': { prefix: 'PR', name: 'Поступление' }, 'pm': { prefix: 'PM', name: 'Перемещение' }, 'pd': { prefix: 'PD', name: 'Списание' } };
        return fallback[docTypeId] || { prefix: 'PR', name: 'Поступление' };
    }
    isAdmin() { return this.currentUser && this.currentUser.role === 'admin'; }
    hasPermission(perm) { if (!this.currentUser) return false; if (this.currentUser.role === 'admin') return true; return this.currentUser.permissions[perm] === true; }
    getUserWarehouse() {
        if (!this.currentUser || !this.currentUser.warehouseId) return null;
        const warehouses = this.getDictionary('warehouses');
        if (!warehouses) return null;
        return warehouses.items.find(w => w.id === this.currentUser.warehouseId);
    }
    getDictFieldValue(item, field) {
        const val = item.values[field.name]; if (!val) return '';
        if (field.refDictId === 'self') { const d = this.getDictionary(val); return d ? d.name : val; }
        const refDict = this.getDictionary(field.refDictId);
        if (refDict) { const refItem = refDict.items.find(i => i.id === val); if (refItem) return this.getItemLabel(refItem, refDict); }
        return val;
    }
    generateDocNumber(prefix) {
        if (!this.data.docCounters[prefix]) this.data.docCounters[prefix] = 0;
        this.data.docCounters[prefix]++;
        return `${prefix}-${new Date().getFullYear()}-${String(this.data.docCounters[prefix]).padStart(4, '0')}`;
    }
    parseCode(input, field) {
        const trimmed = input.trim(); const match = trimmed.match(/^#([^#]+)#(.+)$/);
        if (!match) return { error: 'Неверный формат ШК' };
        const prefix = '#' + match[1] + '#'; const code = match[2].trim();
        const objectsDict = this.getDictionary('objects');
        if (!objectsDict) return { error: 'Справочник "Объекты" не найден' };
        const objType = objectsDict.items.find(i => i.values['Префикс'] === prefix);
        if (!objType) return { error: `Префикс ${prefix} не зарегистрирован` };
        if (field && field.allowedObjectTypes && field.allowedObjectTypes.length > 0) {
            if (!field.allowedObjectTypes.includes(objType.values['Код'])) {
                return { error: `Тип "${objType.values['Наименование']}" не разрешён для этого поля` };
            }
        }
        const dict = this.getDictionary(objType.values['Связанный справочник']);
        if (!dict) return { error: `Связанный справочник не найден` };
        const codeField = dict.fields[0]?.name;
        const item = dict.items.find(i => i.values[codeField] === code);
        if (!item) return { error: `${objType.values['Наименование']} с кодом "${code}" не найден` };
        return { objType, dict, item, code };
    }
    getItemLabel(item, dict) {
        const nameField = dict.fields.find(f =>
            f.name === 'Наименование' ||
            f.name === 'Название' ||
            f.name === 'ФИО' ||
            f.name === 'Имя'
        );
        if (nameField) return item.values[nameField.name];
        if (dict.fields.length > 1) return item.values[dict.fields[1].name];
        return item.values[dict.fields[0].name];
    }
    calculateStock() {
        const stock = {};
        this.data.documents.forEach(doc => {
            if (doc.type === 'PR') doc.items.forEach(item => { const key = `${item.code}_${doc.blockId}`; if (!stock[key]) stock[key] = { code: item.code, name: item.name, owner: item.owner || '—', blockId: doc.blockId, blockName: doc.blockName, qty: 0 }; stock[key].qty += 1; });
            else if (doc.type === 'PD') doc.items.forEach(item => { const key = `${item.code}_${doc.blockId}`; if (!stock[key]) stock[key] = { code: item.code, name: item.name, owner: item.owner || '—', blockId: doc.blockId, blockName: doc.blockName, qty: 0 }; stock[key].qty -= 1; });
        });
        return Object.values(stock);
    }
    async handleLogin(event) {
        event.preventDefault();
        const login = document.getElementById('login_input').value.trim();
        const password = document.getElementById('password_input').value;
        if (!login || !password) { this._loginError = 'Введите логин и пароль'; this.renderLogin(); return; }
        const passwordHash = await hashPassword(password);
        const user = this.data.users.find(u => u.login === login && u.passwordHash === passwordHash);
        if (!user) { this._loginError = 'Неверный логин или пароль'; this.renderLogin(); return; }
        this.currentUser = user; this.currentBlock = this.data.blocks[0]?.id || null; this.currentView = 'blocks';
        Storage.setSession(user.id);
        this._loginError = ''; this.render();
    }
    handleLogout() { this.currentUser = null; this.currentView = 'login'; Storage.clearSession(); this.render(); }
    renderLogin() {
        document.getElementById('app').innerHTML = `
        <div class="login-page"><div class="login-card">
            <div class="login-logo">💣SKLAD</div><div class="login-subtitle">Система управления складом</div>
            <div class="login-error ${this._loginError ? 'show' : ''}">${this._loginError}</div>
            <form onsubmit="window.app.handleLogin(event)">
                <div class="form-group"><label>Логин</label><input type="text" id="login_input" autofocus></div>
                <div class="form-group"><label>Пароль</label><input type="password" id="password_input"></div>
                <button type="submit" class="submit-btn">Войти</button>
            </form>
        </div></div>`;
    }
    renderMain() {
        const app = document.getElementById('app');
        const showDocs = this.hasPermission('documents_view');
        const showDicts = this.hasPermission('dictionaries_view');
        const showSettings = this.hasPermission('settings_view');
        const showRegisters = this.hasPermission('registers_view');
        const warehouse = this.getUserWarehouse();
        const warehouseText = warehouse ? this.getItemLabel(warehouse, this.getDictionary('warehouses')) : 'Не назначен';
        app.innerHTML = `
        <header class="header">
            <button class="burger-btn" onclick="window.app.toggleSidebar()">☰</button>
<div class="logo" onclick="window.app.goHome()">💣SKLAD</div>
            <div class="header-actions">
                ${showDocs ? `<button class="header-btn" id="btn-docs" onclick="window.app.showDocuments()">📋 Документы</button>` : ''}
                ${showRegisters ? `<button class="header-btn" id="btn-reg" onclick="window.app.showRegisters()">📊 Регистры</button>` : ''}
                ${showDicts ? `<button class="header-btn" id="btn-dicts" onclick="window.app.showDictionaries()">📚 Справочники</button>` : ''}
                ${showSettings ? `<button class="header-btn" id="btn-settings" onclick="window.app.showSettings()">⚙️ Настройки</button>` : ''}
                <div class="user-menu-wrapper" id="userMenuWrapper">
                    <div class="user-menu-trigger" ${this.isAdmin() ? 'onclick="window.app.toggleUserMenu()"' : ''}>
                        <div>
                            <div class="user-name">${this.currentUser.name}${this.isAdmin() ? '<span class="user-menu-arrow">▼</span>' : ''}</div>
                            <div class="user-warehouse">${(this.getDictionary('warehouses')||{}).icon || '🏭'} ${warehouseText}</div>
                        </div>
                    </div>
                    ${this.isAdmin() ? `<div class="user-dropdown" id="userDropdown">
                        <div class="dropdown-item" onclick="window.app.goToBackup()">💾 Бэкап базы</div>
                        <div class="dropdown-item" onclick="window.app.runTests()">🧪 Автотесты</div>
                        <div class="dropdown-divider"></div>
                        <div class="dropdown-item danger" onclick="window.app.handleLogout()">🚪 Выйти</div>
                    </div>` : `<button class="logout-btn-small" onclick="window.app.handleLogout()">Выйти</button>`}
                </div>
            </div>
        </header>
        <div class="layout"><aside class="sidebar" id="sidebar"></aside><main class="content" id="content"></main></div>
<div class="sidebar-overlay" id="sidebarOverlay" onclick="window.app.closeSidebar()"></div>
        <div class="workbook-tabs" id="workbookTabs"></div>`;
    }
    goHome() { this.currentView = 'blocks'; this.render(); }
    selectBlock(blockId) { this.closeSidebar(); this.currentBlock = blockId; this.currentView = 'operations'; this.render(); }
toggleSidebar() { const s = document.getElementById('sidebar'); const o = document.getElementById('sidebarOverlay'); if (s) s.classList.toggle('open'); if (o) o.classList.toggle('open'); }
closeSidebar() { const s = document.getElementById('sidebar'); const o = document.getElementById('sidebarOverlay'); if (s) s.classList.remove('open'); if (o) o.classList.remove('open'); }
    showOperation(blockId, opId) { if (this.hasPermission('operations_create')) this.openTab(blockId, opId); }
    showHelp(blockId, opId, event) { if (event) event.stopPropagation(); const op = this.getOperation(blockId, opId); const content = op.help ? `<div class="help-content">${op.help}</div>` : `<div class="help-content help-empty">Справка не заполнена.</div>`; this.showModal(`❓ ${op.name}`, content, null, null, true); }
    showDocuments() { this.currentView = 'documents'; this.docsFilters.type = ''; this.render(); }
    showDictionaries() { this.currentView = 'dictionaries'; this.editingDictionary = null; this.dictSubTab = 'items'; this.render(); }
    showRegisters() { this.currentView = 'registers'; this.render(); }
    showSettings() { this.currentView = 'settings'; this.settingsTab = 'blocks'; this.editingBlock = null; this.editingOperation = null; this.editingDictionary = null; this.editingUser = null; this.dictSubTab = 'items'; this.render(); }
    switchSettingsTab(tab) { this.settingsTab = tab; this.editingBlock = null; this.editingOperation = null; this.editingDictionary = null; this.editingUser = null; this.dictSubTab = 'items'; this.render(); }
    toggleUserMenu() { const w = document.getElementById('userMenuWrapper'); if (w) w.classList.toggle('open'); }
    closeUserMenu() { const w = document.getElementById('userMenuWrapper'); if (w) w.classList.remove('open'); }
    goToBackup() { this.closeUserMenu(); this.showSettings(); setTimeout(() => { this.settingsTab = 'backup'; this.render(); }, 50); }
    async runTests() {
        const report = await TestRunner.runAll();
        this.showModal(`🧪 Автотесты (${report.passed}/${report.total})`, TestRunner.renderReport(report), null, null, true);
    }
    updateHeaderButtons() {
        ['btn-docs','btn-reg','btn-dicts','btn-settings'].forEach(id => {
            const el = document.getElementById(id); if (!el) return;
            const viewMap = { 'btn-docs': 'documents', 'btn-reg': 'registers', 'btn-dicts': 'dictionaries', 'btn-settings': 'settings' };
            el.classList.toggle('active', this.currentView === viewMap[id]);
        });
    }
    render() {
        if (TestRunner.active) return;
        if (this.currentView === 'login' || !this.currentUser) { if (this.currentView !== 'login') { this.currentView = 'login'; } this.renderLogin(); return; }
        this.renderMain(); this.updateHeaderButtons(); this.renderSidebar(); this.renderContent(); this.renderWorkbookTabs();
    }
    renderSidebar() {
    const sidebar = document.getElementById('sidebar');
    if (['settings','documents','dictionaries','registers'].includes(this.currentView)) { 
        sidebar.innerHTML = `<div class="sidebar-title">Навигация</div><div class="block-item" onclick="window.app.goHome()"><span class="block-name">← К блокам склада</span></div>`; 
        return; 
    }
    let html = '<div class="sidebar-title">Блоки склада</div>';
    this.data.blocks.forEach(block => { 
        const active = block.id === this.currentBlock ? 'active' : ''; 
        html += `<div class="block-item ${active}" onclick="window.app.selectBlock('${block.id}')"><span class="block-name">${block.name}</span><span class="block-count">${block.operations.length}</span></div>`; 
    });
    
    // Добавляем QR-код мобильной версии внизу
    html += `
    <div style="margin-top: 32px; padding-top: 20px; border-top: 1px solid #e2e8f0; text-align: center;">
        <img src="/Sklad_concole/icons/qr-mobile.png" alt="QR-код мобильной версии" style="width: 120px; height: 120px; border-radius: 8px; margin-bottom: 8px;">
        <div style="font-size: 11px; color: #94a3b8; font-weight: 500;">📱 Мобильная версия<br>в разработке</div>
    </div>
    `;
    
    sidebar.innerHTML = html;
}
    renderContent() {
        const content = document.getElementById('content');
        if (this.currentView === 'blocks') content.innerHTML = `<h1 class="page-title">Добро пожаловать, ${this.currentUser.name}!</h1><p class="page-subtitle">Выберите блок склада слева</p><div class="empty-state"><div class="empty-state-icon">📦</div><p>Выберите блок склада в меню слева</p></div>`;
        else if (this.currentView === 'operations') this.renderOperations(content);
        else if (this.currentView === 'form') this.renderForm(content);
        else if (this.currentView === 'settings') this.renderSettings(content);
        else if (this.currentView === 'documents') this.renderDocuments(content);
        else if (this.currentView === 'dictionaries') this.renderDictionariesView(content);
        else if (this.currentView === 'registers') this.renderRegisters(content);
    }
    renderOperations(content) {
        const block = this.getBlock(this.currentBlock); if (!block) return;
        let opsHtml = '';
        if (block.operations.length === 0) opsHtml = `<div class="empty-state"><div class="empty-state-icon">📭</div><p>Нет операций</p></div>`;
        else {
            opsHtml = '<div class="operations-grid">';
            block.operations.forEach(op => {
                const openTabs = this.data.tabs.filter(t => t.opId === op.id).length;
                const tabBadge = openTabs > 0 ? `<span style="position:absolute;top:12px;left:12px;background:#475569;color:white;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:600;">${openTabs} в работе</span>` : '';
                const canCreate = this.hasPermission('operations_create');
                opsHtml += `<div class="operation-card" ${canCreate ? `onclick="window.app.showOperation('${block.id}', '${op.id}')"` : ''} style="${canCreate ? '' : 'cursor:default;opacity:0.7;'}">${tabBadge}<button class="help-btn" onclick="window.app.showHelp('${block.id}', '${op.id}', event)">?</button><div class="operation-icon">${op.icon || '📋'}</div><h3>${op.name}</h3></div>`;
            });
            opsHtml += '</div>';
        }
        content.innerHTML = `<h1 class="page-title">${block.name}</h1><p class="page-subtitle">Доступные операции блока</p><div class="settings-section"><div class="operations-header" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;padding-bottom:16px;border-bottom:1px solid #e2e8f0;"><div><div style="font-size:18px;font-weight:600;">${block.name}</div><div style="font-size:13px;color:#64748b;margin-top:4px;">${block.operations.length} операций · ${this.data.tabs.length} в работе</div></div></div>${opsHtml}</div>`;
    }
    getActiveTab() { return this.data.tabs.find(t => t.id === this.data.activeTabId) || null; }
    getScannerState() { const tab = this.getActiveTab(); if (!tab) return { source: null, sourceError: null, items: [], itemError: null }; return tab.scannerState; }
    setScannerState(patch) { const tab = this.getActiveTab(); if (!tab) return; tab.scannerState = { ...tab.scannerState, ...patch }; tab.updatedAt = Date.now(); tab.hasUnsaved = true; this.scheduleSave(); }
    openTab(blockId, opId) {
        const existing = this.data.tabs.find(t => t.blockId === blockId && t.opId === opId);
        if (existing) { this.data.activeTabId = existing.id; this.currentView = 'form'; this.currentBlock = blockId; this.currentOperation = opId; this.saveData(); this.render(); return; }
        if (this.data.tabs.length >= MAX_TABS) { this.notify(`⚠️ Максимум ${MAX_TABS} вкладок.`, true); return; }
        const block = this.getBlock(blockId); const op = this.getOperation(blockId, opId); if (!block || !op) return;
        const newTab = { id: this.generateId(), blockId, opId, blockName: block.name, opName: op.name, opIcon: op.icon || '📋', scannerState: { source: null, sourceError: null, items: [], itemError: null }, createdAt: Date.now(), updatedAt: Date.now(), collapsed: false, hasUnsaved: false };
        this.data.tabs.push(newTab); this.data.activeTabId = newTab.id; this.currentView = 'form'; this.currentBlock = blockId; this.currentOperation = opId; this.saveData(); this.render();
    }
    switchTab(tabId) { const tab = this.data.tabs.find(t => t.id === tabId); if (!tab) return; this.data.activeTabId = tabId; this.currentView = 'form'; this.currentBlock = tab.blockId; this.currentOperation = tab.opId; this.saveData(); this.render(); }
    closeTab(tabId, event) { if (event) event.stopPropagation(); const idx = this.data.tabs.findIndex(t => t.id === tabId); if (idx === -1) return; this.data.tabs.splice(idx, 1); if (this.data.activeTabId === tabId) { const newActive = this.data.tabs[idx] || this.data.tabs[idx - 1] || null; this.data.activeTabId = newActive?.id || null; if (newActive) { this.currentView = 'form'; this.currentBlock = newActive.blockId; this.currentOperation = newActive.opId; } else { this.currentView = 'operations'; } } this.saveData(); this.render(); this.notify('🗑️ Черновик удалён'); }
    toggleCollapseTab(tabId, event) { if (event) event.stopPropagation(); const tab = this.data.tabs.find(t => t.id === tabId); if (!tab) return; tab.collapsed = !tab.collapsed; if (tab.collapsed && this.data.activeTabId === tabId) { const other = this.data.tabs.find(t => t.id !== tabId && !t.collapsed); if (other) { this.data.activeTabId = other.id; this.currentBlock = other.blockId; this.currentOperation = other.opId; } } this.saveData(); this.render(); }
    renderWorkbookTabs() {
        const el = document.getElementById('workbookTabs'); if (!el) return;
        if (this.data.tabs.length === 0) { el.innerHTML = `<div class="workbook-tabs-empty">Откройте операцию из блока склада</div>`; return; }
        el.innerHTML = this.data.tabs.map(t => { const active = t.id === this.data.activeTabId ? 'active' : ''; const unsaved = t.hasUnsaved ? '<span class="tab-unsaved"></span>' : ''; return `<div class="workbook-tab ${active}" onclick="window.app.switchTab('${t.id}')"><span class="tab-icon">${t.opIcon}</span><span class="tab-name">${t.opName}</span>${unsaved}<div class="tab-controls"><button class="tab-ctrl-btn close" onclick="window.app.closeTab('${t.id}', event)">✕</button></div></div>`; }).join('');
    }
    renderForm(content) {
        const tab = this.getActiveTab(); if (!tab) { content.innerHTML = `<div class="empty-state"><div class="empty-state-icon">📭</div><p>Нет активной вкладки</p></div>`; return; }
        const block = this.getBlock(tab.blockId); const op = this.getOperation(tab.blockId, tab.opId); if (!block || !op) return;
        const st = this.getScannerState();
        const warehouse = this.getUserWarehouse();
        const warehouseName = warehouse ? this.getItemLabel(warehouse, this.getDictionary('warehouses')) : 'Не назначен';
        let warehouseInfo = '';
        if (op.id === 'receiving') warehouseInfo = `<div class="form-warehouse">📍 Принимаем на склад: <strong>${warehouseName}</strong></div>`;
        else if (op.id === 'shipping') warehouseInfo = `<div class="form-warehouse">📍 Выдаём со склада: <strong>${warehouseName}</strong></div>`;
        let fieldsHtml = '';
        op.fields.forEach((field) => {
            const required = field.required ? ' *' : ''; let inputHtml = '';
            if (field.type === 'scanner') { this._currentSourceField = field; inputHtml = this.renderScannerSource(field, st); }
            else if (field.type === 'scannerItems') { this._currentItemsField = field; inputHtml = this.renderScannerItems(field, st); }
            else if (field.modes.includes('select') && field.dictionaryId) {
                inputHtml = this.renderSelectFromDict(field);
                if (field.name === 'Откуда' && warehouse) {
                    inputHtml = inputHtml.replace(`<option value="">Выберите...</option>`, `<option value="${warehouse.id}" selected>${this.getItemLabel(warehouse, this.getDictionary('warehouses'))}</option><option value="">Выберите...</option>`);
                }
            }
            else if (field.type === 'textarea') inputHtml = `<textarea rows="3" ${field.required?'required':''}></textarea>`;
            else if (field.type === 'select') inputHtml = `<select ${field.required?'required':''}><option value="">Выберите...</option>${(field.options || []).map(o => `<option>${o}</option>`).join('')}</select>`;
            else if (field.type === 'number') inputHtml = `<input type="number" ${field.required?'required':''}>`;
            else if (field.type === 'date') inputHtml = `<input type="date" ${field.required?'required':''} value="${new Date().toISOString().split('T')[0]}">`;
            else inputHtml = `<input type="text" ${field.required?'required':''}>`;
            fieldsHtml += `<div class="form-group"><label>${field.name}${required}</label>${inputHtml}</div>`;
        });
        const hasItems = op.fields.some(f => f.type === 'scannerItems');
        const hasScanner = op.fields.some(f => f.type === 'scanner');
        const isScannerOp = hasItems || hasScanner;
        const finishDisabled = isScannerOp ? (st.items.length === 0 || !st.source) : false;
        const footerHtml = `<div class="form-footer"><div class="footer-summary">${isScannerOp ? `Кол-во: <strong>${st.items.length}</strong>` : 'Заполните все поля'}</div><button type="button" class="finish-btn" ${finishDisabled ? 'disabled' : ''} onclick="window.app.finishOperation()">✓ Завершить</button></div>`;
        content.innerHTML = `<div class="form-container"><div class="form-header"><div><h2 class="form-title">${op.icon || '📋'} ${op.name}</h2>${warehouseInfo}</div><button class="back-btn" onclick="window.app.selectBlock('${block.id}')">← Назад</button></div><form onsubmit="event.preventDefault(); window.app.finishOperation();">${fieldsHtml}${footerHtml}</form></div>`;
    }
    renderSelectFromDict(field) { const dict = this.getDictionary(field.dictionaryId); if (!dict) return `<input type="text" placeholder="Справочник не найден" disabled>`; return `<select ${field.required?'required':''}><option value="">Выберите...</option>${dict.items.map(item => `<option value="${item.id}">${this.getItemLabel(item, dict)}</option>`).join('')}</select>`; }
    renderScannerSource(field, st) {
        if (st.source) {
            const { objType, dict, item } = st.source; const name = this.getItemLabel(item, dict); const code = item.values[dict.fields[0].name];
            const linkedDict = this.getDictionary(objType.values['Связанный справочник']);
            const icon = (linkedDict && linkedDict.icon) ? linkedDict.icon : '📦';
            return `<div class="scanner-result"><div class="scanner-result-icon">${icon}</div><div class="scanner-result-info"><div class="scanner-result-type">${objType.values['Наименование']}</div><div class="scanner-result-name">${name}</div><div class="scanner-result-meta">${code}</div></div><button type="button" class="back-btn" onclick="window.app.clearScannerSource()">✕ Изменить</button></div>`;
        }
        let html = `<div class="scanner-row"><input type="text" id="scanner_source" placeholder="Отсканируйте ШК" ${st.sourceError ? 'style="border-color:#ef4444"' : ''}><button type="button" class="action-btn" onclick="window.app._pickerField=window.app._currentSourceField; window.app.openPicker('source')">Выбрать</button></div>`;
        if (st.sourceError) html += `<div class="scanner-error">⚠️ ${st.sourceError}</div>`;
        return html;
    }
    renderScannerItems(field, st) {
        let controls = `<div class="work-area-controls"><input type="text" id="scanner_item" placeholder="Отсканируйте груз(ы)" ${!st.source ? 'disabled' : ''} ${st.itemError ? 'style="border-color:#ef4444"' : ''}><button type="button" class="action-btn" ${!st.source ? 'disabled' : ''} onclick="window.app._pickerField=window.app._currentItemsField; window.app.openPicker('item')">Добавить</button></div>`;
        if (st.itemError) controls += `<div style="padding: 0 20px 12px;"><div class="scanner-error">⚠️ ${st.itemError}</div></div>`;
        if (!st.source) controls += `<div style="padding: 0 20px 12px;"><div class="scanner-error">⚠️ Сначала укажите источник</div></div>`;
        let itemsHtml = '';
        if (st.items.length === 0) itemsHtml = `<div class="work-area-empty">📭 Пока пусто</div>`;
        else {
            itemsHtml = `<table class="work-area-table"><thead><tr><th>Наименование</th><th>Владелец</th><th></th></tr></thead><tbody>`;
            st.items.forEach((i, idx) => {
                const owner = this.getOwnerName(i.item, i.dict);
                itemsHtml += `<tr>
                    <td>${this.getItemLabel(i.item, i.dict)}</td>
                    <td>${owner ? `<span class="owner-badge">${owner}</span>` : '<span style="color:#94a3b8;">—</span>'}</td>
                    <td style="text-align:right;width:40px;"><button type="button" class="remove-row" onclick="window.app.removeItem(${idx})">✕</button></td>
                </tr>`;
            });
            itemsHtml += '</tbody></table>';
        }
        return `<div class="work-area">${controls}${itemsHtml}</div>`;
    }
    getOwnerName(item, dict) { const clientField = dict.fields.find(f => f.name === 'Клиент'); if (!clientField) return ''; return this.getDictFieldValue(item, clientField); }
    getOfficeName(item, dict) { const officeField = dict.fields.find(f => f.name === 'Офис'); if (!officeField) return ''; return this.getDictFieldValue(item, officeField); }
    handleScannerSourceEnter(event) { if (event.key !== 'Enter') return; event.preventDefault(); const input = document.getElementById('scanner_source'); const result = this.parseCode(input.value, this._currentSourceField); if (result.error) { this.setScannerState({ sourceError: result.error, source: null }); this.render(); return; } this.setScannerState({ source: { ...result, rawCode: input.value.trim() }, sourceError: null }); this.render(); setTimeout(() => { const ii = document.getElementById('scanner_item'); if (ii && !ii.disabled) ii.focus(); }, 50); }
    handleScannerItemEnter(event) { if (event.key !== 'Enter') return; event.preventDefault(); const input = document.getElementById('scanner_item'); const result = this.parseCode(input.value, this._currentItemsField); if (result.error) { this.setScannerState({ itemError: result.error }); this.render(); return; } this.pushItem(result); }
    openPicker(target) {
        const field = this._pickerField;
        if (!field) { this.notify('Поле не определено', true); return; }
        const allowedTypes = field.allowedObjectTypes || [];
        const dictEntries = this.getDictIdsFromAllowedTypes(allowedTypes);
        if (dictEntries.length === 0) {
            this.notify('Нет доступных справочников для этого поля', true);
            return;
        }
        const title = target === 'source' ? `Выберите источник` : `Выберите элемент`;
        this._pickerTarget = target;
        this._pickerTabs = dictEntries;
        this._pickerActiveTab = 0;
        const renderTabs = () => {
            if (dictEntries.length === 1) return '';
            return `<div class="sub-tabs" style="margin-bottom:12px;">${dictEntries.map((t, i) =>
                `<button class="sub-tab ${i===this._pickerActiveTab?'active':''}" onclick="window.app._pickerActiveTab=${i}; window.app._renderPickerList()">${(t.dict&&t.dict.icon)?t.dict.icon:'📦'} ${t.objType.values['Наименование']}</button>`
            ).join('')}</div>`;
        };
        this._renderPickerList = () => {
            const entry = dictEntries[this._pickerActiveTab];
            if (!entry) return;
            const dict = entry.dict;
            const renderList = (filter = '') => {
                const filtered = dict.items.filter(item => { if (!filter) return true; const search = filter.toLowerCase(); return Object.values(item.values).some(v => String(v).toLowerCase().includes(search)); });
                if (filtered.length === 0) return `<div class="picker-empty">${filter ? 'Ничего не найдено' : 'Справочник пуст.'}</div>`;
                return `<div class="picker-list">${filtered.map(item => { const name = this.getItemLabel(item, dict); const code = item.values[dict.fields[0].name]; const extras = dict.fields.slice(1).filter(f => f.type !== 'dictionary').map(f => `${f.name}: ${item.values[f.name]}`).filter(v => v && !v.endsWith(': ')); const clientField = dict.fields.find(f => f.name === 'Клиент'); if (clientField) { const cn = this.getDictFieldValue(item, clientField); if (cn) extras.push(`Клиент: ${cn}`); } const officeField = dict.fields.find(f => f.name === 'Офис'); if (officeField) { const on = this.getDictFieldValue(item, officeField); if (on) extras.push(`Офис: ${on}`); } return `<div class="picker-item" onclick="window.app.pickItem('${dict.id}', '${item.id}', '${target}')"><div class="picker-item-name">${name}</div><div class="picker-item-meta">Код: ${code}${extras.length ? ' · ' + extras.join(' · ') : ''}</div></div>`; }).join('')}</div>`;
            };
            this._pickerRender = renderList;
            const listEl = document.getElementById('picker_list');
            if (listEl) listEl.innerHTML = renderList('');
            const searchEl = document.getElementById('picker_search');
            if (searchEl) { searchEl.value = ''; searchEl.placeholder = `Поиск в "${dict.name}"...`; }
        };
        this.showModal(title, `<div class="picker-search"><input type="text" id="picker_search" placeholder="Поиск..." oninput="if(window.app._pickerRender) window.app._pickerRender(this.value)"></div>${renderTabs()}<div id="picker_list"></div>`, null, () => { this._renderPickerList(); setTimeout(() => document.getElementById('picker_search')?.focus(), 100); }, true);
    }
    filterPicker(value) { const listEl = document.getElementById('picker_list'); if (listEl && this._pickerRender) listEl.innerHTML = this._pickerRender(value); }
    pickItem(dictId, itemId, target) { const dict = this.getDictionary(dictId); const item = dict.items.find(i => i.id === itemId); const objType = this.getObjTypeByDictId(dictId); if (!item || !objType) return; const result = { objType, dict, item, code: item.values[dict.fields[0].name] }; this.closeModal(); if (target === 'source') { this.setScannerState({ source: result, sourceError: null }); this.render(); } else { this.pushItem(result); } }
    pushItem(result) {
        const st = this.getScannerState();
        const isDup = st.items.some(i => i.dict.id === result.dict.id && i.item.id === result.item.id);
        if (isDup) { this.setScannerState({ itemError: `Объект "${this.getItemLabel(result.item, result.dict)}" уже добавлен` }); this.render(); return; }
        const stock = this.calculateStock(); const onStock = stock.find(s => s.code === result.code && s.qty > 0);
        if (onStock) { this.setScannerState({ itemError: `⚠️ Груз уже на складе (остаток: ${onStock.qty})` }); this.render(); return; }
        const newItems = [...st.items, result]; this.setScannerState({ items: newItems, itemError: null }); this.render();
        setTimeout(() => { const ii = document.getElementById('scanner_item'); if (ii) { ii.value = ''; ii.focus(); } }, 50);
    }
    clearScannerSource() { this.setScannerState({ source: null, sourceError: null, items: [], itemError: null }); this.render(); }
    removeItem(idx) { const st = this.getScannerState(); const newItems = [...st.items]; newItems.splice(idx, 1); this.setScannerState({ items: newItems }); this.render(); }
    finishOperation() {
        const tab = this.getActiveTab();
        if (!tab) return;
        const op = this.getOperation(tab.blockId, tab.opId);
        if (!op) return;
        const docTypeInfo = this.getDocTypeByOp(op);
        const prefix = docTypeInfo.prefix;
        const typeName = docTypeInfo.name;
        const hasScannerFields = op.fields.some(f => f.type === 'scanner' || f.type === 'scannerItems');
        let sourceData = null;
        let itemsData = [];
        if (hasScannerFields) {
            const st = this.getScannerState();
            if (st.items.length === 0 || !st.source) {
                this.notify('⚠️ Укажите источник и добавьте грузы', true);
                return;
            }
            sourceData = {
                type: st.source.objType.values['Наименование'],
                code: st.source.item.values[st.source.dict.fields[0].name],
                name: this.getItemLabel(st.source.item, st.source.dict)
            };
            itemsData = st.items.map(i => ({
                type: i.objType.values['Наименование'],
                code: i.item.values[i.dict.fields[0].name],
                name: this.getItemLabel(i.item, i.dict),
                owner: this.getOwnerName(i.item, i.dict)
            }));
        } else {
            const form = document.querySelector('form');
            if (!form) { this.notify('⚠️ Форма не найдена', true); return; }
            const inputs = form.querySelectorAll('input, select, textarea');
            let hasEmptyRequired = false;
            const formData = {};
            op.fields.forEach((field, idx) => {
                const input = inputs[idx];
                if (!input) return;
                const value = input.value.trim();
                formData[field.name] = value;
                if (field.required && !value) {
                    hasEmptyRequired = true;
                    input.style.borderColor = '#ef4444';
                } else {
                    input.style.borderColor = '';
                }
            });
            if (hasEmptyRequired) {
                this.notify('⚠️ Заполните все обязательные поля', true);
                return;
            }
            const articleField = op.fields.find(f => f.name.toLowerCase().includes('артикул') || f.name.toLowerCase().includes('номер заказа'));
            const qtyField = op.fields.find(f => f.name.toLowerCase().includes('количеств'));
            const recipientField = op.fields.find(f => f.name.toLowerCase().includes('получатель'));
            const addressField = op.fields.find(f => f.name.toLowerCase().includes('адрес'));
            const tkField = op.fields.find(f => f.name.toLowerCase().includes('транспортн') || f.name.toLowerCase().includes('тк'));
            const fromField = op.fields.find(f => f.name.toLowerCase().includes('откуда'));
            const toField = op.fields.find(f => f.name.toLowerCase().includes('куда'));
            if (articleField && formData[articleField.name]) {
                const qty = qtyField ? (formData[qtyField.name] || '1') : '1';
                const owner = recipientField ? formData[recipientField.name] : (fromField ? formData[fromField.name] : '—');
                itemsData = [{
                    type: 'Товар',
                    code: formData[articleField.name],
                    name: `${formData[articleField.name]}${qty !== '1' ? ' × ' + qty : ''}`,
                    owner: owner,
                    quantity: qty,
                    recipient: recipientField ? formData[recipientField.name] : '',
                    address: addressField ? formData[addressField.name] : '',
                    tk: tkField ? formData[tkField.name] : '',
                    from: fromField ? formData[fromField.name] : '',
                    to: toField ? formData[toField.name] : ''
                }];
            }
            sourceData = { type: 'Операция', code: op.id, name: op.name };
        }
        const warehouse = this.getUserWarehouse();
        const warehouseName = warehouse ? this.getItemLabel(warehouse, this.getDictionary('warehouses')) : 'Неизвестный склад';
        const number = this.generateDocNumber(prefix);
        const doc = {
            id: this.generateId(), number, type: prefix, typeName: typeName, date: new Date().toISOString(),
            blockId: tab.blockId, blockName: tab.blockName, operationId: op.id, operationName: op.name,
            createdBy: this.currentUser.id, createdByName: this.currentUser.name,
            warehouseId: this.currentUser.warehouseId, warehouseName: warehouseName,
            source: sourceData, items: itemsData, itemCount: itemsData.length
        };
        this.data.documents.push(doc);
        const idx = this.data.tabs.findIndex(t => t.id === tab.id);
        this.data.tabs.splice(idx, 1);
        const newActive = this.data.tabs[idx] || this.data.tabs[idx - 1] || null;
        this.data.activeTabId = newActive?.id || null;
        if (newActive) { this.currentBlock = newActive.blockId; this.currentOperation = newActive.opId; } else { this.currentView = 'operations'; }
        this.saveData();
        this.notify(`✅ Документ ${number} (${typeName}) создан`);
        this.render();
    }
    renderSettings(content) {
        let panelHtml = '';
        if (this.settingsTab === 'blocks') panelHtml = this.renderBlocksSettings();
        else if (this.settingsTab === 'operations') panelHtml = this.renderOperationsSettings();
        else if (this.settingsTab === 'fields') panelHtml = this.renderFieldsSettings();
        else if (this.settingsTab === 'users') panelHtml = this.renderUsersSettings();
        else if (this.settingsTab === 'backup') panelHtml = this.renderBackupSettings();
        content.innerHTML = `<div class="settings-container"><h1 class="page-title">Настройки</h1><p class="page-subtitle">Управление структурой склада</p><div class="tabs-nav">
            <button class="tab ${this.settingsTab === 'blocks' ? 'active' : ''}" onclick="window.app.switchSettingsTab('blocks')">Блоки</button>
            <button class="tab ${this.settingsTab === 'operations' ? 'active' : ''}" onclick="window.app.switchSettingsTab('operations')">Операции</button>
            <button class="tab ${this.settingsTab === 'fields' ? 'active' : ''}" onclick="window.app.switchSettingsTab('fields')">Формы</button>
            ${this.isAdmin() ? `<button class="tab ${this.settingsTab === 'users' ? 'active' : ''}" onclick="window.app.switchSettingsTab('users')">👥 Пользователи</button>` : ''}
        </div>${panelHtml}</div>`;
    }
    renderBlocksSettings() { const itemsHtml = this.data.blocks.map(b => `<div class="settings-item" onclick="window.app.editBlock('${b.id}')"><div class="settings-item-info"><div class="settings-item-name">${b.name}</div><div class="settings-item-meta">${b.operations.length} операций</div></div><div class="settings-item-actions" onclick="event.stopPropagation()"><button class="icon-btn" onclick="window.app.editBlock('${b.id}')">✏️</button><button class="icon-btn danger" onclick="window.app.deleteBlock('${b.id}')">🗑️</button></div></div>`).join(''); return `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">Блоки склада</div><button class="add-btn" onclick="window.app.addBlock()">+ Добавить блок</button></div>${itemsHtml}</div>`; }
    renderOperationsSettings() { if (!this.editingBlock) { const blocksHtml = this.data.blocks.map(b => `<div class="settings-item" onclick="window.app.editingBlock='${b.id}'; window.app.render()"><div class="settings-item-info"><div class="settings-item-name">${b.name}</div><div class="settings-item-meta">${b.operations.length} операций</div></div></div>`).join(''); return `<div class="settings-section"><div class="settings-section-title">Выберите блок</div><div style="margin-top: 16px;">${blocksHtml}</div></div>`; } const block = this.getBlock(this.editingBlock); const opsHtml = block.operations.map(op => { const dt = this.getDocTypeByOp(op); return `<div class="settings-item" onclick="window.app.editOperation('${block.id}', '${op.id}')"><div class="settings-item-info"><div class="settings-item-name">${op.icon || '📋'} ${op.name}</div><div class="settings-item-meta">${op.fields.length} полей · ${dt.name} (${dt.prefix})</div></div><div class="settings-item-actions" onclick="event.stopPropagation()"><button class="icon-btn" onclick="window.app.editOperation('${block.id}', '${op.id}')">✏️</button><button class="icon-btn danger" onclick="window.app.deleteOperation('${block.id}', '${op.id}')">🗑️</button></div></div>`; }).join(''); return `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">Операции: ${block.name}</div><button class="add-btn" onclick="window.app.addOperation('${block.id}')">+ Добавить операцию</button></div>${opsHtml || '<p style="color:#94a3b8;text-align:center;padding:24px;">Нет операций</p>'}<button class="back-btn" style="margin-top:16px;" onclick="window.app.editingBlock=null; window.app.render()">← К блокам</button></div>`; }
    renderFieldsSettings() { if (!this.editingBlock || !this.editingOperation) { if (!this.editingBlock) { const blocksHtml = this.data.blocks.map(b => `<div class="settings-item" onclick="window.app.editingBlock='${b.id}'; window.app.render()"><div class="settings-item-info"><div class="settings-item-name">${b.name}</div></div></div>`).join(''); return `<div class="settings-section"><div class="settings-section-title">Выберите блок</div><div style="margin-top:16px;">${blocksHtml}</div></div>`; } const block = this.getBlock(this.editingBlock); const opsHtml = block.operations.map(op => `<div class="settings-item" onclick="window.app.editingOperation='${op.id}'; window.app.render()"><div class="settings-item-info"><div class="settings-item-name">${op.icon || '📋'} ${op.name}</div></div></div>`).join(''); return `<div class="settings-section"><div class="settings-section-title">Операция: ${block.name}</div><div style="margin-top:16px;">${opsHtml}</div><button class="back-btn" style="margin-top:16px;" onclick="window.app.editingBlock=null; window.app.render()">← К блокам</button></div>`; } const op = this.getOperation(this.editingBlock, this.editingOperation); const fieldsHtml = op.fields.map((f, idx) => { const modeLabels = { scan: '📷 Скан', select: '🔗 Справочник', manual: '✏️ Ввод' }; const modeStr = (f.modes || []).map(m => modeLabels[m]).join(' + ') || '✏️ Ввод'; const allowedTypes = f.allowedObjectTypes || []; const typesStr = allowedTypes.length > 0 ? allowedTypes.map(code => { const ot = this.getObjTypeByCode(code); return ot ? `${ot.values['Префикс']} ${ot.values['Наименование']}` : code; }).join(', ') : '—'; return `<div class="settings-item"><div class="settings-item-info"><div class="settings-item-name">${f.name} <span class="field-type-badge">${f.type}</span></div><div class="settings-item-meta">${modeStr} · ${f.required ? 'Обязательное' : 'Необязательное'}${f.type === 'scanner' || f.type === 'scannerItems' ? ` · Разрешено: ${typesStr}` : ''}</div></div><div class="settings-item-actions"><button class="icon-btn" onclick="window.app.editField('${this.editingBlock}', '${this.editingOperation}', ${idx})">✏️</button><button class="icon-btn danger" onclick="window.app.deleteField('${this.editingBlock}', '${this.editingOperation}', ${idx})">🗑️</button></div></div>`; }).join(''); return `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">Поля: ${op.name}</div><button class="add-btn" onclick="window.app.addField('${this.editingBlock}', '${this.editingOperation}')">+ Добавить поле</button></div>${fieldsHtml || '<p style="color:#94a3b8;text-align:center;padding:24px;">Нет полей</p>'}<button class="back-btn" style="margin-top:16px;" onclick="window.app.editingOperation=null; window.app.render()">← К операциям</button></div>`; }
    renderUsersSettings() {
        if (!this.isAdmin()) return `<div class="settings-section"><p>Доступ запрещён.</p></div>`;
        if (!this.editingUser) {
            const itemsHtml = this.data.users.map(u => { const isAdmin = u.role === 'admin'; return `<div class="settings-item" onclick="window.app.editingUser='${u.id}'; window.app.render()"><div class="settings-item-info"><div class="settings-item-name">${u.name} ${isAdmin ? '<span class="admin-badge">АДМИН</span>' : ''}</div><div class="settings-item-meta">Логин: ${u.login}</div></div><div class="settings-item-actions" onclick="event.stopPropagation()">${!isAdmin ? `<button class="icon-btn" onclick="window.app.editingUser='${u.id}'; window.app.render()">✏️</button><button class="icon-btn danger" onclick="window.app.deleteUser('${u.id}')">🗑️</button>` : ''}</div></div>`; }).join('');
            return `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">Пользователи системы</div><button class="add-btn" onclick="window.app.addUser()">+ Добавить пользователя</button></div>${itemsHtml}</div>`;
        }
        const user = this.data.users.find(u => u.id === this.editingUser); if (!user) return '';
        const isAdmin = user.role === 'admin';
        const warehouses = this.getDictionary('warehouses');
        const warehouseOptions = warehouses ? warehouses.items.map(w => `<option value="${w.id}" ${user.warehouseId === w.id ? 'selected' : ''}>${this.getItemLabel(w, warehouses)}</option>`).join('') : '';
        const permsHtml = Object.keys(PERMISSION_LABELS).map(key => `<div class="perm-item"><label>${PERMISSION_LABELS[key]}</label><input type="checkbox" ${user.permissions[key] ? 'checked' : ''} onchange="window.app.toggleUserPerm('${user.id}', '${key}', this.checked)" ${isAdmin ? 'disabled' : ''}></div>`).join('');
        return `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">${isAdmin ? '👑 ' : ''}Пользователь: ${user.name}</div><button class="back-btn" onclick="window.app.editingUser=null; window.app.render()">← К списку</button></div>
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px;">
            <div class="form-group"><label>Логин</label><input type="text" value="${user.login}" disabled></div>
            <div class="form-group"><label>Имя</label><input type="text" id="userName" value="${user.name}"></div>
            <div class="form-group"><label>Новый пароль (пусто = не менять)</label><input type="password" id="userPassword" placeholder="Новый пароль"></div>
            <div class="form-group"><label>Роль</label><select id="userRole"><option value="user" ${user.role==='user'?'selected':''}>Пользователь</option><option value="admin" ${user.role==='admin'?'selected':''}>Администратор</option></select></div>
            <div class="form-group" style="grid-column: span 2;"><label>Склад</label><select id="userWarehouse"><option value="">Не назначен</option>${warehouseOptions}</select></div>
        </div>
        <div class="modal-section"><div class="modal-section-title">Права доступа</div>${isAdmin ? '<p style="color:#94a3b8;font-size:13px;">Администратор имеет все права автоматически.</p>' : `<div class="permissions-grid">${permsHtml}</div>`}</div>
        <div style="display:flex; gap:12px; justify-content:flex-end; margin-top:16px;"><button class="cancel-btn" onclick="window.app.editingUser=null; window.app.render()">Отмена</button><button class="submit-btn" onclick="window.app.saveUser('${user.id}')">Сохранить</button></div>
        </div>`;
    }
    renderBackupSettings() {
        return `<div class="settings-section">
            <div class="settings-section-title">💾 Резервная копия базы</div>
            <p style="color: #64748b; margin: 12px 0 20px; font-size: 14px;">Сохраните всю базу в файл. После замены Index.html — загрузите файл обратно.</p>
            <div style="display: flex; gap: 12px; flex-wrap: wrap;">
                <button class="submit-btn" onclick="window.app.exportFullBackup()">📤 Экспортировать базу</button>
                <label class="submit-btn" style="cursor: pointer; display: inline-block;">📥 Импортировать базу<input type="file" accept=".json" onchange="window.app.importFullBackup(event)" style="display: none;"></label>
                <button class="cancel-btn" onclick="window.app.resetToDefault()">🗑️ Сброс к заводским</button>
            </div>
        </div>`;
    }
    exportFullBackup() {
        const backup = { version: 'v7', exportDate: new Date().toISOString(), data: JSON.parse(JSON.stringify(this.data)) };
        const json = JSON.stringify(backup, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `sklad_backup_${new Date().toISOString().split('T')[0]}.json`;
        a.click();
        URL.revokeObjectURL(url);
        this.notify('📤 База экспортирована');
    }
    importFullBackup(event) {
        const file = event.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const backup = JSON.parse(e.target.result);
                if (!backup.data) throw new Error('Неверный формат файла');
                if (!confirm('⚠️ Это заменит ВСЕ текущие данные. Продолжить?')) return;
                this.data = backup.data;
                this.saveData();
                this.notify('📥 База импортирована. Перезагрузка...');
                setTimeout(() => location.reload(), 1000);
            } catch(err) {
                this.notify('❌ Ошибка импорта: ' + err.message, true);
            }
        };
        reader.readAsText(file);
        event.target.value = '';
    }
    resetToDefault() {
        if (!confirm('⚠️ Удалить ВСЕ данные и вернуть заводские настройки?')) return;
        if (!confirm('Точно? Это действие нельзя отменить.')) return;
        Storage.resetAll();
        location.reload();
    }
    toggleUserPerm(userId, perm, value) { const user = this.data.users.find(u => u.id === userId); if (user) { user.permissions[perm] = value; this.scheduleSave(); } }
    async addUser() {
        const login = prompt('Логин:'); if (!login) return;
        if (this.data.users.find(u => u.login === login)) { this.notify('Логин занят', true); return; }
        const password = prompt('Пароль (мин. 4 символа):'); if (!password || password.length < 4) { this.notify('Пароль короткий', true); return; }
        const name = prompt('Имя:') || login;
        this.data.users.push({ id: this.generateId(), login, passwordHash: await hashPassword(password), name, role: 'user', permissions: { ...DEFAULT_USER_PERMISSIONS }, warehouseId: null });
        this.saveData(); this.render(); this.notify('✅ Пользователь создан');
    }
    async saveUser(userId) {
        const user = this.data.users.find(u => u.id === userId); if (!user) return;
        const name = document.getElementById('userName').value.trim(); if (!name) { this.notify('Имя обязательно', true); return; }
        user.name = name; user.role = document.getElementById('userRole').value;
        user.warehouseId = document.getElementById('userWarehouse').value || null;
        const newPass = document.getElementById('userPassword').value;
        if (newPass) { if (newPass.length < 4) { this.notify('Пароль короткий', true); return; } user.passwordHash = await hashPassword(newPass); }
        if (user.role === 'admin') user.permissions = { all: true };
        this.saveData(); this.render(); this.notify('✅ Обновлён');
    }
    deleteUser(userId) { const user = this.data.users.find(u => u.id === userId); if (!user || user.role === 'admin') return; if (!confirm(`Удалить "${user.name}"?`)) return; this.data.users = this.data.users.filter(u => u.id !== userId); this.editingUser = null; this.saveData(); this.render(); this.notify('🗑️ Удалён'); }
    addBlock() { this.showModal('Новый блок', `<div class="form-group"><label>Название</label><input type="text" id="blockName"></div>`, () => { const n = document.getElementById('blockName').value.trim(); if(!n) return false; this.data.blocks.push({id:this.generateId(), name:n, operations:[]}); this.saveData(); this.render(); this.notify('✅ Добавлен'); return true; }); }
    editBlock(id) { const b = this.getBlock(id); this.showModal('Редактировать', `<div class="form-group"><label>Название</label><input type="text" id="blockName" value="${b.name}"></div>`, () => { const n = document.getElementById('blockName').value.trim(); if(!n) return false; b.name = n; this.saveData(); this.render(); this.notify('✅ Обновлено'); return true; }); }
    deleteBlock(id) { if(!confirm('Удалить?')) return; this.data.blocks = this.data.blocks.filter(b=>b.id!==id); if(this.currentBlock===id) this.currentBlock = this.data.blocks[0]?.id; this.saveData(); this.render(); this.notify('🗑️ Удалён'); }
    addOperation(bid) {
        const docTypesDict = this.getDictionary('docTypes');
        const docTypeOptions = docTypesDict ? docTypesDict.items.map(dt => `<option value="${dt.id}">${dt.values['Наименование']} (${dt.values['Префикс']})</option>`).join('') : '';
        this.showModal('Новая операция', `<div class="form-group"><label>Название</label><input type="text" id="opName"></div><div class="form-group"><label>Иконка</label><input type="text" id="opIcon" maxlength="2"></div><div class="form-group"><label>Справка</label><textarea id="opHelp" rows="4"></textarea></div><div class="form-group"><label>Тип документа</label><select id="opDocTypeId">${docTypeOptions}</select></div>`, () => { const n = document.getElementById('opName').value.trim(); if(!n) return false; this.getBlock(bid).operations.push({id:this.generateId(), name:n, icon:document.getElementById('opIcon').value.trim()||'📋', help:document.getElementById('opHelp').value, docTypeId: document.getElementById('opDocTypeId').value, fields:[]}); this.saveData(); this.render(); this.notify('✅ Добавлено'); return true; });
    }
    editOperation(bid, oid) {
        const op = this.getOperation(bid, oid);
        const docTypesDict = this.getDictionary('docTypes');
        const docTypeOptions = docTypesDict ? docTypesDict.items.map(dt => `<option value="${dt.id}" ${op.docTypeId === dt.id ? 'selected' : ''}>${dt.values['Наименование']} (${dt.values['Префикс']})</option>`).join('') : '';
        this.showModal('Редактировать', `<div class="form-group"><label>Название</label><input type="text" id="opName" value="${op.name}"></div><div class="form-group"><label>Иконка</label><input type="text" id="opIcon" value="${op.icon||''}" maxlength="2"></div><div class="form-group"><label>Справка</label><textarea id="opHelp" rows="4">${op.help||''}</textarea></div><div class="form-group"><label>Тип документа</label><select id="opDocTypeId">${docTypeOptions}</select></div>`, () => { op.name = document.getElementById('opName').value.trim(); op.icon = document.getElementById('opIcon').value.trim()||'📋'; op.help = document.getElementById('opHelp').value; op.docTypeId = document.getElementById('opDocTypeId').value; this.saveData(); this.render(); this.notify('✅ Обновлено'); return true; });
    }
    deleteOperation(bid, oid) { if(!confirm('Удалить?')) return; this.getBlock(bid).operations = this.getBlock(bid).operations.filter(o=>o.id!==oid); this.saveData(); this.render(); this.notify('🗑️ Удалено'); }
    buildFieldModal(field) {
        const m = field.modes || ['manual'];
        const objectsDict = this.getDictionary('objects');
        const allowedTypes = field.allowedObjectTypes || [];
        const currentDictId = field.dictionaryId || '';
        let objectTypesCheckboxes = '';
        if (objectsDict) {
            objectTypesCheckboxes = objectsDict.items.map(obj => {
                const checked = allowedTypes.includes(obj.values['Код']) ? 'checked' : '';
                return `<label style="display:flex; align-items:center; gap:8px; padding:6px 0; cursor:pointer;">
                    <input type="checkbox" name="allowedObjectType" value="${obj.values['Код']}" ${checked}>
                    <span>${obj.values['Префикс']} ${obj.values['Наименование']}</span>
                </label>`;
            }).join('');
        }
        const allDicts = this.data.dictionaries.filter(d => d.id !== 'objects');
        let dictionarySelect = `<select id="fieldDictionaryId" style="width:100%; padding:10px; border:1px solid #e2e8f0; border-radius:8px;">
            <option value="">Выберите справочник...</option>` +
            allDicts.map(d => `<option value="${d.id}" ${currentDictId === d.id ? 'selected' : ''}>${d.icon || '📋'} ${d.name}</option>`).join('') +
            `</select>`;
        const isScannerType = (field.type === 'scanner' || field.type === 'scannerItems');
        return `
        <div class="modal-section">
            <div class="modal-section-title">Основное</div>
            <div class="form-group"><label>Название</label><input type="text" id="fieldName" value="${field.name||''}"></div>
            <div class="form-group"><label>Назначение</label><select id="fieldType" style="width:100%; padding:10px; border:1px solid #e2e8f0; border-radius:8px;">
                <option value="text" ${field.type==='text'?'selected':''}>Текст</option>
                <option value="number" ${field.type==='number'?'selected':''}>Число</option>
                <option value="date" ${field.type==='date'?'selected':''}>Дата</option>
                <option value="textarea" ${field.type==='textarea'?'selected':''}>Большой текст</option>
                <option value="select" ${(field.type==='select') ? 'selected' : ''}>🔗 Выпадающий список (Справочник)</option>
                <option value="scanner" ${field.type==='scanner'?'selected':''}>📥 Источник (Скан/Выбор)</option>
                <option value="scannerItems" ${field.type==='scannerItems'?'selected':''}>📦 Рабочая область (Список)</option>
            </select></div>
        </div>
        <div class="modal-section">
            <div class="modal-section-title">Способы заполнения</div>
            <div class="modes-check">
                <label><input type="checkbox" id="mode_scan" ${m.includes('scan')?'checked':''}> 📷 Скан</label>
                <label><input type="checkbox" id="mode_select" ${m.includes('select')?'checked':''}> 🔗 Справочник (выбор из списка)</label>
            </div>
        </div>
        <div class="modal-section" id="dictionarySection" style="display:none;">
            <div class="modal-section-title">📚 Выберите справочник</div>
            <div class="form-group" style="margin-bottom:0;">${dictionarySelect}</div>
        </div>
        <div class="modal-section" id="allowedTypesSection" style="display:none;">
            <div class="modal-section-title">🎯 Разрешённые типы объектов</div>
            <div style="font-size:13px; color:#64748b; margin-bottom:12px;">Выберите хотя бы один тип. Только элементы этих справочников можно будет выбрать или отсканировать.</div>
            <div class="modes-check">${objectTypesCheckboxes}</div>
        </div>
        <div class="modal-section">
            <div class="modal-section-title">Валидация</div>
            <div class="modes-check">
                <label><input type="checkbox" id="fieldRequired" ${field.required?'checked':''}> Обязательное поле</label>
            </div>
        </div>
        `;
    }
    collectField(field) {
        const name = document.getElementById('fieldName').value.trim();
        if(!name) return false;
        const type = document.getElementById('fieldType').value;
        const modes = [];
        if (document.getElementById('mode_scan').checked) modes.push('scan');
        if (document.getElementById('mode_select').checked) modes.push('select');
        if (modes.length === 0) { this.notify('⚠️ Выберите хотя бы один способ заполнения', true); return false; }
        field.name = name;
        field.type = type;
        field.modes = modes;
        field.required = document.getElementById('fieldRequired').checked;
        const isScannerType = (type === 'scanner' || type === 'scannerItems');
        const useDictionary = (type === 'select' || modes.includes('select'));
        if (isScannerType || useDictionary) {
            const allowedTypes = [];
            document.querySelectorAll('[name="allowedObjectType"]:checked').forEach(cb => allowedTypes.push(cb.value));
            if (isScannerType && allowedTypes.length === 0) { this.notify('⚠️ Выберите хотя бы один тип объекта для сканера', true); return false; }
            if (allowedTypes.length > 0) field.allowedObjectTypes = allowedTypes; else delete field.allowedObjectTypes;
        } else { delete field.allowedObjectTypes; }
        if (useDictionary) {
            const dictIdSelect = document.getElementById('fieldDictionaryId');
            if (dictIdSelect && dictIdSelect.value) field.dictionaryId = dictIdSelect.value;
            else if (!field.allowedObjectTypes) { this.notify('⚠️ Выберите справочник или разрешённые типы объектов', true); return false; }
        } else { delete field.dictionaryId; }
        return true;
    }
    _setupFieldModalHandlers() {
        const typeSelect = document.getElementById('fieldType');
        const modeSelect = document.getElementById('mode_select');
        if (!typeSelect) return;
        const updateVisibility = () => {
            const t = typeSelect.value;
            const isSelectMode = modeSelect ? modeSelect.checked : false;
            const isScannerType = (t === 'scanner' || t === 'scannerItems');
            const dictSection = document.getElementById('dictionarySection');
            if (dictSection) dictSection.style.display = (t === 'select' || isSelectMode) ? 'block' : 'none';
            const allowedSection = document.getElementById('allowedTypesSection');
            if (allowedSection) allowedSection.style.display = (isScannerType || isSelectMode) ? 'block' : 'none';
        };
        typeSelect.onchange = updateVisibility;
        if (modeSelect) modeSelect.onchange = updateVisibility;
        updateVisibility();
    }
    addField(bid, oid) { this.showModal('Новое поле', this.buildFieldModal({}), () => { const field = {}; if (!this.collectField(field)) return false; this.getOperation(bid, oid).fields.push(field); this.saveData(); this.render(); this.notify('✅ Добавлено'); return true; }, () => { this._setupFieldModalHandlers(); }); }
    editField(bid, oid, idx) { const f = this.getOperation(bid, oid).fields[idx]; this.showModal('Редактировать', this.buildFieldModal(f), () => { if (!this.collectField(f)) return false; this.saveData(); this.render(); this.notify('✅ Обновлено'); return true; }, () => { this._setupFieldModalHandlers(); }); }
    deleteField(bid, oid, idx) { this.getOperation(bid, oid).fields.splice(idx, 1); this.saveData(); this.render(); this.notify('🗑️ Удалено'); }
    renderDocuments(content) {
        const docTypesDict = this.getDictionary('docTypes');
        const docTypes = docTypesDict ? docTypesDict.items : [];
        const counts = {};
        docTypes.forEach(dt => { counts[dt.values['Префикс']] = 0; });
        this.data.documents.forEach(d => { if (counts[d.type] !== undefined) counts[d.type]++; });
        let tableHtml = '';
        if (this.docsFilters.type) {
            const docs = this.getFilteredDocs();
            if (docs.length === 0) {
                tableHtml = `<div class="empty-state"><div class="empty-state-icon">📭</div><p>Документы не найдены</p></div>`;
            } else {
                const canDelete = this.hasPermission('documents_delete');
                tableHtml = `<table class="docs-table"><thead><tr><th>Номер</th><th>Тип</th><th>Дата</th><th>Склад</th><th>Операция</th><th>Источник</th><th>Автор</th><th>Поз.</th>${canDelete ? '<th>Действия</th>' : ''}</tr></thead><tbody>${docs.map(d => { const date = new Date(d.date).toLocaleString('ru-RU', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit' }); const dt = docTypes.find(x => x.values['Префикс'] === d.type); const typeName = dt ? dt.values['Наименование'] : (d.typeName || d.type); return `<tr><td><span class="doc-number">${d.number}</span></td><td><span class="doc-type-badge doc-type-${d.type}">${typeName}</span></td><td>${date}</td><td>${d.warehouseName || '—'}</td><td>${d.operationName}</td><td>${d.source?.name || '—'}</td><td>${d.createdByName || '—'}</td><td><strong>${d.itemCount}</strong></td>${canDelete ? `<td><div class="docs-actions"><button class="icon-btn" onclick="window.app.viewDoc('${d.id}')">👁️</button><button class="icon-btn danger" onclick="window.app.deleteDoc('${d.id}')">🗑️</button></div></td>` : ''}</tr>`; }).join('')}</tbody></table>`;
            }
        } else {
            tableHtml = `<div class="empty-state"><div class="empty-state-icon">📋</div><p>Выберите тип документа для просмотра</p></div>`;
        }
        let chipsHtml = `<div class="doc-type-chip ${!this.docsFilters.type ? 'active' : ''}" onclick="window.app.setDocFilter('type', '')">Все <span class="chip-count">${this.data.documents.length}</span></div>`;
        docTypes.forEach(dt => {
            const prefix = dt.values['Префикс'];
            const name = dt.values['Наименование'];
            chipsHtml += `<div class="doc-type-chip ${this.docsFilters.type === prefix ? 'active' : ''}" onclick="window.app.setDocFilter('type', '${prefix}')">${name} <span class="chip-count">${counts[prefix] || 0}</span></div>`;
        });
        content.innerHTML = `<div class="docs-container"><h1 class="page-title">Документы</h1><p class="page-subtitle">Журнал операций</p>
        <div class="doc-type-chips">${chipsHtml}</div>
        ${tableHtml}
        </div>`;
    }
    getFilteredDocs() {
        let docs = this.data.documents;
        if (this.docsFilters.type) docs = docs.filter(d => d.type === this.docsFilters.type);
        if (this.docsFilters.search) {
            const s = this.docsFilters.search.toLowerCase();
            docs = docs.filter(d => d.number.toLowerCase().includes(s) || (d.operationName||'').toLowerCase().includes(s) || (d.source?.name||'').toLowerCase().includes(s));
        }
        if (this.docsFilters.dateFrom) docs = docs.filter(d => d.date >= this.docsFilters.dateFrom);
        if (this.docsFilters.dateTo) docs = docs.filter(d => d.date <= this.docsFilters.dateTo + 'T23:59:59');
        return docs;
    }
    viewDoc(id) {
        const doc = this.data.documents.find(d => d.id === id);
        if (!doc) return;
        let itemsHtml = '';
        if (doc.items && doc.items.length > 0) {
            itemsHtml = `<div class="doc-view-section-title">Позиции (${doc.items.length})</div>
            <table class="doc-view-table"><thead><tr><th>Тип</th><th>Код</th><th>Наименование</th><th>Владелец</th></tr></thead>
            <tbody>${doc.items.map(i => `<tr><td>${i.type}</td><td><span class="code-badge">${i.code}</span></td><td>${i.name}</td><td>${i.owner || '—'}</td></tr>`).join('')}</tbody></table>`;
        }
        const content = `<div class="doc-view-header">
            <div class="doc-view-field"><label>Номер</label><div>${doc.number}</div></div>
            <div class="doc-view-field"><label>Тип</label><div>${doc.typeName}</div></div>
            <div class="doc-view-field"><label>Дата</label><div>${new Date(doc.date).toLocaleString('ru-RU')}</div></div>
            <div class="doc-view-field"><label>Склад</label><div>${doc.warehouseName || '—'}</div></div>
            <div class="doc-view-field"><label>Операция</label><div>${doc.operationName}</div></div>
            <div class="doc-view-field"><label>Источник</label><div>${doc.source?.name || '—'}</div></div>
            <div class="doc-view-field"><label>Автор</label><div>${doc.createdByName || '—'}</div></div>
            <div class="doc-view-field"><label>Позиций</label><div>${doc.itemCount}</div></div>
        </div>${itemsHtml}`;
        this.showModal(`📄 Документ ${doc.number}`, content, null, null, true);
    }
    deleteDoc(id) {
        if (!confirm('Удалить документ?')) return;
        this.data.documents = this.data.documents.filter(d => d.id !== id);
        this.saveData();
        this.render();
        this.notify('🗑️ Документ удалён');
    }
    renderDictionariesView(content) { content.innerHTML = `<div class="docs-container"><h1 class="page-title">Справочники</h1><p class="page-subtitle">Справочники системы</p>${this.renderDictionariesSettings()}</div>`; }
    renderDictionariesSettings() {
        if (!this.editingDictionary) {
            const canEdit = this.hasPermission('dictionaries_edit');
            const itemsHtml = this.data.dictionaries.map(d => `<div class="settings-item" onclick="window.app.editingDictionary='${d.id}'; window.app.dictSubTab='items'; window.app.render()"><div class="settings-item-info"><div class="settings-item-name">${d.icon || '📋'} ${d.name}</div><div class="settings-item-meta">${d.fields.length} полей · ${d.items.length} элементов</div></div><div class="settings-item-actions" onclick="event.stopPropagation()">${canEdit ? `<button class="icon-btn" onclick="window.app.editDictionary('${d.id}')">✏️</button><button class="icon-btn danger" onclick="window.app.deleteDictionary('${d.id}')">🗑️</button>` : ''}</div></div>`).join('');
            return `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">Справочники</div>${canEdit ? '<button class="add-btn" onclick="window.app.addDictionary()">+ Добавить</button>' : ''}</div>${itemsHtml}</div>`;
        }
        const dict = this.getDictionary(this.editingDictionary); const canEdit = this.hasPermission('dictionaries_edit'); let subContent = '';
        if (this.dictSubTab === 'fields') { const fieldsHtml = dict.fields.map((f, idx) => `<div class="settings-item"><div class="settings-item-info"><div class="settings-item-name">${f.name} ${f.required ? '<span style="color:#475569;">*</span>' : ''}</div><div class="settings-item-meta">Тип: ${f.type === 'dictionary' ? `🔗 ${this.getDictionaryName(f.refDictId)}` : f.type}</div></div><div class="settings-item-actions">${canEdit ? `<button class="icon-btn danger" onclick="window.app.deleteDictField('${dict.id}', ${idx})">🗑️</button>` : ''}</div></div>`).join(''); subContent = `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">Поля "${dict.name}"</div>${canEdit ? '<button class="add-btn" onclick="window.app.addDictField(\''+dict.id+'\')">+ Поле</button>' : ''}</div>${fieldsHtml}</div>`; }
        else {
            const itemsHtml = dict.items.map(item => { const label = this.getItemLabel(item, dict) || item.values[dict.fields[1]?.name] || '—'; const code = item.values[dict.fields[0]?.name] || ''; const isObjects = dict.id === 'objects'; const clientField = dict.fields.find(f => f.name === 'Клиент'); const clientName = clientField ? this.getDictFieldValue(item, clientField) : ''; const officeField = dict.fields.find(f => f.name === 'Офис'); const officeName = officeField ? this.getDictFieldValue(item, officeField) : ''; return `<div class="settings-item"><div class="settings-item-info"><div class="settings-item-name">${label} ${isObjects && item.values['Префикс'] ? `<span class="prefix-badge">${item.values['Префикс']}</span>` : ''}</div><div class="settings-item-meta">Код: <span class="code-badge">${code}</span>${isObjects ? ' <span class="integration-note">(интеграции)</span>' : ''}${clientName ? ` · <span class="owner-badge">${clientName}</span>` : ''}${officeName ? ` · <span class="owner-badge">${officeName}</span>` : ''}</div></div><div class="settings-item-actions">${canEdit ? `<button class="icon-btn" onclick="window.app.editDictItem('${dict.id}', '${item.id}')">✏️</button><button class="icon-btn danger" onclick="window.app.deleteDictItem('${dict.id}', '${item.id}')">🗑️</button>` : ''}</div></div>`; }).join('');
            subContent = `<div class="settings-section">
                <div class="settings-section-header"><div class="settings-section-title">${dict.icon || '📋'} Элементы: ${dict.name}</div></div>
                <div style="display:flex; flex-direction:column; gap: 12px;">
                    <div style="display:flex; gap:8px; flex-wrap: wrap;">
                        ${canEdit ? `<button class="add-btn" onclick="window.app.addDictItem('${dict.id}')">+ Элемент</button>` : ''}
                        ${canEdit ? `<button class="add-btn" onclick="window.app.openBulkUpload('${dict.id}')" style="background:#10b981;">📥 Загрузить списком (XLSX)</button>` : ''}
                    </div>
                    <div style="display:flex; flex-direction:column;">
                        ${itemsHtml || '<p style="color:#94a3b8;text-align:center;padding:24px;">Пусто</p>'}
                    </div>
                </div>
            </div>`;
        }
        return `<div class="settings-section"><div class="settings-section-header"><div class="settings-section-title">${dict.icon || '📋'} ${dict.name}</div><button class="back-btn" onclick="window.app.editingDictionary=null; window.app.render()">← Назад</button></div><div class="sub-tabs"><button class="sub-tab ${this.dictSubTab === 'items' ? 'active' : ''}" onclick="window.app.dictSubTab='items'; window.app.render()">Элементы (${dict.items.length})</button><button class="sub-tab ${this.dictSubTab === 'fields' ? 'active' : ''}" onclick="window.app.dictSubTab='fields'; window.app.render()">Поля (${dict.fields.length})</button></div>${subContent}</div>`;
    }
    addDictionary() { this.showModal('Новый справочник', `<div class="form-group"><label>Иконка (эмодзи)</label><input type="text" id="dictIcon" maxlength="2" placeholder="📋"></div><div class="form-group"><label>Название</label><input type="text" id="dictName"></div>`, () => { const n = document.getElementById('dictName').value.trim(); if(!n) return false; const icon = document.getElementById('dictIcon').value.trim() || '📋'; this.data.dictionaries.push({id:this.generateId(), name:n, icon:icon, fields:[{name:'Код', type:'text'}, {name:'Наименование', type:'text'}], items:[]}); this.saveData(); this.render(); this.notify('✅ Добавлен'); return true; }); }
    editDictionary(id) { const d = this.getDictionary(id); this.showModal('Редактировать', `<div class="form-group"><label>Иконка (эмодзи)</label><input type="text" id="dictIcon" maxlength="2" value="${d.icon || '📋'}"></div><div class="form-group"><label>Название</label><input type="text" id="dictName" value="${d.name}"></div>`, () => { const n = document.getElementById('dictName').value.trim(); if(!n) return false; d.icon = document.getElementById('dictIcon').value.trim() || '📋'; d.name = n; this.saveData(); this.render(); this.notify('✅ Обновлено'); return true; }); }
    deleteDictionary(id) { if(!confirm('Удалить?')) return; this.data.dictionaries = this.data.dictionaries.filter(d=>d.id!==id); this.saveData(); this.render(); this.notify('🗑️ Удалён'); }
    addDictField(did) { const dict = this.getDictionary(did); const otherDicts = this.data.dictionaries.filter(d => d.id !== did).map(d => `<option value="${d.id}">${d.name}</option>`).join(''); this.showModal('Новое поле', `<div class="form-group"><label>Название</label><input type="text" id="fName"></div><div class="form-group"><label>Тип</label><select id="fType" onchange="document.getElementById('refDictGroup').style.display = this.value==='dictionary'?'block':'none'; document.getElementById('fRequiredGroup').style.display = this.value==='dictionary'?'block':'none';"><option value="text">Текст</option><option value="number">Число</option><option value="date">Дата</option><option value="dictionary">🔗 Ссылка</option></select></div><div class="form-group" id="refDictGroup" style="display:none;"><label>Справочник</label><select id="fRefDict">${otherDicts}</select></div><div class="form-group" id="fRequiredGroup" style="display:none;"><label><input type="checkbox" id="fRequired"> Обязательное</label></div>`, () => { const n = document.getElementById('fName').value.trim(); if(!n) return false; const type = document.getElementById('fType').value; const field = { name: n, type }; if (type === 'dictionary') { field.refDictId = document.getElementById('fRefDict').value; field.required = document.getElementById('fRequired').checked; } this.getDictionary(did).fields.push(field); this.saveData(); this.render(); this.notify('✅ Добавлено'); return true; }); }
    deleteDictField(did, idx) { if(!confirm('Удалить?')) return; this.getDictionary(did).fields.splice(idx, 1); this.saveData(); this.render(); this.notify('🗑️ Удалено'); }
    addDictItem(did) {
        const dict = this.getDictionary(did);
        const codeField = dict.fields[0];
        const nextCode = this.getNextCode(dict, codeField.name);
        let fieldsHtml = dict.fields.map(f => {
            const cur = f.name === codeField.name ? nextCode : '';
            return this.buildDictFieldInput(f, dict, { values: { [f.name]: cur } });
        }).join('');
        this.showModal(`Новый элемент: ${dict.icon || ''} ${dict.name}`, fieldsHtml, () => {
            const values = {};
            for (let f of dict.fields) {
                const val = document.getElementById(`val_${f.name.replace(/\s/g,'_')}`).value.trim();
                if (!val && f.name === codeField.name) return false;
                if (!val && f.required) { this.notify(`"${f.name}" обязательно`, true); return false; }
                values[f.name] = val;
            }
            dict.items.push({id:this.generateId(), values});
            this.saveData(); this.render(); this.notify('✅ Добавлен'); return true;
        });
    }
    editDictItem(did, iid) { const dict = this.getDictionary(did); const item = dict.items.find(i=>i.id===iid); let fieldsHtml = dict.fields.map(f => this.buildDictFieldInput(f, dict, item)).join(''); this.showModal(`Редактировать: ${dict.name}`, fieldsHtml, () => { for (let f of dict.fields) { const val = document.getElementById(`val_${f.name.replace(/\s/g,'_')}`).value.trim(); if (!val && f.required) { this.notify(`"${f.name}" обязательно`, true); return false; } item.values[f.name] = val; } this.saveData(); this.render(); this.notify('✅ Обновлено'); return true; }); }
    buildDictFieldInput(f, dict, item) { const cur = item ? (item.values[f.name]||'') : ''; if (f.type === 'dictionary') { let opts; if (f.refDictId === 'self') opts = this.data.dictionaries.filter(d => d.id !== dict.id).map(d => `<option value="${d.id}" ${cur===d.id?'selected':''}>${d.name}</option>`).join(''); else { const refDict = this.getDictionary(f.refDictId); opts = refDict ? `<option value="">Выберите...</option>` + refDict.items.map(i => `<option value="${i.id}" ${cur===i.id?'selected':''}>${this.getItemLabel(i, refDict)}</option>`).join('') : `<option value="">—</option>`; } return `<div class="form-group"><label>${f.name}${f.required ? ' *' : ''}</label><select id="val_${f.name.replace(/\s/g,'_')}">${opts}</select></div>`; } const note = (dict.id === 'objects' && f.name === 'Код') ? '<div class="integration-note">Для интеграций</div>' : ''; return `<div class="form-group"><label>${f.name}${f.required ? ' *' : ''}</label><input type="${f.type}" id="val_${f.name.replace(/\s/g,'_')}" value="${cur}">${note}</div>`; }
    deleteDictItem(did, iid) { if(!confirm('Удалить?')) return; this.getDictionary(did).items = this.getDictionary(did).items.filter(i=>i.id!==iid); this.saveData(); this.render(); this.notify('🗑️ Удалён'); }
    openBulkUpload(dictId) {
        const dict = this.getDictionary(dictId);
        if (!dict) return;
        const nameField = dict.fields.find(f => f.name === 'Наименование' || f.name === 'Название');
        if (!nameField) { this.notify('В справочнике нет поля "Наименование"', true); return; }
        const content = `
        <div style="margin-bottom: 16px; padding: 12px; background: #f8fafc; border-radius: 8px; font-size: 13px; color: #64748b;">
            <strong>Формат файла:</strong> XLSX, первый столбец — наименование.<br>
            Код присвоится автоматически. Лимит: ${UPLOAD_LIMIT} строк.<br>
            Дубли будут пропущены с уведомлением.
        </div>
        <div class="upload-zone" id="uploadZone" onclick="document.getElementById('xlsxFileInput').click()">
            <div class="upload-zone-icon">📄</div>
            <div class="upload-zone-text">Нажмите или перетащите XLSX-файл</div>
            <div class="upload-zone-hint">Первый столбец — наименование элемента</div>
        </div>
        <input type="file" id="xlsxFileInput" accept=".xlsx,.xls" style="display:none" onchange="window.app.handleXlsxFile(event, '${dictId}')">
        <div id="uploadPreview"></div>
        <div id="uploadStats"></div>
        `;
        this.showModal(`📥 Загрузка в "${dict.icon || ''} ${dict.name}"`, content, null, null, true);
        setTimeout(() => {
            const zone = document.getElementById('uploadZone');
            if (!zone) return;
            zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('dragover'); });
            zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
            zone.addEventListener('drop', (e) => {
                e.preventDefault();
                zone.classList.remove('dragover');
                const file = e.dataTransfer.files[0];
                if (file) this.processXlsxFile(file, dictId);
            });
        }, 100);
    }
    handleXlsxFile(event, dictId) {
        const file = event.target.files[0];
        if (file) this.processXlsxFile(file, dictId);
    }
    processXlsxFile(file, dictId) {
        const dict = this.getDictionary(dictId);
        if (!dict) return;
        const nameField = dict.fields.find(f => f.name === 'Наименование' || f.name === 'Название');
        if (!nameField) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
                const json = XLSX.utils.sheet_to_json(firstSheet, { header: 1, defval: '' });
                const rows = json.slice(1);
                const names = rows.map(row => {
                    const val = row[0];
                    return val !== undefined && val !== null ? String(val).trim() : '';
                }).filter(n => n.length > 0);
                if (names.length === 0) {
                    document.getElementById('uploadPreview').innerHTML = `<div style="padding: 16px; background: #fef2f2; border-radius: 8px; color: #991b1b; margin-top: 16px;">⚠️ Файл пуст или не содержит данных в первом столбце</div>`;
                    return;
                }
                if (names.length > UPLOAD_LIMIT) {
                    document.getElementById('uploadPreview').innerHTML = `<div style="padding: 16px; background: #fef2f2; border-radius: 8px; color: #991b1b; margin-top: 16px;">⚠️ Превышен лимит ${UPLOAD_LIMIT} строк. Найдено: ${names.length}</div>`;
                    return;
                }
                const existingNames = new Set(dict.items.map(i => this.getItemLabel(i, dict).toLowerCase()));
                const seenInFile = new Set();
                const toAdd = [];
                const duplicates = [];
                names.forEach((name, idx) => {
                    const lower = name.toLowerCase();
                    if (seenInFile.has(lower)) {
                        duplicates.push({ name, reason: 'дубль в файле', row: idx + 2 });
                    } else if (existingNames.has(lower)) {
                        duplicates.push({ name, reason: 'уже есть в справочнике', row: idx + 2 });
                    } else {
                        toAdd.push(name);
                        seenInFile.add(lower);
                    }
                });
                let previewHtml = `<div class="upload-preview">`;
                toAdd.slice(0, 20).forEach((name, i) => {
                    previewHtml += `<div class="upload-preview-item"><span>${name}</span><span style="color:#94a3b8;">код будет присвоен автоматически</span></div>`;
                });
                if (toAdd.length > 20) previewHtml += `<div class="upload-preview-item" style="color:#94a3b8; font-style:italic;">... и ещё ${toAdd.length - 20}</div>`;
                if (duplicates.length > 0) {
                    duplicates.slice(0, 10).forEach(d => {
                        previewHtml += `<div class="upload-preview-item dup"><span>⚠️ ${d.name} <span style="font-size:11px;">(строка ${d.row}: ${d.reason})</span></span></div>`;
                    });
                    if (duplicates.length > 10) previewHtml += `<div class="upload-preview-item dup" style="font-style:italic;">... и ещё ${duplicates.length - 10} дублей</div>`;
                }
                previewHtml += `</div>`;
                document.getElementById('uploadPreview').innerHTML = previewHtml;
                let statsHtml = `
                <div class="upload-stats">
                    <div class="upload-stat success"><div class="upload-stat-value">${toAdd.length}</div><div class="upload-stat-label">Будет добавлено</div></div>
                    <div class="upload-stat warning"><div class="upload-stat-value">${duplicates.length}</div><div class="upload-stat-label">Пропущено (дубли)</div></div>
                    <div class="upload-stat"><div class="upload-stat-value">${names.length}</div><div class="upload-stat-label">Всего в файле</div></div>
                </div>
                `;
                if (toAdd.length > 0) {
                    statsHtml += `<div style="margin-top: 16px; display: flex; gap: 12px; justify-content: flex-end;">
                        <button class="cancel-btn" onclick="window.app.closeModal()">Отмена</button>
                        <button class="submit-btn" onclick="window.app.confirmBulkUpload('${dictId}', ${JSON.stringify(toAdd).replace(/"/g, '&quot;')})">✅ Загрузить ${toAdd.length} элементов</button>
                    </div>`;
                } else {
                    statsHtml += `<div style="margin-top: 16px; padding: 12px; background: #fef3c7; border-radius: 8px; color: #92400e; font-size: 14px;">Нет новых элементов для загрузки</div>
                    <div style="margin-top: 12px; display: flex; justify-content: flex-end;"><button class="cancel-btn" onclick="window.app.closeModal()">Закрыть</button></div>`;
                }
                document.getElementById('uploadStats').innerHTML = statsHtml;
            } catch(err) {
                document.getElementById('uploadPreview').innerHTML = `<div style="padding: 16px; background: #fef2f2; border-radius: 8px; color: #991b1b; margin-top: 16px;">❌ Ошибка чтения файла: ${err.message}</div>`;
            }
        };
        reader.readAsArrayBuffer(file);
    }
    confirmBulkUpload(dictId, namesJson) {
        const names = typeof namesJson === 'string' ? JSON.parse(namesJson) : namesJson;
        const dict = this.getDictionary(dictId);
        if (!dict) return;
        const nameField = dict.fields.find(f => f.name === 'Наименование' || f.name === 'Название');
        if (!nameField) return;
        const existingNames = new Set(dict.items.map(i => this.getItemLabel(i, dict).toLowerCase()));
        let added = 0;
        let skipped = 0;
        const skippedList = [];
        names.forEach(name => {
            const lower = name.toLowerCase();
            if (existingNames.has(lower)) {
                skipped++;
                skippedList.push(name);
                return;
            }
            const code = this.getNextCode(dict, 'Код');
            const values = { 'Код': code };
            values[nameField.name] = name;
            dict.items.push({ id: this.generateId(), values });
            existingNames.add(lower);
            added++;
        });
        this.saveData();
        this.closeModal();
        this.render();
        let msg = `✅ Загружено: ${added}`;
        if (skipped > 0) msg += ` · ⚠️ Пропущено дублей: ${skipped}`;
        this.notify(msg, skipped > 0 && added === 0);
        if (skipped > 0) {
            setTimeout(() => {
                const dupList = skippedList.slice(0, 20).map(n => `<div class="dup-item">${n}</div>`).join('');
                const moreText = skippedList.length > 20 ? `<div class="dup-item" style="font-style:italic;">... и ещё ${skippedList.length - 20}</div>` : '';
                this.showModal(`⚠️ Пропущено ${skipped} дублей`, `
                    <div style="font-size: 14px; color: #64748b; margin-bottom: 12px;">Эти наименования уже существуют в справочнике "${dict.name}":</div>
                    <div class="dup-list">${dupList}${moreText}</div>
                `, null, null, true);
            }, 500);
        }
    }
    renderRegisters(content) {
        const stock = this.calculateStock();
        const clients = [...new Set(stock.map(s => s.owner))].sort();
        const blocks = [...new Set(stock.map(s => s.blockName))].sort();
        const filtered = stock.filter(s => { if (this.stockFilters.client && s.owner !== this.stockFilters.client) return false; if (this.stockFilters.block && s.blockName !== this.stockFilters.block) return false; if (this.stockFilters.search && !s.name.toLowerCase().includes(this.stockFilters.search.toLowerCase()) && !s.code.toLowerCase().includes(this.stockFilters.search.toLowerCase())) return false; return true; }).sort((a,b) => a.name.localeCompare(b.name));
        content.innerHTML = `<div class="docs-container"><h1 class="page-title">Регистры</h1><p class="page-subtitle">Остатки грузов на складе</p>
        <div style="background:white;border-radius:12px;padding:20px;margin-bottom:16px;display:flex;gap:12px;flex-wrap:wrap;align-items:end;">
            <div class="form-group" style="margin-bottom:0;flex:1;min-width:150px;"><label style="font-size:12px;">Клиент</label><select onchange="window.app.setStockFilter('client', this.value)" style="width:100%;padding:8px 12px;font-size:14px;border:1px solid #e2e8f0;border-radius:8px;"><option value="">Все</option>${clients.map(c => `<option value="${c}" ${this.stockFilters.client===c?'selected':''}>${c}</option>`).join('')}</select></div>
            <div class="form-group" style="margin-bottom:0;flex:1;min-width:150px;"><label style="font-size:12px;">Блок</label><select onchange="window.app.setStockFilter('block', this.value)" style="width:100%;padding:8px 12px;font-size:14px;border:1px solid #e2e8f0;border-radius:8px;"><option value="">Все</option>${blocks.map(b => `<option value="${b}" ${this.stockFilters.block===b?'selected':''}>${b}</option>`).join('')}</select></div>
            <div class="form-group" style="margin-bottom:0;flex:1;min-width:150px;"><label style="font-size:12px;">Поиск</label><input type="text" placeholder="Код или название..." value="${this.stockFilters.search}" oninput="window.app.setStockFilter('search', this.value)" style="width:100%;padding:8px 12px;font-size:14px;border:1px solid #e2e8f0;border-radius:8px;"></div>
        </div>
        ${filtered.length === 0 ? `<div class="empty-state"><div class="empty-state-icon">📭</div><p>Нет остатков</p></div>` : `<table class="docs-table"><thead><tr><th>Код</th><th>Наименование</th><th>Владелец</th><th>Блок</th><th>Остаток</th></tr></thead><tbody>${filtered.map(s => `<tr><td><span class="code-badge">${s.code}</span></td><td>${s.name}</td><td><span class="owner-badge">${s.owner}</span></td><td>${s.blockName}</td><td class="${s.qty > 0 ? 'stock-positive' : s.qty < 0 ? 'stock-negative' : 'stock-zero'}">${s.qty > 0 ? '+' : ''}${s.qty}</td></tr>`).join('')}</tbody></table>`}
        <div style="margin-top: 16px; color: #64748b; font-size: 13px;">Позиций: <strong>${filtered.length}</strong> · Всего: <strong>${filtered.reduce((s,i) => s + i.qty, 0)}</strong></div></div>`;
    }
    setStockFilter(key, value) { this.stockFilters[key] = value; this.render(); }
    setDocFilter(key, value) { this.docsFilters[key] = value; this.render(); }
    showModal(title, contentHtml, onSave, onShow, readOnly = false) { const modal = document.getElementById('modal'); const modalContent = document.getElementById('modalContent'); const actionsHtml = readOnly ? `<div class="modal-actions"><button class="submit-btn" onclick="window.app.closeModal()">Закрыть</button></div>` : `<div class="modal-actions"><button class="cancel-btn" onclick="window.app.closeModal()">Отмена</button><button class="submit-btn" id="modalSaveBtn">Сохранить</button></div>`; modalContent.innerHTML = `<h3 class="modal-title">${title}</h3>${contentHtml}${actionsHtml}`; modalContent.classList.toggle('wide', title.startsWith('📄') || title.startsWith('🧪')); modal.classList.add('show'); if (!readOnly) document.getElementById('modalSaveBtn').onclick = () => { const r = onSave(); if (r !== false) this.closeModal(); }; if (onShow) onShow(); }
    closeModal() { document.getElementById('modal').classList.remove('show'); this._pickerRender = null; }
    notify(msg, isError = false) { const n = document.getElementById('notification'); n.textContent = msg; n.className = 'notification show' + (isError ? ' error' : ''); setTimeout(() => n.classList.remove('show'), 2500); }
}

const TestRunner = {
    active: false,
    results: [],
    currentSuite: '',
    async describe(name, fn) { this.currentSuite = name; await fn(); this.currentSuite = ''; },
    async it(name, fn) {
        try { await fn(); this.results.push({ suite: this.currentSuite, name, passed: true }); }
        catch(e) { this.results.push({ suite: this.currentSuite, name, passed: false, error: e.message }); }
    },
    assert(condition, message) { if (!condition) throw new Error(message || 'Assertion failed'); },
    assertEqual(actual, expected, message) { if (actual !== expected) throw new Error(message || `Expected "${expected}", got "${actual}"`); },
    assertIncludes(str, substr, message) { if (!String(str).includes(substr)) throw new Error(message || `"${str}" does not include "${substr}"`); },
    createTestApp() {
        const app = new App();
        app.data = JSON.parse(JSON.stringify(DEFAULT_DATA));
        app.render = () => {};
        app.saveData = () => {};
        app.scheduleSave = () => {};
        app.notify = () => {};
        app.currentUser = { id: 'admin', login: 'admin', name: 'Админ', role: 'admin', permissions: { all: true }, warehouseId: null };
        return app;
    },
    async runAll() {
        this.active = true;
        this.results = [];
        const t0 = performance.now();
        this.describe('Структура данных', () => {
            this.it('DEFAULT_DATA содержит все обязательные разделы', () => {
                this.assert(DEFAULT_DATA.blocks, 'Нет blocks');
                this.assert(DEFAULT_DATA.dictionaries, 'Нет dictionaries');
                this.assert(DEFAULT_DATA.documents !== undefined, 'Нет documents');
                this.assert(DEFAULT_DATA.users !== undefined, 'Нет users');
                this.assert(DEFAULT_DATA.docCounters, 'Нет docCounters');
                this.assert(DEFAULT_DATA.tabs !== undefined, 'Нет tabs');
            });
            this.it('Справочник "Типы документов" существует', () => {
                const docTypes = DEFAULT_DATA.dictionaries.find(d => d.id === 'docTypes');
                this.assert(docTypes, 'Нет справочника docTypes');
                this.assertEqual(docTypes.items.length, 3);
            });
            this.it('Операции используют docTypeId', () => {
                const main = DEFAULT_DATA.blocks.find(b => b.id === 'main');
                const receiving = main.operations.find(o => o.id === 'receiving');
                this.assert(receiving.docTypeId, 'У операции нет docTypeId');
                this.assertEqual(receiving.docTypeId, 'pr');
            });
        });
        const duration = Math.round(performance.now() - t0);
        const passed = this.results.filter(r => r.passed).length;
        const failed = this.results.filter(r => !r.passed).length;
        this.active = false;
        return { results: this.results, passed, failed, total: this.results.length, duration };
    },
    renderReport(report) {
        const groups = {};
        report.results.forEach(r => { if (!groups[r.suite]) groups[r.suite] = []; groups[r.suite].push(r); });
        let html = `<div style="margin-bottom: 20px; padding: 16px; background: ${report.failed === 0 ? '#f0fdf4' : '#fef2f2'}; border-radius: 8px; border: 1px solid ${report.failed === 0 ? '#10b981' : '#ef4444'};">
            <div style="font-size: 20px; font-weight: 700; color: ${report.failed === 0 ? '#10b981' : '#ef4444'};">
                ${report.failed === 0 ? '✅ Все тесты пройдены' : `❌ ${report.failed} из ${report.total} провалились`}
            </div>
            <div style="margin-top: 8px; color: #475569; font-size: 13px;">
                Пройдено: <strong>${report.passed}</strong> · Провалено: <strong>${report.failed}</strong> · Время: <strong>${report.duration} мс</strong>
            </div>
        </div>`;
        Object.keys(groups).forEach(suite => {
            const ok = groups[suite].every(r => r.passed);
            html += `<div style="margin-bottom: 16px; background: white; border-radius: 8px; border: 1px solid #e2e8f0; overflow: hidden;">
                <div style="padding: 12px 16px; background: ${ok ? '#f0fdf4' : '#fef2f2'}; font-weight: 600; color: ${ok ? '#166534' : '#991b1b'}; border-bottom: 1px solid #e2e8f0;">${ok ? '✅' : '❌'} ${suite}</div><div>`;
            groups[suite].forEach(r => {
                html += `<div style="padding: 10px 16px; border-bottom: 1px solid #f1f5f9; display: flex; align-items: flex-start; gap: 10px; font-size: 14px;">
                    <span>${r.passed ? '✅' : '❌'}</span>
                    <div style="flex: 1;"><div>${r.name}</div>
                    ${!r.passed ? `<div style="margin-top: 4px; padding: 8px; background: #fef2f2; border-radius: 4px; color: #991b1b; font-family: monospace; font-size: 12px;">${r.error}</div>` : ''}
                    </div></div>`;
            });
            html += `</div></div>`;
        });
        return html;
    }
};

if (window.location.search.includes('test=1')) {
    document.body.innerHTML = '<div style="padding: 32px; max-width: 900px; margin: 0 auto;"><h1 style="margin-bottom: 24px;">🧪 Автотесты SKLAD</h1><div id="testReport">Запуск тестов...</div><button onclick="location.href=location.pathname" style="margin-top: 20px; padding: 10px 20px; background: #475569; color: white; border: none; border-radius: 8px; cursor: pointer;">Вернуться к приложению</button></div>';
    (async () => {
        const report = await TestRunner.runAll();
        document.getElementById('testReport').innerHTML = TestRunner.renderReport(report);
    })();
} else {
    window.app = new App();
    window.app.init();
    document.getElementById('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') window.app.closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.target.id === 'scanner_source') window.app.handleScannerSourceEnter(e); if (e.target.id === 'scanner_item') window.app.handleScannerItemEnter(e); });
    document.addEventListener('click', (e) => { const w = document.getElementById('userMenuWrapper'); if (w && !w.contains(e.target)) w.classList.remove('open'); });
}
