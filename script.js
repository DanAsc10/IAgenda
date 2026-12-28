import {
  firebaseReady, firebaseError, observeAuth, signIn, registerAccount,
  sendPasswordRecovery, signOutAccount, observeTasks, saveTaskToCloud,
  deleteTaskFromCloud
} from "./firebase.js";

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const svgIcon = (name, className = "icon") => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", className);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", name === "empty" ? "0 0 64 64" : "0 0 24 24");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `#i-${name}`);
  svg.append(use);
  return svg;
};

let tasks = [];
let currentUser = null;
let stopTaskObservation = null;
let authMode = "login";
let selectedDate = dateKey(new Date());
let monthCursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let editingId = null;
let status = "all";
let syncedTasks = new Map();
let cloudReady = false;
let syncTimer = null;
let syncInProgress = false;
let syncRequested = false;
let firstCloudSnapshot = true;

function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}
function parseDate(key) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}
function addDays(date, amount) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}
const todayKey = dateKey(new Date());
const formatDate = date => date.toLocaleDateString("pt-BR", { day: "numeric", month: "long" });
const userCacheKey = uid => `iagenda_tasks_${uid}`;
const migrationKey = uid => `iagenda_legacy_migration_${uid}`;
const cloneTask = task => JSON.parse(JSON.stringify(task));
const taskMap = list => new Map(list.map(task => [String(task.id), cloneTask(task)]));
const sameTask = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function readTaskList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value : [];
  } catch (error) {
    console.warn(`Dados locais inválidos em ${key}:`, error);
    return [];
  }
}
function storeLocalTasks() {
  if (!currentUser) return;
  localStorage.setItem(userCacheKey(currentUser.uid), JSON.stringify(tasks));
}
function setSyncStatus(message, error = false) {
  const label = $("sync-status");
  label.textContent = message;
  label.classList.toggle("is-error", error);
}

// Autenticação e inicialização da conta
function setAuthMode(mode) {
  authMode = mode;
  const creating = mode === "register";
  $("auth-eyebrow").textContent = creating ? "COMECE POR AQUI" : "BEM-VINDO DE VOLTA";
  $("auth-title").textContent = creating ? "Crie sua conta" : "Entre na sua conta";
  $("auth-subtitle").textContent = creating
    ? "Crie seu acesso para manter sua agenda sincronizada."
    : "Acesse sua agenda e continue de onde parou.";
  $("name-field").hidden = !creating;
  $("auth-name").required = creating;
  $("auth-password").autocomplete = creating ? "new-password" : "current-password";
  $("auth-submit").textContent = creating ? "Criar conta" : "Entrar";
  $("forgot-password").hidden = creating;
  $("auth-switch-label").textContent = creating ? "Já tem uma conta?" : "Ainda não tem conta?";
  $("auth-mode-toggle").textContent = creating ? "Entrar" : "Criar conta";
  $("auth-feedback").textContent = "";
  $("auth-feedback").style.color = "";
}

function authErrorMessage(error) {
  const code = error?.code || "";
  const messages = {
    "auth/invalid-email": "O e-mail informado não é válido.",
    "auth/user-not-found": "Não encontramos uma conta com esse e-mail.",
    "auth/wrong-password": "A senha não confere. Tente novamente.",
    "auth/invalid-credential": "E-mail ou senha incorretos.",
    "auth/email-already-in-use": "Este e-mail já está cadastrado. Entre na sua conta.",
    "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.",
    "auth/too-many-requests": "Muitas tentativas. Aguarde um pouco e tente novamente.",
    "auth/network-request-failed": "Não foi possível conectar. Verifique sua internet.",
    "auth/operation-not-allowed": "Ative o método E-mail/senha no Firebase Authentication.",
    "permission-denied": "O Firestore recusou o acesso. Confira as regras de segurança.",
    "unavailable": "O serviço está indisponível. Verifique sua conexão."
  };
  return messages[code] || "Não foi possível concluir a operação. Verifique os dados e tente novamente.";
}

