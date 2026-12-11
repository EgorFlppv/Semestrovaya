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

    let tracks = new Map();
    let trackElements = new Map();
    let timelines = new Map();
    let pollTimer = null;
    let panelOpen = false;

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
        const statusEl = node.querySelector(".track-status");
        statusEl.textContent = History.isDirty(id) ? "изменено" : "готов";
        statusEl.classList.toggle("dirty", History.isDirty(id));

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

        const audio = node.querySelector(".track-audio");
        audio.src = tr.stream_url;
        const region = node.querySelector(".timeline-region");
        const hStart = node.querySelector(".handle-start");
        const hEnd = node.querySelector(".handle-end");
        const tStart = node.querySelector(".t-start");
        const tEnd = node.querySelector(".t-end");
        const trackEl = node.querySelector(".timeline-track");

        const tl = createTimeline({
            trackEl, regionEl: region, handleStart: hStart, handleEnd: hEnd,
            labelStart: tStart, labelEnd: tEnd, duration: tr.duration,
            onChange: (s, e) => {
                const old = tracks.get(id);
                History.pushCommand(rangeCommand(id, old.start, old.end, s, e));
            },
        });

        const staged = History.getStaged().find(c => c.track_id === id);
        if (staged) {
            tl.setRange(staged.start ?? tr.start, staged.end ?? tr.end);
            if (staged.tags) {
                for (const [f, v] of Object.entries(staged.tags)) {
                    const inp = node.querySelector(".tag-" + f);
                    if (inp) { inp.value = v; inp.dataset.lastValue = v; }
                }
            }
        } else {
            tl.setRange(tr.start, tr.end);
        }
        timelines.set(id, tl);

        return node;
    }

    function setTrackTag(id, field, val) {
        const card = trackElements.get(id);
        if (!card) return;
        const inp = card.querySelector(".tag-" + field);
        if (inp) { inp.value = val; inp.dataset.lastValue = val; }
        refreshDirty(id);
    }

    function setTrackRange(id, s, e) {
        const tl = timelines.get(id);
        if (tl) tl.setRange(s, e);
        refreshDirty(id);
    }

    function refreshDirty(id) {
        const card = trackElements.get(id);
        if (!card) return;
        const st = card.querySelector(".track-status");
        const dirty = History.isDirty(id);
        st.textContent = dirty ? "изменено" : "готов";
        st.classList.toggle("dirty", dirty);
    }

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

    async function poll() {
        try {
            const tasks = await Api.getTasks();
            renderTasks(tasks);
            const fresh = await Api.getTracks();
            for (const t of fresh) if (!tracks.has(t.id)) tracks.set(t.id, t);
            renderTracks();
            updatePanel(tasks);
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

    async function confirmAll() {
        const changes = History.getStaged();
        if (!changes.length) return;
        els.confirmBtn.disabled = true;
        try {
            await Api.confirmChanges(changes);
            History.clear();
            els.confirmBar.hidden = true;
            for (const id of trackElements.keys()) refreshDirty(id);
        } catch (e) {
            alert("Не удалось подтвердить: " + e.message);
        } finally {
            els.confirmBtn.disabled = false;
        }
    }

    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }

    function init() {
        els.submitBtn.addEventListener("click", submit);
        els.urlInput.addEventListener("keydown", e => { if (e.key === "Enter") submit(); });
        els.panelHeader.addEventListener("click", togglePanel);
        els.undoBtn.addEventListener("click", () => History.undo());
        els.redoBtn.addEventListener("click", () => History.redo());
        els.discardBtn.addEventListener("click", () => {
            History.clear();
            trackElements.clear();
            els.tracksList.innerHTML = "";
            renderTracks();
        });
        els.confirmBtn.addEventListener("click", confirmAll);

        History.onChange((dirty, undoLen, redoLen) => {
            els.confirmBar.hidden = dirty === 0;
            els.confirmCount.textContent = `${dirty} несохранённых изменений`;
            els.undoBtn.disabled = undoLen === 0;
            els.redoBtn.disabled = redoLen === 0;
        });

        poll();
        pollTimer = setInterval(poll, 2000);
    }

    return { init, setTrackTag, setTrackRange };
})();

App.init();