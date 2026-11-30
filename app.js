/**
 * BAIM 330 Kaggle Tracker - Frontend Application Logic
 * Supports both Live Python Backend and Static GitHub Pages deployment.
 */

// Application State
let currentTab = 'leaderboard';
let adminToken = localStorage.getItem('baim330_admin_token') || null;
let allTeams = [];
let historyChartInstance = null;
let heroChartInstance = null;
let isStaticMode = window.location.hostname.includes('github.io') || window.location.protocol === 'file:';
let staticCache = null;

// Color Palette for teams
const TEAM_COLORS = [
  { border: '#0d9488', bg: 'rgba(13, 148, 136, 0.15)' },  // Teal
  { border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)' },  // Amber
  { border: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.15)' },  // Purple
  { border: '#ec4899', bg: 'rgba(236, 72, 153, 0.15)' },  // Pink
  { border: '#06b6d4', bg: 'rgba(6, 182, 212, 0.15)' },   // Cyan
];
const INSTRUCTOR_COLOR = { border: '#1e3a8a', bg: 'rgba(30, 58, 138, 0.15)' }; // Navy Blue

// Initialization
document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) {
    lucide.createIcons();
  }
  checkAdminVisibility();
  updateAuthUI();
  refreshData();
  loadAdminSettings();
  loadTeamsList();
  initObnoxiousMode();

  // If on GitHub Pages, adjust indicator
  if (isStaticMode) {
    const hint = document.getElementById('credentials-source-hint');
    if (hint) {
      hint.textContent = 'Hosted on GitHub Pages (Public Classroom View)';
    }
  }

  // Polling: Auto-refresh leaderboard every 60 seconds
  setInterval(() => {
    if (currentTab === 'leaderboard') {
      loadLeaderboard(false);
    }
  }, 60000);
});

// Admin visibility control
// Hides all admin buttons & tabs on the public GitHub Pages site by default
function checkAdminVisibility() {
  const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const hasSecretParam = window.location.search.includes('admin') || window.location.hash.includes('admin');

  const adminElements = document.querySelectorAll('.admin-ui-element');
  if (isLocal || hasSecretParam) {
    adminElements.forEach(el => el.classList.remove('hidden'));
    if (hasSecretParam) {
      setTimeout(() => switchTab('admin'), 100);
    }
  } else {
    adminElements.forEach(el => el.classList.add('hidden'));
    if (currentTab === 'admin') {
      switchTab('leaderboard');
    }
  }
}

// Toast notification helper
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = document.createElement('div');
  const bgColors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    info: 'bg-slate-900 text-white',
    warning: 'bg-amber-600 text-white'
  };

  toast.className = `${bgColors[type] || bgColors.info} px-4 py-3 rounded-xl shadow-xl flex items-center space-x-2 text-sm font-medium animate-fadeIn transition-all pointer-events-auto`;
  toast.innerHTML = `
    <span>${message}</span>
    <button onclick="this.parentElement.remove()" class="ml-2 text-white/80 hover:text-white">&times;</button>
  `;

  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 4000);
}

// Public Refresh (available to anyone on the main screen)
async function triggerPublicRefresh() {
  const btn = document.getElementById('btn-public-refresh');
  const icon = document.getElementById('public-refresh-icon');
  const text = document.getElementById('public-refresh-text');

  if (icon) icon.classList.add('animate-spin-custom');
  if (text) text.textContent = 'Fetching...';
  if (btn) btn.disabled = true;

  try {
    showToast('Fetching latest submissions from Kaggle...', 'info');

    let res = null;
    try {
      res = await fetch('/api/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
    } catch (netErr) {
      // Might be running in static mode on GitHub Pages
    }

    if (res && res.ok) {
      const data = await res.json();
      showToast(data.message || 'Scores updated successfully from Kaggle!', 'success');
      refreshData();
    } else {
      // On static GitHub Pages, bust cache and refresh view
      staticCache = null;
      await refreshData();
      showToast('Standings refreshed.', 'success');
    }
  } catch (err) {
    showToast('Refresh error: ' + err.message, 'warning');
  } finally {
    if (icon) icon.classList.remove('animate-spin-custom');
    if (text) text.textContent = 'Fetch Kaggle';
    if (btn) btn.disabled = false;
    if (window.lucide) lucide.createIcons();
  }
}

// Tab Switching
function switchTab(tabName) {
  currentTab = tabName;

  const tabs = ['leaderboard', 'history', 'admin'];
  tabs.forEach(t => {
    const el = document.getElementById(`tab-${t}`);
    if (el) {
      if (t === tabName) {
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    }
  });

  // Nav buttons highlight (Desktop)
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.classList.remove('bg-amber-500', 'text-slate-950', 'shadow');
    btn.classList.add('text-slate-300');
  });

  const activeBtn = document.getElementById(`nav-tab-${tabName}`);
  if (activeBtn) {
    activeBtn.classList.add('bg-amber-500', 'text-slate-950', 'shadow');
    activeBtn.classList.remove('text-slate-300');
  }

  if (tabName === 'history') {
    loadHistory();
  } else if (tabName === 'admin') {
    if (!adminToken && !isStaticMode) {
      openModal('modal-login');
    } else {
      loadTeamsList();
      loadAdminSettings();
    }
  } else if (tabName === 'leaderboard') {
    loadLeaderboard();
  }

  if (window.lucide) lucide.createIcons();
}

// Refresh all views
function refreshData() {
  loadLeaderboard();
  loadHistory();
}

// Fetch helper that falls back to static JSON on GitHub Pages
async function fetchStaticOrApi(endpoint) {
  if (!isStaticMode) {
    try {
      const res = await fetch(endpoint);
      if (res.ok) {
        return await res.json();
      }
    } catch (e) {
      // Backend not running, switch to static mode
      isStaticMode = true;
    }
  }

  // Load from static data/leaderboard.json
  if (!staticCache) {
    try {
      const res = await fetch('data/leaderboard.json?v=' + Date.now());
      if (res.ok) {
        staticCache = await res.json();
      }
    } catch (err) {
      console.warn('Could not load static JSON:', err);
    }
  }

  if (staticCache) {
    if (endpoint === '/api/leaderboard') {
      return {
        competition_id: staticCache.competition_id,
        last_sync: staticCache.last_sync,
        total_teams: staticCache.total_teams,
        winner: staticCache.winner,
        phase1: staticCache.phase1,
        phases: staticCache.phases,
        standings: staticCache.standings
      };
    } else if (endpoint === '/api/history') {
      return staticCache.history || { series: [], snapshots: [] };
    } else if (endpoint === '/api/teams') {
      return { teams: staticCache.teams || [] };
    } else if (endpoint === '/api/admin/settings') {
      return {
        competition_id: staticCache.competition_id,
        kaggle_configured: true,
        kaggle_username: 'Instructor',
        credentials_source: 'GitHub Repository'
      };
    }
  }

  return null;
}