$("auth-mode-toggle").addEventListener("click", () => setAuthMode(authMode === "login" ? "register" : "login"));
$("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (!firebaseReady) return;
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const name = $("auth-name").value.trim();
  const button = $("auth-submit");
  button.disabled = true;
  button.textContent = authMode === "register" ? "Criando conta..." : "Entrando...";
  $("auth-feedback").textContent = "";
  try {
    if (authMode === "register") await registerAccount(email, password, name);
    else await signIn(email, password);
  } catch (error) {
    $("auth-feedback").textContent = authErrorMessage(error);
  } finally {
    button.disabled = false;
    button.textContent = authMode === "register" ? "Criar conta" : "Entrar";
  }
});

$("forgot-password").addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  if (!email) {
    $("auth-feedback").textContent = "Digite seu e-mail para receber o link de recuperação.";
    $("auth-email").focus();
    return;
  }
  try {
    await sendPasswordRecovery(email);
    $("auth-feedback").style.color = "var(--primary)";
    $("auth-feedback").textContent = "Enviamos um link de recuperação para seu e-mail.";
  } catch (error) {
    $("auth-feedback").style.color = "var(--danger)";
    $("auth-feedback").textContent = authErrorMessage(error);
  }
});

function showAuthScreen() {
  $("app-shell").hidden = true;
  $("auth-screen").hidden = false;
}
function showAppScreen(user) {
  $("auth-screen").hidden = true;
  $("app-shell").hidden = false;
  const label = user.displayName || user.email || "Minha conta";
  $("user-label").textContent = label;
  $("user-initials").textContent = label.trim().slice(0, 2).toUpperCase();
  setSyncStatus("Conectando...");
}

$("logout-button").addEventListener("click", async () => {
  try {
    await signOutAccount();
  } catch (error) {
    setSyncStatus(authErrorMessage(error), true);
  }
});

// Sincronização: cada conta tem cache local e coleção própria no Firestore.
function scheduleCloudSync(immediate = false) {
  if (!currentUser || !cloudReady) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncCloudChanges, immediate ? 0 : 450);
}

async function syncCloudChanges() {
  if (!currentUser || !cloudReady) return;
  if (syncInProgress) {
    syncRequested = true;
    return;
  }
  syncInProgress = true;
  const uid = currentUser.uid;
  const capturedTasks = tasks.map(cloneTask);
  const capturedMap = taskMap(capturedTasks);
  setSyncStatus("Sincronizando...");
  try {
    const writes = [];
    for (const [id, task] of capturedMap) {
      const previous = syncedTasks.get(id);
      if (!previous || !sameTask(previous, task)) writes.push(saveTaskToCloud(uid, task));
    }
    for (const id of syncedTasks.keys()) {
      if (!capturedMap.has(id)) writes.push(deleteTaskFromCloud(uid, id));
    }
    await Promise.all(writes);
    if (currentUser?.uid === uid) {
      syncedTasks = capturedMap;
      setSyncStatus("Sincronizado");
      if (!sameTask(capturedTasks, tasks)) syncRequested = true;
    }
  } catch (error) {
    console.error("Falha ao sincronizar tarefas:", error);
    if (currentUser?.uid === uid) setSyncStatus("Falha na sincronização", true);
  } finally {
    syncInProgress = false;
    if (syncRequested) {
      syncRequested = false;
      scheduleCloudSync(true);
    }
  }
}

