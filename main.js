const STORAGE_KEYS = {
  EXERCISES: "workout_exercises",
  TEMPLATES: "workout_templates",
  SESSIONS: "workout_sessions"
};

/* Utility functions */
function formatTimeHMS(totalSeconds) {
  if (totalSeconds < 0) totalSeconds = 0;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function formatDateYMD(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/* LOCAL STORAGE HELPERS */
function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

/* DOM REFS */
// Session timer (no more separate inputs)
const timerTimeDisplay = document.getElementById("timer-time");
const timerProgress = document.getElementById("timer-progress");
const timerStatusText = document.getElementById("timer-status-text");
const timerStartBtn = document.getElementById("timer-start");
const timerPauseBtn = document.getElementById("timer-pause");
const timerResetBtn = document.getElementById("timer-reset");
const timerSound = document.getElementById("timer-sound");
const timerRange = document.getElementById("timer-range");
const timerTargetLabel = document.getElementById("timer-target-label");

// Exercise management
const exerciseForm = document.getElementById("exercise-form");
const exerciseNameInput = document.getElementById("exercise-name");
const exerciseSetsInput = document.getElementById("exercise-sets");
const exerciseRepsInput = document.getElementById("exercise-reps");
const exerciseRpeInput = document.getElementById("exercise-rpe");
const clearExercisesBtn = document.getElementById("clear-exercises");
const exerciseListEl = document.getElementById("exercise-list");

// Templates (buổi tập)
const templateForm = document.getElementById("template-form");
const templateNameInput = document.getElementById("template-name");
const templateExerciseListEl = document.getElementById("template-exercise-list");
const templateAddExerciseBtn = document.getElementById("template-add-exercise");
const templateListEl = document.getElementById("template-list");
const templateClearAllBtn = document.getElementById("template-clear-all");
const templateResetBtn = document.getElementById("template-reset-btn");
const currentTemplateSelect = document.getElementById("current-template-select");
const applyTemplateBtn = document.getElementById("apply-template-btn");

// Session summary / history
const currentSessionNameInput = document.getElementById("current-session-name");
const currentSessionVolumeEl = document.getElementById("current-session-volume");
const saveSessionBtn = document.getElementById("save-session-btn");
const volumeFilterSelect = document.getElementById("volume-filter");
const volumeChartCanvas = document.getElementById("volume-chart");
const volumeSessionListEl = document.getElementById("volume-session-list");
const refreshChartBtn = document.getElementById("refresh-chart-btn");

/* STATE */
let exercises = [];
let templates = [];
let sessionHistory = [];
let editingTemplateId = null;

// Session timer state
// Range min/max in minutes
const TIMER_MIN_MINUTES = 5;
const TIMER_MAX_MINUTES = 180;

let sessionTotalSeconds = 60 * 60; // default 60'
let sessionRemainingSeconds = sessionTotalSeconds;
let sessionTimerId = null;
let sessionRunning = false;

/* SESSION TIMER LOGIC */
function minutesToSeconds(minutes) {
  return Math.max(TIMER_MIN_MINUTES, Math.min(TIMER_MAX_MINUTES, minutes)) * 60;
}

function updateTargetLabelFromRange() {
  const minutes = Number(timerRange.value) || 60;
  timerTargetLabel.textContent = `${minutes} phút`;
}

function applyRangeToTimer() {
  // Only allow change target time when timer is NOT running
  if (sessionRunning) return;
  const minutes = Number(timerRange.value) || 60;
  sessionTotalSeconds = minutesToSeconds(minutes);
  sessionRemainingSeconds = sessionTotalSeconds;
  updateSessionTimerDisplay();
  updateTargetLabelFromRange();
  setSessionStatus("Chưa bắt đầu");
}

function updateSessionTimerDisplay() {
  timerTimeDisplay.textContent = formatTimeHMS(sessionRemainingSeconds);
  const progress = ((sessionTotalSeconds - sessionRemainingSeconds) / sessionTotalSeconds) * 100;
  timerProgress.style.width = `${Math.min(100, Math.max(0, progress))}%`;
}

function setSessionStatus(text) {
  timerStatusText.textContent = text;
}

function startSessionTimer() {
  if (sessionRunning) return;

  // Make sure totalSeconds matches current range
  const minutes = Number(timerRange.value) || 60;
  sessionTotalSeconds = minutesToSeconds(minutes);

  if (sessionRemainingSeconds > sessionTotalSeconds || sessionRemainingSeconds <= 0) {
    sessionRemainingSeconds = sessionTotalSeconds;
  }

  sessionRunning = true;
  setSessionStatus("Đang chạy...");
  sessionTimerId = setInterval(() => {
    sessionRemainingSeconds -= 1;
    if (sessionRemainingSeconds <= 0) {
      sessionRemainingSeconds = 0;
      updateSessionTimerDisplay();
      stopSessionTimer(false);
      setSessionStatus("Hết giờ!");
      try {
        timerSound.currentTime = 0;
        timerSound.play();
      } catch {}
      alert("Hết thời gian buổi tập!");
    } else {
      updateSessionTimerDisplay();
    }
  }, 1000);
}

function stopSessionTimer(setStatusPaused = true) {
  if (!sessionRunning) return;
  clearInterval(sessionTimerId);
  sessionTimerId = null;
  sessionRunning = false;
  if (setStatusPaused) setSessionStatus("Tạm dừng");
}

function resetSessionTimer() {
  stopSessionTimer(false);
  applyRangeToTimer();
}

/* EXERCISE MANAGEMENT
   - Mỗi bài có:
     - sets, reps (plan)
     - setWeights[]: weight thực tế từng set
     - setRepsDone[]: rep thực tế từng set
   - Volume = sum(weight[i] * repsDone[i]) (chỉ khi cả 2 số > 0)
*/
function calcExerciseVolume(ex) {
  if (!ex) return null;
  const weights = Array.isArray(ex.setWeights) ? ex.setWeights : [];
  const repsDone = Array.isArray(ex.setRepsDone) ? ex.setRepsDone : [];

  let total = 0;
  let hasValid = false;

  const maxLen = Math.max(weights.length, repsDone.length);
  if (maxLen === 0) return null;

  for (let i = 0; i < maxLen; i++) {
    const wRaw = weights[i];
    const rRaw = repsDone[i];

    if (
      wRaw === null ||
      wRaw === undefined ||
      wRaw === "" ||
      rRaw === null ||
      rRaw === undefined ||
      rRaw === ""
    ) {
      continue;
    }

    const w = Number(wRaw);
    const r = Number(rRaw);

    if (Number.isNaN(w) || Number.isNaN(r)) continue;
    if (w <= 0 || r <= 0) continue;

    hasValid = true;
    total += w * r;
  }

  if (!hasValid) return null;
  return total;
}

function formatVolume(volume) {
  if (volume === null || volume === undefined) return "-";
  return `${volume} kg`;
}

/* Tổng volume buổi hiện tại */
function calcCurrentSessionVolume() {
  let sum = 0;
  let hasAny = false;
  exercises.forEach((ex) => {
    const v = calcExerciseVolume(ex);
    if (v != null) {
      hasAny = true;
      sum += v;
    }
  });
  if (!hasAny) return 0;
  return sum;
}

function updateSessionVolumeDisplay() {
  if (!currentSessionVolumeEl) return;
  const total = calcCurrentSessionVolume();
  currentSessionVolumeEl.textContent = `${total} kg`;
}

function renderExercises() {
  exerciseListEl.innerHTML = "";

  exercises.forEach((ex, index) => {
    const li = document.createElement("li");
    li.className = "exercise-item";
    li.draggable = true;
    li.dataset.index = index;

    const nameEl = document.createElement("div");
    nameEl.className = "exercise-name";
    nameEl.textContent = ex.name;

    const setsRepsEl = document.createElement("div");
    setsRepsEl.className = "exercise-meta";
    // CHỈ hiển thị số set
    setsRepsEl.textContent = `${ex.sets} set`;

    const rpeEl = document.createElement("div");
    rpeEl.className = "exercise-meta";
    rpeEl.textContent =
      ex.rpe === undefined || ex.rpe === null || ex.rpe === ""
        ? "-"
        : `RPE ${ex.rpe}`;

    const setDetailsEl = document.createElement("div");
    setDetailsEl.className = "exercise-set-details";

    const volumeEl = document.createElement("div");
    volumeEl.className = "exercise-meta";

    // chuẩn hóa mảng weight & repsDone theo số set
    const sets = ex.sets || 1;

    let setWeights = Array.isArray(ex.setWeights)
      ? [...ex.setWeights]
      : Array(sets).fill("");
    let setRepsDone = Array.isArray(ex.setRepsDone)
      ? [...ex.setRepsDone]
      : Array(sets).fill("");

    if (setWeights.length < sets) {
      while (setWeights.length < sets) setWeights.push("");
    } else if (setWeights.length > sets) {
      setWeights.length = sets;
    }

    if (setRepsDone.length < sets) {
      while (setRepsDone.length < sets) setRepsDone.push("");
    } else if (setRepsDone.length > sets) {
      setRepsDone.length = sets;
    }

    // đảm bảo lưu lại vào state
    exercises[index].setWeights = setWeights;
    exercises[index].setRepsDone = setRepsDone;

    function updateVolumeForIndex() {
      const v = calcExerciseVolume(exercises[index]);
      volumeEl.textContent = formatVolume(v);
      updateSessionVolumeDisplay();
    }

    for (let idx = 0; idx < sets; idx++) {
      const group = document.createElement("div");
      group.className = "set-input-group";

      const weightInput = document.createElement("input");
      weightInput.type = "text";
      weightInput.className = "set-weight-input";
      weightInput.placeholder = `S${idx + 1} kg`;
      weightInput.value = setWeights[idx] ?? "";
      weightInput.addEventListener("change", () => {
        if (!Array.isArray(exercises[index].setWeights)) {
          exercises[index].setWeights = Array(sets).fill("");
        }
        exercises[index].setWeights[idx] = weightInput.value.trim();
        saveJSON(STORAGE_KEYS.EXERCISES, exercises);
        updateVolumeForIndex();
      });

      const repsInput = document.createElement("input");
      repsInput.type = "text";
      repsInput.className = "set-reps-input";
      repsInput.placeholder = `S${idx + 1} rep`;
      repsInput.value = setRepsDone[idx] ?? "";
      repsInput.addEventListener("change", () => {
        if (!Array.isArray(exercises[index].setRepsDone)) {
          exercises[index].setRepsDone = Array(sets).fill("");
        }
        exercises[index].setRepsDone[idx] = repsInput.value.trim();
        saveJSON(STORAGE_KEYS.EXERCISES, exercises);
        updateVolumeForIndex();
      });

      group.appendChild(weightInput);
      group.appendChild(repsInput);
      setDetailsEl.appendChild(group);
    }

    // initial volume
    updateVolumeForIndex();

    const actionsEl = document.createElement("div");
    actionsEl.className = "exercise-actions";

    const editBtn = document.createElement("button");
    editBtn.className = "btn small subtle";
    editBtn.textContent = "Sửa";
    editBtn.addEventListener("click", () => editExercise(index));

    const deleteBtn = document.createElement("button");
    deleteBtn.className = "btn small danger";
    deleteBtn.textContent = "Xóa";
    deleteBtn.addEventListener("click", () => deleteExercise(index));

    actionsEl.appendChild(editBtn);
    actionsEl.appendChild(deleteBtn);

    li.appendChild(nameEl);
    li.appendChild(setsRepsEl);
    li.appendChild(rpeEl);
    li.appendChild(setDetailsEl);
    li.appendChild(volumeEl);
    li.appendChild(actionsEl);

    // Drag & Drop events
    li.addEventListener("dragstart", handleDragStart);
    li.addEventListener("dragover", handleDragOver);
    li.addEventListener("drop", handleDrop);
    li.addEventListener("dragend", handleDragEnd);

    exerciseListEl.appendChild(li);
  });

  saveJSON(STORAGE_KEYS.EXERCISES, exercises);
  updateSessionVolumeDisplay();
}

function clampRpeOrNull(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const num = Number(raw);
  if (Number.isNaN(num)) return null;
  let rpe = Math.round(num);
  if (rpe < 1) rpe = 1;
  if (rpe > 10) rpe = 10;
  return rpe;
}

function addExercise(ex) {
  const sets = Number(ex.sets) || 0;
  const safeSets = sets > 0 ? sets : 1;
  const setWeights = Array(safeSets).fill("");
  const setRepsDone = Array(safeSets).fill("");
  exercises.push({ ...ex, sets: safeSets, setWeights, setRepsDone });
  renderExercises();
}

function editExercise(index) {
  const ex = exercises[index];
  const newName = prompt("Tên bài tập:", ex.name);
  if (!newName) return;
  const newSetsRaw = prompt("Số set:", ex.sets);
  const newRepsRaw = prompt("Số rep (plan):", ex.reps);

  const currentRpeDisplay =
    ex.rpe === undefined || ex.rpe === null || ex.rpe === ""
      ? ""
      : ex.rpe;
  const newRpeRaw = prompt("RPE (1–10, có thể để trống):", currentRpeDisplay);

  let finalSets = Number(newSetsRaw);
  if (Number.isNaN(finalSets) || finalSets <= 0) finalSets = ex.sets;

  const finalReps =
    Number.isNaN(Number(newRepsRaw)) || Number(newRepsRaw) <= 0
      ? ex.reps
      : Number(newRepsRaw);
  const finalRpe = clampRpeOrNull(newRpeRaw);

  // sync setWeights & setRepsDone với sets
  let newSetWeights = Array.isArray(ex.setWeights) ? [...ex.setWeights] : [];
  let newSetRepsDone = Array.isArray(ex.setRepsDone) ? [...ex.setRepsDone] : [];

  if (newSetWeights.length < finalSets) {
    while (newSetWeights.length < finalSets) newSetWeights.push("");
  } else if (newSetWeights.length > finalSets) {
    newSetWeights.length = finalSets;
  }

  if (newSetRepsDone.length < finalSets) {
    while (newSetRepsDone.length < finalSets) newSetRepsDone.push("");
  } else if (newSetRepsDone.length > finalSets) {
    newSetRepsDone.length = finalSets;
  }

  exercises[index] = {
    ...ex,
    name: newName.trim() || ex.name,
    sets: finalSets,
    reps: finalReps,
    rpe: finalRpe,
    setWeights: newSetWeights,
    setRepsDone: newSetRepsDone
  };
  renderExercises();
}

function deleteExercise(index) {
  if (!confirm("Xóa bài tập này?")) return;
  exercises.splice(index, 1);
  renderExercises();
}

function clearExercises() {
  if (!confirm("Xóa tất cả bài tập trong buổi hiện tại?")) return;
  exercises = [];
  renderExercises();
}

/* DRAG & DROP REORDER */
let dragSrcIndex = null;

function handleDragStart(e) {
  dragSrcIndex = Number(this.dataset.index);
  this.classList.add("dragging");
  e.dataTransfer.effectAllowed = "move";
}

function handleDragOver(e) {
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
}

function handleDrop(e) {
  e.preventDefault();
  const targetIndex = Number(this.dataset.index);
  if (dragSrcIndex === null || dragSrcIndex === targetIndex) return;

  const moved = exercises.splice(dragSrcIndex, 1)[0];
  exercises.splice(targetIndex, 0, moved);
  dragSrcIndex = null;
  renderExercises();
}

function handleDragEnd() {
  this.classList.remove("dragging");
}

/* TEMPLATES (BUỔI TẬP) LOGIC */
function createEmptyTemplateExerciseRow(data = {}) {
  const row = document.createElement("div");
  row.className = "template-exercise-row";

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.placeholder = "Tên bài";
  nameInput.value = data.name || "";

  const setsInput = document.createElement("input");
  setsInput.type = "number";
  setsInput.min = "1";
  setsInput.placeholder = "Set";
  setsInput.value = data.sets != null ? data.sets : "";

  const repsInput = document.createElement("input");
  repsInput.type = "number";
  repsInput.min = "1";
  repsInput.placeholder = "Rep";
  repsInput.value = data.reps != null ? data.reps : "";

  const rpeInput = document.createElement("input");
  rpeInput.type = "number";
  rpeInput.min = "1";
  rpeInput.max = "10";
  rpeInput.placeholder = "RPE (1–10)";
  // hỗ trợ migrate từ weight cũ sang rpe (nếu có)
  const baseRpe =
    data.rpe != null
      ? data.rpe
      : data.weight != null && data.weight !== ""
        ? clampRpeOrNull(data.weight)
        : "";
  rpeInput.value = baseRpe != null ? baseRpe : "";

  const actions = document.createElement("div");
  actions.className = "row-actions";

  const removeBtn = document.createElement("button");
  removeBtn.type = "button";
  removeBtn.className = "btn small danger";
  removeBtn.textContent = "Xóa";
  removeBtn.addEventListener("click", () => {
    templateExerciseListEl.removeChild(row);
  });

  actions.appendChild(removeBtn);

  row.appendChild(nameInput);
  row.appendChild(setsInput);
  row.appendChild(repsInput);
  row.appendChild(rpeInput);
  row.appendChild(actions);

  return row;
}

function addTemplateExerciseRow(data) {
  const row = createEmptyTemplateExerciseRow(data);
  templateExerciseListEl.appendChild(row);
}

function collectTemplateFromForm() {
  const name = templateNameInput.value.trim();
  if (!name) {
    alert("Vui lòng nhập tên buổi tập.");
    return null;
  }

  const rows = Array.from(templateExerciseListEl.querySelectorAll(".template-exercise-row"));
  const exs = [];
  for (const row of rows) {
    const [nameInput, setsInput, repsInput, rpeInput] = row.querySelectorAll("input");
    const exName = nameInput.value.trim();
    if (!exName) continue;
    const sets = Number(setsInput.value) || 0;
    const reps = Number(repsInput.value) || 0;
    const rpe = clampRpeOrNull(rpeInput.value);
    exs.push({ name: exName, sets, reps, rpe });
  }

  if (exs.length === 0) {
    if (!confirm("Buổi tập chưa có bài nào. Vẫn lưu chứ?")) {
      return null;
    }
  }

  return {
    id: editingTemplateId || `tpl_${Date.now()}`,
    name,
    exercises: exs
  };
}

function renderTemplates() {
  templateListEl.innerHTML = "";
  currentTemplateSelect.innerHTML = '<option value="">-- Chọn buổi tập (template) --</option>';

  if (templates.length === 0) {
    const li = document.createElement("li");
    li.className = "template-item";
    li.textContent = "Chưa có buổi tập nào. Hãy tạo ở khung bên trái.";
    templateListEl.appendChild(li);
    updateVolumeFilterOptions();
    return;
  }

  templates.forEach((tpl) => {
    const li = document.createElement("li");
    li.className = "template-item";

    const header = document.createElement("div");
    header.className = "template-item-header";

    const nameSpan = document.createElement("span");
    nameSpan.className = "template-item-name";
    nameSpan.textContent = tpl.name;

    const actions = document.createElement("div");
    actions.className = "template-item-actions";

    const useBtn = document.createElement("button");
    useBtn.className = "btn small primary";
    useBtn.textContent = "Áp dụng";
    useBtn.addEventListener("click", () => applyTemplateToExercises(tpl.id));

    const editBtn = document.createElement("button");
    editBtn.className = "btn small subtle";
    editBtn.textContent = "Sửa";
    editBtn.addEventListener("click", () => loadTemplateToEditor(tpl.id));

    const delBtn = document.createElement("button");
    delBtn.className = "btn small danger";
    delBtn.textContent = "Xóa";
    delBtn.addEventListener("click", () => deleteTemplate(tpl.id));

    actions.appendChild(useBtn);
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);

    header.appendChild(nameSpan);
    header.appendChild(actions);

    const meta = document.createElement("div");
    meta.className = "template-item-meta";
    meta.textContent = `${tpl.exercises.length} bài tập`;

    li.appendChild(header);
    li.appendChild(meta);
    templateListEl.appendChild(li);

    const option = document.createElement("option");
    option.value = tpl.id;
    option.textContent = tpl.name;
    currentTemplateSelect.appendChild(option);
  });

  saveJSON(STORAGE_KEYS.TEMPLATES, templates);
  updateVolumeFilterOptions();
}

function resetTemplateForm() {
  editingTemplateId = null;
  templateNameInput.value = "";
  templateExerciseListEl.innerHTML = "";
  addTemplateExerciseRow();
  const saveBtn = document.getElementById("template-save-btn");
  if (saveBtn) saveBtn.textContent = "Lưu buổi tập";
}

function saveTemplate(e) {
  e.preventDefault();
  const tpl = collectTemplateFromForm();
  if (!tpl) return;

  const existingIndex = templates.findIndex((t) => t.id === tpl.id);
  if (existingIndex >= 0) {
    templates[existingIndex] = tpl;
  } else {
    templates.push(tpl);
  }

  editingTemplateId = null;
  saveJSON(STORAGE_KEYS.TEMPLATES, templates);
  renderTemplates();
  resetTemplateForm();
}

function loadTemplateToEditor(id) {
  const tpl = templates.find((t) => t.id === id);
  if (!tpl) return;
  editingTemplateId = tpl.id;
  templateNameInput.value = tpl.name;
  templateExerciseListEl.innerHTML = "";
  if (tpl.exercises.length === 0) {
    addTemplateExerciseRow();
  } else {
    tpl.exercises.forEach((ex) => addTemplateExerciseRow(ex));
  }
  const saveBtn = document.getElementById("template-save-btn");
  if (saveBtn) saveBtn.textContent = "Cập nhật buổi tập";
}

function deleteTemplate(id) {
  if (!confirm("Xóa buổi tập này?")) return;
  templates = templates.filter((t) => t.id !== id);
  saveJSON(STORAGE_KEYS.TEMPLATES, templates);
  renderTemplates();

  if (editingTemplateId === id) {
    resetTemplateForm();
  }
}

function clearAllTemplates() {
  if (!confirm("Xóa toàn bộ buổi tập đã lưu?")) return;
  templates = [];
  saveJSON(STORAGE_KEYS.TEMPLATES, templates);
  renderTemplates();
  resetTemplateForm();
}

/* Áp dụng template vào buổi hiện tại */
function applyTemplateToExercises(id) {
  const tpl = templates.find((t) => t.id === id);
  if (!tpl) return;
  if (
    exercises.length > 0 &&
    !confirm("Buổi hiện tại đã có bài tập. Ghi đè bằng buổi này?")
  ) {
    return;
  }
  exercises = tpl.exercises.map((ex) => {
    const sets = ex.sets && ex.sets > 0 ? ex.sets : 1;
    return {
      ...ex,
      setWeights: Array(sets).fill(""),
      setRepsDone: Array(sets).fill("")
    };
  });
  renderExercises();
  // gợi ý tên buổi hiện tại theo template
  if (currentSessionNameInput && tpl.name) {
    currentSessionNameInput.value = tpl.name;
  }
  alert(`Đã áp dụng buổi tập: ${tpl.name}`);
}

/* SESSION HISTORY (VOLUME) */
// Lưu 1 session
function saveCurrentSession() {
  if (exercises.length === 0) {
    if (!confirm("Buổi hiện tại chưa có bài tập. Vẫn lưu session (volume = 0)?")) {
      return;
    }
  }

  const totalVolume = calcCurrentSessionVolume();
  if (totalVolume === 0) {
    if (
      !confirm(
        "Tổng volume của buổi hiện tại đang là 0 kg (chưa nhập weight/rep?). Vẫn lưu chứ?"
      )
    ) {
      return;
    }
  }

  const now = new Date();
  const dateStr = formatDateYMD(now);

  const selectedTemplateId = currentTemplateSelect.value || null;
  let templateName = null;
  if (selectedTemplateId) {
    const tpl = templates.find((t) => t.id === selectedTemplateId);
    if (tpl) templateName = tpl.name;
  }

  const userSessionName = currentSessionNameInput
    ? currentSessionNameInput.value.trim()
    : "";
  const finalSessionName = userSessionName || templateName || "Buổi không tên";

  const record = {
    id: `session_${Date.now()}`,
    date: dateStr,
    totalVolume,
    templateId: selectedTemplateId,
    templateName: templateName || null,
    sessionName: finalSessionName
  };

  sessionHistory.push(record);
  saveJSON(STORAGE_KEYS.SESSIONS, sessionHistory);

  alert(`Đã lưu buổi tập: ${finalSessionName} (${totalVolume} kg)`);

  // Sau khi lưu có thể reset bài nếu muốn (hiện để user tự quyết).
  updateVolumeFilterOptions();
  const currentFilter = volumeFilterSelect ? volumeFilterSelect.value : "__all__";
  renderSessionChart(currentFilter === "__all__" ? null : currentFilter);
}

// Cập nhật option filter (tên buổi) từ templates + history
function updateVolumeFilterOptions() {
  if (!volumeFilterSelect) return;

  const previousValue = volumeFilterSelect.value;

  const namesSet = new Set();

  // từ templates
  templates.forEach((t) => {
    if (t && t.name) namesSet.add(t.name);
  });

  // từ history (sessionName)
  sessionHistory.forEach((s) => {
    if (s && s.sessionName) namesSet.add(s.sessionName);
  });

  const names = Array.from(namesSet).sort((a, b) => a.localeCompare(b, "vi"));

  volumeFilterSelect.innerHTML = "";
  const optAll = document.createElement("option");
  optAll.value = "__all__";
  optAll.textContent = "Tất cả buổi";
  volumeFilterSelect.appendChild(optAll);

  names.forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    volumeFilterSelect.appendChild(opt);
  });

  // giữ lại lựa chọn cũ nếu còn tồn tại
  if (previousValue && previousValue !== "__all__" && namesSet.has(previousValue)) {
    volumeFilterSelect.value = previousValue;
  } else {
    volumeFilterSelect.value = "__all__";
  }
}

