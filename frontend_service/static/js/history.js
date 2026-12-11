// Command pattern: staged changes + undo/redo.
const History = (() => {
    const undoStack = [];
    const redoStack = [];

    // trackId -> { tags: {...}, start: num, end: num }
    const staged = new Map();

    function applyToStaged(trackId, patch) {
        if (!staged.has(trackId)) staged.set(trackId, {});
        const cur = staged.get(trackId);
        for (const [k, v] of Object.entries(patch)) {
            if (k === "tags") cur.tags = { ...(cur.tags || {}), ...v };
            else cur[k] = v;
        }
    }

    function pushCommand(cmd) {
        cmd.apply();
        applyToStaged(cmd.trackId, cmd.patch);
        undoStack.push(cmd);
        redoStack.length = 0;
        notify();
    }

    function undo() {
        const cmd = undoStack.pop();
        if (!cmd) return;
        cmd.revert();
        // пересобираем staged из оставшихся команд
        rebuildStaged();
        redoStack.push(cmd);
        notify();
    }

    function redo() {
        const cmd = redoStack.pop();
        if (!cmd) return;
        cmd.apply();
        applyToStaged(cmd.trackId, cmd.patch);
        undoStack.push(cmd);
        notify();
    }

    function rebuildStaged() {
        staged.clear();
        for (const cmd of undoStack) applyToStaged(cmd.trackId, cmd.patch);
    }

    function getStaged() {
        return [...staged.entries()].map(([trackId, patch]) => ({ track_id: trackId, ...patch }));
    }

    function isDirty(trackId) { return staged.has(trackId); }
    function count() { return staged.size; }
    function clear() { undoStack.length = 0; redoStack.length = 0; staged.clear(); notify(); }

    let listeners = [];
    function onChange(fn) { listeners.push(fn); }
    function notify() { listeners.forEach(f => f(count(), undoStack.length, redoStack.length)); }

    return { pushCommand, undo, redo, getStaged, isDirty, count, clear, onChange };
})();

// Фабрика команд изменения тега
function tagCommand(trackId, field, oldVal, newVal) {
    return {
        trackId,
        patch: { tags: { [field]: newVal } },
        apply() { App.setTrackTag(trackId, field, newVal); },
        revert() { App.setTrackTag(trackId, field, oldVal); },
    };
}

// Фабрика команд изменения отрезка
function rangeCommand(trackId, oldStart, oldEnd, newStart, newEnd) {
    return {
        trackId,
        patch: { start: newStart, end: newEnd },
        apply() { App.setTrackRange(trackId, newStart, newEnd); },
        revert() { App.setTrackRange(trackId, oldStart, oldEnd); },
    };
}