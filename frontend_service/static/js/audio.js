// Timeline с двумя ручками (start/end).
function createTimeline({ trackEl, regionEl, handleStart, handleEnd, labelStart, labelEnd, duration, onChange }) {
    let start = 0, end = duration || 0;
    const total = duration || 0;

    function fmt(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        const m = Math.floor(sec / 60), s = sec % 60;
        return `${m}:${String(s).padStart(2, "0")}`;
    }

    function render() {
        if (!total) return;
        const lp = (start / total) * 100;
        const rp = (end / total) * 100;
        regionEl.style.left = lp + "%";
        regionEl.style.width = (rp - lp) + "%";
        handleStart.style.left = lp + "%";
        handleEnd.style.left = rp + "%";
        labelStart.textContent = fmt(start);
        labelEnd.textContent = fmt(end);
    }

    function fromX(clientX, rect) {
        const frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
        return frac * total;
    }

    function drag(handle, which) {
        const rect = trackEl.getBoundingClientRect();
        function move(e) {
            const cx = e.touches ? e.touches[0].clientX : e.clientX;
            let v = fromX(cx, rect);
            if (which === "start") start = Math.min(v, end - 0.1);
            else end = Math.max(v, start + 0.1);
            render();
        }
        function up() {
            document.removeEventListener("mousemove", move);
            document.removeEventListener("mouseup", up);
            document.removeEventListener("touchmove", move);
            document.removeEventListener("touchend", up);
            onChange(start, end);
        }
        document.addEventListener("mousemove", move);
        document.addEventListener("mouseup", up);
        document.addEventListener("touchmove", move, { passive: true });
        document.addEventListener("touchend", up);
    }

    handleStart.addEventListener("mousedown", () => drag(handleStart, "start"));
    handleEnd.addEventListener("mousedown", () => drag(handleEnd, "end"));
    handleStart.addEventListener("touchstart", () => drag(handleStart, "start"));
    handleEnd.addEventListener("touchstart", () => drag(handleEnd, "end"));

    return {
        setRange(s, e) { start = s; end = e; render(); },
        getRange() { return { start, end }; },
    };
}

// Превью-плеер: играет только отрезок [start, end] из скрытого <audio>.
function createPreviewPlayer({ audio, playBtn, barEl, fillEl, headEl, timeEl, getRange, onDrag }) {
    function fmt(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        const m = Math.floor(sec / 60), s = sec % 60;
        return `${m}:${String(s).padStart(2, "0")}`;
    }

    function setIcon() { playBtn.textContent = audio.paused ? "▶" : "❚❚"; }

    function renderProgress() {
        const { start, end } = getRange();
        const dur = Math.max(0.001, end - start);
        const pos = audio.currentTime || 0;
        const frac = Math.min(1, Math.max(0, (pos - start) / dur));
        fillEl.style.width = (frac * 100) + "%";
        headEl.style.left = (frac * 100) + "%";
        const inside = Math.min(dur, Math.max(0, pos - start));
        timeEl.textContent = `${fmt(inside)} / ${fmt(dur)}`;
    }

    function stop() {
        if (!audio.paused) audio.pause();
        setIcon();
    }

    playBtn.addEventListener("click", () => {
        const { start, end } = getRange();
        if (audio.paused) {
            if (audio.currentTime < start || audio.currentTime >= end || audio.currentTime === 0) {
                audio.currentTime = start;
            }
            audio.play().then(setIcon).catch(() => {});
        } else {
            audio.pause();
            setIcon();
        }
    });

    audio.addEventListener("timeupdate", () => {
        const { end } = getRange();
        if (!audio.paused && audio.currentTime >= end) {
            audio.pause();
            setIcon();
        }
        renderProgress();
    });

    audio.addEventListener("loadedmetadata", renderProgress);

    barEl.addEventListener("click", (e) => {
        const rect = barEl.getBoundingClientRect();
        const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        const { start, end } = getRange();
        audio.currentTime = start + frac * (end - start);
        renderProgress();
    });

    return { stop, renderProgress };
}