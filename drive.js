/**
 * EduBoard — drive.js
 * Integrazione Google Drive: salvataggio lezioni, sfondi personalizzati,
 * libreria lezioni con struttura ad albero.
 *
 * Dipende dai globali di app.js: canvasMgr, bgMgr, CONFIG, toast
 * Usa Google Identity Services (GIS) — script caricato in index.html
 *
 * TOKEN: salvato in sessionStorage (si perde alla chiusura del browser)
 * AUTORE: generato da Claude Code — EduTechLab Italia
 */

'use strict';

// =============================================================================
// COLORI CARTELLE — 8 opzioni predefinite
// =============================================================================

const FOLDER_COLORS = [
    // Riga 1 — caldi
    '#ef4444', // rosso
    '#f97316', // arancione
    '#f59e0b', // ambra
    '#eab308', // giallo
    '#84cc16', // lime
    // Riga 2 — freddi
    '#22c55e', // verde
    '#14b8a6', // teal
    '#06b6d4', // ciano
    '#3b82f6', // blu
    '#6366f1', // indaco
    // Riga 3 — altri
    '#8b5cf6', // viola
    '#a855f7', // porpora
    '#ec4899', // rosa
    '#f43f5e', // rosa-rosso
    '#64748b', // grigio
    '#94a3b8', // grigio chiaro
    '#78716c', // marrone-grigio
    '#92400e', // marrone
    '#1e293b', // quasi-nero
    '#0f766e', // verde scuro
];

/**
 * Converte un colore esadecimale (#rrggbb) in rgba(r,g,b,alpha).
 * @param {string} hex   - es. '#ef4444'
 * @param {number} alpha - es. 0.15
 * @returns {string}
 */
function _hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * fetch() con timeout. Su connessione instabile una richiesta a Google Drive può
 * restare "appesa" a tempo indeterminato (la risposta si perde ma il server ha
 * già eseguito l'operazione) — senza timeout l'app resta bloccata in "salvataggio
 * in corso" per minuti invece di fallire subito con un messaggio chiaro (visto
 * in sessione dal vivo l'11/07/2026, connessione da hotspot in montagna).
 * @param {string} url
 * @param {Object} options    - stesse opzioni di fetch()
 * @param {number} timeoutMs  - default 25s: generoso per WiFi scolastico lento, ma non infinito
 */
async function _fetchWithTimeout(url, options = {}, timeoutMs = 25000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { ...options, signal: controller.signal });
    } catch (err) {
        if (err.name === 'AbortError') {
            throw new Error(`Connessione troppo lenta o assente (timeout dopo ${Math.round(timeoutMs / 1000)}s)`);
        }
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

// Errore di Drive spiegato a chi fa lezione: un toast da 3 s con «Drive API error 400 — https://…»
// spaventava e non diceva cosa fare. Il testo tecnico resta sotto «Dettagli per l'assistenza».
function mostraErroreDrive(azione, err) {
    const tecnico = String((err && err.message) || err || '');
    let causa, mostraCaratteri = false;
    if (/ 40[13]\b/.test(tecnico) || /non connesso|not connected/i.test(tecnico)) {
        causa = 'Il collegamento a Google Drive è scaduto. Premi «Rinnova» nella fascia in alto, poi riprova.';
    } else if (/timeout|Failed to fetch|NetworkError|Load failed/i.test(tecnico)) {
        causa = 'Sembra mancare la connessione a internet. Riprova quando la rete torna.';
    } else if (/ 400\b/.test(tecnico)) {
        causa = 'Drive non ha accettato il nome. Cambialo e riprova.';
        mostraCaratteri = true;
    } else {
        causa = 'Riprova fra qualche istante. Se non funziona, prova a cambiare il nome.';
        mostraCaratteri = true;
    }

    document.getElementById('errore-drive-modal')?.remove();
    const el = (tag, css, testo) => {
        const n = document.createElement(tag);
        if (css) n.style.cssText = css;
        if (testo != null) n.textContent = testo;
        return n;
    };
    const overlay = el('div', 'display:flex;z-index:100000');
    overlay.id = 'errore-drive-modal';
    overlay.className = 'modal-overlay';
    const box = el('div', 'max-width:560px;font-size:1.1rem;line-height:1.45');
    box.className = 'modal-box';
    box.appendChild(el('h3', 'margin-top:0', `Non sono riuscito a ${azione} su Drive`));
    box.appendChild(el('p', 'font-weight:600;margin:0 0 12px', 'Il tuo lavoro è ancora sullo schermo: non chiudere la lavagna.'));
    box.appendChild(el('p', 'margin:0 0 12px', causa));
    if (mostraCaratteri) {
        box.appendChild(el('p', 'margin:0 0 8px', 'Nei nomi di lezioni e cartelle non usare questi caratteri:'));
        const riga = el('div', 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px');
        for (const c of ['\\', '/', ':', '*', '?', '"', '<', '>', '|']) {
            riga.appendChild(el('span',
                'font:700 1.4rem/1 monospace;min-width:40px;padding:8px 0;text-align:center;border-radius:8px;background:#fee2e2;color:#991b1b', c));
        }
        box.appendChild(riga);
        box.appendChild(el('p', 'font-size:.95rem;opacity:.8;margin:0 0 8px', 'Apostrofo, lettere accentate, trattini e numeri vanno bene.'));
    }
    const det = el('details', 'margin:10px 0;font-size:.85rem;opacity:.75');
    det.appendChild(el('summary', 'cursor:pointer', 'Dettagli per l\'assistenza'));
    det.appendChild(el('div', 'word-break:break-all;font-family:monospace;margin-top:6px', tecnico));
    box.appendChild(det);
    const azioni = el('div');
    azioni.className = 'modal-actions';
    const ok = el('button', 'min-width:160px;font-size:1.1rem;padding:12px 20px', 'Ho capito');
    ok.className = 'btn-primary';
    ok.onclick = () => overlay.remove();
    azioni.appendChild(ok);
    box.appendChild(azioni);
    overlay.appendChild(box);
    document.body.appendChild(overlay);
}

/**
 * Upload con progresso reale (byte inviati/totali) — richiede XMLHttpRequest,
 * fetch() non espone questa informazione durante l'invio. Usato per il
 * salvataggio delle lezioni così l'anello attorno all'icona Drive può mostrare
 * una percentuale vera invece di un'animazione indeterminata (richiesto da
 * Fabio dopo un test dal vivo con connessione lenta, 11/07/2026).
 * @param {string} url
 * @param {string} method
 * @param {*} body
 * @param {Object} headers
 * @param {number} timeoutMs
 * @param {(fraction: number) => void} [onProgress] - 0..1
 * @returns {Promise<Object>} risposta JSON
 */
function _uploadWithProgress(url, method, body, headers, timeoutMs, onProgress) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, url);
        Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
        xhr.timeout = timeoutMs;
        xhr.upload.onprogress = (e) => {
            if (onProgress && e.lengthComputable) onProgress(e.loaded / e.total);
        };
        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try { resolve(JSON.parse(xhr.responseText)); }
                catch (_) { reject(new Error('Risposta Drive non valida')); }
            } else {
                reject(new Error('Salvataggio Drive fallito (' + xhr.status + ')'));
            }
        };
        xhr.onerror   = () => reject(new Error('Errore di rete durante il salvataggio'));
        xhr.ontimeout = () => reject(new Error(`Connessione troppo lenta o assente (timeout dopo ${Math.round(timeoutMs / 1000)}s)`));
        xhr.send(body);
    });
}

// =============================================================================
// SEZIONE 1 — DriveManager
// Gestisce autenticazione OAuth2 e tutte le operazioni su Drive API v3
// =============================================================================

class DriveManager {
    constructor() {
        // OAuth2 — stesso CLIENT_ID usato da CAArtella, ValPrimaria, ComportamentoScuola
        this.CLIENT_ID  = '374342529488-c123a5j5v8hnfs241udbl55fos5thfq6.apps.googleusercontent.com';
        this.SCOPE      = 'https://www.googleapis.com/auth/drive.file email profile';

        // Token OAuth2 — letto da sessionStorage all'avvio
        this.accessToken = null;
        this.tokenExpiry = 0;

        // Stato connessione
        this.connected    = false;
        this.userEmail    = '';
        this.userName     = '';   // nome visualizzato (da userinfo API)
        this.userPhotoUrl = null; // URL foto profilo Google

        // ID cartelle Drive (cache in sessionStorage)
        this.rootFolderId    = null;   // "EduBoard"
        this.lessonsFolderId = null;   // "EduBoard/Lezioni"
        this.bgFolderId      = null;   // "EduBoard/Sfondi"
        this._folderColorsId = null;   // "_folder_colors.json" in EduBoard
        this._gisPromise     = null;   // caricamento pigro di Google Identity, vedi _ensureGis()
    }

