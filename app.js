const STORAGE_KEY = 'smart_assignment_tracker_data';
const DEFAULT_STUDENTS = [];

const EXPAND_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" y1="3" x2="14" y2="10"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';
const COMPRESS_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>';

let state = loadState();
let activeAssignmentId = null;
let sortById = false;
let dbSortById = false;
let smartSortById = false;
let isFullScreen = false;
let selectedMatchStudent = null;
let smartSelectedMatchStudent = null;
let smartStagingEntries = [];
let pickingForRowUid = null;
let editingStudentOriginalId = null;
let modalAliasDraftList = [];
let ignorePopCount = 0;

function normalizeStudentRecord(s) {
  return {
    id: String(s.id || '').trim().toUpperCase(),
    name: String(s.name || '').trim(),
    batch: classifyBatch(s.id, s.batch),
    aliases: Array.isArray(s.aliases)
      ? Array.from(new Set(s.aliases.map((a) => String(a || '').trim()).filter(Boolean)))
      : []
  };
}

function loadState() {
  try {
    const primaryRaw = localStorage.getItem(STORAGE_KEY);
    if (primaryRaw) {
      const parsed = JSON.parse(primaryRaw);
      if (parsed && (Array.isArray(parsed.students) || Array.isArray(parsed.assignments))) {
        return {
          students: Array.isArray(parsed.students) ? parsed.students.map(normalizeStudentRecord) : [],
          assignments: Array.isArray(parsed.assignments) ? parsed.assignments : []
        };
      }
    }

    const legacyTrackerKeys = ['smart_assignment_tracker_v1', 'smartAssignmentTrackerData'];
    for (const key of legacyTrackerKeys) {
      const val = localStorage.getItem(key);
      if (!val || !val.trim().startsWith('{')) continue;
      try {
        const candidate = JSON.parse(val);
        if (candidate && (Array.isArray(candidate.assignments) || Array.isArray(candidate.students))) {
          const migrated = {
            students: Array.isArray(candidate.students) ? candidate.students.map(normalizeStudentRecord) : [],
            assignments: Array.isArray(candidate.assignments) ? candidate.assignments : []
          };
          localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          return migrated;
        }
      } catch (innerErr) {}
    }
  } catch (e) {}

  return {
    students: structuredClone(DEFAULT_STUDENTS),
    assignments: []
  };
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    showToast('Storage full! Export a JSON backup.');
  }
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function classifyBatch(studentId, explicitBatch = '') {
  const cleanBatch = (explicitBatch || '').trim();
  if (cleanBatch) return cleanBatch;
  const cleanId = (studentId || '').trim().toUpperCase();
  return cleanId.startsWith('N243') ? 'ELL-48' : 'Others';
}

/* ===== CUSTOM SORT: N2430** SMALLEST -> LARGEST FIRST, ALL NON-N2430** AT BOTTOM ===== */
function isPrimaryBatchId(studentId) {
  return /^N2430\d*$/i.test((studentId || '').trim());
}

function compareStudentIds(idA, idB) {
  const a = (idA || '').trim().toUpperCase();
  const b = (idB || '').trim().toUpperCase();
  const aIsPrimary = isPrimaryBatchId(a);
  const bIsPrimary = isPrimaryBatchId(b);

  if (aIsPrimary && !bIsPrimary) return -1;
  if (!aIsPrimary && bIsPrimary) return 1;

  if (aIsPrimary && bIsPrimary) {
    return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  }

  if (a === 'MANUAL' && b !== 'MANUAL') return 1;
  if (b === 'MANUAL' && a !== 'MANUAL') return -1;
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

function formatDateNow() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function formatTimeNow() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add('hidden'), 2400);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ===== NORMALIZE GOOGLE MEET & ZOOM NOISE ===== */
function cleanParticipantText(raw) {
  let s = String(raw || '').trim();
  // Remove leading list bullets like "1.", "2)", "-"
  s = s.replace(/^\d+[\.\)\-]\s+/, '').trim();
  // Remove Google Meet & Zoom status badges like "(You)", "(Presentation)", "(Host)", "(Co-host)", "(Me)", "Your presentation"
  s = s.replace(/\((you|presentation|presenting|host|me|co-host|guest)\)/gi, '').trim();
  s = s.replace(/\b(your presentation|presentation)\b$/i, '').trim();
  // Collapse multiple spaces
  return s.replace(/\s+/g, ' ').trim();
}

/* ===== INIT ===== */
document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  try {
    history.replaceState({ view: 'home' }, '');
  } catch (e) {}

  bindTabs();
  bindAssignmentEvents();
  bindSmartEntryEvents();
  bindStudentDatabaseEvents();
  bindBackupEvents();
  bindHistoryBackHandler();
  renderAll();
});

function renderAll() {
  document.getElementById('assignmentsBadge').textContent = state.assignments.length;
  document.getElementById('studentsBadge').textContent = state.students.length;
  renderAssignmentsList();
  renderStudentTable();
}

/* ===== TABS ===== */
function switchTab(target) {
  document.querySelectorAll('.main-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === target));
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));

  const fab = document.getElementById('newAssignmentFab');
  if (fab) {
    fab.classList.toggle('hidden', target !== 'assignments');
  }
}

function bindTabs() {
  document.querySelectorAll('.main-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchTab(tab.dataset.tab));
  });
}

/* ===== BACK GESTURE / HARDWARE BACK BUTTON SUPPORT ===== */
function pushModalHistory(modalName) {
  try {
    if (!history.state || history.state.modal !== modalName) {
      history.pushState({ view: 'modal', modal: modalName }, '');
    }
  } catch (e) {}
}

function popModalHistoryIfActive(modalName) {
  try {
    if (history.state && history.state.modal === modalName) {
      ignorePopCount += 1;
      history.back();
    }
  } catch (e) {}
}