// -------------------------------------------------------------
// LEADERBOARD & WINNER SPOTLIGHT
// -------------------------------------------------------------
async function loadLeaderboard(showToastNotification = false) {
  try {
    const data = await fetchStaticOrApi('/api/leaderboard');
    if (!data) return;
    
    // Update last sync time
    const syncTimeEl = document.getElementById('last-sync-time');
    if (syncTimeEl) {
      syncTimeEl.textContent = data.last_sync || 'Not yet synced';
    }

    renderWinnerAndBenchmark(data);
    renderPhasesBannerAndGrid(data.phases || (data.phase1 ? [data.phase1] : []), data.winner);
    renderLeaderboardTable(data.standings, data.phase1);

    if (showToastNotification) {
      showToast('Leaderboard standings updated.', 'success');
    }
  } catch (err) {
    console.error('Error loading leaderboard:', err);
  }
}

// -------------------------------------------------------------
// MULTI-PHASE COUNTDOWN & WINNERS ANNOUNCEMENT
// -------------------------------------------------------------
let phase1Timer = null;
const PHASE1_DEADLINE = new Date("2026-11-12T08:00:00-05:00");
let _autoFinalizeTriggered = false;

function renderPhasesBannerAndGrid(phases, currentWinner) {
  const banner = document.getElementById('phase1-banner');
  const grid = document.getElementById('phases-grid');
  const now = new Date();

  const phaseList = Array.isArray(phases) && phases.length > 0 ? phases : [];
  const activePhase = phaseList.find(p => !p.is_completed && new Date(p.deadline) > now);

  // Auto-trigger finalize endpoint if any past phase is not yet locked in DB
  const hasDueUnfinalized = phaseList.some(p => !p.is_completed && new Date(p.deadline) <= now);
  if (!isStaticMode && hasDueUnfinalized && !_autoFinalizeTriggered) {
    _autoFinalizeTriggered = true;
    fetch('/api/phases/finalize', { method: 'POST' })
      .then(() => loadLeaderboard())
      .catch(() => {});
  }

  if (banner) {
    const bannerIcon = document.getElementById('phase1-banner-icon');
    const tag = document.getElementById('phase1-tag');
    const subtag = document.getElementById('phase1-subtag');
    const headline = document.getElementById('phase1-headline');
    const subtext = document.getElementById('phase1-subtext');
    const actionArea = document.getElementById('phase1-action-area');

    if (activePhase) {
      // ⏳ Active Phase Countdown State
      banner.className = "w-full rounded-2xl p-4 sm:p-5 shadow-lg border transition-all duration-300 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border-amber-400/40 text-white";

      if (bannerIcon) {
        bannerIcon.className = "w-12 h-12 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center font-bold shadow-md flex-shrink-0";
        bannerIcon.innerHTML = `<i data-lucide="timer" class="w-6 h-6"></i>`;
      }
      if (tag) {
        tag.className = "text-[11px] font-black uppercase tracking-wider bg-amber-400 text-slate-950 px-2.5 py-0.5 rounded-full shadow";
        tag.textContent = `${activePhase.name} Sprint`;
      }
      if (subtag) {
        subtag.className = "text-xs text-amber-200/90 font-medium";
        subtag.textContent = `Closes ${activePhase.deadline_text}`;
      }
      if (headline) {
        headline.className = "text-lg sm:text-xl font-black text-white mt-1 tracking-tight";
        headline.textContent = `${activePhase.name} Concludes ${activePhase.short_date || activePhase.deadline_text}`;
      }
      if (subtext) {
        subtext.className = "text-xs text-slate-300 mt-0.5";
        subtext.textContent = `Official Kaggle snapshot will be captured at ${activePhase.short_date || activePhase.deadline_text} to crown the ${activePhase.name} Winner.`;
      }
      startPhaseCountdown(new Date(activePhase.deadline));
    } else {
      // 🏆 All Phases Concluded
      const lastPhase = phaseList[phaseList.length - 1];
      const winner = (lastPhase && lastPhase.winner_name)
        ? {
            name: lastPhase.winner_name,
            members: lastPhase.winner_members,
            best_score: lastPhase.winner_score,
            kaggle_rank: lastPhase.winner_rank,
          }
        : currentWinner;

      banner.className = "w-full rounded-2xl p-5 shadow-2xl border-2 border-amber-300 transition-all duration-300 bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-950 animate-fadeIn";
      if (bannerIcon) {
        bannerIcon.className = "w-14 h-14 rounded-2xl bg-slate-950 text-amber-400 flex items-center justify-center font-bold shadow-lg flex-shrink-0 text-2xl";
        bannerIcon.innerHTML = `<i data-lucide="trophy" class="w-8 h-8 text-amber-400"></i>`;
      }
      if (tag) {
        tag.className = "text-xs font-black uppercase tracking-wider bg-slate-950 text-amber-400 px-3 py-1 rounded-full shadow flex items-center gap-1.5";
        tag.innerHTML = `<i data-lucide="award" class="w-3.5 h-3.5"></i><span>All Phases Concluded — Final Champion!</span>`;
      }
      if (subtag && lastPhase) {
        subtag.className = "text-xs text-slate-900 font-bold";
        subtag.textContent = `Locked at ${lastPhase.deadline_text}`;
      }
      if (headline && winner) {
        headline.className = "text-2xl sm:text-3xl font-black text-slate-950 mt-1.5 tracking-tight flex items-center gap-2";
        headline.innerHTML = `<span>🏆 Final Champion: ${escapeHtml(winner.name)}!</span>`;
      }
      if (subtext && winner) {
        const scoreStr = winner.best_score ? Number(winner.best_score).toFixed(5) : '--';
        const rankStr = winner.kaggle_rank ? `#${winner.kaggle_rank.toLocaleString()}` : '';
        subtext.className = "text-xs sm:text-sm text-slate-900 font-semibold mt-1";
        subtext.textContent = `Congratulations to ${winner.members || winner.name} for finishing in 1st Place with ${scoreStr} RMSE ${rankStr ? `(Kaggle Global Rank ${rankStr})` : ''}!`;
      }
      if (actionArea) {
        actionArea.innerHTML = `
          <div class="flex items-center space-x-2 bg-slate-950 text-amber-400 font-black px-4 py-2.5 rounded-xl shadow-lg border border-amber-300/40 text-sm">
            <i data-lucide="crown" class="w-5 h-5 text-amber-400"></i>
            <span>Grand Champion</span>
          </div>
        `;
      }
      if (phase1Timer) {
        clearInterval(phase1Timer);
        phase1Timer = null;
      }
    }
  }

  // Render 4-Phase Winners Grid
  if (grid && phaseList.length > 0) {
    grid.innerHTML = phaseList.map(p => {
      const deadlineDt = new Date(p.deadline);
      const isDone = Boolean(p.is_completed) || (now >= deadlineDt && Boolean(p.winner_name));
      const isActive = activePhase && activePhase.phase_number === p.phase_number;

      if (isDone) {
        const scoreStr = p.winner_score != null ? Number(p.winner_score).toFixed(5) : '--';
        const subsStr = p.winner_submissions != null ? `${p.winner_submissions} submissions` : '-- submissions';
        return `
          <div class="rounded-xl p-4 border-2 border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-50/70 shadow-sm flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-2 mb-2">
                <span class="text-[11px] font-black uppercase tracking-wider bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full">${escapeHtml(p.name)}</span>
                <span class="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                  <i data-lucide="check-circle-2" class="w-3 h-3"></i> Concluded
                </span>
              </div>
              <p class="text-[11px] text-slate-500 font-medium mb-2">${escapeHtml(p.short_date || p.deadline_text)}</p>
              <div class="flex items-center gap-1.5 text-slate-900 font-black text-base leading-tight">
                <span>🏆</span>
                <span class="truncate">${escapeHtml(p.winner_name || '--')}</span>
              </div>
              ${p.winner_members ? `<p class="text-[11px] text-slate-600 mt-0.5 truncate">${escapeHtml(p.winner_members)}</p>` : ''}
            </div>
            <div class="mt-3 pt-2.5 border-t border-amber-200/80 flex items-center justify-between text-xs">
              <div>
                <span class="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">Best Score</span>
                <span class="font-mono font-black text-slate-900">${scoreStr}</span>
              </div>
              <div class="text-right">
                <span class="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">Submissions</span>
                <span class="font-bold text-slate-800">${subsStr}</span>
              </div>
            </div>
          </div>
        `;
      } else if (isActive) {
        const leadName = currentWinner ? currentWinner.name : 'Pending';
        const leadScore = currentWinner && currentWinner.best_score != null ? Number(currentWinner.best_score).toFixed(5) : '--';
        const leadSubs = currentWinner && currentWinner.submission_count != null ? `${currentWinner.submission_count} submissions` : '-- submissions';
        return `
          <div class="rounded-xl p-4 border-2 border-indigo-400 bg-gradient-to-br from-indigo-50/70 to-slate-50 shadow-sm flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-2 mb-2">
                <span class="text-[11px] font-black uppercase tracking-wider bg-indigo-600 text-white px-2 py-0.5 rounded-full">${escapeHtml(p.name)}</span>
                <span class="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-100 px-2 py-0.5 rounded-full">
                  <i data-lucide="timer" class="w-3 h-3"></i> Active
                </span>
              </div>
              <p class="text-[11px] text-slate-500 font-medium mb-2">${escapeHtml(p.short_date || p.deadline_text)}</p>
              <div class="text-[10px] uppercase tracking-wider text-indigo-600 font-bold">Currently Leading</div>
              <div class="text-slate-900 font-extrabold text-sm leading-tight truncate mt-0.5">${escapeHtml(leadName)}</div>
            </div>
            <div class="mt-3 pt-2.5 border-t border-indigo-200/70 flex items-center justify-between text-xs">
              <div>
                <span class="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">Best Score</span>
                <span class="font-mono font-bold text-slate-800">${leadScore}</span>
              </div>
              <div class="text-right">
                <span class="text-[10px] uppercase tracking-wider text-slate-500 block font-semibold">Submissions</span>
                <span class="font-semibold text-slate-700">${leadSubs}</span>
              </div>
            </div>
          </div>
        `;
      } else {
        return `
          <div class="rounded-xl p-4 border border-slate-200 bg-slate-50/70 flex flex-col justify-between opacity-90">
            <div>
              <div class="flex items-center justify-between gap-2 mb-2">
                <span class="text-[11px] font-black uppercase tracking-wider bg-slate-200 text-slate-700 px-2 py-0.5 rounded-full">${escapeHtml(p.name)}</span>
                <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full">
                  <i data-lucide="calendar" class="w-3 h-3"></i> Upcoming
                </span>
              </div>
              <p class="text-[11px] text-slate-500 font-medium mb-2">${escapeHtml(p.short_date || p.deadline_text)}</p>
              <div class="text-slate-500 font-semibold text-sm leading-tight">Awaiting Deadline</div>
            </div>
            <div class="mt-3 pt-2.5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-400">
              <div>
                <span class="text-[10px] uppercase tracking-wider block font-semibold">Best Score</span>
                <span class="font-mono font-bold">--</span>
              </div>
              <div class="text-right">
                <span class="text-[10px] uppercase tracking-wider block font-semibold">Submissions</span>
                <span class="font-semibold">--</span>
              </div>
            </div>
          </div>
        `;
      }
    }).join('');
  }

  if (window.lucide) lucide.createIcons();
}