    // ──────────────────────────────────────────────────────────────────────────
    // AUTENTICAZIONE
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Carica Google Identity Services su richiesta, una sola volta.
     * Prima lo script stava in index.html e veniva scaricato all'avvio da CHIUNQUE aprisse
     * la lavagna, contattando i server Google anche per chi non avrebbe mai collegato Drive.
     * Caricandolo solo qui, il contatto con Google avviene dopo una scelta esplicita
     * dell'utente — e l'avvio dell'app resta più leggero.
     * @returns {Promise<void>} risolve quando `google.accounts` è utilizzabile
     */
    _ensureGis() {
        if (typeof google !== 'undefined' && google.accounts) return Promise.resolve();
        if (this._gisPromise) return this._gisPromise;

        this._gisPromise = new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = 'https://accounts.google.com/gsi/client';
            s.async = true;
            s.defer = true;
            s.onload = () => {
                // onload scatta appena lo script è eseguito: google.accounts può comparire
                // un istante dopo, quindi si attende che sia davvero pronto.
                const inizio = Date.now();
                (function attendi() {
                    if (typeof google !== 'undefined' && google.accounts) return resolve();
                    if (Date.now() - inizio > 10000) return reject(new Error('Google Identity non inizializzato'));
                    setTimeout(attendi, 100);
                })();
            };
            s.onerror = () => {
                this._gisPromise = null;   // permette un nuovo tentativo
                reject(new Error('Caricamento di Google Identity fallito'));
            };
            document.head.appendChild(s);
        });
        return this._gisPromise;
    }

    /** Apre il popup OAuth2 e acquisisce il token. */
    async connect() {
        try {
            await this._ensureGis();
        } catch (_) {
            toast('Impossibile contattare Google. Verifica la connessione e riprova.', 'error');
            return;
        }

        return new Promise((resolve, reject) => {
            const client = google.accounts.oauth2.initTokenClient({
                client_id: this.CLIENT_ID,
                scope:     this.SCOPE,
                callback:  async (tokenResponse) => {
                    if (tokenResponse.error) {
                        toast('Autorizzazione negata: ' + tokenResponse.error, 'error');
                        reject(new Error(tokenResponse.error));
                        return;
                    }
                    // Salva token in sessionStorage
                    this.accessToken = tokenResponse.access_token;
                    this.tokenExpiry = Date.now() + (tokenResponse.expires_in * 1000);
                    this._saveSession();

                    try {
                        // Recupera email utente + foto profilo
                        const info = await this._apiFetch('https://www.googleapis.com/oauth2/v2/userinfo');
                        this.userEmail    = info.email || '';
                        this.userName     = info.given_name || info.name || '';
                        this.userPhotoUrl = info.picture || null;

                        // Inizializza struttura cartelle
                        await this._ensureRootFolder();
                        await this._ensureLessonsFolder();
                        await this._ensureBgFolder();
                        await this._loadFolderColors();

                        this.connected = true;
                        this._saveSession();
                        resolve();
                    } catch (err) {
                        toast('Errore connessione Drive: ' + err.message, 'error');
                        reject(err);
                    }
                }
            });
            client.requestAccessToken({ prompt: 'consent' });
        });
    }

    /**
     * Prova rinnovo silenzioso del token (senza popup).
     * Utile al caricamento della pagina se si era già connessi.
     */
    async trySilentConnect(retries = 6) {
        // Il rinnovo silenzioso ha senso solo per chi si era già collegato: se non c'è
        // traccia di una sessione precedente non si carica Google Identity per niente.
        if (!this.userEmail && !localStorage.getItem('eduboard_user_email')) return false;

        try {
            await this._ensureGis();
        } catch (_) {
            return false;
        }

        if (typeof google === 'undefined' || !google.accounts) {
            if (retries > 0) {
                await new Promise(r => setTimeout(r, 1500));
                return this.trySilentConnect(retries - 1);
            }
            return false;
        }

        // Recupera l'email dall'ultima sessione per evitare il popup di selezione account
        const hintEmail = this.userEmail || localStorage.getItem('eduboard_user_email') || '';

        return new Promise((resolve) => {
            const clientConfig = {
                client_id: this.CLIENT_ID,
                scope:     this.SCOPE,
                prompt:    '',
                callback:  async (tokenResponse) => {
                    if (tokenResponse.access_token) {
                        this.accessToken = tokenResponse.access_token;
                        this.tokenExpiry = Date.now() + (tokenResponse.expires_in * 1000);
                        this.connected   = true;

                        // Recupera info utente se non le abbiamo (nuova sessione browser)
                        if (!this.userEmail) {
                            try {
                                const info = await this._apiFetch('https://www.googleapis.com/oauth2/v2/userinfo');
                                this.userEmail    = info.email || '';
                                this.userName     = info.given_name || info.name || '';
                                this.userPhotoUrl = info.picture || null;
                            } catch (_) {}
                        }

                        this._saveSession();

                        // Assicura che le cartelle esistano ancora
                        try {
                            await this._ensureRootFolder();
                            await this._ensureLessonsFolder();
                            await this._ensureBgFolder();
                            await this._loadFolderColors();
                        } catch (_) {}

                        resolve(true);
                    } else {
                        this.connected = false;
                        resolve(false);
                    }
                }
            };
            if (hintEmail) clientConfig.hint = hintEmail;
            const client = google.accounts.oauth2.initTokenClient(clientConfig);
            client.requestAccessToken({ prompt: '' });
        });
    }

    /** Pulisce lo stato Drive (senza revocare il token: potrebbe essere in uso su EduConnect,
     *  e scade comunque entro ~1 ora per policy Google). */
    async disconnect() {
        this.accessToken     = null;
        this.tokenExpiry     = 0;
        this.connected       = false;
        _driveExpiryBand(null);
        this.userEmail       = '';
        this.rootFolderId    = null;
        this.lessonsFolderId = null;
        this.bgFolderId      = null;
        this._folderColorsId = null;
        this._prefsFileId    = null;
        this._prefsCache     = null;
        sessionStorage.removeItem('eduboard_drive_session');
        localStorage.removeItem('eduboard_drive_session');
        localStorage.removeItem('eduboard_user_email');
        // La prossima connessione (stesso account o un altro) deve ricaricare la libreria
        // da zero — altrimenti _onExternalToken non può più rilevare un cambio account
        // (userEmail è già vuoto qui) e la scorciatoia _treeLoaded mostrerebbe ancora
        // l'albero di chi era connesso prima del disconnetti.
        if (window.libraryMgr) {
            window.libraryMgr._treeLoaded    = false;
            window.libraryMgr._lastBgRefresh = 0;
            window.libraryMgr.currentFileId  = null;
        }
        try { localStorage.removeItem('eduboard-lib-cache'); } catch (_) {}
    }

    // Chiamato da EduBoardConnect quando il telefono invia il token
    async _onExternalToken(token, email, expiry) {
        // Controllo token mancante (CF Worker non aggiornato o vecchia versione)
        if (!token) {
            if (typeof toast === 'function') toast('⚠️ Token mancante — aggiorna il Worker Cloudflare e riprova', 'error');
            console.error('[EduBoard] _onExternalToken: token mancante', { email, expiry });
            return;
        }
        // 0. Cambio account rispetto alla sessione precedente: le cartelle Drive cache
        // (rootFolderId/lessonsFolderId/bgFolderId) appartengono all'account vecchio e non
        // sono valide per il nuovo → vanno azzerate, altrimenti _ensureRootFolder() le
        // riusa senza cercare/creare quelle del nuovo account (silenziosamente non salva nulla).
        if (this.userEmail && email && this.userEmail !== email) {
            this.rootFolderId    = null;
            this.lessonsFolderId = null;
            this.bgFolderId      = null;
            this._folderColorsId = null;
            this._prefsFileId    = null;
            this._prefsCache     = null;
            // Anche la libreria ha uno stato "già caricato" che altrimenti farebbe
            // solo un background refresh soggetto a cooldown di 3 min, mostrando
            // ancora l'albero del vecchio account.
            if (window.libraryMgr) {
                window.libraryMgr._treeLoaded    = false;
                window.libraryMgr._lastBgRefresh = 0;
                window.libraryMgr.currentFileId  = null;
            }
            try { localStorage.removeItem('eduboard-lib-cache'); } catch (_) {}
        }

        // 1. Connetti subito — la UI si aggiorna immediatamente (senza aspettare le cartelle)
        this.accessToken = token;
        this.userEmail   = email;
        this.connected   = true;
        this.tokenExpiry = expiry || Date.now() + 3600 * 1000;
        this._saveSession();
        if (window.driveConnectBtn) window.driveConnectBtn.update();
        if (window.eduBoardConnect) window.eduBoardConnect._updateBell();
        if (typeof toast === 'function') toast(`✓ Drive connesso come ${email}`);

        // 2. Fetch nome+foto con fetch diretto (bypass _apiFetch — più robusto con token esterno)
        fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: 'Bearer ' + token }
        })
        .then(r => r.ok ? r.json() : Promise.reject(r.status))
        .then(info => {
            this.userName     = info.given_name || info.name || '';
            this.userPhotoUrl = info.picture    || null;
            this._saveSession();
            if (window.driveConnectBtn) window.driveConnectBtn.update();
            if (window.eduBoardConnect) window.eduBoardConnect._updateBell();
        })
        .catch(err => console.warn('[EduBoardConnect] userinfo:', err));

        // 3. Cartelle Drive in background, poi libreria e ultima lezione
        (async () => {
            try {
                await this._ensureRootFolder();
                await this._ensureLessonsFolder();
                await this._ensureBgFolder();
                await this._loadFolderColors();
                this._saveSession();
            } catch (err) {
                const errMsg = err.message || 'errore sconosciuto';
                console.error('[EduBoardConnect] folder setup error:', errMsg);
                if (errMsg.includes('401')) {
                    // Token davvero scaduto/revocato — disconnetti
                    this.disconnect();
                    if (window.driveConnectBtn) window.driveConnectBtn.update();
                    if (window.eduBoardConnect) window.eduBoardConnect.show();
                    if (typeof toast === 'function') toast('Drive: token non valido (401) — riconnetti.', 'error');
                    return;
                }
                // Errore temporaneo (403, rete, ecc.) — NON disconnettere, la connessione è ok
                if (typeof toast === 'function') toast('Drive connesso, ma cartelle non accessibili: ' + errMsg, 'warning');
            }
            if (window.libraryMgr) window.libraryMgr.refresh();
            this._checkExpiry();
            setTimeout(() => _autoOpenLastLesson(), 800);
        })();
    }

    /** Restituisce true se il token è valido. */
    isConnected() {
        return this.connected && !!this.accessToken && Date.now() < this.tokenExpiry;
    }

    /** Controlla se il token sta per scadere (< 5 min) e avvisa. */
    async _refreshIfNeeded() {
        if (!this.connected) return;
        // Se mancano meno di 5 minuti alla scadenza, avvisa l'utente
        if (Date.now() > this.tokenExpiry - 5 * 60 * 1000) {
            toast('Sessione Drive in scadenza — riconnetti per continuare a salvare.', 'info');
        }
    }

    /**
     * Rinnova il token SENZA ricollegarsi: il ricollegamento riapre l'ultima lezione da Drive,
     * il rinnovo lascia la lavagna com'è. Va chiamato DENTRO un tocco dell'utente, senza await
     * prima: fuori da un gesto il browser blocca la finestrella di Google. Per questo Google
     * Identity viene precaricato da _checkExpiry() prima della scadenza.
     * @returns {Promise<boolean|null>} true rinnovato · false rifiutato · null Google non ancora pronto
     */
    renew() {
        if (typeof google === 'undefined' || !google.accounts) {
            this._ensureGis().catch(() => {});
            return Promise.resolve(null);
        }
        const hint = this.userEmail || localStorage.getItem('eduboard_user_email') || '';
        return new Promise((resolve) => {
            let chiuso = false;
            const fine = (ok) => { if (!chiuso) { chiuso = true; resolve(ok); } };
            const cfg = {
                client_id: this.CLIENT_ID,
                scope:     this.SCOPE,
                callback:  (r) => {
                    if (!r || !r.access_token) return fine(false);
                    this.accessToken = r.access_token;
                    this.tokenExpiry = Date.now() + (r.expires_in * 1000);
                    this.connected   = true;
                    this._saveSession();
                    fine(true);
                },
                error_callback: () => fine(false)
            };
            if (hint) { cfg.hint = hint; cfg.login_hint = hint; }
            try {
                google.accounts.oauth2.initTokenClient(cfg).requestAccessToken({ prompt: '' });
            } catch (_) { fine(false); }
        });
    }

    /** Controlla ogni 20 s la scadenza del token e la rende VISIBILE (fascia gialla/rossa):
     *  prima il salvataggio automatico si fermava in silenzio e la lavagna sembrava salvata. */
    _watchExpiry() {
        if (this._expiryTimer) return;
        this._expiryTimer = setInterval(() => this._checkExpiry(), 20000);
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') this._checkExpiry();
        });
        this._checkExpiry();
    }

    _checkExpiry() {
        // connected resta true anche a token scaduto: è proprio lo stato da segnalare.
        // Dopo «Disconnetti» connected è false e la fascia non serve.
        if (!this.connected || !this.accessToken) return _driveExpiryBand(null);
        const resta = this.tokenExpiry - Date.now();
        if (resta < 10 * 60 * 1000) this._ensureGis().catch(() => {});
        if (resta <= 0)                  _driveExpiryBand('scaduto');
        else if (resta <= 5 * 60 * 1000) _driveExpiryBand('scade', Math.ceil(resta / 60000));
        else                             _driveExpiryBand(null);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // PERSISTENZA SESSIONE (sessionStorage + localStorage)
    // Il token viene salvato in entrambi: sessionStorage (più sicuro, si cancella alla chiusura
    // del tab) e localStorage (persiste tra sessioni, consente auto-login senza modal GIS).
    // Il token dura 1 ora — se l'utente usa l'app regolarmente, è sempre valido.
    // ──────────────────────────────────────────────────────────────────────────

    _saveSession() {
        const data = JSON.stringify({
            accessToken:     this.accessToken,
            tokenExpiry:     this.tokenExpiry,
            userEmail:       this.userEmail,
            userName:        this.userName,
            userPhotoUrl:    this.userPhotoUrl,
            rootFolderId:    this.rootFolderId,
            lessonsFolderId: this.lessonsFolderId,
            bgFolderId:      this.bgFolderId,
            connected:       this.connected
        });
        try { sessionStorage.setItem('eduboard_drive_session', data); } catch (_) {}
        try { localStorage.setItem('eduboard_drive_session', data); } catch (_) {}
    }

    _loadSession() {
        // Prova prima sessionStorage (stessa sessione browser), poi localStorage (sessione precedente)
        for (const store of [sessionStorage, localStorage]) {
            try {
                const raw = store.getItem('eduboard_drive_session');
                if (!raw) continue;
                const s = JSON.parse(raw);
                if (!s.accessToken || Date.now() >= s.tokenExpiry) continue;
                Object.assign(this, s);
                return true;
            } catch (_) {}
        }
        return false;
    }

    // ──────────────────────────────────────────────────────────────────────────
    // CARTELLE
    // ──────────────────────────────────────────────────────────────────────────

    /** Crea "EduBoard" nella root Drive se non esiste. */
    async _ensureRootFolder() {
        if (this.rootFolderId) return this.rootFolderId;
        this.rootFolderId = await this._findOrCreateFolder('EduBoard', null);
        this._saveSession();
        return this.rootFolderId;
    }

    /** Crea "EduBoard/Lezioni" se non esiste. */
    async _ensureLessonsFolder() {
        await this._ensureRootFolder();
        if (this.lessonsFolderId) return this.lessonsFolderId;
        this.lessonsFolderId = await this._findOrCreateFolder('Lezioni', this.rootFolderId);
        this._saveSession();
        return this.lessonsFolderId;
    }

    /** Crea "EduBoard/Sfondi" se non esiste. */
    async _ensureBgFolder() {
        await this._ensureRootFolder();
        if (this.bgFolderId) return this.bgFolderId;
        this.bgFolderId = await this._findOrCreateFolder('Sfondi', this.rootFolderId);
        this._saveSession();
        return this.bgFolderId;
    }

    /** Carica i colori cartelle da Drive (_folder_colors.json) e li applica a localStorage. */
    async _loadFolderColors() {
        if (!this.rootFolderId) return;
        try {
            const fileId = await this._findFileInFolder('_folder_colors.json', this.rootFolderId);
            if (!fileId) return;
            this._folderColorsId = fileId;
            const data = await this._apiFetch(
                `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`
            );
            if (data && typeof data === 'object') {
                for (const [id, color] of Object.entries(data)) {
                    if (color) localStorage.setItem('folder-color-' + id, color);
                    else localStorage.removeItem('folder-color-' + id);
                }
            }
        } catch (_) {}
    }

    /**
     * Salva le preferenze utente su Drive come _prefs.json nella cartella EduBoard.
     * Usato per rendere il ripristino dell'ultima lezione indipendente dalla cache del browser.
     * Fire-and-forget: gli errori vengono silenziati.
     */
    async _savePrefs(data) {
        if (!this.rootFolderId) return;
        // Fonde con quanto c'è già (prima sostituiva l'intero file: salvare lastLesson avrebbe
        // cancellato i segnaposti delle cartelle). I salvataggi vanno in fila, uno per volta.
        this._prefsCoda = (this._prefsCoda || Promise.resolve()).then(async () => {
            try {
                if (!this._prefsCache) {
                    await this._loadPrefs();
                    // file presente ma non letto (rete, token): non scrivere, si perderebbe il resto
                    if (!this._prefsCache && this._prefsFileId) return;
                }
                const base = this._prefsCache || {};
                const unito = { ...base, ...data };
                if (data.cartelle) unito.cartelle = { ...(base.cartelle || {}), ...data.cartelle };
                this._prefsCache = unito;
                const newId = await this._uploadMultipart('_prefs.json', unito, this._prefsFileId || null, this.rootFolderId);
                if (newId) this._prefsFileId = newId;
            } catch (_) {}
        });
        return this._prefsCoda;
    }

    /** Carica le preferenze utente da _prefs.json su Drive. Restituisce l'oggetto o null. */
    async _loadPrefs() {
        if (!this.rootFolderId) return null;
        try {
            if (!this._prefsFileId) {
                this._prefsFileId = await this._findFileInFolder('_prefs.json', this.rootFolderId);
            }
            if (!this._prefsFileId) { this._prefsCache = {}; return null; }
            const prefs = await this.loadLesson(this._prefsFileId); // loadLesson legge qualsiasi JSON da Drive
            if (prefs && typeof prefs === 'object') this._prefsCache = prefs;
            return prefs;
        } catch (_) { return null; }
    }

    /** Preferenze dalla memoria se già lette, altrimenti da Drive (una volta). Mai eccezioni. */
    async _getPrefs() {
        if (this._prefsCache) return this._prefsCache;
        await this._loadPrefs();
        return this._prefsCache || null;
    }

    /** Salva i colori cartelle (da localStorage) su Drive come _folder_colors.json. */
    async _saveFolderColors() {
        if (!this.rootFolderId) return;
        const colors = {};
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('folder-color-')) {
                colors[key.replace('folder-color-', '')] = localStorage.getItem(key);
            }
        }
        try {
            const newId = await this._uploadMultipart(
                '_folder_colors.json', colors, this._folderColorsId || null, this.rootFolderId
            );
            if (newId) this._folderColorsId = newId;
        } catch (_) {}
    }

    /**
     * Trova o crea una cartella in Drive.
     * @param {string} name       - nome cartella
     * @param {string|null} parentId - ID cartella padre (null = root Drive)
     * @returns {string} ID cartella
     */
    async createFolder(name, parentId) {
        return this._findOrCreateFolder(name, parentId);
    }

    /** Lista sottocartelle in un folder. */
    async listFolders(parentId) {
        this._checkConnected();
        const q = encodeURIComponent(
            `'${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`
        );
        const resp = await this._apiFetch(
            `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&orderBy=name`
        );
        return resp.files || [];
    }

    /** Lista file JSON in un folder. */
    async listFiles(folderId) {
        this._checkConnected();
        const q = encodeURIComponent(
            `'${folderId}' in parents and mimeType='application/json' and trashed=false`
        );
        const resp = await this._apiFetch(
            `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)&orderBy=createdTime`
        );
        return resp.files || [];
    }

    /** Elimina un file o una cartella. */
    async deleteItem(fileId) {
        this._checkConnected();
        await this._apiFetch(
            `https://www.googleapis.com/drive/v3/files/${fileId}`,
            'DELETE'
        );
    }

    /** Rinomina un file o una cartella. */
    async renameItem(fileId, newName) {
        this._checkConnected();
        return this._apiFetch(
            `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name`,
            'PATCH',
            { name: newName }
        );
    }

    /**
     * Sposta un file o cartella in una nuova cartella padre.
     * @param {string} fileId        - ID elemento da spostare
     * @param {string} newParentId   - ID nuova cartella destinazione
     * @param {string} oldParentId   - ID vecchia cartella origine
     * @returns {Object} risposta API con id e parents
     */
    async moveItem(fileId, newParentId, oldParentId) {
        this._checkConnected();
        const url = `https://www.googleapis.com/drive/v3/files/${fileId}` +
            `?addParents=${encodeURIComponent(newParentId)}` +
            `&removeParents=${encodeURIComponent(oldParentId)}` +
            `&fields=id,parents`;
        return this._apiFetch(url, 'PATCH');
    }

    // ──────────────────────────────────────────────────────────────────────────
    // LEZIONI
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Salva una lezione su Drive.
     * Se esiste già un file con lo stesso nome nella stessa cartella, sovrascrive.
     *
     * @param {Object} lesson
     *   lesson.name         {string}  - nome lezione
     *   lesson.folderId     {string}  - ID cartella Drive destinazione
     *   lesson.drawingDataURL {string} - canvas.toDataURL()
     *   lesson.bgKey        {string}  - chiave sfondo preset (es. 'lines-5')
     *   lesson.bgImageBase64 {string} - base64 immagine sfondo custom (opzionale)
     *   lesson.metadata     {Object}  - dati extra opzionali
     * @returns {string} ID file creato/aggiornato
     */
    async saveLesson(lesson) {
        this._checkConnected();
        await this._refreshIfNeeded();

        const now = new Date().toISOString();
        const payload = {
            version:    2,
            name:       lesson.name,
            createdAt:  now,   // verrà sovrascritto se il file esiste già
            modifiedAt: now,
            background: {
                type:        lesson.bgImageBase64 ? 'image' : 'preset',
                key:         lesson.bgKey || 'white',
                imageBase64: lesson.bgImageBase64 || ''
            },
            drawing:     lesson.drawingDataURL || '',
            // BUG SERIO chiuso il 19/09/2026: `pages` (dove vivono gli oggetti — immagini e
            // PDF importati) arrivava come parametro ma non veniva mai scritto nel JSON salvato
            // su Drive. overwriteCurrentLesson() (ogni salvataggio DOPO il primo) lo scrive
            // correttamente nel suo payload separato — solo il PRIMISSIMO salvataggio di una
            // lezione nuova (che passa da qui) lo perdeva. Restava nascosto perché i tratti a
            // penna vivono in `drawing` (sempre salvato): il difetto emergeva solo importando
            // un'immagine/PDF come primissima cosa su una lezione mai salvata prima — esattamente
            // il percorso reso comune dalla rinomina automatica (v2-081). Segnalato da Fabio.
            pages:       lesson.pages ?? null,
            canvasWidth: lesson.canvasWidth || 0,
            pagePx:      lesson.pagePx ?? null,
            pagePy:      lesson.pagePy ?? null,
            ...(lesson.metadata || {})
        };

        const fileName = lesson.name.endsWith('.json')
            ? lesson.name
            : lesson.name + '.json';
        const targetFolderId = lesson.folderId || this.lessonsFolderId;

        // Cerca file esistente con lo stesso nome nella stessa cartella
        const existingId = await this._findFileInFolder(fileName, targetFolderId);

        if (existingId) {
            // Carica il createdAt originale per preservarlo
            try {
                const old = await this.loadLesson(existingId);
                payload.createdAt = old.createdAt || now;
            } catch (_) {}
            return this._uploadMultipart(fileName, payload, existingId);
        } else {
            return this._uploadMultipart(fileName, payload, null, targetFolderId);
        }
    }

    /**
     * Carica una lezione da Drive.
     * @param {string} fileId
     * @returns {Object} il JSON della lezione
     */
    async loadLesson(fileId) {
        this._checkConnected();
        const resp = await _fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
            { headers: { Authorization: 'Bearer ' + this.accessToken } }
        );
        if (!resp.ok) throw new Error('Errore lettura lezione (' + resp.status + ')');
        return resp.json();
    }

    /**
     * Lista tutti i file .json in una cartella.
     * @param {string} folderId
     * @returns {Array<{id, name, modifiedTime}>}
     */
    async listLessons(folderId) {
        return this.listFiles(folderId);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // SFONDI
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Lista immagini in TUTTE le cartelle chiamate "Sfondi" nel Drive dell'utente.
     * Se non trova nessuna cartella "Sfondi", usa la cartella EduBoard/Sfondi.
     * @returns {Array<{id, name, mimeType, thumbnailLink, webContentLink}>}
     */
    async listBackgrounds() {
        this._checkConnected();
        // Con drive.file possiamo leggere solo file creati dall'app: usa sempre EduBoard/Sfondi
        await this._ensureBgFolder();
        if (!this.bgFolderId) return [];

        const q = encodeURIComponent(
            `'${this.bgFolderId}' in parents and (mimeType contains 'image/' or mimeType='application/pdf') and trashed=false`
        );
        try {
            const resp = await this._apiFetch(
                `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,mimeType,thumbnailLink,webContentLink)&orderBy=name&pageSize=50`
            );
            return resp.files || [];
        } catch (_) {
            return [];
        }
    }

    /**
     * Carica un file immagine nella cartella "Sfondi".
     * @param {File} file - oggetto File dal <input type="file">
     * @returns {{id, name, webContentLink}}
     */
    async uploadBackground(file) {
        this._checkConnected();
        await this._ensureBgFolder();

        const boundary = 'eduboard_bg_' + Date.now();
        const mimeType = file.type || 'image/jpeg';

        // Legge il file come ArrayBuffer
        const buffer = await file.arrayBuffer();
        const bytes  = new Uint8Array(buffer);

        // Costruisce body multipart (metadata + binario)
        const metaJson = JSON.stringify({ name: file.name, parents: [this.bgFolderId] });
        const metaPart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n`;
        const dataPart = `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
        const ending   = `\r\n--${boundary}--`;

        // Assembla come Uint8Array per preservare i byte binari
        const enc       = new TextEncoder();
        const metaBytes = enc.encode(metaPart);
        const dataBytes = enc.encode(dataPart);
        const endBytes  = enc.encode(ending);

        const combined = new Uint8Array(
            metaBytes.length + dataBytes.length + bytes.length + endBytes.length
        );
        let offset = 0;
        combined.set(metaBytes, offset); offset += metaBytes.length;
        combined.set(dataBytes, offset); offset += dataBytes.length;
        combined.set(bytes,     offset); offset += bytes.length;
        combined.set(endBytes,  offset);

        const resp = await _fetchWithTimeout(
            'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webContentLink',
            {
                method:  'POST',
                headers: {
                    Authorization:  'Bearer ' + this.accessToken,
                    'Content-Type': `multipart/related; boundary=${boundary}`
                },
                body: combined
            },
            60000 // upload immagine: può pesare qualche MB, timeout più generoso
        );
        if (!resp.ok) throw new Error('Caricamento sfondo fallito (' + resp.status + ')');
        return resp.json();
    }

    /**
     * Scarica un'immagine da Drive e la converte in dataURL.
     * @param {string} fileId
     * @returns {string} dataURL (es. "data:image/jpeg;base64,...")
     */
    async loadBackgroundAsDataURL(fileId) {
        this._checkConnected();
        const resp = await _fetchWithTimeout(
            `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
            { headers: { Authorization: 'Bearer ' + this.accessToken } },
            60000 // download immagine: stesso discorso, no fretta di abortire
        );
        if (!resp.ok) throw new Error('Errore download sfondo (' + resp.status + ')');
        const blob   = await resp.blob();
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload  = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
    }

    // ──────────────────────────────────────────────────────────────────────────
    // HELPER INTERNI
    // ──────────────────────────────────────────────────────────────────────────

    // Un apostrofo nel nome («ATTIVITA' 6-7») chiude la stringa della query Drive → errore 400.
    _qNome(name) {
        return String(name).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    }

    /** Trova o crea una cartella Drive per nome. */
    async _findOrCreateFolder(name, parentId) {
        let q = `name='${this._qNome(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
        if (parentId) q += ` and '${parentId}' in parents`;
        const resp = await this._apiFetch(
            `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)`
        );
        if (resp.files && resp.files.length > 0) return resp.files[0].id;

        // Crea cartella
        const body = { name, mimeType: 'application/vnd.google-apps.folder' };
        if (parentId) body.parents = [parentId];
        const created = await this._apiFetch(
            'https://www.googleapis.com/drive/v3/files?fields=id',
            'POST',
            body
        );
        return created.id;
    }

    /** Cerca un file per nome in una cartella specifica. Restituisce fileId o null. */
    async _findFileInFolder(name, folderId) {
        const q = encodeURIComponent(
            `name='${this._qNome(name)}' and '${folderId}' in parents and trashed=false`
        );
        const resp = await this._apiFetch(
            `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`
        );
        return (resp.files && resp.files.length > 0) ? resp.files[0].id : null;
    }

    /**
     * Upload multipart su Drive API v3 (per file JSON).
     * @param {string}      name        - nome file
     * @param {Object}      data        - oggetto JS da serializzare come JSON
     * @param {string|null} fileId      - se non null: PATCH (aggiornamento)
     * @param {string|null} parentId    - solo per nuovi file: cartella destinazione
     * @param {(fraction: number) => void} [onProgress] - percentuale reale di invio (0..1)
     * @returns {string} ID file
     */
    async _uploadMultipart(name, data, fileId, parentId, onProgress) {
        const boundary  = 'eduboard_' + Date.now();
        const payload   = JSON.stringify(data, null, 2);
        const metaObj   = fileId ? {} : { name, parents: parentId ? [parentId] : undefined };
        const metaJson  = JSON.stringify(metaObj);

        const body =
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaJson}\r\n` +
            `--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n` +
            `--${boundary}--`;

        const url    = fileId
            ? `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart&fields=id`
            : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
        const method = fileId ? 'PATCH' : 'POST';

        const result = await _uploadWithProgress(url, method, body, {
            Authorization:  'Bearer ' + this.accessToken,
            'Content-Type': `multipart/related; boundary=${boundary}`
        }, 45000, onProgress); // lezioni con più pagine/immagini possono pesare qualche MB
        return result.id;
    }

    /** Helper fetch per Drive/Google API (JSON). Non per download binari. */
    async _apiFetch(url, method = 'GET', body) {
        const opts = {
            method,
            headers: { Authorization: 'Bearer ' + this.accessToken }
        };
        if (body !== undefined) {
            opts.body                    = JSON.stringify(body);
            opts.headers['Content-Type'] = 'application/json';
        }
        const resp = await _fetchWithTimeout(url, opts);
        if (method === 'DELETE' && resp.status === 204) return null;
        if (!resp.ok) throw new Error(`Drive API error ${resp.status} — ${url}`);
        return resp.json();
    }

    /** Lancia un errore se non connessi. */
    _checkConnected() {
        if (!this.isConnected()) throw new Error('Non connesso a Google Drive.');
    }
}


// =============================================================================
// SEZIONE 1b — AutoSaveManager
// Gestisce il salvataggio automatico in tempo reale con debounce.
// Si attiva solo quando Drive è connesso E c'è un file aperto (currentFileId).
// =============================================================================

class AutoSaveManager {
    constructor() {
        this._timer   = null;
        this._saving  = false;
        this._loading = false; // true durante il caricamento lezione (blocca onDirty)
        this.DEBOUNCE_MS = 3000; // 3 secondi dopo l'ultima modifica
    }

    /**
     * Chiamato ad ogni modifica sulla lavagna (dopo isDirty = true).
     * Avvia il timer di debounce per il salvataggio automatico.
     */
    onDirty() {
        // Non avviare auto-save durante il caricamento di una lezione
        if (this._loading) return;
        // Auto-save solo se connesso Drive E c'è un file aperto
        if (!window.libraryMgr?.currentFileId) return;
        if (!window.driveMgr?.isConnected()) { window.driveMgr?._checkExpiry(); return; }

        clearTimeout(this._timer);
        clearTimeout(this._retryTimer); // una nuova modifica programma già il proprio salvataggio
        this._setPending();
        this._timer = setTimeout(() => this._doSave(), this.DEBOUNCE_MS);
    }

    /** Blocca onDirty durante il caricamento lezione. */
    beginLoading() { this._loading = true; }
    endLoading()   { this._loading = false; }

    async _doSave() {
        if (this._saving) return;
        // A token scaduto overwriteCurrentLesson esce senza errore: qui sotto sarebbe
        // comparso «✓ Salvato su Drive» senza aver salvato nulla.
        if (!window.driveMgr?.isConnected()) {
            this._timer = null;
            this._clearBadges();
            window.driveMgr?._checkExpiry();
            return;
        }
        this._saving = true;
        this._timer  = null;
        this._setSaving();
        this._setProgress(0);
        try {
            // onProgress: percentuale REALE di byte inviati (via XMLHttpRequest, vedi
            // _uploadWithProgress) — così l'anello attorno all'icona Drive mostra a che
            // punto è arrivato l'invio invece di una semplice rotazione indeterminata
            // (richiesto da Fabio dopo un test dal vivo con connessione lenta, 11/07/2026).
            await window.libraryMgr.overwriteCurrentLesson(true, (frac) => this._setProgress(frac));
            this._setSaved();
            this._retryCount = 0;
        } catch (e) {
            console.warn('Auto-save fallito:', e);
            this._setError(); // mostra il badge rosso e programma da sola un nuovo tentativo
        } finally {
            this._saving = false;
        }
    }

    /** Aggiorna la percentuale (0..1) mostrata dall'anello di progresso attorno all'icona Drive. */
    _setProgress(fraction) {
        const w = this._getWrapper();
        if (!w) return;
        const pct = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
        w.style.setProperty('--save-progress', pct);
    }

    /** True se un salvataggio è in corso (blocca la chiusura). */
    isSaving() { return this._saving; }

    /** True se ci sono modifiche in attesa di salvataggio. */
    hasPending() { return this._timer !== null; }

    /** Salva subito, saltando i secondi di debounce rimasti (chiamato quando la
     * pagina sta per essere nascosta/ricaricata — non tocca il debounce normale). */
    flush() {
        if (this._timer) {
            clearTimeout(this._timer);
            this._timer = null;
            this._doSave();
        }
    }

    /** Cancella il timer e resetta lo stato (usato dopo caricamento lezione). */
    reset() {
        clearTimeout(this._timer);
        clearTimeout(this._retryTimer);
        this._timer       = null;
        this._saving      = false;
        this._retryCount  = 0;
        this._clearBadges(); // stato neutro, non è un errore: si usa anche dopo un caricamento lezione riuscito
    }

    /** Riprova subito il salvataggio, saltando l'attesa del backoff automatico —
     * chiamato quando Fabio tocca il badge rosso di errore. */
    retryNow() {
        clearTimeout(this._retryTimer);
        this._retryCount = 0;
        this._doSave();
    }

    /** Dopo un fallimento, riprova da sola con backoff crescente (10s, 20s, 30s...
     * fino a 60s), fino a un massimo di tentativi — così su una connessione che si
     * riprende da sola l'utente non deve fare nulla. Oltre il limite si ferma per non
     * martellare la rete all'infinito, ma il badge resta cliccabile per un tentativo
     * manuale (richiesto da Fabio 11/07/2026: "come faccio a farlo ritentare?"). */
    _scheduleRetry() {
        clearTimeout(this._retryTimer);
        this._retryCount = (this._retryCount || 0) + 1;
        if (this._retryCount > 8) return;
        const delayMs = Math.min(10000 * this._retryCount, 60000);
        this._retryTimer = setTimeout(() => {
            if (window.libraryMgr?.currentFileId) this._doSave();
        }, delayMs);
    }

    _getWrapper() {
        return document.getElementById('bottom-right-bar') ||
               document.getElementById('drive-fab-wrapper') ||
               document.getElementById('drive-fab')?.parentElement;
    }

    _setPending() {
        const w = this._getWrapper();
        if (!w) return;
        w.classList.remove('autosave-saving', 'autosave-saved', 'autosave-error');
        w.classList.add('autosave-pending');
    }
    _setSaving() {
        const w = this._getWrapper();
        if (!w) return;
        w.classList.remove('autosave-pending', 'autosave-saved', 'autosave-error');
        w.classList.add('autosave-saving');
    }
    _setSaved() {
        const w = this._getWrapper();
        if (!w) return;
        w.classList.remove('autosave-saving', 'autosave-pending', 'autosave-error');
        w.classList.add('autosave-saved');
        this._setBadge('✓', 'Salvato su Drive');
        // Rimuovi il checkmark dopo 4 secondi
        clearTimeout(this._savedTimer);
        this._savedTimer = setTimeout(() => w.classList.remove('autosave-saved'), 4000);
    }
    /** Stato di errore PERSISTENTE (non sparisce da solo) — badge rosso cliccabile
     * per riprovare subito, mentre in background _scheduleRetry() ritenta comunque. */
    _setError() {
        const w = this._getWrapper();
        if (!w) return;
        clearTimeout(this._savedTimer);
        w.classList.remove('autosave-saving', 'autosave-pending', 'autosave-saved');
        w.classList.add('autosave-error');
        this._setBadge('↻', 'Salvataggio non riuscito — tocca per riprovare subito');
        this._scheduleRetry();
    }
    /** Stato neutro (nessun badge visibile) — per il caricamento lezione, non è un errore. */
    _clearBadges() {
        const w = this._getWrapper();
        if (!w) return;
        clearTimeout(this._savedTimer);
        w.classList.remove('autosave-saving', 'autosave-pending', 'autosave-saved', 'autosave-error');
    }
    _setBadge(text, title) {
        const w = this._getWrapper();
        const badge = w?.querySelector('.autosave-badge');
        if (!badge) return;
        badge.textContent = text;
        badge.title = title;
    }
}

// Istanza globale (disponibile anche in app.js)
window.autoSaveMgr = new AutoSaveManager();

// Badge auto-save cliccabile: in stato di errore, un tocco riprova subito il
// salvataggio invece di aspettare il prossimo ritentativo automatico.
document.addEventListener('DOMContentLoaded', () => {
    const badge = document.querySelector('#bottom-right-bar .autosave-badge');
    badge?.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!document.getElementById('bottom-right-bar')?.classList.contains('autosave-error')) return;
        toast('Nuovo tentativo di salvataggio...', 'info');
        window.autoSaveMgr.retryNow();
    });
});

// Flush immediato quando la scheda viene nascosta (cambio tab, minimizzazione,
// reload, chiusura) — copre il caso in cui un F5 arrivi prima che i 3s di
// debounce siano scaduti (es. dopo Unregister SW per aggiornare l'app).
// Non interferisce con la fluidità della scrittura: scatta una sola volta,
// non durante il disegno.
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') window.autoSaveMgr.flush();
});
window.addEventListener('pagehide', () => window.autoSaveMgr.flush());


// =============================================================================
// SEZIONE 2 — LibraryManager
// Gestisce il pannello UI della libreria lezioni (struttura ad albero)
// =============================================================================

class LibraryManager {
    constructor(driveManager) {
        this.drive  = driveManager;
        this.panel  = document.getElementById('library-panel');
        this.treeEl = document.getElementById('library-tree');

        // Cartella correntemente selezionata per il salvataggio
        this.currentFolderId = null;

        // FileId dell'ultima lezione aperta/salvata (per ripristino posizione)
        this.currentFileId = null;

        // Cartelle espanse dall'utente: sopravvive al refresh (localStorage).
        // Default: CHIUSE — solo quelle che l'utente apre esplicitamente (o che
        // contengono la lezione corrente) vengono espanse.
        const _saved = JSON.parse(localStorage.getItem('eduboard-expanded-folders') || '[]');
        this._expandedFolders = new Set(_saved);

        // Cache ordini per cartella: { [folderId]: { orderId: string|null } }
        this._orderCache = {};

        // Cache indentazioni lezioni: { [folderId]: { fileId: 1 } }
        this._indentCache = {};

        // Vista «a strisce» (v2-128): contenitore accanto all'albero, che resta il ripiego
        this.strisceEl = document.getElementById('library-strisce');
        this._applicaVista();
        document.getElementById('library-vista')?.addEventListener('click', (e) => {
            const b = e.target.closest?.('[data-vista]');
            if (!b) return;
            e.stopPropagation();
            this._cambiaVista(b.dataset.vista);
        });
        this._initManiglia();
    }

    // ──────────────────────────────────────────────────────────────────────────
    // APERTURA / CHIUSURA
    // ──────────────────────────────────────────────────────────────────────────

    /** Persiste _expandedFolders in localStorage. */
    _saveExpandedFolders() {
        localStorage.setItem('eduboard-expanded-folders', JSON.stringify([...this._expandedFolders]));
    }

    toggle() {
        const isOpen = this.panel.classList.contains('open');
        if (isOpen) {
            this.panel.classList.remove('open');
        } else {
            this.panel.classList.add('open');
            const giaPronto = this._treeLoaded && this.treeEl?.hasChildNodes();
            this.refresh();
            // Evidenzia e centra la lezione corrente ogni volta che il pannello si apre.
            // Se l'albero è già in piedi si fa subito, così all'apertura la lezione è
            // già evidenziata e al centro; altrimenti ci pensano i retry interni.
            if (this.currentFileId) {
                if (giaPronto) this._highlightCurrentLesson();
                else setTimeout(() => this._highlightCurrentLesson(), 400);
            }
        }
    }

    close() {
        this.panel.classList.remove('open');
    }

    // ──────────────────────────────────────────────────────────────────────────
    // RENDER LOCK — previene rendering concorrenti che causano duplicazione
    // ──────────────────────────────────────────────────────────────────────────

    /** Annulla il background refresh in corso (se presente). */
    _cancelBackgroundRefresh() {
        this._bgRefreshToken = (this._bgRefreshToken || 0) + 1;
    }

    // ──────────────────────────────────────────────────────────────────────────
    // REFRESH — ricarica albero dal Drive
    // ──────────────────────────────────────────────────────────────────────────

    async refresh() {
        // Annulla qualsiasi background refresh in corso e acquisisci il lock
        this._cancelBackgroundRefresh();
        if (this._refreshLock) return; // già in corso: ignora chiamata doppia
        this._refreshLock = true;

        this._updateDriveStatus();
        const savedScroll = this.treeEl.scrollTop;

        // Se l'albero è già stato caricato almeno una volta, NON mostrare "Caricamento..."
        // — aggiorna in background senza disturbare l'utente.
        if (this._treeLoaded && this.treeEl.hasChildNodes()) {
            this._refreshLock = false;
            // ⚠️ 20/09/2026 — La libreria si carica UNA SOLA VOLTA (richiesta di Fabio).
            // Da qui in poi l'albero resta esattamente come lui l'ha lasciato: stesse
            // cartelle aperte, stessa posizione di scorrimento. Non si ricostruisce più
            // ad ogni riapertura, perché la ricostruzione ripartiva dalla cartella madre
            // riaprendo tutto a scatti e perdendo evidenziazione e scorrimento.
            // L'aggiornamento avviene solo quando è lui a modificare qualcosa
            // (nuova cartella / salva / duplica / elimina / sposta → _forceRefresh).
            return;
        }

        this.panel.classList.remove('lib-strisce-pronta'); // caricamento/«Connetti»/errori si vedono nell'albero
        this.treeEl.innerHTML = '<div class="tree-loading">Caricamento...</div>';

        if (!this.drive.isConnected()) {
            this.treeEl.innerHTML = `
                <div class="tree-empty">
                    <p>Connetti Google Drive per usare la libreria.</p>
                    <button class="tree-connect-btn" id="tree-connect-btn">Connetti Drive</button>
                </div>`;
            document.getElementById('tree-connect-btn')?.addEventListener('click', () => this._connectAndRefresh());
            this._refreshLock = false; // rilascia lock — permette nuovo refresh dopo connessione
            return;
        }

        const CACHE_KEY = 'eduboard-lib-cache';
        const CACHE_TTL = 600000; // 10 minuti

        // Controlla cache localStorage
        const _renderFromData = async () => {
            await this.drive._ensureLessonsFolder();
            this._aggiornaStrisce(); // in parallelo all'albero; non lancia mai
            this.treeEl.innerHTML = '';
            await this._renderCompleto(this.treeEl);
            if (!this.treeEl.hasChildNodes()) {
                this.treeEl.innerHTML = '<div class="tree-empty">Nessuna lezione salvata.</div>';
            }
            if (this.currentFileId) {
                // L'albero ora è completo: si può evidenziare e centrare subito.
                this._highlightCurrentLesson();
            } else {
                this.treeEl.scrollTop = savedScroll;
            }
        };

        // Leggi cache
        let cached = null;
        try {
            const raw = localStorage.getItem(CACHE_KEY);
            if (raw) cached = JSON.parse(raw);
        } catch (_) {}

        const cacheValid = cached && (Date.now() - cached.ts < CACHE_TTL);

        if (cacheValid) {
            // Renderizza subito da cache, poi aggiorna da Drive in background
            try {
                await _renderFromData();
                this._treeLoaded = true;
            } catch (err) {
                this.treeEl.innerHTML = `<div class="tree-empty tree-error">Errore: ${err.message}</div>`;
            }
            // Rilascia lock PRIMA del background refresh (così se refresh() è richiamata
            // durante il background refresh, partirà una nuova sequenza da capo)
            this._refreshLock = false;
            // Aggiornamento background silenzioso — aggiorna cache e re-render
            this._backgroundRefresh(CACHE_KEY, savedScroll);
        } else {
            // Cache mancante o scaduta: fetch Drive normalmente
            try {
                await _renderFromData();
                this._treeLoaded = true;
                // Salva in cache dopo render riuscito
                try {
                    localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now() }));
                } catch (_) {}
            } catch (err) {
                this.treeEl.innerHTML = `<div class="tree-empty tree-error">Errore: ${err.message}</div>`;
            }
            this._refreshLock = false;
        }
    }

    /** Forza refresh dopo salva/elimina/rinomina/sposta.
     *  Se il pannello è aperto con contenuto, aggiorna silenziosamente senza "Caricamento...".
     *  Se il pannello è chiuso, invalida lo stato così il prossimo open caricherà dati freschi. */
    _forceRefresh() {
        if (this.panel.classList.contains('open') && this.treeEl.hasChildNodes()) {
            // Pannello aperto: aggiornamento silenzioso senza spinner
            this._lastBgRefresh = 0; // qui sì: serve vedere subito il cambiamento
            const savedScroll = this.treeEl.scrollTop || 0;
            this._backgroundRefresh('eduboard-lib-cache', savedScroll);
        }
        // ⚠️ A pannello CHIUSO il cooldown NON si azzera più (20/09/2026).
        // Prima si azzerava sempre, e siccome il salvataggio automatico chiama questa
        // funzione di continuo, ogni riapertura della libreria ripartiva con un
        // ricostruzione completa dell'albero: si vedeva ricaricare tutto da capo e si
        // perdevano evidenziazione e posizione di scorrimento (segnalato da Fabio).
        // Ora la riapertura mostra l'albero già pronto, e l'aggiornamento dal Drive
        // avviene in silenzio quando il cooldown di 3 minuti è passato.
        // NON resettare _treeLoaded quando il pannello è chiuso:
        // il DOM dell'albero persiste ed è riutilizzabile — alla riapertura
        // mostra l'albero esistente immediatamente (zero flash) e fa bg refresh.
    }

    /** renderTree che attende anche l'apertura di tutte le cartelle espanse, così
     *  l'albero entra nel DOM già completo: niente apertura "a scatti" e lo
     *  scorrimento ripristinato dopo lo scambio resta quello giusto, perché
     *  l'altezza del contenuto non cambia più dopo. */
    async _renderCompleto(container) {
        this._attendiEspansioni = true;
        this._espansioniInCorso = [];
        try {
            await this.renderTree(this.drive.lessonsFolderId, container, 0);
            // Ogni espansione può aggiungerne altre annidate mentre si risolve:
            // si continua finché la coda non è vuota (con un limite di sicurezza).
            for (let giro = 0; giro < 12 && this._espansioniInCorso.length; giro++) {
                const inCoda = this._espansioniInCorso;
                this._espansioniInCorso = [];
                await Promise.all(inCoda);
            }
        } finally {
            this._attendiEspansioni = false;
            this._espansioniInCorso = [];
        }
    }

    /** Aggiornamento silenzioso da Drive in background dopo render da cache. */
    async _backgroundRefresh(cacheKey, savedScroll) {
        // Non fare background refresh se è già stato fatto da meno di 3 minuti
        // (evita flash visivo ad ogni apertura del pannello)
        const lastBg = this._lastBgRefresh || 0;
        if (Date.now() - lastBg < 3 * 60 * 1000) return;
        this._lastBgRefresh = Date.now();

        // Cattura il token corrente: se refresh() viene chiamata di nuovo, il token cambia
        // e questo background refresh si fermerà prima di sovrascrivere il nuovo render.
        const myToken = this._bgRefreshToken || 0;
        try {
            await this.drive._ensureLessonsFolder();
            // Controlla se siamo stati annullati (nuovo refresh partito)
            if ((this._bgRefreshToken || 0) !== myToken) return;
            // Render in container temporaneo: l'albero corrente rimane visibile
            // mentre si scaricano i dati da Drive — zero flash/collasso.
            const tmpContainer = document.createElement('div');
            await this._renderCompleto(tmpContainer);
            if ((this._bgRefreshToken || 0) !== myToken) return; // annullato durante renderTree
            const scrollPos = this.treeEl.scrollTop;
            if (!tmpContainer.hasChildNodes()) {
                this.treeEl.innerHTML = '<div class="tree-empty">Nessuna lezione salvata.</div>';
            } else {
                this.treeEl.innerHTML = '';
                while (tmpContainer.firstChild) this.treeEl.appendChild(tmpContainer.firstChild);
                this.treeEl.scrollTop = scrollPos;
            }
            this._treeLoaded = true;
            this._aggiornaStrisce(); // stessa ricostruzione silenziosa anche per le strisce
            // Aggiorna timestamp cache dopo fetch riuscito
            try {
                localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now() }));
            } catch (_) {}
            if (this.currentFileId) {
                setTimeout(() => this._highlightCurrentLesson(), 200);
            } else {
                this.treeEl.scrollTop = savedScroll;
            }
        } catch (_) {
            // Background refresh fallito: nessun messaggio (la cache è già mostrata)
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // EVIDENZIA LEZIONE CORRENTE
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Dopo il render dell'albero, cerca il file con currentFileId,
     * lo evidenzia con la classe lesson-item--active, espande le cartelle
     * genitrici e fa scroll fino all'elemento.
     * Se il file non è ancora nel DOM (cartella non caricata), espande tutto l'albero e riprova.
     */
    async _highlightCurrentLesson(retries = 3) {
        if (!this.currentFileId) return;
        this._evidenziaInStrisce(); // vista a strisce: solo se la lezione è nella cartella mostrata
        const panel = this.treeEl;
        if (!panel) return;
        panel.querySelectorAll('.lesson-item--active').forEach(el => el.classList.remove('lesson-item--active'));
        // Prima prova: cerca nel DOM già caricato
        if (this._applyHighlight(panel)) return;
        // Non trovato: le cartelle async potrebbero non essere ancora nel DOM.
        if (retries > 0) {
            setTimeout(() => this._highlightCurrentLesson(retries - 1), 400);
            return;
        }
        // ⚠️ 20/09/2026 — Qui prima si chiamava _forceExpandAll, che apriva TUTTE le
        // cartelle dell'albero una dopo l'altra: era questo a far sembrare che la
        // libreria si "riaprisse tutta da capo" (segnalato da Fabio). Ora si apre solo
        // il percorso che porta alla lezione corrente, e nient'altro.
        await this._espandiVersoLezione(panel);
        this._applyHighlight(panel);
    }

    /** Apre SOLO le cartelle che contengono la lezione corrente, risalendo la catena
     *  dei genitori su Drive. Se qualcosa non riesce, non apre nulla. */
    async _espandiVersoLezione(panel) {
        try {
            const radice = this.drive.lessonsFolderId;
            if (!radice) return;
            // Risali la catena: lezione → cartella → ... → cartella radice
            const catena = [];
            let id = this.currentFileId;
            for (let salto = 0; salto < 10; salto++) {
                const meta = await this.drive._apiFetch(
                    `https://www.googleapis.com/drive/v3/files/${id}?fields=parents`
                );
                const padre = meta?.parents?.[0];
                if (!padre || padre === radice) break;
                catena.unshift(padre);
                id = padre;
            }
            if (!catena.length) return;
            // Apri dall'alto verso il basso: ogni cartella va caricata prima di
            // poter trovare nel DOM la sua sottocartella.
            for (const [livello, folderId] of catena.entries()) {
                this._expandedFolders.add(folderId);
                const sub = panel.querySelector(`.tree-subtree[data-folder-id="${folderId}"]`);
                if (!sub) continue;
                sub.style.display = 'block';
                const riga = sub.previousElementSibling;
                const icona = riga?.querySelector('.tree-icon');
                if (icona) icona.textContent = '📂';
                if (sub.dataset.loaded === 'false') {
                    sub.dataset.loaded = 'true';
                    sub.innerHTML = '';
                    await this.renderTree(folderId, sub, livello + 1);
                }
            }
            this._saveExpandedFolders();
        } catch (_) {
            // Nessun percorso trovato: meglio non evidenziare che aprire tutto.
        }
    }

    /** Cerca currentFileId nel DOM, applica l'highlight e apre i folder genitori. Ritorna true se trovato. */
    _applyHighlight(panel) {
        let found = false;
        panel.querySelectorAll('[data-file-id]').forEach(item => {
            if (item.dataset.fileId !== this.currentFileId) return;
            item.classList.add('lesson-item--active');
            // Rendi visibili tutti i tree-subtree antenati
            let p = item.parentElement;
            while (p && p !== panel) {
                if (p.classList.contains('tree-subtree')) {
                    p.style.display = 'block';
                    const folderRow = p.previousElementSibling;
                    if (folderRow) {
                        const icon = folderRow.querySelector('.tree-icon');
                        if (icon) icon.textContent = '📂';
                    }
                    // Assicura che la cartella genitore risulti espansa
                    const fid = p.dataset.folderId;
                    if (fid) { this._expandedFolders.add(fid); this._saveExpandedFolders(); }
                }
                p = p.parentElement;
            }
            // Centratura immediata (non "smooth"): all'apertura della libreria la
            // lezione deve risultare già al centro, senza vederla scorrere.
            setTimeout(() => item.scrollIntoView({ block: 'center', behavior: 'auto' }), 60);
            found = true;
        });
        return found;
    }

    /** Espande forzatamente tutti i tree-subtree non ancora caricati (data-loaded="false") in tutto l'albero. */
    async _forceExpandAll(panel) {
        // Itera finché ci sono nodi da caricare (le cartelle appena caricate possono avere altri nodi figli)
        let safety = 0;
        while (safety++ < 10) {
            const unloaded = [...panel.querySelectorAll('.tree-subtree[data-loaded="false"]')];
            if (!unloaded.length) break;
            for (const sub of unloaded) {
                const folderId = sub.dataset.folderId;
                if (!folderId) continue;
                sub.dataset.loaded = 'true';
                sub.style.display = 'block';
                sub.innerHTML = '';
                try {
                    await this.renderTree(folderId, sub, 1);
                } catch (_) {}
            }
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // VISTA A STRISCE (v2-128) — alternativa all'albero, che resta intatto e si
    // costruisce comunque in #library-tree (nascosto finché le strisce sono pronte).
    // Una CARTELLA CORRENTE (percorso = [{id, nome}] sotto la cartella Lezioni):
    // in alto il percorso, sul lato esterno le cartelle sorelle come linguette,
    // accanto il contenuto, costruito con lo stesso renderTree dell'albero.
    // ──────────────────────────────────────────────────────────────────────────

    _vistaStrisce() {
        try { return localStorage.getItem('eduboard-lib-vista') !== 'albero'; } catch (_) { return true; }
    }

    _applicaVista() {
        const strisce = this._vistaStrisce();
        this.panel?.classList.toggle('lib-strisce', strisce);
        document.querySelectorAll('#library-vista [data-vista]').forEach(b =>
            b.setAttribute('aria-pressed', String((b.dataset.vista === 'strisce') === strisce)));
    }

    _cambiaVista(vista) {
        try { localStorage.setItem('eduboard-lib-vista', vista === 'albero' ? 'albero' : 'strisce'); } catch (_) {}
        this._applicaVista();
        // l'albero è già pronto sotto; le strisce si (ri)costruiscono restando visibili
        if (this._vistaStrisce()) this._aggiornaStrisce(); // a Drive scollegato non fa nulla
        else if (this.currentFileId && this._treeLoaded) this._highlightCurrentLesson();
    }

    /** Percorso memorizzato per account (l'email entra nella chiave). null = niente salvato. */
    _chiavePercorso() { return 'eduboard-lib-percorso:' + (this.drive?.userEmail || ''); }

    _leggiPercorso() {
        try {
            const v = JSON.parse(localStorage.getItem(this._chiavePercorso()) || 'null');
            return Array.isArray(v) ? LibraryManager._pulisciPercorso(v) : null;
        } catch (_) { return null; }
    }

    static _pulisciPercorso(v) {
        return (Array.isArray(v) ? v : []).filter(x => x && x.id).slice(0, 12)
            .map(x => ({ id: String(x.id), nome: String(x.nome || '') }));
    }

    /** Salva il percorso nel browser e (con un ritardo, per non scrivere a ogni clic) in _prefs.json. */
    _salvaPercorso(percorso, suDrive = true) {
        const pulito = LibraryManager._pulisciPercorso(percorso);
        try { localStorage.setItem(this._chiavePercorso(), JSON.stringify(pulito)); } catch (_) {}
        clearTimeout(this._percorsoTimer);
        if (!suDrive) return;
        const email = this.drive?.userEmail || '';
        this._percorsoTimer = setTimeout(() => {
            if ((this.drive?.userEmail || '') === email) this._scriviPercorsoSuDrive(pulito);
        }, 2000);
    }

    /** Scrittura immediata del campo 'percorso' in _prefs.json (stesso merge di _savePrefs). */
    _scriviPercorsoSuDrive(percorso) {
        return Promise.resolve(this.drive?._savePrefs?.({ percorso })).catch(() => {});
    }

    /** Controlla il percorso dall'alto (un elenco cartelle per livello, in parallelo):
     *  si ferma alla prima cartella che non c'è più e aggiorna i nomi.
     *  incerto = un elenco non si è potuto leggere (rete): il troncamento non va memorizzato. */
    async _validaPercorso(percorso) {
        const p = LibraryManager._pulisciPercorso(percorso);
        const genitori = [this.drive.lessonsFolderId, ...p.slice(0, -1).map(x => x.id)];
        const esiti = await Promise.allSettled(genitori.map(id => this.drive.listFolders(id)));
        if (esiti[0].status === 'rejected') throw esiti[0].reason;
        let n = 0, incerto = false;
        for (; n < p.length; n++) {
            if (esiti[n].status === 'rejected') { incerto = true; break; }
            const c = esiti[n].value.find(f => f.id === p[n].id);
            if (!c) break;
            p[n] = { id: c.id, nome: c.name };
        }
        return { percorso: p.slice(0, n), fratelli: n ? esiti[n - 1].value : [], incerto };
    }

    /** Ricostruisce la vista a strisce (silenziosa: la vecchia resta a schermo fino alla nuova).
     *  Ritorna il contenitore del contenuto, o null (vista albero, superata da un'altra, errore).
     *  Con lancia=true gli errori risalgono a chi ha chiamato (navigazione dell'utente). */
    async _aggiornaStrisce(percorso = null, lancia = false) {
        if (!this.strisceEl || !this._vistaStrisce()) return null;
        const tok = this._strisceTok = (this._strisceTok || 0) + 1;
        try {
            if (!this.drive.isConnected()) return null;
            await this.drive._ensureLessonsFolder();
            let richiesto = percorso || this._leggiPercorso();
            if (!richiesto) {
                // niente su questo dispositivo: quello scritto su Drive (altro dispositivo)
                const prefs = await this.drive._getPrefs();
                richiesto = LibraryManager._pulisciPercorso(prefs?.percorso);
            }
            const { percorso: p, fratelli, incerto } = await this._validaPercorso(richiesto);
            if (tok !== this._strisceTok) return null;
            const { interno, main } = await this._costruisciStrisce(p, fratelli);
            if (tok !== this._strisceTok) return null;
            this.strisceEl.innerHTML = '';
            this.strisceEl.appendChild(interno);
            this.panel.classList.add('lib-strisce-pronta');
            // «+ Cartella» crea nella cartella mostrata anche dopo ripristino/«segui lezione»
            // (_puntoSelezionato invece resta solo per le azioni dell'utente)
            this.currentFolderId = main._cartellaId;
            if (!incerto && JSON.stringify(p) !== JSON.stringify(LibraryManager._pulisciPercorso(richiesto))) {
                this._salvaPercorso(p); // cartella sparita/rinominata: si ricorda quella valida
            }
            if (this.currentFileId) this._evidenziaInStrisce();
            return main;
        } catch (err) {
            if (lancia && tok === this._strisceTok) throw err;
            console.warn('[EduBoard] vista a strisce:', err?.message || err);
            return null;
        }
    }

    /** DOM della vista: percorso, linguette delle sorelle, contenuto (via renderTree). */
    async _costruisciStrisce(p, fratelli) {
        const radice = { id: this.drive.lessonsFolderId, nome: 'Libreria' };
        const corrente = p.length ? p[p.length - 1] : radice;
        const interno = document.createElement('div');
        interno.className = 'lib-strisce-interno';

        // Percorso: antenati cliccabili (si risale, senza salto), corrente in grassetto
        const briciole = document.createElement('div');
        briciole.className = 'lib-strisce-percorso';
        const livelli = [radice, ...p];
        livelli.forEach((liv, i) => {
            if (i === livelli.length - 1) {
                const b = document.createElement('b');
                b.dataset.id = liv.id;
                b.textContent = liv.nome;
                briciole.appendChild(b);
                return;
            }
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.dataset.id = liv.id;
            btn.textContent = liv.nome;
            btn.title = liv.nome;
            btn.addEventListener('click', (e) => { e.stopPropagation(); this._vaiAlPercorso(p.slice(0, i)); });
            const sep = document.createElement('i');
            sep.textContent = '›';
            briciole.append(btn, sep);
        });

        const corpo = document.createElement('div');
        corpo.className = 'lib-strisce-corpo';
        const colore = (id) => {
            const c = localStorage.getItem('folder-color-' + id) || null;
            return c && /^#[0-9a-f]{6}$/i.test(c) ? c : null;
        };
        // Linguette: le cartelle sorelle della corrente (stesso genitore)
        if (p.length) {
            const colonna = document.createElement('div');
            colonna.className = 'lib-strisce-linguette';
            for (const f of fratelli) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'lib-striscia';
                btn.dataset.id = f.id;
                btn.textContent = f.name;
                btn.title = f.name;
                const c = colore(f.id);
                if (c) {
                    btn.style.setProperty('--lib-colore', c);
                    btn.style.setProperty('--lib-fondo', _hexToRgba(c, 0.30));
                    btn.style.setProperty('--lib-fondo-on', _hexToRgba(c, 0.55));
                }
                if (f.id === corrente.id) btn.setAttribute('aria-current', 'true');
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    if (f.id === corrente.id) return;
                    this._vaiAlPercorso([...p.slice(0, -1), { id: f.id, nome: f.name }], true);
                });
                colonna.appendChild(btn);
            }
            corpo.appendChild(colonna);
        }

        // Contenuto: le stesse righe dell'albero (rinomina, elimina, colori, ordine, indent, DnD)
        const main = document.createElement('div');
        main.className = 'lib-strisce-contenuto';
        main._percorso = p;           // segno per renderTree: qui la riga cartella fa entrare
        main._cartellaId = corrente.id;
        const cc = colore(corrente.id);
        if (cc) main.style.setProperty('--lib-colore', cc);
        corpo.appendChild(main);
        interno.append(briciole, corpo);

        await this.renderTree(corrente.id, main, 0);
        if (!main.children.length) main.innerHTML = '<div class="tree-empty">Cartella vuota</div>';
        return { interno, main };
    }

    /** Azione dell'utente nella vista a strisce: va alla cartella in fondo a `nuovo`.
     *  salta=true (linguetta o riga cartella): riapre l'ultima lezione usata lì. */
    async _vaiAlPercorso(nuovo, salta = false) {
        const prima = this._leggiPercorso();
        const corrente = nuovo.length ? nuovo[nuovo.length - 1].id : this.drive.lessonsFolderId;
        // come _selectFolder: «+ Cartella» e «Salva» lavorano nella cartella corrente
        this.currentFolderId = corrente;
        this._puntoSelezionato = { folderId: corrente, fileId: null };
        const punto = this._puntoSelezionato;
        this._salvaPercorso(nuovo);
        this.strisceEl?.classList.add('lib-strisce--attesa');
        try {
            const main = await this._aggiornaStrisce(nuovo, true);
            // superata da un'altra costruzione, o l'utente ha già toccato altro: niente salto
            if (!main || this._puntoSelezionato !== punto) return;
            if (main._cartellaId !== corrente) {
                // cartella non più esistente: si è risaliti al primo antenato valido
                this.currentFolderId = main._cartellaId;
                this._puntoSelezionato = { folderId: main._cartellaId, fileId: null };
                return;
            }
            if (salta) this._saltaAlSegnaposto(corrente, main).catch(() => {});
        } catch (err) {
            this._salvaPercorso(prima || [], false);
            toast('Non riesco ad aprire la cartella: ' + (err?.message || err), 'error');
        } finally {
            this.strisceEl?.classList.remove('lib-strisce--attesa');
        }
    }

    /** Evidenzia la lezione corrente nel contenuto delle strisce, se c'è. */
    _evidenziaInStrisce() {
        const el = this.strisceEl;
        if (!el?.querySelectorAll) return;
        el.querySelectorAll('.lesson-item--active').forEach(x => x.classList.remove('lesson-item--active'));
        const riga = this.currentFileId && el.querySelector(`.tree-item.lesson[data-file-id="${this.currentFileId}"]`);
        if (!riga) return;
        riga.classList.add('lesson-item--active');
        setTimeout(() => riga.scrollIntoView?.({ block: 'nearest', behavior: 'auto' }), 60);
    }

    /** Rinomina senza ricostruire: riga del contenuto, linguetta, percorso e percorso memorizzato. */
    _rinominaInStrisce(id, nome) {
        try {
            const el = this.strisceEl;
            if (!el?.querySelector) return;
            const riga = el.querySelector(`.tree-item[data-file-id="${id}"], .tree-item.folder[data-folder-id="${id}"]`);
            const et = riga?.querySelector('.tree-label');
            if (et) et.textContent = nome;
            if (riga?._entry) riga._entry.name = nome;
            el.querySelectorAll(`.lib-striscia[data-id="${id}"], .lib-strisce-percorso [data-id="${id}"]`).forEach(b => {
                b.textContent = nome;
                if (b.title) b.title = nome;
            });
            const perc = this._leggiPercorso();
            if (perc?.some(x => x.id === id)) this._salvaPercorso(perc.map(x => x.id === id ? { id, nome } : x));
        } catch (_) {}
    }

    /** Lezione aperta fuori dalla cartella mostrata (es. apertura automatica del mattino):
     *  il percorso la segue risalendo i genitori su Drive (al massimo 10 livelli).
     *  Mai salto, mai _puntoSelezionato. Se l'utente nel frattempo naviga, vince lui. */
    async _seguiCartellaLezione(fileId) {
        try {
            if (!this.strisceEl?.querySelector || !this._vistaStrisce()) return;
            if (this.strisceEl.querySelector(`.lib-strisce-contenuto > .tree-item.lesson[data-file-id="${fileId}"]`)) return;
            const radice = this.drive.lessonsFolderId;
            if (!radice) return;
            const prima = JSON.stringify(this._leggiPercorso());
            const catena = [];
            let meta = await this.drive._apiFetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=parents`);
            let arrivato = false;
            for (let salto = 0; salto < 10; salto++) {
                const padre = meta?.parents?.[0];
                if (!padre) break;
                if (padre === radice) { arrivato = true; break; }
                meta = await this.drive._apiFetch(`https://www.googleapis.com/drive/v3/files/${padre}?fields=name,parents`);
                catena.unshift({ id: padre, nome: meta?.name || '' });
            }
            if (!arrivato) return; // fuori dalla libreria: il percorso resta quello memorizzato
            if (this.currentFileId !== fileId || JSON.stringify(this._leggiPercorso()) !== prima) return;
            if (JSON.stringify(catena) === prima && this.panel?.classList.contains('lib-strisce-pronta')) return;
            this._salvaPercorso(catena);
            this._aggiornaStrisce(); // supera un'eventuale costruzione in corso col percorso vecchio
        } catch (_) {}
    }

    // ── Maniglia di ridimensionamento del pannello (entrambe le viste) ──

    static _limitaLarghezza(w, schermo) {
        const max = Math.max(250, Math.min(620, Math.floor(schermo * 0.9)));
        return Math.round(Math.max(250, Math.min(max, w)));
    }

    _larghezzaPredefinita() {
        this.panel?.style.removeProperty('--lib-larghezza');
        try { localStorage.removeItem('eduboard-lib-larghezza'); } catch (_) {}
    }

    _initManiglia() {
        const m = document.getElementById('library-maniglia');
        const panel = this.panel;
        if (!m || !panel || !m.addEventListener) return;
        try {
            const salvata = parseInt(localStorage.getItem('eduboard-lib-larghezza') || '', 10);
            if (salvata > 0) panel.style.setProperty('--lib-larghezza', LibraryManager._limitaLarghezza(salvata, window.innerWidth) + 'px');
        } catch (_) {}
        let x0 = 0, w0 = 0, attivo = false, mosso = false, ultimoTocco = 0;
        m.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            try { m.setPointerCapture(e.pointerId); } catch (_) {}
            attivo = true; mosso = false;
            x0 = e.clientX;
            w0 = panel.getBoundingClientRect().width;
            m.classList.add('attiva');
        });
        m.addEventListener('pointermove', (e) => {
            if (!attivo) return;
            const dx = e.clientX - x0;
            if (!mosso && Math.abs(dx) < 4) return;
            mosso = true;
            // il pannello a destra si allarga trascinando verso sinistra
            const w = LibraryManager._limitaLarghezza(panel.classList.contains('from-right') ? w0 - dx : w0 + dx, window.innerWidth);
            panel.style.setProperty('--lib-larghezza', w + 'px');
        });
        const fine = (e) => {
            if (!attivo) return;
            attivo = false;
            m.classList.remove('attiva');
            if (mosso) {
                const w = parseInt(panel.style.getPropertyValue('--lib-larghezza'), 10);
                if (w > 0) { try { localStorage.setItem('eduboard-lib-larghezza', String(w)); } catch (_) {} }
                ultimoTocco = 0;
                return;
            }
            // doppio tocco (dito/penna, dove dblclick non sempre arriva) = larghezza di partenza
            const ora = Date.now();
            if (e.type === 'pointerup' && ora - ultimoTocco < 400) { this._larghezzaPredefinita(); ultimoTocco = 0; }
            else ultimoTocco = e.type === 'pointerup' ? ora : 0;
        };
        m.addEventListener('pointerup', fine);
        m.addEventListener('pointercancel', fine);
        m.addEventListener('dblclick', (e) => { e.stopPropagation(); this._larghezzaPredefinita(); });
    }

    // ──────────────────────────────────────────────────────────────────────────
    // RENDER ALBERO RICORSIVO
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Renderizza la struttura ad albero (cartelle + file) in modo ricorsivo.
     * @param {string}      parentId  - ID cartella Drive da cui partire
     * @param {HTMLElement} container - elemento DOM in cui appendere
     * @param {number}      depth     - profondità corrente (per indentazione)
     */
    async renderTree(parentId, container, depth = 0) {
        // Token anti-duplicazione: se una renderTree più recente parte sullo stesso
        // container prima che questa finisca l'await Drive, questa si annulla.
        const token = (container._rt = (container._rt || 0) + 1);

        const [folders, rawFiles, orderData] = await Promise.all([
            this.drive.listFolders(parentId),
            this.drive.listLessons(parentId),
            this._loadOrder(parentId)
        ]);

        // Render annullato da una chiamata più recente sullo stesso container
        if (container._rt !== token) return;

        // Filtra il file di controllo ordine e applica ordine personalizzato
        this._orderCache[parentId] = { orderId: orderData.orderId };
        const files = this._applyOrder(
            rawFiles.filter(f => f.name !== '_order.json'),
            orderData.order
        );

        // --- Cartelle ---
        for (const folder of folders) {
            const item = this._createTreeItem('folder', '📁', folder.name, 0, depth);
            container.appendChild(item);

            // Stile linguetta colorata
            const folderColor = localStorage.getItem('folder-color-' + folder.id) || null;
            this._applyFolderTabStyle(item, folderColor);
            item.dataset.folderId = folder.id;

            // Cerchietto colore cartella
            const colorDot = this._createColorDot(folder.id, item);
            // Inserisci il dot prima dell'icona cartella
            item.insertBefore(colorDot, item.firstChild);

            // Sottocartella collassabile
            const subContainer = document.createElement('div');
            subContainer.className = 'tree-subtree';
            subContainer.style.display = 'none';
            subContainer.dataset.loaded = 'false';
            subContainer.dataset.folderId = folder.id; // usato da _forceExpandAll per highlight lezione
            container.appendChild(subContainer);

            // Helper per espandere la cartella (usato sia dal click che dall'auto-restore)
            const expandFolder = async () => {
                const iconEl = item.querySelector('.tree-icon');
                subContainer.style.display = 'block';
                if (iconEl) iconEl.textContent = '📂';
                if (subContainer.dataset.loaded === 'false') {
                    subContainer.dataset.loaded = 'true';
                    subContainer.innerHTML = `<div class="tree-loading">⏳ Caricamento...</div>`;
                    try {
                        subContainer.innerHTML = '';
                        await this.renderTree(folder.id, subContainer, depth + 1);
                        if (!subContainer.children.length) {
                            subContainer.innerHTML = `<div class="tree-empty" style="font-size:0.78rem;color:var(--text-muted)">Cartella vuota</div>`;
                        }
                    } catch (err) {
                        subContainer.innerHTML = `<div class="tree-empty" style="color:#ef4444">Errore: ${err.message}</div>`;
                    }
                }
            };

            // Click su TUTTA la riga cartella → espandi/collassa + seleziona
            item.addEventListener('click', async (e) => {
                e.stopPropagation();
                // vista a strisce: la riga cartella fa ENTRARE nella cartella, non la espande
                if (container._percorso) { this._vaiAlPercorso([...container._percorso, { id: folder.id, nome: folder.name }], true); return; }
                this._selectFolder(folder.id, item);

                const isOpen = subContainer.style.display !== 'none';
                if (isOpen) {
                    subContainer.style.display = 'none';
                    const iconEl = item.querySelector('.tree-icon');
                    if (iconEl) iconEl.textContent = '📁';
                    this._expandedFolders.delete(folder.id); // utente ha chiuso
                    this._saveExpandedFolders();
                } else {
                    this._expandedFolders.add(folder.id); // utente ha aperto
                    this._saveExpandedFolders();
                    await expandFolder();
                    // solo all'apertura fatta dall'utente: riapre l'ultima lezione di questa cartella
                    this._saltaAlSegnaposto(folder.id, subContainer).catch(() => {});
                }
            });

            // Espandi solo le cartelle che l'utente ha aperto esplicitamente.
            if (!container._percorso && this._expandedFolders.has(folder.id)) { // mai nelle strisce
                const espansione = expandFolder(); // non awaita per non bloccare il render iniziale
                // Durante una ricostruzione silenziosa invece serve aspettarle tutte,
                // altrimenti l'albero viene messo a schermo ancora incompleto e si vede
                // aprirsi una cartella per volta (vedi _renderCompleto, 20/09/2026).
                if (this._attendiEspansioni) this._espansioniInCorso.push(espansione);
            }

            // Pulsanti contestuali cartella (rinomina/elimina) — stopPropagation interno
            this._addContextButtons(item, folder, 'folder');

            // Drag-and-drop — questa cartella è sia draggable che drop target
            this._makeDraggable(item, folder.id, parentId, folder.name, 'folder');
            this._makeDropTarget(item, subContainer, folder.id);
        }

        // Cache indentazioni per questa cartella
        if (!this._indentCache) this._indentCache = {};
        this._indentCache[parentId] = orderData.indents || {};

        // --- File lezioni ---
        for (const file of files) {
            const name   = file.name.replace(/\.json$/, '');
            const indent = orderData.indents?.[file.id] || 0;
            const item   = this._createTreeItem('lesson', '📄', name, indent, depth + 1);
            item.dataset.fileId   = file.id;
            item.dataset.folderId = parentId;
            item.dataset.indent   = indent;
            if (indent > 0) item.classList.add('lesson-indented');
            container.appendChild(item);

            // Click su file: apre la lezione
            item.addEventListener('click', (e) => {
                e.stopPropagation();
                this._puntoSelezionato = { folderId: parentId, fileId: file.id };
                this.openLesson(file.id, file.name);
            });

            this._addContextButtons(item, { id: file.id, name }, 'lesson');

            // Pulsante indent/dedent: ↳ = rendi sotto-lezione, ↑ = riporta al livello
            const _actEl = item.querySelector('.tree-actions');
            const _indBtn = document.createElement('button');
            _indBtn.className = 'tree-btn';
            _indBtn.dataset.action = 'indent';
            _indBtn.title  = indent > 0 ? 'Riporta al livello principale' : 'Rendi sotto-lezione';
            _indBtn.textContent = indent > 0 ? '↑' : '↳';
            _actEl.insertBefore(_indBtn, _actEl.firstChild);
            _indBtn.addEventListener('click', async e => {
                e.stopPropagation();
                const cur  = parseInt(item.dataset.indent || '0');
                const next = cur === 0 ? 1 : 0;
                item.dataset.indent = next;
                if (next > 0) { item.classList.add('lesson-indented');    _indBtn.textContent = '↑'; _indBtn.title = 'Riporta al livello principale'; }
                else          { item.classList.remove('lesson-indented'); _indBtn.textContent = '↳'; _indBtn.title = 'Rendi sotto-lezione'; }
                if (!this._indentCache[parentId]) this._indentCache[parentId] = {};
                this._indentCache[parentId][file.id] = next;
                const order = [...container.querySelectorAll(`.tree-item.lesson[data-folder-id="${parentId}"]`)]
                    .map(el => el.dataset.fileId);
                await this._saveOrder(parentId, order, this._indentCache[parentId]);
            });

            // Drag-and-drop spostamento cartella
            this._makeDraggable(item, file.id, parentId, file.name, 'lesson');

            // Drag handle per riordino nella stessa cartella
            this._attachReorderHandle(item, file.id, parentId, container);

            // Swipe orizzontale → indent/dedent visivo (stile OneNote)
            let _swX = 0, _swY = 0, _swOk = false, _swPid = -1;
            item.addEventListener('pointerdown', e => {
                if (e.target.classList.contains('drag-handle')) return;
                if (e.target.closest('.tree-actions')) return;
                _swX = e.clientX; _swY = e.clientY; _swOk = true; _swPid = e.pointerId;
                // Pointer capture: garantisce pointerup anche se il dito esce dall'elemento
                try { item.setPointerCapture(e.pointerId); } catch(_) {}
            });
            item.addEventListener('pointerup', async e => {
                if (!_swOk || e.pointerId !== _swPid) return;
                _swOk = false;
                try { item.releasePointerCapture(e.pointerId); } catch(_) {}
                const dx = e.clientX - _swX, dy = e.clientY - _swY;
                if (Math.abs(dx) < 25 || Math.abs(dy) > 35) return; // soglia 25px
                // Previeni il click che aprirebbe la lezione
                item.addEventListener('click', ev => ev.stopPropagation(), { once: true, capture: true });
                const cur  = parseInt(item.dataset.indent || '0');
                const next = dx > 0 ? Math.min(cur + 1, 1) : Math.max(cur - 1, 0);
                if (next === cur) return;
                item.dataset.indent = next;
                if (next > 0) item.classList.add('lesson-indented');
                else          item.classList.remove('lesson-indented');
                if (!this._indentCache[parentId]) this._indentCache[parentId] = {};
                this._indentCache[parentId][file.id] = next;
                const order = [...container.querySelectorAll(`.tree-item.lesson[data-folder-id="${parentId}"]`)]
                    .map(el => el.dataset.fileId);
                await this._saveOrder(parentId, order, this._indentCache[parentId]);
            });
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // AZIONI
    // ──────────────────────────────────────────────────────────────────────────

    /** Apre dialog per creare nuova cartella nella posizione selezionata. */
    createFolder(parentId) {
        if (!this.drive.isConnected()) {
            toast('Connetti Drive prima.', 'error'); return;
        }
        showPromptModal('Nome nuova cartella', '', async (name) => {
            try {
                await this.drive.createFolder(name, parentId || this.drive.lessonsFolderId);
                toast('Cartella creata!', 'success');
                this._forceRefresh();
            } catch (err) {
                mostraErroreDrive('creare la cartella', err);
            }
        });
    }

    /**
     * Carica una lezione da Drive e la applica alla lavagna.
     * @param {string} fileId
     * @param {string} fileName - usato solo per il nome progetto
     */
    async openLesson(fileId, fileName, startPage = 0, opts = {}) {
        if (!this.drive.isConnected()) {
            toast('Connetti Drive prima.', 'error'); return;
        }

        // Se auto-save in corso, blocca e avvisa
        if (window.autoSaveMgr?.isSaving()) {
            toast('Salvataggio automatico in corso — attendi un momento.', 'info');
            return;
        }

        // BUG 1 FIX: Se dirty E c'è un file Drive aperto → salva sempre prima di cambiare lezione,
        // indipendentemente dallo stato del timer debounce (già scaduto o ancora pending).
        if (typeof CONFIG !== 'undefined' && CONFIG.isDirty && this.currentFileId) {
            // Cancella timer pending se esiste (evita doppio salvataggio)
            if (window.autoSaveMgr?._timer) {
                clearTimeout(window.autoSaveMgr._timer);
                window.autoSaveMgr._timer = null;
            }
            try {
                await this.overwriteCurrentLesson(false); // false = mostra toast
            } catch(e) {
                console.warn('Salvataggio pre-cambio lezione fallito:', e);
            }
        }

        // Mostra dialog salvataggio SOLO se:
        // - c'è un auto-save pending senza currentFileId (flush immediato), OPPURE
        // - isDirty=true E non c'è currentFileId (nessun auto-save attivo, salvataggio manuale)
        const hasPendingAutoSave = window.autoSaveMgr?.hasPending();
        if (hasPendingAutoSave && !this.currentFileId) {
            // Flush immediato prima di procedere
            clearTimeout(window.autoSaveMgr._timer);
            window.autoSaveMgr._timer = null;
            try { await window.libraryMgr.overwriteCurrentLesson(); } catch (_) {}
            window.autoSaveMgr._setError();
        } else if (typeof CONFIG !== 'undefined' && CONFIG.isDirty && !this.currentFileId) {
            // Solo se dirty E senza auto-save attivo (nessun file Drive aperto)
            if (typeof confirmIfDirty === 'function') {
                const canContinue = await confirmIfDirty();
                if (!canContinue) return;
            }
        }
        // Lezione che si sta lasciando: il suo segnaposto ricorda la pagina dove era adesso
        // (solo in memoria, va su Drive col prossimo salvataggio delle preferenze)
        try {
            const segnaposti = this.drive._prefsCache?.cartelle;
            if (segnaposti && this.currentFileId && this.currentFileId !== fileId && window.pageManager) {
                for (const s of Object.values(segnaposti)) {
                    if (s?.fileId === this.currentFileId) s.lastPage = window.pageManager.currentIndex;
                }
            }
        } catch (_) {}
        try {
            window.autoSaveMgr?.beginLoading();
            toast('Caricamento lezione...', 'info');
            const lesson = await this.drive.loadLesson(fileId);

            // 0. Pulisci lo stato corrente prima di caricare la nuova lezione
            if (typeof objectLayer !== 'undefined' && objectLayer) objectLayer.clear();

            // 1. Ripristina sfondo
            // Con le pagine, lo sfondo lo rimette ogni pagina (deserialize, punto 4). Lo sfondo
            // «di lezione» è solo quello della pagina su cui si era al salvataggio: applicarlo qui
            // (con un'immagine che finisce di caricarsi DOPO) lo metteva sopra la pagina aperta.
            // Lezioni salvate prima: le pagine 'image' senza immagine propria ricevono quella della
            // lezione, l'unica che esiste — si fonde, non si sostituisce.
            const conPagine = Array.isArray(lesson.pages) && lesson.pages.length > 0;
            // Lezione nel formato vecchio (senza pagine): non passa da _restorePage, quindi
            // tratti, pagine e «Annulla» della lezione precedente restavano in memoria — la
            // gomma-lazo ridipingeva le sue scritte qui e il salvataggio ci copiava le sue pagine.
            if (!conPagine) {
                canvasMgr.ctx.clearRect(0, 0, canvasMgr.canvas.width, canvasMgr.canvas.height);
                canvasMgr._pageStrokes = [];
                canvasMgr._azzeraCronologia();
                canvasMgr._haFondo = false;
                if (window.pageManager) {
                    window.pageManager.pages = [{ drawImageData: null, objects: [], background: { type: lesson.background?.key || 'white', color: '#ffffff', orientation: bgMgr.orientation } }];
                    window.pageManager.currentIndex = 0;
                    window.pageManager._renderPageBar();
                }
            }
            if (conPagine && lesson.background?.imageBase64) {
                lesson.pages.forEach(p => {
                    if (p?.background?.type === 'image' && !p.background.imageData) p.background.imageData = lesson.background.imageBase64;
                });
            }
            if (lesson.background && !conPagine) {
                if (lesson.background.type === 'image' && lesson.background.imageBase64) {
                    const img = new Image();
                    img.onload = () => bgMgr.setImage(img);
                    img.src    = lesson.background.imageBase64;
                } else {
                    bgMgr.setBackground(lesson.background.key || 'white');
                    // Aggiorna pulsante sfondo attivo nella toolbar
                    document.querySelectorAll('.bg-opt').forEach(b => b.classList.remove('active'));
                    const activeBtn = document.querySelector(`.bg-opt[data-bg="${lesson.background.key || 'white'}"]`);
                    if (activeBtn) activeBtn.classList.add('active');
                }
            }

            // 2. Ripristina disegno
            // FIX v14: se ci sono pagine multiple, NON caricare lesson.drawing —
            // createrebbe una race condition asincrona con _restorePage che
            // sovrappone il contenuto di una pagina sull'altra al caricamento.
            // lesson.drawing viene usato solo per retrocompatibilità (lezioni senza pages).
            const hasPages = lesson.pages && Array.isArray(lesson.pages) && lesson.pages.length > 0;
            if (lesson.drawing && !hasPages) {
                const img = new Image();
                // Offset calcolato ORA (sincrono), non dentro onload
                let offsetX = 0, offsetY = 0;
                if (lesson.pagePx != null && typeof bgMgr !== 'undefined') {
                    const W = canvasMgr.canvas.width, H = canvasMgr.canvas.height;
                    const curr = bgMgr._getPageRect(W, H);
                    offsetX = curr.px - lesson.pagePx;
                    offsetY = curr.py - lesson.pagePy;
                }
                img.onload = () => {
                    canvasMgr.ctx.clearRect(0, 0, canvasMgr.canvas.width, canvasMgr.canvas.height);
                    canvasMgr.ctx.drawImage(img, offsetX, offsetY);
                    canvasMgr._azzeraCronologia();
                    canvasMgr._segnaFondo();
                };
                img.src = lesson.drawing;
            }

            // 3. Aggiorna nome progetto
            // ⚠️ Vince il nome del FILE su Drive, non quello scritto dentro al JSON al
            // primo salvataggio: rinominando dalla libreria si cambia solo il file, e
            // col vecchio ordine (lesson.name prima) riaprendo tornava il nome di prima
            // — sembrava che la rinomina non venisse memorizzata (segnalato da Fabio
            // il 20/09/2026). Il nome interno resta come riserva per i file senza nome.
            const nomeDaFile = fileName ? fileName.replace(/\.json$/, '').trim() : '';
            const name = nomeDaFile || lesson.name || 'Lezione';
            CONFIG.projectName = name;
            document.getElementById('project-name').textContent = name;

            // 4. Ripristina pagine multiple (se presenti)
            if (hasPages && typeof window.pageManager !== 'undefined' && window.pageManager) {
                window.pageManager.deserialize(lesson.pages, startPage);
            }

            toast('Lezione "' + name + '" caricata!', 'success');
            // Memorizza fileId corrente per ripristino posizione
            this.currentFileId = fileId;
            this._ultimaLezioneAperta = fileId;
            this._seguiCartellaLezione(fileId); // vista a strisce: il percorso va nella sua cartella
            // Evidenzia subito la lezione nel pannello (se aperto) o alla prossima apertura
            setTimeout(() => this._highlightCurrentLesson(), 100);
            window.autoSaveMgr?.endLoading();
            // Reset isDirty con delay: le operazioni asincrone di ripristino (img.onload, ecc.)
            // potrebbero impostare isDirty=true dopo il reset sincrono — lo riesegiamo dopo
            setTimeout(() => {
                if (typeof CONFIG !== 'undefined') CONFIG.isDirty = false;
                window.autoSaveMgr?.reset();
            }, 500);
            // Memorizza come ultima lezione aperta per auto-open al prossimo avvio
            const _lastLessonData = { fileId, fileName, userEmail: this.drive?.userEmail || null, lastPage: startPage };
            localStorage.setItem('eduboard_last_lesson', JSON.stringify(_lastLessonData));
            // Salva anche su Drive: ripristino indipendente dalla cache del browser (es. Chromebook)
            // (insieme al segnaposto della sua cartella: un solo salvataggio)
            this._scriviSegnaposto(fileId, fileName, startPage, { lastLesson: _lastLessonData });
            // NON chiude il pannello: rimane aperto stile OneNote per passare velocemente tra lezioni.
            // centerView si adatta alle dimensioni correnti (pannello aperto o chiuso).
            setTimeout(() => panMgr?.centerView(), 100);
        } catch (err) {
            window.autoSaveMgr?.endLoading();
            // opts.silenzioso: apertura automatica dell'ultima lezione, che prova un'altra strada
            // invece di mostrare un errore rosso (16/10/2026: file ricordato dal browser ma non più su Drive → 404)
            if (opts.silenzioso) { console.warn('[EduBoard] apertura automatica fallita:', fileName, err?.message || err); return; }
            toast('Errore apertura lezione: ' + err.message, 'error');
        }
    }

    /**
     * Segnaposto per cartella (_prefs.json → cartelle[folderId]): l'ultima lezione aperta o
     * salvata in quella cartella (solo la cartella DIRETTA) e la sua pagina.
     * Fire-and-forget: non lancia mai eccezioni. `extra` = altri campi da salvare insieme.
     */
    _scriviSegnaposto(fileId, fileName, lastPage, extra, folderId) {
        // cartella dai dati locali, letti SUBITO (prima di qualsiasi attesa)
        let cartella = folderId || null;
        try {
            if (!cartella && this._puntoSelezionato?.fileId === fileId) cartella = this._puntoSelezionato.folderId || null;
            if (!cartella) cartella = this.treeEl?.querySelector(`.tree-item.lesson[data-file-id="${fileId}"]`)?.dataset.folderId || null;
        } catch (_) {}
        (async () => {
            const dati = { ...(extra || {}) };
            try {
                if (!cartella) {
                    const meta = await this.drive._apiFetch(
                        `https://www.googleapis.com/drive/v3/files/${fileId}?fields=parents`
                    );
                    cartella = meta?.parents?.[0] || null;
                }
                if (cartella) dati.cartelle = { [cartella]: { fileId, fileName, lastPage: lastPage || 0 } };
            } catch (_) {}
            if (Object.keys(dati).length) await this.drive._savePrefs(dati);
        })().catch(() => {});
    }

    /**
     * Click che APRE una cartella: riapre l'ultima lezione usata lì, sulla sua pagina.
     * Nessun segnaposto, lezione sparita o già aperta → non carica nulla.
     * subContainer = dove stanno le righe della cartella: il sottoalbero nell'albero,
     * il contenuto principale nella vista a strisce.
     */
    async _saltaAlSegnaposto(folderId, subContainer) {
        try {
            const punto = this._puntoSelezionato;
            const prefs = await this.drive._getPrefs();
            const s = prefs?.cartelle?.[folderId];
            if (!s?.fileId) return;
            // nel frattempo l'utente ha chiuso la cartella o toccato altro: lascia stare
            if (subContainer.style.display === 'none' || this._puntoSelezionato !== punto) return;
            if (s.fileId === this.currentFileId) { this._highlightCurrentLesson(); return; }
            const riga = subContainer.querySelector(`.tree-item.lesson[data-file-id="${s.fileId}"][data-folder-id="${folderId}"]`);
            if (!riga) return; // cancellata o spostata
            // lavagna nuova non salvata (si sta scegliendo dove salvarla) o salvataggio in corso:
            // aprire qui farebbe comparire il dialogo o l'avviso — niente salto
            if (typeof CONFIG !== 'undefined' && CONFIG.isDirty && !this.currentFileId) return;
            if (window.autoSaveMgr?.isSaving()) return;
            // nome attuale della riga (rinomine successive al segnaposto), il salvato come riserva
            const nome = riga.querySelector('.tree-label')?.textContent?.trim();
            const fileName = nome ? nome + '.json' : s.fileName;
            this._puntoSelezionato = { folderId, fileId: s.fileId };
            await this.openLesson(s.fileId, fileName, s.lastPage || 0, { silenzioso: true });
        } catch (err) { console.warn('[EduBoard] salto all\'ultima lezione della cartella:', err?.message || err); }
    }

    /**
     * Salva la lezione corrente nella cartella selezionata.
     * Se nessuna cartella è selezionata, chiede il nome e salva in "Lezioni".
     */
    async saveCurrentLesson(folderId) {
        if (!this.drive.isConnected()) {
            toast('Connetti Drive prima di salvare.', 'error'); return;
        }

        const name = prompt('Nome lezione:', CONFIG.projectName);
        if (!name || !name.trim()) return;

        try {
            toast('Salvataggio in corso...', 'info');

            // Dove va la lezione nuova: subito sotto l'ultima lezione toccata in libreria
            // (o aperta all'avvio), nella sua cartella; se l'ultima cosa toccata è una
            // cartella, in quella. Prima finiva sempre in fondo (Fabio, 30/09/2026).
            const punto = this._puntoSelezionato || null;
            let targetFolder = folderId || this.currentFolderId || this.drive.lessonsFolderId;
            let riferimentoId = null;
            let motivo = 'cartella selezionata o principale';
            if (punto?.fileId) {
                targetFolder = punto.folderId || targetFolder;
                riferimentoId = punto.fileId;
                motivo = 'lezione toccata in libreria';
            } else if (!punto) {
                // ultima lezione aperta: in memoria, o (dopo un ricaricamento della pagina) quella
                // che l'app ricorda in localStorage per riaprirla all'avvio
                let ultima = this._ultimaLezioneAperta;
                if (!ultima) { try { ultima = JSON.parse(localStorage.getItem('eduboard_last_lesson') || 'null')?.fileId || null; } catch (_) {} }
                if (ultima) {
                    try {
                        const meta = await this.drive._apiFetch(
                            `https://www.googleapis.com/drive/v3/files/${ultima}?fields=parents,trashed`
                        );
                        if (meta?.parents?.[0] && !meta.trashed) {
                            targetFolder = meta.parents[0];
                            riferimentoId = ultima;
                            motivo = 'ultima lezione aperta';
                        } else motivo = 'ultima lezione senza cartella leggibile';
                    } catch (err) { motivo = 'cartella dell\'ultima lezione non letta: ' + (err?.message || err); }
                } else motivo = 'nessuna lezione aperta prima';
            }
            console.info('[EduBoard] lezione nuova →', targetFolder, '|', motivo);
            window.__ultimaLezioneNuova = { targetFolder, riferimentoId, motivo, punto, ora: new Date().toISOString() };
            let elencoPrima = null;
            try { elencoPrima = await this.drive.listLessons(targetFolder); } catch (_) {}

            // Salva posizione (pan+zoom) associata a questa lezione (se abbiamo un fileId corrente)
            if (typeof panMgr !== 'undefined' && panMgr && this.currentFileId) {
                localStorage.setItem('eduboard_view_' + this.currentFileId, JSON.stringify({
                    dx: panMgr.dx,
                    dy: panMgr.dy,
                    scale: panMgr.scale
                }));
            }

            // Raccoglie dati sfondo
            let bgImageBase64 = '';
            if (bgMgr.uploadedImage) {
                // l'immagine ORIGINALE, non la foto del bg-canvas (che riaprendo si rimpiccioliva)
                bgImageBase64 = bgMgr.imageDataUrl();
            }

            const savedFileId = await this.drive.saveLesson({
                name:           name.trim(),
                folderId:       targetFolder,
                drawingDataURL: canvasMgr.getDataURL(),
                bgKey:          bgMgr.currentBg,
                bgImageBase64,
                pages:          window.pageManager ? window.pageManager.serialize() : null,
                canvasWidth: canvasMgr?.canvas?.width || 0,
                pagePx: (typeof bgMgr !== 'undefined' && canvasMgr?.canvas) ? bgMgr._getPageRect(canvasMgr.canvas.width, canvasMgr.canvas.height).px : null,
                pagePy: (typeof bgMgr !== 'undefined' && canvasMgr?.canvas) ? bgMgr._getPageRect(canvasMgr.canvas.width, canvasMgr.canvas.height).py : null
            });

            // Solo se è nato un file nuovo (non sovrascritto uno con lo stesso nome)
            const eraGiaLi = elencoPrima?.some(f => f.id === savedFileId);
            if (savedFileId && elencoPrima && !eraGiaLi && riferimentoId
                && elencoPrima.some(f => f.id === riferimentoId)) {
                await this._inserisciDopo(targetFolder, riferimentoId, savedFileId, elencoPrima);
            }

            // Traccia fileId corrente
            if (savedFileId) {
                this.currentFileId = savedFileId;
                this._ultimaLezioneAperta = savedFileId;
                // la prossima lezione nuova andrà sotto questa: lezioni nuove in fila, in ordine
                this._puntoSelezionato = { folderId: targetFolder, fileId: savedFileId };
                localStorage.setItem('eduboard_last_lesson', JSON.stringify({ fileId: savedFileId, fileName: name.trim() + '.json', userEmail: this.drive?.userEmail || null }));
                this._scriviSegnaposto(savedFileId, name.trim() + '.json', window.pageManager?.currentIndex || 0, null, targetFolder);
            }

            CONFIG.projectName = name.trim();
            document.getElementById('project-name').textContent = name.trim();
            CONFIG.isDirty = false;
            window.autoSaveMgr?.reset();
            // dire DOVE è finita: una lezione nuova che «non si trova» è il dubbio più comune
            let nomeCartella = '';
            try {
                if (targetFolder === this.drive.lessonsFolderId) nomeCartella = 'Lezioni';
                else nomeCartella = (await this.drive._apiFetch(`https://www.googleapis.com/drive/v3/files/${targetFolder}?fields=name`))?.name || '';
            } catch (_) {}
            toast(nomeCartella ? `Lezione salvata nella cartella «${nomeCartella}»` : 'Lezione salvata su Drive!', 'success');
            this._forceRefresh();
            // Unica eccezione al cooldown "pannello chiuso" del 20/09 (voluta da Fabio,
            // 04/10/2026): una lezione NUOVA deve comparire alla prossima apertura della
            // libreria, anche se il pannello era chiuso al momento del salvataggio.
            // _forceRefresh() da sola non basta: a pannello chiuso non chiama
            // _backgroundRefresh, e il successivo toggle()→refresh() esce subito se
            // l'albero è già caricato (riga ~1327) senza mai ricontrollare il cooldown.
            // Se il pannello è già aperto ci pensa _forceRefresh() qui sopra: la richiamiamo
            // solo quando è chiuso, per non far partire due fetch Drive in parallelo.
            if (!this.panel.classList.contains('open')) {
                this._lastBgRefresh = 0;
                this._backgroundRefresh('eduboard-lib-cache', this.treeEl?.scrollTop || 0);
            }
        } catch (err) {
            mostraErroreDrive('salvare la lezione', err);
        }
    }

    /**
     * MODIFICA 5: Sovrascrive la lezione Drive corrente (currentFileId) senza chiedere il nome.
     * Usato dal dialog "modifiche non salvate" e dall'auto-save.
     * @param {boolean} [silent=false] - se true, non mostra toast (usato dall'auto-save)
     */
    async overwriteCurrentLesson(silent = false, onProgress) {
        if (!this.drive.isConnected()) { if (!silent) toast('Connetti Drive prima di salvare.', 'error'); return; }
        if (!this.currentFileId) { return this.saveCurrentLesson(this.currentFolderId); }

        try {
            if (!silent) toast('Sovrascrittura in corso...', 'info');

            let bgImageBase64 = '';
            if (bgMgr.uploadedImage) {
                // l'immagine ORIGINALE, non la foto del bg-canvas (che riaprendo si rimpiccioliva)
                bgImageBase64 = bgMgr.imageDataUrl();
            }

            // Usa _uploadMultipart direttamente con il fileId corrente (PATCH)
            await this.drive._uploadMultipart(
                CONFIG.projectName + '.json',
                {
                    version:    2,
                    name:       CONFIG.projectName,
                    modifiedAt: new Date().toISOString(),
                    background: {
                        type:        bgImageBase64 ? 'image' : 'preset',
                        key:         bgMgr.currentBg,
                        imageBase64: bgImageBase64
                    },
                    drawing: canvasMgr.getDataURL(),
                    pages:   window.pageManager ? window.pageManager.serialize() : null,
                    canvasWidth: canvasMgr?.canvas?.width || 0,
                    pagePx: (typeof bgMgr !== 'undefined' && canvasMgr?.canvas) ? bgMgr._getPageRect(canvasMgr.canvas.width, canvasMgr.canvas.height).px : null,
                    pagePy: (typeof bgMgr !== 'undefined' && canvasMgr?.canvas) ? bgMgr._getPageRect(canvasMgr.canvas.width, canvasMgr.canvas.height).py : null
                },
                this.currentFileId,  // PATCH sul file esistente
                undefined,           // parentId non serve in PATCH
                onProgress
            );

            CONFIG.isDirty = false;
            if (!silent) {
                window.autoSaveMgr?.reset();
                toast('Lezione sovrascritta su Drive!', 'success');
            }
        } catch (err) {
            if (!silent) mostraErroreDrive('salvare la lezione', err);
            throw err; // rilancia per auto-save error handling
        }
    }

    /** Aggiorna il nome di un elemento OVUNQUE si veda, senza ricostruire l'albero:
     *  etichetta in libreria, nome usato dai pulsanti della riga, intestazione della
     *  lavagna e memoria dell'ultima lezione aperta.
     *  Usato da entrambe le strade di rinomina — la matita nella libreria e il nome
     *  cliccabile nella barra in alto — che prima si comportavano in modo diverso
     *  (segnalato da Fabio, 20/09/2026). */
    aggiornaNomeOvunque(fileId, newName) {
        const pulito = String(newName).replace(/\.json$/, '').trim();
        if (!pulito) return;

        // 1. Etichetta nell'albero della libreria
        const riga = this.treeEl?.querySelector(
            `[data-file-id="${fileId}"], [data-folder-id="${fileId}"]`
        );
        const etichetta = riga?.querySelector('.tree-label');
        if (etichetta) etichetta.textContent = pulito;
        // 2. Nome usato da duplica/elimina/rinomina di quella stessa riga
        if (riga?._entry) riga._entry.name = pulito;
        // 2b. Stessa cosa nella vista a strisce (righe, linguette, percorso)
        this._rinominaInStrisce(fileId, pulito);

        if (this.currentFileId !== fileId) return;

        // 3. Intestazione della lavagna
        CONFIG.projectName = pulito;
        const badge = document.getElementById('project-name');
        if (badge && badge.contentEditable !== 'true') badge.textContent = pulito;

        // 4. Memoria dell'ultima lezione: senza questo, alla riapertura dell'app la
        //    lezione tornava col nome VECCHIO, perché viene riletto da qui.
        try {
            const raw = localStorage.getItem('eduboard_last_lesson');
            const dati = raw ? JSON.parse(raw) : null;
            if (dati?.fileId === fileId) {
                dati.fileName = pulito + '.json';
                localStorage.setItem('eduboard_last_lesson', JSON.stringify(dati));
            }
        } catch (_) {}
    }

    /** Rinomina un elemento (file o cartella). */
    rename(fileId, currentName) {
        if (!this.drive.isConnected()) { toast('Connetti Drive prima.', 'error'); return; }
        showPromptModal('Nuovo nome', currentName, async (newName) => {
            if (newName === currentName) return;
            try {
                await this.drive.renameItem(fileId, newName);

                // Il nome si aggiorna SUBITO dappertutto, senza aspettare il refresh:
                // prima bisognava ricaricare la pagina per vederlo cambiare.
                this.aggiornaNomeOvunque(fileId, newName);
                toast('Rinominato!', 'success');
                // ⚠️ NIENTE _forceRefresh() qui (20/09/2026). L'etichetta è già stata
                // aggiornata qui sopra; ricostruire l'albero rileggeva da Drive, che per
                // qualche istante restituisce ancora il nome VECCHIO e lo rimetteva a
                // schermo: sembrava che la rinomina non fosse stata salvata e serviva
                // ricaricare la pagina (segnalato da Fabio).
                this._lastBgRefresh = 0; // il prossimo aggiornamento vero potrà partire subito
            } catch (err) {
                mostraErroreDrive('rinominare', err);
            }
        });
    }

    /** Duplica una lezione nella stessa cartella, con nome univoco "(copia)"/"(copia N)". */
    async duplicate(fileId, name, folderId) {
        if (!this.drive.isConnected()) { toast('Connetti Drive prima.', 'error'); return; }
        try {
            toast('Duplicazione in corso...', 'info');
            const lesson = JSON.parse(JSON.stringify(await this.drive.loadLesson(fileId)));
            const siblings = await this.drive.listLessons(folderId);
            const existingNames = new Set(siblings.map(f => f.name.replace(/\.json$/, '')));
            let copyName = `${name} (copia)`;
            for (let n = 2; existingNames.has(copyName); n++) copyName = `${name} (copia ${n})`;
            const now = new Date().toISOString();
            lesson.name = copyName;
            lesson.createdAt = now;
            lesson.modifiedAt = now;
            const nuovoId = await this.drive._uploadMultipart(copyName + '.json', lesson, null, folderId);
            // La copia va messa SUBITO SOTTO l'originale, non in fondo alla cartella:
            // senza questo finiva in coda, perché _applyOrder manda in fondo tutti i
            // file che non compaiono ancora in _order.json (richiesta di Fabio, 20/09/2026).
            if (nuovoId) await this._inserisciDopo(folderId, fileId, nuovoId, siblings);
            toast(`"${copyName}" creata!`, 'success');
            this._forceRefresh();
        } catch (err) {
            toast('Errore duplicazione: ' + err.message, 'error');
        }
    }

    /** Elimina un elemento con conferma. */
    delete(fileId, name) {
        if (!this.drive.isConnected()) { toast('Connetti Drive prima.', 'error'); return; }
        showConfirmModal(`Eliminare "${name}"? L'operazione non è reversibile.`, async () => {
            try {
                await this.drive.deleteItem(fileId);
                toast('"' + name + '" eliminato.', 'success');
                this._forceRefresh();
            } catch (err) {
                toast('Errore eliminazione: ' + err.message, 'error');
            }
        });
    }

    /** Apre il picker per scegliere la lezione destinazione di Sposta/copia pagina. */
    async openMovePageModal(pageIndex) {
        if (!this.drive.isConnected()) { toast('Connetti Drive prima.', 'error'); return; }
        if (!this.currentFileId) { toast('Apri prima una lezione salvata su Drive.', 'error'); return; }

        const modal  = document.getElementById('move-page-modal');
        const listEl = document.getElementById('move-page-list');
        document.getElementById('move-page-modal-title').textContent = `Sposta o copia pagina ${pageIndex + 1}`;
        modal.style.display = 'flex';
        document.getElementById('move-page-cancel-btn').onclick = () => { modal.style.display = 'none'; };

        try {
            await this._renderMovePageFolder(this.drive.lessonsFolderId, listEl, pageIndex, 0);
        } catch (err) {
            listEl.innerHTML = `<div class="tree-empty" style="color:#ef4444">Errore: ${err.message}</div>`;
        }
    }

    /**
     * Renderizza UNA cartella dell'albero del picker "Sposta/copia pagina" — stesso
     * caricamento lazy (una cartella alla volta, solo quando si apre) della libreria
     * principale: niente da scaricare tutto in anticipo, importante su connessioni lente.
     */
    async _renderMovePageFolder(folderId, container, pageIndex, depth) {
        container.innerHTML = `<div class="tree-loading">⏳ Caricamento...</div>`;
        const [folders, rawFiles] = await Promise.all([
            this.drive.listFolders(folderId),
            this.drive.listLessons(folderId)
        ]);
        const files = rawFiles.filter(f => f.name !== '_order.json' && f.id !== this.currentFileId);
        container.innerHTML = '';
        if (!folders.length && !files.length) {
            container.innerHTML = `<div class="tree-empty">Cartella vuota</div>`;
            return;
        }

        const indent = 8 + depth * 16;

        for (const folder of folders) {
            const item = document.createElement('div');
            item.className = 'tree-item folder';
            item.style.paddingLeft = indent + 'px';
            item.innerHTML = `<span class="tree-icon">📁</span><span class="tree-label">${this._esc(folder.name)}</span>`;
            container.appendChild(item);

            const sub = document.createElement('div');
            sub.className = 'tree-subtree';
            sub.style.display = 'none';
            sub.dataset.loaded = 'false';
            container.appendChild(sub);

            item.addEventListener('click', async () => {
                const isOpen = sub.style.display !== 'none';
                const iconEl = item.querySelector('.tree-icon');
                if (isOpen) {
                    sub.style.display = 'none';
                    if (iconEl) iconEl.textContent = '📁';
                    return;
                }
                sub.style.display = 'block';
                if (iconEl) iconEl.textContent = '📂';
                if (sub.dataset.loaded === 'false') {
                    sub.dataset.loaded = 'true';
                    try {
                        await this._renderMovePageFolder(folder.id, sub, pageIndex, depth + 1);
                    } catch (err) {
                        sub.innerHTML = `<div class="tree-empty" style="color:#ef4444">Errore: ${err.message}</div>`;
                    }
                }
            });
        }

        for (const file of files) {
            const name = file.name.replace(/\.json$/, '');
            const row = document.createElement('div');
            row.className = 'move-page-row';
            row.style.paddingLeft = indent + 'px';
            row.innerHTML = `
                <span class="tree-icon">📄</span>
                <span class="move-page-row-name">${this._esc(name)}</span>
                <button data-action="move">Sposta</button>
                <button data-action="copy">Copia</button>`;
            row.querySelector('[data-action="move"]').addEventListener('click', (e) => {
                e.stopPropagation();
                document.getElementById('move-page-modal').style.display = 'none';
                this.movePageToLesson(pageIndex, file.id, file.name, 'move');
            });
            row.querySelector('[data-action="copy"]').addEventListener('click', (e) => {
                e.stopPropagation();
                document.getElementById('move-page-modal').style.display = 'none';
                this.movePageToLesson(pageIndex, file.id, file.name, 'copy');
            });
            container.appendChild(row);
        }
    }

    /** Sposta o copia una pagina della lezione aperta in un'altra lezione già salvata su Drive. */
    async movePageToLesson(pageIndex, targetFileId, targetFileName, mode) {
        if (!window.pageManager) return;
        try {
            toast(mode === 'move' ? 'Spostamento pagina in corso...' : 'Copia pagina in corso...', 'info');

            // Se è la pagina attualmente aperta, cattura lo stato più recente prima di leggerla
            if (pageIndex === window.pageManager.currentIndex && !window.pageManager._restoring) {
                window.pageManager.pages[pageIndex] = window.pageManager._captureCurrentPage();
            }
            const pageSnapshot = JSON.parse(JSON.stringify(window.pageManager.pages[pageIndex]));

            const targetLesson = await this.drive.loadLesson(targetFileId);
            if (!Array.isArray(targetLesson.pages)) targetLesson.pages = [];
            targetLesson.pages.push(pageSnapshot);
            targetLesson.modifiedAt = new Date().toISOString();
            await this.drive._uploadMultipart(targetFileName, targetLesson, targetFileId);

            const targetLabel = targetFileName.replace(/\.json$/, '');
            if (mode === 'move') {
                const removed = window.pageManager.removePageSilently(pageIndex);
                if (!removed) { toast(`Pagina copiata in "${targetLabel}" (non rimossa: era l'unica pagina).`, 'info'); return; }
                // Salva SUBITO la lezione di origine, senza aspettare i 3s di debounce
                // dell'autosave: altrimenti, se l'utente naviga via prima che scada, la
                // rimozione non è ancora su Drive e la pagina risulta ancora presente
                // nella lezione di origine — "Sposta" sembra un "Copia" (bug segnalato
                // da Fabio 11/07/2026).
                if (window.autoSaveMgr?._timer) {
                    clearTimeout(window.autoSaveMgr._timer);
                    window.autoSaveMgr._timer = null;
                }
                try {
                    await this.overwriteCurrentLesson(true);
                } catch (err) {
                    toast(`Pagina copiata in "${targetLabel}", ma il salvataggio della lezione di origine è fallito — riprova a salvare manualmente.`, 'error');
                    return;
                }
                toast(`Pagina spostata in "${targetLabel}"!`, 'success');
            } else {
                toast(`Pagina copiata in "${targetLabel}"!`, 'success');
            }
        } catch (err) {
            toast('Errore: ' + err.message, 'error');
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // HELPER UI
    // ──────────────────────────────────────────────────────────────────────────

    /** Crea un elemento riga dell'albero. */
    _createTreeItem(type, icon, label, _indent, depth = 0) {
        const item = document.createElement('div');
        item.className  = `tree-item ${type}`;
        item.dataset.type = type;
        item.dataset.depth = depth;

        item.innerHTML = `
            <span class="tree-icon">${icon}</span>
            <span class="tree-label">${this._esc(label)}</span>
            <span class="tree-actions"></span>`;
        // Handle di riordino (solo per file lezione, non per cartelle)
        if (type === 'lesson') {
            const handle = document.createElement('span');
            handle.className = 'drag-handle';
            handle.title = 'Trascina per riordinare';
            handle.textContent = '⠿';
            item.insertBefore(handle, item.firstChild);
        }
        return item;
    }

    /** Aggiunge pulsanti Rinomina/Elimina (+ Duplica per le lezioni) a un tree-item. */
    _addContextButtons(item, entry, type) {
        // Riferimento raggiungibile dal DOM: dopo una rinomina "ottimistica" (senza
        // ricostruire l'albero) serve per tenere aggiornato il nome usato da
        // duplica/elimina/rinomina di questa stessa riga.
        item._entry = entry;
        const actionsEl = item.querySelector('.tree-actions');
        actionsEl.innerHTML = `
            ${type === 'lesson' ? '<button class="tree-btn" title="Duplica" data-action="duplicate">📋</button>' : ''}
            <button class="tree-btn" title="Rinomina" data-action="rename">✏️</button>
            <button class="tree-btn" title="Elimina"  data-action="delete">🗑️</button>`;

        actionsEl.querySelector('[data-action="rename"]').addEventListener('click', (e) => {
            e.stopPropagation();
            this.rename(entry.id, entry.name);
        });
        actionsEl.querySelector('[data-action="delete"]').addEventListener('click', (e) => {
            e.stopPropagation();
            this.delete(entry.id, entry.name);
        });
        if (type === 'lesson') {
            actionsEl.querySelector('[data-action="duplicate"]').addEventListener('click', (e) => {
                e.stopPropagation();
                this.duplicate(entry.id, entry.name, item.dataset.folderId);
            });
        }
    }

    /** Seleziona una cartella come destinazione corrente. */
    _selectFolder(folderId, itemEl) {
        document.querySelectorAll('.tree-item.selected').forEach(el => el.classList.remove('selected'));
        itemEl.classList.add('selected');
        this.currentFolderId = folderId;
        this._puntoSelezionato = { folderId, fileId: null };
        // Qui si applicava lo sfondo «ricordato» per la cartella alla pagina APERTA, e la lezione
        // veniva salvata così: bastava aprire una cartella per cambiare lo sfondo alle pagine.
        // Tolto il 27/09/2026: lo sfondo è della pagina, e una lezione nuova parte dalle Preferenze.
    }

    /** Aggiorna il banner di stato Drive nel pannello. */
    _updateDriveStatus() {
        const statusEl = document.getElementById('library-drive-status');
        if (!statusEl) return;
        if (this.drive.isConnected()) {
            const display = this.drive.userName || this.drive.userEmail;
            statusEl.innerHTML = `<span class="drive-status-ok">☁️ ${this._esc(display)}</span>`;
        } else {
            statusEl.innerHTML = `<span class="drive-status-off">Drive non connesso</span>`;
        }
    }

    async _connectAndRefresh() {
        try {
            await this.drive.connect();
            driveConnectBtn.update();
            this.refresh();
        } catch (_) {}
    }

    _esc(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /** Applica lo stile "linguetta colorata" a una riga cartella. */
    _applyFolderTabStyle(itemEl, color) {
        itemEl.classList.add('folder-tab');
        if (color) {
            itemEl.style.background  = _hexToRgba(color, 0.30);
            itemEl.style.borderLeft  = '3px solid ' + color;
        } else {
            itemEl.style.background  = '';
            itemEl.style.borderLeft  = '3px solid rgba(255,255,255,0.10)';
        }
    }

    // ──────────────────────────────────────────────────────────────────────────
    // COLORI CARTELLE
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Crea il cerchietto colorato per una cartella.
     * Gestisce click → popup con 8 swatches.
     * @param {string} folderId
     * @returns {HTMLElement} il <span class="folder-color-dot">
     */
    _createColorDot(folderId, itemEl = null) {
        const storageKey = 'folder-color-' + folderId;
        const currentColor = localStorage.getItem(storageKey) || null;

        const dot = document.createElement('span');
        dot.className = 'folder-color-dot' + (currentColor ? '' : ' no-color');
        if (currentColor) dot.style.backgroundColor = currentColor;
        dot.title = 'Cambia colore cartella';

        dot.addEventListener('click', (e) => {
            e.stopPropagation();
            this._showColorPopup(dot, folderId, storageKey, itemEl);
        });

        return dot;
    }

    /**
     * Mostra il mini popup con gli 8 swatches di colore.
     * @param {HTMLElement} dotEl    - il cerchietto che ha scatenato il click
     * @param {string}      folderId
     * @param {string}      storageKey
     */
    _showColorPopup(dotEl, folderId, storageKey, itemEl = null) {
        document.querySelector('.folder-color-popup')?.remove();

        const currentColor = localStorage.getItem(storageKey) || null;

        const popup = document.createElement('div');
        popup.className = 'folder-color-popup';

        const applyColor = (color) => {
            if (color) {
                localStorage.setItem(storageKey, color);
                dotEl.style.backgroundColor = color;
                dotEl.classList.remove('no-color');
                if (itemEl) this._applyFolderTabStyle(itemEl, color);
            } else {
                // Rimuovi colore
                localStorage.removeItem(storageKey);
                dotEl.style.backgroundColor = '';
                dotEl.classList.add('no-color');
                if (itemEl) this._applyFolderTabStyle(itemEl, null);
            }
            popup.remove();
            window.driveMgr?._saveFolderColors();
        };

        // ── Pulsante "Nessun colore" ───────────────────────────────────────
        const noColor = document.createElement('div');
        noColor.className = 'folder-color-swatch no-color-swatch' + (!currentColor ? ' selected' : '');
        noColor.title = 'Nessun colore';
        noColor.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="2" y1="2" x2="14" y2="14"/><line x1="14" y1="2" x2="2" y2="14"/>
        </svg>`;
        noColor.addEventListener('click', (e) => { e.stopPropagation(); applyColor(null); });
        popup.appendChild(noColor);

        // ── Swatches colori ───────────────────────────────────────────────
        for (const color of FOLDER_COLORS) {
            const swatch = document.createElement('div');
            swatch.className = 'folder-color-swatch' + (color === currentColor ? ' selected' : '');
            swatch.style.backgroundColor = color;
            swatch.title = color;
            swatch.addEventListener('click', (e) => { e.stopPropagation(); applyColor(color); });
            popup.appendChild(swatch);
        }

        document.body.appendChild(popup);

        // Posiziona il popup vicino al cerchietto (max 5 colonne = 5×24 + padding)
        const rect = dotEl.getBoundingClientRect();
        const popupW = 150; // 5 colonne × ~28px
        popup.style.left = Math.min(rect.left, window.innerWidth - popupW - 8) + 'px';
        popup.style.top  = (rect.bottom + 4) + 'px';

        const closeHandler = (e) => {
            if (!popup.contains(e.target) && e.target !== dotEl) {
                popup.remove();
                document.removeEventListener('click', closeHandler, true);
            }
        };
        setTimeout(() => document.addEventListener('click', closeHandler, true), 0);
    }

    // ──────────────────────────────────────────────────────────────────────────
    // DRAG AND DROP
    // ──────────────────────────────────────────────────────────────────────────

    /**
     * Rende un elemento riga trascinabile.
     * @param {HTMLElement} item      - la riga DOM
     * @param {string}      id        - ID Drive dell'elemento
     * @param {string}      parentId  - ID cartella padre corrente
     * @param {string}      name      - nome elemento
     * @param {string}      type      - 'folder' | 'lesson'
     */
    _makeDraggable(item, id, parentId, name, type) {
        item.setAttribute('draggable', 'true');

        item.addEventListener('dragstart', (e) => {
            e.stopPropagation();
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', JSON.stringify({ id, parentId, name, type }));
            item.style.opacity = '0.5';
        });

        item.addEventListener('dragend', () => {
            item.style.opacity = '';
        });
    }

    /**
     * Rende una cartella un drop target.
     * @param {HTMLElement} item         - la riga DOM della cartella
     * @param {HTMLElement} subContainer - il subContainer figli (può essere null)
     * @param {string}      folderId     - ID Drive della cartella destinazione
     */
    _makeDropTarget(item, subContainer, folderId) {
        item.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
        });

        item.addEventListener('dragenter', (e) => {
            e.preventDefault();
            e.stopPropagation();
            item.classList.add('tree-drop-target');
        });

        item.addEventListener('dragleave', (e) => {
            // Rimuovi highlight solo se si esce effettivamente dall'elemento
            if (!item.contains(e.relatedTarget)) {
                item.classList.remove('tree-drop-target');
            }
        });

        item.addEventListener('drop', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            item.classList.remove('tree-drop-target');

            let dragData;
            try {
                dragData = JSON.parse(e.dataTransfer.getData('text/plain'));
            } catch (_) {
                return;
            }

            // Evita di spostare un elemento in se stesso
            if (dragData.id === folderId) return;
            // Evita di spostare nella stessa cartella
            if (dragData.parentId === folderId) return;

            try {
                toast('Spostamento in corso...', 'info');
                await this.drive.moveItem(dragData.id, folderId, dragData.parentId);
                toast(`"${dragData.name}" spostato.`, 'success');
                this._forceRefresh();
            } catch (err) {
                toast('Errore spostamento: ' + err.message, 'error');
            }
        });
    }

    // ──────────────────────────────────────────────────────────────────────────
    // RIORDINO FILE (drag & drop nella stessa cartella)
    // ──────────────────────────────────────────────────────────────────────────

    /** Riordina i file nel DOM e salva l'ordine su Drive. */
    _reorderFiles(folderId, container, draggedId, targetId, insertBefore) {
        const draggedEl = container.querySelector(`.tree-item.lesson[data-file-id="${draggedId}"]`);
        const targetEl  = container.querySelector(`.tree-item.lesson[data-file-id="${targetId}"]`);
        if (!draggedEl || !targetEl || draggedEl === targetEl) return;
        if (insertBefore) {
            container.insertBefore(draggedEl, targetEl);
        } else {
            container.insertBefore(draggedEl, targetEl.nextSibling);
        }
        // Legge il nuovo ordine dal DOM (solo file della stessa cartella)
        const newOrder = [...container.querySelectorAll(`.tree-item.lesson[data-folder-id="${folderId}"]`)]
            .map(el => el.dataset.fileId);
        this._saveOrder(folderId, newOrder, this._indentCache?.[folderId] || {});
    }

    /** Sposta `nuovoId` subito dopo `riferimentoId` nell'ordine della cartella.
     *  @param elencoPrima - i file della cartella com'erano PRIMA dell'inserimento,
     *                       usati per ricostruire l'ordine se _order.json non esiste. */
    async _inserisciDopo(folderId, riferimentoId, nuovoId, elencoPrima = null) {
        try {
            const dati = await this._loadOrder(folderId);
            let ordine = (dati.order || []).slice();
            // Cartella senza ordine salvato: si parte dall'elenco reale, altrimenti
            // salvare due sole voci spedirebbe tutte le altre lezioni in fondo.
            if (!ordine.length) {
                const base = elencoPrima || await this.drive.listLessons(folderId);
                ordine = base.filter(f => f.name !== '_order.json').map(f => f.id);
            } else if (elencoPrima) {
                // Le lezioni nate dopo l'ultimo riordino non sono in _order.json e a schermo
                // stanno in coda: vanno aggiunte, o il nuovo file finirebbe PRIMA di loro.
                ordine = this._applyOrder(elencoPrima.filter(f => f.name !== '_order.json'), ordine)
                    .map(f => f.id);
            }
            ordine = ordine.filter(id => id !== nuovoId);
            const pos = ordine.indexOf(riferimentoId);
            if (pos === -1) ordine.push(nuovoId);
            else ordine.splice(pos + 1, 0, nuovoId);
            // La copia eredita il rientro dell'originale, così resta allineata con lui.
            const indents = { ...(dati.indents || {}) };
            if (indents[riferimentoId] != null) indents[nuovoId] = indents[riferimentoId];
            // Il riferimento al file _order.json esistente evita di crearne un secondo.
            if (!this._orderCache) this._orderCache = {};
            this._orderCache[folderId] = { orderId: dati.orderId };
            await this._saveOrder(folderId, ordine, indents);
        } catch (err) {
            console.warn('_inserisciDopo fallito:', err);
        }
    }

    /** Salva l'ordine (e le indentazioni) in _order.json nella cartella su Drive. */
    async _saveOrder(folderId, fileIds, indents = {}) {
        try {
            const cache   = this._orderCache?.[folderId];
            const orderId = cache?.orderId ?? null;
            const payload = { v: 2, folderId, order: fileIds, indents, updatedAt: new Date().toISOString() };
            const newId   = await this.drive._uploadMultipart('_order.json', payload, orderId, folderId);
            if (!this._orderCache) this._orderCache = {};
            this._orderCache[folderId] = { orderId: newId || orderId };
        } catch (err) {
            console.warn('_saveOrder fallito:', err);
        }
    }

    /** Legge _order.json dalla cartella su Drive. */
    async _loadOrder(folderId) {
        try {
            const q    = encodeURIComponent(`'${folderId}' in parents and name='_order.json' and mimeType='application/json' and trashed=false`);
            const resp = await this.drive._apiFetch(
                `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`
            );
            const found = (resp.files || [])[0];
            if (!found) return { orderId: null, order: [], indents: {} };
            const raw = await this.drive._apiFetch(
                `https://www.googleapis.com/drive/v3/files/${found.id}?alt=media`
            );
            return { orderId: found.id, order: Array.isArray(raw?.order) ? raw.order : [], indents: raw?.indents || {} };
        } catch (_) {
            return { orderId: null, order: [], indents: {} };
        }
    }

    /** Applica ordine personalizzato all'array di file. File nuovi (non in order) vanno in coda. */
    _applyOrder(files, order) {
        if (!order || !order.length) return files;
        const map     = new Map(files.map(f => [f.id, f]));
        const ordered = order.filter(id => map.has(id)).map(id => map.get(id));
        const rest    = files.filter(f => !order.includes(f.id));
        return [...ordered, ...rest];
    }

    /** Attacca la logica Pointer Events al drag-handle di un file lezione. */
    _attachReorderHandle(item, fileId, folderId, container) {
        const handle = item.querySelector('.drag-handle');
        if (!handle) return;
        let dragging = false;

        const cleanup = () => {
            dragging = false;
            item.classList.remove('dragging-reorder');
            item.setAttribute('draggable', 'true');
            container.querySelectorAll('.drag-over-before, .drag-over-after')
                .forEach(el => el.classList.remove('drag-over-before', 'drag-over-after'));
        };

        handle.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            e.stopPropagation();
            handle.setPointerCapture(e.pointerId);
            dragging = true;
            item.classList.add('dragging-reorder');
            // Disabilita il DnD HTML5 dell'intera riga durante il riordino
            item.setAttribute('draggable', 'false');
        });

        handle.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            e.preventDefault();
            // pointer-events:none su .dragging-reorder → elementFromPoint vede l'elemento sotto
            const below  = document.elementFromPoint(e.clientX, e.clientY);
            const target = below?.closest('.tree-item.lesson');
            container.querySelectorAll('.drag-over-before, .drag-over-after')
                .forEach(el => el.classList.remove('drag-over-before', 'drag-over-after'));
            if (!target || target === item || target.dataset.folderId !== folderId) return;
            const rect = target.getBoundingClientRect();
            if (e.clientY < rect.top + rect.height / 2) {
                target.classList.add('drag-over-before');
            } else {
                target.classList.add('drag-over-after');
            }
        });

        handle.addEventListener('pointerup', (e) => {
            if (!dragging) return;
            const beforeTarget = container.querySelector('.drag-over-before');
            const afterTarget  = container.querySelector('.drag-over-after');
            cleanup();
            const target = beforeTarget || afterTarget;
            if (!target || target === item) return;
            this._reorderFiles(folderId, container, fileId, target.dataset.fileId, !!beforeTarget);
        });

        handle.addEventListener('pointercancel', cleanup);
    }
}