/* Vẽ chart + list volume */
function renderSessionChart(filterSessionName = null) {
  if (!volumeChartCanvas || !volumeSessionListEl) return;
  const ctx = volumeChartCanvas.getContext("2d");
  const width = volumeChartCanvas.width;
  const height = volumeChartCanvas.height;

  // clear canvas
  ctx.clearRect(0, 0, width, height);

  // lọc theo tên buổi (sessionName) nếu có filter
  let filtered = sessionHistory;
  if (filterSessionName && filterSessionName !== "__all__") {
    filtered = sessionHistory.filter((s) => s.sessionName === filterSessionName);
  }

  // vẽ list chi tiết (theo từng session)
  volumeSessionListEl.innerHTML = "";
  const sortedSessions = [...filtered].sort((a, b) => {
    if (a.date === b.date) {
      return (a.id || "").localeCompare(b.id || "");
    }
    return a.date.localeCompare(b.date);
  });
  sortedSessions.forEach((s) => {
    const li = document.createElement("li");
    li.className = "volume-session-item";
    const nameToShow = s.sessionName || s.templateName || "Buổi không tên";
    li.innerHTML = `
      <span>${s.date}</span>
      <span>${nameToShow}</span>
      <span>${s.totalVolume} kg</span>
    `;
    volumeSessionListEl.appendChild(li);
  });

  if (filtered.length === 0) {
    ctx.fillStyle = "#4b5563";
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Chưa có dữ liệu volume để hiển thị", width / 2, height / 2);
    return;
  }

  // group theo ngày -> sum volume
  const byDate = {};
  filtered.forEach((s) => {
    if (!s.date) return;
    if (!byDate[s.date]) byDate[s.date] = 0;
    byDate[s.date] += s.totalVolume || 0;
  });

  const dates = Object.keys(byDate).sort();
  const volumes = dates.map((d) => byDate[d]);
  const maxVolume = Math.max(...volumes, 1);

  const paddingLeft = 40;
  const paddingRight = 10;
  const paddingBottom = 26;
  const paddingTop = 14;

  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  // trục
  ctx.strokeStyle = "rgba(148,163,184,0.6)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(paddingLeft, paddingTop);
  ctx.lineTo(paddingLeft, paddingTop + chartHeight);
  ctx.lineTo(paddingLeft + chartWidth, paddingTop + chartHeight);
  ctx.stroke();

  const barCount = dates.length;
  const barSpacing = 12;
  const totalSpacing = barSpacing * (barCount + 1);
  let barWidth = 20;
  if (barCount > 0) {
    barWidth = Math.max(8, (chartWidth - totalSpacing) / barCount);
  }

  // bars
  dates.forEach((date, index) => {
    const vol = byDate[date];
    const ratio = vol / maxVolume;
    const barHeight = ratio * chartHeight;

    const x =
      paddingLeft +
      barSpacing +
      index * (barWidth + barSpacing);
    const y = paddingTop + chartHeight - barHeight;

    const gradient = ctx.createLinearGradient(0, y, 0, y + barHeight);
    gradient.addColorStop(0, "#22c55e");
    gradient.addColorStop(1, "#16a34a");

    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, barWidth, barHeight);

    // viền
    ctx.strokeStyle = "rgba(34,197,94,0.8)";
    ctx.strokeRect(x, y, barWidth, barHeight);

    // volume label nhỏ
    ctx.fillStyle = "#9ca3af";
    ctx.font = "10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(vol), x + barWidth / 2, y - 4);

    // date label (ngày-tháng)
    const [yyyy, mm, dd] = date.split("-");
    const label = `${dd}/${mm}`;
    ctx.fillStyle = "#6b7280";
    ctx.font = "10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, x + barWidth / 2, paddingTop + chartHeight + 12);
  });

  // max indicator
  ctx.fillStyle = "#9ca3af";
  ctx.font = "10px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.fillText(`Max: ${maxVolume} kg`, paddingLeft + 4, paddingTop + 10);
}

