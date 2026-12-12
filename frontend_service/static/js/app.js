const App = (() => {
    const els = {
        urlInput: document.getElementById("url-input"),
        submitBtn: document.getElementById("submit-btn"),
        formMsg: document.getElementById("form-message"),
        panelHeader: document.getElementById("panel-header"),
        panelTitle: document.getElementById("panel-title"),
        panelToggle: document.getElementById("panel-toggle"),
        panelBody: document.getElementById("panel-body"),
        activeTasks: document.getElementById("active-tasks"),
        tracksList: document.getElementById("tracks-list"),
        confirmBar: document.getElementById("confirm-bar"),
        confirmCount: document.getElementById("confirm-count"),
        undoBtn: document.getElementById("undo-btn"),
        redoBtn: document.getElementById("redo-btn"),
        discardBtn: document.getElementById("discard-btn"),
        confirmBtn: document.getElementById("confirm-btn"),
        userBadge: document.getElementById("user-badge"),
    };

    let tracks = new Map();        // id -> серверная копия трека
    let trackElements = new Map(); // id -> DOM-карточка
    let timelines = new Map();     // id -> timeline instance
    let previews = new Map();      // id -> preview player
    let ranges = new Map();        // id -> {start, end} текущий отрезок (staged или серверный)
    let confirmed = new Set();     // id подтверждённых треков
    let pollTimer = null;
    let panelOpen = false;

    // ---------- Рендер задач ----------
    function renderTasks(tasks) {
        els.activeTasks.innerHTML = "";
        if (!tasks.length) {
            els.activeTasks.innerHTML = '<div class="tracks-empty">Нет активных загрузок.</div>';
            return;
        }
        for (const t of tasks) {
            const div = document.createElement("div");
            div.className = "task-item";
            div.innerHTML = `
                <span class="task-url">${escapeHtml(t.url)}</span>
                <div class="task-bar"><div class="task-bar-fill" style="width:${t.progress}%"></div></div>
                <span class="task-status ${t.status}">${statusLabel(t.status, t.progress)}</span>`;
            els.activeTasks.appendChild(div);
        }
    }

    function statusLabel(s, p) {
        if (s === "completed") return "Готово";
        if (s === "downloading") return "Скачивается " + p + "%";
        return "В очереди";
    }

    // ---------- Рендер треков (инкрементальный) ----------
    function renderTracks() {
        const empty = els.tracksList.querySelector(".tracks-empty");
        if (!tracks.size) {
            if (!empty) els.tracksList.innerHTML = '<div class="tracks-empty">Пока ничего не скачано.</div>';
            return;
        }
        if (empty) empty.remove();
        for (const [id, tr] of tracks) {
            if (!trackElements.has(id)) {
                const card = buildTrackCard(id, tr);
                trackElements.set(id, card);
                els.tracksList.appendChild(card);
            }
        }
    }

    function buildTrackCard(id, tr) {
        const tpl = document.getElementById("track-card-template");
        const node = tpl.content.firstElementChild.cloneNode(true);
        node.dataset.id = id;

        node.querySelector(".track-name").textContent = tr.name;
        refreshStatus(id, node);

        const expandBtn = node.querySelector(".btn-expand");
        expandBtn.disabled = false;
        const details = node.querySelector(".track-details");
        const chev = expandBtn.querySelector(".chevron");
        expandBtn.addEventListener("click", () => {
            const open = details.hidden;
            details.hidden = !open;
            chev.classList.toggle("open", open);
            expandBtn.setAttribute("aria-expanded", open);
        });

        // Теги
        const tags = tr.tags || {};
        const bindTag = (cls, field) => {
            const input = node.querySelector("." + cls);
            const val = tags[field] ?? "";
            input.value = val;
            input.dataset.lastValue = val;
            input.addEventListener("change", () => {
                const old = input.dataset.lastValue ?? "";
                const nv = input.value;
                if (nv === old) return;
                History.pushCommand(tagCommand(id, field, old, nv));
            });
        };
        bindTag("tag-title", "title");
        bindTag("tag-artist", "artist");
        bindTag("tag-album", "album");
        bindTag("tag-year", "year");
        bindTag("tag-genre", "genre");

        // Аудио + timeline + превью
        const audio = node.querySelector(".track-audio");
        audio.src = tr.stream_url;
        const region = node.querySelector(".timeline-region");
        const hStart = node.querySelector(".handle-start");
        const hEnd = node.querySelector(".handle-end");
        const tStart = node.querySelector(".t-start");
        const tEnd = node.querySelector(".t-end");
        const trackEl = node.querySelector(".timeline-track");

        const staged = History.getStaged().find(c => c.track_id === id);
        const initStart = staged?.start ?? tr.start;
        const initEnd = staged?.end ?? tr.end;
        ranges.set(id, { start: initStart, end: initEnd });

        let preview = null; // объявляем до tl, чтобы onChange мог его остановить

        const tl = createTimeline({
            trackEl, regionEl: region, handleStart: hStart, handleEnd: hEnd,
            labelStart: tStart, labelEnd: tEnd, duration: tr.duration,
            onChange: (s, e) => {
                const old = ranges.get(id) || { start: tr.start, end: tr.end };
                ranges.set(id, { start: s, end: e });
                if (preview) preview.stop();
                History.pushCommand(rangeCommand(id, old.start, old.end, s, e));
            },
        });
        tl.setRange(initStart, initEnd);
        timelines.set(id, tl);

        preview = createPreviewPlayer({
            audio,
            playBtn: node.querySelector(".btn-play"),
            barEl: node.querySelector(".preview-bar"),
            fillEl: node.querySelector(".preview-fill"),
            headEl: node.querySelector(".preview-head"),
            timeEl: node.querySelector(".preview-time"),
            getRange: () => ranges.get(id) || { start: tr.start, end: tr.end },
        });
        previews.set(id, preview);

        // применяем staged-теги поверх серверных
        if (staged && staged.tags) {
            for (const [f, v] of Object.entries(staged.tags)) {
                const inp = node.querySelector(".tag-" + f);
                if (inp) { inp.value = v; inp.dataset.lastValue = v; }
            }
        }

        return node;
    }

    // ---------- Публичные методы для history ----------
    function setTrackTag(id, field, val) {
        const card = trackElements.get(id);
        if (!card) return;
        const inp = card.querySelector(".tag-" + field);
        if (inp) { inp.value = val; inp.dataset.lastValue = val; }
        refreshStatus(id);
    }

    function setTrackRange(id, s, e) {
        ranges.set(id, { start: s, end: e });
        const tl = timelines.get(id);
        if (tl) tl.setRange(s, e);
        const pv = previews.get(id);
        if (pv) pv.stop();
        refreshStatus(id);
    }

    function refreshStatus(id, node) {
        const card = node || trackElements.get(id);
        if (!card) return;
        const st = card.querySelector(".track-status");
        const dirty = History.isDirty(id);
        if (dirty) { st.textContent = "изменено"; st.className = "track-status dirty"; }
        else if (confirmed.has(id)) { st.textContent = "подтверждён"; st.className = "track-status confirmed"; }
        else { st.textContent = "готов"; st.className = "track-status"; }
    }

    function renderStatuses() {
        for (const id of trackElements.keys()) refreshStatus(id);
    }

    // ---------- Плашка ----------
    function updatePanel(tasks) {
        const active = tasks.filter(t => t.status !== "completed");
        const hasActive = active.length > 0;
        const allDone = !hasActive && tracks.size > 0;

        if (allDone) els.panelTitle.textContent = "Все загрузки завершены";
        else if (hasActive) els.panelTitle.textContent = `Загрузка: ${active.length}`;
        else els.panelTitle.textContent = "Нет активных загрузок";

        const canExpand = hasActive || tracks.size > 0;
        els.panelToggle.disabled = !canExpand;
        els.panelHeader.classList.toggle("locked", !canExpand);
    }

    function togglePanel() {
        if (els.panelToggle.disabled) return;
        panelOpen = !panelOpen;
        els.panelBody.hidden = !panelOpen;
        els.panelToggle.querySelector(".chevron").classList.toggle("open", panelOpen);
    }

    // ---------- Панель подтверждения ----------
    function updateConfirmBar() {
        els.confirmBar.hidden = tracks.size === 0;
        const dirty = History.count();
        els.confirmBar.classList.toggle("dirty", dirty > 0);
        els.confirmCount.textContent = dirty > 0
            ? `${dirty} несохранённых изменени${dirty === 1 ? "й" : "й"}`
            : "Нет изменений — подтверждение возьмёт треки целиком";
    }

    // ---------- Данные ----------
    async function poll() {
        try {
            const tasks = await Api.getTasks();
            renderTasks(tasks);
            const fresh = await Api.getTracks();
            let added = false;
            for (const t of fresh) if (!tracks.has(t.id)) { tracks.set(t.id, t); added = true; }
            if (added) renderTracks();
            updatePanel(tasks);
            updateConfirmBar();
        } catch (e) {
            console.error(e);
        }
    }

    async function submit() {
        const url = els.urlInput.value.trim();
        if (!url) return;
        els.submitBtn.disabled = true;
        els.formMsg.className = "form-message";
        els.formMsg.textContent = "Отправляем...";
        try {
            await Api.startDownload(url);
            els.formMsg.className = "form-message ok";
            els.formMsg.textContent = "Задача добавлена в очередь.";
            els.urlInput.value = "";
            if (!panelOpen) togglePanel();
            poll();
        } catch (e) {
            els.formMsg.className = "form-message err";
            els.formMsg.textContent = "Ошибка: " + e.message;
        } finally {
            setTimeout(() => { els.submitBtn.disabled = false; }, 1500);
        }
    }

    // Собираем ПОЛНОЕ состояние всех треков: staged поверх серверного.
    function buildFullPayload() {
        const stagedList = History.getStaged();
        const payload = [];
        for (const [id, tr] of tracks) {
            const staged = stagedList.find(c => c.track_id === id) || {};
            const r = ranges.get(id) || { start: tr.start, end: tr.end };
            payload.push({
                track_id: id,
                tags: { ...(tr.tags || {}), ...(staged.tags || {}) },
                start: r.start,
                end: r.end,
            });
        }
        return payload;
    }

    async function confirmAll() {
        const payload = buildFullPayload();
        if (!payload.length) return; // нет скачанных треков
        els.confirmBtn.disabled = true;
        try {
            await Api.confirmChanges(payload);
            // трек целиком зафиксирован
            for (const [id] of tracks) confirmed.add(id);
            History.clear();
            renderStatuses();
            updateConfirmBar();
            els.formMsg.className = "form-message ok";
            els.formMsg.textContent = "Изменения подтверждены и отправлены.";
        } catch (e) {
            els.formMsg.className = "form-message err";
            els.formMsg.textContent = "Не удалось подтвердить: " + e.message;
        } finally {
            els.confirmBtn.disabled = false;
        }
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    // ---------- Инициализация ----------
    function init() {
        els.submitBtn.addEventListener("click", submit);
        els.urlInput.addEventListener("keydown", e => { if (e.key === "Enter") submit(); });
        els.panelHeader.addEventListener("click", togglePanel);
        els.undoBtn.addEventListener("click", () => History.undo());
        els.redoBtn.addEventListener("click", () => History.redo());
        els.discardBtn.addEventListener("click", () => {
            History.clear();
            trackElements.clear();
            timelines.clear();
            previews.clear();
            ranges.clear();
            els.tracksList.innerHTML = "";
            renderTracks();
            renderStatuses();
            updateConfirmBar();
        });
        els.confirmBtn.addEventListener("click", confirmAll);

        History.onChange((dirty, undoLen, redoLen) => {
            els.undoBtn.disabled = undoLen === 0;
            els.redoBtn.disabled = redoLen === 0;
            updateConfirmBar();
        });

        poll();
        pollTimer = setInterval(poll, 2000);
    }

    return { init, setTrackTag, setTrackRange };
})();

App.init();