// =============================================================================
// SEZIONE 2b — UTILITY
// =============================================================================

/**
 * Fascia in alto che dice quando il collegamento a Drive sta per scadere o è scaduto.
 * stato: null (nascondi) · 'scade' (gialla, con i minuti) · 'scaduto' (rossa)
 */
function _driveExpiryBand(stato, minuti) {
    let el = document.getElementById('drive-scadenza');
    if (!stato) { if (el) el.remove(); _armaRinnovoAlTocco(false); return; }
    _armaRinnovoAlTocco(true);
    if (!el) {
        el = document.createElement('div');
        el.id = 'drive-scadenza';
        el.setAttribute('role', 'alert');
        el.style.cssText = 'position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:600;' +
            'display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 24px);' +
            'padding:8px 10px 8px 16px;border-radius:14px;font:600 0.9rem system-ui,sans-serif;' +
            'box-shadow:0 6px 24px rgba(0,0,0,0.18)';
        el.innerHTML = '<span class="ds-testo"></span>' +
            '<button type="button" class="ds-rinnova">Rinnova</button>' +
            '<button type="button" class="ds-qr">Col telefono</button>';
        el.querySelectorAll('button').forEach(b => {
            b.style.cssText = 'border:none;border-radius:10px;padding:8px 14px;font:inherit;cursor:pointer;background:#fff;color:#0f172a';
        });
        el.querySelector('.ds-rinnova').addEventListener('click', _renewDriveFromBand);
        el.querySelector('.ds-qr').addEventListener('click', () => window.eduBoardConnect?.show());
        document.body.appendChild(el);
    }
    const scaduto = stato === 'scaduto';
    el.style.background = scaduto ? '#dc2626' : '#fde68a';
    el.style.color      = scaduto ? '#ffffff' : '#78350f';
    el.querySelector('.ds-testo').textContent = scaduto
        ? 'Google Drive scollegato: le modifiche NON vengono salvate. Tocca la lavagna per ricollegarlo, oppure:'
        : `Il collegamento a Google Drive scade tra ${minuti} min. Tocca la lavagna per rinnovarlo, oppure:`;
}

