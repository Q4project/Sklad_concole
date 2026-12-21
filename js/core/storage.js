window.SKLAD = window.SKLAD || {};
window.SKLAD.Storage = {
    KEY: 'sklad2_data_v7',
    SESSION_KEY: 'sklad2_session',
    loadData() {
        const saved = localStorage.getItem(this.KEY);
        return saved ? JSON.parse(saved) : null;
    },
    saveData(data) {
        localStorage.setItem(this.KEY, JSON.stringify(data));
    },
    getSession() {
        const session = localStorage.getItem(this.SESSION_KEY);
        return session ? JSON.parse(session) : null;
    },
    setSession(userId) {
        localStorage.setItem(this.SESSION_KEY, JSON.stringify({ userId, loginTime: Date.now() }));
    },
    clearSession() {
        localStorage.removeItem(this.SESSION_KEY);
    },
    resetAll() {
        localStorage.removeItem(this.KEY);
        this.clearSession();
    }
};