function handleCloudSnapshot(remoteTasks) {
  const remoteMap = taskMap(remoteTasks);
  const localMap = taskMap(tasks);
  const allIds = new Set([...syncedTasks.keys(), ...localMap.keys()]);
  const locallyChanged = new Set();
  for (const id of allIds) {
    const before = syncedTasks.get(id);
    const now = localMap.get(id);
    if (!sameTask(before, now)) locallyChanged.add(id);
  }

  const merged = new Map(remoteMap);
  for (const id of locallyChanged) {
    if (localMap.has(id)) merged.set(id, localMap.get(id));
    else merged.delete(id);
  }

  tasks = [...merged.values()];
  syncedTasks = remoteMap;
  storeLocalTasks();
  render();
  setSyncStatus("Sincronizado");
  if (locallyChanged.size) scheduleCloudSync(true);
}

async function activateAccount(user) {
  if (stopTaskObservation) stopTaskObservation();
  clearTimeout(syncTimer);
  currentUser = user;
  cloudReady = false;
  firstCloudSnapshot = true;
  syncedTasks = new Map();
  showAppScreen(user);

  const cachedTasks = readTaskList(userCacheKey(user.uid));
  const legacyTasks = readTaskList("iagenda_tasks");
  tasks = cachedTasks.length ? cachedTasks : [];
  render();

  stopTaskObservation = observeTasks(user.uid, remoteTasks => {
    if (firstCloudSnapshot) {
      firstCloudSnapshot = false;
      if (remoteTasks.length === 0) {
        // Não trate um snapshot vazio recebido sem conexão como prova de que a nuvem está vazia.
        if (!navigator.onLine) {
          cloudReady = false;
          setSyncStatus("Offline · dados locais", true);
          render();
          return;
        }
        const candidate = tasks.length ? tasks : legacyTasks;
        const decision = localStorage.getItem(migrationKey(user.uid));
        if (candidate.length && decision !== "skipped") {
          const prompt = decision
            ? `A nuvem está vazia, mas há ${candidate.length} atividade(s) salvas neste aparelho.\n\nDeseja restaurar essa cópia nesta conta?`
            : `Encontramos ${candidate.length} atividade(s) salva(s) neste aparelho.\n\nDeseja importar essas atividades para a conta ${user.email}?`;
          const shouldImport = confirm(prompt);
          localStorage.setItem(migrationKey(user.uid), shouldImport ? "imported" : "skipped");
          tasks = shouldImport ? candidate.map(cloneTask) : [];
        } else {
          tasks = [];
          if (!decision) localStorage.setItem(migrationKey(user.uid), "empty");
        }
        syncedTasks = new Map();
        cloudReady = true;
        storeLocalTasks();
        render();
        if (tasks.length) scheduleCloudSync(true);
        else setSyncStatus("Sincronizado");
        return;
      }
      localStorage.setItem(migrationKey(user.uid), "complete");
      tasks = remoteTasks.map(cloneTask);
      syncedTasks = taskMap(remoteTasks);
      cloudReady = true;
      storeLocalTasks();
      render();
      setSyncStatus("Sincronizado");
      return;
    }
    cloudReady = true;
    handleCloudSnapshot(remoteTasks);
  }, error => {
    console.error("Falha ao carregar tarefas da nuvem:", error);
    cloudReady = false;
    setSyncStatus(authErrorMessage(error), true);
  });
}

if (!firebaseReady) {
  $("firebase-warning").hidden = false;
  $("auth-submit").disabled = true;
  $("auth-mode-toggle").disabled = true;
  $("forgot-password").disabled = true;
  $("auth-feedback").textContent = firebaseError
    ? "A inicialização do Firebase falhou. Revise o arquivo de configuração."
    : "O login será habilitado depois que o Firebase for configurado.";
  showAuthScreen();
} else {
  observeAuth(user => {
    if (user) activateAccount(user);
    else {
      if (stopTaskObservation) stopTaskObservation();
      stopTaskObservation = null;
      currentUser = null;
      cloudReady = false;
      tasks = [];
      syncedTasks = new Map();
      showAuthScreen();
      setAuthMode("login");
    }
  });
}