/**
 * Rinnovo al primo tocco: con la fascia gialla/rossa a schermo, il primo tocco sulla lavagna
 * rinnova il collegamento (chiesto da Fabio 16/10/2026: il token dura un'ora e la mattina in
 * classe «Rinnova» andava premuto di continuo). Si ascolta il SOLLEVAMENTO (pointerup): con dito
 * e penna il browser concede la finestrella di Google solo lì, non all'appoggio. L'evento non
 * viene fermato, quindi il tratto si disegna normalmente. I pulsanti della fascia e i pannelli
 * aperti fanno da sé.
 */
let _rinnovoAlTocco = null;
let _rinnovoRifiutato = false; // dopo un rifiuto la fascia si ridisegna ogni 20 s: non riarmare
function _armaRinnovoAlTocco(attivo) {
    if (!attivo) {
        if (_rinnovoAlTocco) document.removeEventListener('pointerup', _rinnovoAlTocco, true);
        _rinnovoAlTocco = null;
        _rinnovoRifiutato = false; // collegamento di nuovo buono (o disconnesso): si riparte puliti
        return;
    }
    if (_rinnovoAlTocco || _rinnovoRifiutato) return;
    _rinnovoAlTocco = (e) => {
        if (e.target?.closest?.('#drive-scadenza, #drive-fab, #drive-guest-panel, #drive-fab-panel, #ec-panel, #ec-install-popup')) return;
        document.removeEventListener('pointerup', _rinnovoAlTocco, true);
        _rinnovoAlTocco = null;
        const d = window.driveMgr;
        if (!d) return;
        d.renew().then(ok => {
            // Google non ancora pronto: si riprova al tocco successivo, senza disturbare
            if (ok === null) { if (document.getElementById('drive-scadenza')) _armaRinnovoAlTocco(true); return; }
            // Rifiutato: niente nuovi tentativi automatici (aprirebbero Google a ogni tratto),
            // restano «Rinnova» e «Col telefono» nella fascia
            if (!ok) { _rinnovoRifiutato = true; toast('Rinnovo non riuscito. Usa «Rinnova» o «Col telefono»: la lezione a schermo resta com\'è.', 'error'); return; }
            window.driveConnectBtn?.update();
            d._checkExpiry();
            toast('✓ Collegamento a Google Drive rinnovato', 'success');
            if (typeof CONFIG !== 'undefined' && CONFIG.isDirty && window.libraryMgr?.currentFileId) window.autoSaveMgr?.retryNow();
        });
    };
    document.addEventListener('pointerup', _rinnovoAlTocco, true);
}

