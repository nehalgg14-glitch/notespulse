/* View renderers for all 6 connected NotesPulse OS spaces */
(function () {
  function esc(val) {
    return String(val ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function priorityPill(priority) {
    if (priority === "High") return `<span class="pill pill-berry">● High</span>`;
    if (priority === "Low") return `<span class="pill pill-sky">● Low</span>`;
    return `<span class="pill pill-butter">● Medium</span>`;
  }

  function stagePill(stage) {
    const map = {
      Saved: "pill-lilac",
      Applied: "pill-sky",
      Interview: "pill-peach",
      Offer: "pill-mint",
      Rejected: "pill-berry",
    };
    return `<span class="pill ${map[stage] || "pill-lilac"}">${esc(stage)}</span>`;
  }

  function statusPill(status) {
    const map = {
      Active: "pill-mint",
      Paused: "pill-butter",
      Completed: "pill-lilac",
      Archived: "pill-sky",
    };
    return `<span class="pill ${map[status] || "pill-lilac"}">${esc(status)}</span>`;
  }

  function formatTags(tagStr) {
    const tags = String(tagStr || "")
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    if (!tags.length) return `<span class="pill pill-lilac">untagged</span>`;
    const palette = ["pill-lilac", "pill-blush", "pill-mint", "pill-peach", "pill-sky"];
    return tags
      .map((t, i) => `<span class="pill ${palette[i % palette.length]}">#${esc(t)}</span>`)
      .join("");
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function prettyDate(iso) {
    if (!iso) return "No date";
    const [y, m, d] = iso.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  }

  function renderTaskRow(t, opts = {}) {
    const isDone = t.status === "Done";
    const showNoteLink = opts.showNoteLink !== false && t.source_note_date;
    return `
      <div class="task-item ${isDone ? "done" : ""}" data-task-id="${t.id}">
        <button class="check-circle ${isDone ? "checked" : ""}" data-action="toggle-task" data-id="${t.id}" data-status="${esc(t.status)}" title="Toggle complete">
          ${isDone ? "✓" : ""}
        </button>
        <div class="task-body">
          <div class="task-title">${esc(t.title)}</div>
          <div class="task-meta">
            ${priorityPill(t.priority)}
            <span class="pill pill-lilac">${esc(t.category || "General")}</span>
            <span>📅 ${esc(prettyDate(t.due_date))}</span>
            ${t.status === "In Progress" ? `<span class="pill pill-peach">In Progress</span>` : ""}
            ${showNoteLink ? `<button class="note-link" data-action="open-note" data-date="${esc(t.source_note_date)}">↳ Note ${esc(t.source_note_date)}</button>` : ""}
          </div>
        </div>
        <div class="task-actions">
          <button class="btn btn-sm btn-ghost" data-action="edit-task" data-id="${t.id}" title="Edit task">✎</button>
          <button class="btn btn-sm btn-ghost" data-action="delete-task" data-id="${t.id}" title="Delete task">🗑</button>
        </div>
      </div>
    `;
  }

  // -------------------------------------------------------------------------
  // 1. TODAY DASHBOARD
  // -------------------------------------------------------------------------
  async function renderToday(ctx) {
    const data = await API.getDashboard();
    ctx.updateBadges(data.stats, data.worker);

    ctx.setHeader(
      "Good " + (new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening") + " 🌸",
      `${prettyDate(data.today)} · Live sync & auto-watcher active`,
      `<button class="btn" data-action="register-event">＋ Register Event</button>
       <button class="btn btn-primary" data-action="new-task">＋ Quick Task</button>
       <button class="btn" data-action="sync-now">✦ Sync</button>`
    );

    const brief = data.last_agent_run;
    const quickNoteText = data.today_note?.raw_content || "";

    ctx.root.innerHTML = `
      <div class="brief-banner">
        <div>
          <div class="brief-meta">
            ✨ Pulse Brief · ${brief ? esc(brief.mode) : "ready"}
          </div>
          <p class="brief-text">${brief ? esc(brief.summary_brief) : "Click Run Background Sync to summarize your notes, extract tasks, and generate flashcards."}</p>
        </div>
        <button class="btn btn-sm" data-action="sync-now" style="flex-shrink:0">Sync ↻</button>
      </div>

      <div class="grid-4">
        <div class="stat-card" data-nav="tasks" data-task-view="today">
          <div class="stat-icon tint-blush">✅</div>
          <div>
            <div class="stat-value">${data.stats.completed_today}/${data.stats.total_today}</div>
            <div class="stat-label">Today's tasks done</div>
          </div>
        </div>
        <div class="stat-card" data-nav="study">
          <div class="stat-icon tint-mint">🍓</div>
          <div>
            <div class="stat-value">${data.stats.due_flashcards}</div>
            <div class="stat-label">Due for review</div>
          </div>
        </div>
        <div class="stat-card" data-nav="tasks" data-task-view="overdue">
          <div class="stat-icon tint-peach">⏰</div>
          <div>
            <div class="stat-value">${data.stats.overdue_tasks}</div>
            <div class="stat-label">Overdue tasks</div>
          </div>
        </div>
        <div class="stat-card" data-nav="career">
          <div class="stat-icon tint-lilac">💌</div>
          <div>
            <div class="stat-value">${data.stats.active_applications}</div>
            <div class="stat-label">Active apps &amp; interviews</div>
          </div>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">🌸 Top 3 Must-Do Today</h2>
            <button class="btn btn-sm btn-ghost" data-nav="tasks">View all →</button>
          </div>
          <div class="task-list">
            ${
              data.top_tasks.length
                ? data.top_tasks.map((t) => renderTaskRow(t)).join("")
                : `<div class="empty-state"><div class="empty-emoji">☁️</div>All clear for today! Add a tiny win or rest up.</div>`
            }
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">🗓 Next 7 Days Deadlines</h2>
            <button class="btn btn-sm btn-ghost" data-nav="career">Career →</button>
          </div>
          <div class="task-list">
            ${
              data.upcoming_deadlines.length
                ? data.upcoming_deadlines
                    .map(
                      (d) => `
                  <div class="task-item" data-nav="${d.kind === "career" ? "career" : "tasks"}" style="cursor:pointer">
                    <span class="stat-icon ${d.kind === "career" ? "tint-lilac" : "tint-sky"}" style="width:36px;height:36px;font-size:1rem">
                      ${d.kind === "career" ? "💌" : "📌"}
                    </span>
                    <div class="task-body">
                      <div class="task-title">${esc(d.title)}</div>
                      <div class="task-meta">
                        <span class="pill ${d.kind === "career" ? "pill-peach" : "pill-sky"}">${esc(d.category)}</span>
                        <span>Due ${esc(prettyDate(d.due_date))}</span>
                      </div>
                    </div>
                  </div>`
                    )
                    .join("")
                : `<div class="empty-state"><div class="empty-emoji">🍃</div>Nothing looming in the next 7 days!</div>`
            }
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">📓 Quick Daily Note (${esc(data.today)})</h2>
          <div style="display:flex;align-items:center;gap:10px">
            <span class="save-indicator" id="quick-note-status">Synced with SQLite</span>
            <button class="btn btn-sm" data-action="open-note" data-date="${esc(data.today)}">Full Editor →</button>
          </div>
        </div>
        <textarea id="quick-daily-note" rows="5" placeholder="Jot messy class thoughts, reminders like '[ ] Submit physics lab Tuesday', or #tags…">${esc(quickNoteText)}</textarea>
      </div>
    `;

    // Auto-save Quick Daily Note
    const qNote = document.getElementById("quick-daily-note");
    const qStatus = document.getElementById("quick-note-status");
    let timer = null;
    qNote?.addEventListener("input", () => {
      qStatus.textContent = "Saving…";
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          await API.saveNote(data.today, { raw_content: qNote.value });
          qStatus.textContent = "Saved ✓";
        } catch (err) {
          qStatus.textContent = "Save failed";
          ctx.toast(err.message);
        }
      }, 500);
    });
  }

  // -------------------------------------------------------------------------
  // 2. DAILY NOTES & QUICK INBOX
  // -------------------------------------------------------------------------
  async function renderNotes(ctx) {
    const selectedDate = ctx.state.noteDate || todayIso();
    const [notesList, activeNote] = await Promise.all([
      API.listNotes(ctx.state.noteSearch || ""),
      API.getNote(selectedDate),
    ]);

    ctx.setHeader(
      "Daily Notes & Inbox 📓",
      "Auto-saved markdown journal · Sync extracts tags, summaries, tasks & related links",
      `<input type="date" id="note-date-picker" value="${esc(selectedDate)}" style="width:165px" />
       <button class="btn btn-primary" data-action="sync-now">✦ Organize with Agent</button>`
    );

    ctx.root.innerHTML = `
      <div class="grid-notes">
        <div class="card" style="padding:14px">
          <input type="search" id="note-search-input" placeholder="Search notes or #tags…" value="${esc(ctx.state.noteSearch || "")}" style="margin-bottom:12px" />
          <div id="notes-sidebar-list">
            ${
              notesList.length
                ? notesList
                    .map(
                      (n) => `
                <button class="note-list-item ${n.note_date === selectedDate ? "active" : ""}" data-action="open-note" data-date="${esc(n.note_date)}" type="button">
                  <div class="note-date-title">${esc(prettyDate(n.note_date))}</div>
                  <div class="note-snippet">${esc(n.ai_summary || n.raw_content.slice(0, 90) || "Empty note")}</div>
                  <div class="tag-row" style="margin-top:6px">${formatTags(n.tags)}</div>
                </button>`
                    )
                    .join("")
                : `<div class="empty-state" style="padding:18px 8px">No matching notes yet.</div>`
            }
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">✍️ ${esc(prettyDate(selectedDate))}</h2>
            <span class="save-indicator" id="note-save-status">Auto-save ready</span>
          </div>
          <textarea id="note-editor" class="mono-area" placeholder="# Lecture Notes\n- Jot anything messy here...\n- [ ] Submit physics lab Tuesday\n#Physics #OS">${esc(activeNote.raw_content || "")}</textarea>

          <div class="grid-2" style="margin-top:16px">
            <div class="card-soft">
              <div class="card-title" style="font-size:0.9rem;margin-bottom:8px">✨ AI Summary &amp; Tags</div>
              <p style="margin:0 0 10px;font-size:0.88rem;color:var(--text-muted);line-height:1.45">
                ${activeNote.ai_summary ? esc(activeNote.ai_summary) : "Run Background Sync to auto-format a summary & subject tags."}
              </p>
              <div class="tag-row">${formatTags(activeNote.tags)}</div>
            </div>

            <div class="card-soft">
              <div class="card-title" style="font-size:0.9rem;margin-bottom:8px">🔗 Linked Tasks &amp; Related Notes</div>
              ${
                (activeNote.linked_tasks || []).length
                  ? `<div style="margin-bottom:8px">${activeNote.linked_tasks
                      .map((t) => `<div style="font-size:0.83rem;margin-bottom:4px">${t.status === "Done" ? "✅" : "▫️"} ${esc(t.title)}</div>`)
                      .join("")}</div>`
                  : `<div style="font-size:0.82rem;color:var(--text-soft);margin-bottom:8px">No extracted tasks yet.</div>`
              }
              ${
                (activeNote.related_notes || []).length
                  ? `<div class="tag-row">${activeNote.related_notes
                      .map((rn) => `<button class="btn btn-sm" data-action="open-note" data-date="${esc(rn.note_date)}">↳ ${esc(rn.note_date)}</button>`)
                      .join("")}</div>`
                  : `<div style="font-size:0.8rem;color:var(--text-soft)">Related older notes will appear here after sync.</div>`
              }
            </div>
          </div>
        </div>
      </div>
    `;

    const picker = document.getElementById("note-date-picker");
    picker?.addEventListener("change", () => {
      ctx.state.noteDate = picker.value || todayIso();
      ctx.render();
    });

    const searchInput = document.getElementById("note-search-input");
    let sTimer = null;
    searchInput?.addEventListener("input", () => {
      clearTimeout(sTimer);
      sTimer = setTimeout(() => {
        ctx.state.noteSearch = searchInput.value;
        ctx.render();
      }, 280);
    });

    const editor = document.getElementById("note-editor");
    const statusEl = document.getElementById("note-save-status");
    let saveTimer = null;
    editor?.addEventListener("input", () => {
      statusEl.textContent = "Saving…";
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        try {
          await API.saveNote(selectedDate, { raw_content: editor.value });
          statusEl.textContent = "Saved to SQLite ✓";
        } catch (err) {
          statusEl.textContent = "Save failed";
          ctx.toast(err.message);
        }
      }, 450);
    });

    editor?.addEventListener("keydown", async (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        clearTimeout(saveTimer);
        await API.saveNote(selectedDate, { raw_content: editor.value });
        statusEl.textContent = "Saved ✓";
        ctx.toast("Note saved 📓");
      }
    });
  }

  // -------------------------------------------------------------------------
  // 3. SMART TASK & DEADLINE HUB
  // -------------------------------------------------------------------------
  async function renderTasks(ctx) {
    const view = ctx.state.taskView || "today";
    const tasks = await API.listTasks(view, ctx.state.taskSearch || "");
    ctx.cache.tasks = tasks;

    ctx.setHeader(
      "Smart Tasks & Deadlines ✨",
      "Linked back to your daily notes · One-click rollover for unfinished tasks",
      `<button class="btn" data-action="rollover-tasks">↩ Rollover Overdue</button>
       <button class="btn btn-primary" data-action="new-task">＋ New Task</button>`
    );

    const tabs = [
      ["today", "Today"],
      ["upcoming", "Upcoming"],
      ["overdue", "Overdue"],
      ["completed", "Completed"],
      ["all", "All"],
    ];

    ctx.root.innerHTML = `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap">
          <div class="tabs">
            ${tabs
              .map(([id, label]) => `<button class="tab ${view === id ? "active" : ""}" data-task-tab="${id}" type="button">${label}</button>`)
              .join("")}
          </div>
          <input type="search" id="task-search-input" placeholder="Filter tasks or subjects…" value="${esc(ctx.state.taskSearch || "")}" style="width:240px;max-width:100%" />
        </div>

        <form id="inline-task-form" style="display:grid;grid-template-columns:1fr 130px 145px 115px auto;gap:8px;margin-bottom:16px">
          <input type="text" name="title" placeholder="Add a gentle next task…" required />
          <input type="text" name="category" placeholder="Subject" value="Study" />
          <input type="date" name="due_date" value="${esc(todayIso())}" />
          <select name="priority">
            <option value="High">High</option>
            <option value="Medium" selected>Medium</option>
            <option value="Low">Low</option>
          </select>
          <button class="btn btn-primary" type="submit">Add</button>
        </form>

        <div class="task-list">
          ${
            tasks.length
              ? tasks.map((t) => renderTaskRow(t)).join("")
              : `<div class="empty-state"><div class="empty-emoji">🌷</div>No tasks in <strong>${esc(view)}</strong>. Enjoy the breathing room!</div>`
          }
        </div>
      </div>
    `;

    // Responsive inline form fix on mobile
    if (window.innerWidth < 760) {
      const f = document.getElementById("inline-task-form");
      if (f) f.style.gridTemplateColumns = "1fr 1fr";
    }

    document.querySelectorAll("[data-task-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ctx.state.taskView = btn.dataset.taskTab;
        ctx.render();
      });
    });

    const sIn = document.getElementById("task-search-input");
    let timer = null;
    sIn?.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        ctx.state.taskSearch = sIn.value;
        ctx.render();
      }, 260);
    });

    document.getElementById("inline-task-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        await API.createTask({
          title: fd.get("title"),
          category: fd.get("category") || "General",
          due_date: fd.get("due_date") || todayIso(),
          priority: fd.get("priority"),
        });
        ctx.toast("Task added ✨");
        ctx.render();
        ctx.refreshBadges();
      } catch (err) {
        ctx.toast(err.message);
      }
    });
  }

  // -------------------------------------------------------------------------
  // 4. STUDY & EXAM ENGINE (File Drop + Spaced Repetition Flashcards)
  // -------------------------------------------------------------------------
  async function renderStudy(ctx) {
    const [docs, dueCards, allCards, inboxFiles] = await Promise.all([
      API.listDocuments(),
      API.listFlashcards(true),
      API.listFlashcards(false),
      API.listInboxFiles(),
    ]);
    ctx.cache.docs = docs;

    const currentCard = dueCards[0] || null;
    const isFlipped = Boolean(ctx.state.cardFlipped);

    ctx.setHeader(
      "Study & Exam Engine 🍓",
      "Drop PDFs/Markdown into ./inbox_files/ · SHA-256 deduplicated · Spaced repetition",
      `<button class="btn" data-action="sync-now">✦ Scan inbox_files/</button>
       <button class="btn btn-primary" data-action="new-card" ${docs.length ? "" : "disabled"}>＋ Add Flashcard</button>`
    );

    ctx.root.innerHTML = `
      <div class="grid-study">
        <div style="display:flex;flex-direction:column;gap:18px">
          <div class="dropzone" id="study-dropzone">
            <input type="file" id="study-file-input" accept=".md,.txt,.pdf,.csv,.rst" hidden />
            <div class="dropzone-emoji">🫧📚</div>
            <div class="dropzone-title">Drop lecture PDF, markdown, or notes here</div>
            <div class="dropzone-sub">or click to browse · auto-saved to <code>./inbox_files/</code> &amp; hashed with SHA-256</div>
          </div>

          <div class="card">
            <div class="card-header">
              <h2 class="card-title">📖 Study Digests (${docs.length})</h2>
              <span class="pill pill-lilac">${inboxFiles.length} file(s) in inbox</span>
            </div>
            ${
              docs.length
                ? docs
                    .map(
                      (d) => `
                <div class="card-soft" style="margin-bottom:12px">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
                    <div>
                      <strong style="font-size:0.98rem">${esc(d.filename)}</strong>
                      <div class="tag-row" style="margin-top:5px">
                        <span class="pill pill-blush">${esc(d.subject)}</span>
                        <span class="pill pill-mint">${d.card_count} cards</span>
                        ${d.due_count ? `<span class="pill pill-peach">${d.due_count} due</span>` : `<span class="pill pill-sky">caught up</span>`}
                      </div>
                    </div>
                    <button class="btn btn-sm btn-ghost" data-action="delete-doc" data-id="${d.id}" title="Delete digest & its cards">🗑</button>
                  </div>
                  <p style="margin:10px 0 6px;font-size:0.87rem;color:var(--text-muted);line-height:1.45">${esc(d.summary)}</p>
                  ${
                    (d.key_formulas || []).length
                      ? `<div>${d.key_formulas.map((f) => `<div class="formula-chip">ƒx ${esc(f)}</div>`).join("")}</div>`
                      : ""
                  }
                </div>`
                    )
                    .join("")
                : `<div class="empty-state"><div class="empty-emoji">🍰</div>Drop your first lecture note above to generate summaries &amp; flashcards!</div>`
            }
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">🧠 Cozy Flashcard Review</h2>
            <span class="pill pill-mint">${dueCards.length} due · ${allCards.length} total</span>
          </div>

          ${
            currentCard
              ? `
            <div class="flashcard-stage ${isFlipped ? "flipped" : ""}" id="flashcard-stage">
              <div class="flashcard-inner">
                <div class="flashcard-face flashcard-front">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <span class="pill pill-lilac">${esc(currentCard.subject)}</span>
                    <span style="font-size:0.75rem;color:var(--text-soft)">${esc(currentCard.filename)}</span>
                  </div>
                  <div class="fc-text">${esc(currentCard.question)}</div>
                  <div class="fc-hint">Tap card or press <kbd>Space</kbd> to flip ✨</div>
                </div>
                <div class="flashcard-face flashcard-back">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <span class="pill pill-mint">Answer</span>
                    <span style="font-size:0.75rem;color:var(--text-soft)">EF ${currentCard.ease_factor.toFixed(2)} · ${currentCard.interval_days}d</span>
                  </div>
                  <div class="fc-text">${esc(currentCard.answer)}</div>
                  <div class="fc-hint">Rate recall with <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd></div>
                </div>
              </div>
            </div>

            <div class="rating-bar">
              <button class="btn btn-rate-again" data-action="rate-card" data-id="${currentCard.id}" data-rating="Again">1 · Again</button>
              <button class="btn btn-rate-good" data-action="rate-card" data-id="${currentCard.id}" data-rating="Good">2 · Good</button>
              <button class="btn btn-rate-easy" data-action="rate-card" data-id="${currentCard.id}" data-rating="Easy">3 · Easy</button>
            </div>
          `
              : `
            <div class="empty-state" style="padding:48px 20px">
              <div class="empty-emoji">🎉🌸</div>
              <strong style="font-size:1.05rem;color:var(--text)">You're all caught up!</strong>
              <p style="margin:6px 0 0">Zero flashcards due right now. Sip some water or drop a new lecture file!</p>
            </div>
          `
          }
        </div>
      </div>
    `;

    // Flashcard flip
    const stage = document.getElementById("flashcard-stage");
    stage?.addEventListener("click", () => {
      ctx.state.cardFlipped = !ctx.state.cardFlipped;
      stage.classList.toggle("flipped", ctx.state.cardFlipped);
    });

    // Drag & Drop upload
    const dz = document.getElementById("study-dropzone");
    const fileIn = document.getElementById("study-file-input");

    async function handleFile(file) {
      if (!file) return;
      ctx.setSyncing(true);
      try {
        const res = await API.uploadFile(file, true);
        const filesAdded = res.sync_result?.files_processed ?? 0;
        if (filesAdded > 0) {
          ctx.toast(`Digested ${file.name} & created flashcards 🍓`);
          ctx.sparkle();
        } else {
          ctx.toast(`${file.name} uploaded (already indexed via SHA-256)`);
        }
        ctx.render();
        ctx.refreshBadges();
      } catch (err) {
        ctx.toast(err.message);
      } finally {
        ctx.setSyncing(false);
      }
    }

    dz?.addEventListener("click", () => fileIn?.click());
    fileIn?.addEventListener("change", () => handleFile(fileIn.files[0]));
    dz?.addEventListener("dragover", (e) => {
      e.preventDefault();
      dz.classList.add("dragover");
    });
    dz?.addEventListener("dragleave", () => dz.classList.remove("dragover"));
    dz?.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("dragover");
      handleFile(e.dataTransfer.files[0]);
    });
  }

  // -------------------------------------------------------------------------
  // 5. CAREER & INTERNSHIP TRACKER
  // -------------------------------------------------------------------------
  async function renderCareer(ctx) {
    const stageFilter = ctx.state.careerStage || "All";
    const [items, projects] = await Promise.all([
      API.listCareer(stageFilter),
      API.listProjects(),
    ]);
    ctx.cache.career = items;
    ctx.cache.projects = projects;

    ctx.setHeader(
      "Career & Internship Tracker 💌",
      "Internships, hackathons & certifications linked straight to your best projects",
      `<button class="btn btn-primary" data-action="new-career">＋ Add Opportunity</button>`
    );

    const stages = ["All", "Saved", "Applied", "Interview", "Offer", "Rejected"];

    ctx.root.innerHTML = `
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap">
          <div class="tabs">
            ${stages
              .map((s) => `<button class="tab ${stageFilter === s ? "active" : ""}" data-career-tab="${s}" type="button">${s}</button>`)
              .join("")}
          </div>
          <span class="pill pill-lilac">${items.length} entr${items.length === 1 ? "y" : "ies"}</span>
        </div>

        <div class="table-wrap">
          ${
            items.length
              ? `
            <table class="cozy-table">
              <thead>
                <tr>
                  <th>Company / Event</th>
                  <th>Role / Track</th>
                  <th>Stage</th>
                  <th>Deadline</th>
                  <th>Linked Project</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${items
                  .map(
                    (c) => `
                  <tr>
                    <td>
                      <strong>${esc(c.org_name)}</strong>
                      ${c.notes ? `<div style="font-size:0.78rem;color:var(--text-muted);margin-top:3px;max-width:250px">${esc(c.notes)}</div>` : ""}
                    </td>
                    <td>
                      ${esc(c.role_or_track)}
                      ${c.url ? `<div><a class="note-link" href="${esc(c.url)}" target="_blank" rel="noopener">Open link ↗</a></div>` : ""}
                    </td>
                    <td>
                      <select data-action="career-stage" data-id="${c.id}" style="width:128px;padding:6px 10px;font-size:0.82rem">
                        ${["Saved", "Applied", "Interview", "Offer", "Rejected"]
                          .map((st) => `<option value="${st}" ${c.stage === st ? "selected" : ""}>${st}</option>`)
                          .join("")}
                      </select>
                    </td>
                    <td>${c.deadline ? esc(prettyDate(c.deadline)) : "—"}</td>
                    <td>
                      ${
                        c.linked_project_title
                          ? `<button class="pill pill-mint" style="border:none;cursor:pointer" data-nav="projects">🧸 ${esc(c.linked_project_title)}</button>`
                          : `<span style="color:var(--text-soft);font-size:0.82rem">Unlinked</span>`
                      }
                    </td>
                    <td>
                      <div style="display:flex;gap:4px">
                        <button class="btn btn-sm btn-ghost" data-action="edit-career" data-id="${c.id}" title="Edit">✎</button>
                        <button class="btn btn-sm btn-ghost" data-action="delete-career" data-id="${c.id}" title="Delete">🗑</button>
                      </div>
                    </td>
                  </tr>`
                  )
                  .join("")}
              </tbody>
            </table>`
              : `<div class="empty-state"><div class="empty-emoji">💌</div>No entries in <strong>${esc(stageFilter)}</strong> yet.</div>`
          }
        </div>
      </div>
    `;

    document.querySelectorAll("[data-career-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        ctx.state.careerStage = btn.dataset.careerTab;
        ctx.render();
      });
    });

    document.querySelectorAll("[data-action='career-stage']").forEach((sel) => {
      sel.addEventListener("change", async () => {
        try {
          await API.updateCareer(Number(sel.dataset.id), { stage: sel.value });
          ctx.toast(`Stage moved to ${sel.value} 💌`);
          if (sel.value === "Offer") ctx.sparkle();
          ctx.refreshBadges();
        } catch (err) {
          ctx.toast(err.message);
        }
      });
    });
  }

  // -------------------------------------------------------------------------
  // 6. PROJECT & HACKATHON VAULT + FOCUS WRAP-UP
  // -------------------------------------------------------------------------
  async function renderProjects(ctx) {
    const projects = await API.listProjects();
    ctx.cache.projects = projects;

    ctx.setHeader(
      "Project & Hackathon Vault 🧸",
      "Your build portfolio + \"Where I Left Off\" focus checkpoints for closing your laptop peacefully",
      `<button class="btn btn-primary" data-action="new-project">＋ New Project</button>`
    );

    ctx.root.innerHTML = `
      <div class="grid-2">
        ${
          projects.length
            ? projects
                .map((p) => {
                  const cp = p.last_checkpoint || {};
                  const stackTags = (p.tech_stack || "")
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean);
                  return `
                <div class="card">
                  <div class="card-header" style="margin-bottom:8px">
                    <div>
                      <h2 class="card-title">${esc(p.title)}</h2>
                      <div class="tag-row" style="margin-top:6px">
                        ${statusPill(p.status)}
                        ${p.linked_career_count ? `<span class="pill pill-blush">💌 ${p.linked_career_count} linked app(s)</span>` : ""}
                      </div>
                    </div>
                    <div style="display:flex;gap:4px">
                      ${p.repo_url ? `<a class="btn btn-sm" href="${esc(p.repo_url)}" target="_blank" rel="noopener">Repo ↗</a>` : ""}
                      <button class="btn btn-sm btn-ghost" data-action="edit-project" data-id="${p.id}">✎</button>
                      <button class="btn btn-sm btn-ghost" data-action="delete-project" data-id="${p.id}">🗑</button>
                    </div>
                  </div>

                  ${p.pitch ? `<p style="margin:8px 0;font-size:0.9rem;font-weight:700;color:var(--text)">“${esc(p.pitch)}”</p>` : ""}
                  ${p.summary ? `<p style="margin:6px 0 10px;font-size:0.86rem;color:var(--text-muted);line-height:1.45">${esc(p.summary)}</p>` : ""}
                  <div class="tag-row">${stackTags.map((s) => `<span class="pill pill-lilac">${esc(s)}</span>`).join("")}</div>

                  <form class="checkpoint-box" data-checkpoint-form="${p.id}">
                    <div style="display:flex;justify-content:space-between;align-items:center">
                      <span class="checkpoint-title">🌙 Where I Left Off Checkpoint</span>
                      ${cp.saved_at ? `<span style="font-size:0.72rem;color:var(--text-soft)">${esc(cp.saved_at.replace("T", " "))}</span>` : ""}
                    </div>
                    <div>
                      <label class="field-label">Active Task</label>
                      <input type="text" name="active_task" value="${esc(cp.active_task || "")}" placeholder="What were you just working on?" />
                    </div>
                    <div>
                      <label class="field-label">Blocker</label>
                      <input type="text" name="blocker" value="${esc(cp.blocker || "")}" placeholder="Anything stuck or waiting?" />
                    </div>
                    <div>
                      <label class="field-label">Exact Next Step</label>
                      <input type="text" name="next_step" value="${esc(cp.next_step || "")}" placeholder="Tiny first step for next session…" />
                    </div>
                    <div style="display:flex;justify-content:flex-end">
                      <button class="btn btn-sm btn-primary" type="submit">Save Checkpoint</button>
                    </div>
                  </form>
                </div>`;
                })
                .join("")
            : `<div class="card empty-state" style="grid-column:1/-1"><div class="empty-emoji">🧸</div>Add your first active or hackathon project to start tracking focus checkpoints!</div>`
        }
      </div>
    `;

    document.querySelectorAll("[data-checkpoint-form]").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const pid = Number(form.dataset.checkpointForm);
        const fd = new FormData(form);
        try {
          await API.updateProject(pid, {
            last_checkpoint: {
              active_task: fd.get("active_task"),
              blocker: fd.get("blocker"),
              next_step: fd.get("next_step"),
            },
          });
          ctx.toast("Checkpoint saved — safe to close your laptop 🌙");
          ctx.sparkle();
        } catch (err) {
          ctx.toast(err.message);
        }
      });
    });
  }

  // -------------------------------------------------------------------------
  // 7. LIVE ACTIVITY & UNIVERSAL EVENT CAPTURE
  // -------------------------------------------------------------------------
  function activityIcon(type) {
    const map = {
      event_registered: "💌",
      career_added: "💌",
      career_stage: "🚀",
      task_created: "✨",
      task_done: "✅",
      tasks_rollover: "↩",
      task_captured: "📌",
      note_captured: "📓",
      file_uploaded: "📚",
      auto_digest: "🍓",
      card_reviewed: "🧠",
      checkpoint_saved: "🌙",
      agent_sync: "✦",
      system_online: "🟢",
    };
    return map[type] || "🌸";
  }

  async function renderActivity(ctx) {
    const [events, runs] = await Promise.all([
      API.listActivity(40),
      API.listRuns(6),
    ]);
    const origin = window.location.origin;
    const bookmarkletHref =
      `javascript:(function(){var u=encodeURIComponent(location.href),t=encodeURIComponent(document.title),s=encodeURIComponent((window.getSelection&&window.getSelection().toString())||'');window.open('${origin}/clip?url='+u+'&title='+t+'&text='+s,'notespulse_clip','width=440,height=510');})();`;

    ctx.setHeader(
      "Live Activity & Quick Register ⚡",
      "Real-time feed across your OS · One-click clipper for events you register on any website",
      `<button class="btn btn-primary" data-action="register-event">＋ Register Event</button>
       <button class="btn" data-action="sync-now">✦ Sync Now</button>`
    );

    ctx.root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">🌸 Quick Register Anywhere</h2>
            <span class="pill pill-mint">Auto-classifies</span>
          </div>
          <p style="margin:0 0 12px;font-size:0.86rem;color:var(--text-muted);line-height:1.45">
            Paste any registration confirmation, hackathon link, internship alert, or reminder. NotesPulse automatically files it into <strong>Career Tracker</strong> (plus a deadline task!), <strong>Tasks</strong>, or <strong>Daily Notes</strong>.
          </p>
          <form id="live-capture-form" class="form-stack">
            <textarea name="raw_text" rows="3" required placeholder="e.g., Registered for TreeHacks 2027 - AI Track deadline 2027-01-18 https://treehacks.com"></textarea>
            <div class="form-row">
              <select name="kind">
                <option value="auto" selected>Auto-detect space</option>
                <option value="career">Career / Event / Hackathon</option>
                <option value="task">Task / Reminder</option>
                <option value="note">Daily Note Inbox</option>
              </select>
              <input type="date" name="deadline" />
            </div>
            <button class="btn btn-primary" type="submit">✦ Capture &amp; Track Live</button>
          </form>

          <div class="checkpoint-box" style="margin-top:16px">
            <span class="checkpoint-title">🔖 One-Click Browser Clipper (Works on Any Site)</span>
            <p style="margin:0;font-size:0.82rem;color:var(--text-muted);line-height:1.4">
              Drag this button to your browser bookmarks bar. Whenever you register on <strong>Unstop, Devpost, LinkedIn, Luma, Eventbrite</strong> or a college portal, click it to pop up a 1-second save card:
            </p>
            <div style="margin:6px 0">
              <a class="bookmarklet-pill" href="${esc(bookmarkletHref)}" title="Drag to your bookmarks bar!">🌸 Save to NotesPulse</a>
            </div>
            <div class="code-snippet">POST ${esc(origin)}/api/events/capture
{"raw_text": "Registered for Hackathon X deadline 2027-01-20", "url": "https://..."}</div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">⚡ Live Activity Feed</h2>
            <span class="pill pill-lilac">${events.length} recent</span>
          </div>
          <div class="task-list" style="max-height:460px;overflow-y:auto;padding-right:4px">
            ${
              events.length
                ? events
                    .map(
                      (ev) => `
                  <div class="activity-item">
                    <div class="activity-dot">${activityIcon(ev.event_type)}</div>
                    <div style="min-width:0;flex:1">
                      <div style="font-weight:800;font-size:0.88rem">${esc(ev.title)}</div>
                      ${ev.detail ? `<div style="font-size:0.78rem;color:var(--text-muted);margin-top:2px">${esc(ev.detail)}</div>` : ""}
                      ${ev.url ? `<a class="note-link" href="${esc(ev.url)}" target="_blank" rel="noopener">Open link ↗</a>` : ""}
                    </div>
                    <span class="activity-time">${esc((ev.created_at || "").slice(11, 16) || "")}</span>
                  </div>`
                    )
                    .join("")
                : `<div class="empty-state"><div class="empty-emoji">🌱</div>Your live stream will light up as you work &amp; register events!</div>`
            }
          </div>

          <div style="margin-top:16px">
            <div class="card-title" style="font-size:0.9rem;margin-bottom:8px">🤖 Recent Background Syncs</div>
            ${runs
              .slice(0, 3)
              .map(
                (r) => `<div style="font-size:0.79rem;color:var(--text-muted);padding:6px 0;border-bottom:1px solid var(--border)">
                  <strong>${esc(r.run_time.replace("T", " "))}</strong> · ${esc(r.mode)} — ${esc(r.summary_brief)}
                </div>`
              )
              .join("")}
          </div>
        </div>
      </div>
    `;

    document.getElementById("live-capture-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await API.captureEvent({
          raw_text: fd.get("raw_text"),
          kind: fd.get("kind"),
          deadline: fd.get("deadline") || null,
        });
        ctx.toast(res.summary + " ✨");
        ctx.sparkle(12);
        e.target.reset();
        ctx.render();
        ctx.refreshBadges();
      } catch (err) {
        ctx.toast(err.message);
      }
    });
  }

  window.Views = {
    today: renderToday,
    notes: renderNotes,
    tasks: renderTasks,
    study: renderStudy,
    career: renderCareer,
    projects: renderProjects,
    activity: renderActivity,
    helpers: { esc, todayIso },
  };
})();
