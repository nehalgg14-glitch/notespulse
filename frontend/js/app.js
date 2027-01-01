/* NotesPulse OS — SPA Controller with 3 Complete Theme Modes (Cozy, Superhero HQ, Wizarding School) */
(function () {
  const { esc, todayIso } = Views.helpers;

  const state = {
    route: "today",
    noteDate: todayIso(),
    noteSearch: "",
    taskView: "today",
    taskSearch: "",
    careerStage: "All",
    cardFlipped: false,
  };

  const cache = { tasks: [], docs: [], career: [], projects: [] };

  const root = document.getElementById("view-root");
  const titleEl = document.getElementById("page-title");
  const subtitleEl = document.getElementById("page-subtitle");
  const actionsEl = document.getElementById("topbar-actions");
  const modalBackdrop = document.getElementById("modal-backdrop");
  const modalTitle = document.getElementById("modal-title");
  const modalBody = document.getElementById("modal-body");
  const paletteBackdrop = document.getElementById("palette-backdrop");
  const paletteInput = document.getElementById("palette-input");
  const paletteList = document.getElementById("palette-list");

  function pack() {
    return ThemeCopy.getPack();
  }

  function setHeader(title, subtitle, actionsHtml = "") {
    titleEl.textContent = title;
    subtitleEl.textContent = subtitle;
    actionsEl.innerHTML = actionsHtml;
  }

  function toast(message) {
    const stack = document.getElementById("toast-stack");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.25s ease";
      setTimeout(() => el.remove(), 250);
    }, 3400);
  }

  function sparkle(count = 12) {
    const layer = document.getElementById("sparkle-layer");
    const mode = ThemeCopy.resolveMode(document.documentElement.getAttribute("data-theme") || "dark");
    const glyphSets = {
      superhero: ["🦸", "⚡", "🛡️", "💥", "🚀"],
      wizarding: ["🧙", "✨", "🦉", "🪄", "🕯️"],
      cozy: ["✨", "🌸", "⭐", "💫", "🍓"],
    };
    const glyphs = glyphSets[mode] || glyphSets.cozy;
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    for (let i = 0; i < count; i++) {
      const s = document.createElement("span");
      s.className = "sparkle-dot";
      s.textContent = glyphs[i % glyphs.length];
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const dist = 70 + Math.random() * 140;
      s.style.left = `${cx}px`;
      s.style.top = `${cy}px`;
      s.style.setProperty("--tx", `${Math.cos(angle) * dist}px`);
      s.style.setProperty("--ty", `${Math.sin(angle) * dist}px`);
      layer.appendChild(s);
      setTimeout(() => s.remove(), 900);
    }
  }

  function openModal(title, bodyHtml) {
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    modalBackdrop.hidden = false;
    modalBody.querySelector("input, textarea, select")?.focus();
  }

  function closeModal() {
    modalBackdrop.hidden = true;
    modalBody.innerHTML = "";
  }

  function setSyncing(isSyncing) {
    document.getElementById("mascot-wrap")?.classList.toggle("syncing", isSyncing);
    document.getElementById("sidebar-sync-btn")?.classList.toggle("loading", isSyncing);
  }

  function updateBadges(stats, worker) {
    const overdueBadge = document.getElementById("nav-overdue-badge");
    if (stats && stats.overdue_tasks > 0) {
      overdueBadge.hidden = false;
      overdueBadge.textContent = String(stats.overdue_tasks);
    } else {
      overdueBadge.hidden = true;
    }

    const cardsBadge = document.getElementById("nav-cards-badge");
    if (stats && stats.due_flashcards > 0) {
      cardsBadge.hidden = false;
      cardsBadge.textContent = String(stats.due_flashcards);
    } else {
      cardsBadge.hidden = true;
    }

    const modePill = document.getElementById("worker-mode-pill");
    if (worker && modePill) {
      modePill.textContent =
        worker.active_mode === "antigravity-sdk"
          ? "✦ Antigravity live"
          : pack().brandSub;
    }
  }

  async function refreshBadges() {
    try {
      const data = await API.getDashboard();
      updateBadges(data.stats, data.worker);
    } catch (_) {}
  }

  function navigate(route, extra = {}) {
    if (!Views[route]) return;
    state.route = route;
    if (extra.taskView) state.taskView = extra.taskView;
    if (extra.noteDate) state.noteDate = extra.noteDate;
    state.cardFlipped = false;

    document.querySelectorAll("[data-route]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.route === route);
    });
    render();
  }

  const ctx = {
    state,
    cache,
    root,
    setHeader,
    toast,
    sparkle,
    setSyncing,
    updateBadges,
    refreshBadges,
    navigate,
    render,
  };

  async function render() {
    const p = pack();
    try {
      await Views[state.route](ctx);
    } catch (_) {
      root.innerHTML = `<div class="card empty-state"><div class="empty-emoji">⚠️</div>${esc(p.errorGeneric)}</div>`;
    }
  }

  async function runBackgroundSync() {
    const p = pack();
    setSyncing(true);
    toast(p.loading);
    try {
      const res = await API.runSync();
      toast(p.toasts.synced(res.notes_processed, res.tasks_created, res.files_processed));
      sparkle(14);
      await render();
      await refreshBadges();
    } catch (_) {
      toast(p.errorGeneric);
    } finally {
      setSyncing(false);
    }
  }

  // --- Modals ---
  function showTaskModal(existing = null) {
    const p = pack();
    openModal(
      existing ? p.modals.taskEdit : p.modals.taskNew,
      `<form class="form-stack" id="modal-task-form">
        <div>
          <label class="field-label">Title</label>
          <input type="text" name="title" value="${esc(existing?.title || "")}" required placeholder="${esc(p.taskInlinePh)}" />
        </div>
        <div class="form-row">
          <div>
            <label class="field-label">Subject / Tag</label>
            <input type="text" name="category" value="${esc(existing?.category || "Study")}" />
          </div>
          <div>
            <label class="field-label">Due Date</label>
            <input type="date" name="due_date" value="${esc(existing?.due_date || todayIso())}" />
          </div>
        </div>
        <div class="form-row">
          <div>
            <label class="field-label">Priority</label>
            <select name="priority">
              ${["High", "Medium", "Low"].map((pr) => `<option value="${pr}" ${(existing?.priority || "Medium") === pr ? "selected" : ""}>${pr}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="field-label">Status</label>
            <select name="status">
              ${["Todo", "In Progress", "Done"].map((s) => `<option value="${s}" ${(existing?.status || "Todo") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px">
          <button class="btn" type="button" id="modal-cancel">${esc(p.modals.cancel)}</button>
          <button class="btn btn-primary" type="submit">${esc(existing ? p.modals.taskSubmitEdit : p.modals.taskSubmitNew)}</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-task-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const cur = pack();
      const fd = new FormData(e.target);
      const payload = {
        title: fd.get("title"),
        category: fd.get("category") || "General",
        due_date: fd.get("due_date") || todayIso(),
        priority: fd.get("priority"),
        status: fd.get("status"),
      };
      try {
        if (existing) {
          await API.updateTask(existing.id, payload);
          toast(cur.toasts.taskUpdated);
        } else {
          await API.createTask(payload);
          toast(cur.toasts.taskCreated);
        }
        closeModal();
        render();
        refreshBadges();
      } catch (_) {
        toast(cur.errorGeneric);
      }
    });
  }

  function showCardModal() {
    if (!cache.docs.length) return;
    const p = pack();
    openModal(
      p.modals.cardNew,
      `<form class="form-stack" id="modal-card-form">
        <div>
          <label class="field-label">Deck / Study Document</label>
          <select name="document_id">
            ${cache.docs.map((d) => `<option value="${d.id}">${esc(d.filename)} (${esc(d.subject)})</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="field-label">Question</label>
          <textarea name="question" rows="2" required placeholder="What is..."></textarea>
        </div>
        <div>
          <label class="field-label">Answer</label>
          <textarea name="answer" rows="3" required placeholder="Write a crisp recall answer..."></textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="btn" type="button" id="modal-cancel">${esc(p.modals.cancel)}</button>
          <button class="btn btn-primary" type="submit">${esc(p.modals.cardSubmit)}</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-card-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const cur = pack();
      const fd = new FormData(e.target);
      try {
        await API.createFlashcard({
          document_id: Number(fd.get("document_id")),
          question: fd.get("question"),
          answer: fd.get("answer"),
        });
        toast(cur.toasts.cardAdded);
        closeModal();
        render();
        refreshBadges();
      } catch (_) {
        toast(cur.errorGeneric);
      }
    });
  }

  async function showCareerModal(existing = null) {
    const p = pack();
    const projects = cache.projects.length ? cache.projects : await API.listProjects();
    openModal(
      existing ? p.modals.careerEdit : p.modals.careerNew,
      `<form class="form-stack" id="modal-career-form">
        <div class="form-row">
          <div>
            <label class="field-label">Company / Event</label>
            <input type="text" name="org_name" value="${esc(existing?.org_name || "")}" required />
          </div>
          <div>
            <label class="field-label">Role / Track</label>
            <input type="text" name="role_or_track" value="${esc(existing?.role_or_track || "")}" required />
          </div>
        </div>
        <div class="form-row">
          <div>
            <label class="field-label">Stage</label>
            <select name="stage">
              ${["Saved", "Applied", "Interview", "Offer", "Rejected"].map((s) => `<option value="${s}" ${(existing?.stage || "Saved") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
          <div>
            <label class="field-label">Deadline</label>
            <input type="date" name="deadline" value="${esc(existing?.deadline || "")}" />
          </div>
        </div>
        <div>
          <label class="field-label">Link relevant project</label>
          <select name="linked_project_id">
            <option value="">— None —</option>
            ${projects.map((pr) => `<option value="${pr.id}" ${existing?.linked_project_id === pr.id ? "selected" : ""}>${esc(pr.title)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="field-label">URL</label>
          <input type="url" name="url" value="${esc(existing?.url || "")}" placeholder="https://..." />
        </div>
        <div>
          <label class="field-label">Notes</label>
          <textarea name="notes" rows="2" placeholder="What skill or story to highlight?">${esc(existing?.notes || "")}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="btn" type="button" id="modal-cancel">${esc(p.modals.cancel)}</button>
          <button class="btn btn-primary" type="submit">${esc(existing ? p.modals.careerSubmitEdit : p.modals.careerSubmitNew)}</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-career-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const cur = pack();
      const fd = new FormData(e.target);
      const pid = fd.get("linked_project_id");
      const payload = {
        org_name: fd.get("org_name"),
        role_or_track: fd.get("role_or_track"),
        stage: fd.get("stage"),
        deadline: fd.get("deadline") || null,
        url: fd.get("url") || "",
        notes: fd.get("notes") || "",
        linked_project_id: pid ? Number(pid) : null,
      };
      try {
        if (existing) {
          await API.updateCareer(existing.id, payload);
          toast(cur.toasts.careerUpdated);
        } else {
          await API.createCareer(payload);
          toast(cur.toasts.careerCreated);
        }
        closeModal();
        render();
        refreshBadges();
      } catch (_) {
        toast(cur.errorGeneric);
      }
    });
  }

  function showProjectModal(existing = null) {
    const p = pack();
    openModal(
      existing ? p.modals.projectEdit : p.modals.projectNew,
      `<form class="form-stack" id="modal-project-form">
        <div class="form-row">
          <div>
            <label class="field-label">Project Title</label>
            <input type="text" name="title" value="${esc(existing?.title || "")}" required />
          </div>
          <div>
            <label class="field-label">Status</label>
            <select name="status">
              ${["Active", "Paused", "Completed", "Archived"].map((s) => `<option value="${s}" ${(existing?.status || "Active") === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </div>
        </div>
        <div>
          <label class="field-label">Tech Stack (comma separated)</label>
          <input type="text" name="tech_stack" value="${esc(existing?.tech_stack || "")}" placeholder="Python, FastAPI, SQLite, JS" />
        </div>
        <div>
          <label class="field-label">Pitch / Problem Statement</label>
          <input type="text" name="pitch" value="${esc(existing?.pitch || "")}" placeholder="One-liner elevator pitch" />
        </div>
        <div>
          <label class="field-label">Architecture Summary</label>
          <textarea name="summary" rows="3">${esc(existing?.summary || "")}</textarea>
        </div>
        <div>
          <label class="field-label">Repo URL</label>
          <input type="url" name="repo_url" value="${esc(existing?.repo_url || "")}" placeholder="https://github.com/..." />
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="btn" type="button" id="modal-cancel">${esc(p.modals.cancel)}</button>
          <button class="btn btn-primary" type="submit">${esc(existing ? p.modals.projectSubmitEdit : p.modals.projectSubmitNew)}</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-project-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const cur = pack();
      const fd = new FormData(e.target);
      const payload = {
        title: fd.get("title"),
        status: fd.get("status"),
        tech_stack: fd.get("tech_stack") || "",
        pitch: fd.get("pitch") || "",
        summary: fd.get("summary") || "",
        repo_url: fd.get("repo_url") || "",
      };
      try {
        if (existing) {
          await API.updateProject(existing.id, payload);
          toast(cur.toasts.projectUpdated);
        } else {
          await API.createProject(payload);
          toast(cur.toasts.projectCreated);
        }
        closeModal();
        render();
      } catch (_) {
        toast(cur.errorGeneric);
      }
    });
  }

  function showRegisterModal() {
    const p = pack();
    openModal(
      p.modals.registerTitle,
      `<form class="form-stack" id="modal-register-form">
        <p style="margin:0;font-size:0.84rem;color:var(--text-muted)">${esc(p.quickRegDesc)}</p>
        <div>
          <label class="field-label">Event / Registration Text</label>
          <textarea name="raw_text" rows="3" required placeholder="e.g., Registered for Hackathon 2027 deadline 2027-01-20 https://example.com"></textarea>
        </div>
        <div class="form-row">
          <div>
            <label class="field-label">Save As</label>
            <select name="kind">
              <option value="auto" selected>Auto-detect</option>
              <option value="career">Career / Event / Hackathon</option>
              <option value="task">Task / Reminder</option>
              <option value="note">Daily Note</option>
            </select>
          </div>
          <div>
            <label class="field-label">Deadline (Optional)</label>
            <input type="date" name="deadline" />
          </div>
        </div>
        <div class="form-row">
          <div>
            <label class="field-label">URL (Optional)</label>
            <input type="url" name="url" placeholder="https://..." />
          </div>
          <div>
            <label class="field-label">Stage</label>
            <select name="stage">
              <option value="Applied" selected>Registered / Applied</option>
              <option value="Saved">Saved</option>
              <option value="Interview">Interview / OA</option>
              <option value="Offer">Accepted / Offer</option>
            </select>
          </div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:6px">
          <button class="btn btn-sm btn-ghost" type="button" id="open-clipper-info">🔖 ${esc(p.clipperTitle)}</button>
          <div style="display:flex;gap:8px">
            <button class="btn" type="button" id="modal-cancel">${esc(p.modals.cancel)}</button>
            <button class="btn btn-primary" type="submit">${esc(p.modals.registerSubmit)}</button>
          </div>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("open-clipper-info")?.addEventListener("click", () => {
      closeModal();
      navigate("activity");
    });
    document.getElementById("modal-register-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const cur = pack();
      const fd = new FormData(e.target);
      try {
        const res = await API.captureEvent({
          raw_text: fd.get("raw_text"),
          kind: fd.get("kind"),
          url: fd.get("url") || "",
          deadline: fd.get("deadline") || null,
          stage: fd.get("stage"),
        });
        toast(`${cur.successGeneric} ${res.summary}`);
        sparkle(12);
        closeModal();
        render();
        refreshBadges();
      } catch (_) {
        toast(cur.errorGeneric);
      }
    });
  }

  // --- Command Palette ---
  function getPaletteItems() {
    const p = pack();
    return [
      { icon: p.navEmoji.today, label: p.nav.today, hint: "1", run: () => navigate("today") },
      { icon: p.navEmoji.notes, label: p.nav.notes, hint: "2", run: () => navigate("notes") },
      { icon: p.navEmoji.tasks, label: p.nav.tasks, hint: "3", run: () => navigate("tasks") },
      { icon: p.navEmoji.study, label: p.nav.study, hint: "4", run: () => navigate("study") },
      { icon: p.navEmoji.career, label: p.nav.career, hint: "5", run: () => navigate("career") },
      { icon: p.navEmoji.projects, label: p.nav.projects, hint: "6", run: () => navigate("projects") },
      { icon: p.navEmoji.activity, label: p.nav.activity, hint: "7", run: () => navigate("activity") },
      { icon: "＋", label: p.registerBtn, hint: "Event", run: showRegisterModal },
      { icon: "✦", label: p.syncBtn, hint: "Sync", run: runBackgroundSync },
      { icon: "＋", label: p.newTaskBtn, hint: "Task", run: () => showTaskModal() },
      { icon: "🌙", label: "Theme: Cozy Dark", hint: "Mode", run: () => applyTheme("dark", true) },
      { icon: "🌷", label: "Theme: Cozy Cream (Light)", hint: "Mode", run: () => applyTheme("light", true) },
      { icon: "🦸", label: "Theme: Superhero HQ", hint: "Mode", run: () => applyTheme("superhero", true) },
      { icon: "🧙", label: "Theme: Wizarding School", hint: "Mode", run: () => applyTheme("wizarding", true) },
    ];
  }

  function openPalette() {
    paletteBackdrop.hidden = false;
    paletteInput.value = "";
    paletteInput.placeholder = pack().quickJump;
    renderPaletteItems("");
    paletteInput.focus();
  }
  function closePalette() {
    paletteBackdrop.hidden = true;
  }
  function renderPaletteItems(query) {
    const q = query.trim().toLowerCase();
    const filtered = getPaletteItems().filter((it) => !q || it.label.toLowerCase().includes(q));
    paletteList.innerHTML = filtered
      .map(
        (it, i) => `<button class="palette-item" data-pidx="${i}" type="button"><span>${it.icon}</span><span>${esc(it.label)}</span><small>${esc(it.hint)}</small></button>`
      )
      .join("");
    paletteList.querySelectorAll(".palette-item").forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        closePalette();
        filtered[idx].run();
      });
    });
  }

  // --- Theme Application (updates colours, mascot, sidebar, mobile nav & all copy) ---
  const MASCOT_STOPS = {
    dark: ["#c4b5fd", "#f9a8d4", "#fde68a"],
    light: ["#b8a3fb", "#f79ac9", "#fcd97a"],
    superhero: ["#dc2626", "#ef4444", "#fbbf24"],
    wizarding: ["#991b1b", "#d99b38", "#f3d27a"],
  };

  function normalizeTheme(theme) {
    if (theme === "avengers") return "superhero";
    if (theme === "hogwarts") return "wizarding";
    return MASCOT_STOPS[theme] ? theme : "dark";
  }

  function applyThemeChrome(theme) {
    const p = pack();
    const setTxt = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setTxt("quick-jump-label", p.quickJump);
    setTxt("sidebar-register-label", p.registerBtn);
    setTxt("sidebar-sync-label", p.syncBtn);
    setTxt("active-mode-name", p.modeName);
    setTxt("worker-mode-pill", p.brandSub);

    const livePill = document.getElementById("live-status-pill");
    if (livePill) {
      livePill.textContent = livePill.classList.contains("live-pulse") ? p.liveOn : p.liveOff;
    }

    ["today", "notes", "tasks", "study", "career", "projects", "activity"].forEach((key) => {
      setTxt(`nav-em-${key}`, p.navEmoji[key]);
      setTxt(`nav-lb-${key}`, p.nav[key]);
    });
    ["today", "notes", "tasks", "study", "career", "projects"].forEach((key) => {
      setTxt(`mob-em-${key}`, p.navEmoji[key]);
      setTxt(`mob-lb-${key}`, p.mob[key]);
    });

    const stops = document.querySelectorAll("#pulseGrad stop");
    if (stops.length === 3) {
      MASCOT_STOPS[theme].forEach((c, i) => stops[i].setAttribute("stop-color", c));
    }
    paletteInput.placeholder = p.quickJump;
  }

  function applyTheme(rawTheme, notify = false) {
    const safe = normalizeTheme(rawTheme);
    document.documentElement.setAttribute("data-theme", safe);
    localStorage.setItem("notespulse_theme", safe);

    document.querySelectorAll("[data-set-theme]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.setTheme === safe);
    });

    applyThemeChrome(safe);
    render();

    if (notify) {
      const p = pack();
      const msg = p.themeSwitched[safe] || p.themeSwitched[ThemeCopy.resolveMode(safe)] || p.successGeneric;
      toast(msg);
      sparkle(10);
    }
  }

  // --- Delegated Click Actions ---
  document.addEventListener("click", async (e) => {
    const routeBtn = e.target.closest("[data-route]");
    if (routeBtn) {
      navigate(routeBtn.dataset.route);
      return;
    }
    const navEl = e.target.closest("[data-nav]");
    if (navEl && !e.target.closest("[data-action]")) {
      navigate(navEl.dataset.nav, { taskView: navEl.dataset.taskView });
      return;
    }
    const actionEl = e.target.closest("[data-action]");
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const p = pack();

    try {
      if (action === "sync-now") {
        await runBackgroundSync();
      } else if (action === "register-event") {
        showRegisterModal();
      } else if (action === "open-note") {
        navigate("notes", { noteDate: actionEl.dataset.date });
      } else if (action === "new-task") {
        showTaskModal();
      } else if (action === "toggle-task") {
        const id = Number(actionEl.dataset.id);
        const nextStatus = actionEl.dataset.status === "Done" ? "Todo" : "Done";
        await API.updateTask(id, { status: nextStatus });
        if (nextStatus === "Done") {
          toast(p.toasts.taskDone);
          sparkle(10);
        }
        render();
        refreshBadges();
      } else if (action === "edit-task") {
        const id = Number(actionEl.dataset.id);
        const list = cache.tasks.length ? cache.tasks : await API.listTasks("all");
        const task = list.find((t) => t.id === id);
        if (task) showTaskModal(task);
      } else if (action === "delete-task") {
        await API.deleteTask(Number(actionEl.dataset.id));
        toast(p.toasts.taskDeleted);
        render();
        refreshBadges();
      } else if (action === "rollover-tasks") {
        const res = await API.rolloverTasks();
        toast(res.moved_count ? p.toasts.rolloverDone(res.moved_count) : p.toasts.rolloverNone);
        render();
        refreshBadges();
      } else if (action === "new-card") {
        showCardModal();
      } else if (action === "rate-card") {
        const id = Number(actionEl.dataset.id);
        const rating = actionEl.dataset.rating;
        const res = await API.reviewFlashcard(id, rating);
        state.cardFlipped = false;
        toast(rating === "Again" ? p.toasts.cardAgain : p.toasts.cardRated(rating, res.next_review_date));
        if (rating === "Easy") sparkle(10);
        render();
        refreshBadges();
      } else if (action === "delete-doc") {
        await API.deleteDocument(Number(actionEl.dataset.id));
        toast(p.toasts.docDeleted);
        render();
        refreshBadges();
      } else if (action === "new-career") {
        await showCareerModal();
      } else if (action === "edit-career") {
        const id = Number(actionEl.dataset.id);
        const item = cache.career.find((c) => c.id === id);
        if (item) await showCareerModal(item);
      } else if (action === "delete-career") {
        await API.deleteCareer(Number(actionEl.dataset.id));
        toast(p.toasts.careerDeleted);
        render();
        refreshBadges();
      } else if (action === "new-project") {
        showProjectModal();
      } else if (action === "edit-project") {
        const id = Number(actionEl.dataset.id);
        const proj = cache.projects.find((pr) => pr.id === id);
        if (proj) showProjectModal(proj);
      } else if (action === "delete-project") {
        await API.deleteProject(Number(actionEl.dataset.id));
        toast(p.toasts.projectDeleted);
        render();
      }
    } catch (_) {
      toast(p.errorGeneric);
    }
  });

  // Static Controls
  document.getElementById("sidebar-register-btn")?.addEventListener("click", showRegisterModal);
  document.getElementById("sidebar-sync-btn")?.addEventListener("click", runBackgroundSync);
  document.getElementById("mascot-wrap")?.addEventListener("click", () => {
    toast(pack().mascotTip);
    sparkle(8);
  });
  document.querySelectorAll("[data-set-theme]").forEach((btn) => {
    btn.addEventListener("click", () => applyTheme(btn.dataset.setTheme, true));
  });
  document.getElementById("modal-close-btn")?.addEventListener("click", closeModal);
  modalBackdrop.addEventListener("click", (e) => {
    if (e.target === modalBackdrop) closeModal();
  });
  document.getElementById("open-palette-btn")?.addEventListener("click", openPalette);
  paletteBackdrop.addEventListener("click", (e) => {
    if (e.target === paletteBackdrop) closePalette();
  });
  paletteInput.addEventListener("input", () => renderPaletteItems(paletteInput.value));

  // Keyboard Shortcuts
  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      paletteBackdrop.hidden ? openPalette() : closePalette();
      return;
    }
    if (e.key === "Escape") {
      closeModal();
      closePalette();
      return;
    }
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    const typing = tag === "input" || tag === "textarea" || tag === "select";
    if (typing || !modalBackdrop.hidden || !paletteBackdrop.hidden) return;

    if (state.route === "study") {
      if (e.code === "Space") {
        const stage = document.getElementById("flashcard-stage");
        if (stage) {
          e.preventDefault();
          state.cardFlipped = !state.cardFlipped;
          stage.classList.toggle("flipped", state.cardFlipped);
        }
        return;
      }
      if (["1", "2", "3"].includes(e.key)) {
        const btns = document.querySelectorAll("[data-action='rate-card']");
        const target = btns[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          target.click();
          return;
        }
      }
    }

    const routes = ["today", "notes", "tasks", "study", "career", "projects", "activity"];
    const idx = Number(e.key) - 1;
    if (idx >= 0 && idx < routes.length) {
      navigate(routes[idx]);
    }
  });

  // Live Server-Sent Events stream
  function connectLiveStream() {
    const pill = document.getElementById("live-status-pill");
    if (!window.EventSource) return;
    try {
      const es = new EventSource("/api/stream");
      es.onopen = () => {
        if (pill) {
          pill.classList.add("live-pulse");
          pill.textContent = pack().liveOn;
        }
      };
      es.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.event_type === "connected") return;
          if (["event_registered", "task_captured", "note_captured", "auto_digest"].includes(data.event_type)) {
            toast(`${pack().navEmoji.activity} ${data.title}`);
            sparkle(8);
            refreshBadges();
            if (["activity", "today", "career", "tasks", "study"].includes(state.route)) {
              render();
            }
          } else if (state.route === "activity") {
            render();
          }
        } catch (_) {}
      };
      es.onerror = () => {
        if (pill) {
          pill.classList.remove("live-pulse");
          pill.textContent = pack().liveOff;
        }
      };
    } catch (_) {}
  }

  // Boot with saved theme (shows themed loading immediately)
  const initialTheme = normalizeTheme(localStorage.getItem("notespulse_theme") || "dark");
  document.documentElement.setAttribute("data-theme", initialTheme);
  root.innerHTML = `<div class="loading-card">${esc(pack().loading)}</div>`;
  applyTheme(initialTheme, false);
  connectLiveStream();
})();
