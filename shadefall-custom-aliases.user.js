// ==UserScript==
// @name         Shadefall Custom Aliases & Recent Players
// @namespace    https://shadefall.net/
// @version      2.7.1
// @description  Enhances the Shadefall dashboard with inline custom aliases, a Recent Players tab with automatic 500-player JSON backups, permanent pinning for marked/aliased players, quick mark switching, external profile links, and full UI localization (EN/KO).
// @match        http://127.0.0.1:8730/*
// @match        http://localhost:8730/*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

(() => {
  'use strict';

  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

  const ALIAS_KEY = 'sf_custom_aliases_v1';
  const RECENT_KEY = 'sf_recent_players_v1';
  const RECENT_PENDING_KEY = 'sf_recent_pending_v1';
  const RECENT_META_KEY = 'sf_recent_backup_meta_v1';
  const LANG_KEY = 'sf_ui_lang_v1';
  const HELPER_BASE = 'http://127.0.0.1:8731';
  const MAX_RECENT = 500;
  const BACKUP_BATCH_SIZE = 500;
  const STEAM64_RE = /^\d{17}$/;

  // --- Internationalization (Extensible Locale Registry) ---
  // To add a new locale:
  //   1. Append an entry to LANGUAGES (e.g. { code: 'ja', label: '日本語', badge: '日本語', short: 'JA' }).
  //   2. Add a matching dictionary under I18N[code] (omitted keys fall back to I18N.en).
  // The sidebar picker lists every registered locale and enables scrolling past 4 entries.
  const LANG_PICKER_MAX_VISIBLE = 4;
  const LANGUAGES = [
    { code: 'en', label: 'English', badge: 'EN', short: 'EN' },
    { code: 'ko', label: '한국어', badge: '한국어', short: 'KO' },
  ];

  const I18N = {
    en: {
      langNavLabel: 'Language',
      langToggleTitle: 'Choose UI language',
      langPickerHead: 'Language',
      justNow: 'Just now',
      minsAgo: (n) => `${n}m ago`,
      hoursAgo: (n) => `${n}h ago`,
      daysAgo: (n) => `${n}d ago`,
      metCount: (n) => `${n}×`,
      openProfileHead: (name) => `${name} · Open profile`,
      openProfileTitle: 'Open profile links (Shadefall / Steam / SteamHistory)',
      profilesBtn: 'Profiles ↗',
      marksPopHead: (name) => `${name} · Marks (click again to remove)`,
      marksLoadErr: 'Could not load marks. Make sure you are signed in.',
      markRemoveTitle: (label) => `Click to remove '${label}'`,
      markAddTitle: (label) => `Click to add '${label}'`,
      switchBtn: 'Switch',
      switchTitle: (label) => `Replace current mark with '${label}'`,
      editAliasTitle: 'Edit Custom Alias',
      setAliasTitle: 'Set Custom Alias',
      unknown: '(Unknown)',
      unknownPlayer: 'Unknown player',
      aliasMeta: (name, sid) => `Current name: ${name}  ·  SteamID64: ${sid}`,
      aliasPlaceholder: 'Enter a custom alias (leave blank to clear)',
      removeAliasBtn: 'Remove alias',
      cancelBtn: 'Cancel',
      saveBtn: 'Save',
      closeBtn: 'Close',
      editBtn: 'Edit',
      deleteBtn: 'Delete',
      manageAliasesTitle: (n) => `Manage Aliases (${n})`,
      manageAliasesSearch: 'Search by alias, name, or SteamID64...',
      noMatchingAliases: 'No matching aliases.',
      noSavedAliases: 'No aliases saved yet.',
      exportJsonBtn: 'Export JSON',
      importJsonBtn: 'Import JSON',
      importedAliasesAlert: (n) => `Imported ${n} alias${n === 1 ? '' : 'es'}.`,
      invalidJsonAlert: 'Invalid JSON file.',
      recentNavLabel: 'Recent',
      recentTitle: 'Recent Players',
      recentSub:
        'Players you encounter in matches are logged automatically. Aliased and marked players are kept permanently, and records back up in 500-player JSON batches.',
      backupRecentBtn: 'Backup / Restore',
      backupRecentTitle: 'Back up or restore Recent Players JSON',
      backupPopHead: 'Recent Players Backup',
      backupNowAction: 'Back up to JSON now',
      restoreFromJsonAction: 'Restore from JSON file',
      backupDoneTitle: 'Backup Saved',
      backupSavedMsg: (batchCount, totalCount) =>
        `Saved ${batchCount} players to local backup. Total archive: ${totalCount}.`,
      backupDownloadedMsg: (count) =>
        `Downloaded ${count} players as a JSON file (local helper is not running).`,
      restoreDoneTitle: 'History Restored',
      restoreMergedMsg: (total, added, merged) =>
        `Loaded ${total} players from JSON (${added} new, ${merged} updated).`,
      restoreCappedDetail: (shown) =>
        `Showing ${shown} players (aliased/marked players pinned + latest ${MAX_RECENT} others).`,
      restoreNoEntriesMsg: 'No valid player records were found in that JSON file.',
      exportedAliasesMsg: (n) => `Exported ${n} alias${n === 1 ? '' : 'es'} to JSON.`,
      okBtn: 'OK',
      manageAliasesBtn: 'Manage Aliases',
      clearHistoryBtn: 'Clear History',
      clearHistoryTitle: 'Clear History',
      clearHistoryWarn:
        'This will permanently clear all recorded players from your Recent Players list. This action cannot be undone.',
      clearHistorySafeNote:
        'Your saved aliases, Shadefall marks, and existing backup JSON files will be kept.',
      clearHistorySafeNoteWithDel:
        'Your saved aliases and Shadefall marks will be kept.',
      clearHistoryDeleteBackups: 'Also permanently delete local backup JSON files',
      clearHistoryBackupsWarn:
        'Warning: All automatic and manual backup JSON files on disk will be permanently deleted and cannot be recovered.',
      clearHistoryConfirmBtn: 'Clear History',
      clearHistoryConfirmBothBtn: 'Delete History & Backups',
      clearHistoryHelperOffline:
        'Recent Players history was cleared, but local backup JSON files could not be deleted because the local helper is not running.',
      recentSearchPlaceholder: 'Search by alias, name, past names, map, or SteamID64...',
      filterAll: 'All',
      filterMarked: 'Marked',
      filterAliased: 'Aliased',
      nextAutoBackup: (pending, size) => `Next auto-backup: ${pending} / ${size}`,
      lastBackup: (ts, batches, archive) => {
        const b = `${batches} batch${batches === 1 ? '' : 'es'}`;
        const a = archive ? `, ${archive} total` : '';
        return `Last backup: ${ts} (${b}${a})`;
      },
      noBackupsYet: 'No backups yet',
      noRecentToBackup: 'No Recent Players to back up.',
      noMatchingPlayers: 'No players match your filter.',
      noRecordedPlayers:
        'No players recorded yet. Keep the dashboard open while playing matches to log players automatically.',
      inGameNameTitle: (name) => `In-game name: ${name}`,
      copySteamIdTitle: 'Click to copy SteamID64',
      copiedSuffix: ' (copied)',
      prevNamesInline: (names) => `· prev: ${names}`,
      prevNamesTitle: (names) => `Previous names: ${names}`,
      marksBtn: 'Marks',
      marksEditTitle: 'Edit or remove marks',
      marksAddTitle: 'Add mark',
      marksManageTitle: 'Add, remove, or switch marks',
      aliasBtn: 'Alias',
      aliasEditOrRemoveTitle: 'Edit or remove alias',
      setAliasShort: 'Set alias',
      editAliasShort: 'Edit alias',
      showMoreBtn: (n) => `Show more (${n} remaining)`,
      menuManageAliases: 'Manage Shadefall Aliases (Export/Import)',
      menuOpenRecent: 'Open Recent Players',
      menuToggleLang: 'Switch UI Language',
    },
    ko: {
      langNavLabel: '언어',
      langToggleTitle: 'UI 언어 선택',
      langPickerHead: '언어 선택',
      justNow: '방금 전',
      minsAgo: (n) => `${n}분 전`,
      hoursAgo: (n) => `${n}시간 전`,
      daysAgo: (n) => `${n}일 전`,
      metCount: (n) => `${n}회`,
      openProfileHead: (name) => `${name} · 프로필 열기`,
      openProfileTitle: '프로필 링크 열기 (Shadefall / Steam / SteamHistory)',
      profilesBtn: '프로필 ↗',
      marksPopHead: (name) => `${name} · 태그 선택 (다시 클릭 시 해제)`,
      marksLoadErr: '태그 목록을 불러오지 못했습니다. 로그인 상태를 확인해 주세요.',
      markRemoveTitle: (label) => `클릭하여 '${label}' 태그 해제`,
      markAddTitle: (label) => `클릭하여 '${label}' 태그 추가`,
      switchBtn: '변경',
      switchTitle: (label) => `현재 태그를 해제하고 '${label}'로 변경`,
      editAliasTitle: '커스텀 별명 수정',
      setAliasTitle: '커스텀 별명 설정',
      unknown: '(알 수 없음)',
      unknownPlayer: '알 수 없는 플레이어',
      aliasMeta: (name, sid) => `현재 닉네임: ${name}  ·  SteamID64: ${sid}`,
      aliasPlaceholder: '표시할 커스텀 별명 입력 (비우면 삭제)',
      removeAliasBtn: '별명 삭제',
      cancelBtn: '취소',
      saveBtn: '저장',
      closeBtn: '닫기',
      editBtn: '수정',
      deleteBtn: '삭제',
      manageAliasesTitle: (n) => `저장된 별명 관리 (${n}명)`,
      manageAliasesSearch: '별명, 최근 닉네임, SteamID64 검색...',
      noMatchingAliases: '검색 결과가 없습니다.',
      noSavedAliases: '아직 저장된 별명이 없습니다.',
      exportJsonBtn: 'JSON 백업',
      importJsonBtn: 'JSON 불러오기',
      importedAliasesAlert: (n) => `${n}개의 별명을 불러왔습니다.`,
      invalidJsonAlert: '올바른 JSON 파일이 아닙니다.',
      recentNavLabel: '만난 플레이어 목록',
      recentTitle: '만난 플레이어 목록',
      recentSub:
        '매치에서 만난 플레이어가 자동 기록됩니다. 별명·태그 유저는 영구 유지되며, 500명 단위로 자동 JSON 백업됩니다.',
      backupRecentBtn: '기록 백업/복원',
      backupRecentTitle: '만난 플레이어 목록 JSON 백업 및 복원',
      backupPopHead: '만난 플레이어 기록 백업',
      backupNowAction: '지금 JSON으로 백업',
      restoreFromJsonAction: 'JSON 파일에서 복원',
      backupDoneTitle: '백업 완료',
      backupSavedMsg: (batchCount, totalCount) =>
        `이번 백업: ${batchCount}명 저장 완료 (누적 아카이브: ${totalCount}명)`,
      backupDownloadedMsg: (count) =>
        `${count}명의 기록을 JSON 파일로 다운로드했습니다. (로컬 헬퍼 미실행 상태)`,
      restoreDoneTitle: '기록 복원 완료',
      restoreMergedMsg: (total, added, merged) =>
        `JSON에서 ${total}명을 불러왔습니다. (신규 ${added}명 추가, 기존 ${merged}명 병합)`,
      restoreCappedDetail: (shown) =>
        `현재 목록에 ${shown}명이 표시됩니다. (별명·태그 유저 영구 고정 + 최근 ${MAX_RECENT}명 유지)`,
      restoreNoEntriesMsg: '해당 JSON 파일에서 유효한 플레이어 기록을 찾지 못했습니다.',
      exportedAliasesMsg: (n) => `${n}개의 별명을 JSON 파일로 백업했습니다.`,
      okBtn: '확인',
      manageAliasesBtn: '별명 백업/관리',
      clearHistoryBtn: '기록 비우기',
      clearHistoryTitle: '기록 비우기',
      clearHistoryWarn:
        '만난 플레이어 목록의 기록이 모두 영구 삭제되며, 삭제 후에는 되돌릴 수 없습니다.',
      clearHistorySafeNote:
        '저장된 별명, Shadefall 태그, 기존 백업 JSON 파일은 그대로 유지됩니다.',
      clearHistorySafeNoteWithDel:
        '저장된 별명과 Shadefall 태그는 그대로 유지됩니다.',
      clearHistoryDeleteBackups: '로컬 백업 JSON 파일도 함께 영구 삭제',
      clearHistoryBackupsWarn:
        '경고: 저장된 자동·수동 백업 JSON 파일이 모두 영구 삭제되며 복구할 수 없습니다.',
      clearHistoryConfirmBtn: '기록 비우기',
      clearHistoryConfirmBothBtn: '기록 및 백업 영구 삭제',
      clearHistoryHelperOffline:
        '만난 플레이어 목록은 비워졌지만, 로컬 헬퍼가 실행 중이 아니어서 로컬 백업 JSON 파일은 삭제하지 못했습니다.',
      recentSearchPlaceholder: '별명, 닉네임, 이전 닉네임, 맵, SteamID64 검색...',
      filterAll: '전체',
      filterMarked: '태그 있음',
      filterAliased: '별명 있음',
      nextAutoBackup: (pending, size) => `다음 자동 백업까지: ${pending} / ${size}명`,
      lastBackup: (ts, batches, archive) =>
        `마지막 백업: ${ts} (${batches}회${archive ? `, 누적 ${archive}명` : ''})`,
      noBackupsYet: '아직 백업 전',
      noRecentToBackup: '백업할 플레이어 기록이 없습니다.',
      noMatchingPlayers: '검색 조건에 맞는 플레이어가 없습니다.',
      noRecordedPlayers:
        '아직 기록된 플레이어가 없습니다. 대시보드를 켜둔 상태로 매치에 입장하면 자동으로 기록됩니다.',
      inGameNameTitle: (name) => `인게임 닉네임: ${name}`,
      copySteamIdTitle: '클릭해서 SteamID64 복사',
      copiedSuffix: ' (복사됨)',
      prevNamesInline: (names) => `· 이전: ${names}`,
      prevNamesTitle: (names) => `이전 닉네임: ${names}`,
      marksBtn: '태그',
      marksEditTitle: '태그 수정 / 해제',
      marksAddTitle: '태그 추가',
      marksManageTitle: '태그 추가 / 해제 / 변경',
      aliasBtn: '별명',
      aliasEditOrRemoveTitle: '별명 수정 / 삭제',
      setAliasShort: '별명 설정',
      editAliasShort: '별명 수정',
      showMoreBtn: (n) => `더 보기 (${n}명 남음)`,
      menuManageAliases: 'Shadefall 별명 관리 (백업/복원)',
      menuOpenRecent: '만난 플레이어 목록 열기',
      menuToggleLang: 'UI 언어 전환',
    },
  };

  // --- Storage Helpers (GM_* storage with localStorage fallback) ---
  function gmGet(key, fallback) {
    try {
      if (typeof GM_getValue === 'function') {
        const v = GM_getValue(key, null);
        if (v != null) {
          if (typeof v === 'string') {
            try { return JSON.parse(v); } catch { return v; }
          }
          return v;
        }
      }
    } catch {}
    try {
      const ls = localStorage.getItem(key);
      if (ls != null) {
        try { return JSON.parse(ls); } catch { return ls; }
      }
    } catch {}
    return fallback;
  }

  function gmSet(key, value) {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, value);
    } catch {}
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  }

  function getLangMeta(code) {
    return LANGUAGES.find((l) => l.code === code) || LANGUAGES[0];
  }

  function detectInitialLang() {
    const saved = gmGet(LANG_KEY, null);
    if (saved && LANGUAGES.some((l) => l.code === saved)) return saved;
    const candidates = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || 'en'];
    for (const raw of candidates) {
      const lower = String(raw || '').toLowerCase();
      const hit = LANGUAGES.find((l) =>
        typeof l.match === 'function' ? l.match(lower) : lower === l.code || lower.startsWith(`${l.code}-`)
      );
      if (hit) return hit.code;
    }
    return LANGUAGES[0].code;
  }

  let LANG = detectInitialLang();

  function t(key, ...args) {
    const dict = I18N[LANG] || I18N.en;
    const val = dict[key] !== undefined ? dict[key] : I18N.en[key];
    return typeof val === 'function' ? val(...args) : val;
  }

  function setLanguage(code) {
    const next = getLangMeta(code).code;
    closePopover();
    if (next === LANG) return;
    LANG = next;
    gmSet(LANG_KEY, LANG);
    closeModal();
    refreshLocalizedChrome();
    applyAll(true);
    renderRecentView();
  }

  function cycleLanguage() {
    const idx = LANGUAGES.findIndex((l) => l.code === LANG);
    const next = LANGUAGES[(idx + 1) % LANGUAGES.length];
    setLanguage(next.code);
  }

  // --- Runtime State ---
  let CAPTURED_TOKEN = '';
  let SF_KINDS = [];
  let SF_MARKS_BY_ID = {};
  let SF_AVATARS_BY_ID = {};
  let MARKS_LOADED = false;
  let RECENT_FILTER = 'all'; // 'all' | 'marked' | 'aliased'
  let RECENT_QUERY = '';
  let RECENT_SHOWN = 100;
  let backupInFlight = false;
  let lastAutoBackupAttempt = 0;

  function loadAliases() {
    const raw = gmGet(ALIAS_KEY, {});
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    for (const [sid, val] of Object.entries(raw)) {
      if (!STEAM64_RE.test(sid)) continue;
      if (typeof val === 'string' && val.trim()) {
        out[sid] = { alias: val.trim(), lastName: '', avatar: '', updatedAt: 0 };
      } else if (val && typeof val === 'object' && typeof val.alias === 'string' && val.alias.trim()) {
        out[sid] = {
          alias: val.alias.trim(),
          lastName: typeof val.lastName === 'string' ? val.lastName : '',
          avatar: typeof val.avatar === 'string' ? val.avatar : '',
          updatedAt: Number(val.updatedAt) || 0,
        };
      }
    }
    return out;
  }

  function loadRecent() {
    const raw = gmGet(RECENT_KEY, {});
    if (!raw || typeof raw !== 'object') return {};
    const out = {};
    for (const [sid, v] of Object.entries(raw)) {
      if (!STEAM64_RE.test(sid) || !v || typeof v !== 'object') continue;
      out[sid] = {
        steam_id: sid,
        name: String(v.name || ''),
        prevNames: Array.isArray(v.prevNames) ? v.prevNames.slice(0, 5) : [],
        avatar: String(v.avatar || ''),
        lastSeen: Number(v.lastSeen) || 0,
        firstSeen: Number(v.firstSeen) || Number(v.lastSeen) || 0,
        lastMap: String(v.lastMap || ''),
        lastServer: String(v.lastServer || ''),
        team: String(v.team || ''),
        metCount: Number(v.metCount) || 1,
      };
    }
    return out;
  }

  let ALIASES = loadAliases();
  let RECENT = loadRecent();
  let PENDING_BACKUP = gmGet(RECENT_PENDING_KEY, {});
  if (!PENDING_BACKUP || typeof PENDING_BACKUP !== 'object' || Array.isArray(PENDING_BACKUP)) {
    PENDING_BACKUP = {};
  }
  let BACKUP_META = gmGet(RECENT_META_KEY, { lastBackupAt: 0, totalBatches: 0, totalArchive: 0 });
  if (!BACKUP_META || typeof BACKUP_META !== 'object') {
    BACKUP_META = { lastBackupAt: 0, totalBatches: 0, totalArchive: 0 };
  }
  let recentSaveTimer = 0;

  function syncAliasesToHelper() {
    try {
      origFetch(`${HELPER_BASE}/aliases`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ALIASES),
      }).catch(() => {});
    } catch {}
  }

  function saveAliases() {
    gmSet(ALIAS_KEY, ALIASES);
    syncAliasesToHelper();
  }

  function savePendingAndMeta() {
    gmSet(RECENT_PENDING_KEY, PENDING_BACKUP);
    gmSet(RECENT_META_KEY, BACKUP_META);
    updateBackupStatusLine();
  }

  async function flushRecentBackup(kind = 'batch', playersOverride = null) {
    if (backupInFlight) return null;
    const payload = playersOverride || PENDING_BACKUP;
    const count = Object.keys(payload).length;
    if (!count) return null;

    if (kind === 'batch') {
      const now = Date.now();
      if (now - lastAutoBackupAttempt < 60 * 1000) return null;
      lastAutoBackupAttempt = now;
    }

    backupInFlight = true;
    try {
      const res = await origFetch(`${HELPER_BASE}/recent-backup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, players: payload }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const result = await res.json();
      PENDING_BACKUP = {};
      BACKUP_META = {
        lastBackupAt: Date.now(),
        totalBatches: (Number(BACKUP_META.totalBatches) || 0) + 1,
        totalArchive: Number(result.totalCount) || BACKUP_META.totalArchive || 0,
      };
      savePendingAndMeta();
      return result;
    } catch {
      return null;
    } finally {
      backupInFlight = false;
    }
  }

  function maybeAutoBackupRecent() {
    // Initial seed: if 500+ players are already stored with no prior backup, export them as the first batch.
    if (!BACKUP_META.totalBatches && Object.keys(PENDING_BACKUP).length < BACKUP_BATCH_SIZE) {
      if (Object.keys(RECENT).length >= BACKUP_BATCH_SIZE) {
        PENDING_BACKUP = { ...RECENT, ...PENDING_BACKUP };
        savePendingAndMeta();
      }
    }
    if (Object.keys(PENDING_BACKUP).length >= BACKUP_BATCH_SIZE) {
      void flushRecentBackup('batch');
    }
  }

  async function runManualRecentBackup() {
    const count = Object.keys(RECENT).length;
    if (!count) {
      openNoticeModal({
        title: t('backupPopHead'),
        message: t('noRecentToBackup'),
        tone: 'warn',
      });
      return;
    }
    const result = await flushRecentBackup('manual', RECENT);
    if (result && result.ok) {
      openNoticeModal({
        title: t('backupDoneTitle'),
        message: t('backupSavedMsg', result.batchCount, result.totalCount),
        detail: result.file,
        tone: 'success',
      });
      return;
    }
    // Fall back to a direct browser download when the local helper is not running.
    const filename = `shadefall-recent-${new Date().toISOString().slice(0, 10)}_${count}p.json`;
    const blob = new Blob([JSON.stringify(RECENT, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    PENDING_BACKUP = {};
    BACKUP_META = {
      lastBackupAt: Date.now(),
      totalBatches: (Number(BACKUP_META.totalBatches) || 0) + 1,
      totalArchive: BACKUP_META.totalArchive || count,
    };
    savePendingAndMeta();
    openNoticeModal({
      title: t('backupDoneTitle'),
      message: t('backupDownloadedMsg', count),
      detail: filename,
      tone: 'success',
    });
  }

  function runImportRecentBackup() {
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.onchange = async () => {
      const file = picker.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const source =
          parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.players && typeof parsed.players === 'object'
            ? parsed.players
            : parsed;
        if (!source || typeof source !== 'object' || Array.isArray(source)) {
          throw new Error('invalid');
        }

        let added = 0;
        let merged = 0;
        for (const [sid, raw] of Object.entries(source)) {
          if (!STEAM64_RE.test(sid) || !raw || typeof raw !== 'object') continue;
          const incName = String(raw.name || '').trim();
          const incAvatar = String(raw.avatar || '').trim();
          const incMap = String(raw.lastMap || '').trim();
          const incFirst = Number(raw.firstSeen) || Number(raw.lastSeen) || Date.now();
          const incLast = Number(raw.lastSeen) || incFirst;
          const incMet = Math.max(1, Number(raw.metCount) || 1);
          const incPrev = Array.isArray(raw.prevNames) ? raw.prevNames.map(String).filter(Boolean) : [];

          const cur = RECENT[sid];
          if (!cur) {
            RECENT[sid] = {
              name: incName || sid,
              avatar: incAvatar,
              firstSeen: incFirst,
              lastSeen: incLast,
              lastMap: incMap,
              metCount: incMet,
              prevNames: incPrev.slice(0, 8),
            };
            added++;
          } else {
            const incomingIsNewer = incLast >= (Number(cur.lastSeen) || 0);
            const primaryName = incomingIsNewer ? (incName || cur.name) : (cur.name || incName);
            const otherName = incomingIsNewer ? cur.name : incName;
            const prevSet = new Set([...(cur.prevNames || []), ...incPrev]);
            if (otherName && otherName !== primaryName) prevSet.add(otherName);
            prevSet.delete(primaryName);
            RECENT[sid] = {
              name: primaryName,
              avatar: incomingIsNewer ? (incAvatar || cur.avatar || '') : (cur.avatar || incAvatar || ''),
              firstSeen: Math.min(Number(cur.firstSeen) || incFirst, incFirst),
              lastSeen: Math.max(Number(cur.lastSeen) || 0, incLast),
              lastMap: incomingIsNewer ? (incMap || cur.lastMap || '') : (cur.lastMap || incMap || ''),
              metCount: Math.max(Number(cur.metCount) || 1, incMet),
              prevNames: [...prevSet].slice(0, 8),
            };
            merged++;
          }
        }

        const totalLoaded = added + merged;
        if (!totalLoaded) {
          openNoticeModal({
            title: t('backupPopHead'),
            message: t('restoreNoEntriesMsg'),
            tone: 'warn',
          });
          return;
        }

        const beforePrune = Object.keys(RECENT).length;
        pruneRecentInPlace();
        const afterPrune = Object.keys(RECENT).length;
        gmSet(RECENT_KEY, RECENT);
        renderRecentView();
        updateRecentBadge();

        openNoticeModal({
          title: t('restoreDoneTitle'),
          message: t('restoreMergedMsg', totalLoaded, added, merged),
          detail: afterPrune < beforePrune ? t('restoreCappedDetail', afterPrune) : file.name,
          tone: 'success',
        });
      } catch {
        openNoticeModal({
          title: t('backupPopHead'),
          message: t('invalidJsonAlert'),
          tone: 'danger',
        });
      }
    };
    picker.click();
  }

  function isPinnedRecent(sid) {
    return !!getAlias(sid) || getUserMarks(sid).length > 0;
  }

  function pruneRecentInPlace() {
    if (!MARKS_LOADED) return;
    const pinned = [];
    const regular = [];
    for (const entry of Object.entries(RECENT)) {
      if (isPinnedRecent(entry[0])) pinned.push(entry);
      else regular.push(entry);
    }
    if (regular.length > MAX_RECENT) {
      regular.sort((a, b) => (b[1].lastSeen || 0) - (a[1].lastSeen || 0));
      RECENT = Object.fromEntries([...pinned, ...regular.slice(0, MAX_RECENT)]);
    }
  }

  function scheduleSaveRecent() {
    if (recentSaveTimer) return;
    recentSaveTimer = setTimeout(() => {
      recentSaveTimer = 0;
      pruneRecentInPlace();
      gmSet(RECENT_KEY, RECENT);
      savePendingAndMeta();
      maybeAutoBackupRecent();
    }, 1500);
  }

  function getPlayerAvatar(sid) {
    if (RECENT[sid]?.avatar) return RECENT[sid].avatar;
    if (ALIASES[sid]?.avatar) return ALIASES[sid].avatar;
    if (SF_AVATARS_BY_ID[sid]) return SF_AVATARS_BY_ID[sid];
    try {
      const arch = pageWin.MARK_ARCHIVE?.[sid];
      if (arch && arch.avatar) return String(arch.avatar);
    } catch {}
    return '';
  }

  function getAlias(steamId) {
    return ALIASES[steamId]?.alias || '';
  }

  function setAlias(steamId, alias, currentName = '') {
    const clean = alias.trim();
    if (!clean) {
      delete ALIASES[steamId];
    } else {
      ALIASES[steamId] = {
        alias: clean,
        lastName: currentName || ALIASES[steamId]?.lastName || RECENT[steamId]?.name || '',
        avatar: getPlayerAvatar(steamId),
        updatedAt: Date.now(),
      };
    }
    saveAliases();
    applyAll(true);
    renderRecentView();
  }

  // --- Shadefall API Hooks ---
  function extractTokenFromInit(init) {
    if (!init || !init.headers) return;
    const h = init.headers;
    if (typeof Headers !== 'undefined' && h instanceof Headers) {
      const tok = h.get('X-Shadefall-Token');
      if (tok) CAPTURED_TOKEN = tok;
    } else if (Array.isArray(h)) {
      for (const [k, v] of h) {
        if (String(k).toLowerCase() === 'x-shadefall-token' && v) CAPTURED_TOKEN = String(v);
      }
    } else if (typeof h === 'object') {
      for (const [k, v] of Object.entries(h)) {
        if (k.toLowerCase() === 'x-shadefall-token' && v) CAPTURED_TOKEN = String(v);
      }
    }
  }

  function ingestMarksPayload(data) {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data.kinds)) SF_KINDS = data.kinds;
    const map = {};
    const src = data.marks;
    if (Array.isArray(src)) {
      for (const m of src) {
        if (m && m.steam_id) (map[m.steam_id] ||= []).push(m);
      }
    } else if (src && typeof src === 'object') {
      for (const [sid, list] of Object.entries(src)) {
        if (Array.isArray(list)) map[sid] = list.map((m) => ({ steam_id: sid, ...m }));
      }
    }
    SF_MARKS_BY_ID = map;
    if (data.archive && typeof data.archive === 'object') {
      for (const [sid, info] of Object.entries(data.archive)) {
        if (STEAM64_RE.test(sid) && info && info.avatar) {
          SF_AVATARS_BY_ID[sid] = String(info.avatar);
        }
      }
    }
    MARKS_LOADED = true;
    scheduleApply();
    renderRecentView();
  }

  function ingestPlayersPayload(data) {
    if (!data || !data.connected) return;
    const now = Date.now();
    const mapName = data.match?.map || '';
    const serverAddr = data.match?.server || '';
    let changed = false;

    for (const side of ['blu', 'red']) {
      const list = Array.isArray(data[side]) ? data[side] : [];
      for (const p of list) {
        if (!p || p.bot || p.local_player) continue;
        const sid = String(p.steam_id || '');
        if (!STEAM64_RE.test(sid)) continue;

        const name = String(p.name || '').trim();
        const avatar = String(p.avatar || '');
        const prev = RECENT[sid];

        if (!prev) {
          RECENT[sid] = {
            steam_id: sid,
            name,
            prevNames: [],
            avatar,
            lastSeen: now,
            firstSeen: now,
            lastMap: mapName,
            lastServer: serverAddr,
            team: side,
            metCount: 1,
          };
          PENDING_BACKUP[sid] = RECENT[sid];
          changed = true;
        } else {
          const isNewMatch =
            (now - prev.lastSeen > 10 * 60 * 1000) ||
            (serverAddr && prev.lastServer && serverAddr !== prev.lastServer) ||
            (mapName && prev.lastMap && mapName !== prev.lastMap && now - prev.lastSeen > 60 * 1000);
          let updatedThisPlayer = false;

          if (name && prev.name && name !== prev.name) {
            if (!prev.prevNames.includes(prev.name)) {
              prev.prevNames.unshift(prev.name);
              if (prev.prevNames.length > 5) prev.prevNames.length = 5;
            }
            prev.name = name;
            updatedThisPlayer = true;
          } else if (name && !prev.name) {
            prev.name = name;
            updatedThisPlayer = true;
          }

          if (avatar && avatar !== prev.avatar) {
            prev.avatar = avatar;
            updatedThisPlayer = true;
          }
          if (mapName && mapName !== prev.lastMap) {
            prev.lastMap = mapName;
            updatedThisPlayer = true;
          }
          if (serverAddr && serverAddr !== prev.lastServer) {
            prev.lastServer = serverAddr;
            updatedThisPlayer = true;
          }
          if (side !== prev.team) {
            prev.team = side;
            updatedThisPlayer = true;
          }
          if (isNewMatch) {
            prev.metCount = (prev.metCount || 1) + 1;
            updatedThisPlayer = true;
          }
          if (now - prev.lastSeen > 30 * 1000) {
            prev.lastSeen = now;
            updatedThisPlayer = true;
          }
          if (updatedThisPlayer) {
            PENDING_BACKUP[sid] = prev;
            changed = true;
          }
        }
      }
    }

    if (changed) {
      scheduleSaveRecent();
      if (isRecentViewActive()) renderRecentView();
    }
  }

  const origFetch = pageWin.fetch.bind(pageWin);
  pageWin.fetch = function (input, init) {
    try { extractTokenFromInit(init); } catch {}
    const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
    const promise = origFetch(input, init);
    if (urlStr.includes('/api/marks') && (!init || !init.method || init.method.toUpperCase() === 'GET')) {
      promise.then((res) => {
        if (res && res.ok) res.clone().json().then(ingestMarksPayload).catch(() => {});
      }).catch(() => {});
    } else if (urlStr.includes('/api/players')) {
      promise.then((res) => {
        if (res && res.ok) res.clone().json().then(ingestPlayersPayload).catch(() => {});
      }).catch(() => {});
    }
    return promise;
  };

  async function sfApi(path, opts = {}) {
    if (typeof pageWin.api === 'function') {
      return pageWin.api(path, opts);
    }
    const headers = { ...(opts.headers || {}) };
    if (CAPTURED_TOKEN) headers['X-Shadefall-Token'] = CAPTURED_TOKEN;
    const r = await origFetch(path, { ...opts, headers });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  }

  async function refreshAllMarks() {
    const data = await sfApi('/api/marks');
    ingestMarksPayload(data);
    if (typeof pageWin.loadMarks === 'function') {
      try { await pageWin.loadMarks(); } catch {}
    }
    applyAll(true);
    renderRecentView();
  }

  function getUserMarks(steamId) {
    return (SF_MARKS_BY_ID[steamId] || []).filter((m) => !m.source || m.source === 'user');
  }

  function hasUserMark(steamId, kindId) {
    return getUserMarks(steamId).some((m) => m.kind_id === kindId);
  }

  async function togglePlayerMark(steamId, kindId) {
    await sfApi('/api/marks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ steam_id: steamId, kind_id: kindId }),
    });
    await refreshAllMarks();
  }

  async function movePlayerMark(steamId, fromKindId, toKindId) {
    if (fromKindId === toKindId) return;
    if (!hasUserMark(steamId, toKindId)) {
      await sfApi('/api/marks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steam_id: steamId, kind_id: toKindId }),
      });
    }
    if (fromKindId && hasUserMark(steamId, fromKindId)) {
      await sfApi('/api/marks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ steam_id: steamId, kind_id: fromKindId }),
      });
    }
    await refreshAllMarks();
  }

  // --- Utilities ---
  function fmtRelative(ms) {
    if (!ms) return '';
    const diff = Math.max(0, Date.now() - ms);
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return t('justNow');
    const min = Math.floor(sec / 60);
    if (min < 60) return t('minsAgo', min);
    const hr = Math.floor(min / 60);
    if (hr < 24) return t('hoursAgo', hr);
    const day = Math.floor(hr / 24);
    if (day < 7) return t('daysAgo', day);
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function initials(name) {
    const s = (name || '?').trim();
    return s.slice(0, 2).toUpperCase();
  }

  function isRecentViewActive() {
    return !!document.getElementById('view-recent')?.classList.contains('on');
  }

  function createMiniChip(kind) {
    const chip = document.createElement('span');
    chip.className = 'sf-mini-chip';
    chip.style.setProperty('--chip-col', kind.color || '#4c8dff');
    const dot = document.createElement('span');
    dot.className = 'dot';
    const lbl = document.createElement('span');
    lbl.textContent = kind.label;
    chip.append(dot, lbl);
    return chip;
  }

  // --- Styles ---
  function injectStyles() {
    if (document.getElementById('sf-powerup-styles')) return;
    const style = document.createElement('style');
    style.id = 'sf-powerup-styles';
    style.textContent = `
      /* Inline single-row layout: (Alias) (In-game name) (Marks) */
      .sf-name-line {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        height: 20px;
        line-height: 20px;
        overflow: hidden;
      }
      .sf-alias-main {
        color: var(--text-primary, #eef1f7);
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        flex: 0 1 auto;
        min-width: 0;
      }
      .sf-orig-inline {
        font-size: 11px;
        font-weight: 400;
        color: var(--text-secondary, #98a2b3);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        flex: 0 2 auto;
        min-width: 0;
        opacity: 0.82;
      }
      .sf-inline-chips {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .sf-mini-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 600;
        line-height: 1.35;
        background: color-mix(in srgb, var(--chip-col, #4c8dff) 18%, transparent);
        border: 1px solid color-mix(in srgb, var(--chip-col, #4c8dff) 45%, transparent);
        color: var(--text-primary, #eef1f7);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .sf-mini-chip .dot {
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: var(--chip-col, #4c8dff);
        flex-shrink: 0;
      }
      .sf-panel-name-wrap {
        display: flex;
        align-items: baseline;
        gap: 8px;
        flex-wrap: wrap;
      }
      .sf-panel-orig {
        font-size: 12px;
        font-weight: 400;
        color: var(--text-secondary, #98a2b3);
      }

      /* Roster row inline alias edit button */
      .player .pn {
        display: flex !important;
        align-items: center;
        gap: 5px;
        min-width: 0;
      }
      .sf-alias-edit-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 1px 5px;
        border: 1px solid transparent;
        border-radius: 4px;
        background: transparent;
        color: var(--text-tertiary, #7a8396);
        font-size: 11px;
        line-height: 1.2;
        cursor: pointer;
        opacity: 0;
        flex-shrink: 0;
        transition: opacity 120ms, color 120ms, border-color 120ms, background 120ms;
      }
      .player:hover .sf-alias-edit-btn,
      .player.is-open .sf-alias-edit-btn,
      .sf-alias-edit-btn:focus-visible {
        opacity: 1;
      }
      .sf-alias-edit-btn:hover {
        color: var(--text-primary, #eef1f7);
        border-color: var(--border-primary, #2e3440);
        background: rgba(255, 255, 255, 0.06);
      }

      /* Marks tab layout */
      .mk-player {
        flex-wrap: nowrap !important;
        gap: 8px !important;
      }
      .mk-pinfo {
        flex: 1 1 0 !important;
        min-width: 0 !important;
      }
      .mk-src {
        min-width: 0 !important;
      }
      .mk-when {
        min-width: 0 !important;
      }
      .pg-sec-head h3,
      .plist-group-head h4 {
        white-space: nowrap;
        word-break: keep-all;
        flex-shrink: 0;
      }
      .pg-sec-head .search-inline {
        min-width: 0;
        flex: 0 1 180px;
      }
      .sf-mk-actions {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .sf-mk-actions .btn,
      .sf-recent-actions .btn {
        height: 26px !important;
        padding: 0 6px !important;
        font-size: 11px !important;
        line-height: 1 !important;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        white-space: nowrap;
      }
      .sf-act-mark {
        width: 50px !important;
      }
      .sf-act-alias {
        width: 46px !important;
      }
      .sf-act-link {
        width: 28px !important;
        padding: 0 !important;
      }
      .sf-panel-alias-btn,
      .sf-panel-links-btn {
        min-width: 74px;
        text-align: center;
        white-space: nowrap;
      }
      .sf-btn-set {
        color: #93c5fd !important;
      }
      .mk-player .sf-mk-actions .btn {
        opacity: 0.72;
      }
      .mk-player:hover .sf-mk-actions .btn,
      .mk-player .sf-mk-actions .btn:focus-visible {
        opacity: 1;
      }

      /* Shared popovers (language picker, mark picker, and external profile links) */
      .sf-mark-pop {
        position: fixed;
        z-index: 100000;
        min-width: 230px;
        max-width: 300px;
        padding: 8px;
        border-radius: 8px;
        border: 1px solid var(--border-primary, #2c313c);
        background: var(--bg-secondary, #16181e);
        color: var(--text-primary, #eef1f7);
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.55);
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .sf-mark-pop-head {
        font-size: 11px;
        font-weight: 700;
        color: var(--text-tertiary, #7a8396);
        padding: 2px 6px 6px;
        border-bottom: 1px solid var(--border-primary, #2c313c);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sf-mark-pop-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .sf-mark-pop-toggle,
      .sf-pop-link {
        flex: 1;
        min-width: 0;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 8px;
        border: 1px solid transparent;
        border-radius: 6px;
        background: transparent;
        color: var(--text-primary, #eef1f7);
        font-size: 12px;
        font-weight: 600;
        text-align: left;
        text-decoration: none;
        cursor: pointer;
        transition: background 120ms, border-color 120ms, opacity 120ms;
      }
      .sf-mark-pop-toggle:disabled {
        opacity: 0.55;
        cursor: wait;
      }
      .sf-mark-pop-toggle:hover,
      .sf-pop-link:hover {
        background: rgba(255, 255, 255, 0.06);
      }
      .sf-mark-pop-toggle.active {
        background: rgba(255, 255, 255, 0.08);
        border-color: var(--border-primary, #2c313c);
      }
      .sf-mark-pop-toggle.active:hover {
        background: rgba(248, 113, 113, 0.14);
        border-color: rgba(248, 113, 113, 0.45);
      }
      .sf-mark-pop-toggle .sw {
        width: 9px;
        height: 9px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      .sf-mark-pop-toggle .lbl,
      .sf-pop-link .lbl {
        flex: 1;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sf-pop-link .ext {
        font-size: 11px;
        color: var(--text-tertiary, #7a8396);
        width: 14px;
        text-align: center;
      }
      .sf-pop-link:hover .ext {
        color: var(--text-primary, #eef1f7);
      }
      .sf-mark-pop-toggle .chk {
        font-size: 11px;
        color: #4ade80;
        width: 14px;
        text-align: center;
      }
      .sf-mark-pop-toggle.active .chk-del {
        display: none;
        font-size: 11px;
        color: #f87171;
        width: 14px;
        text-align: center;
      }
      .sf-mark-pop-toggle.active:hover .chk {
        display: none;
      }
      .sf-mark-pop-toggle.active:hover .chk-del {
        display: inline;
      }
      .sf-mark-pop-move {
        padding: 4px 7px;
        border-radius: 5px;
        border: 1px solid var(--border-primary, #2c313c);
        background: var(--bg-primary, #0f1116);
        color: var(--text-secondary, #98a2b3);
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .sf-mark-pop-move:hover {
        color: var(--text-primary, #eef1f7);
        border-color: #4c8dff;
      }
      .sf-lang-list {
        display: flex;
        flex-direction: column;
        gap: 2px;
        max-height: ${LANG_PICKER_MAX_VISIBLE * 32 + (LANG_PICKER_MAX_VISIBLE - 1) * 2}px;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: var(--border-primary, #2c313c) transparent;
      }
      .sf-lang-opt {
        width: 100%;
        height: 32px;
        flex-shrink: 0;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 8px;
        border: 1px solid transparent;
        border-radius: 6px;
        background: transparent;
        color: var(--text-primary, #eef1f7);
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        text-align: left;
        cursor: pointer;
        transition: background 120ms, border-color 120ms;
      }
      .sf-lang-opt:hover {
        background: rgba(255, 255, 255, 0.06);
      }
      .sf-lang-opt.active {
        background: rgba(76, 141, 255, 0.14);
        border-color: rgba(76, 141, 255, 0.42);
      }
      .sf-lang-opt .lbl {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sf-lang-opt .code {
        font-size: 10px;
        font-weight: 600;
        color: var(--text-tertiary, #7a8396);
        letter-spacing: 0.03em;
      }
      .sf-lang-opt .chk {
        font-size: 11px;
        color: #4ade80;
        width: 14px;
        text-align: center;
      }

      /* Recent Players tab (single-row layout with fixed metrics across locales) */
      .sf-recent-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      #sf-recent-sub {
        line-height: 19px;
        min-height: 38px;
      }
      #sf-backup-status {
        line-height: 16px;
        min-height: 16px;
      }
      .sf-recent-head-actions {
        display: flex;
        gap: 8px;
        align-items: center;
        flex-wrap: wrap;
      }
      .sf-recent-head-actions .btn {
        width: 120px;
        height: 28px;
        padding: 0 8px !important;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        line-height: 1;
        white-space: nowrap;
      }
      .sf-recent-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 14px;
        margin-bottom: 12px;
      }
      .sf-recent-search {
        flex: 1 1 200px;
        height: 34px;
        padding: 0 11px;
        box-sizing: border-box;
        border-radius: 6px;
        border: 1px solid var(--border-primary, #2c313c);
        background: var(--bg-secondary, #16181e);
        color: var(--text-primary, #eef1f7);
        font-size: 13px;
        line-height: 18px;
        outline: none;
      }
      .sf-recent-search:focus {
        border-color: #4c8dff;
      }
      .sf-recent-filters {
        display: flex;
        gap: 6px;
        flex-shrink: 0;
      }
      .sf-filter-pill {
        height: 34px;
        padding: 0 8px;
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 6px;
        border: 1px solid var(--border-primary, #2c313c);
        background: transparent;
        color: var(--text-secondary, #98a2b3);
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
      }
      .sf-filter-pill[data-filter="all"] {
        width: 52px;
      }
      .sf-filter-pill[data-filter="marked"] {
        width: 78px;
      }
      .sf-filter-pill[data-filter="aliased"] {
        width: 78px;
      }
      .sf-filter-pill.on {
        background: rgba(76, 141, 255, 0.16);
        border-color: #4c8dff;
        color: var(--text-primary, #eef1f7);
      }
      .sf-recent-list {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .sf-recent-row {
        display: flex;
        align-items: center;
        flex-wrap: nowrap;
        gap: 8px;
        min-height: 54px;
        padding: 8px 10px;
        box-sizing: border-box;
        border-radius: 8px;
        border: 1px solid transparent;
        transition: background 120ms, border-color 120ms;
      }
      .sf-recent-row:hover {
        background: var(--row-hover, rgba(255, 255, 255, 0.04));
        border-color: var(--border-primary, #2c313c);
      }
      .sf-recent-avatar {
        width: 34px;
        height: 34px;
        border-radius: 5px;
        overflow: hidden;
        background: var(--bg-secondary, #1d2028);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: 700;
        color: var(--text-secondary, #98a2b3);
        flex-shrink: 0;
      }
      .sf-recent-avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .sf-recent-info {
        flex: 1 1 0;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .sf-recent-sub-line {
        display: flex;
        align-items: center;
        gap: 6px;
        height: 16px;
        line-height: 16px;
        min-width: 0;
      }
      .sf-recent-pid {
        font-size: 11px;
        line-height: 16px;
        color: var(--text-tertiary, #7a8396);
        cursor: pointer;
        flex-shrink: 0;
      }
      .sf-recent-pid:hover {
        color: var(--text-primary, #eef1f7);
        text-decoration: underline;
      }
      .sf-recent-prev {
        font-size: 10px;
        line-height: 16px;
        color: var(--text-tertiary, #7a8396);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        min-width: 0;
      }
      .sf-recent-meta {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        justify-content: center;
        gap: 2px;
        min-width: 96px;
        font-size: 11px;
        line-height: 16px;
        color: var(--text-tertiary, #7a8396);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .sf-recent-actions {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .sidebar .nav-link,
      #sf-nav-lang {
        line-height: 20px;
      }
      #sf-nav-lang-label,
      #sf-nav-lang-badge,
      #sf-nav-recent-label {
        line-height: 20px;
      }
      .sf-nav-badge {
        margin-left: auto;
        font-size: 11px;
        color: var(--text-tertiary, #7a8396);
        font-variant-numeric: tabular-nums;
      }

      /* Modals */
      .sf-alias-overlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.62);
        backdrop-filter: blur(2px);
      }
      .sf-alias-dialog {
        width: min(440px, calc(100vw - 32px));
        max-height: calc(100vh - 48px);
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 18px;
        border-radius: 10px;
        border: 1px solid var(--border-primary, #2c313c);
        background: var(--bg-secondary, #16181e);
        color: var(--text-primary, #eef1f7);
        box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55);
        font-family: inherit;
      }
      .sf-alias-dialog.wide {
        width: min(580px, calc(100vw - 32px));
      }
      .sf-alias-dialog h3 {
        margin: 0;
        font-size: 15px;
        font-weight: 700;
      }
      .sf-alias-meta {
        font-size: 12px;
        color: var(--text-secondary, #98a2b3);
        line-height: 1.5;
      }
      .sf-alias-input {
        width: 100%;
        box-sizing: border-box;
        padding: 9px 11px;
        border-radius: 6px;
        border: 1px solid var(--border-primary, #2c313c);
        background: var(--bg-primary, #0f1116);
        color: var(--text-primary, #eef1f7);
        font-size: 14px;
        outline: none;
      }
      .sf-alias-input:focus {
        border-color: #4c8dff;
      }
      .sf-alias-actions {
        display: flex;
        justify-content: flex-end;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .sf-alias-actions .spacer {
        flex: 1;
      }
      .sf-alias-btn {
        padding: 6px 12px;
        border-radius: 6px;
        border: 1px solid var(--border-primary, #2c313c);
        background: var(--bg-primary, #0f1116);
        color: var(--text-primary, #eef1f7);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
      }
      .sf-alias-btn:hover {
        background: rgba(255, 255, 255, 0.08);
      }
      .sf-alias-btn.primary {
        background: #4c8dff;
        border-color: #4c8dff;
        color: #fff;
      }
      .sf-alias-btn.danger {
        color: #f87171;
        border-color: rgba(248, 113, 113, 0.35);
      }
      .sf-alias-btn.danger-solid {
        background: #dc2626;
        border-color: #dc2626;
        color: #fff;
      }
      .sf-alias-btn.danger-solid:hover {
        background: #b91c1c;
        border-color: #b91c1c;
      }
      .sf-warn-box {
        padding: 10px 12px;
        border-radius: 6px;
        border: 1px solid rgba(244, 184, 58, 0.35);
        background: rgba(244, 184, 58, 0.1);
        color: #f7d27a;
        font-size: 12px;
        line-height: 1.45;
      }
      .sf-warn-box.danger {
        border-color: rgba(248, 113, 113, 0.45);
        background: rgba(248, 113, 113, 0.12);
        color: #fca5a5;
      }
      .sf-warn-box.success {
        border-color: rgba(74, 222, 128, 0.4);
        background: rgba(74, 222, 128, 0.1);
        color: #86efac;
      }
      .sf-warn-box.info {
        border-color: rgba(76, 141, 255, 0.4);
        background: rgba(76, 141, 255, 0.1);
        color: #bfdbfe;
      }
      .sf-check-row {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        font-weight: 600;
        color: var(--text-primary, #eef1f7);
        cursor: pointer;
        user-select: none;
      }
      .sf-check-row input[type="checkbox"] {
        accent-color: #dc2626;
        width: 14px;
        height: 14px;
        cursor: pointer;
      }
      .sf-alias-list {
        overflow-y: auto;
        max-height: 360px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .sf-alias-item {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
        border-radius: 6px;
        border: 1px solid var(--border-primary, #2c313c);
        background: var(--bg-primary, #0f1116);
      }
      .sf-alias-avatar {
        width: 32px;
        height: 32px;
        border-radius: 5px;
        overflow: hidden;
        background: var(--bg-secondary, #1d2028);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: 700;
        color: var(--text-secondary, #98a2b3);
        flex-shrink: 0;
      }
      .sf-alias-avatar img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .sf-alias-item-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .sf-alias-item-name {
        font-size: 13px;
        font-weight: 700;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sf-alias-item-sub {
        font-size: 11px;
        color: var(--text-secondary, #98a2b3);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  // --- Shared Popover Lifecycle ---
  let activePopCleanup = null;

  function closePopover() {
    const old = document.getElementById('sf-mark-pop');
    if (old) old.remove();
    if (activePopCleanup) {
      activePopCleanup();
      activePopCleanup = null;
    }
  }

  function mountPopover(pop, anchorEl, opts = {}) {
    document.body.appendChild(pop);

    const r = anchorEl.getBoundingClientRect();
    if (opts.matchWidth) {
      const w = Math.max(180, Math.round(r.width));
      pop.style.minWidth = `${w}px`;
      pop.style.width = `${w}px`;
    }
    const pr = pop.getBoundingClientRect();
    let left = Math.min(r.left, window.innerWidth - pr.width - 12);
    left = Math.max(12, left);
    let top;
    if (opts.preferAbove) {
      top = r.top - pr.height - 6;
      if (top < 12) top = Math.min(window.innerHeight - pr.height - 12, r.bottom + 6);
    } else {
      top = r.bottom + 6;
      if (top + pr.height > window.innerHeight - 12) {
        top = Math.max(12, r.top - pr.height - 6);
      }
    }
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;

    const onDown = (e) => {
      if (!pop.contains(e.target) && !anchorEl.contains(e.target)) closePopover();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') closePopover();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    activePopCleanup = () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }

  // --- Popover 1: Language Picker (scrolls automatically beyond 4 locales) ---
  function openLangPopover(anchorEl) {
    const existing = document.getElementById('sf-mark-pop');
    if (existing && existing.dataset.popKey === 'lang') {
      closePopover();
      return;
    }
    closePopover();

    const pop = document.createElement('div');
    pop.id = 'sf-mark-pop';
    pop.className = 'sf-mark-pop';
    pop.dataset.popKey = 'lang';

    const head = document.createElement('div');
    head.className = 'sf-mark-pop-head';
    head.textContent = t('langPickerHead');
    pop.appendChild(head);

    const list = document.createElement('div');
    list.className = 'sf-lang-list';

    for (const item of LANGUAGES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sf-lang-opt' + (item.code === LANG ? ' active' : '');

      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      lbl.textContent = item.label;

      const code = document.createElement('span');
      code.className = 'code';
      code.textContent = item.short || item.code.toUpperCase();

      const chk = document.createElement('span');
      chk.className = 'chk';
      chk.textContent = item.code === LANG ? '✓' : '';

      btn.append(lbl, code, chk);
      btn.onclick = () => setLanguage(item.code);
      list.appendChild(btn);
    }

    pop.appendChild(list);
    mountPopover(pop, anchorEl, { preferAbove: true, matchWidth: true });
  }

  // --- Popover 1b: Recent Players Backup & Restore ---
  function openBackupPopover(anchorEl) {
    const existing = document.getElementById('sf-mark-pop');
    if (existing && existing.dataset.popKey === 'backup') {
      closePopover();
      return;
    }
    closePopover();

    const pop = document.createElement('div');
    pop.id = 'sf-mark-pop';
    pop.className = 'sf-mark-pop';
    pop.dataset.popKey = 'backup';

    const head = document.createElement('div');
    head.className = 'sf-mark-pop-head';
    head.textContent = t('backupPopHead');
    pop.appendChild(head);

    const makeItem = (label, onClick) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sf-lang-opt';
      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      lbl.textContent = label;
      btn.appendChild(lbl);
      btn.onclick = () => {
        closePopover();
        onClick();
      };
      return btn;
    };

    pop.append(
      makeItem(t('backupNowAction'), runManualRecentBackup),
      makeItem(t('restoreFromJsonAction'), runImportRecentBackup)
    );
    mountPopover(pop, anchorEl);
  }

  // --- Popover 2: External Profile Links ---
  function openLinksPopover(anchorEl, steamId, displayName) {
    const existing = document.getElementById('sf-mark-pop');
    if (existing && existing.dataset.popKey === `links:${steamId}`) {
      closePopover();
      return;
    }
    closePopover();

    const pop = document.createElement('div');
    pop.id = 'sf-mark-pop';
    pop.className = 'sf-mark-pop';
    pop.dataset.popKey = `links:${steamId}`;

    const head = document.createElement('div');
    head.className = 'sf-mark-pop-head';
    head.textContent = t('openProfileHead', displayName || steamId);
    pop.appendChild(head);

    const encId = encodeURIComponent(steamId);
    const targets = [
      { label: 'Shadefall Archive', url: `https://shadefall.net/archive/${encId}` },
      { label: 'Steam Community', url: `https://steamcommunity.com/profiles/${encId}` },
      { label: 'SteamHistory', url: `https://steamhistory.net/id/${encId}` },
    ];

    for (const target of targets) {
      const a = document.createElement('a');
      a.className = 'sf-pop-link';
      a.href = target.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';

      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      lbl.textContent = target.label;

      const ext = document.createElement('span');
      ext.className = 'ext';
      ext.textContent = '↗';

      a.append(lbl, ext);
      a.addEventListener('click', () => {
        setTimeout(closePopover, 0);
      });
      pop.appendChild(a);
    }

    mountPopover(pop, anchorEl);
  }

  // --- Popover 3: Add / Remove / Switch Marks ---
  async function openMarkPopover(anchorEl, steamId, displayName, currentKindId = null) {
    const existing = document.getElementById('sf-mark-pop');
    if (existing && existing.dataset.popKey === `marks:${steamId}`) {
      closePopover();
      return;
    }
    closePopover();

    if (!SF_KINDS.length) {
      try {
        const d = await sfApi('/api/marks');
        ingestMarksPayload(d);
      } catch {}
    }

    const pop = document.createElement('div');
    pop.id = 'sf-mark-pop';
    pop.className = 'sf-mark-pop';
    pop.dataset.popKey = `marks:${steamId}`;

    function buildContent() {
      pop.textContent = '';
      const head = document.createElement('div');
      head.className = 'sf-mark-pop-head';
      head.textContent = t('marksPopHead', displayName || steamId);
      pop.appendChild(head);

      if (!SF_KINDS.length) {
        const empty = document.createElement('div');
        empty.className = 'sf-alias-meta';
        empty.style.padding = '6px';
        empty.textContent = t('marksLoadErr');
        pop.appendChild(empty);
        return;
      }

      for (const k of SF_KINDS) {
        const has = hasUserMark(steamId, k.id);
        const row = document.createElement('div');
        row.className = 'sf-mark-pop-row';

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'sf-mark-pop-toggle' + (has ? ' active' : '');
        toggleBtn.title = has ? t('markRemoveTitle', k.label) : t('markAddTitle', k.label);

        const sw = document.createElement('span');
        sw.className = 'sw';
        sw.style.background = k.color || '#4c8dff';

        const lbl = document.createElement('span');
        lbl.className = 'lbl';
        lbl.textContent = k.label;

        const chk = document.createElement('span');
        chk.className = 'chk';
        chk.textContent = has ? '✓' : '+';

        toggleBtn.append(sw, lbl, chk);

        if (has) {
          const chkDel = document.createElement('span');
          chkDel.className = 'chk-del';
          chkDel.textContent = '✕';
          toggleBtn.appendChild(chkDel);
        }

        toggleBtn.onclick = async (e) => {
          e.stopPropagation();
          toggleBtn.disabled = true;
          chk.textContent = '…';
          try {
            await togglePlayerMark(steamId, k.id);
            buildContent();
          } catch {
            toggleBtn.disabled = false;
            chk.textContent = has ? '✓' : '+';
          }
        };
        row.appendChild(toggleBtn);

        if (currentKindId && k.id !== currentKindId && hasUserMark(steamId, currentKindId)) {
          const moveBtn = document.createElement('button');
          moveBtn.type = 'button';
          moveBtn.className = 'sf-mark-pop-move';
          moveBtn.title = t('switchTitle', k.label);
          moveBtn.textContent = t('switchBtn');
          moveBtn.onclick = async (e) => {
            e.stopPropagation();
            moveBtn.disabled = true;
            try {
              await movePlayerMark(steamId, currentKindId, k.id);
              closePopover();
            } catch {
              moveBtn.disabled = false;
            }
          };
          row.appendChild(moveBtn);
        }

        pop.appendChild(row);
      }
    }

    buildContent();
    mountPopover(pop, anchorEl);
  }

  // --- Modal: Edit Single Custom Alias ---
  function closeModal() {
    const old = document.getElementById('sf-alias-modal');
    if (old) old.remove();
  }

  function openAliasModal(steamId, currentName = '') {
    closePopover();
    closeModal();
    const existing = getAlias(steamId);

    const overlay = document.createElement('div');
    overlay.id = 'sf-alias-modal';
    overlay.className = 'sf-alias-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'sf-alias-dialog';

    const title = document.createElement('h3');
    title.textContent = existing ? t('editAliasTitle') : t('setAliasTitle');

    const meta = document.createElement('div');
    meta.className = 'sf-alias-meta';
    const shownName = currentName || RECENT[steamId]?.name || ALIASES[steamId]?.lastName || t('unknown');
    meta.textContent = t('aliasMeta', shownName, steamId);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'sf-alias-input';
    input.placeholder = t('aliasPlaceholder');
    input.maxLength = 64;
    input.value = existing;

    const actions = document.createElement('div');
    actions.className = 'sf-alias-actions';

    if (existing) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'sf-alias-btn danger';
      delBtn.textContent = t('removeAliasBtn');
      delBtn.onclick = () => {
        setAlias(steamId, '', currentName);
        closeModal();
      };
      actions.appendChild(delBtn);
    }

    const spacer = document.createElement('span');
    spacer.className = 'spacer';
    actions.appendChild(spacer);

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'sf-alias-btn';
    cancelBtn.textContent = t('cancelBtn');
    cancelBtn.onclick = closeModal;

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'sf-alias-btn primary';
    saveBtn.textContent = t('saveBtn');
    saveBtn.onclick = () => {
      setAlias(steamId, input.value, currentName);
      closeModal();
    };

    actions.append(cancelBtn, saveBtn);
    dialog.append(title, meta, input, actions);
    overlay.appendChild(dialog);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveBtn.click();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
    });

    document.body.appendChild(overlay);
    input.focus();
    input.select();
  }

  // --- Modal: Manage All Aliases / Export & Import JSON ---
  function openManagerModal() {
    closePopover();
    closeModal();

    const overlay = document.createElement('div');
    overlay.id = 'sf-alias-modal';
    overlay.className = 'sf-alias-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'sf-alias-dialog wide';

    const title = document.createElement('h3');
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'sf-alias-input';
    search.placeholder = t('manageAliasesSearch');

    const listEl = document.createElement('div');
    listEl.className = 'sf-alias-list';

    function renderList() {
      const q = search.value.trim().toLowerCase();
      listEl.textContent = '';
      const entries = Object.entries(ALIASES)
        .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
        .filter(([sid, v]) =>
          !q ||
          v.alias.toLowerCase().includes(q) ||
          (v.lastName || '').toLowerCase().includes(q) ||
          sid.includes(q)
        );

      title.textContent = t('manageAliasesTitle', Object.keys(ALIASES).length);

      if (!entries.length) {
        const empty = document.createElement('div');
        empty.className = 'sf-alias-meta';
        empty.textContent = q ? t('noMatchingAliases') : t('noSavedAliases');
        listEl.appendChild(empty);
        return;
      }

      for (const [sid, v] of entries) {
        const item = document.createElement('div');
        item.className = 'sf-alias-item';

        const av = document.createElement('div');
        av.className = 'sf-alias-avatar';
        const avatarUrl = getPlayerAvatar(sid);
        if (avatarUrl) {
          const img = document.createElement('img');
          img.src = avatarUrl;
          img.alt = '';
          img.onerror = () => { av.textContent = '?'; };
          av.appendChild(img);
        } else {
          av.textContent = '?';
        }

        const info = document.createElement('div');
        info.className = 'sf-alias-item-info';

        const main = document.createElement('div');
        main.className = 'sf-alias-item-name';
        main.textContent = v.alias;

        const sub = document.createElement('div');
        sub.className = 'sf-alias-item-sub';
        const recentName = RECENT[sid]?.name || v.lastName || '';
        sub.textContent = `${recentName ? recentName + ' · ' : ''}${sid}`;

        info.append(main, sub);

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'sf-alias-btn';
        editBtn.textContent = t('editBtn');
        editBtn.onclick = () => openAliasModal(sid, recentName);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'sf-alias-btn danger';
        delBtn.textContent = t('deleteBtn');
        delBtn.onclick = () => {
          setAlias(sid, '');
          renderList();
        };

        item.append(av, info, editBtn, delBtn);
        listEl.appendChild(item);
      }
    }

    search.addEventListener('input', renderList);

    const statusBanner = document.createElement('div');
    statusBanner.className = 'sf-warn-box';
    statusBanner.style.display = 'none';

    function showManagerStatus(text, tone = 'success') {
      statusBanner.className = `sf-warn-box ${tone}`;
      statusBanner.textContent = text;
      statusBanner.style.display = '';
    }

    const actions = document.createElement('div');
    actions.className = 'sf-alias-actions';

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'sf-alias-btn';
    exportBtn.textContent = t('exportJsonBtn');
    exportBtn.onclick = () => {
      const count = Object.keys(ALIASES).length;
      const blob = new Blob([JSON.stringify(ALIASES, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shadefall-aliases-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showManagerStatus(t('exportedAliasesMsg', count), 'success');
    };

    const importBtn = document.createElement('button');
    importBtn.type = 'button';
    importBtn.className = 'sf-alias-btn';
    importBtn.textContent = t('importJsonBtn');
    importBtn.onclick = () => {
      const picker = document.createElement('input');
      picker.type = 'file';
      picker.accept = '.json,application/json';
      picker.onchange = async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          let count = 0;
          for (const [sid, val] of Object.entries(parsed || {})) {
            if (!STEAM64_RE.test(sid)) continue;
            const alias = typeof val === 'string' ? val.trim() : (val?.alias || '').trim();
            if (!alias) continue;
            ALIASES[sid] = {
              alias,
              lastName: typeof val === 'object' && val.lastName ? val.lastName : (ALIASES[sid]?.lastName || ''),
              avatar: typeof val === 'object' && val.avatar ? val.avatar : getPlayerAvatar(sid),
              updatedAt: (typeof val === 'object' && Number(val.updatedAt)) || Date.now(),
            };
            count++;
          }
          saveAliases();
          applyAll(true);
          renderRecentView();
          renderList();
          showManagerStatus(t('importedAliasesAlert', count), 'success');
        } catch {
          showManagerStatus(t('invalidJsonAlert'), 'danger');
        }
      };
      picker.click();
    };

    const spacer = document.createElement('span');
    spacer.className = 'spacer';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sf-alias-btn primary';
    closeBtn.textContent = t('closeBtn');
    closeBtn.onclick = closeModal;

    actions.append(exportBtn, importBtn, spacer, closeBtn);
    dialog.append(title, search, listEl, statusBanner, actions);
    overlay.appendChild(dialog);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    document.body.appendChild(overlay);
    renderList();
    search.focus();
  }

  // --- Modal: Reusable In-App Notice (replaces all native browser alerts) ---
  function openNoticeModal({ title, message, detail = '', tone = 'info' }) {
    closeModal();
    closePopover();

    const overlay = document.createElement('div');
    overlay.id = 'sf-alias-modal';
    overlay.className = 'sf-alias-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'sf-alias-dialog';

    const h3 = document.createElement('h3');
    h3.textContent = title;

    const box = document.createElement('div');
    box.className = `sf-warn-box ${tone}`;
    box.textContent = message;

    dialog.append(h3, box);

    if (detail) {
      const meta = document.createElement('div');
      meta.className = 'sf-alias-meta';
      meta.textContent = detail;
      dialog.appendChild(meta);
    }

    const actions = document.createElement('div');
    actions.className = 'sf-alias-actions';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'sf-alias-btn primary';
    okBtn.textContent = t('okBtn');
    okBtn.onclick = closeModal;

    actions.appendChild(okBtn);
    dialog.appendChild(actions);
    overlay.appendChild(dialog);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') closeModal();
    });

    document.body.appendChild(overlay);
    okBtn.focus();
  }

  // --- Modal: Clear Recent History (with optional backup JSON deletion) ---
  function openClearHistoryModal() {
    closeModal();
    closePopover();

    const overlay = document.createElement('div');
    overlay.id = 'sf-alias-modal';
    overlay.className = 'sf-alias-overlay';

    const dialog = document.createElement('div');
    dialog.className = 'sf-alias-dialog';

    const title = document.createElement('h3');
    title.textContent = t('clearHistoryTitle');

    const warnBox = document.createElement('div');
    warnBox.className = 'sf-warn-box';
    warnBox.textContent = t('clearHistoryWarn');

    const safeNote = document.createElement('div');
    safeNote.className = 'sf-alias-meta';
    safeNote.textContent = t('clearHistorySafeNote');

    const checkRow = document.createElement('label');
    checkRow.className = 'sf-check-row';
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.checked = false;
    const checkLbl = document.createElement('span');
    checkLbl.textContent = t('clearHistoryDeleteBackups');
    checkRow.append(check, checkLbl);

    const dangerWarn = document.createElement('div');
    dangerWarn.className = 'sf-warn-box danger';
    dangerWarn.style.display = 'none';
    dangerWarn.textContent = t('clearHistoryBackupsWarn');

    const actions = document.createElement('div');
    actions.className = 'sf-alias-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'sf-alias-btn';
    cancelBtn.textContent = t('cancelBtn');
    cancelBtn.onclick = closeModal;

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'sf-alias-btn danger';
    confirmBtn.textContent = t('clearHistoryConfirmBtn');

    check.addEventListener('change', () => {
      const del = check.checked;
      dangerWarn.style.display = del ? '' : 'none';
      safeNote.textContent = del ? t('clearHistorySafeNoteWithDel') : t('clearHistorySafeNote');
      confirmBtn.className = del ? 'sf-alias-btn danger-solid' : 'sf-alias-btn danger';
      confirmBtn.textContent = del ? t('clearHistoryConfirmBothBtn') : t('clearHistoryConfirmBtn');
    });

    confirmBtn.onclick = async () => {
      const deleteBackups = check.checked;
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;

      RECENT = {};
      PENDING_BACKUP = {};
      gmSet(RECENT_KEY, RECENT);

      let helperOffline = false;
      if (deleteBackups) {
        try {
          const res = await origFetch(`${HELPER_BASE}/recent-backup/clear`, { method: 'POST' });
          if (res.ok) {
            BACKUP_META = { lastBackupAt: 0, totalBatches: 0, totalArchive: 0 };
          } else {
            helperOffline = true;
          }
        } catch {
          helperOffline = true;
        }
      }

      savePendingAndMeta();
      closeModal();
      renderRecentView();
      if (helperOffline) {
        openNoticeModal({
          title: t('clearHistoryTitle'),
          message: t('clearHistoryHelperOffline'),
          tone: 'warn',
        });
      }
    };

    actions.append(cancelBtn, confirmBtn);
    dialog.append(title, warnBox, safeNote, checkRow, dangerWarn, actions);
    overlay.appendChild(dialog);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) closeModal();
    });
    overlay.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    document.body.appendChild(overlay);
    cancelBtn.focus();
  }

  // --- Sidebar Controls (Language Picker & Recent Tab) + Recent View ---
  function refreshLocalizedChrome() {
    const langLabel = document.getElementById('sf-nav-lang-label');
    const langBadge = document.getElementById('sf-nav-lang-badge');
    const langBtn = document.getElementById('sf-nav-lang');
    if (langLabel) langLabel.textContent = t('langNavLabel');
    if (langBadge) langBadge.textContent = getLangMeta(LANG).badge;
    if (langBtn) langBtn.title = t('langToggleTitle');

    const recentNavLabel = document.getElementById('sf-nav-recent-label');
    if (recentNavLabel) recentNavLabel.textContent = t('recentNavLabel');

    const recentTitle = document.getElementById('sf-recent-title');
    if (recentTitle) recentTitle.textContent = t('recentTitle');

    const recentSub = document.getElementById('sf-recent-sub');
    if (recentSub) recentSub.textContent = t('recentSub');

    const backupBtn = document.getElementById('sf-btn-backup-recent');
    if (backupBtn) {
      backupBtn.textContent = t('backupRecentBtn');
      backupBtn.title = t('backupRecentTitle');
    }
    const manageBtn = document.getElementById('sf-btn-manage-aliases');
    if (manageBtn) manageBtn.textContent = t('manageAliasesBtn');

    const clearBtn = document.getElementById('sf-btn-clear-history');
    if (clearBtn) clearBtn.textContent = t('clearHistoryBtn');

    const search = document.getElementById('sf-recent-search');
    if (search) search.placeholder = t('recentSearchPlaceholder');

    const filterLabels = { all: t('filterAll'), marked: t('filterMarked'), aliased: t('filterAliased') };
    document.querySelectorAll('#view-recent .sf-filter-pill').forEach((p) => {
      if (filterLabels[p.dataset.filter]) p.textContent = filterLabels[p.dataset.filter];
    });

    updateBackupStatusLine();
  }

  function ensureRecentTab() {
    const marksNav = document.querySelector('.nav-link[data-view="marks"]');
    const settingsNav = document.querySelector('.nav-link[data-view="settings"]');
    const pageEl = document.getElementById('page');
    if (!marksNav || !pageEl) return;

    if (!document.getElementById('sf-nav-recent')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'sf-nav-recent';
      btn.className = 'nav-link';
      btn.innerHTML = `<span class="ico"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></svg></span><span id="sf-nav-recent-label"></span><span class="sf-nav-badge" id="sf-recent-badge"></span>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openRecentView();
      });
      marksNav.insertAdjacentElement('afterend', btn);
    }

    if (settingsNav && !document.getElementById('sf-nav-lang')) {
      const langBtn = document.createElement('button');
      langBtn.type = 'button';
      langBtn.id = 'sf-nav-lang';
      langBtn.className = 'nav-link';
      langBtn.title = t('langToggleTitle');
      langBtn.innerHTML = `<span class="ico"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M2 12h20"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/></svg></span><span id="sf-nav-lang-label"></span><span class="sf-nav-badge" id="sf-nav-lang-badge"></span>`;
      langBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openLangPopover(langBtn);
      });
      settingsNav.insertAdjacentElement('beforebegin', langBtn);
    }

    if (!document.getElementById('view-recent')) {
      const sec = document.createElement('section');
      sec.className = 'view';
      sec.id = 'view-recent';

      const head = document.createElement('div');
      head.className = 'sf-recent-head';

      const titleWrap = document.createElement('div');
      const h1 = document.createElement('h1');
      h1.id = 'sf-recent-title';
      h1.textContent = t('recentTitle');
      const sub = document.createElement('p');
      sub.id = 'sf-recent-sub';
      sub.className = 'sub';
      const backupStatus = document.createElement('p');
      backupStatus.id = 'sf-backup-status';
      backupStatus.className = 'sub';
      backupStatus.style.marginTop = '2px';
      backupStatus.style.fontSize = '11px';
      titleWrap.append(h1, sub, backupStatus);

      const headActions = document.createElement('div');
      headActions.className = 'sf-recent-head-actions';

      const backupRecentBtn = document.createElement('button');
      backupRecentBtn.type = 'button';
      backupRecentBtn.id = 'sf-btn-backup-recent';
      backupRecentBtn.className = 'btn ghost small';
      backupRecentBtn.onclick = (e) => {
        e.stopPropagation();
        openBackupPopover(backupRecentBtn);
      };

      const manageBtn = document.createElement('button');
      manageBtn.type = 'button';
      manageBtn.id = 'sf-btn-manage-aliases';
      manageBtn.className = 'btn ghost small';
      manageBtn.onclick = openManagerModal;

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.id = 'sf-btn-clear-history';
      clearBtn.className = 'btn ghost small';
      clearBtn.onclick = openClearHistoryModal;

      headActions.append(backupRecentBtn, manageBtn, clearBtn);
      head.append(titleWrap, headActions);

      const bar = document.createElement('div');
      bar.className = 'sf-recent-bar';

      const search = document.createElement('input');
      search.type = 'search';
      search.id = 'sf-recent-search';
      search.className = 'sf-recent-search';
      search.addEventListener('input', () => {
        RECENT_QUERY = search.value.trim().toLowerCase();
        RECENT_SHOWN = 100;
        renderRecentView();
      });

      const filters = document.createElement('div');
      filters.className = 'sf-recent-filters';
      for (const key of ['all', 'marked', 'aliased']) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'sf-filter-pill' + (key === RECENT_FILTER ? ' on' : '');
        pill.dataset.filter = key;
        pill.onclick = () => {
          RECENT_FILTER = key;
          RECENT_SHOWN = 100;
          filters.querySelectorAll('.sf-filter-pill').forEach((p) =>
            p.classList.toggle('on', p.dataset.filter === key)
          );
          renderRecentView();
        };
        filters.appendChild(pill);
      }

      bar.append(search, filters);

      const list = document.createElement('div');
      list.id = 'sf-recent-list';
      list.className = 'sf-recent-list';

      sec.append(head, bar, list);
      pageEl.appendChild(sec);
    }

    refreshLocalizedChrome();
    updateRecentBadge();
  }

  function openRecentView() {
    closePopover();
    document.querySelectorAll('.nav-link').forEach((x) => x.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('on'));
    const btn = document.getElementById('sf-nav-recent');
    const view = document.getElementById('view-recent');
    const pageEl = document.getElementById('page');
    if (btn) btn.classList.add('active');
    if (view) view.classList.add('on');
    if (pageEl) pageEl.classList.add('on');
    renderRecentView();
  }

  function updateBackupStatusLine() {
    const el = document.getElementById('sf-backup-status');
    if (!el) return;
    const pending = Object.keys(PENDING_BACKUP).length;
    const parts = [t('nextAutoBackup', pending, BACKUP_BATCH_SIZE)];
    if (BACKUP_META.lastBackupAt) {
      const d = new Date(BACKUP_META.lastBackupAt);
      const ts = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      parts.push(t('lastBackup', ts, Number(BACKUP_META.totalBatches) || 0, BACKUP_META.totalArchive || 0));
    } else {
      parts.push(t('noBackupsYet'));
    }
    el.textContent = parts.join(' · ');
  }

  function updateRecentBadge() {
    const badge = document.getElementById('sf-recent-badge');
    if (!badge) return;
    const count = Object.keys(RECENT).length;
    badge.textContent = count ? String(count) : '';
    updateBackupStatusLine();
  }

  function renderRecentView() {
    updateRecentBadge();
    const listEl = document.getElementById('sf-recent-list');
    if (!listEl || !isRecentViewActive()) return;

    const all = Object.values(RECENT).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
    const filtered = all.filter((p) => {
      const alias = getAlias(p.steam_id);
      const userMarks = getUserMarks(p.steam_id);
      if (RECENT_FILTER === 'marked' && userMarks.length === 0) return false;
      if (RECENT_FILTER === 'aliased' && !alias) return false;
      if (!RECENT_QUERY) return true;
      return (
        alias.toLowerCase().includes(RECENT_QUERY) ||
        (p.name || '').toLowerCase().includes(RECENT_QUERY) ||
        (p.prevNames || []).some((n) => n.toLowerCase().includes(RECENT_QUERY)) ||
        (p.lastMap || '').toLowerCase().includes(RECENT_QUERY) ||
        p.steam_id.includes(RECENT_QUERY)
      );
    });

    listEl.textContent = '';

    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = all.length ? t('noMatchingPlayers') : t('noRecordedPlayers');
      listEl.appendChild(empty);
      return;
    }

    const shown = filtered.slice(0, RECENT_SHOWN);
    for (const p of shown) {
      const row = document.createElement('div');
      row.className = 'sf-recent-row';

      const av = document.createElement('div');
      av.className = 'sf-recent-avatar';
      if (p.avatar) {
        const img = document.createElement('img');
        img.src = p.avatar;
        img.alt = '';
        img.onerror = () => { av.textContent = initials(p.name); };
        av.appendChild(img);
      } else {
        av.textContent = initials(p.name);
      }

      const info = document.createElement('div');
      info.className = 'sf-recent-info';

      // Line 1: (Alias) (In-game name) (Marks)
      const alias = getAlias(p.steam_id);
      const userMarks = getUserMarks(p.steam_id);

      const nameLine = document.createElement('div');
      nameLine.className = 'sf-name-line';

      const mainEl = document.createElement('span');
      mainEl.className = 'sf-alias-main';
      mainEl.textContent = alias || p.name || 'Unknown player';
      mainEl.title = alias ? `${alias} (${p.name})` : (p.name || '');
      nameLine.appendChild(mainEl);

      if (alias && p.name) {
        const origEl = document.createElement('span');
        origEl.className = 'sf-orig-inline';
        origEl.textContent = p.name;
        origEl.title = t('inGameNameTitle', p.name);
        nameLine.appendChild(origEl);
      }

      if (userMarks.length) {
        const chips = document.createElement('span');
        chips.className = 'sf-inline-chips';
        for (const m of userMarks) {
          const k = SF_KINDS.find((x) => x.id === m.kind_id);
          if (k) chips.appendChild(createMiniChip(k));
        }
        if (chips.childElementCount) nameLine.appendChild(chips);
      }

      info.appendChild(nameLine);

      // Line 2: SteamID64 and previously seen names
      const subLine = document.createElement('div');
      subLine.className = 'sf-recent-sub-line';

      const pid = document.createElement('span');
      pid.className = 'sf-recent-pid';
      pid.textContent = p.steam_id;
      pid.title = t('copySteamIdTitle');
      pid.onclick = () => {
        navigator.clipboard?.writeText(p.steam_id).then(() => {
          pid.textContent = `${p.steam_id}${t('copiedSuffix')}`;
          setTimeout(() => { pid.textContent = p.steam_id; }, 1200);
        }).catch(() => {});
      };
      subLine.appendChild(pid);

      if (p.prevNames && p.prevNames.length) {
        const joinedPrev = p.prevNames.join(', ');
        const prevEl = document.createElement('span');
        prevEl.className = 'sf-recent-prev';
        prevEl.textContent = t('prevNamesInline', joinedPrev);
        prevEl.title = t('prevNamesTitle', joinedPrev);
        subLine.appendChild(prevEl);
      }

      info.appendChild(subLine);

      const meta = document.createElement('div');
      meta.className = 'sf-recent-meta';
      const when = document.createElement('span');
      when.textContent = fmtRelative(p.lastSeen);
      when.title = p.lastSeen ? new Date(p.lastSeen).toLocaleString() : '';
      const mapLine = document.createElement('span');
      const bits = [];
      if (p.lastMap) bits.push(p.lastMap);
      if (p.metCount > 1) bits.push(t('metCount', p.metCount));
      mapLine.textContent = bits.join(' · ');
      meta.append(when, mapLine);

      const acts = document.createElement('div');
      acts.className = 'sf-recent-actions';

      const markBtn = document.createElement('button');
      markBtn.type = 'button';
      markBtn.className = 'btn ghost small sf-act-mark' + (userMarks.length ? ' sf-btn-set' : '');
      markBtn.textContent = t('marksBtn');
      markBtn.title = userMarks.length ? t('marksEditTitle') : t('marksAddTitle');
      markBtn.onclick = (e) => {
        e.stopPropagation();
        openMarkPopover(markBtn, p.steam_id, alias || p.name, null);
      };

      const aliasBtn = document.createElement('button');
      aliasBtn.type = 'button';
      aliasBtn.className = 'btn ghost small sf-act-alias' + (alias ? ' sf-btn-set' : '');
      aliasBtn.textContent = t('aliasBtn');
      aliasBtn.title = alias ? t('aliasEditOrRemoveTitle') : t('setAliasShort');
      aliasBtn.onclick = (e) => {
        e.stopPropagation();
        openAliasModal(p.steam_id, p.name);
      };

      const linksBtn = document.createElement('button');
      linksBtn.type = 'button';
      linksBtn.className = 'btn ghost small sf-act-link';
      linksBtn.textContent = '↗';
      linksBtn.title = t('openProfileTitle');
      linksBtn.onclick = (e) => {
        e.stopPropagation();
        openLinksPopover(linksBtn, p.steam_id, alias || p.name);
      };

      acts.append(markBtn, aliasBtn, linksBtn);
      row.append(av, info, meta, acts);
      listEl.appendChild(row);
    }

    if (filtered.length > shown.length) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'btn ghost small mk-more';
      more.textContent = t('showMoreBtn', filtered.length - shown.length);
      more.onclick = () => {
        RECENT_SHOWN += 100;
        renderRecentView();
      };
      listEl.appendChild(more);
    }
  }

  // --- DOM Patch 1: Live Playerlist Roster ---
  function extractOriginalRosterName(pn) {
    if (pn.dataset.sfOrigName !== undefined) return pn.dataset.sfOrigName;
    let text = '';
    for (const node of pn.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
    }
    const orig = (text || pn.getAttribute('title') || '').trim();
    pn.dataset.sfOrigName = orig;
    return orig;
  }

  function patchRosterRows(force = false) {
    const rows = document.querySelectorAll('.player[data-steam-id]');
    for (const row of rows) {
      if (row.classList.contains('bot')) continue;
      const steamId = row.dataset.steamId || '';
      if (!STEAM64_RE.test(steamId)) continue;

      const pinfo = row.querySelector('.pinfo');
      const pn = pinfo?.querySelector('.pn');
      if (!pinfo || !pn) continue;

      const origName = extractOriginalRosterName(pn);
      const alias = getAlias(steamId);
      const key = `${LANG}\0${alias}\0${origName}`;
      if (!force && row.dataset.sfAliasKey === key) continue;
      row.dataset.sfAliasKey = key;

      const oldSub = pinfo.querySelector(':scope > .sf-orig-sub');
      if (oldSub) oldSub.remove();

      const partyChip = pn.querySelector('.party-chip');
      pn.textContent = '';
      if (partyChip) pn.appendChild(partyChip);

      if (alias) {
        const mainSpan = document.createElement('span');
        mainSpan.className = 'sf-alias-main';
        mainSpan.textContent = alias;
        pn.appendChild(mainSpan);

        if (origName) {
          const origSpan = document.createElement('span');
          origSpan.className = 'sf-orig-inline';
          origSpan.textContent = origName;
          pn.appendChild(origSpan);
        }
        pn.title = `${alias} (${origName})`;
      } else {
        const mainSpan = document.createElement('span');
        mainSpan.className = 'sf-alias-main';
        mainSpan.style.fontWeight = '600';
        mainSpan.textContent = origName;
        pn.appendChild(mainSpan);
        pn.title = origName;
      }

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'sf-alias-edit-btn';
      editBtn.title = alias ? t('editAliasShort') : t('setAliasShort');
      editBtn.textContent = '✎';
      editBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openAliasModal(steamId, origName);
      });
      pn.appendChild(editBtn);
    }
  }

  // --- DOM Patch 2: Player Detail Panel (#info) ---
  function patchDetailPanel(force = false) {
    const info = document.getElementById('info');
    if (!info || !info.childElementCount) return;

    const archiveLink = info.querySelector('.info-controls a[href*="/archive/"]');
    const match = archiveLink?.getAttribute('href')?.match(/\/archive\/(\d{17})/);
    if (!match) return;
    const steamId = match[1];

    const infoName = info.querySelector('.info-name');
    const controls = info.querySelector('.info-controls');
    if (!infoName || !controls) return;

    if (infoName.dataset.sfOrigName === undefined) {
      infoName.dataset.sfOrigName = (infoName.textContent || '').trim();
    }
    const origName = infoName.dataset.sfOrigName;
    const alias = getAlias(steamId);
    const key = `${LANG}\0${steamId}\0${alias}\0${origName}`;
    if (!force && infoName.dataset.sfAliasKey === key) return;
    infoName.dataset.sfAliasKey = key;

    const oldSub = info.querySelector('.sf-panel-orig');
    if (oldSub && oldSub.parentElement !== infoName) oldSub.remove();

    infoName.textContent = '';
    if (alias) {
      infoName.classList.add('sf-panel-name-wrap');
      const m = document.createElement('span');
      m.textContent = alias;
      infoName.appendChild(m);
      if (origName) {
        const o = document.createElement('span');
        o.className = 'sf-panel-orig';
        o.textContent = origName;
        infoName.appendChild(o);
      }
      infoName.title = `${alias} (${origName})`;
    } else {
      infoName.classList.remove('sf-panel-name-wrap');
      infoName.textContent = origName;
      infoName.title = origName;
    }

    let linksBtn = controls.querySelector('.sf-panel-links-btn');
    if (!linksBtn) {
      linksBtn = document.createElement('button');
      linksBtn.type = 'button';
      linksBtn.className = 'ctl sf-panel-links-btn';
      controls.prepend(linksBtn);
    }
    linksBtn.textContent = t('profilesBtn');
    linksBtn.title = t('openProfileTitle');
    linksBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openLinksPopover(linksBtn, steamId, alias || origName);
    };

    let btn = controls.querySelector('.sf-panel-alias-btn');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctl sf-panel-alias-btn';
      controls.prepend(btn);
    }
    btn.textContent = alias ? t('editAliasShort') : t('setAliasShort');
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openAliasModal(steamId, origName);
    };
  }

  // --- DOM Patch 3: Marks Tab ---
  function patchMarksRows(force = false) {
    const rows = document.querySelectorAll('.mk-player');
    for (const row of rows) {
      const clearBtn = row.querySelector('[data-clear-mark]');
      const pidEl = row.querySelector('.pid');
      const steamId = (clearBtn?.dataset.clearMark || pidEl?.textContent || '').trim();
      const currentKindId = clearBtn?.dataset.kind || null;
      if (!STEAM64_RE.test(steamId)) continue;

      const pinfo = row.querySelector('.mk-pinfo');
      const pname = pinfo?.querySelector('.mk-pname');
      const nameSpan = pname?.querySelector('.n');
      if (!pinfo || !pname || !nameSpan) continue;

      if (nameSpan.dataset.sfOrigName === undefined) {
        nameSpan.dataset.sfOrigName = (nameSpan.textContent || '').trim();
        pname.dataset.sfWasUnknown = pname.classList.contains('unknown') ? '1' : '0';
      }
      const origName = nameSpan.dataset.sfOrigName;
      const alias = getAlias(steamId);
      const otherMarks = getUserMarks(steamId).filter((m) => m.kind_id !== currentKindId);
      const markSig = otherMarks.map((m) => m.kind_id).sort().join(',');
      const key = `${LANG}\0${alias}\0${origName}\0${currentKindId}\0${markSig}`;
      if (!force && row.dataset.sfAliasKey === key) continue;
      row.dataset.sfAliasKey = key;

      pinfo.querySelectorAll(':scope > .sf-orig-sub, :scope > .sf-mk-extra-chips').forEach((n) => n.remove());
      pname.querySelectorAll(':scope > .sf-orig-inline, :scope > .sf-inline-chips').forEach((n) => n.remove());

      if (alias) {
        nameSpan.textContent = alias;
        nameSpan.title = pname.dataset.sfWasUnknown === '1' ? alias : `${alias} (${origName})`;
        pname.classList.remove('unknown');

        if (origName && origName !== 'Unknown player') {
          const origEl = document.createElement('span');
          origEl.className = 'sf-orig-inline';
          origEl.textContent = origName;
          origEl.title = t('inGameNameTitle', origName);
          nameSpan.insertAdjacentElement('afterend', origEl);
        }
      } else {
        const displayOrig = pname.dataset.sfWasUnknown === '1' ? t('unknownPlayer') : origName;
        nameSpan.textContent = displayOrig;
        nameSpan.title = displayOrig;
        if (pname.dataset.sfWasUnknown === '1') pname.classList.add('unknown');
      }

      if (otherMarks.length) {
        const chips = document.createElement('span');
        chips.className = 'sf-inline-chips';
        for (const m of otherMarks) {
          const k = SF_KINDS.find((x) => x.id === m.kind_id);
          if (k) chips.appendChild(createMiniChip(k));
        }
        if (chips.childElementCount) pname.appendChild(chips);
      }

      let actWrap = row.querySelector(':scope > .sf-mk-actions');
      if (!actWrap) {
        actWrap = document.createElement('div');
        actWrap.className = 'sf-mk-actions';
        if (clearBtn) {
          clearBtn.insertAdjacentElement('beforebegin', actWrap);
        } else {
          row.appendChild(actWrap);
        }
      }
      actWrap.textContent = '';

      const markBtn = document.createElement('button');
      markBtn.type = 'button';
      markBtn.className = 'btn ghost small sf-act-mark';
      markBtn.textContent = t('marksBtn');
      markBtn.title = t('marksManageTitle');
      markBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openMarkPopover(markBtn, steamId, alias || origName, currentKindId);
      };

      const aliasBtn = document.createElement('button');
      aliasBtn.type = 'button';
      aliasBtn.className = 'btn ghost small sf-act-alias' + (alias ? ' sf-btn-set' : '');
      aliasBtn.textContent = t('aliasBtn');
      aliasBtn.title = alias ? t('aliasEditOrRemoveTitle') : t('setAliasShort');
      aliasBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openAliasModal(steamId, origName === 'Unknown player' ? '' : origName);
      };

      const linksBtn = document.createElement('button');
      linksBtn.type = 'button';
      linksBtn.className = 'btn ghost small sf-act-link';
      linksBtn.textContent = '↗';
      linksBtn.title = t('openProfileTitle');
      linksBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        openLinksPopover(linksBtn, steamId, alias || origName);
      };

      actWrap.append(markBtn, aliasBtn, linksBtn);
    }
  }

  // --- Built-in Shadefall UI Localization (Reversible EN <-> Locale Patch) ---
  // Translates Shadefall Companion's built-in DOM strings while preserving the original
  // English text/attributes in WeakMaps so switching back to English is lossless.
  // To support built-in UI translation for another locale, add a NATIVE_UI[code] entry.
  const NATIVE_UI = {
    ko: {
      exact: {
        // Link / account gate
        'Link this computer': '이 컴퓨터 연결',
        'Link it to your Shadefall account in your browser.': '브라우저에서 Shadefall 계정과 연결하세요.',
        'Link app': '앱 연결',
        'Opening Shadefall…': 'Shadefall 여는 중…',
        'linking failed': '연결에 실패했습니다',
        'Try again': '다시 시도',
        'Approve it in the browser window that opened.': '열린 브라우저 창에서 연결을 승인해 주세요.',
        'Open it again': '다시 열기',
        'the link expired': '연결 시간이 만료되었습니다',

        // Sidebar, status banner & toasts
        'No game detected': '감지된 게임 없음',
        'Marks': '태그',
        'Settings': '설정',
        'Sign out': '로그아웃',
        'Reconnecting to companion…': 'Companion에 다시 연결 중…',
        'Open Matches': '매치 기록 열기',
        "Don't show again": '다시 표시 안 함',
        'Close': '닫기',
        'You can report': '매치가 끝나면 Shadefall 매치 기록에서',
        'from the match in Matches once it ends.': '님을 신고할 수 있습니다.',

        // Playerlist view & status
        'This match is not being recorded.': '이 매치는 기록되고 있지 않습니다.',
        'This match is not being recorded: no demo is being written.': '이 매치는 기록되고 있지 않습니다: 데모 파일이 생성되지 않고 있습니다.',
        'This match is not being recorded: the console log is silent.': '이 매치는 기록되고 있지 않습니다: 콘솔 로그가 기록되지 않고 있습니다.',
        'Open setup': '설정 열기',
        'Waiting for game...': '게임 실행 대기 중...',
        'Team Fortress 2 needs': '먼저 Team Fortress 2',
        'setup': '초기 설정',
        'first.': '이 필요합니다.',
        'Team Fortress 2 is running': 'Team Fortress 2 실행 중',
        'Waiting for match...': '매치 입장 대기 중...',
        'Game is not supported.': '지원하지 않는 게임입니다.',
        'Not answering yet. Restart it if it was open before setup.': '아직 응답이 없습니다. 설정 전부터 게임이 켜져 있었다면 재시작해 주세요.',
        'No players.': '플레이어가 없습니다.',
        'Nobody matches that.': '일치하는 플레이어가 없습니다.',
        'In a match.': '매치 진행 중.',
        'Not connected to a game.': '게임에 연결되지 않았습니다.',
        'You': '나',
        'Also using Shadefall': 'Shadefall 사용자',

        // Player row tags & account status
        'bot': '봇',
        'new': '신규',
        'limited': '제한 계정',
        'vac': 'VAC',
        'game': '게임밴',
        'source': '소스밴',
        'cheater': '핵 유저',
        'GROUP': '그룹',
        'community': '커뮤니티',
        'status': '계정 상태',
        'unknown': '알 수 없음',
        'clean': '기록 없음',
        'banned': '밴',
        'active': '정상',
        'deleted': '삭제됨',

        // Player detail panel
        'open in new tab': '새 탭에서 열기',
        'close': '닫기',
        'Loading profile…': '프로필 불러오는 중…',
        'Nothing archived for this account yet.': '아직 이 계정에 기록된 아카이브 정보가 없습니다.',
        'copy': '복사',
        'copied': '복사됨',
        'Copy': '복사',
        'Copied': '복사됨',
        'Press Ctrl+C': 'Ctrl+C를 누르세요',
        'Profile': '프로필',
        'created': '계정 생성일',
        'history': '기록',
        'Your marks': '내 태그',
        'Automated marks': '자동 태그',
        'None yet': '아직 없음',
        'Add a mark': '태그 추가',
        'Every mark is already on this player. Add more kinds on the Marks page.': '이미 모든 태그가 적용되어 있습니다. 태그 페이지에서 새 종류를 추가할 수 있습니다.',

        // Reports, Fallen Anti Cheat, SourceBans & Friends cards
        'Reports': '신고 기록',
        'APPROVED': '승인됨',
        'PENDING': '검토 대기',
        'DENIED': '거절됨',
        'Approved': '승인됨',
        'Denied': '거절됨',
        'Open report →': '신고 보기 →',
        'Experimental': '실험적',
        'Low': '낮음',
        'Review': '검토 필요',
        'High': '높음',
        'no reason given': '사유 없음',
        "Group ban — reflects this community's stance, not direct cheating evidence.": '스팀 그룹 밴 — 직접적인 핵 증거가 아니라 해당 커뮤니티의 정책에 따른 차단입니다.',
        'Friends in this server': '이 서버에 함께 있는 친구',
        'Friend overview': '친구 요약',
        'VAC banned': '명 VAC 밴',
        'SourceBans listed': '명 SourceBans 등재',

        // Stats card, metric dropdown & tooltips
        'Stats': '통계',
        'Accuracy': '명중률',
        'Headshots': '헤드샷',
        'Headshot rate': '헤드샷 비율',
        'Reaction time': '반응 속도',
        'Time to damage': '첫 적중 시간',
        'Crosshair placement': '조준선 정밀도',
        'Crit rate': '치명타 비율',
        'Tracking': '트래킹 정확도',
        'Tracking accuracy': '트래킹 정확도',
        'Random crits': '랜덤 크리',
        'Crit timing': '치명타 명중률',
        'Solo-kill rate': '솔로 킬 비율',
        'Assist ratio': '어시스트 비율',
        'Assist rate': '어시스트 비율',
        'Multi-kill rate': '멀티 킬 비율',
        'Dmg dealt / taken': '가한 피해 / 받은 피해',
        'Damage dealt/taken': '가한 피해 / 받은 피해',
        'Global average': '전체 평균',
        'No accuracy yet — this player has not fired at a visible enemy in any recorded demo.': '명중률 기록 없음 — 기록된 데모에서 시야 내 적에게 사격한 기록이 없습니다.',
        'No kills yet with a weapon that can headshot.': '헤드샷 가능한 무기로 처치한 기록이 없습니다.',
        'No kills or deaths recorded yet.': '아직 기록된 킬/데스가 없습니다.',
        'No reactions measured yet — needs an enemy stepping into this player’s view in a recorded demo.': '측정된 반응 속도 없음 — 기록된 데모에서 적이 시야에 진입한 장면이 필요합니다.',
        'Share of hits that were crits.': '전체 명중 중 치명타 비율.',
        'Share of random-crit rolls that crit, against the green line for everyone. Player-total.': '랜덤 크리 판정 중 실제 치명타가 발동한 비율(초록 선은 전체 평균). 전체 누적 기준.',
        "Share of this player's random crits that hit. The marker is how often their ordinary shots hit with the same weapons. Player-total.": '이 플레이어의 랜덤 크리가 실제로 적중한 비율(기준선은 동일 무기의 일반 사격 명중률). 전체 누적 기준.',
        'Kills without an assister. Player-total across all classes.': '어시스트 없는 단독 처치 비율. 전체 병과 누적 기준.',
        'Ratio of damage dealt to damage taken. Baseline 1.0. Player-total.': '받은 피해 대비 가한 피해 비율(기준선 1.0). 전체 누적 기준.',

        // Automated mark explanations & sources
        'Community list': '커뮤니티 리스트',
        'Demo analysis': '데모 분석',
        'Demo analyser': '데모 분석기',
        'Statistics': '통계',
        'Confirmed report': '승인된 신고',
        'Report': '신고',
        'Program': '연결된 앱',
        'App': '앱',
        'Party': '파티',
        'Party rule': '파티 규칙',
        'pending': '대기 중',
        'Any one of': '다음 중 하나 이상 충족',
        'Your mark': '직접 지정한 태그',
        'From a playerlist you follow': '팔로우 중인 커뮤니티 리스트',
        'From the demo analyser, which the companion no longer runs': '데모 분석기에서 지정됨 (현재 Companion에서는 미실행)',
        'From the demo analyser, which the companion no longer runs.': '데모 분석기에서 지정됨 (현재 Companion에서는 미실행).',
        'Fallen Anti Cheat score reached a band you set': '설정한 Fallen Anti Cheat 점수 구간 도달',
        'Crossed a statistics threshold you set': '설정한 통계 기준치 초과',
        'A Shadefall report confirmed them as a cheater': 'Shadefall 신고에서 핵 유저로 확인됨',
        'Confirmed as a cheater by a Shadefall report': 'Shadefall 신고에서 핵 유저로 확인됨',
        'Made by a program you allowed': '허용된 외부 프로그램이 지정함',
        'Marked by a program you allowed': '허용된 외부 프로그램이 지정함',
        'In a party with somebody you marked': '태그된 플레이어와 같은 파티',
        'In a party with a player you marked': '태그된 플레이어와 같은 파티',
        'From a playerlist you follow. None of them names this player now.': '팔로우 중인 커뮤니티 리스트 출처 (현재 리스트에서는 제외됨).',
        'From one of your Fallen Anti Cheat bands.': '설정한 Fallen Anti Cheat 점수 구간 규칙에 의해 지정됨.',
        'From one of your stats rules.': '설정한 통계 규칙에 의해 지정됨.',
        'Your rule as it is now: this mark is older than the figures Shadefall keeps.': '현재 규칙 기준 표시: 이 태그는 Shadefall이 보관 중인 통계보다 이전에 지정되었습니다.',
        'lists this player as': '리스트에서 이 플레이어를 다음으로 분류:',
        ', a program you allowed, made this mark.': '(허용된 외부 프로그램)이 이 태그를 지정했습니다.',

        // Marks tab
        'Synced to your account.': '계정에 자동 동기화됩니다.',
        'Mark types': '태그 종류',
        'Search marked players…': '태그된 플레이어 검색…',
        'Search marked players': '태그된 플레이어 검색',
        'New mark type': '새 태그 추가',
        'Name, e.g. Suspicious': '이름 (예: 핵 의심)',
        'Name of the new mark type': '새 태그 이름',
        'Colour': '색상',
        'Add': '추가',
        'No mark types yet. Add one on the left.': '아직 태그가 없습니다. 왼쪽에서 추가해 보세요.',
        'Players': '플레이어',
        'Search the players with this mark': '이 태그가 붙은 플레이어 검색',
        'Searching every mark': '모든 태그에서 검색 중',
        'Nobody has this mark yet': '아직 이 태그가 붙은 플레이어가 없습니다',
        'Nobody has this mark yet.': '아직 이 태그가 붙은 플레이어가 없습니다.',
        'No matches.': '검색 결과가 없습니다.',
        'Change colour': '색상 변경',
        'Rename': '이름 변경',
        'Name of this mark': '태그 이름',
        'Remove': '삭제',
        'Click again to remove': '한 번 더 클릭하여 삭제',
        'Clear': '해제',
        'Unknown player': '알 수 없는 플레이어',
        'in this match': '현재 매치',
        'Announced in party chat': '파티 채팅 알림 사용',
        'Applied to players a Shadefall report confirmed': 'Shadefall 신고로 확인된 유저에 자동 적용',
        'Applied by a statistics threshold': '통계 기준치 도달 시 자동 적용',
        'You have 16 marks, the most there can be. Remove one first.': '태그는 최대 16개까지 만들 수 있습니다. 기존 태그를 먼저 삭제해 주세요.',
        'Too many changes to your marks this hour. Try again later.': '최근 1시간 동안 태그 변경 횟수가 너무 많습니다. 잠시 후 다시 시도해 주세요.',
        "Couldn't rename it. Try again.": '이름을 변경하지 못했습니다. 다시 시도해 주세요.',
        "Couldn't add it. Try again.": '태그를 추가하지 못했습니다. 다시 시도해 주세요.',

        // Marks -> Party chat & automated rules
        'Party chat': '파티 채팅',
        'When you join a match': '내가 매치에 입장할 때',
        'When they join': '해당 플레이어가 입장할 때',
        'When someone in your match gets this mark': '매치 내 플레이어에게 이 태그가 지정될 때',
        '· by you, a rule, or a program you allowed, which can add why': '· 본인, 자동 규칙, 또는 허용된 앱이 지정할 때 (사유 포함 가능)',
        'Mark automatically': '자동 태그 지정',
        'Confirmed by a report': '신고로 확인됨',
        'Players a Shadefall report confirmed get this mark when they join your match.': 'Shadefall 신고로 확인된 플레이어가 매치에 입장하면 이 태그가 자동으로 붙습니다.',
        'Linked to': '현재',
        'now. Turning it on here moves it.': '태그에 연결되어 있습니다. 여기서 켜면 연결이 이동됩니다.',
        'Partied with a marked player': '태그된 플레이어와 같은 파티',
        'Everyone in a party with a player you marked gets this mark when you play with them.': '태그된 플레이어와 같은 파티로 매치에 참여한 모든 유저에게 이 태그가 자동으로 붙습니다.',
        'Mark anyone in a party with a player marked': '다음 태그가 붙은 플레이어와 같은 파티인 유저를 자동 태그:',
        'The mark to look for': '기준 태그 선택',
        'Fallen Anti Cheat score': 'Fallen Anti Cheat 점수',
        'Chance the account cheats.': '해당 계정이 핵 유저일 확률입니다.',
        'Mark when the score is at least': '점수가 최소',
        'from at least': '이상이고, 분석된 매치가 최소',
        'analysed matches.': '판 이상일 때 자동 태그.',
        'Lowest score, percent': '최소 점수(%)',
        'Fewest analysed matches': '최소 분석 매치 수',
        'Same line as': '기준선이',
        ', which wins the tie.': '태그와 동일하여 해당 태그가 우선 적용됩니다.',
        'Not included in your plan.': '현재 플랜에는 포함되어 있지 않습니다.',
        'Player statistics': '플레이어 통계',
        'Archive statistics past your lines.': '아카이브 통계가 설정한 기준을 넘으면 자동 태그합니다.',
        'Mark when': '조건 중',
        'all': '모두',
        'any': '하나라도',
        'of these hold, from at least': '충족하고, 기록된 매치가 최소',
        'recorded matches:': '판 이상일 때 자동 태그:',
        'How many conditions must hold': '충족할 조건 수',
        'Fewest recorded matches': '최소 기록 매치 수',
        'No conditions yet.': '아직 설정된 조건이 없습니다.',
        '+ Add condition': '+ 조건 추가',
        'From baseline': '평균 기준',
        ': relative to the game-wide average.': ': 0이 아닌 게임 전체 평균을 기준점으로 계산합니다 (예: 평균 10% + 입력 50% = 60%).',
        'from baseline': '평균 기준',
        'from their own shots': '본인 일반 사격 기준',
        'Measure from the game-wide average rather than from zero': '0이 아니라 게임 전체 평균을 기준으로 측정',
        "Measure from this player's own normal-shot hit rate rather than from zero": '0이 아니라 이 플레이어의 일반 사격 명중률을 기준으로 측정',
        'Statistic': '통계 항목',
        'Comparison': '비교 연산자',
        'Value': '기준값',
        'Remove this condition': '이 조건 삭제',

        // Settings tab
        'Changes save immediately.': '변경 사항은 즉시 저장됩니다.',
        'Games': '게임',
        'Adds console access, recording and the console log to the launch options.': '콘솔 접근, 데모 녹화, 콘솔 로그 옵션을 게임 시작 옵션에 추가합니다.',
        'Set up · running': '설정 완료 · 실행 중',
        'Set up · start the game to use it': '설정 완료 · 게임을 실행하면 동작합니다',
        'Not set up yet': '아직 설정되지 않음',
        'Change setup': '설정 변경',
        'Set up': '설정하기',
        'Show your match on your Discord profile': 'Discord 프로필에 현재 매치 표시',
        'Server and map, while Discord is running.': 'Discord가 실행 중일 때 서버와 맵 정보를 표시합니다.',
        'Remind me to report players I mark as cheaters': '핵 유저로 태그한 플레이어 신고 알림',
        'A short notice pointing to Matches on Shadefall.': 'Shadefall 매치 기록으로 이동하는 간단한 알림을 표시합니다.',
        'Playerlists': '커뮤니티 리스트',
        'Follow community lists and link their attributes to your marks.': '커뮤니티 리스트를 팔로우하고 각 속성을 내 태그에 연결합니다.',
        'Following': '팔로우 중',
        'Browse': '둘러보기',
        'Search lists…': '리스트 검색…',
        'Search the marketplace': '리스트 검색',
        'Follow': '팔로우',
        'Following…': '팔로우 중…',
        'Unfollow': '언팔로우',
        'Unfollow and clear its marks': '언팔로우 및 관련 태그 해제',
        'Ignore': '무시',
        'Create a mark first.': '먼저 태그를 만들어 주세요.',
        'Link an attribute to start flagging players.': '플레이어를 표시하려면 속성을 태그에 연결해 주세요.',
        'No entries yet.': '아직 항목이 없습니다.',
        'Sample lists.': '샘플 리스트입니다.',
        'Not following any lists.': '팔로우 중인 리스트가 없습니다.',
        'Unavailable.': '현재 사용할 수 없습니다.',
        'Following every list.': '모든 리스트를 팔로우 중입니다.',
        'No lists yet.': '아직 리스트가 없습니다.',
        'The companion could not be reached.': 'Companion에 연결할 수 없습니다.',

        // Connected apps & consent modal
        'Connected apps': '연결된 앱',
        "Programs on this PC you let see your match and marks, or mark players for you. They go through the companion's sign-in and never see your password.": '이 PC에서 현재 매치와 태그를 조회하거나 대신 태그를 지정하도록 허용한 프로그램입니다. Companion 로그인을 거쳐 동작하며 비밀번호에는 접근할 수 없습니다.',
        'Connected now': '현재 연결됨',
        'Allowed': '허용됨',
        'No program is connected.': '연결된 프로그램이 없습니다.',
        'You have not allowed any application.': '허용한 애플리케이션이 없습니다.',
        'A program': '알 수 없는 프로그램',
        'A program on this PC': '이 PC의 프로그램',
        'Unnamed application': '이름 없는 앱',
        'Connected, not allowed yet': '연결됨 (아직 허용되지 않음)',
        'Reviewed': '검토 완료',
        'Reviewed by Shadefall': 'Shadefall 검토 완료',
        'Not reviewed': '미검토',
        'Not reviewed — only you as its developer or tester can use it': '미검토 — 개발자 또는 테스터 본인만 사용할 수 있습니다',
        'Revoked by Shadefall': 'Shadefall에 의해 철회됨',
        'Deleted by its developer': '개발자에 의해 삭제됨',
        'Revoke': '권한 취소',
        'Revoke access': '접근 권한 취소',
        'Keep': '유지',
        'Cancel': '취소',
        'Allow': '허용',
        'wants to:': '앱이 다음 권한을 요청합니다:',
        'See the players in your match': '현재 매치의 플레이어 목록 조회',
        'See your marks on the players in your match': '현재 매치 플레이어에 지정된 내 태그 조회',
        'Mark players in your current match': '현재 매치 플레이어에게 태그 지정',
        'Mark players from a match that ended within the hour': '1시간 이내에 종료된 매치의 플레이어에게 태그 지정',
        'See stats, Fallen, SourceBans and bans of the players in your match': '현재 매치 플레이어의 통계, Fallen, SourceBans 및 밴 기록 조회',
        "It acts through the companion's sign-in and never sees your password. An update to it asks you again. You can take its access away in Settings under Connected apps.": 'Companion 로그인을 통해 동작하며 비밀번호는 절대 전달되지 않습니다. 프로그램이 업데이트되면 다시 승인을 요청하며, 설정 → 연결된 앱에서 언제든 권한을 취소할 수 있습니다.',
        'It will ask you each time this program connects.': '이 프로그램이 연결할 때마다 매번 확인을 요청합니다.',
        'The companion could not tell exactly which program this is.': 'Companion이 이 프로그램의 정체를 정확히 식별하지 못했습니다.',
        'It will have to ask you again before connecting.': '다시 연결하려면 새로 승인을 요청해야 합니다.',

        // Team Fortress 2 setup modal
        'Team Fortress 2 setup': 'Team Fortress 2 설정',
        'Write the config file': '설정 파일(cfg) 생성',
        'Checking…': '확인 중…',
        'Removed.': '제거됨.',
        'Removing…': '제거 중…',
        'Write it again': '다시 생성',
        'Could not write the config file.': '설정 파일을 생성하지 못했습니다.',
        'Written and verified.': '생성 및 확인 완료.',
        'Written, but it did not read back right.': '파일은 생성되었으나 내용을 정상적으로 다시 읽지 못했습니다.',
        'Launch options': '시작 옵션',
        'Steam passes the flags, and shadefall.cfg runs.': 'Steam이 시작 옵션을 전달하고 shadefall.cfg가 정상 실행됩니다.',
        'It runs twice: from the launch options and from autoexec.cfg. Remove one.': '시작 옵션과 autoexec.cfg에서 두 번 실행되고 있습니다. 둘 중 하나를 제거해 주세요.',
        'Add to your launch options': '시작 옵션에 추가',
        'Steam → Team Fortress 2 → Properties → Launch Options. Add at the end:': 'Steam → Team Fortress 2 → 속성 → 시작 옵션 끝에 아래 내용을 추가하세요:',
        "That passes Steam's 256-character limit. Make room first.": 'Steam의 시작 옵션 256자 제한을 초과합니다. 먼저 공간을 확보해 주세요.',
        'Or, shorter, add only this:': '또는 더 짧게 아래 옵션만 추가하고:',
        'Or leave them as they are': '또는 기존 옵션은 그대로 두고',
        'and add this line to the end of': '아래 줄을 파일 끝에 추가하세요:',
        'Copy line': '줄 복사',
        'The flags are there, but nothing runs shadefall.cfg yet.': '시작 옵션은 설정되어 있지만 shadefall.cfg가 실행되지 않고 있습니다.',
        'Remove these old flags and their values:': '이전 시작 옵션과 값을 제거해 주세요:',
        'Restart Team Fortress 2': 'Team Fortress 2 재시작',
        'Running and writing its console log.': '실행 중이며 콘솔 로그가 정상 기록되고 있습니다.',
        'Launch options apply when the game starts. Restart it if it was open.': '시작 옵션은 게임 실행 시 적용됩니다. 게임이 켜져 있었다면 재시작해 주세요.',
        'shadefall.cfg is not running, so nothing is recorded. Finish step 2, then restart the game.': 'shadefall.cfg가 실행되지 않아 아무것도 기록되지 않습니다. 2단계를 완료한 뒤 게임을 재시작해 주세요.',
        'shadefall.cfg is not running yet. Finish step 2, then restart the game.': 'shadefall.cfg가 아직 실행되지 않았습니다. 2단계를 완료한 뒤 게임을 재시작해 주세요.',
        'The console log is off, so nothing is recorded. Something run after shadefall.cfg may turn': '콘솔 로그가 꺼져 있어 아무것도 기록되지 않습니다. shadefall.cfg 이후에 실행되는 설정이',
        'Remove config file': '설정 파일 제거',
        'Deletes shadefall.cfg.': 'shadefall.cfg 파일을 삭제합니다.',
      },
      patterns: [
        [/^(\d+)\s+bans$/, '$1회 밴'],
        [/^(\d+)\s*vac$/i, '$1 VAC'],
        [/^(\d+)\s*game$/i, '$1 게임밴'],
        [/^(\d+)\s*source$/i, '$1 소스밴'],
        [/^(\d+)\s+players?\s*·\s*built in$/, '$1명 · 기본 제공'],
        [/^Nobody has this mark yet\s*·\s*built in$/, '아직 이 태그가 붙은 플레이어가 없습니다 · 기본 제공'],
        [/^([\d,]+)\s+players?$/, '$1명'],
        [/^([\d,]+)\s+followers?$/, '팔로워 $1명'],
        [/^(\d+)\s+of\s+(\d+)$/, '$2명 중 $1명'],
        [/^Show\s+(\d+)\s+more$/, '$1명 더 보기'],
        [/^\+(\d+)\s+from playerlists\.$/, '커뮤니티 리스트에서 +$1명.'],
        [/^Remove and clear\s+(\d+)\s+players?$/, '삭제 및 $1명 태그 해제'],
        [/^Search\s+Cheater…$/i, '핵 유저 검색…'],
        [/^Search\s+(.+?)…$/, '$1 검색…'],
        [/^Change the colour of\s+(.+)$/, '$1 색상 변경'],
        [/^Clear\s+(.+?)\s+from\s+(.+)$/, '$2에서 $1 태그 해제'],
        [/^Remove\s+(.+)$/, '$1 제거'],
        [/^Chance of cheating\s*·\s*(\d+)\s+match(?:es)?$/, '핵 사용 확률 · $1매치'],
        [/^([\d,]+)\s+hrs logged$/, '기록 시간 $1시간'],
        [/^Approved\s+(.+)$/, '승인됨 ($1)'],
        [/^Denied\s+(.+)$/, '거절됨 ($1)'],
        [/^Submitted\s+(.+?)\s*·\s*awaiting review$/, '제출됨 ($1) · 검토 대기 중'],
        [/^Reported in\s+(.+)$/, '$1에서 신고됨'],
        [/^Ban applies to\s+(.+)$/, '$1에 적용된 밴'],
        [/^Over\s+(\d+)\s+games?$/, '총 $1게임 기준'],
        [/^Party\s+(\d+):\s+partied with everyone marked\s+(\d+)$/, '파티 $1: $2로 표시된 플레이어들과 같은 파티'],
        [/^In a party with\s+(.+)$/, '$1님과 같은 파티'],
        [/^Marked by\s+(.+)$/, '$1에 의해 지정됨'],
        [/^via\s+(.+)$/, '$1 경유'],
        [/^updated\s+(.+)$/, (m, rest) => `업데이트: ${translateNativeChunk(rest)}`],
        [/^connected\s+(.+)$/, (m, rest) => `연결됨: ${translateNativeChunk(rest)}`],
        [/^just now$/, '방금 전'],
        [/^never$/, '없음'],
        [/^(\d+)m ago$/, '$1분 전'],
        [/^(\d+)h ago$/, '$1시간 전'],
        [/^(\d+)d ago$/, '$1일 전'],
        [/^Cancels in\s+(\d+:\d+)$/, '$1 후 자동 취소'],
        [/^That did not work \(HTTP (\d+)\)\.$/, '요청에 실패했습니다 (HTTP $1).'],
        [/^Could not reach the companion \((.+)\)$/, 'Companion에 연결할 수 없습니다 ($1)'],
        [/^Could not start:\s*(.+)$/, '시작하지 못했습니다: $1'],
        [/^Also remove the\s+([\d,]+)\s+marks?\s+it made$/, '이 앱이 지정한 태그 $1개도 함께 삭제'],
        [/^Mark for\s+(.+)$/, '$1에 연결할 태그'],
        [/^No answer to the password within (\d+)\s*s\.$/, '$1초 내에 비밀번호 응답이 없습니다.'],
        [/^Only (.+?) so far: a rough figure until there are (\d+)/, '현재 표본 $1: $2회 이상 기록되기 전까지는 참고용 수치입니다'],
        [/^(.+):\s*from (\d+)%$/, '$1: $2% 이상'],
      ],
    },
  };

  // Never translate user-generated content (nicknames, aliases, custom tag names, paths, ban reasons)
  // or elements already localized by our own script.
  const NATIVE_SKIP_TEXT_SELECTOR = [
    '#view-recent',
    '#sf-alias-modal',
    '#sf-mark-pop',
    '#sf-nav-recent',
    '#sf-nav-lang',
    '.sf-panel-alias-btn',
    '.sf-panel-links-btn',
    '.sf-mk-actions',
    '.sf-alias-edit-btn',
    '.sf-inline-chips',
    '.sf-orig-inline',
    '.sf-panel-orig',
    'script',
    'style',
    'code',
    'pre',
    '.pn',
    '.mk-pname .n',
    '.info-name',
    '.sfr-name',
    '.sb-reason',
    '.sb-name',
    '.sb-server',
    '#lists-following .plist-title',
    '#lists-following .plist-desc',
    '#lists-browse .plist-title',
    '#lists-browse .plist-desc',
    '.plist-by',
    '.mk-kind:not(#new-kind-toggle) .mk-kind-name',
    '.step-path',
    '#who .name',
    '.pid',
    '.role-chip .lbl',
    '.role-pop button',
    '.tag.mark',
    '.party-chip',
    '.consent-program-file',
    '.consent-program-path',
    '#consent-title',
    '.consent-desc',
    'select[data-link-list] option:not([value=""])',
    'select[data-party-kind] option',
  ].join(', ');

  const NATIVE_SKIP_ATTR_SELECTOR = [
    '#view-recent',
    '#sf-alias-modal',
    '#sf-mark-pop',
    '#sf-nav-recent',
    '#sf-nav-lang',
    '.sf-panel-alias-btn',
    '.sf-panel-links-btn',
    '.sf-mk-actions',
    '.sf-alias-edit-btn',
    '.sf-inline-chips',
    '.sf-orig-inline',
    '.sf-panel-orig',
    '.pn',
    '.info-name',
    '.sfr-name',
    '#who .name',
  ].join(', ');

  const ORIG_TEXT = new WeakMap();
  const LAST_SET_TEXT = new WeakMap();
  const ORIG_ATTR = new WeakMap();
  const LAST_SET_ATTR = new WeakMap();
  let nativeEverLocalized = false;

  function translateNativeChunk(core, el) {
    const table = NATIVE_UI[LANG];
    if (!table || !core) return core;

    // Contextual disambiguation for strings whose meaning depends on UI location.
    if (LANG === 'ko') {
      if (core === 'Playerlist') {
        return el?.closest?.('.nav-link[data-view="players"]') ? '현재 매치' : '커뮤니티 리스트';
      }
      if ((core === 'match' || core === 'matches') && el?.closest?.('.stat-meta')) {
        return '매치';
      }
      if (core === 'as' && el?.closest?.('.sb-sub')) {
        return '당시 닉네임:';
      }
      if (core === 'by' && el?.closest?.('.consent-by')) {
        return '개발자:';
      }
      if (core === 'off.' && el?.closest?.('.step-desc')) {
        return '설정을 끄고 있을 수 있습니다.';
      }
      if (el?.closest?.('.plist-attr, .plist-attr-chip')) {
        const attrMap = {
          cheater: '핵 유저',
          exploiter: '악용 유저',
          racist: '혐오 발언',
          suspicious: '의심',
          bot: '봇',
        };
        const hit = attrMap[core.toLowerCase()];
        if (hit) return hit;
      }
      // Split multi-scope descriptions in Connected Apps (e.g. "Scope A · Scope B")
      if (core.includes(' · ') && el?.closest?.('#apps-authorized .plist-desc')) {
        return core
          .split(' · ')
          .map((part) => table.exact[part] || part)
          .join(' · ');
      }
    }

    if (table.exact[core] !== undefined) return table.exact[core];
    for (const [rx, rep] of table.patterns) {
      if (rx.test(core)) {
        return typeof rep === 'function' ? core.replace(rx, rep) : core.replace(rx, rep);
      }
    }
    return core;
  }

  function translateNativeRaw(orig, el) {
    if (!orig || !orig.trim()) return orig;
    const m = orig.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!m) return orig;
    const [, lead, body, trail] = m;
    const normalized = body.replace(/\s+/g, ' ');
    const translated = translateNativeChunk(normalized, el);
    if (translated === normalized) return orig;
    return `${lead}${translated}${trail}`;
  }

  function localizeNativeDom(force = false) {
    if (!document.body) return;
    const active = !!NATIVE_UI[LANG];
    if (!active && !nativeEverLocalized && !force) return;
    if (active) nativeEverLocalized = true;

    // 1. Localize or restore eligible text nodes
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const parent = node.parentElement;
      if (!parent || parent.closest(NATIVE_SKIP_TEXT_SELECTOR)) continue;
      const cur = node.nodeValue;
      if (!cur || !cur.trim()) continue;

      if (!ORIG_TEXT.has(node) || (LAST_SET_TEXT.has(node) && cur !== LAST_SET_TEXT.get(node))) {
        ORIG_TEXT.set(node, cur);
      }
      const orig = ORIG_TEXT.get(node);
      const target = active ? translateNativeRaw(orig, parent) : orig;
      if (cur !== target) {
        node.nodeValue = target;
        LAST_SET_TEXT.set(node, target);
      }
    }

    // 2. Localize or restore eligible attributes (placeholder, title, aria-label)
    const attrs = ['placeholder', 'title', 'aria-label'];
    const els = document.body.querySelectorAll('[placeholder], [title], [aria-label]');
    for (const el of els) {
      if (el.closest(NATIVE_SKIP_ATTR_SELECTOR)) continue;
      let origMap = ORIG_ATTR.get(el);
      let lastMap = LAST_SET_ATTR.get(el);
      for (const attr of attrs) {
        if (!el.hasAttribute(attr)) continue;
        const cur = el.getAttribute(attr);
        if (!cur || !cur.trim()) continue;

        if (!origMap) { origMap = {}; ORIG_ATTR.set(el, origMap); }
        if (!lastMap) { lastMap = {}; LAST_SET_ATTR.set(el, lastMap); }

        if (!(attr in origMap) || (attr in lastMap && cur !== lastMap[attr])) {
          origMap[attr] = cur;
        }
        const orig = origMap[attr];
        const target = active ? translateNativeRaw(orig, el) : orig;
        if (cur !== target) {
          el.setAttribute(attr, target);
          lastMap[attr] = target;
        }
      }
    }
  }

  // --- Apply All & MutationObserver ---
  let isApplying = false;
  let rafScheduled = false;

  function applyAll(force = false) {
    if (isApplying || !document.body) return;
    isApplying = true;
    try {
      injectStyles();
      ensureRecentTab();
      patchRosterRows(force);
      patchDetailPanel(force);
      patchMarksRows(force);
      localizeNativeDom(force);
    } finally {
      isApplying = false;
    }
  }

  function scheduleApply() {
    if (rafScheduled || isApplying) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      applyAll(false);
    });
  }

  function init() {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand(t('menuManageAliases'), openManagerModal);
      GM_registerMenuCommand(t('menuOpenRecent'), openRecentView);
      GM_registerMenuCommand(t('menuToggleLang'), cycleLanguage);
    }

    applyAll(true);
    syncAliasesToHelper();
    maybeAutoBackupRecent();

    setTimeout(() => {
      if (!SF_KINDS.length) {
        sfApi('/api/marks').then(ingestMarksPayload).catch(() => {});
      }
    }, 800);

    const observer = new MutationObserver((mutations) => {
      if (isApplying) return;
      for (const m of mutations) {
        const el = m.target?.nodeType === 1 ? m.target : m.target?.parentElement;
        if (el?.closest?.('#sf-alias-modal, #sf-mark-pop, #view-recent')) continue;
        scheduleApply();
        break;
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label'],
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