function startPhaseCountdown(targetDate) {
  if (phase1Timer) clearInterval(phase1Timer);

  function update() {
    const now = new Date();
    const diff = targetDate.getTime() - now.getTime();

    const daysWrap = document.getElementById('cd-days-wrap');
    const daysEl = document.getElementById('cd-days');
    const hoursEl = document.getElementById('cd-hours');
    const minsEl = document.getElementById('cd-mins');
    const secsEl = document.getElementById('cd-secs');

    if (diff <= 0) {
      clearInterval(phase1Timer);
      phase1Timer = null;
      loadLeaderboard();
      return;
    }

    const totalHours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const secs = Math.floor((diff % (1000 * 60)) / 1000);

    if (days > 0 && daysWrap && daysEl) {
      daysWrap.classList.remove('hidden');
      daysEl.textContent = String(days).padStart(2, '0');
      if (hoursEl) hoursEl.textContent = String(hours).padStart(2, '0');
    } else {
      if (daysWrap) daysWrap.classList.add('hidden');
      if (hoursEl) hoursEl.textContent = String(totalHours).padStart(2, '0');
    }

    if (minsEl) minsEl.textContent = String(mins).padStart(2, '0');
    if (secsEl) secsEl.textContent = String(secs).padStart(2, '0');
  }

  update();
  phase1Timer = setInterval(update, 1000);
}