/* EVENT LISTENERS */
// Session timer
timerStartBtn.addEventListener("click", startSessionTimer);
timerPauseBtn.addEventListener("click", () => stopSessionTimer(true));
timerResetBtn.addEventListener("click", resetSessionTimer);

// Range change to set total time (only when not running)
["input", "change"].forEach((eventName) => {
  timerRange.addEventListener(eventName, () => {
    if (!sessionRunning) {
      applyRangeToTimer();
    } else {
      // đang chạy thì chỉ update label để user thấy target
      updateTargetLabelFromRange();
    }
  });
});

// Exercise form
exerciseForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = exerciseNameInput.value.trim();
  if (!name) {
    alert("Vui lòng nhập tên bài tập.");
    return;
  }
  const sets = Number(exerciseSetsInput.value) || 0;
  const reps = Number(exerciseRepsInput.value) || 0;
  const rpe = clampRpeOrNull(exerciseRpeInput.value);

  addExercise({ name, sets, reps, rpe });
  exerciseForm.reset();
  exerciseSetsInput.value = 3;
  exerciseRepsInput.value = 10;
  exerciseRpeInput.value = "";
});

clearExercisesBtn.addEventListener("click", clearExercises);

// Template events
templateAddExerciseBtn.addEventListener("click", () => addTemplateExerciseRow());
templateForm.addEventListener("submit", saveTemplate);
templateClearAllBtn.addEventListener("click", clearAllTemplates);
templateResetBtn.addEventListener("click", resetTemplateForm);
applyTemplateBtn.addEventListener("click", () => {
  const id = currentTemplateSelect.value;
  if (!id) {
    alert("Hãy chọn một buổi tập để áp dụng.");
    return;
  }
  applyTemplateToExercises(id);
});