function bindHistoryBackHandler() {
  window.addEventListener('popstate', () => {
    if (ignorePopCount > 0) {
      ignorePopCount -= 1;
      return;
    }

    if (isFullScreen) {
      setFullScreenMode(false);
      pushModalHistory('entryModal');
      return;
    }

    const dropdown = document.getElementById('matchDropdown');
    if (dropdown && !dropdown.classList.contains('hidden')) {
      dropdown.classList.add('hidden');
      pushModalHistory('entryModal');
      return;
    }

    const pickModal = document.getElementById('pickStudentModal');
    if (pickModal && !pickModal.classList.contains('hidden')) {
      pickModal.classList.add('hidden');
      return;
    }

    const entryModal = document.getElementById('entryModal');
    if (entryModal && !entryModal.classList.contains('hidden')) {
      closeEntryModal(true);
      return;
    }

    const studentModal = document.getElementById('studentModal');
    if (studentModal && !studentModal.classList.contains('hidden')) {
      studentModal.classList.add('hidden');
      return;
    }

    const backupModal = document.getElementById('backupModal');
    if (backupModal && !backupModal.classList.contains('hidden')) {
      backupModal.classList.add('hidden');
      return;
    }
  });
}

/* ===== FULL-SCREEN LONG SCREENSHOT TOGGLE ===== */
function setFullScreenMode(enabled) {
  isFullScreen = enabled;
  const modal = document.getElementById('entryModal');
  const btn = document.getElementById('toggleFullScreenBtn');

  modal.classList.toggle('fullscreen-mode', enabled);
  document.body.classList.toggle('fullscreen-ss-active', enabled);
  btn.classList.toggle('active', enabled);
  btn.innerHTML = enabled ? COMPRESS_SVG : EXPAND_SVG;
  btn.title = enabled ? 'Exit Full-Screen View' : 'Full-Screen View (Long Screenshot Mode)';

  if (enabled) {
    document.getElementById('matchDropdown').classList.add('hidden');
    window.scrollTo({ top: 0, behavior: 'instant' });
    showToast('Full-screen mode: ready for scrolling screenshot');
  }
}

/* ===== SHARED MATCHING ENGINE (ID + OFFICIAL NAME + ALIASES) ===== */
function findMatchingStudents(rawQuery) {
  const q = cleanParticipantText(rawQuery).toLowerCase();
  if (!q) return [];
  return state.students.filter((s) => {
    if (s.id.toLowerCase().includes(q)) return true;
    if (s.name.toLowerCase().includes(q)) return true;
    if (Array.isArray(s.aliases) && s.aliases.some((al) => al.toLowerCase().includes(q))) return true;
    return false;
  });
}

function findExactStudentMatch(rawQuery) {
  const q = cleanParticipantText(rawQuery).toLowerCase();
  if (!q) return null;
  return state.students.find((s) => {
    if (s.id.toLowerCase() === q) return true;
    if (s.name.toLowerCase() === q) return true;
    if (Array.isArray(s.aliases) && s.aliases.some((al) => al.toLowerCase() === q)) return true;
    return false;
  }) || null;
}

function getMatchedAliasLabel(student, rawQuery) {
  const q = cleanParticipantText(rawQuery).toLowerCase();
  if (!q || !Array.isArray(student.aliases)) return null;
  if (student.id.toLowerCase() === q || student.name.toLowerCase() === q) return null;
  const exactAlias = student.aliases.find((al) => al.toLowerCase() === q);
  if (exactAlias) return exactAlias;
  const partialAlias = student.aliases.find((al) => al.toLowerCase().includes(q));
  return partialAlias || null;
}

function resolveSingleEntry(rawInput, preselectedStudent = null) {
  const raw = cleanParticipantText(rawInput);
  let stu = preselectedStudent;

  if (!stu && raw) {
    const exact = findExactStudentMatch(raw);
    if (exact) {
      stu = exact;
    } else {
      const partialMatches = findMatchingStudents(raw);
      if (partialMatches.length === 1) {
        stu = partialMatches[0];
      }
    }
  }

  if (stu) {
    return {
      studentId: stu.id.toUpperCase(),
      name: stu.name,
      batch: classifyBatch(stu.id, stu.batch),
      matched: true
    };
  }

  const looksLikeId = /^[A-Za-z0-9-]{4,12}$/.test(raw) && /\d/.test(raw);
  if (looksLikeId) {
    const cleanId = raw.toUpperCase();
    return {
      studentId: cleanId,
      name: 'Unlisted Student',
      batch: classifyBatch(cleanId),
      matched: false
    };
  }

  return {
    studentId: 'MANUAL',
    name: raw,
    batch: 'Others',
    matched: false
  };
}

function updateLiveMatchUI(rawQuery, dropdownId, pillId, onPickCallback) {
  const q = cleanParticipantText(rawQuery);
  const dropdown = document.getElementById(dropdownId);
  const pill = document.getElementById(pillId);

  if (!q) {
    dropdown.classList.add('hidden');
    resetMatchPreview(pillId);
    return;
  }

  const matches = findMatchingStudents(q);
  const exactMatch = findExactStudentMatch(q);

  if (exactMatch) {
    const viaAlias = getMatchedAliasLabel(exactMatch, q);
    const aliasNote = viaAlias ? ` via alias "${escapeHtml(viaAlias)}"` : '';
    pill.className = 'match-preview matched';
    pill.innerHTML = `✅ Matched${aliasNote}: <strong>${escapeHtml(exactMatch.name)}</strong> (${escapeHtml(exactMatch.id)} • ${escapeHtml(classifyBatch(exactMatch.id, exactMatch.batch))})`;
  } else if (matches.length === 1) {
    const viaAlias = getMatchedAliasLabel(matches[0], q);
    const aliasNote = viaAlias ? ` via alias "${escapeHtml(viaAlias)}"` : '';
    pill.className = 'match-preview matched';
    pill.innerHTML = `✅ Unique Match${aliasNote}: <strong>${escapeHtml(matches[0].name)}</strong> (${escapeHtml(matches[0].id)}) — press Add or Enter`;
  } else if (matches.length > 1) {
    pill.className = 'match-preview';
    pill.innerHTML = `⚠️ ${matches.length} matches found — tap one below, or press Add to log "${escapeHtml(q)}" as-is`;
  } else {
    pill.className = 'match-preview';
    const looksLikeId = /^[A-Za-z0-9-]{4,12}$/.test(q) && /\d/.test(q);
    pill.textContent = looksLikeId
      ? `No database match for ID "${q.toUpperCase()}". Tapping Add will log it as Unlisted.`
      : `No database match for "${q}". Tapping Add will log this custom name directly.`;
  }

  if (matches.length > 0) {
    dropdown.innerHTML = matches.slice(0, 8).map((s) => {
      const batch = classifyBatch(s.id, s.batch);
      const aliasesHtml = s.aliases && s.aliases.length
        ? `<span class="match-option-aliases">Aliases: ${escapeHtml(s.aliases.join(', '))}</span>`
        : '';
      return `
        <button type="button" class="match-option" data-stu-id="${escapeHtml(s.id)}">
          <div class="match-option-main">
            <span class="match-option-name">${escapeHtml(s.name)}</span>
            <span class="match-option-id">${escapeHtml(s.id)}</span>
            ${aliasesHtml}
          </div>
          <span class="batch-badge ${batch === 'Others' ? 'others' : ''}">${escapeHtml(batch)}</span>
        </button>
      `;
    }).join('');
    dropdown.classList.remove('hidden');

    dropdown.querySelectorAll('.match-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stu = state.students.find((x) => x.id === btn.dataset.stuId);
        if (stu) onPickCallback(stu);
      });
    });
  } else {
    dropdown.classList.add('hidden');
  }
}