function renderWinnerAndBenchmark(data) {
  const winner = data.winner;
  const phases = data.phases || (data.phase1 ? [data.phase1] : []);
  const now = new Date();
  const hasActivePhase = phases.some(p => !p.is_completed && new Date(p.deadline) > now);
  const badgeText = document.getElementById('winner-card-badge-text');
  if (badgeText) {
    badgeText.textContent = hasActivePhase ? 'Currently Leading BAIM 330' : 'Grand Champion — BAIM 330';
  }

  // Winner Spotlight Card
  const winnerNameEl = document.getElementById('winner-team-name');
  const winnerMembersEl = document.getElementById('winner-members');
  const winnerScoreEl = document.getElementById('winner-score');
  const winnerRankEl = document.getElementById('winner-kaggle-rank');
  const winnerSubmissionsEl = document.getElementById('winner-submissions');
  const winnerUpdateEl = document.getElementById('winner-last-update');

  if (winner && winner.best_score !== null) {
    if (winnerNameEl) {
      winnerNameEl.innerHTML = `
        <a href="https://www.kaggle.com/competitions/house-prices-advanced-regression-techniques/leaderboard?search=${encodeURIComponent(winner.kaggle_name)}" target="_blank" rel="noopener noreferrer" class="hover:underline inline-flex items-center gap-2 group" title="Search ${escapeHtml(winner.kaggle_name)} on Kaggle Leaderboard">
          <span>${escapeHtml(winner.name)}</span>
          <i data-lucide="external-link" class="w-5 h-5 text-slate-800 opacity-70 group-hover:opacity-100"></i>
        </a>
      `;
    }
    if (winnerMembersEl) winnerMembersEl.textContent = winner.members ? `Members: ${winner.members}` : `Kaggle: ${winner.kaggle_name}`;
    if (winnerScoreEl) winnerScoreEl.textContent = Number(winner.best_score).toFixed(5);
    if (winnerRankEl) winnerRankEl.textContent = winner.kaggle_rank ? `${winner.kaggle_rank.toLocaleString()}` : 'Recorded';
    if (winnerSubmissionsEl) winnerSubmissionsEl.textContent = winner.submission_count !== undefined && winner.submission_count !== null ? winner.submission_count : 1;
    if (winnerUpdateEl) winnerUpdateEl.textContent = `Last update: ${winner.last_updated || 'Today'}`;
  } else {
    if (winnerNameEl) winnerNameEl.textContent = 'Competition Active';
    if (winnerMembersEl) winnerMembersEl.textContent = 'Awaiting initial submissions from student groups';
    if (winnerScoreEl) winnerScoreEl.textContent = '--';
    if (winnerRankEl) winnerRankEl.textContent = '--';
    if (winnerSubmissionsEl) winnerSubmissionsEl.textContent = '0';
    if (winnerUpdateEl) winnerUpdateEl.textContent = 'Syncing submissions';
  }

  if (window.lucide) lucide.createIcons();
}

