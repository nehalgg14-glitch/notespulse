/* NotesPulse OS — SPA Controller, Theme Toggle, Shortcuts, Modals & Sparkles */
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
    }, 3200);
  }

  function sparkle(count = 12) {
    const layer = document.getElementById("sparkle-layer");
    const glyphs = ["✨", "🌸", "⭐", "💫", "🍓"];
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
    const firstInput = modalBody.querySelector("input, textarea, select");
    firstInput?.focus();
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
          : "local smart-sync";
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
    try {
      await Views[state.route](ctx);
    } catch (err) {
      root.innerHTML = `<div class="card empty-state"><div class="empty-emoji">🥺</div>Could not load view: ${esc(err.message)}</div>`;
    }
  }

  async function runBackgroundSync() {
    setSyncing(true);
    try {
      const res = await API.runSync();
      toast(`Synced! ${res.notes_processed} note(s), ${res.tasks_created} new task(s), ${res.files_processed} file(s) ✨`);
      sparkle(14);
      await render();
      await refreshBadges();
    } catch (err) {
      toast(`Sync failed: ${err.message}`);
    } finally {
      setSyncing(false);
    }
  }

  // --- Modals ---
  function showTaskModal(existing = null) {
    openModal(
      existing ? "Edit Task ✨" : "New Task ✨",
      `<form class="form-stack" id="modal-task-form">
        <div>
          <label class="field-label">Title</label>
          <input type="text" name="title" value="${esc(existing?.title || "")}" required placeholder="e.g., Review OS deadlock slides" />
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
              ${["High", "Medium", "Low"].map((p) => `<option value="${p}" ${(existing?.priority || "Medium") === p ? "selected" : ""}>${p}</option>`).join("")}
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
          <button class="btn" type="button" id="modal-cancel">Cancel</button>
          <button class="btn btn-primary" type="submit">${existing ? "Save Task" : "Create Task"}</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-task-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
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
          toast("Task updated ✓");
        } else {
          await API.createTask(payload);
          toast("Task created ✨");
        }
        closeModal();
        render();
        refreshBadges();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  function showCardModal() {
    if (!cache.docs.length) return;
    openModal(
      "Add Flashcard 🍓",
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
          <button class="btn" type="button" id="modal-cancel">Cancel</button>
          <button class="btn btn-primary" type="submit">Add Card</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-card-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await API.createFlashcard({
          document_id: Number(fd.get("document_id")),
          question: fd.get("question"),
          answer: fd.get("answer"),
        });
        toast("Flashcard added 🍓");
        closeModal();
        render();
        refreshBadges();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  async function showCareerModal(existing = null) {
    const projects = cache.projects.length ? cache.projects : await API.listProjects();
    openModal(
      existing ? "Edit Opportunity 💌" : "Add Opportunity 💌",
      `<form class="form-stack" id="modal-career-form">
        <div class="form-row">
          <div>
            <label class="field-label">Company / Event</label>
            <input type="text" name="org_name" value="${esc(existing?.org_name || "")}" required placeholder="e.g., Linear" />
          </div>
          <div>
            <label class="field-label">Role / Track</label>
            <input type="text" name="role_or_track" value="${esc(existing?.role_or_track || "")}" required placeholder="e.g., SWE Intern" />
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
          <label class="field-label">Link relevant project from Vault</label>
          <select name="linked_project_id">
            <option value="">— None —</option>
            ${projects.map((p) => `<option value="${p.id}" ${existing?.linked_project_id === p.id ? "selected" : ""}>${esc(p.title)}</option>`).join("")}
          </select>
        </div>
        <div>
          <label class="field-label">URL</label>
          <input type="url" name="url" value="${esc(existing?.url || "")}" placeholder="https://..." />
        </div>
        <div>
          <label class="field-label">Notes</label>
          <textarea name="notes" rows="2" placeholder="What skill/story to highlight?">${esc(existing?.notes || "")}</textarea>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px">
          <button class="btn" type="button" id="modal-cancel">Cancel</button>
          <button class="btn btn-primary" type="submit">${existing ? "Save Changes" : "Add Entry"}</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-career-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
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
          toast("Opportunity updated ✓");
        } else {
          await API.createCareer(payload);
          toast("Opportunity added 💌");
        }
        closeModal();
        render();
        refreshBadges();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  function showProjectModal(existing = null) {
    openModal(
      existing ? "Edit Project 🧸" : "New Project 🧸",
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
          <button class="btn" type="button" id="modal-cancel">Cancel</button>
          <button class="btn btn-primary" type="submit">${existing ? "Save Project" : "Create Project"}</button>
        </div>
      </form>`
    );
    document.getElementById("modal-cancel")?.addEventListener("click", closeModal);
    document.getElementById("modal-project-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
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
          toast("Project updated ✓");
        } else {
          await API.createProject(payload);
          toast("Project added to Vault 🧸");
        }
        closeModal();
        render();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  function showRegisterModal() {
    openModal(
      "Register Any Event 🌸",
      `<form class="form-stack" id="modal-register-form">
        <p style="margin:0;font-size:0.84rem;color:var(--text-muted)">
          Paste any confirmation message, hackathon/webinar title, or link from anywhere. NotesPulse auto-files it into Career (+ deadline task), Tasks, or Daily Notes!
        </p>
        <div>
          <label class="field-label">Event / Registration Text</label>
          <textarea name="raw_text" rows="3" required placeholder="e.g., Registered for Smart India Hackathon 2027 deadline 2027-01-20 https://sih.gov.in"></textarea>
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
          <button class="btn btn-sm btn-ghost" type="button" id="open-clipper-info">🔖 Get 1-Click Clipper</button>
          <div style="display:flex;gap:8px">
            <button class="btn" type="button" id="modal-cancel">Cancel</button>
            <button class="btn btn-primary" type="submit">✦ Register Live</button>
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
      const fd = new FormData(e.target);
      try {
        const res = await API.captureEvent({
          raw_text: fd.get("raw_text"),
          kind: fd.get("kind"),
          url: fd.get("url") || "",
          deadline: fd.get("deadline") || null,
          stage: fd.get("stage"),
        });
        toast(res.summary + " ✨");
        sparkle(12);
        closeModal();
        render();
        refreshBadges();
      } catch (err) {
        toast(err.message);
      }
    });
  }

  // --- Command Palette ---
  const PALETTE_ITEMS = [
    { icon: "🌸", label: "Go to Today Dashboard", hint: "1", run: () => navigate("today") },
    { icon: "📓", label: "Go to Daily Notes & Inbox", hint: "2", run: () => navigate("notes") },
    { icon: "✨", label: "Go to Smart Tasks", hint: "3", run: () => navigate("tasks") },
    { icon: "🍓", label: "Go to Study & Exam Engine", hint: "4", run: () => navigate("study") },
    { icon: "💌", label: "Go to Career Tracker", hint: "5", run: () => navigate("career") },
    { icon: "🧸", label: "Go to Projects Vault", hint: "6", run: () => navigate("projects") },
    { icon: "⚡", label: "Go to Live Activity & Clipper", hint: "7", run: () => navigate("activity") },
    { icon: "＋", label: "Register Any Event (Anywhere)", hint: "Event", run: showRegisterModal },
    { icon: "✦", label: "Run Background Sync (Antigravity)", hint: "Sync", run: runBackgroundSync },
    { icon: "＋", label: "Create New Task", hint: "Task", run: () => showTaskModal() },
    { icon: "🌙", label: "Toggle Dark / Cream Light Theme", hint: "Theme", run: toggleTheme },
  ];

  function openPalette() {
    paletteBackdrop.hidden = false;
    paletteInput.value = "";
    renderPaletteItems("");
    paletteInput.focus();
  }
  function closePalette() {
    paletteBackdrop.hidden = true;
  }
  function renderPaletteItems(query) {
    const q = query.trim().toLowerCase();
    const filtered = PALETTE_ITEMS.filter((it) => !q || it.label.toLowerCase().includes(q));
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

  // --- Theme ---
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("notespulse_theme", theme);
    const icon = document.getElementById("theme-icon");
    const label = document.getElementById("theme-label");
    if (icon) icon.textContent = theme === "dark" ? "🌙" : "🌷";
    if (label) label.textContent = theme === "dark" ? "Dark" : "Cream";
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    applyTheme(cur === "dark" ? "light" : "dark");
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
          toast("Nice work! Tiny win checked off ✨");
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
        toast("Task removed");
        render();
        refreshBadges();
      } else if (action === "rollover-tasks") {
        const res = await API.rolloverTasks();
        toast(res.moved_count ? `Rolled over ${res.moved_count} task(s) to today ↩` : "No overdue tasks to rollover!");
        render();
        refreshBadges();
      } else if (action === "new-card") {
        showCardModal();
      } else if (action === "rate-card") {
        const id = Number(actionEl.dataset.id);
        const rating = actionEl.dataset.rating;
        const res = await API.reviewFlashcard(id, rating);
        state.cardFlipped = false;
        toast(rating === "Again" ? "We'll revisit that card soon 🫧" : `Rated ${rating}! Next review: ${res.next_review_date}`);
        if (rating === "Easy") sparkle(10);
        render();
        refreshBadges();
      } else if (action === "delete-doc") {
        await API.deleteDocument(Number(actionEl.dataset.id));
        toast("Study digest deleted");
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
        toast("Opportunity deleted");
        render();
        refreshBadges();
      } else if (action === "new-project") {
        showProjectModal();
      } else if (action === "edit-project") {
        const id = Number(actionEl.dataset.id);
        const proj = cache.projects.find((p) => p.id === id);
        if (proj) showProjectModal(proj);
      } else if (action === "delete-project") {
        await API.deleteProject(Number(actionEl.dataset.id));
        toast("Project deleted");
        render();
      }
    } catch (err) {
      toast(err.message);
    }
  });

  // Static Controls
  document.getElementById("sidebar-register-btn")?.addEventListener("click", showRegisterModal);
  document.getElementById("sidebar-sync-btn")?.addEventListener("click", runBackgroundSync);
  document.getElementById("mascot-wrap")?.addEventListener("click", () => {
    toast("Pulse says: take a tiny sip of water! 💧✨");
    sparkle(8);
  });
  document.getElementById("theme-toggle-btn")?.addEventListener("click", toggleTheme);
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

    // Study review shortcuts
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

  // Live Server-Sent Events stream (auto-updates from bookmarklet, watcher, API)
  function connectLiveStream() {
    const pill = document.getElementById("live-status-pill");
    if (!window.EventSource) return;
    try {
      const es = new EventSource("/api/stream");
      es.onopen = () => {
        if (pill) {
          pill.textContent = "● Live";
          pill.classList.add("live-pulse");
        }
      };
      es.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.event_type === "connected") return;
          if (["event_registered", "task_captured", "note_captured", "auto_digest"].includes(data.event_type)) {
            toast(`⚡ ${data.title}`);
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
          pill.textContent = "○ Reconnecting";
          pill.classList.remove("live-pulse");
        }
      };
    } catch (_) {}
  }

  // Boot
  applyTheme(localStorage.getItem("notespulse_theme") || "dark");
  render();
  connectLiveStream();
})();