/** Tocco su «Rinnova»: nessun await prima di renew(), altrimenti il browser blocca Google. */
function _renewDriveFromBand() {
    const d = window.driveMgr;
    if (!d) return;
    d.renew().then(ok => {
        if (ok === null) { toast('Preparo il collegamento a Google: tocca di nuovo «Rinnova» fra qualche secondo.', 'info'); return; }
        if (!ok) { toast('Rinnovo non riuscito. Usa «Col telefono»: la lezione a schermo resta com\'è.', 'error'); return; }
        window.driveConnectBtn?.update();
        d._checkExpiry();
        toast('✓ Collegamento a Google Drive rinnovato', 'success');
        if (typeof CONFIG !== 'undefined' && CONFIG.isDirty && window.libraryMgr?.currentFileId) window.autoSaveMgr?.retryNow();
    });
}

/**
 * Apre automaticamente l'ultima lezione usata, se il Drive è connesso
 * e la lavagna non ha modifiche non salvate.
 */
async function _autoOpenLastLesson() {
    try {
        if (!driveMgr?.isConnected() || !libraryMgr) return;
        if (typeof CONFIG !== 'undefined' && CONFIG.isDirty) {
            // non sovrascrivere lavoro in corso: se è di una lezione Drive (ricollegamento dopo
            // una scadenza) lo si SALVA subito, invece di aspettare il prossimo tratto
            if (libraryMgr.currentFileId) window.autoSaveMgr?.retryNow();
            return;
        }
        // 16/10/2026 — Ordine dei tentativi: PRIMA l'ultima lezione scritta su Drive (_prefs.json,
        // vale su ogni dispositivo), POI quella ricordata da questo browser. Prima era il contrario
        // e si fermava al primo fallimento: la LIM ricordava una lezione vecchia o cancellata (404),
        // mostrava un errore rosso e non apriva nulla, anche se Drive sapeva quella giusta
        // (riprodotto dal vivo col QR di Fabio: browser «Prova» inesistente, Drive «PAG. 34-35»).
        const stessoAccount = (l) => l?.fileId && (!l.userEmail || !driveMgr.userEmail || l.userEmail === driveMgr.userEmail);
        const candidate = [];
        try {
            await driveMgr._ensureRootFolder();
            const prefs = await driveMgr._loadPrefs();
            if (stessoAccount(prefs?.lastLesson)) candidate.push(prefs.lastLesson);
        } catch (err) { console.warn('[EduBoard] preferenze Drive non lette:', err?.message || err); }
        try {
            const last = JSON.parse(localStorage.getItem('eduboard_last_lesson') || 'null');
            if (stessoAccount(last) && !candidate.some(c => c.fileId === last.fileId)) candidate.push(last);
        } catch (_) {}
        for (const c of candidate) {
            // la lavagna può essersi «sporcata» mentre si leggeva Drive: non sovrascrivere
            if (typeof CONFIG !== 'undefined' && CONFIG.isDirty) return;
            await libraryMgr.openLesson(c.fileId, c.fileName || 'ultima lezione', c.lastPage || 0, { silenzioso: true });
            if (libraryMgr.currentFileId === c.fileId) return;
        }
        if (candidate.length) {
            toast('Non trovo l\'ultima lezione usata (forse è stata cancellata): aprila dalla libreria.', 'info');
            return;
        }
        // → nessuna lezione ricordata: file più recente nella cartella Lezioni
        await driveMgr._ensureLessonsFolder();
        if (!driveMgr.lessonsFolderId) return;
        const files = await driveMgr.listFiles(driveMgr.lessonsFolderId);
        if (!files.length) {
            // Account senza nessuna lezione salvata (es. un alunno mai loggato prima):
            // senza questo reset restava a video il contenuto dell'account precedente,
            // dando l'impressione che i due account condividessero la stessa lavagna
            // (bug segnalato da Fabio 11/07/2026, test cambio account multi-LIM).
            if (typeof projectMgr !== 'undefined' && projectMgr) projectMgr.resetToBlank();
            return;
        }
        files.sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));
        await libraryMgr.openLesson(files[0].id, files[0].name || 'ultima lezione');
    } catch (err) { console.warn('[EduBoard] apertura automatica ultima lezione:', err?.message || err); }
}