function renderLeaderboardTable(standings, phase1) {
  const tbody = document.getElementById('leaderboard-tbody');
  if (!tbody) return;

  const isPhase1Done = (phase1 && phase1.is_completed) || (new Date() >= PHASE1_DEADLINE);
  const phase1WinnerId = phase1 ? phase1.winner_id : null;
  const phase1WinnerName = phase1 ? phase1.winner_name : null;

  if (!standings || standings.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="8" class="text-center py-10 text-slate-400">
          No teams currently configured.
        </td>
      </tr>
    `;
    return;
  }

  let html = '';
  standings.forEach(team => {
    const isWinnerOfPhase1 = isPhase1Done && !team.is_instructor && (
      team.team_id === phase1WinnerId || 
      team.name === phase1WinnerName || 
      team.class_rank === 1
    );

    // Rank Badge
    let rankBadge = '';
    if (team.is_instructor) {
      rankBadge = `<span class="inline-flex items-center justify-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-600" title="Unranked Instructor Submission">&mdash;</span>`;
    } else if (team.class_rank === 1) {
      rankBadge = `<span class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-black badge-gold">🥇 1</span>`;
    } else if (team.class_rank === 2) {
      rankBadge = `<span class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-black badge-silver">🥈 2</span>`;
    } else if (team.class_rank === 3) {
      rankBadge = `<span class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-black badge-bronze">🥉 3</span>`;
    } else if (team.class_rank) {
      rankBadge = `<span class="inline-flex items-center justify-center w-7 h-7 rounded-lg text-xs font-bold bg-slate-200 text-slate-700">${team.class_rank}</span>`;
    } else {
      rankBadge = `<span class="text-xs text-slate-400 font-medium">--</span>`;
    }

    // Trend Indicator
    let trendBadge = '';
    if (team.trend === 'improved') {
      trendBadge = `
        <span class="inline-flex items-center text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200" title="Improved by ${Math.abs(team.delta).toFixed(5)} RMSE">
          <i data-lucide="trending-down" class="w-3.5 h-3.5 mr-0.5"></i>
          <span>-${Math.abs(team.delta).toFixed(4)}</span>
        </span>
      `;
    } else if (team.trend === 'regressed') {
      trendBadge = `
        <span class="inline-flex items-center text-xs font-bold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200" title="Score increased by ${Math.abs(team.delta).toFixed(5)}">
          <i data-lucide="trending-up" class="w-3.5 h-3.5 mr-0.5"></i>
          <span>+${Math.abs(team.delta).toFixed(4)}</span>
        </span>
      `;
    } else {
      trendBadge = `<span class="text-slate-400 text-xs font-medium">&mdash;</span>`;
    }

    const scoreDisplay = team.best_score !== null 
      ? `<span class="font-mono font-bold text-slate-900 text-base">${Number(team.best_score).toFixed(5)}</span>`
      : `<span class="text-slate-400 font-mono">Pending</span>`;

    const kaggleRankDisplay = team.kaggle_rank 
      ? `<span class="font-mono font-semibold text-slate-700">${team.kaggle_rank.toLocaleString()}</span>`
      : `<span class="text-slate-400 font-mono">&mdash;</span>`;

    html += `
      <tr class="transition-colors hover:bg-slate-50 ${isWinnerOfPhase1 ? 'bg-amber-50/70 border-l-4 border-l-amber-500' : ''} ${team.is_instructor ? 'bg-slate-50/60' : ''}">
        <td class="py-4 px-4 text-center">${rankBadge}</td>
        <td class="py-4 px-4">
          <div class="font-bold text-slate-900 flex items-center space-x-2">
            <span>${escapeHtml(team.name)}</span>
            ${isWinnerOfPhase1 ? '<span class="text-[10px] bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 font-black px-2 py-0.5 rounded-full shadow-sm inline-flex items-center gap-1 border border-amber-400"><i data-lucide="trophy" class="w-3 h-3 text-slate-950"></i>Phase 1 Winner</span>' : ''}
            ${team.is_instructor ? '<span class="text-[10px] bg-slate-200 text-slate-700 font-semibold px-1.5 py-0.5 rounded">Instructor (Unranked)</span>' : ''}
          </div>
          ${team.members ? `<div class="text-xs text-slate-500 mt-0.5">${escapeHtml(team.members)}</div>` : ''}
        </td>
        <td class="py-4 px-4">
          <a href="https://www.kaggle.com/competitions/house-prices-advanced-regression-techniques/leaderboard?search=${encodeURIComponent(team.kaggle_name)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center space-x-1 text-sky-600 hover:text-sky-800 font-mono text-xs hover:underline" title="Search ${escapeHtml(team.kaggle_name)} on Kaggle Leaderboard">
            <span>${escapeHtml(team.kaggle_name)}</span>
            <i data-lucide="external-link" class="w-3 h-3"></i>
          </a>
        </td>
        <td class="py-4 px-4 text-right">${scoreDisplay}</td>
        <td class="py-4 px-4 text-center">${trendBadge}</td>
        <td class="py-4 px-4 text-center">${kaggleRankDisplay}</td>
        <td class="py-4 px-4 text-center">
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
            ${team.submission_count}
          </span>
        </td>
        <td class="py-4 px-4 text-right text-xs text-slate-500 font-mono">
          ${team.last_updated ? team.last_updated.split(' ')[0] : '&mdash;'}
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

// -------------------------------------------------------------
// TIME SERIES HISTORY & CHARTS
// -------------------------------------------------------------
async function loadHistory() {
  try {
    const data = await fetchStaticOrApi('/api/history');
    if (!data) return;

    renderHeroChart(data);
    renderHistoryChart(data);
    renderHistoryTable(data.snapshots);
  } catch (err) {
    console.error('Error loading history:', err);
  }
}

function renderHeroChart(data) {
  const canvas = document.getElementById('heroTimeSeriesChart');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (heroChartInstance) {
    heroChartInstance.destroy();
  }

  const datasets = [];
  let colorIdx = 0;

  // Filter series that have recorded points from Nov 10, 2026 onward
  const HERO_START_DATE = '2026-11-10';
  const activeSeries = (data.series || [])
    .map(s => ({
      ...s,
      points: (s.points || []).filter(p => p.x >= HERO_START_DATE)
    }))
    .filter(s => s.points.length > 0);

  activeSeries.forEach(item => {
    const color = TEAM_COLORS[colorIdx % TEAM_COLORS.length];
    colorIdx++;

    datasets.push({
      label: item.team_name,
      data: item.points.map(p => ({
        x: p.x,
        y: p.y,
        kaggle_rank: p.kaggle_rank,
        notes: p.notes
      })),
      borderColor: color.border,
      backgroundColor: color.border,
      borderWidth: 2.5,
      pointRadius: 4,
      pointHoverRadius: 7,
      tension: 0.25,
      fill: false
    });
  });

  heroChartInstance = new Chart(ctx, {
    type: 'line',
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'nearest',
        axis: 'x',
        intersect: false
      },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            usePointStyle: true,
            boxWidth: 8,
            font: { size: 11, weight: 'bold' }
          }
        },
        tooltip: {
          backgroundColor: '#0f172a',
          titleFont: { size: 12, weight: 'bold' },
          bodyFont: { size: 11 },
          padding: 8,
          cornerRadius: 6,
          callbacks: {
            label: function(context) {
              const raw = context.raw;
              return `${context.dataset.label}: ${Number(raw.y).toFixed(5)} RMSE (Daily Best)`;
            }
          }
        }
      },
      scales: {
        x: {
          type: 'time',
          time: {
            unit: 'day',
            displayFormats: {
              day: 'MMM d'
            },
            tooltipFormat: 'yyyy-MM-dd'
          },
          grid: { color: 'rgba(226, 232, 240, 0.6)' },
          title: { display: true, text: 'Date', font: { size: 10, weight: 'bold' } },
          ticks: { font: { size: 10 } }
        },
        y: {
          reverse: true,
          max: 0.20,
          suggestedMin: 0.12,
          grid: { color: 'rgba(226, 232, 240, 0.6)' },
          title: { display: true, text: 'Daily Best RMSE (Lower is Better)', font: { size: 10, weight: 'bold' } },
          ticks: { font: { size: 10 } }
        }
      }
    }
  });
}

function renderHistoryChart(data) {
  const canvas = document.getElementById('historyChart');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  if (historyChartInstance) {
    historyChartInstance.destroy();
  }

  const datasets = [];
  let colorIdx = 0;

  const activeSeries = (data.series || []).filter(s => s.points && s.points.length > 0);

  activeSeries.forEach(item => {
    const color = TEAM_COLORS[colorIdx % TEAM_COLORS.length];
    colorIdx++;

    datasets.push({
      label: item.team_name,
      data: item.points.map(p => ({
        x: p.x,
        y: p.y,
        kaggle_rank: p.kaggle_rank,
        notes: p.notes
      })),
      borderColor: color.border,
      backgroundColor: color.border,
      borderWidth: 2.5,
      pointRadius: 5,
      pointHoverRadius: 8,
      tension: 0.25,
      fill: false
    });
  });

  historyChartInstance = new Chart(ctx, {
    type: 'line',
    data: { datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'nearest',
        axis: 'x',
        intersect: false
      },
      plugins: {
        legend: {
          position: 'top',
          labels: {
            usePointStyle: true,
            boxWidth: 8,
            font: { size: 11, weight: 'bold' }
          }
        },
        tooltip: {
          backgroundColor: '#0f172a',
          titleFont: { size: 12, weight: 'bold' },
          bodyFont: { size: 11 },
          padding: 8,
          cornerRadius: 6,
          callbacks: {
            label: function(context) {
              const raw = context.raw;
              return `${context.dataset.label}: ${Number(raw.y).toFixed(5)} RMSE`;
            }
          }
        }
      },
      scales: {
        x: {
          type: 'time',
          time: {
            unit: 'day',
            displayFormats: {
              day: 'MMM d'
            },
            tooltipFormat: 'yyyy-MM-dd'
          },
          grid: { color: 'rgba(226, 232, 240, 0.6)' },
          title: { display: true, text: 'Date', font: { size: 10, weight: 'bold' } },
          ticks: { font: { size: 10 } }
        },
        y: {
          reverse: true,
          grid: { color: 'rgba(226, 232, 240, 0.6)' },
          title: { display: true, text: 'RMSE Score (Lower is Better)', font: { size: 10, weight: 'bold' } },
          ticks: { font: { size: 10 } }
        }
      }
    }
  });
}

function toggleInstructorLine() {
  showInstructorLine = !showInstructorLine;
  const btnText = document.getElementById('toggle-instructor-text');
  if (btnText) {
    btnText.textContent = showInstructorLine ? 'Hide Benchmark' : 'Show Benchmark';
  }
  loadHistory();
}

function resetChartZoom() {
  if (historyChartInstance) {
    historyChartInstance.reset();
  }
}

function renderHistoryTable(snapshots) {
  const tbody = document.getElementById('history-tbody');
  const badge = document.getElementById('total-snapshots-badge');
  if (!tbody) return;

  if (badge) {
    badge.textContent = `${snapshots ? snapshots.length : 0} Submissions Logged`;
  }

  if (!snapshots || snapshots.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="text-center py-8 text-slate-400">
          No historical scores recorded yet.
        </td>
      </tr>
    `;
    return;
  }

  let html = '';
  snapshots.forEach(s => {
    const isAdmin = Boolean(adminToken);
    html += `
      <tr>
        <td class="py-3 px-4 font-mono text-xs text-slate-600">${s.recorded_at}</td>
        <td class="py-3 px-4 font-bold text-slate-800">
          ${escapeHtml(s.team_name)}
          ${s.is_instructor ? '<span class="ml-1 text-[10px] bg-blue-100 text-blue-800 px-1 rounded font-bold">Benchmark</span>' : ''}
        </td>
        <td class="py-3 px-4 text-right font-mono font-bold text-slate-900">${Number(s.score).toFixed(5)}</td>
        <td class="py-3 px-4 text-center font-mono text-xs">${s.kaggle_rank ? `${s.kaggle_rank.toLocaleString()}` : '&mdash;'}</td>
        <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(s.notes || '&mdash;')}</td>
        <td class="py-3 px-4 text-center">
          <span class="text-[10px] uppercase font-bold px-2 py-0.5 rounded ${s.source && s.source.includes('manual') ? 'bg-amber-100 text-amber-800' : 'bg-sky-100 text-sky-800'}">
            ${s.source ? s.source.split(' ')[0] : 'Kaggle'}
          </span>
        </td>
        <td class="py-3 px-4 text-center admin-only-col ${isAdmin ? '' : 'hidden'}">
          <button onclick="handleDeleteSnapshot(${s.id})" class="text-rose-500 hover:text-rose-700 p-1 rounded" title="Delete snapshot">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
          </button>
        </td>
      </tr>
    `;
  });

  tbody.innerHTML = html;
  if (window.lucide) lucide.createIcons();
}

