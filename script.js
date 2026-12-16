const API_URL = "/api/tasks";

// Elemen DOM
const taskForm = document.getElementById("task-form");
const formTitle = document.getElementById("form-title");
const editBadge = document.getElementById("edit-badge");
const taskIdInput = document.getElementById("task-id");
const titleInput = document.getElementById("task-title");
const linkInput = document.getElementById("task-link");
const categoryInput = document.getElementById("task-category");
const deadlineInput = document.getElementById("task-deadline");
const notesInput = document.getElementById("task-notes");
const submitBtn = document.getElementById("submit-btn");
const cancelEditBtn = document.getElementById("cancel-edit-btn");

const errorTitle = document.getElementById("error-title");
const errorLink = document.getElementById("error-link");

const searchInput = document.getElementById("search-input");
const filterButtons = document.querySelectorAll(".filter-btn");
const taskListEl = document.getElementById("task-list");
const emptyStateEl = document.getElementById("empty-state");
const emptyTitleEl = document.getElementById("empty-title");
const emptyDescEl = document.getElementById("empty-desc");

const statTotal = document.getElementById("stat-total");
const statPending = document.getElementById("stat-pending");
const statDone = document.getElementById("stat-done");
const toastEl = document.getElementById("toast");

// State aplikasi
let tasks = [];
let currentFilter = "all";
let searchQuery = "";
let toastTimer = null;
let isLoading = true;
let loadError = "";

// Inisialisasi
fetchTasks();

// Event Listeners
taskForm.addEventListener("submit", handleFormSubmit);
cancelEditBtn.addEventListener("click", resetForm);

searchInput.addEventListener("input", (event) => {
  searchQuery = event.target.value.trim().toLowerCase();
  render();
});

filterButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    currentFilter = btn.dataset.filter;
    filterButtons.forEach((b) => b.classList.toggle("active", b === btn));
    render();
  });
});

taskListEl.addEventListener("click", (event) => {
  const editBtn = event.target.closest("[data-action='edit']");
  const deleteBtn = event.target.closest("[data-action='delete']");

  if (editBtn) {
    startEditTask(Number(editBtn.dataset.id));
  } else if (deleteBtn) {
    deleteTask(Number(deleteBtn.dataset.id));
  }
});

taskListEl.addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-action='toggle']");
  if (checkbox) {
    toggleTaskStatus(Number(checkbox.dataset.id), checkbox);
  }
});

// API / CRUD Operations
async function fetchTasks() {
  isLoading = true;
  loadError = "";
  render();

  try {
    if (window.location.protocol === "file:") {
      throw new Error("Buka aplikasi melalui http://127.0.0.1:3000 setelah menjalankan `node server.js`.");
    }

    const res = await fetch(API_URL);
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Gagal memuat data tugas.");
    }
    tasks = Array.isArray(data) ? data : [];
  } catch (err) {
    loadError = err.message || "Tidak dapat terhubung ke server SQLite.";
  } finally {
    isLoading = false;
    render();
  }
}