/* ===== TAB 1: ASSIGNMENTS & MANUAL DATA ENTRY MODAL ===== */
function bindAssignmentEvents() {
  document.getElementById('assignmentSearch').addEventListener('input', renderAssignmentsList);

  document.getElementById('newAssignmentFab').addEventListener('click', () => {
    const newItem = {
      id: uid(),
      title: 'Untitled Assignment',
      createdAt: formatDateNow(),
      entries: []
    };
    state.assignments.unshift(newItem);
    saveState();
    renderAll();
    openEntryModal(newItem.id, true);
  });

  document.getElementById('entryNoteTitle').addEventListener('input', (e) => {
    const a = getActiveAssignment();
    if (!a) return;
    a.title = e.target.value;
    saveState();
    renderAssignmentsList();
  });

  document.getElementById('toggleFullScreenBtn').addEventListener('click', () => {
    setFullScreenMode(!isFullScreen);
  });

  document.getElementById('closeEntryModalBtn').addEventListener('click', () => closeEntryModal(false));
  document.getElementById('doneEntryModalBtn').addEventListener('click', () => closeEntryModal(false));
  document.getElementById('entryModalBackdrop').addEventListener('click', () => closeEntryModal(false));

  const entryInput = document.getElementById('entryInput');
  entryInput.addEventListener('input', () => {
    selectedMatchStudent = null;
    updateLiveMatchUI(entryInput.value, 'matchDropdown', 'matchPreviewPill', (stu) => {
      selectedMatchStudent = stu;
      handleAddSubmission();
    });
  });

  entryInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddSubmission();
    } else if (e.key === 'Escape') {
      document.getElementById('matchDropdown').classList.add('hidden');
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.autocomplete-wrap')) {
      document.getElementById('matchDropdown').classList.add('hidden');
      document.getElementById('smartMatchDropdown').classList.add('hidden');
    }
  });

  document.getElementById('addEntryBtn').addEventListener('click', handleAddSubmission);

  document.getElementById('toggleSortBtn').addEventListener('click', () => {
    sortById = !sortById;
    const btn = document.getElementById('toggleSortBtn');
    btn.textContent = sortById ? 'Sort: ID (N2430** ↑)' : 'Sort: Entry Order';
    btn.classList.toggle('active-sort', sortById);
    renderSubmissionTable();
  });

  document.getElementById('exportXlsxBtn').addEventListener('click', exportCurrentAssignmentXlsx);

  document.getElementById('deleteNoteBtn').addEventListener('click', () => {
    const a = getActiveAssignment();
    if (!a) return;
    if (!confirm(`Delete "${a.title || 'Untitled Assignment'}"?`)) return;
    state.assignments = state.assignments.filter((item) => item.id !== a.id);
    saveState();
    closeEntryModal(false);
    renderAll();
    showToast('Assignment deleted.');
  });
}

function getActiveAssignment() {
  return state.assignments.find((a) => a.id === activeAssignmentId) || null;
}

function openEntryModal(assignmentId, focusTitle = false) {
  activeAssignmentId = assignmentId;
  const a = getActiveAssignment();
  if (!a) return;

  sortById = false;
  selectedMatchStudent = null;
  setFullScreenMode(false);
  const sortBtn = document.getElementById('toggleSortBtn');
  sortBtn.textContent = 'Sort: Entry Order';
  sortBtn.classList.remove('active-sort');

  document.getElementById('entryNoteTitle').value = a.title;
  document.getElementById('entryInput').value = '';
  document.getElementById('matchDropdown').classList.add('hidden');
  resetMatchPreview('matchPreviewPill');
  renderSubmissionTable();

  document.getElementById('entryModal').classList.remove('hidden');
  pushModalHistory('entryModal');

  setTimeout(() => {
    if (focusTitle) {
      const t = document.getElementById('entryNoteTitle');
      t.focus();
      t.select();
    } else {
      document.getElementById('entryInput').focus();
    }
  }, 50);
}

function closeEntryModal(viaPopstate = false) {
  const modal = document.getElementById('entryModal');
  if (modal.classList.contains('hidden')) return;

  if (isFullScreen) {
    setFullScreenMode(false);
  }

  const a = getActiveAssignment();
  if (a && !a.title.trim()) {
    a.title = 'Untitled Assignment';
    saveState();
  }

  document.getElementById('matchDropdown').classList.add('hidden');
  modal.classList.add('hidden');
  activeAssignmentId = null;
  renderAll();

  if (!viaPopstate) {
    popModalHistoryIfActive('entryModal');
  }
}

function resetMatchPreview(pillId) {
  const pill = document.getElementById(pillId);
  pill.className = 'match-preview';
  pill.textContent = 'Type a Student ID, Name, or Alias to match with local database...';
}

function handleAddSubmission() {
  const a = getActiveAssignment();
  if (!a) return;

  const inputEl = document.getElementById('entryInput');
  const raw = inputEl.value.trim();
  if (!raw && !selectedMatchStudent) {
    showToast('Enter a Student ID, Name, or Alias first.');
    return;
  }

  const resolved = resolveSingleEntry(raw, selectedMatchStudent);

  const isDuplicate = a.entries.some((item) =>
    resolved.studentId !== 'MANUAL'
      ? item.studentId.toUpperCase() === resolved.studentId
      : item.name.trim().toLowerCase() === resolved.name.trim().toLowerCase()
  );

  if (isDuplicate) {
    showToast(`${resolved.name} (${resolved.studentId}) is already in this list!`);
    document.getElementById('matchDropdown').classList.add('hidden');
    return;
  }

  a.entries.push({
    entryUid: uid(),
    studentId: resolved.studentId,
    name: resolved.name,
    batch: resolved.batch,
    date: formatDateNow(),
    time: formatTimeNow()
  });

  saveState();
  selectedMatchStudent = null;
  inputEl.value = '';
  document.getElementById('matchDropdown').classList.add('hidden');
  resetMatchPreview('matchPreviewPill');
  renderSubmissionTable();
  inputEl.focus();
  showToast(`Added ${resolved.name}`);
}