// Save session button
if (saveSessionBtn) {
  saveSessionBtn.addEventListener("click", saveCurrentSession);
}

// Volume filter change
if (volumeFilterSelect) {
  volumeFilterSelect.addEventListener("change", () => {
    const val = volumeFilterSelect.value;
    if (val === "__all__") {
      renderSessionChart(null);
    } else {
      renderSessionChart(val);
    }
  });
}

// Refresh chart button = xoá hết dữ liệu session đã lưu
if (refreshChartBtn) {
  refreshChartBtn.addEventListener("click", () => {
    if (
      !confirm(
        "Xóa toàn bộ dữ liệu volume đã lưu (tất cả buổi trong biểu đồ)? Hành động này không thể hoàn tác."
      )
    ) {
      return;
    }
    sessionHistory = [];
    saveJSON(STORAGE_KEYS.SESSIONS, sessionHistory);
    updateVolumeFilterOptions();
    renderSessionChart(null);
    alert("Đã xóa toàn bộ dữ liệu biểu đồ volume.");
  });
}

/* INITIAL LOAD + MIGRATION */
function migrateOldExerciseShape(list) {
  if (!Array.isArray(list)) return [];
  return list.map((ex) => {
    if (ex && typeof ex === "object") {
      // migrate weight -> rpe nếu có
      let cloned = { ...ex };
      if ("weight" in cloned) {
        const rpe = "rpe" in cloned ? cloned.rpe : clampRpeOrNull(cloned.weight);
        delete cloned.weight;
        cloned.rpe = rpe;
      }

      // migrate setWeights + setRepsDone
      const sets = Number(cloned.sets) || 0;
      const safeSets = sets > 0 ? sets : 1;

      // weight per set
      if (!Array.isArray(cloned.setWeights)) {
        cloned.setWeights = Array(safeSets).fill("");
      } else {
        const sw = [...cloned.setWeights];
        if (sw.length < safeSets) {
          while (sw.length < safeSets) sw.push("");
        } else if (sw.length > safeSets) {
          sw.length = safeSets;
        }
        cloned.setWeights = sw;
      }

      // repsDone per set (mới thêm)
      if (!Array.isArray(cloned.setRepsDone)) {
        // nếu chưa có, có thể default = planned reps hoặc ""
        const planned = Number(cloned.reps) || 0;
        if (planned > 0) {
          cloned.setRepsDone = Array(safeSets).fill(String(planned));
        } else {
          cloned.setRepsDone = Array(safeSets).fill("");
        }
      } else {
        const sr = [...cloned.setRepsDone];
        if (sr.length < safeSets) {
          while (sr.length < safeSets) sr.push("");
        } else if (sr.length > safeSets) {
          sr.length = safeSets;
        }
        cloned.setRepsDone = sr;
      }

      cloned.sets = safeSets;
      return cloned;
    }
    return ex;
  });
}

