const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

let tasks = [];
const saved = localStorage.getItem("iagenda_tasks");
try {
  const data = JSON.parse(saved || "[]");
  if (!Array.isArray(data)) throw new Error("Formato inválido");
  tasks = data;
} catch (error) {
  localStorage.setItem("iagenda_tasks_backup", saved);
  console.error("Não foi possível ler as tarefas:", error);
}

function dateKey(date) {
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${m}-${d}`;
}
function parseDate(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function addDays(date, n) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
}
const formatDate = date => date.toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
const todayKey = dateKey(new Date());
let selectedDate = todayKey;
let monthCursor = parseDate(todayKey);
monthCursor.setDate(1);
let editingId = null;
let status = "all";

const save = () => localStorage.setItem("iagenda_tasks", JSON.stringify(tasks));

// Repetições
function occursOn(task, key) {
  if (!task.repeat) return task.date === key;
  if (key < task.date) return false;
  const start = parseDate(task.date), day = parseDate(key);
  if (task.repeat === "daily") return true;
  if (task.repeat === "weekly") return start.getDay() === day.getDay();
  return start.getDate() === day.getDate();
}
function nextDate(task) {
  if (!task.repeat) return task.date;
  let day = parseDate(task.date > todayKey ? task.date : todayKey);
  while (!occursOn(task, dateKey(day))) day = addDays(day, 1);
  return dateKey(day);
}
const isDone = (task, key) => task.repeat ? (task.doneDates || []).includes(key) : Boolean(task.completed);
function setDone(task, key, done) {
  if (!task.repeat) task.completed = done;
  else {
    task.doneDates = (task.doneDates || []).filter(d => d !== key);
    if (done) task.doneDates.push(key);
  }
}

function sortTasks(list) {
  const order = { Urgente: 0, Alta: 1, Normal: 2 };
  const time = t => t.startTime || t.endTime || "99:99";
  return [...list].sort((a, b) => time(a).localeCompare(time(b)) || (order[a.priority] ?? 2) - (order[b.priority] ?? 2));
}
const tasksOn = key => sortTasks(tasks.filter(t => occursOn(t, key)));

function createCard(task, key, showDate) {
  const check = el("input", { type: "checkbox", className: "task-check", checked: isDone(task, key), ariaLabel: "Concluir atividade" });
  check.onchange = () => { setDone(task, key, check.checked); save(); render(); };

  const { startTime: s, endTime: e } = task;
  const details = [
    showDate && formatDate(parseDate(key)),
    task.category,
    s && e ? `${s} às ${e}` : s ? `A partir de ${s}` : e ? `Até ${e}` : "",
    task.repeat && "↻ Repete"
  ].filter(Boolean).join(" • ");
  const info = el("div", { className: "task-info" },
    el("h3", { textContent: task.title }),
    el("p", { textContent: details }));

  const subKey = task.repeat ? key : "once";
  (task.subtasks || []).forEach(text => {
    const done = task.subDone?.[subKey] || [];
    const box = el("input", { type: "checkbox", checked: done.includes(text) });
    box.onchange = () => {
      task.subDone = task.subDone || {};
      task.subDone[subKey] = box.checked ? [...done, text] : done.filter(x => x !== text);
      save(); render();
    };
    info.append(el("label", { className: "subtask" }, box, el("span", { textContent: text })));
  });

  const edit = el("button", { type: "button", className: "icon-button", textContent: "✎", ariaLabel: "Editar atividade" });
  edit.onclick = () => openModal(task);
  const remove = el("button", { type: "button", className: "icon-button", textContent: "×", ariaLabel: "Excluir atividade" });
  remove.onclick = () => {
    if (!confirm(task.repeat ? "Excluir esta atividade e todas as repetições?" : "Deseja excluir esta atividade?")) return;
    tasks = tasks.filter(t => t.id !== task.id);
    save(); render();
  };

  return el("div", { className: `task-card ${task.priority}${isDone(task, key) ? " completed" : ""}` },
    check, info,
    el("div", { className: "task-side" },
      el("span", { className: `priority ${task.priority}`, textContent: task.priority }),
      el("div", {}, edit, remove)));
}

function fill(container, cards, message) {
  container.replaceChildren(...(cards.length ? cards : [el("div", { className: "empty-state", textContent: message })]));
}

function selectDay(key) {
  selectedDate = key;
  monthCursor = parseDate(key);
  monthCursor.setDate(1);
  render();
}

function renderHome() {
  const day = parseDate(selectedDate);
  const monday = addDays(day, -((day.getDay() + 6) % 7));
  $("week-label").textContent = `${formatDate(monday)} – ${formatDate(addDays(monday, 6))}`;
  $("week-days").replaceChildren(...[0, 1, 2, 3, 4, 5, 6].map(i => {
    const date = addDays(monday, i), key = dateKey(date);
    const button = el("button", { type: "button", className: `day${key === selectedDate ? " selected" : ""}${key === todayKey ? " today" : ""}` },
      el("span", { textContent: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][date.getDay()] }),
      el("strong", { textContent: date.getDate() }));
    button.onclick = () => selectDay(key);
    return button;
  }));

  const all = tasksOn(selectedDate);
  const done = all.filter(t => isDone(t, selectedDate)).length;
  const percent = all.length ? Math.round(done / all.length * 100) : 0;
  $("progress-percent").textContent = `${percent}%`;
  $("progress-bar").style.width = `${percent}%`;
  $("progress-text").textContent = all.length ? `${done} de ${all.length} concluídas neste dia` : "Nada planejado para este dia";

  const query = $("search").value.trim().toLowerCase();
  const category = $("filter-category").value;
  const source = query
    ? tasks.filter(t => [t.title, ...(t.subtasks || [])].join(" ").toLowerCase().includes(query))
        .map(t => [t, nextDate(t)]).sort((a, b) => a[1].localeCompare(b[1]))
    : all.map(t => [t, selectedDate]);
  const list = source.filter(([t, key]) =>
    (!category || t.category === category) &&
    (status === "all" || isDone(t, key) === (status === "done")));

  $("selected-day-title").textContent = query ? "Resultados da busca"
    : selectedDate === todayKey ? "Hoje" : formatDate(day);
  fill($("task-list"), list.map(([t, key]) => createCard(t, key, Boolean(query))),
    query || category || status !== "all" ? "Nenhuma atividade encontrada." : 'Dia livre. Toque em "+" para adicionar.');
}

function renderCalendar() {
  const year = monthCursor.getFullYear(), month = monthCursor.getMonth();
  $("month-title").textContent = monthCursor.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const cells = [];
  for (let i = (monthCursor.getDay() + 6) % 7; i > 0; i--) cells.push(el("div"));
  for (let d = 1; d <= new Date(year, month + 1, 0).getDate(); d++) {
    const key = dateKey(new Date(year, month, d)), count = tasksOn(key).length;
    const button = el("button", { type: "button", ariaLabel: `Dia ${d}, ${count} atividades`,
        className: `calendar-day${key === selectedDate ? " selected" : ""}${key === todayKey ? " today" : ""}` },
      el("span", { textContent: d }),
      el("i", { className: `calendar-mark${count ? "" : " empty"}` }));
    button.onclick = () => selectDay(key);
    cells.push(button);
  }
  $("calendar-days").replaceChildren(...cells);
  $("calendar-selected-title").textContent = formatDate(parseDate(selectedDate));
  fill($("calendar-task-list"), tasksOn(selectedDate).map(t => createCard(t, selectedDate)), "Nenhuma atividade neste dia.");
}

function renderPending() {
  const open = [];
  sortTasks(tasks).forEach(task => {
    let key = task.date;
    if (task.repeat) {
      let day = parseDate(task.date > todayKey ? task.date : todayKey);
      while (!occursOn(task, dateKey(day)) || isDone(task, dateKey(day))) day = addDays(day, 1);
      key = dateKey(day);
    } else if (task.completed) return;
    open.push({ task, key });
  });
  open.sort((a, b) => a.key.localeCompare(b.key));

  const tomorrow = dateKey(addDays(parseDate(todayKey), 1));
  const nodes = [];
  let last = "";
  open.forEach(({ task, key }) => {
    const late = key < todayKey;
    const label = late ? "Atrasadas" : key === todayKey ? "Hoje" : key === tomorrow ? "Amanhã"
      : parseDate(key).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    if (label !== last) nodes.push(el("h3", { className: `group-title${late ? " late" : ""}`, textContent: label }));
    last = label;
    nodes.push(createCard(task, key, late));
  });
  $("pending-count").textContent = open.length;
  fill($("pending-list"), nodes, "Tudo em dia. Nenhuma atividade pendente.");
}

function render() { renderHome(); renderCalendar(); renderPending(); }

function openModal(task) {
  $("task-form").reset();
  editingId = task?.id || null;
  $("modal-title").textContent = task ? "Editar atividade" : "Nova atividade";
  $("task-date").value = task?.date || selectedDate;
  if (task) {
    for (const [field, value] of Object.entries({ title: task.title, start: task.startTime, end: task.endTime,
      category: task.category, priority: task.priority, repeat: task.repeat, subtasks: (task.subtasks || []).join("\n") })) {
      $(`task-${field}`).value = value || "";
    }
  }
  $("task-modal").classList.add("open");
  $("task-title").focus();
}
const closeModal = () => $("task-modal").classList.remove("open");

$("task-form").onsubmit = event => {
  event.preventDefault();
  const fields = {
    title: $("task-title").value.trim(), date: $("task-date").value,
    startTime: $("task-start").value, endTime: $("task-end").value,
    category: $("task-category").value, priority: $("task-priority").value,
    repeat: $("task-repeat").value,
    subtasks: [...new Set($("task-subtasks").value.split("\n").map(x => x.trim()).filter(Boolean))]
  };
  if (!fields.title || !fields.date) return;
  if (fields.startTime && fields.endTime && fields.endTime <= fields.startTime) {
    alert("O horário de término precisa ser posterior ao horário de início.");
    return;
  }
  let task = tasks.find(t => t.id === editingId);
  if (task) Object.assign(task, fields);
  else tasks.push(task = { id: Date.now().toString() + Math.random().toString(16).slice(2), ...fields, completed: false });
  save(); closeModal();
  selectDay(occursOn(task, selectedDate) ? selectedDate : task.date);
};

$("open-form").onclick = () => openModal();
$("close-form").onclick = closeModal;
$("task-modal").onclick = e => { if (e.target === $("task-modal")) closeModal(); };
$("search").oninput = renderHome;
$("filter-category").onchange = renderHome;
document.querySelectorAll("[data-status]").forEach(b => b.onclick = () => {
  status = b.dataset.status;
  document.querySelectorAll("[data-status]").forEach(x => x.classList.toggle("active", x === b));
  renderHome();
});
document.querySelectorAll("[data-view]").forEach(b => b.onclick = () => {
  $("home-view").hidden = b.dataset.view !== "home";
  $("calendar-view").hidden = b.dataset.view !== "calendar";
  $("pending-view").hidden = b.dataset.view !== "pending";
  document.querySelectorAll("[data-view]").forEach(x => x.classList.toggle("active", x === b));
});
$("prev-week").onclick = () => selectDay(dateKey(addDays(parseDate(selectedDate), -7)));
$("next-week").onclick = () => selectDay(dateKey(addDays(parseDate(selectedDate), 7)));
const moveMonth = n => { monthCursor = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + n, 1); renderCalendar(); };
$("prev-month").onclick = () => moveMonth(-1);
$("next-month").onclick = () => moveMonth(1);

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme-toggle").textContent = theme === "dark" ? "☀" : "☾";
}
setTheme(localStorage.getItem("iagenda_theme") || (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
$("theme-toggle").onclick = () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("iagenda_theme", theme);
  setTheme(theme);
};

$("today-date").textContent = parseDate(todayKey).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
render();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js")
    .catch(error => console.error("Erro no Service Worker:", error)));
}