// -------------------------------------------------------------
// ADMINISTRATIVE PANEL & ACTIONS
// -------------------------------------------------------------
function updateAuthUI() {
  const btn = document.getElementById('admin-auth-btn');
  const text = document.getElementById('admin-auth-text');
  const adminCols = document.querySelectorAll('.admin-only-col');

  if (adminToken) {
    if (text) text.textContent = 'Admin Logout';
    if (btn) btn.classList.add('border-emerald-500/50', 'bg-emerald-950/30');
    adminCols.forEach(col => col.classList.remove('hidden'));
  } else {
    if (text) text.textContent = 'Admin Login';
    if (btn) btn.classList.remove('border-emerald-500/50', 'bg-emerald-950/30');
    adminCols.forEach(col => col.classList.add('hidden'));
  }
  if (window.lucide) lucide.createIcons();
}

function handleAdminBtnClick() {
  if (adminToken) {
    adminToken = null;
    localStorage.removeItem('baim330_admin_token');
    updateAuthUI();
    showToast('Logged out of admin panel.', 'info');
    if (currentTab === 'admin') {
      switchTab('leaderboard');
    }
  } else {
    openModal('modal-login');
  }
}

async function handleAdminLogin(e) {
  e.preventDefault();
  const password = document.getElementById('login-password').value;

  if (isStaticMode) {
    if (password === 'baim330admin') {
      adminToken = 'gh_pages_admin_token';
      localStorage.setItem('baim330_admin_token', adminToken);
      closeModal('modal-login');
      document.getElementById('login-password').value = '';
      updateAuthUI();
      showToast('Admin access granted.', 'success');
      switchTab('admin');
      loadTeamsList();
      return;
    } else {
      showToast('Incorrect admin password.', 'error');
      return;
    }
  }

  try {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    const data = await res.json();

    if (data.success) {
      adminToken = data.token;
      localStorage.setItem('baim330_admin_token', adminToken);
      closeModal('modal-login');
      document.getElementById('login-password').value = '';
      updateAuthUI();
      showToast('Admin access granted.', 'success');
      switchTab('admin');
    } else {
      showToast(data.error || 'Invalid admin password', 'error');
    }
  } catch (err) {
    showToast('Failed to authenticate: ' + err.message, 'error');
  }
}

// Trigger Kaggle update
async function triggerKaggleUpdate() {
  if (!adminToken) {
    openModal('modal-login');
    return;
  }

  if (isStaticMode) {
    showToast('On GitHub Pages, click "Update Scores" from your local machine or trigger GitHub Actions.', 'info');
    return;
  }

  const btn = document.getElementById('admin-update-scores-btn');
  const spinner = document.getElementById('update-spinner-icon');
  const resultBox = document.getElementById('sync-result-box');

  if (spinner) spinner.classList.add('animate-spin-custom');
  if (btn) btn.disabled = true;

  try {
    showToast('Fetching latest Kaggle leaderboard...', 'info');

    const res = await fetch('/api/admin/update', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken
      },
      body: JSON.stringify({})
    });

    const data = await res.json();

    if (data.success) {
      showToast(data.message, 'success');
      if (resultBox) {
        resultBox.className = 'mt-6 p-4 rounded-xl text-sm border bg-emerald-950/40 border-emerald-500/50 text-emerald-200 block';
        let updatedList = (data.updated_teams || []).map(t => `<b>${t.name}</b> (${t.score} RMSE)`).join(', ');
        resultBox.innerHTML = `
          <div class="font-bold flex items-center space-x-2">
            <i data-lucide="check-circle" class="w-4 h-4 text-emerald-400"></i>
            <span>${data.message}</span>
          </div>
          <div class="text-xs mt-1 text-emerald-300">Updated: ${updatedList || 'None'}</div>
        `;
      }
      refreshData();
    } else {
      showToast(data.error || 'Failed to update from Kaggle', 'warning');
      if (resultBox) {
        resultBox.className = 'mt-6 p-4 rounded-xl text-sm border bg-rose-950/40 border-rose-500/50 text-rose-200 block';
        resultBox.innerHTML = `
          <div class="font-bold flex items-center space-x-2">
            <i data-lucide="alert-triangle" class="w-4 h-4 text-rose-400"></i>
            <span>Kaggle Sync Notification</span>
          </div>
          <p class="text-xs mt-1">${data.error}</p>
        `;
      }
    }
  } catch (err) {
    showToast('Error syncing with Kaggle: ' + err.message, 'error');
  } finally {
    if (spinner) spinner.classList.remove('animate-spin-custom');
    if (btn) btn.disabled = false;
    if (window.lucide) lucide.createIcons();
  }
}