function migrateOldTemplateShape(list) {
  if (!Array.isArray(list)) return [];
  return list.map((tpl) => {
    if (!tpl || typeof tpl !== "object") return tpl;
    const newTpl = { ...tpl };
    if (Array.isArray(tpl.exercises)) {
      newTpl.exercises = tpl.exercises.map((ex) => {
        if (!ex || typeof ex !== "object") return ex;
        if ("rpe" in ex) {
          const cloned = { ...ex };
          delete cloned.weight;
          return cloned;
        }
        const rpe = clampRpeOrNull(ex.weight);
        const { weight, ...rest } = ex;
        return { ...rest, rpe };
      });
    }
    return newTpl;
  });
}

function migrateOldSessionShape(list) {
  if (!Array.isArray(list)) return [];
  return list.map((s) => {
    if (!s || typeof s !== "object") return s;
    // giữ nguyên, nhưng đảm bảo có sessionName fallback từ templateName
    if (!s.sessionName && s.templateName) {
      return { ...s, sessionName: s.templateName };
    }
    return s;
  });
}

function initFromStorage() {
  let storedExercises = loadJSON(STORAGE_KEYS.EXERCISES, []);
  let storedTemplates = loadJSON(STORAGE_KEYS.TEMPLATES, []);
  let storedSessions = loadJSON(STORAGE_KEYS.SESSIONS, []);

  // migrate cũ -> mới
  storedExercises = migrateOldExerciseShape(storedExercises);
  storedTemplates = migrateOldTemplateShape(storedTemplates);
  storedSessions = migrateOldSessionShape(storedSessions);

  exercises = storedExercises;
  templates = storedTemplates;
  sessionHistory = storedSessions;

  renderExercises();
  renderTemplates();
  updateVolumeFilterOptions();

  // Init timer from range slider
  updateTargetLabelFromRange();
  applyRangeToTimer();

  if (templates.length === 0) {
    templates = [
      {
        id: "tpl_sample_push",
        name: "Push Day Cơ Bản",
        exercises: [
          { name: "Bench Press", sets: 4, reps: 8, rpe: 7 },
          { name: "Incline Dumbbell Press", sets: 3, reps: 10, rpe: 8 },
          { name: "Shoulder Press", sets: 3, reps: 10, rpe: 7 }
        ]
      }
    ];
    saveJSON(STORAGE_KEYS.TEMPLATES, templates);
    renderTemplates();
  }

  resetTemplateForm();

  // lưu lại exercises & templates & sessions đã migrate (nếu có)
  saveJSON(STORAGE_KEYS.EXERCISES, exercises);
  saveJSON(STORAGE_KEYS.TEMPLATES, templates);
  saveJSON(STORAGE_KEYS.SESSIONS, sessionHistory);

  // render chart initial
  renderSessionChart(null);
}

document.addEventListener("DOMContentLoaded", initFromStorage);