async function handleFormSubmit(event) {
  event.preventDefault();
  clearErrors();

  const title = titleInput.value.trim();
  const rawLink = linkInput.value.trim();
  const category = categoryInput.value.trim();
  const deadline = deadlineInput.value;
  const notes = notesInput.value.trim();

  let hasError = false;

  if (!title) {
    errorTitle.textContent = "Nama tugas wajib diisi.";
    hasError = true;
  }

  const normalizedLink = normalizeAndValidateUrl(rawLink);
  if (!rawLink) {
    errorLink.textContent = "Link tugas wajib diisi.";
    hasError = true;
  } else if (!normalizedLink) {
    errorLink.textContent = "Masukkan link URL yang valid (contoh: https://example.com).";
    hasError = true;
  }

  if (hasError) return;

  const editingId = taskIdInput.value;
  const payload = {
    title,
    link: normalizedLink,
    category,
    deadline,
    notes,
  };

  submitBtn.disabled = true;

  try {
    if (editingId) {
      // UPDATE
      const res = await fetch(`${API_URL}/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const updated = await res.json();
      if (!res.ok) {
        throw new Error(updated.error || "Gagal memperbarui tugas.");
      }

      tasks = tasks.map((task) => (task.id === updated.id ? updated : task));
      resetForm();
      render();
      showToast("Tugas berhasil diperbarui.");
    } else {
      // CREATE
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const created = await res.json();
      if (!res.ok) {
        throw new Error(created.error || "Gagal menambah tugas.");
      }

      tasks.unshift(created);
      resetForm();
      render();
      showToast("Tugas baru berhasil disimpan ke SQLite.");
    }
  } catch (err) {
    showToast(err.message || "Terjadi kesalahan saat menyimpan.");
  } finally {
    submitBtn.disabled = false;
  }
}

function startEditTask(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;

  clearErrors();
  taskIdInput.value = String(task.id);
  titleInput.value = task.title;
  linkInput.value = task.link;
  categoryInput.value = task.category || "";
  deadlineInput.value = task.deadline || "";
  notesInput.value = task.notes || "";

  formTitle.textContent = "Edit Tugas";
  submitBtn.textContent = "Perbarui Tugas";
  editBadge.classList.remove("hidden");
  cancelEditBtn.classList.remove("hidden");

  titleInput.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function deleteTask(id) {
  const task = tasks.find((item) => item.id === id);
  if (!task) return;

  const confirmed = window.confirm(`Hapus tugas "${task.title}"?`);
  if (!confirmed) return;

  try {
    const res = await fetch(`${API_URL}/${id}`, { method: "DELETE" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Gagal menghapus tugas.");
    }

    tasks = tasks.filter((item) => item.id !== id);
    if (Number(taskIdInput.value) === id) {
      resetForm();
    }

    render();
    showToast("Tugas berhasil dihapus.");
  } catch (err) {
    showToast(err.message || "Gagal menghapus tugas.");
  }
}

async function toggleTaskStatus(id, checkbox) {
  checkbox.disabled = true;
  try {
    const res = await fetch(`${API_URL}/${id}/toggle`, { method: "PATCH" });
    const updated = await res.json();
    if (!res.ok) {
      throw new Error(updated.error || "Gagal mengubah status tugas.");
    }

    tasks = tasks.map((task) => (task.id === updated.id ? updated : task));
    render();
  } catch (err) {
    checkbox.checked = !checkbox.checked;
    checkbox.disabled = false;
    showToast(err.message || "Gagal mengubah status tugas.");
  }
}

function resetForm() {
  taskForm.reset();
  taskIdInput.value = "";
  clearErrors();
  formTitle.textContent = "Tambah Tugas Baru";
  submitBtn.textContent = "Simpan Tugas";
  editBadge.classList.add("hidden");
  cancelEditBtn.classList.add("hidden");
}

function clearErrors() {
  errorTitle.textContent = "";
  errorLink.textContent = "";
}

// Render UI
function render() {
  updateStats();

  if (isLoading) {
    taskListEl.innerHTML = "";
    emptyStateEl.classList.remove("hidden");
    emptyTitleEl.textContent = "Memuat data...";
    emptyDescEl.textContent = "Mengambil daftar tugas dari database SQLite.";
    return;
  }

  if (loadError) {
    taskListEl.innerHTML = "";
    emptyStateEl.classList.remove("hidden");
    emptyTitleEl.textContent = "Gagal terhubung ke server";
    emptyDescEl.textContent = loadError;
    return;
  }

  const filteredTasks = tasks.filter((task) => {
    const matchesFilter =
      currentFilter === "all" ||
      (currentFilter === "pending" && !task.completed) ||
      (currentFilter === "done" && task.completed);

    const matchesSearch =
      !searchQuery ||
      task.title.toLowerCase().includes(searchQuery) ||
      (task.category && task.category.toLowerCase().includes(searchQuery)) ||
      (task.notes && task.notes.toLowerCase().includes(searchQuery)) ||
      task.link.toLowerCase().includes(searchQuery);

    return matchesFilter && matchesSearch;
  });

  if (filteredTasks.length === 0) {
    taskListEl.innerHTML = "";
    emptyStateEl.classList.remove("hidden");

    if (tasks.length === 0) {
      emptyTitleEl.textContent = "Belum ada tugas";
      emptyDescEl.textContent =
        "Tambahkan tugas pertama Anda beserta linknya melalui formulir di samping.";
    } else {
      emptyTitleEl.textContent = "Tugas tidak ditemukan";
      emptyDescEl.textContent = "Coba ubah kata kunci pencarian atau filter status.";
    }
    return;
  }

  emptyStateEl.classList.add("hidden");
  taskListEl.innerHTML = filteredTasks.map(renderTaskItem).join("");
}

function renderTaskItem(task) {
  const safeTitle = escapeHtml(task.title);
  const validLink = normalizeAndValidateUrl(task.link) || "#";
  const safeLink = escapeHtml(validLink);
  const safeCategory = task.category ? escapeHtml(task.category) : "";
  const safeNotes = task.notes ? escapeHtml(task.notes) : "";

  const statusBadge = task.completed
    ? `<span class="badge badge-status-done">Selesai</span>`
    : `<span class="badge badge-status-pending">Belum Selesai</span>`;

  const categoryBadge = safeCategory
    ? `<span class="badge badge-category">${safeCategory}</span>`
    : "";

  const deadlineBadge = task.deadline ? renderDeadlineBadge(task.deadline, task.completed) : "";

  return `
    <article class="task-item ${task.completed ? "is-done" : ""}">
      <div class="task-top">
        <div class="task-main">
          <input
            type="checkbox"
            class="task-checkbox"
            data-action="toggle"
            data-id="${escapeHtml(task.id)}"
            ${task.completed ? "checked" : ""}
            aria-label="Tandai ${safeTitle} selesai"
          />
          <div class="task-content">
            <h3 class="task-title">${safeTitle}</h3>
            <div class="task-meta">
              ${statusBadge}
              ${categoryBadge}
              ${deadlineBadge}
            </div>
            <a
              class="task-url-preview"
              href="${safeLink}"
              target="_blank"
              rel="noopener noreferrer"
              title="${safeLink}"
            >
              ${safeLink}
            </a>
            ${safeNotes ? `<p class="task-notes">${safeNotes}</p>` : ""}
          </div>
        </div>
      </div>

      <div class="task-footer">
        <a
          class="btn-link"
          href="${safeLink}"
          target="_blank"
          rel="noopener noreferrer"
        >
          Buka Link &#8599;
        </a>
        <div class="task-actions">
          <button
            type="button"
            class="btn btn-sm btn-edit"
            data-action="edit"
            data-id="${escapeHtml(task.id)}"
          >
            Edit
          </button>
          <button
            type="button"
            class="btn btn-sm btn-delete"
            data-action="delete"
            data-id="${escapeHtml(task.id)}"
          >
            Hapus
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderDeadlineBadge(deadlineStr, isCompleted) {
  const formatted = formatDate(deadlineStr);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDate = new Date(`${deadlineStr}T00:00:00`);
  const isOverdue = !isCompleted && dueDate < today;

  return `<span class="badge badge-deadline ${isOverdue ? "badge-overdue" : ""}">
    ${isOverdue ? "Terlambat: " : "Tenggat: "}${escapeHtml(formatted)}
  </span>`;
}

function updateStats() {
  const total = tasks.length;
  const done = tasks.filter((t) => t.completed).length;
  const pending = total - done;

  statTotal.textContent = total;
  statPending.textContent = pending;
  statDone.textContent = done;
}

// Helpers
function normalizeAndValidateUrl(value) {
  if (!value) return null;
  const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)
    ? value
    : `https://${value}`;

  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    if (!url.hostname.includes(".") && url.hostname !== "localhost") {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

function formatDate(dateStr) {
  try {
    const date = new Date(`${dateStr}T00:00:00`);
    return date.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("show");
  }, 2600);
}