function renderSubmissionTable() {
  const a = getActiveAssignment();
  if (!a) return;

  document.getElementById('totalSubmittedCount').textContent = a.entries.length;
  const tbody = document.getElementById('submissionTableBody');

  if (!a.entries.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="muted" style="text-align:center; padding: 20px;">
          No submissions logged yet. Type a Student ID, Name, or Alias above to add.
        </td>
      </tr>
    `;
    return;
  }

  const list = sortById
    ? [...a.entries].sort((x, y) => compareStudentIds(x.studentId, y.studentId))
    : a.entries;

  tbody.innerHTML = list.map((item, idx) => {
    const batchClass = item.batch === 'Others' ? 'batch-badge others' : 'batch-badge';
    return `
      <tr>
        <td>${idx + 1}</td>
        <td>
          <div class="id-stack">
            <span class="id-text">${escapeHtml(item.studentId)}</span>
            <span class="${batchClass}">${escapeHtml(item.batch)}</span>
          </div>
        </td>
        <td class="name-cell">${escapeHtml(item.name)}</td>
        <td>${escapeHtml(item.date)}</td>
        <td>${escapeHtml(item.time)}</td>
        <td class="action-col">
          <button type="button" class="row-del-btn" title="Remove entry" onclick="removeSubmissionEntry('${escapeHtml(item.entryUid)}')">✕</button>
        </td>
      </tr>
    `;
  }).join('');
}

window.removeSubmissionEntry = function(entryUid) {
  const a = getActiveAssignment();
  if (!a) return;
  a.entries = a.entries.filter((e) => e.entryUid !== entryUid);
  saveState();
  renderSubmissionTable();
};

function renderAssignmentsList() {
  const q = document.getElementById('assignmentSearch').value.trim().toLowerCase();
  const container = document.getElementById('assignmentsList');
  const empty = document.getElementById('assignmentsEmpty');

  const filtered = state.assignments.filter((a) => {
    if (!q) return true;
    if ((a.title || '').toLowerCase().includes(q)) return true;
    return a.entries.some((e) =>
      e.studentId.toLowerCase().includes(q) || e.name.toLowerCase().includes(q)
    );
  });

  if (!filtered.length) {
    container.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  container.innerHTML = filtered.map((a) => `
    <div class="assignment-card" onclick="openEntryModal('${escapeHtml(a.id)}')">
      <div class="assignment-card-top">
        <h3>${escapeHtml(a.title || 'Untitled Assignment')}</h3>
        <span class="count-pill">${a.entries.length} Submitted</span>
      </div>
      <div class="assignment-card-meta">
        <span>Created: ${escapeHtml(a.createdAt || '')}</span>
        <span>Tap to open →</span>
      </div>
    </div>
  `).join('');
}

function exportCurrentAssignmentXlsx() {
  const a = getActiveAssignment();
  if (!a || !a.entries.length) {
    showToast('No entries to export.');
    return;
  }
  if (!window.XLSX) {
    showToast('Excel exporter still loading. Connect online once.');
    return;
  }

  const orderedEntries = sortById
    ? [...a.entries].sort((x, y) => compareStudentIds(x.studentId, y.studentId))
    : a.entries;

  const rows = orderedEntries.map((e, i) => ({
    'SL.': i + 1,
    'Student ID': e.studentId,
    'Batch': e.batch,
    'Name': e.name,
    'Submitted Date': e.date,
    'Time': e.time
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Submissions');
  const safeName = (a.title || 'Assignment').replace(/[^a-z0-9]+/gi, '_');
  XLSX.writeFile(wb, `${safeName}_Submissions.xlsx`);
  showToast('Exported XLSX!');
}

/* ===== TAB 2: SMART DATA ENTRY (MEET/ZOOM NOISE CLEANER + MULTI-ALIAS PARSER) ===== */
function parseSmartLine(rawLine) {
  const cleanedText = cleanParticipantText(rawLine);

  // Tier 1: Extract any explicit Student ID pattern (e.g., N243018, N253011, etc.)
  const idMatch = cleanedText.match(/\b([A-Za-z]\d{6,8})\b/);
  if (idMatch) {
    const extractedId = idMatch[1].toUpperCase();
    const dbStu = state.students.find((s) => s.id.toUpperCase() === extractedId);
    if (dbStu) {
      return {
        studentId: dbStu.id.toUpperCase(),
        name: dbStu.name,
        batch: classifyBatch(dbStu.id, dbStu.batch),
        needsReview: false,
        rawUnmatchedName: ''
      };
    }

    const leftoverName = cleanedText
      .replace(new RegExp(extractedId, 'i'), '')
      .replace(/[\(\)\[\]\-\–\:]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      studentId: extractedId,
      name: leftoverName || 'Unlisted Student',
      batch: classifyBatch(extractedId),
      needsReview: true,
      rawUnmatchedName: leftoverName
    };
  }

  // Tier 2: Exact Match against Official Name OR any saved Alias
  const exactStu = findExactStudentMatch(cleanedText);
  if (exactStu) {
    return {
      studentId: exactStu.id.toUpperCase(),
      name: exactStu.name,
      batch: classifyBatch(exactStu.id, exactStu.batch),
      needsReview: false,
      rawUnmatchedName: ''
    };
  }

  // Tier 3: Unique Partial Match against Official Name OR any saved Alias
  const partialMatches = findMatchingStudents(cleanedText);
  if (partialMatches.length === 1) {
    const stu = partialMatches[0];
    return {
      studentId: stu.id.toUpperCase(),
      name: stu.name,
      batch: classifyBatch(stu.id, stu.batch),
      needsReview: false,
      rawUnmatchedName: ''
    };
  }

  // Ambiguous (multiple hits) or Unknown (0 hits) -> keep raw text untouched for inline review / 1-click alias learning
  return {
    studentId: 'MANUAL',
    name: cleanedText,
    batch: 'Others',
    needsReview: true,
    rawUnmatchedName: cleanedText
  };
}

function bindSmartEntryEvents() {
  document.getElementById('clearSmartInputBtn').addEventListener('click', () => {
    document.getElementById('smartTitleInput').value = '';
    document.getElementById('smartBulkText').value = '';
  });

  document.getElementById('parseSmartListBtn').addEventListener('click', () => {
    const rawText = document.getElementById('smartBulkText').value;
    const lines = rawText
      .split(/\r?\n|,/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (!lines.length) {
      showToast('Paste at least one Student ID, Name, or Meet participant first.');
      return;
    }

    const titleVal = document.getElementById('smartTitleInput').value.trim() || 'Untitled Assignment';
    const dateNow = formatDateNow();
    const timeNow = formatTimeNow();

    smartStagingEntries = [];
    let skippedDupes = 0;

    lines.forEach((line) => {
      const cleaned = cleanParticipantText(line);
      if (!cleaned) return;

      const parsed = parseSmartLine(cleaned);
      const isDuplicate = smartStagingEntries.some((existing) =>
        parsed.studentId !== 'MANUAL'
          ? existing.studentId.toUpperCase() === parsed.studentId
          : existing.name.trim().toLowerCase() === parsed.name.trim().toLowerCase()
      );

      if (isDuplicate) {
        skippedDupes++;
        return;
      }

      smartStagingEntries.push({
        entryUid: uid(),
        studentId: parsed.studentId,
        name: parsed.name,
        batch: parsed.batch,
        date: dateNow,
        time: timeNow,
        needsReview: parsed.needsReview,
        rawUnmatchedName: parsed.rawUnmatchedName
      });
    });

    smartSortById = false;
    const sortBtn = document.getElementById('smartSortBtn');
    sortBtn.textContent = 'Sort: Entry Order';
    sortBtn.classList.remove('active-sort');

    document.getElementById('smartReviewTitle').value = titleVal;
    document.getElementById('smartInputCard').classList.add('hidden');
    document.getElementById('smartReviewCard').classList.remove('hidden');
    renderSmartReviewTable();

    if (skippedDupes > 0) {
      showToast(`Parsed ${smartStagingEntries.length} rows (${skippedDupes} duplicate skipped)`);
    } else {
      showToast(`Generated ${smartStagingEntries.length} entries for review`);
    }
  });

  const smartQuickInput = document.getElementById('smartQuickAddInput');
  smartQuickInput.addEventListener('input', () => {
    smartSelectedMatchStudent = null;
    updateLiveMatchUI(smartQuickInput.value, 'smartMatchDropdown', 'smartMatchPreviewPill', (stu) => {
      smartSelectedMatchStudent = stu;
      handleSmartQuickAdd();
    });
  });

  smartQuickInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSmartQuickAdd();
    }
  });

  document.getElementById('smartQuickAddBtn').addEventListener('click', handleSmartQuickAdd);

  document.getElementById('smartSortBtn').addEventListener('click', () => {
    smartSortById = !smartSortById;
    const btn = document.getElementById('smartSortBtn');
    btn.textContent = smartSortById ? 'Sort: ID (N2430** ↑)' : 'Sort: Entry Order';
    btn.classList.toggle('active-sort', smartSortById);
    renderSmartReviewTable();
  });

  document.getElementById('backToSmartPasteBtn').addEventListener('click', () => {
    document.getElementById('smartReviewCard').classList.add('hidden');
    document.getElementById('smartInputCard').classList.remove('hidden');
  });

  document.getElementById('discardSmartReviewBtn').addEventListener('click', () => {
    if (!confirm('Discard this smart entry draft?')) return;
    smartStagingEntries = [];
    document.getElementById('smartReviewCard').classList.add('hidden');
    document.getElementById('smartInputCard').classList.remove('hidden');
  });

  document.getElementById('doneSmartReviewBtn').addEventListener('click', () => {
    if (!smartStagingEntries.length) {
      showToast('No entries in table to save.');
      return;
    }

    const finalTitle = document.getElementById('smartReviewTitle').value.trim() || 'Untitled Assignment';
    const ordered = smartSortById
      ? [...smartStagingEntries].sort((x, y) => compareStudentIds(x.studentId, y.studentId))
      : smartStagingEntries;

    const cleanEntries = ordered.map((e) => ({
      entryUid: e.entryUid || uid(),
      studentId: (e.studentId || 'MANUAL').trim().toUpperCase() || 'MANUAL',
      name: (e.name || 'Unnamed').trim() || 'Unnamed',
      batch: (e.batch || classifyBatch(e.studentId)).trim() || 'Others',
      date: e.date || formatDateNow(),
      time: e.time || formatTimeNow()
    }));

    const newAssignment = {
      id: uid(),
      title: finalTitle,
      createdAt: formatDateNow(),
      entries: cleanEntries
    };

    state.assignments.unshift(newAssignment);
    saveState();

    smartStagingEntries = [];
    document.getElementById('smartTitleInput').value = '';
    document.getElementById('smartBulkText').value = '';
    document.getElementById('smartReviewCard').classList.add('hidden');
    document.getElementById('smartInputCard').classList.remove('hidden');

    renderAll();
    switchTab('assignments');
    showToast(`Saved "${finalTitle}" to Home!`);
  });
}

function handleSmartQuickAdd() {
  const inputEl = document.getElementById('smartQuickAddInput');
  const raw = inputEl.value.trim();
  if (!raw && !smartSelectedMatchStudent) {
    showToast('Enter a Student ID, Name, or Alias first.');
    return;
  }

  const resolved = resolveSingleEntry(raw, smartSelectedMatchStudent);
  const isDuplicate = smartStagingEntries.some((item) =>
    resolved.studentId !== 'MANUAL'
      ? item.studentId.toUpperCase() === resolved.studentId
      : item.name.trim().toLowerCase() === resolved.name.trim().toLowerCase()
  );

  if (isDuplicate) {
    showToast(`${resolved.name} is already in this review table!`);
    document.getElementById('smartMatchDropdown').classList.add('hidden');
    return;
  }

  smartStagingEntries.push({
    entryUid: uid(),
    studentId: resolved.studentId,
    name: resolved.name,
    batch: resolved.batch,
    date: formatDateNow(),
    time: formatTimeNow(),
    needsReview: !resolved.matched,
    rawUnmatchedName: !resolved.matched ? cleanParticipantText(raw) : ''
  });

  smartSelectedMatchStudent = null;
  inputEl.value = '';
  document.getElementById('smartMatchDropdown').classList.add('hidden');
  resetMatchPreview('smartMatchPreviewPill');
  renderSmartReviewTable();
  showToast(`Added ${resolved.name}`);
}

function renderSmartReviewTable() {
  const tbody = document.getElementById('smartReviewTableBody');
  const totalEl = document.getElementById('smartTotalCount');
  const reviewBadge = document.getElementById('smartNeedsReviewBadge');

  totalEl.textContent = smartStagingEntries.length;
  const unresolvedCount = smartStagingEntries.filter((e) => e.needsReview || e.studentId === 'MANUAL').length;

  if (unresolvedCount > 0) {
    reviewBadge.textContent = `${unresolvedCount} Needs Review`;
    reviewBadge.classList.remove('all-clear');
  } else {
    reviewBadge.textContent = 'All Matched ✓';
    reviewBadge.classList.add('all-clear');
  }

  if (!smartStagingEntries.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted" style="text-align:center; padding:18px;">No rows remaining. Add a student above or go back to paste text.</td></tr>`;
    return;
  }

  const list = smartSortById
    ? [...smartStagingEntries].sort((x, y) => compareStudentIds(x.studentId, y.studentId))
    : smartStagingEntries;

  tbody.innerHTML = list.map((item, idx) => {
    const isUnresolved = item.needsReview || item.studentId === 'MANUAL';
    return `
      <tr class="${isUnresolved ? 'needs-review-row' : ''}">
        <td>${idx + 1}</td>
        <td>
          <div class="id-stack">
            <input
              type="text"
              class="inline-edit-id"
              value="${escapeHtml(item.studentId)}"
              aria-label="Student ID"
              onchange="updateSmartRowField('${escapeHtml(item.entryUid)}', 'studentId', this.value)"
            />
            <input
              type="text"
              class="inline-edit-batch"
              value="${escapeHtml(item.batch)}"
              aria-label="Batch Tag"
              onchange="updateSmartRowField('${escapeHtml(item.entryUid)}', 'batch', this.value)"
            />
          </div>
        </td>
        <td>
          <input
            type="text"
            class="inline-edit-name"
            value="${escapeHtml(item.name)}"
            aria-label="Student Name"
            onchange="updateSmartRowField('${escapeHtml(item.entryUid)}', 'name', this.value)"
          />
        </td>
        <td class="muted">${escapeHtml(item.date)}</td>
        <td>
          <div class="row-actions-cell">
            <button type="button" class="row-icon-btn" title="Pick from Student Database & Save Alias" onclick="openPickStudentModal('${escapeHtml(item.entryUid)}')">🔍</button>
            <button type="button" class="row-del-btn" title="Remove row" onclick="removeSmartRow('${escapeHtml(item.entryUid)}')">✕</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.updateSmartRowField = function(entryUid, field, rawVal) {
  const row = smartStagingEntries.find((r) => r.entryUid === entryUid);
  if (!row) return;
  const val = rawVal.trim();

  if (field === 'studentId') {
    const cleanId = val.toUpperCase() || 'MANUAL';
    row.studentId = cleanId;
    const dbMatch = state.students.find((s) => s.id.toUpperCase() === cleanId);
    if (dbMatch) {
      row.batch = classifyBatch(dbMatch.id, dbMatch.batch);
      if (row.name === 'Unlisted Student') row.name = dbMatch.name;
      row.needsReview = false;
    } else {
      row.batch = classifyBatch(cleanId);
      row.needsReview = cleanId === 'MANUAL';
    }
  } else if (field === 'batch') {
    row.batch = val || classifyBatch(row.studentId);
  } else if (field === 'name') {
    row.name = val || 'Unnamed';
    if (row.studentId !== 'MANUAL') row.needsReview = false;
  }

  renderSmartReviewTable();
};

window.removeSmartRow = function(entryUid) {
  smartStagingEntries = smartStagingEntries.filter((r) => r.entryUid !== entryUid);
  renderSmartReviewTable();
};

/* ===== PICK STUDENT FROM DATABASE MODAL + 1-CLICK LEARN ALIAS ===== */
window.openPickStudentModal = function(entryUid) {
  pickingForRowUid = entryUid;
  const searchInput = document.getElementById('pickStudentSearch');
  const learnBanner = document.getElementById('learnAliasBanner');
  const learnText = document.getElementById('learnAliasNameText');
  const learnCheck = document.getElementById('saveAsAliasCheckbox');

  const row = smartStagingEntries.find((r) => r.entryUid === entryUid);
  const candidateAlias = row && row.rawUnmatchedName && row.rawUnmatchedName !== 'Unlisted Student'
    ? row.rawUnmatchedName
    : (row && row.studentId === 'MANUAL' ? row.name : '');

  if (candidateAlias) {
    learnText.textContent = `"${candidateAlias}"`;
    learnCheck.checked = true;
    learnBanner.classList.remove('hidden');
  } else {
    learnBanner.classList.add('hidden');
  }

  searchInput.value = '';
  renderPickStudentList();
  document.getElementById('pickStudentModal').classList.remove('hidden');
  pushModalHistory('pickStudentModal');
  setTimeout(() => searchInput.focus(), 50);
};

function renderPickStudentList() {
  const q = document.getElementById('pickStudentSearch').value.trim().toLowerCase();
  const container = document.getElementById('pickStudentList');

  const sortedStudents = [...state.students].sort((a, b) => compareStudentIds(a.id, b.id));
  const filtered = sortedStudents.filter((s) =>
    !q ||
    s.id.toLowerCase().includes(q) ||
    s.name.toLowerCase().includes(q) ||
    (Array.isArray(s.aliases) && s.aliases.some((al) => al.toLowerCase().includes(q)))
  );

  if (!filtered.length) {
    container.innerHTML = `<p class="muted" style="padding:16px; text-align:center;">No matching students in database.</p>`;
    return;
  }

  container.innerHTML = filtered.slice(0, 40).map((s) => {
    const batch = classifyBatch(s.id, s.batch);
    const aliasesHtml = s.aliases && s.aliases.length
      ? `<span class="match-option-aliases">Aliases: ${escapeHtml(s.aliases.join(', '))}</span>`
      : '';
    return `
      <button type="button" class="match-option" onclick="applyPickedStudent('${escapeHtml(s.id)}')">
        <div class="match-option-main">
          <span class="match-option-name">${escapeHtml(s.name)}</span>
          <span class="match-option-id">${escapeHtml(s.id)}</span>
          ${aliasesHtml}
        </div>
        <span class="batch-badge ${batch === 'Others' ? 'others' : ''}">${escapeHtml(batch)}</span>
      </button>
    `;
  }).join('');
}

window.applyPickedStudent = function(stuId) {
  const stu = state.students.find((s) => s.id === stuId);
  const row = smartStagingEntries.find((r) => r.entryUid === pickingForRowUid);
  const learnBanner = document.getElementById('learnAliasBanner');
  const shouldSaveAlias = !learnBanner.classList.contains('hidden') && document.getElementById('saveAsAliasCheckbox').checked;

  if (stu && row) {
    const rawAlias = (row.rawUnmatchedName || (row.studentId === 'MANUAL' ? row.name : '')).trim();
    row.studentId = stu.id.toUpperCase();
    row.name = stu.name;
    row.batch = classifyBatch(stu.id, stu.batch);
    row.needsReview = false;

    let savedAliasMsg = '';
    if (shouldSaveAlias && rawAlias && rawAlias.toLowerCase() !== stu.name.toLowerCase()) {
      stu.aliases = Array.isArray(stu.aliases) ? stu.aliases : [];
      const alreadyExists = stu.aliases.some((al) => al.toLowerCase() === rawAlias.toLowerCase());
      if (!alreadyExists) {
        stu.aliases.push(rawAlias);
        saveState();
        renderStudentTable();
        savedAliasMsg = ` & saved alias "${rawAlias}"`;
      }
    }

    renderSmartReviewTable();
    showToast(`Matched ${stu.name}${savedAliasMsg}`);
  }

  document.getElementById('pickStudentModal').classList.add('hidden');
  popModalHistoryIfActive('pickStudentModal');
  pickingForRowUid = null;
};

/* ===== TAB 3: STUDENT DATABASE & MULTI-ALIAS EDITOR ===== */
function renderModalAliasChips() {
  const container = document.getElementById('aliasChipsContainer');
  if (!modalAliasDraftList.length) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = modalAliasDraftList.map((al, idx) => `
    <span class="alias-pill">
      ${escapeHtml(al)}
      <button type="button" aria-label="Remove alias" onclick="removeDraftAlias(${idx})">✕</button>
    </span>
  `).join('');
}

window.removeDraftAlias = function(idx) {
  modalAliasDraftList.splice(idx, 1);
  renderModalAliasChips();
};

function addDraftAliasFromInput() {
  const input = document.getElementById('stuAliasTagInput');
  const parts = input.value
    .split(',')
    .map((p) => cleanParticipantText(p))
    .filter(Boolean);

  if (!parts.length) return;

  parts.forEach((alias) => {
    const existsInDraft = modalAliasDraftList.some((a) => a.toLowerCase() === alias.toLowerCase());
    if (!existsInDraft) {
      // Check collision with other students
      const currentId = document.getElementById('stuIdInput').value.trim().toUpperCase();
      const owner = state.students.find((s) =>
        s.id.toUpperCase() !== currentId &&
        Array.isArray(s.aliases) &&
        s.aliases.some((a) => a.toLowerCase() === alias.toLowerCase())
      );
      if (owner) {
        showToast(`Note: "${alias}" is also an alias for ${owner.name} (${owner.id})`);
      }
      modalAliasDraftList.push(alias);
    }
  });

  input.value = '';
  renderModalAliasChips();
}

window.openEditStudentModal = function(stuId) {
  const stu = state.students.find((s) => s.id === stuId);
  if (!stu) return;

  editingStudentOriginalId = stu.id;
  document.getElementById('studentModalHeading').textContent = 'Edit Student & Aliases';
  document.getElementById('stuIdInput').value = stu.id;
  document.getElementById('stuNameInput').value = stu.name;
  document.getElementById('stuBatchInput').value = stu.batch || '';
  document.getElementById('stuAliasTagInput').value = '';
  modalAliasDraftList = Array.isArray(stu.aliases) ? [...stu.aliases] : [];
  renderModalAliasChips();

  document.getElementById('studentModal').classList.remove('hidden');
  pushModalHistory('studentModal');
};

function bindStudentDatabaseEvents() {
  document.getElementById('studentSearch').addEventListener('input', renderStudentTable);
  document.getElementById('pickStudentSearch').addEventListener('input', renderPickStudentList);

  document.getElementById('toggleDbSortBtn').addEventListener('click', () => {
    dbSortById = !dbSortById;
    const btn = document.getElementById('toggleDbSortBtn');
    btn.textContent = dbSortById ? 'Sort: ID (N2430** ↑)' : 'Sort: Default';
    btn.classList.toggle('active-sort', dbSortById);
    renderStudentTable();
  });

  document.getElementById('exportDatabaseXlsxBtn').addEventListener('click', exportDatabaseXlsx);

  document.getElementById('addStudentBtn').addEventListener('click', () => {
    editingStudentOriginalId = null;
    document.getElementById('studentModalHeading').textContent = 'Add Student & Aliases';
    document.getElementById('studentForm').reset();
    modalAliasDraftList = [];
    renderModalAliasChips();
    document.getElementById('studentModal').classList.remove('hidden');
    pushModalHistory('studentModal');
  });

  const aliasInput = document.getElementById('stuAliasTagInput');
  aliasInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addDraftAliasFromInput();
    }
  });
  aliasInput.addEventListener('blur', addDraftAliasFromInput);

  document.getElementById('studentForm').addEventListener('submit', (e) => {
    e.preventDefault();
    addDraftAliasFromInput();

    const id = document.getElementById('stuIdInput').value.trim().toUpperCase();
    const name = document.getElementById('stuNameInput').value.trim();
    const batch = classifyBatch(id, document.getElementById('stuBatchInput').value);

    if (!id || !name) return;

    // If ID was changed while editing, remove the old ID record first
    if (editingStudentOriginalId && editingStudentOriginalId !== id) {
      state.students = state.students.filter((s) => s.id.toUpperCase() !== editingStudentOriginalId);
    }

    const existing = state.students.find((s) => s.id.toUpperCase() === id);
    if (existing) {
      existing.name = name;
      existing.batch = batch;
      existing.aliases = [...modalAliasDraftList];
    } else {
      state.students.push({
        id,
        name,
        batch,
        aliases: [...modalAliasDraftList]
      });
    }

    editingStudentOriginalId = null;
    saveState();
    renderAll();
    document.getElementById('studentModal').classList.add('hidden');
    popModalHistoryIfActive('studentModal');
    showToast(`Saved ${name} (${id})`);
  });

  document.getElementById('excelRosterInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!window.XLSX) {
      showToast('SheetJS not loaded yet.');
      return;
    }

    try {
      const data = await file.arrayBuffer();
      const wb = XLSX.read(data);
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

      let count = 0;
      rows.forEach((r) => {
        const keys = Object.keys(r);
        const idKey = keys.find((k) => /id|roll|matric/i.test(k)) || keys[0];
        const nameKey = keys.find((k) => /name|student/i.test(k)) || keys[1];
        const batchKey = keys.find((k) => /batch|section|group/i.test(k));
        const aliasKey = keys.find((k) => /alias|nickname|meet|zoom/i.test(k));

        const id = String(r[idKey] || '').trim().toUpperCase();
        const name = String(r[nameKey] || '').trim();
        if (!id || !name || id === 'STUDENT ID') return;

        const batch = classifyBatch(id, batchKey ? String(r[batchKey] || '') : '');
        const importedAliases = aliasKey
          ? String(r[aliasKey] || '')
              .split(/\||,/)
              .map((a) => cleanParticipantText(a))
              .filter(Boolean)
          : [];

        const existing = state.students.find((s) => s.id.toUpperCase() === id);
        if (existing) {
          existing.name = name;
          existing.batch = batch;
          const mergedAliases = new Set([...(existing.aliases || []), ...importedAliases]);
          existing.aliases = Array.from(mergedAliases);
        } else {
          state.students.push({
            id,
            name,
            batch,
            aliases: Array.from(new Set(importedAliases))
          });
        }
        count++;
      });

      saveState();
      renderAll();
      showToast(`Imported ${count} students!`);
    } catch (err) {
      showToast('Could not read Excel file.');
    }
    e.target.value = '';
  });

  document.querySelectorAll('[data-close-modal]').forEach((el) => {
    el.addEventListener('click', () => {
      const mId = el.dataset.closeModal;
      document.getElementById(mId).classList.add('hidden');
      popModalHistoryIfActive(mId);
    });
  });
}

function getFilteredAndSortedStudents() {
  const q = document.getElementById('studentSearch').value.trim().toLowerCase();
  const filtered = state.students.filter((s) =>
    !q ||
    s.id.toLowerCase().includes(q) ||
    s.name.toLowerCase().includes(q) ||
    (s.batch || '').toLowerCase().includes(q) ||
    (Array.isArray(s.aliases) && s.aliases.some((al) => al.toLowerCase().includes(q)))
  );

  if (dbSortById) {
    return [...filtered].sort((a, b) => compareStudentIds(a.id, b.id));
  }
  return filtered;
}

function renderStudentTable() {
  const tbody = document.getElementById('studentTableBody');
  const list = getFilteredAndSortedStudents();

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted" style="text-align:center; padding:16px;">No matching students found.</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map((s, idx) => {
    const batch = classifyBatch(s.id, s.batch);
    const aliasesHtml = Array.isArray(s.aliases) && s.aliases.length
      ? `<div class="db-aliases-row">${s.aliases.map((al) => `<span class="alias-pill">${escapeHtml(al)}</span>`).join('')}</div>`
      : '';
    return `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(s.id)}</strong></td>
        <td>
          <div>${escapeHtml(s.name)}</div>
          ${aliasesHtml}
        </td>
        <td><span class="batch-badge ${batch === 'Others' ? 'others' : ''}">${escapeHtml(batch)}</span></td>
        <td>
          <div class="row-actions-cell">
            <button type="button" class="row-icon-btn" title="Edit Student & Aliases" onclick="openEditStudentModal('${escapeHtml(s.id)}')">✏️</button>
            <button type="button" class="row-del-btn" title="Delete Student" onclick="deleteStudent('${escapeHtml(s.id)}')">✕</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function exportDatabaseXlsx() {
  if (!state.students.length) {
    showToast('Student Database is empty.');
    return;
  }
  if (!window.XLSX) {
    showToast('Excel exporter still loading. Connect online once.');
    return;
  }

  const ordered = dbSortById
    ? [...state.students].sort((a, b) => compareStudentIds(a.id, b.id))
    : state.students;

  const rows = ordered.map((s, i) => ({
    'SL.': i + 1,
    'Student ID': s.id,
    'Name': s.name,
    'Batch': classifyBatch(s.id, s.batch),
    'Aliases': Array.isArray(s.aliases) ? s.aliases.join(' | ') : ''
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Student_Database');
  XLSX.writeFile(wb, `Student_Database_${new Date().toISOString().slice(0, 10)}.xlsx`);
  showToast('Exported Student Database XLSX!');
}

window.deleteStudent = function(id) {
  if (!confirm(`Remove ${id} from Student Database?`)) return;
  state.students = state.students.filter((s) => s.id !== id);
  saveState();
  renderAll();
};

/* ===== BACKUP & RESTORE ===== */
function bindBackupEvents() {
  document.getElementById('backupBtn').addEventListener('click', () => {
    document.getElementById('backupModal').classList.remove('hidden');
    pushModalHistory('backupModal');
  });

  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Smart_Assignment_Tracker_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('JSON backup exported!');
  });

  document.getElementById('importJsonInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const imported = JSON.parse(ev.target.result);
        if (Array.isArray(imported.students)) state.students = imported.students.map(normalizeStudentRecord);
        if (Array.isArray(imported.assignments)) state.assignments = imported.assignments;
        saveState();
        renderAll();
        document.getElementById('backupModal').classList.add('hidden');
        popModalHistoryIfActive('backupModal');
        showToast('Backup restored!');
      } catch (err) {
        showToast('Invalid JSON backup.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  });
}
