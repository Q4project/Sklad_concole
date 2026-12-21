window.SKLAD = window.SKLAD || {};
window.SKLAD.TestRunner = {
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
        const app = new window.SKLAD.App();
        app.data = JSON.parse(JSON.stringify(window.SKLAD.CONSTANTS.DEFAULT_DATA));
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
        const DEFAULT_DATA = window.SKLAD.CONSTANTS.DEFAULT_DATA;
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