// =============================================================================
// SEZIONE 3 — DriveConnectButton
// Gestisce il FAB Drive (basso destra) e il testo di stato nell'header
// =============================================================================

class DriveConnectButton {
    constructor(drive) {
        this.drive = drive;
        // FAB in basso a destra
        this.fab      = document.getElementById('drive-fab');
        this.fabIcon  = document.getElementById('drive-fab-icon');
        this.fabPhoto = document.getElementById('drive-fab-photo');
        this.fabBadge = document.getElementById('drive-fab-badge');
        // Status header
        this.statusEl   = document.getElementById('drive-status-header');
        this.statusText = document.getElementById('drive-status-text');
        this.statusIcon = document.getElementById('drive-status-icon');

        if (this.fab) {
            this.fab.addEventListener('click', () => this._onClick());
        }
    }

    update(state) {
        const connected = this.drive.isConnected();

        // --- Aggiorna FAB ---
        if (this.fab) {
            this.fab.classList.toggle('drive-fab--connected', connected);
        }
        if (this.fabBadge) {
            this.fabBadge.style.display = connected ? 'block' : 'none';
        }

        if (connected) {
            // Prova a caricare foto profilo
            const photoUrl = this.drive.userPhotoUrl;
            if (photoUrl && this.fabPhoto) {
                this.fabIcon.style.display = 'none';
                this.fabPhoto.src = photoUrl;
                this.fabPhoto.style.display = 'block';
            } else {
                // Nessuna foto: mostra omino con bordo verde (già gestito dal CSS)
                if (this.fabIcon) this.fabIcon.style.display = 'block';
                if (this.fabPhoto) this.fabPhoto.style.display = 'none';
                // Colora l'omino di verde quando connesso
                if (this.fabIcon) this.fabIcon.style.stroke = '#86efac';
            }
            // Status header
            if (this.statusEl) this.statusEl.classList.add('drive-status--connected');
            if (this.statusIcon) this.statusIcon.style.display = 'block';
            const name = this.drive.userName || this.drive.userEmail || 'Drive';
            if (this.statusText) this.statusText.textContent = name;
        } else {
            // Non connesso
            if (this.fabIcon) { this.fabIcon.style.display = 'block'; this.fabIcon.style.stroke = 'currentColor'; }
            if (this.fabPhoto) this.fabPhoto.style.display = 'none';
            if (this.statusEl) this.statusEl.classList.remove('drive-status--connected');
            if (this.statusIcon) this.statusIcon.style.display = 'none';
            if (this.statusText) this.statusText.textContent = 'Non connesso';
        }

        // Gestione stato syncing/errore (mantieni compatibilità)
        if (state === 'syncing' && this.fab) {
            this.fab.title = 'Drive — salvataggio in corso...';
        } else if (state === 'error' && this.fab) {
            this.fab.title = 'Drive — errore. Clicca per riconnetterti.';
        } else if (connected && this.fab) {
            this.fab.title = 'Drive connesso — clicca per opzioni';
        } else if (this.fab) {
            this.fab.title = 'Connetti a Google Drive';
        }
    }