// Calendário, tarefas, filtros e subtarefas.
function occursOn(task, key) {
  if (!task.repeat) return task.date === key;
  if (key < task.date) return false;
  const start = parseDate(task.date);
  const day = parseDate(key);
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
    task.doneDates = (task.doneDates || []).filter(date => date !== key);
    if (done) task.doneDates.push(key);
  }
}
function sortTasks(list) {
  const order = { Urgente: 0, Alta: 1, Normal: 2 };
  const time = task => task.startTime || task.endTime || "99:99";
  return [...list].sort((a, b) => time(a).localeCompare(time(b)) || (order[a.priority] ?? 2) - (order[b.priority] ?? 2));
}
const tasksOn = key => sortTasks(tasks.filter(task => occursOn(task, key)));

function createCard(task, key, showDate = false) {
  const check = el("input", { type: "checkbox", className: "task-check", checked: isDone(task, key) });
  check.setAttribute("aria-label", "Concluir atividade");
  check.onchange = () => {
    setDone(task, key, check.checked);
    saveTasks();
    render();
  };

  const { startTime, endTime } = task;
  const details = [
    showDate && formatDate(parseDate(key)),
    task.category,
    startTime && endTime ? `${startTime} às ${endTime}` : startTime ? `A partir de ${startTime}` : endTime ? `Até ${endTime}` : "",
    task.repeat && "Recorrente"
  ].filter(Boolean).join(" · ");
  const info = el("div", { className: "task-info" },
    el("h3", { textContent: task.title }),
    el("p", { textContent: details }));

  const subKey = task.repeat ? key : "once";
  (task.subtasks || []).forEach(text => {
    const done = task.subDone?.[subKey] || [];
    const box = el("input", { type: "checkbox", checked: done.includes(text) });
    box.onchange = () => {
      task.subDone = task.subDone || {};
      task.subDone[subKey] = box.checked ? [...done, text] : done.filter(item => item !== text);
      saveTasks();
      render();
    };
    info.append(el("label", { className: "subtask" }, box, el("span", { textContent: text })));
  });

  const edit = el("button", { type: "button", className: "icon-button", title: "Editar atividade" }, svgIcon("edit"));
  edit.setAttribute("aria-label", "Editar atividade");
  edit.onclick = () => openModal(task);
  const remove = el("button", { type: "button", className: "icon-button", title: "Excluir atividade" }, svgIcon("trash"));
  remove.setAttribute("aria-label", "Excluir atividade");
  remove.onclick = () => {
    if (!confirm(task.repeat ? "Excluir esta atividade e todas as repetições?" : "Deseja excluir esta atividade?")) return;
    tasks = tasks.filter(item => item.id !== task.id);
    saveTasks();
    render();
  };

  const side = el("div", { className: "task-side" },
    el("span", { className: `priority ${task.priority || "Normal"}`, textContent: task.priority || "Normal" }),
    el("div", { className: "task-actions" }, edit, remove));
  return el("article", { className: `task-card ${task.priority || "Normal"}${isDone(task, key) ? " completed" : ""}` }, check, info, side);
}