// Teams Management
async function loadTeamsList() {
  try {
    const data = await fetchStaticOrApi('/api/teams');
    allTeams = data ? data.teams || [] : [];

    const tbody = document.getElementById('admin-teams-tbody');
    const snapSelect = document.getElementById('snap-team-id');

    if (snapSelect) {
      snapSelect.innerHTML = allTeams.map(t => `
        <option value="${t.id}">${escapeHtml(t.name)} ${t.is_instructor ? '(Instructor Benchmark)' : ''}</option>
      `).join('');
    }

    if (!tbody) return;

    if (allTeams.length === 0) {
      tbody.innerHTML = `
        <tr><td colspan="5" class="text-center py-6 text-slate-400">No groups configured. Click "+ Add New Group" to begin.</td></tr>
      `;
      return;
    }

    tbody.innerHTML = allTeams.map(t => `
      <tr>
        <td class="py-3 px-4 font-bold text-slate-900">${escapeHtml(t.name)}</td>
        <td class="py-3 px-4 font-mono text-sky-600 text-xs">${escapeHtml(t.kaggle_name)}</td>
        <td class="py-3 px-4 text-xs text-slate-600">${escapeHtml(t.members || '&mdash;')}</td>
        <td class="py-3 px-4 text-center">
          <span class="text-xs font-semibold px-2 py-0.5 rounded-full ${t.is_instructor ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-700'}">
            ${t.is_instructor ? 'Benchmark' : 'Student Group'}
          </span>
        </td>
        <td class="py-3 px-4 text-right space-x-2">
          <button onclick="editTeam(${t.id})" class="text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-lg">
            Edit
          </button>
          <button onclick="deleteTeam(${t.id}, '${escapeHtml(t.name)}')" class="text-xs font-semibold text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg">
            Delete
          </button>
        </td>
      </tr>
    `).join('');

    if (window.lucide) lucide.createIcons();
  } catch (err) {
    console.error('Error loading teams:', err);
  }
}

async function handleSaveTeam(e) {
  e.preventDefault();
  const id = document.getElementById('team-form-id').value;
  const name = document.getElementById('team-form-name').value;
  const kaggle_name = document.getElementById('team-form-kaggle').value;
  const members = document.getElementById('team-form-members').value;
  const is_instructor = document.getElementById('team-form-is-instructor').checked ? 1 : 0;

  const method = id ? 'PUT' : 'POST';
  const url = id ? `/api/admin/teams/${id}` : '/api/admin/teams';

  try {
    const res = await fetch(url, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken
      },
      body: JSON.stringify({ name, kaggle_name, members, is_instructor })
    });
    const data = await res.json();

    if (data.success) {
      closeModal('modal-add-team');
      showToast(data.message, 'success');
      loadTeamsList();
      refreshData();
    } else {
      showToast(data.error || 'Failed to save group', 'error');
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

function editTeam(id) {
  const team = allTeams.find(t => t.id === id);
  if (!team) return;

  document.getElementById('modal-team-title').textContent = 'Edit Tracked Group';
  document.getElementById('team-form-id').value = team.id;
  document.getElementById('team-form-name').value = team.name;
  document.getElementById('team-form-kaggle').value = team.kaggle_name;
  document.getElementById('team-form-members').value = team.members || '';
  document.getElementById('team-form-is-instructor').checked = Boolean(team.is_instructor);

  openModal('modal-add-team');
}

async function deleteTeam(id, name) {
  if (!confirm(`Are you sure you want to delete group "${name}" and all their recorded scores?`)) {
    return;
  }

  try {
    const res = await fetch(`/api/admin/teams/${id}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Token': adminToken }
    });
    const data = await res.json();
    if (data.success) {
      showToast(`Group "${name}" deleted.`, 'info');
      loadTeamsList();
      refreshData();
    }
  } catch (err) {
    showToast('Failed to delete team: ' + err.message, 'error');
  }
}

// Manual Score Snapshot
async function handleSaveSnapshot(e) {
  e.preventDefault();
  const team_id = document.getElementById('snap-team-id').value;
  const score = document.getElementById('snap-score').value;
  const kaggle_rank = document.getElementById('snap-rank').value;
  const recorded_at = document.getElementById('snap-datetime').value;
  const notes = document.getElementById('snap-notes').value;

  try {
    const res = await fetch('/api/admin/snapshot', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken
      },
      body: JSON.stringify({
        team_id,
        score,
        kaggle_rank: kaggle_rank || null,
        recorded_at: recorded_at ? recorded_at.replace('T', ' ') + ':00' : null,
        notes
      })
    });
    const data = await res.json();

    if (data.success) {
      closeModal('modal-add-snapshot');
      document.getElementById('snapshot-form').reset();
      showToast('Score snapshot recorded successfully.', 'success');
      refreshData();
    } else {
      showToast(data.error || 'Failed to save snapshot', 'error');
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

async function handleDeleteSnapshot(snapshotId) {
  if (!confirm('Are you sure you want to delete this recorded score entry?')) return;

  try {
    const res = await fetch(`/api/admin/snapshot/${snapshotId}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Token': adminToken }
    });
    const data = await res.json();
    if (data.success) {
      showToast('Snapshot entry deleted.', 'info');
      refreshData();
    }
  } catch (err) {
    showToast('Failed to delete snapshot: ' + err.message, 'error');
  }
}

// Settings & CSV Upload
async function loadAdminSettings() {
  try {
    const data = await fetchStaticOrApi('/api/admin/settings');
    if (!data) return;

    const userInp = document.getElementById('setting-kaggle-user');
    const pill = document.getElementById('kaggle-status-pill');
    const hint = document.getElementById('credentials-source-hint');

    if (userInp && data.kaggle_username) {
      userInp.value = data.kaggle_username;
    }

    if (pill) {
      if (data.kaggle_configured) {
        pill.className = 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300';
        pill.textContent = 'Configured & Active';
      } else {
        pill.className = 'text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300';
        pill.textContent = 'Credentials Required';
      }
    }

    if (hint) {
      hint.textContent = data.credentials_source ? `Loaded via: ${data.credentials_source}` : '';
    }
  } catch (err) {
    console.error('Error loading settings:', err);
  }
}