    // Compatibilità con i listener precedenti
    async handleClick() {
        return this._onClick();
    }

    async _onClick() {
        if (this.drive.isConnected()) {
            this._showStatusPanel();
        } else {
            this._showGuestPanel();
        }
    }

    _showGuestPanel() {
        let panel = document.getElementById('drive-guest-panel');
        if (panel) { panel.remove(); return; } // toggle

        panel = document.createElement('div');
        panel.id = 'drive-guest-panel';
        panel.style.cssText = `
            position: fixed;
            bottom: 58px;
            right: 12px;
            background: #ffffff;
            border: 1px solid rgba(15,23,42,0.08);
            border-radius: 16px;
            padding: 6px;
            z-index: 601;
            min-width: 220px;
            box-shadow: 0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06);
            display: flex;
            flex-direction: column;
            gap: 2px;
        `;
        panel.innerHTML = `
            <div style="display:flex;align-items:center;gap:10px;padding:10px 12px 10px 10px;border-bottom:1px solid rgba(15,23,42,0.07);margin-bottom:2px">
                <div style="width:36px;height:36px;border-radius:50%;background:#f1f5f9;display:flex;align-items:center;justify-content:center;flex-shrink:0">
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#64748b" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg>
                </div>
                <div style="min-width:0;flex:1">
                    <div style="font-size:0.88rem;font-weight:600;color:#0f172a">Accedi</div>
                    <span style="font-size:0.7rem;background:#e2e8f0;color:#64748b;padding:1px 6px;border-radius:10px;font-weight:500">Ospite</span>
                </div>
            </div>
            <button id="guest-panel-settings" style="background:transparent;border:none;color:#0f172a;padding:10px 14px;text-align:left;border-radius:10px;cursor:pointer;font-size:0.85rem;transition:background 0.15s;display:flex;align-items:center;gap:10px;font-family:inherit">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                Impostazioni & Guida
            </button>
            <div style="margin:2px 8px 4px;border-top:1px solid rgba(15,23,42,0.07)"></div>
            <button id="guest-panel-login" style="background:#3b82f6;border:none;color:#fff;padding:10px 14px;text-align:center;border-radius:10px;cursor:pointer;font-size:0.85rem;font-weight:600;transition:opacity 0.15s;font-family:inherit">
                Accedi con Google Drive
            </button>
        `;
        document.body.appendChild(panel);

        panel.querySelector('#guest-panel-settings')?.addEventListener('mouseenter', e => e.target.style.background = '#f8fafc');
        panel.querySelector('#guest-panel-settings')?.addEventListener('mouseleave', e => e.target.style.background = 'transparent');

        panel.querySelector('#guest-panel-settings')?.addEventListener('click', () => {
            panel.remove();
            if (typeof window.openSettingsModal === 'function') window.openSettingsModal();
        });
        panel.querySelector('#guest-panel-login')?.addEventListener('click', () => {
            panel.remove();
            if (window.eduBoardConnect) {
                window.eduBoardConnect.show();
            }
        });
        panel.querySelector('#guest-panel-login')?.addEventListener('mouseenter', e => e.target.style.opacity = '0.88');
        panel.querySelector('#guest-panel-login')?.addEventListener('mouseleave', e => e.target.style.opacity = '1');

        // Chiudi cliccando fuori
        setTimeout(() => {
            document.addEventListener('click', function closePanel(e) {
                if (!panel.contains(e.target) && e.target !== document.getElementById('drive-fab')) {
                    panel.remove();
                    document.removeEventListener('click', closePanel);
                }
            });
        }, 100);
    }

    _showStatusPanel() {
        // Mostra un mini-pannello con opzioni: Libreria, Disconnetti
        let panel = document.getElementById('drive-fab-panel');
        if (!panel) {
            panel = document.createElement('div');
            panel.id = 'drive-fab-panel';
            panel.style.cssText = `
                position: fixed;
                bottom: 84px;
                right: 16px;
                background: #ffffff;
                border: 1px solid rgba(15,23,42,0.08);
                border-radius: 16px;
                padding: 6px;
                z-index: 601;
                min-width: 220px;
                box-shadow: 0 8px 32px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06);
                display: flex;
                flex-direction: column;
                gap: 2px;
            `;
            const email = this.drive.userEmail || '';
            const name  = this.drive.userName  || '';
            const photo = this.drive.userPhotoUrl || '';
            const avatar = photo
                ? `<img src="${this._esc(photo)}" style="width:36px;height:36px;border-radius:50%;object-fit:cover;flex-shrink:0">`
                : `<div style="width:36px;height:36px;border-radius:50%;background:#eff6ff;display:flex;align-items:center;justify-content:center;flex-shrink:0"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#3b82f6" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/></svg></div>`;
            panel.innerHTML = `
                <div style="display:flex;align-items:center;gap:10px;padding:10px 12px 10px 10px;border-bottom:1px solid rgba(15,23,42,0.07);margin-bottom:2px">
                    ${avatar}
                    <div style="min-width:0">
                        <div style="font-size:0.88rem;font-weight:600;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${this._esc(name)}</div>
                        <div style="font-size:0.72rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px">${this._esc(email)}</div>
                    </div>
                </div>
                <button id="fab-panel-library" style="background:transparent;border:none;color:#0f172a;padding:10px 14px;text-align:left;border-radius:10px;cursor:pointer;font-size:0.85rem;transition:background 0.15s;display:flex;align-items:center;gap:10px">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
                    Apri libreria lezioni
                </button>
                <button id="fab-panel-settings" style="background:transparent;border:none;color:#0f172a;padding:10px 14px;text-align:left;border-radius:10px;cursor:pointer;font-size:0.85rem;transition:background 0.15s;display:flex;align-items:center;gap:10px">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                    Impostazioni & Guida
                </button>
                <button id="fab-panel-disconnect" style="background:transparent;border:none;color:#ef4444;padding:10px 14px;text-align:left;border-radius:10px;cursor:pointer;font-size:0.85rem;transition:background 0.15s;display:flex;align-items:center;gap:10px">
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
                    Disconnetti
                </button>
            `;
            document.body.appendChild(panel);
            // Hover
            panel.querySelectorAll('button').forEach(btn => {
                btn.addEventListener('mouseenter', () => btn.style.background = '#f8fafc');
                btn.addEventListener('mouseleave', () => btn.style.background = 'transparent');
            });
            document.getElementById('fab-panel-library')?.addEventListener('click', () => {
                panel.remove();
                const libraryPanel = document.getElementById('library-panel');
                if (libraryPanel) {
                    libraryPanel.classList.add('open');
                    if (typeof libraryMgr !== 'undefined' && libraryMgr) {
                        // Già caricata → si riapre esattamente com'era, si centra e basta.
                        if (libraryMgr._treeLoaded) libraryMgr._highlightCurrentLesson();
                        else libraryMgr.refresh();
                    }
                }
            });
            document.getElementById('fab-panel-settings')?.addEventListener('click', () => {
                panel.remove();
                if (typeof window.openSettingsModal === 'function') window.openSettingsModal();
            });
            document.getElementById('fab-panel-disconnect')?.addEventListener('click', async () => {
                panel.remove();
                if (window.libraryMgr?.currentFileId) {
                    try { await window.libraryMgr.overwriteCurrentLesson(true); } catch(_) {}
                    // Salvataggio non riuscito: disconnettendo, il ricollegamento riaprirebbe da
                    // Drive la versione vecchia SOPRA il lavoro a schermo. Meglio non disconnettere.
                    if (typeof CONFIG !== 'undefined' && CONFIG.isDirty) {
                        toast('Le ultime modifiche non sono state salvate: NON disconnetto, per non perdere la lezione. Riprova tra poco.', 'error');
                        window.autoSaveMgr?.retryNow();
                        return;
                    }
                }
                // Il contenuto di questa sessione non è più recuperabile per il PROSSIMO
                // account che si collegherà (se non aveva un file Drive proprio — es. un
                // alunno che disegna senza mai salvare — non c'è nulla da salvare). Azzerare
                // isDirty evita che _autoOpenLastLesson() del nuovo account si blocchi
                // credendo che ci sia ancora "lavoro in corso" da non sovrascrivere (bug
                // segnalato da Fabio 11/07/2026: dopo un cambio account restava a video la
                // lezione mai salvata dell'account precedente invece di aprire l'ultima
                // lezione del nuovo).
                if (typeof CONFIG !== 'undefined') CONFIG.isDirty = false;
                await this.drive.disconnect();
                this.update();
                libraryMgr?.refresh();
                toast('Drive disconnesso', 'info');
                // Riapri il modal QR così la LIM è pronta a ricevere una nuova connessione
                if (window.eduBoardConnect) setTimeout(() => window.eduBoardConnect.show(), 400);
            });
            // Chiudi cliccando fuori
            setTimeout(() => {
                document.addEventListener('click', function closePanel(e) {
                    if (!panel.contains(e.target) && e.target !== document.getElementById('drive-fab')) {
                        panel.remove();
                        document.removeEventListener('click', closePanel);
                    }
                });
            }, 100);
        } else {
            panel.remove(); // toggle
        }
    }

    _esc(str) { return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
}


// =============================================================================
// SEZIONE 3b — CSS INIETTATO
// Stili per colori cartelle e drag-and-drop (iniettati nel <head>)
// =============================================================================

function _injectDriveStyles() {
    if (document.getElementById('drive-extra-styles')) return; // già iniettato
    const style = document.createElement('style');
    style.id = 'drive-extra-styles';
    style.textContent = `
/* ── Colori cartelle ── */
.folder-color-dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    cursor: pointer;
    flex-shrink: 0;
    border: 1px solid rgba(0,0,0,0.2);
    transition: transform 0.1s;
    margin-right: 4px;
}
.folder-color-dot.no-color {
    background: transparent;
    border: 1px dashed rgba(0,0,0,0.25);
}
.folder-color-dot:hover { transform: scale(1.3); }
.folder-color-popup {
    position: fixed;
    background: var(--bg-elevated, #1e293b);
    border: 1px solid rgba(255,255,255,0.12);
    border-radius: 10px;
    padding: 8px;
    display: grid;
    grid-template-columns: repeat(5, 24px);
    gap: 5px;
    z-index: 9999;
    box-shadow: 0 6px 20px rgba(0,0,0,0.5);
}
.folder-color-swatch {
    width: 24px;
    height: 24px;
    border-radius: 5px;
    cursor: pointer;
    border: 2px solid transparent;
    transition: border-color 0.1s, transform 0.1s;
}
.folder-color-swatch:hover { transform: scale(1.18); border-color: rgba(255,255,255,0.5); }
.folder-color-swatch.selected { border-color: white; box-shadow: 0 0 0 1px rgba(255,255,255,0.4); }
/* Swatch "nessun colore" */
.no-color-swatch {
    background: rgba(255,255,255,0.06);
    color: rgba(255,255,255,0.45);
    display: flex;
    align-items: center;
    justify-content: center;
}
.no-color-swatch:hover { color: rgba(255,255,255,0.8); }

/* ── Struttura ad albero: linee verticali ── */
.tree-subtree {
    position: relative;
    margin-left: 14px;
    padding-left: 8px;
    border-left: 1.5px solid rgba(148,163,184,0.20);
}
/* ── Linguetta cartella (stile OneNote verticale) ── */
.tree-item.folder-tab {
    border-radius: 0 5px 5px 0;
    transition: background 0.15s, filter 0.15s, border-left-color 0.15s;
}
.tree-item.folder-tab:hover {
    filter: brightness(1.35);
}
.tree-item.folder-tab.selected {
    filter: brightness(1.55) saturate(1.2);
    outline: 1px solid rgba(255,255,255,0.20);
    outline-offset: -1px;
}
/* ── Lezione indentata (sotto-pagina stile OneNote) ── */
.tree-item.lesson.lesson-indented {
    padding-left: 24px;
    opacity: 0.88;
    font-size: 0.93em;
}

/* ── Drag and drop ── */
.tree-drop-target {
    background: rgba(59, 130, 246, 0.2);
    border: 1px dashed rgba(59, 130, 246, 0.6);
    border-radius: 4px;
}
`;
    document.head.appendChild(style);
}

// =============================================================================
// SEZIONE 3b — EduBoardConnect
// Gestisce il pannello QR per connettere Drive via telefono (backend: Firebase RTDB)
// =============================================================================

const FIREBASE_DB      = 'https://eduboard-connect-default-rtdb.europe-west1.firebasedatabase.app';
const FIREBASE_API_KEY = 'AIzaSyAQqLPBBFXUKACLrChHrJljQfnlWA_tGg8';

// Login anonimo Firebase — richiesto dalle regole sicure del DB (auth != null).
// Invisibile per l'utente: nessuna schermata, nessun click. Token cache 1h con buffer 5min.
async function _fbAuthToken() {
    const cached = localStorage.getItem('ec_fb_idtoken');
    const expiry = parseInt(localStorage.getItem('ec_fb_expiry') || '0', 10);
    if (cached && Date.now() < expiry - 300000) return cached;
    const res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${FIREBASE_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ returnSecureToken: true })
    });
    if (!res.ok) throw new Error('Firebase auth fallita: ' + res.status);
    const data = await res.json();
    const newExpiry = Date.now() + (parseInt(data.expiresIn, 10) || 3600) * 1000;
    localStorage.setItem('ec_fb_idtoken', data.idToken);
    localStorage.setItem('ec_fb_expiry', String(newExpiry));
    return data.idToken;
}