function fill(container, cards, title, message) {
  if (cards.length) {
    container.replaceChildren(...cards);
    return;
  }
  const empty = el("div", { className: "empty-state" },
    svgIcon("empty"),
    el("strong", { textContent: title }),
    el("p", { textContent: message }));
  container.replaceChildren(empty);
}
function selectDay(key) {
  selectedDate = key;
  monthCursor = new Date(parseDate(key).getFullYear(), parseDate(key).getMonth(), 1);
  render();
}
function renderHome() {
  const day = parseDate(selectedDate);
  const monday = addDays(day, -((day.getDay() + 6) % 7));
  $("week-label").textContent = `${formatDate(monday)} – ${formatDate(addDays(monday, 6))}`;
  $("week-days").replaceChildren(...[0, 1, 2, 3, 4, 5, 6].map(index => {
    const date = addDays(monday, index);
    const key = dateKey(date);
    const button = el("button", { type: "button", className: `day${key === selectedDate ? " selected" : ""}${key === todayKey ? " today" : ""}` },
      el("span", { textContent: ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"][date.getDay()] }),
      el("strong", { textContent: date.getDate() }));
    button.onclick = () => selectDay(key);
    return button;
  }));

  const all = tasksOn(selectedDate);
  const completed = all.filter(task => isDone(task, selectedDate)).length;
  const percentage = all.length ? Math.round(completed / all.length * 100) : 0;
  $("progress-percent").textContent = `${percentage}%`;
  $("progress-bar").style.width = `${percentage}%`;
  $("progress-text").textContent = all.length ? `${completed} de ${all.length} atividades concluídas neste dia.` : "Nada planejado para este dia.";
  $("total-count").textContent = tasks.length;

  const query = $("search").value.trim().toLowerCase();
  const category = $("filter-category").value;
  const source = query
    ? tasks.filter(task => [task.title, ...(task.subtasks || [])].join(" ").toLowerCase().includes(query))
      .map(task => [task, nextDate(task)]).sort((a, b) => a[1].localeCompare(b[1]))
    : all.map(task => [task, selectedDate]);
  const list = source.filter(([task, key]) =>
    (!category || task.category === category) &&
    (status === "all" || isDone(task, key) === (status === "done")));
  $("selected-day-title").textContent = query ? "Resultados da busca" : selectedDate === todayKey ? "Hoje" : formatDate(day);
  fill($("task-list"), list.map(([task, key]) => createCard(task, key, Boolean(query))),
    "Nenhuma atividade encontrada", "Ajuste os filtros ou cadastre uma nova atividade.");
}

function renderCalendar() {
  const year = monthCursor.getFullYear();
  const month = monthCursor.getMonth();
  $("month-title").textContent = monthCursor.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const cells = [];
  for (let index = (monthCursor.getDay() + 6) % 7; index > 0; index--) cells.push(el("div", { className: "calendar-blank" }));
  for (let day = 1; day <= new Date(year, month + 1, 0).getDate(); day++) {
    const key = dateKey(new Date(year, month, day));
    const count = tasksOn(key).length;
    const button = el("button", { type: "button", className: `calendar-day${key === selectedDate ? " selected" : ""}${key === todayKey ? " today" : ""}` },
      el("span", { textContent: day }),
      el("i", { className: `calendar-mark${count ? "" : " empty"}` }));
    button.setAttribute("aria-label", `Dia ${day}, ${count} atividades`);
    button.onclick = () => selectDay(key);
    cells.push(button);
  }
  $("calendar-days").replaceChildren(...cells);
  $("calendar-selected-title").textContent = formatDate(parseDate(selectedDate));
  fill($("calendar-task-list"), tasksOn(selectedDate).map(task => createCard(task, selectedDate)),
    "Nenhuma atividade neste dia", "Selecione outra data ou cadastre uma atividade.");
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
  let previousLabel = "";
  open.forEach(({ task, key }) => {
    const late = key < todayKey;
    const label = late ? "Atrasadas" : key === todayKey ? "Hoje" : key === tomorrow ? "Amanhã"
      : parseDate(key).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    if (label !== previousLabel) nodes.push(el("h3", { className: `group-title${late ? " late" : ""}`, textContent: label }));
    previousLabel = label;
    nodes.push(createCard(task, key, late));
  });
  $("pending-count").textContent = open.length;
  fill($("pending-list"), nodes, "Tudo em dia", "Não há atividades pendentes no momento.");
}
function render() {
  if (!currentUser) return;
  renderHome();
  renderCalendar();
  renderPending();
}
function saveTasks() {
  storeLocalTasks();
  scheduleCloudSync();
}

// Cadastro e edição de atividades.
function openModal(task) {
  $("task-form").reset();
  editingId = task?.id || null;
  $("modal-title").textContent = task ? "Editar atividade" : "Nova atividade";
  $("task-date").value = task?.date || selectedDate;
  if (task) {
    const fields = {
      title: task.title,
      start: task.startTime,
      end: task.endTime,
      category: task.category,
      priority: task.priority,
      repeat: task.repeat,
      subtasks: (task.subtasks || []).join("\n")
    };
    for (const [field, value] of Object.entries(fields)) $(`task-${field}`).value = value || "";
  }
  $("task-modal").classList.add("open");
  $("task-modal").setAttribute("aria-hidden", "false");
  $("task-title").focus();
}
function closeModal() {
  $("task-modal").classList.remove("open");
  $("task-modal").setAttribute("aria-hidden", "true");
  $("task-form").reset();
}
$("task-form").addEventListener("submit", event => {
  event.preventDefault();
  const fields = {
    title: $("task-title").value.trim(),
    date: $("task-date").value,
    startTime: $("task-start").value,
    endTime: $("task-end").value,
    category: $("task-category").value,
    priority: $("task-priority").value,
    repeat: $("task-repeat").value,
    subtasks: [...new Set($("task-subtasks").value.split("\n").map(value => value.trim()).filter(Boolean))]
  };
  if (!fields.title || !fields.date) return;
  if (fields.startTime && fields.endTime && fields.endTime <= fields.startTime) {
    alert("O horário de término precisa ser posterior ao horário de início.");
    return;
  }
  let task = tasks.find(item => item.id === editingId);
  if (task) Object.assign(task, fields);
  else tasks.push(task = { id: `${Date.now()}-${Math.random().toString(16).slice(2)}`, ...fields, completed: false });
  saveTasks();
  closeModal();
  selectDay(occursOn(task, selectedDate) ? selectedDate : task.date);
});

$("open-form").onclick = () => openModal();
$("mobile-add").onclick = () => openModal();
$("close-form").onclick = closeModal;
$("task-modal").onclick = event => { if (event.target === $("task-modal")) closeModal(); };
$("search").oninput = renderHome;
$("filter-category").onchange = renderHome;
document.querySelectorAll("[data-status]").forEach(button => button.onclick = () => {
  status = button.dataset.status;
  document.querySelectorAll("[data-status]").forEach(item => item.classList.toggle("active", item === button));
  renderHome();
});
document.querySelectorAll("[data-view]").forEach(button => button.onclick = () => {
  const view = button.dataset.view;
  $("home-view").hidden = view !== "home";
  $("calendar-view").hidden = view !== "calendar";
  $("pending-view").hidden = view !== "pending";
  document.querySelectorAll("[data-view]").forEach(item => item.classList.toggle("active", item === button));
  if (view === "calendar") renderCalendar();
  if (view === "pending") renderPending();
});
$("prev-week").onclick = () => selectDay(dateKey(addDays(parseDate(selectedDate), -7)));
$("next-week").onclick = () => selectDay(dateKey(addDays(parseDate(selectedDate), 7)));
const moveMonth = amount => { monthCursor = new Date(monthCursor.getFullYear(), monthCursor.getMonth() + amount, 1); renderCalendar(); };
$("prev-month").onclick = () => moveMonth(-1);
$("next-month").onclick = () => moveMonth(1);

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const iconName = theme === "dark" ? "sun" : "moon";
  $("theme-toggle").replaceChildren(svgIcon(iconName));
  $("theme-toggle").setAttribute("aria-label", theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro");
}
setTheme(localStorage.getItem("iagenda_theme") || (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
$("theme-toggle").onclick = () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("iagenda_theme", theme);
  setTheme(theme);
};
window.addEventListener("online", () => { if (currentUser && cloudReady) scheduleCloudSync(true); });

$("today-date").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
setAuthMode("login");

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js")
    .catch(error => console.warn("Service Worker indisponível:", error)));
}