async function handleSaveKaggleSettings(e) {
  e.preventDefault();
  if (!adminToken) return openModal('modal-login');

  const username = document.getElementById('setting-kaggle-user').value;
  const key = document.getElementById('setting-kaggle-key').value;

  try {
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken
      },
      body: JSON.stringify({
        kaggle_username: username,
        kaggle_key: key
      })
    });
    const data = await res.json();
    if (data.success) {
      showToast('Kaggle credentials saved.', 'success');
      document.getElementById('setting-kaggle-key').value = '';
      loadAdminSettings();
    } else {
      showToast(data.error || 'Failed to save settings', 'error');
    }
  } catch (err) {
    showToast('Error: ' + err.message, 'error');
  }
}

function handleCSVUpload(input) {
  if (!input.files || input.files.length === 0) return;
  if (!adminToken) {
    openModal('modal-login');
    return;
  }

  const file = input.files[0];
  const reader = new FileReader();

  reader.onload = async (e) => {
    const csvContent = e.target.result;
    showToast('Processing uploaded CSV...', 'info');

    try {
      const res = await fetch('/api/admin/upload-csv', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Token': adminToken
        },
        body: JSON.stringify({ csv_content: csvContent })
      });
      const data = await res.json();

      if (data.success) {
        showToast(data.message, 'success');
        refreshData();
      } else {
        showToast(data.error || 'Could not parse CSV', 'error');
      }
    } catch (err) {
      showToast('CSV upload error: ' + err.message, 'error');
    }
  };

  reader.readAsText(file);
}

async function handleSeedDemo() {
  if (!adminToken) return openModal('modal-login');
  if (!confirm('This will seed realistic milestone score history for the groups and benchmark. Proceed?')) {
    return;
  }

  try {
    const res = await fetch('/api/admin/seed-demo', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken
      }
    });
    const data = await res.json();
    if (data.success) {
      showToast(data.message, 'success');
      refreshData();
    }
  } catch (err) {
    showToast('Failed to seed demo data: ' + err.message, 'error');
  }
}

async function handleChangePassword(e) {
  e.preventDefault();
  const newPassword = document.getElementById('new-password').value;

  try {
    const res = await fetch('/api/admin/settings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Token': adminToken
      },
      body: JSON.stringify({ new_admin_password: newPassword })
    });
    const data = await res.json();
    if (data.success) {
      if (data.token) {
        adminToken = data.token;
        localStorage.setItem('baim330_admin_token', adminToken);
      }
      closeModal('modal-change-password');
      document.getElementById('password-form').reset();
      showToast('Admin password updated successfully.', 'success');
    }
  } catch (err) {
    showToast('Error updating password: ' + err.message, 'error');
  }
}

// Modal Helpers
function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
  if (id === 'modal-add-team') {
    document.getElementById('team-form').reset();
    document.getElementById('team-form-id').value = '';
    document.getElementById('modal-team-title').textContent = 'Add New Group to Follow';
  }
  if (window.lucide) lucide.createIcons();
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// -------------------------------------------------------------
// 🎮 OBNOXIOUS ARCADE MODE (OVER-THE-TOP GAMIFIED THEME)
// -------------------------------------------------------------
function playRetroChime(isUp = true) {
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    const notes = isUp ? [261.63, 329.63, 392.00, 523.25] : [523.25, 392.00, 329.63, 261.63];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isUp ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
      gain.gain.setValueAtTime(0.12, ctx.currentTime + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.08);
      osc.stop(ctx.currentTime + idx * 0.08 + 0.14);
    });
  } catch (e) {
    // AudioContext blocked or not supported
  }
}

function spawnFloatingArcadeSprites() {
  removeFloatingArcadeSprites();
  const container = document.createElement('div');
  container.id = 'obnoxious-sprites-container';
  container.style.position = 'fixed';
  container.style.inset = '0';
  container.style.pointerEvents = 'none';
  container.style.zIndex = '9998';
  container.style.overflow = 'hidden';

  const icons = ['👾', '🚀', '👑', '🏆', '🔥', '💎', '🕹️', '⚡', '🛸', '⭐', '🦄', '🎉', '🌟', '💥', '🥇', '🤖'];
  for (let i = 0; i < 18; i++) {
    const el = document.createElement('div');
    el.className = 'obnoxious-floating-sprite';
    el.textContent = icons[i % icons.length];
    el.style.left = `${Math.random() * 92}vw`;
    el.style.top = `${Math.random() * 85 + 5}vh`;
    const dur = 4 + Math.random() * 6;
    const delay = Math.random() * 3;
    el.style.animationDuration = `${dur}s`;
    el.style.animationDelay = `${delay}s`;
    el.style.fontSize = `${1.8 + Math.random() * 1.5}rem`;
    container.appendChild(el);
  }
  document.body.appendChild(container);
}

function removeFloatingArcadeSprites() {
  const existing = document.getElementById('obnoxious-sprites-container');
  if (existing) existing.remove();
}

function updateObnoxiousUI(isActive) {
  const btn = document.getElementById('btn-obnoxious-mode');
  const icon = document.getElementById('obnoxious-icon');
  const text = document.getElementById('obnoxious-text');
  
  if (isActive) {
    document.body.classList.add('obnoxious-mode');
    if (icon) icon.textContent = '🛑';
    if (text) text.textContent = 'Normal Mode (My Eyes!)';
    if (btn) {
      btn.classList.add('animate-pulse');
      btn.classList.remove('from-purple-600', 'via-pink-600', 'to-cyan-500');
      btn.classList.add('from-rose-600', 'via-amber-500', 'to-pink-600');
    }
    spawnFloatingArcadeSprites();
  } else {
    document.body.classList.remove('obnoxious-mode');
    if (icon) icon.textContent = '🕹️';
    if (text) text.textContent = 'Obnoxious Mode';
    if (btn) {
      btn.classList.remove('animate-pulse');
      btn.classList.remove('from-rose-600', 'via-amber-500', 'to-pink-600');
      btn.classList.add('from-purple-600', 'via-pink-600', 'to-cyan-500');
    }
    removeFloatingArcadeSprites();
  }
}

function toggleObnoxiousMode() {
  const isCurrentlyActive = document.body.classList.contains('obnoxious-mode');
  const nextState = !isCurrentlyActive;
  localStorage.setItem('baim330_obnoxious', nextState ? '1' : '0');
  updateObnoxiousUI(nextState);
  playRetroChime(nextState);
  showToast(nextState ? '🎮 OBNOXIOUS MODE ACTIVATED! WELCOME TO THE ARCADE!' : 'Standard clean mode restored.', 'info');
}

function initObnoxiousMode() {
  const saved = localStorage.getItem('baim330_obnoxious');
  if (saved === '1') {
    updateObnoxiousUI(true);
  }
}