class EduBoardConnect {
    constructor() {
        this._limId          = this._getLimId();
        this._eventSource       = null;
        this._photoEventSource  = null;
        this._timerEventSource  = null;
        this._seenPhotoIds      = new Set();
        this._timerTickInt      = null;
        this._alarmInt       = null;
        this._panel          = null;
        this._phoneConnected = false;
        this._timerWasActive = false;
        this._audioCtx       = null;
        // Sblocca AudioContext al primo gesto utente sulla LIM
        const unlockAudio = () => {
            if (!this._audioCtx) {
                try { this._audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch(_) {}
            }
            if (this._audioCtx?.state === 'suspended') this._audioCtx.resume().catch(() => {});
        };
        ['click','touchstart','keydown'].forEach(ev => document.addEventListener(ev, unlockAudio, { once: false, passive: true }));
        // Avvia subito l'ascolto Firebase: l'EventSource sopravvive ai reload del SW
        // e permette al telefono di riconnettersi senza dover riaprire il pannello QR.
        this._startListening();
        this._startPhotoListening();
        this._startTimerListening();
    }

    // ID univoco per questa finestra LIM — sessionStorage (per-tab) evita che
    // due finestre dello stesso profilo Chrome condividano lo stesso ID e si
    // "rubino" la sessione EduConnect a vicenda.
    _getLimId() {
        // localStorage (non sessionStorage): l'ID sopravvive ai reload automatici del SW,
        // così EduConnect non perde il riferimento alla LIM e l'auto-disconnect funziona.
        // Ogni profilo Chrome ha localStorage separato → nessun conflitto tra LIM diverse.
        let id = localStorage.getItem('ec_lim_id');
        if (!id || id.includes('-')) {
            // Assente o vecchio UUID → genera codice breve (es. "ALF3", "GMA7")
            // Esclude I/O (confusi con 1/0) e le cifre 0/1.
            const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
            const D = '23456789';
            id = L[Math.floor(Math.random()*L.length)]
               + L[Math.floor(Math.random()*L.length)]
               + L[Math.floor(Math.random()*L.length)]
               + D[Math.floor(Math.random()*D.length)];
            localStorage.setItem('ec_lim_id', id);
        }
        return id;
    }

    // Mostra il pannello QR (modal centrato a due colonne)
    show() {
        if (this._panel) { this._panel.style.display = 'flex'; this._startListening(); return; }

        const panel = document.createElement('div');
        panel.id = 'ec-panel';
        const limCode = this._limId; // già un codice breve (es. "ALF3")
        panel.innerHTML = `
            <div class="ec-modal-box">
                <!-- Colonna sinistra: logo + QR + codice LIM -->
                <div class="ec-col-left">
                    <img src="./icon-192x192.png" alt="EduBoard" style="width:52px;height:52px;border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,0.12)">
                    <div style="font-size:1rem;font-weight:700;color:#1e293b;letter-spacing:-0.01em"><span style="color:#3b82f6">Edu</span>Board</div>
                    <div class="ec-qr-wrap">
                        <div id="ec-qr-canvas" class="ec-qr-canvas"></div>
                        <div class="ec-qr-loading" id="ec-qr-loading">Generazione QR...</div>
                    </div>
                    <div style="text-align:center;margin-top:2px">
                        <div style="font-size:0.65rem;color:#94a3b8;letter-spacing:0.04em;text-transform:uppercase;margin-bottom:2px">Codice LIM</div>
                        <span id="ec-lim-code" style="font-size:1.6rem;color:#0f172a;letter-spacing:0.22em;font-weight:800;font-family:monospace">${limCode}</span>
                    </div>
                    <div class="ec-status" id="ec-status">
                        <span class="ec-dot"></span> In attesa del telefono...
                    </div>
                </div>
                <!-- Colonna destra: azioni -->
                <div class="ec-col-right">
                    <div style="font-size:1rem;font-weight:700;color:#1e293b;margin-bottom:4px">Connetti con</div>
                    <div style="font-size:0.78rem;color:#64748b;margin-bottom:8px">Scansiona il QR con il telefono o accedi dal PC</div>
                    <!-- Pulsante Google OAuth (dal PC) -->
                    <button class="ec-btn-google" id="ec-btn-manual">
                        <svg viewBox="0 0 24 24" width="18" height="18"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
                        Accedi con Google
                    </button>
                    <div class="ec-divider">oppure</div>
                    <!-- Installa app telefono -->
                    <button class="ec-btn-install" id="ec-btn-install">📱 Installa EduBoard Connect</button>
                    <div style="flex:1"></div>
                    <!-- Skip -->
                    <button class="ec-btn-skip" id="ec-btn-skip">Continua senza Drive</button>
                </div>
            </div>`;
        document.body.appendChild(panel);
        this._panel = panel;

        // Chiudi overlay cliccando sul backdrop
        panel.addEventListener('click', (e) => {
            if (e.target === panel) this.hide();
        });

        panel.querySelector('#ec-btn-install').addEventListener('click', () => this._switchToInstall());
        panel.querySelector('#ec-btn-skip').addEventListener('click',    () => this.hide());
        panel.querySelector('#ec-btn-manual').addEventListener('click',  async () => {
            this.hide();
            if (!window.driveMgr) return;
            try {
                await window.driveMgr.connect();
                if (window.driveConnectBtn) window.driveConnectBtn.update();
                window.driveMgr._checkExpiry();
                const greeting = window.driveMgr.userName || window.driveMgr.userEmail;
                toast('Google Drive connesso! Benvenuto, ' + greeting, 'success');
                setTimeout(() => _autoOpenLastLesson(), 800);
            } catch (err) {
                if (err?.message !== 'cancelled') toast('Errore: ' + (err?.message || err), 'error');
            }
        });

        // QR connessione (con limId direttamente nell'URL) — costruito relativo alla
        // pagina corrente (non hardcoded su board.edutechlab.it) così su V2 punta a V2
        // e in produzione punta a produzione. Bug trovato dopo test dal vivo di Fabio
        // (11/07/2026): il telefono si agganciava sempre al connect.html di produzione
        // anche testando su V2, mostrando la UI vecchia pre-v2-048.
        const connectUrl = new URL(`connect.html?lid=${this._limId}`, location.href).href;
        const qrEl      = document.getElementById('ec-qr-canvas');
        const loadingEl = document.getElementById('ec-qr-loading');
        if (qrEl) {
            const img = document.createElement('img');
            img.src = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&ecc=M&data=${encodeURIComponent(connectUrl)}`;
            img.style.cssText = 'width:160px;height:160px;display:block';
            img.alt = 'QR connessione';
            img.onload  = () => { if (loadingEl) loadingEl.style.display = 'none'; };
            img.onerror = () => { if (loadingEl) loadingEl.textContent = 'Errore QR'; };
            qrEl.appendChild(img);
        }

        this._startListening();
    }

    _switchToInstall() {
        // Nel nuovo layout a due colonne non c'è la vista install inline:
        // usiamo il popup separato e nascondiamo il panel principale
        this.hide();
        this.showInstallQR();
    }

    showInstallQR() {
        let popup = document.getElementById('ec-install-popup');
        if (!popup) {
            // Stesso fix del QR di connessione: URL relativo alla pagina corrente,
            // non più hardcoded su board.edutechlab.it (vedi commento sopra).
            const installUrl = new URL('connect.html?install=1', location.href).href;
            const installHost = installUrl.replace(/^https?:\/\//, '').replace(/\?.*$/, '')
                .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
            popup = document.createElement('div');
            popup.id = 'ec-install-popup';
            popup.style.cssText = 'position:fixed;inset:0;z-index:10000;background:rgba(15,23,42,0.5);display:flex;align-items:center;justify-content:center;backdrop-filter:blur(4px)';
            popup.innerHTML = `
                <div style="background:#ffffff;border-radius:20px;padding:28px 24px;text-align:center;color:#0f172a;max-width:280px;width:90%;box-shadow:0 16px 48px rgba(15,23,42,0.2);border:1px solid rgba(15,23,42,0.1)">
                    <div style="font-size:1rem;font-weight:700;margin-bottom:4px">📱 Installa EduBoard Connect</div>
                    <div style="font-size:0.75rem;color:#64748b;margin-bottom:16px">Scansiona con il telefono e aggiungi alla schermata Home</div>
                    <img src="https://api.qrserver.com/v1/create-qr-code/?size=300x300&ecc=M&data=${encodeURIComponent(installUrl)}"
                         style="width:180px;height:180px;display:block;margin:0 auto 12px" alt="QR install">
                    <div style="font-size:0.65rem;color:#94a3b8;margin-bottom:16px">${installHost}</div>
                    <button id="ec-install-popup-close" style="background:#3b82f6;color:#fff;border:none;padding:8px 24px;border-radius:8px;cursor:pointer;font-size:0.85rem;font-weight:600">Chiudi</button>
                </div>`;
            document.body.appendChild(popup);
            popup.querySelector('#ec-install-popup-close').addEventListener('click', () => { popup.style.display = 'none'; });
            popup.addEventListener('click', e => { if (e.target === popup) popup.style.display = 'none'; });
        }
        popup.style.display = 'flex';
    }

    _switchToConnect() {
        if (this._panel) this._panel.style.display = 'flex';
        this._startListening();
    }

    hide() {
        if (this._panel) { this._panel.style.display = 'none'; }
        // EventSource resta aperto in background per ricevere il segnale 'transferred'
    }

    _startListening() {
        this._stopListening();
        // Reset stato ogni volta che si (ri)avvia l'ascolto
        const statusEl = document.getElementById('ec-status');
        if (statusEl) statusEl.innerHTML = '<span class="ec-dot"></span> In attesa del telefono...';
        _fbAuthToken().then(fbToken => {
            const es = new EventSource(`${FIREBASE_DB}/sessions/${this._limId}.json?auth=${fbToken}`);
            es.onerror = () => { /* EventSource si riconnette automaticamente */ };
            es.addEventListener('put', (e) => {
                try {
                    const { data } = JSON.parse(e.data);
                    if (!data) return; // null = vuoto o appena cancellato
                    if (data.status === 'pending') {
                        // Aggiorna UI di conferma
                        const statusEl = document.getElementById('ec-status');
                        if (statusEl) statusEl.innerHTML = '<span style="color:#22c55e">Connesso come ' + data.email + '</span>';
                        // Nascondi pannello PRIMA di aprire lezione (evita decentramento canvas)
                        setTimeout(() => {
                            this.hide();
                            if (window.driveMgr) window.driveMgr._onExternalToken(data.token, data.email, data.expiry);
                            this._onExternalConnect(data.email);
                            // Pulisci sessione da Firebase (l'EventSource resta aperto per 'transferred')
                            fetch(`${FIREBASE_DB}/sessions/${this._limId}.json?auth=${fbToken}`, { method: 'DELETE' }).catch(() => {});
                        }, 800);
                    } else if (data.status === 'transferred') {
                        // Questa LIM è stata scalzata da un'altra sessione dello stesso account
                        toast('Sessione Drive trasferita ad un\'altra classe.', 'info');
                        (async () => {
                            // Salva lo stato corrente prima di disconnettersi (es. immagine riposizionata non ancora auto-salvata)
                            if (window.libraryMgr?.currentFileId) {
                                try { await window.libraryMgr.overwriteCurrentLesson(true); } catch(_) {}
                            }
                            if (window.driveMgr) window.driveMgr.disconnect();
                            if (window.driveConnectBtn) window.driveConnectBtn.update();
                            fetch(`${FIREBASE_DB}/sessions/${this._limId}.json?auth=${fbToken}`, { method: 'DELETE' }).catch(() => {});
                            // Riapri il modal QR: la LIM è libera e pronta a ricevere una nuova connessione
                            setTimeout(() => this.show(), 600);
                        })();
                    }
                } catch(_) { /* silenzioso */ }
            });
            this._eventSource = es;
            // L'idToken dura 1h: riapre la connessione con un token fresco prima che scada
            this._fbRefreshTimer = setTimeout(() => this._startListening(), 50 * 60 * 1000);
        }).catch(err => {
            console.error('[EduBoardConnect] Firebase auth error:', err);
            if (statusEl) statusEl.innerHTML = '<span style="color:#ef4444">Errore connessione database</span>';
        });
    }

    _stopListening() {
        if (this._eventSource) { this._eventSource.close(); this._eventSource = null; }
        if (this._fbRefreshTimer) { clearTimeout(this._fbRefreshTimer); this._fbRefreshTimer = null; }
    }

    _onExternalConnect(email) {
        this._phoneConnected = true;
        this._phoneEmail = email;
        this._updateBell();
        if (window.driveConnectBtn) window.driveConnectBtn.update();
    }

    // Ascolto foto dal telefono via Firebase RTDB (push-based, non più polling).
    // Ogni foto inviata dal telefono è un push-child sotto /photos/{limId};
    // qui riceviamo sia lo snapshot iniziale (path "/") sia i push successivi
    // (path "/-pushId"), e cancelliamo ogni nodo consumato per tenere pulito il DB.
    _startPhotoListening() {
        if (this._photoEventSource) { this._photoEventSource.close(); this._photoEventSource = null; }
        this._pendingPhotos = this._pendingPhotos || [];

        _fbAuthToken().then(fbToken => {
            const es = new EventSource(`${FIREBASE_DB}/photos/${this._limId}.json?auth=${fbToken}`);
            es.onerror = () => { /* si riconnette automaticamente */ };
            es.addEventListener('put', (e) => this._onPhotoEvent(e, fbToken));
            es.addEventListener('patch', (e) => this._onPhotoEvent(e, fbToken));
            this._photoEventSource = es;
            this._photoRefreshTimer = setTimeout(() => this._startPhotoListening(), 50 * 60 * 1000);
        }).catch(err => console.error('[EduBoardConnect] Firebase auth error (photos):', err));
    }

    _onPhotoEvent(e, fbToken) {
        try {
            const { path, data } = JSON.parse(e.data);
            if (!data) return; // cancellazione (nostra stessa pulizia) — ignora

            // path === "/" → snapshot iniziale con più foto già presenti (es. dopo un reload)
            const entries = path === '/' ? Object.entries(data) : [[path.slice(1), data]];
            for (const [photoId, photo] of entries) {
                if (this._seenPhotoIds.has(photoId)) continue;
                this._seenPhotoIds.add(photoId);
                this._pendingPhotos.push(photo);
                // Consumata: cancella dal DB (la LIM la tiene già in memoria locale)
                fetch(`${FIREBASE_DB}/photos/${this._limId}/${photoId}.json?auth=${fbToken}`, { method: 'DELETE' }).catch(() => {});
            }
            this._updateBell();
        } catch (_) { /* silenzioso */ }
    }

    _updateBell() {
        const bell  = document.getElementById('photo-bell-btn');
        const badge = document.getElementById('photo-bell-badge');
        if (!bell) return;
        // Mostra la campanella se il telefono è connesso o ci sono foto in attesa
        const hasPending = (this._pendingPhotos || []).filter(p => !p.added).length > 0;
        bell.style.display = (this._phoneConnected || hasPending) ? 'flex' : 'none';
        if (!badge) return;
        const count = (this._pendingPhotos || []).filter(p => !p.added).length;
        badge.textContent = count > 9 ? '9+' : String(count);
        badge.style.display = count > 0 ? 'flex' : 'none';
        if (count > 0) bell.classList.add('bell-has-photos');
        else           bell.classList.remove('bell-has-photos');
        // Ding di notifica quando arrivano foto nuove
        if (this._lastPhotoCount === undefined) this._lastPhotoCount = 0;
        const isNew = count > this._lastPhotoCount;
        if (isNew) this._chime(1046.5, 0.5, 0.35); // Do6, un ding pulito
        this._lastPhotoCount = count;
        // Campanella foto in fullscreen — compare SOLO quando si è in fullscreen e ci sono foto
        const fsBell  = document.getElementById('fs-photo-bell');
        const fsBadge = document.getElementById('fs-photo-badge');
        if (!fsBell) return;
        const isFullscreen = !!(document.fullscreenElement || document.webkitFullscreenElement);
        if (count > 0 && isFullscreen) {
            fsBell.style.display = 'flex';
            if (isNew) {
                // Riscatta l'animazione rimuovendo e riaggingendo la classe
                fsBell.classList.remove('has-photos');
                void fsBell.offsetWidth; // reflow
                fsBell.classList.add('has-photos');
            } else {
                fsBell.classList.add('has-photos');
            }
        } else {
            fsBell.style.display = 'none';
            fsBell.classList.remove('has-photos');
        }
        if (fsBadge) {
            fsBadge.textContent = count > 9 ? '9+' : String(count);
            fsBadge.style.display = (count > 0 && isFullscreen) ? 'flex' : 'none';
        }
    }

    openPhotoPanel() {
        let panel = document.getElementById('photo-notif-panel');
        if (!panel) {
            panel = document.createElement('div');
            panel.id = 'photo-notif-panel';
            document.body.appendChild(panel);
        }
        this._renderPhotoPanel(panel);
        panel.style.display = 'flex';
    }

    _renderPhotoPanel(panel) {
        const photos = this._pendingPhotos || [];
        panel.innerHTML = `
            <div class="pnp-header">
                <span class="pnp-title">📷 Foto ricevute (${photos.length})</span>
                <button class="pnp-close" id="pnp-close-btn">✕</button>
            </div>
            <div class="pnp-body">
                ${photos.length === 0
                    ? '<div class="pnp-empty">Nessuna foto ricevuta</div>'
                    : photos.map((p, i) => `
                        <div class="pnp-item${p.added ? ' pnp-item-added' : ''}" data-idx="${i}">
                            <img src="${p.dataUrl}" alt="${p.name}" class="pnp-thumb">
                            <div class="pnp-item-info">
                                <div class="pnp-item-name">${p.name}</div>
                                <button class="pnp-add-btn" data-idx="${i}">${p.added ? '+ Aggiungi di nuovo' : 'Aggiungi alla lavagna'}</button>
                            </div>
                            <button class="pnp-del-btn" data-idx="${i}" title="Rimuovi">✕</button>
                        </div>
                    `).join('')}
            </div>
            ${photos.length > 0 ? '<button class="pnp-clear-btn" id="pnp-clear-btn">Cancella tutte</button>' : ''}
        `;

        panel.querySelector('#pnp-close-btn').addEventListener('click', () => {
            panel.style.display = 'none';
        });

        panel.querySelectorAll('.pnp-add-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.idx);
                this._addPhotoToCanvas(idx);
                this._renderPhotoPanel(panel); // Aggiorna UI
                this._updateBell();
            });
        });

        panel.querySelectorAll('.pnp-del-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.idx);
                this._pendingPhotos.splice(idx, 1);
                this._renderPhotoPanel(panel);
                this._updateBell();
            });
        });

        const clearBtn = panel.querySelector('#pnp-clear-btn');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                this._pendingPhotos = [];
                this._renderPhotoPanel(panel);
                this._updateBell();
            });
        }
    }

    _addPhotoToCanvas(idx) {
        const photo = (this._pendingPhotos || [])[idx];
        if (!photo) return;
        const img = new Image();
        img.onload = () => {
            if (window.objectLayer?.addObject) {
                // Stessa regola dell'import da file (app.js: _fitSizeToPage/_getPageCenter):
                // dentro l'area di stampa, mai a piena risoluzione, centrata sul FOGLIO e non
                // sulla vista — prima questa funzione aveva una logica tutta sua (60% della
                // finestra visibile), e le foto dal telefono restavano troppo grandi e fuori
                // dal foglio mentre i PDF, già corretti altrove, andavano bene (segnalato da
                // Fabio il 19/09/2026).
                const { w: W, h: H } = (typeof _fitSizeToPage === 'function')
                    ? _fitSizeToPage(img.naturalWidth, img.naturalHeight)
                    : { w: img.naturalWidth, h: img.naturalHeight };
                const center = (typeof _getPageCenter === 'function')
                    ? _getPageCenter()
                    : { x: img.naturalWidth / 2, y: img.naturalHeight / 2 };
                const x = center.x - W / 2;
                const y = center.y - H / 2;
                const obj = window.objectLayer.addObject('image', img, x, y, W, H);
                if (obj) window.objectLayer.bringToFront(obj.id);
                if (typeof toast === 'function') toast('Foto aggiunta alla lavagna', 'success');
                // Marca come aggiunta ma permette di riaggiungerla — il badge si azzera
                photo.added = true;
            } else {
                if (typeof toast === 'function') toast('Errore: objectLayer non disponibile', 'error');
            }
        };
        img.src = photo.dataUrl;
    }

    // Ascolto timer dal telefono via Firebase RTDB: il PUT/DELETE del telefono
    // arriva qui in tempo reale, poi il countdown a schermo è un tick locale
    // (nessuna chiamata di rete al secondo).
    _startTimerListening() {
        if (this._timerEventSource) { this._timerEventSource.close(); this._timerEventSource = null; }

        _fbAuthToken().then(fbToken => {
            const es = new EventSource(`${FIREBASE_DB}/timer/${this._limId}.json?auth=${fbToken}`);
            es.onerror = () => { /* si riconnette automaticamente */ };
            es.addEventListener('put', (e) => {
                try {
                    const { data } = JSON.parse(e.data);
                    this._onTimerData(data);
                } catch (_) { /* silenzioso */ }
            });
            this._timerEventSource = es;
            this._timerRefreshTimer = setTimeout(() => this._startTimerListening(), 50 * 60 * 1000);
        }).catch(err => console.error('[EduBoardConnect] Firebase auth error (timer):', err));
    }

    // Riceve lo stato del timer (null = fermato, {active,seconds,startedAt} = avviato)
    // e gestisce il tick locale di rendering (1/s) senza altre chiamate di rete.
    _onTimerData(data) {
        if (this._timerTickInt) { clearInterval(this._timerTickInt); this._timerTickInt = null; }

        if (!data) { this._updateTimer({ active: false }); return; }

        const tick = () => {
            const elapsed = Math.floor((Date.now() - data.startedAt) / 1000);
            if (elapsed >= data.seconds) {
                clearInterval(this._timerTickInt);
                this._timerTickInt = null;
                this._updateTimer({ active: false, expired: true });
            } else {
                this._updateTimer({ active: true, seconds: data.seconds, startedAt: data.startedAt });
            }
        };
        tick();
        this._timerTickInt = setInterval(tick, 1000);
    }

    // Nota singola tipo "campanella": onda triangolare (più calda del sine puro) con
    // attacco morbido + decadimento esponenziale, invece del beep a scatto secco.
    _beep(freq, duration, volume) {
        const ctx = this._audioCtx;
        if (!ctx) return;
        try {
            const now  = ctx.currentTime;
            const osc  = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.frequency.value = freq;
            const peak = volume || 0.35;
            gain.gain.setValueAtTime(0.0001, now);
            gain.gain.exponentialRampToValueAtTime(peak, now + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
            osc.start(now);
            osc.stop(now + duration + 0.02);
        } catch(_) {}
    }

    // Come _beep ma con un'armonica (quinta giusta) sopra a volume ridotto: dà il
    // timbro "campana"/carillon invece del tono secco a onda singola.
    _chime(freq, duration, volume) {
        this._beep(freq, duration, volume);
        this._beep(freq * 1.5, duration * 0.8, (volume || 0.35) * 0.4);
    }

    _stopAlarm() {
        if (this._alarmInt) {
            clearInterval(this._alarmInt);
            this._alarmInt = null;
        }
    }

    _startAlarm() {
        if (this._alarmInt) return; // già attivo
        // Accordo campana scolastica (Sol-Do-Mi ascendente), ripetuto ogni 2.5s —
        // udibile in classe ma non un buzzer acuto.
        const ring = () => {
            this._chime(783.99, 0.5, 0.45);               // Sol5
            setTimeout(() => this._chime(1046.5, 0.5, 0.45), 180); // Do6
            setTimeout(() => this._chime(1318.5, 0.6, 0.45), 360); // Mi6
        };
        ring();
        this._alarmInt = setInterval(ring, 2500);
    }

    _updateTimer(data) {
        // Crea/aggiorna overlay timer sulla LIM
        let overlay = document.getElementById('eduboard-timer-overlay');

        // Caso: KV eliminato (STOP premuto dal telefono) → ferma allarme
        if (!data.active && !data.expired) {
            this._stopAlarm();
            this._timerWasActive = false;
            if (overlay) overlay.style.display = 'none';
            return;
        }

        // Caso: timer scaduto (expired) → avvia allarme in loop + overlay rosso lampeggiante
        if (data.expired) {
            if (!this._alarmInt) {
                // Prima volta che vediamo expired: avvia allarme
                this._startAlarm();
                if (typeof toast === 'function') toast('⏰ Tempo scaduto!', 'info');
            }
            this._timerWasActive = false;
            if (!overlay) {
                overlay = document.createElement('div');
                overlay.id = 'eduboard-timer-overlay';
                overlay.style.cssText = `
                    position:fixed; top:20px; right:20px; z-index:8000;
                    background:rgba(15,23,42,0.92); color:#ef4444;
                    border-radius:16px; padding:16px 24px; font-size:2rem;
                    font-weight:700; font-family:system-ui; letter-spacing:0.05em;
                    box-shadow:0 8px 32px rgba(0,0,0,0.4); backdrop-filter:blur(8px);
                    border:2px solid #ef4444; min-width:120px; text-align:center;
                    animation:timerExpiredBlink 1s step-start infinite;
                `;
                // Aggiunge keyframes per il lampeggio se non già presenti
                if (!document.getElementById('timer-expired-style')) {
                    const st = document.createElement('style');
                    st.id = 'timer-expired-style';
                    st.textContent = '@keyframes timerExpiredBlink { 0%,100%{opacity:1} 50%{opacity:0.35} }';
                    document.head.appendChild(st);
                }
                document.body.appendChild(overlay);
            }
            overlay.style.display = 'block';
            overlay.style.color = '#ef4444';
            overlay.style.border = '2px solid #ef4444';
            overlay.style.animation = 'timerExpiredBlink 1s step-start infinite';
            overlay.textContent = '⏰ TEMPO SCADUTO!';
            return;
        }

        // Caso: timer attivo
        this._timerWasActive = true;
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'eduboard-timer-overlay';
            overlay.style.cssText = `
                position:fixed; top:20px; right:20px; z-index:8000;
                background:rgba(15,23,42,0.92); color:#f1f5f9;
                border-radius:16px; padding:16px 24px; font-size:2.5rem;
                font-weight:700; font-family:system-ui; letter-spacing:0.05em;
                box-shadow:0 8px 32px rgba(0,0,0,0.4); backdrop-filter:blur(8px);
                border:1px solid rgba(255,255,255,0.1); min-width:120px; text-align:center;
            `;
            document.body.appendChild(overlay);
        }
        overlay.style.display = 'block';
        overlay.style.animation = '';
        overlay.style.border = '1px solid rgba(255,255,255,0.1)';
        // Calcola tempo rimanente
        const elapsed = Math.floor((Date.now() - data.startedAt) / 1000);
        const remaining = Math.max(0, data.seconds - elapsed);
        const m = Math.floor(remaining / 60);
        const s = remaining % 60;
        overlay.textContent = `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
        // Rosso quando < 10 secondi
        overlay.style.color = remaining < 10 ? '#ef4444' : '#f1f5f9';
    }

}

// =============================================================================
// SEZIONE 4 — INIT
// Collegamento globale: istanziazione e wiring degli event listener
// =============================================================================

let driveMgr, libraryMgr, driveConnectBtn;

/**
 * initDrive() — chiamata dal DOMContentLoaded in app.js
 * (oppure si attiva automaticamente tramite window load listener)
 */
function initDrive() {
    _injectDriveStyles();

    driveMgr        = new DriveManager();
    libraryMgr      = new LibraryManager(driveMgr);
    driveConnectBtn = new DriveConnectButton(driveMgr);
    window.eduBoardConnect = new EduBoardConnect();
    // Ascolto foto/timer già avviato nel costruttore (stesso pattern delle sessioni Drive)

    document.getElementById('photo-bell-btn')?.addEventListener('click', () => {
        window.eduBoardConnect?.openPhotoPanel();
    });
    document.getElementById('fs-photo-bell')?.addEventListener('click', () => {
        window.eduBoardConnect?.openPhotoPanel();
    });

    // Aggiorna la campanella fullscreen quando si entra/esce dal fullscreen
    const _onFullscreenChange = () => window.eduBoardConnect?._updateBell();
    document.addEventListener('fullscreenchange',       _onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', _onFullscreenChange);

    // Esponi come globali window.* — necessario per AutoSaveManager (onDirty usa window.libraryMgr e window.driveMgr)
    window.driveMgr        = driveMgr;
    window.libraryMgr      = libraryMgr;
    window.driveConnectBtn = driveConnectBtn;

    // Ripristina sessione precedente (se il token è ancora valido)
    const restored = driveMgr._loadSession();
    if (restored) {
        driveConnectBtn.update();
        window.eduBoardConnect._updateBell();
        if (driveMgr.isConnected()) {
            // Pre-carica la libreria in background all'avvio (senza aprire il pannello)
            // → quando l'utente la apre per la prima volta, è già pronta
            setTimeout(() => libraryMgr.refresh(), 800);
            // Apri ultima lezione
            setTimeout(() => _autoOpenLastLesson(), 1200);
        }
    }

    // ── Pulsante chiudi pannello libreria (×) ─────────────────────────────
    document.getElementById('library-close')?.addEventListener('click', () => {
        const panel = document.getElementById('library-panel');
        panel?.classList.remove('open');
        if (typeof _updateLibraryTabArrow === 'function') _updateLibraryTabArrow(panel);
    });

    // ── Tab freccia sinistra e destra (apri/chiudi libreria) ──────────────
    function _setupLibraryTab(tabId, side) {
        document.getElementById(tabId)?.addEventListener('click', () => {
            const panel = document.getElementById('library-panel');
            if (!panel) return;
            const isOpen  = panel.classList.contains('open');
            const curSide = panel.dataset.side || 'left';

            if (isOpen && curSide === side) {
                // Chiudi se già aperto dallo stesso lato
                panel.classList.remove('open');
            } else {
                // Apri (o cambia lato)
                panel.dataset.side = side;
                panel.classList.toggle('from-right', side === 'right');
                panel.classList.add('open');
                if (typeof libraryMgr !== 'undefined' && libraryMgr) {
                    // ⚠️ 20/09/2026 — Qui (apertura dalla freccetta) prima partiva sempre
                    // un _backgroundRefresh: l'albero veniva ricostruito da capo dalla
                    // cartella madre ad ogni apertura. Ora la libreria si carica una sola
                    // volta e poi resta com'è: si limita a rievidenziare e ricentrare.
                    if (libraryMgr._treeLoaded) libraryMgr._highlightCurrentLesson();
                    else libraryMgr.refresh();
                }
            }
            _syncLibraryTabArrows(panel);
        });
    }
    _setupLibraryTab('library-tab-left',  'left');
    _setupLibraryTab('library-tab-right', 'right');

    // ── Pulsante "Nuova lavagna" nel pannello ──────────────────────────────
    document.getElementById('library-new-board')?.addEventListener('click', () => {
        projectMgr.newBoard();
    });

    // ── Pulsante "Nuova cartella" nel pannello ─────────────────────────────
    document.getElementById('library-new-folder')?.addEventListener('click', () => {
        libraryMgr.createFolder(libraryMgr.currentFolderId);
    });

    // ── Pulsante "Salva qui" nel pannello ──────────────────────────────────
    document.getElementById('library-save-here')?.addEventListener('click', () => {
        libraryMgr.saveCurrentLesson(libraryMgr.currentFolderId);
    });

    // ── Pulsante Salva in header — sovrascrive projectMgr.save con Drive ──
    // (solo se Drive è connesso, altrimenti usa il salvataggio locale)
    const btnSave = document.getElementById('btn-save');
    if (btnSave) {
        btnSave.addEventListener('click', (e) => {
            if (driveMgr.isConnected()) {
                e.stopImmediatePropagation(); // blocca il listener di app.js (salvataggio locale)
                libraryMgr.saveCurrentLesson(libraryMgr.currentFolderId);
            }
            // Se non connesso: il listener originale di app.js gestisce il salvataggio locale
        }, true); // capture=true → intercetta prima del listener in app.js
    }

    driveMgr._watchExpiry();

    // Il token è ora salvato in localStorage: _loadSession() lo ritrova già al prossimo avvio.
    // trySilentConnect() resta disponibile ma non viene chiamato automaticamente —
    // il modal GIS che mostrava causava confusione nell'UI.

    console.log('EduBoard Drive — inizializzato.');
}

// Auto-init se caricato dopo DOMContentLoaded
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDrive);
} else {
    initDrive();
}
