/* Clean REST client for NotesPulse OS */
(function () {
  async function request(path, options = {}) {
    const headers = options.headers ? { ...options.headers } : {};
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(path, { ...options, headers });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const data = await res.json();
        msg = data.detail || data.message || msg;
      } catch (_) {}
      throw new Error(msg);
    }
    return res.json();
  }

  window.API = {
    getDashboard: () => request("/api/dashboard"),

    // Daily Notes
    listNotes: (q = "") => request(`/api/notes${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    getNote: (noteDate) => request(`/api/notes/${encodeURIComponent(noteDate)}`),
    saveNote: (noteDate, payload) =>
      request(`/api/notes/${encodeURIComponent(noteDate)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }),

    // Tasks
    listTasks: (view = "all", q = "") => {
      const p = new URLSearchParams({ view });
      if (q) p.set("q", q);
      return request(`/api/tasks?${p.toString()}`);
    },
    createTask: (payload) =>
      request("/api/tasks", { method: "POST", body: JSON.stringify(payload) }),
    updateTask: (id, payload) =>
      request(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
    deleteTask: (id) => request(`/api/tasks/${id}`, { method: "DELETE" }),
    rolloverTasks: () => request("/api/tasks/rollover", { method: "POST" }),

    // Study & Flashcards
    listDocuments: () => request("/api/documents"),
    deleteDocument: (id) => request(`/api/documents/${id}`, { method: "DELETE" }),
    listInboxFiles: () => request("/api/inbox-files"),
    uploadFile: (file, autoSync = true) => {
      const fd = new FormData();
      fd.append("file", file);
      return request(`/api/documents/upload?auto_sync=${autoSync}`, {
        method: "POST",
        body: fd,
      });
    },
    listFlashcards: (dueOnly = false, documentId = null) => {
      const p = new URLSearchParams({ due_only: String(dueOnly) });
      if (documentId !== null) p.set("document_id", String(documentId));
      return request(`/api/flashcards?${p.toString()}`);
    },
    createFlashcard: (payload) =>
      request("/api/flashcards", { method: "POST", body: JSON.stringify(payload) }),
    reviewFlashcard: (id, rating) =>
      request(`/api/flashcards/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ rating }),
      }),
    deleteFlashcard: (id) => request(`/api/flashcards/${id}`, { method: "DELETE" }),

    // Career
    listCareer: (stage = "All") =>
      request(`/api/career${stage && stage !== "All" ? `?stage=${encodeURIComponent(stage)}` : ""}`),
    createCareer: (payload) =>
      request("/api/career", { method: "POST", body: JSON.stringify(payload) }),
    updateCareer: (id, payload) =>
      request(`/api/career/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
    deleteCareer: (id) => request(`/api/career/${id}`, { method: "DELETE" }),

    // Projects
    listProjects: () => request("/api/projects"),
    createProject: (payload) =>
      request("/api/projects", { method: "POST", body: JSON.stringify(payload) }),
    updateProject: (id, payload) =>
      request(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
    deleteProject: (id) => request(`/api/projects/${id}`, { method: "DELETE" }),

    // Background Agent
    runSync: () => request("/api/agent/sync", { method: "POST" }),
    listRuns: (limit = 8) => request(`/api/agent/runs?limit=${limit}`),

    // Live Activity & Universal Event Capture
    listActivity: (limit = 30) => request(`/api/activity?limit=${limit}`),
    captureEvent: (payload) =>
      request("/api/events/capture", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
  };
})();
