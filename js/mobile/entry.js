(function () {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
    window.app = new window.SKLAD.App();
    window.app.init();
    document.getElementById('modal').addEventListener('click', (e) => { if (e.target.id === 'modal') window.app.closeModal(); });
    document.addEventListener('keydown', (e) => { if (e.target.id === 'scanner_source') window.app.handleScannerSourceEnter(e); if (e.target.id === 'scanner_item') window.app.handleScannerItemEnter(e); });
    document.addEventListener('click', (e) => { const w = document.getElementById('userMenuWrapper'); if (w && !w.contains(e.target)) w.classList.remove('open'); });
})();
