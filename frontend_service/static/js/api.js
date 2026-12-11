// Единая точка входа к API. Меняешь URL/методы — и всё.
const Api = (() => {
    let token = localStorage.getItem("access_token") || "";

    function setToken(t) { token = t; localStorage.setItem("access_token", t); }

    async function req(method, path, body) {
        const opts = { method, headers: { "Content-Type": "application/json" } };
        if (token) opts.headers["Authorization"] = "Bearer " + token;
        if (body) opts.body = JSON.stringify(body);
        const r = await fetch(path, opts);
        if (!r.ok) {
            const err = await r.json().catch(() => ({}));
            throw new Error(err.detail || r.statusText);
        }
        return r.json();
    }

    return {
        setToken,
        startDownload: (url) => req("POST", "/api/download", { url }),
        getTasks: () => req("GET", "/api/tasks"),
        getTracks: () => req("GET", "/api/tracks"),
        confirmChanges: (changes) => req("POST", "/api/changes/confirm", { changes }),
    };
})();