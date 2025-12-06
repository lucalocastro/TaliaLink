/**
 * TaliaLink - Advanced SEO Link Analysis Chrome Extension
 *
 * @copyright Copyright (c) 2024 TaliaLink
 * @license MIT
 * @version 1.6.0
 */

import { renderRow, updateStatusCell } from './js/ui.js';
import { setupExportHandlers } from './js/export.js';
import { escapeHtml } from './js/utils.js';
import { t, setLang, applyTranslations } from './js/i18n.js';
import { CONFIG } from './js/config.js';

let allLinks = [];
let analysisResults = [];
let isScanning = false;
let batchSize = 5;
let scanDelay = 500;
let daThreshold = 40;
let mozToken = '';
let rowMap = new Map(); // url -> tr element

// --- INITIALIZATION ---
document.addEventListener('DOMContentLoaded', async () => {
  // Load Settings
  const localData = await chrome.storage.local.get(['daThreshold', 'scanSpeed', 'lang', 'theme']);
  const syncData = await chrome.storage.sync.get(['mozToken']);

  if (syncData.mozToken) mozToken = syncData.mozToken;
  if (localData.daThreshold) daThreshold = parseInt(localData.daThreshold);
  if (localData.scanSpeed) scanDelay = parseInt(localData.scanSpeed);

  // Theme
  if (localData.theme === 'dark') document.body.classList.add('dark-mode');
  updateThemeIcon();

  // Language
  const lang = localData.lang || 'en'; // Default English
  setLang(lang);
  applyTranslations();
  updateActiveLangBtn(lang);

  // Setup UI Values
  document.getElementById('mozToken').value = mozToken || '';
  document.getElementById('daThreshold').value = daThreshold;
  document.getElementById('scanSpeed').value = scanDelay;

  // Attach Listeners
  setupExportHandlers(analysisResults);
  setupSettingsModal();
  setupFilters();
  setupAppearanceControls();

  document.getElementById('scanBtn').addEventListener('click', startScan);
  document.getElementById('openDashboardBtn').addEventListener('click', () => chrome.tabs.create({ url: 'dashboard.html' }));

  // History Modal
  document.getElementById('historyBtn').addEventListener('click', () => {
    renderHistoryList();
    document.getElementById('historyModal').classList.add('open');
  });
  document.getElementById('closeHistory').addEventListener('click', () => {
    document.getElementById('historyModal').classList.remove('open');
  });
});

function setupAppearanceControls() {
  // Language Buttons
  document.querySelectorAll('.lang-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const lang = btn.dataset.lang;
      chrome.storage.local.set({ lang: lang });
      setLang(lang);
      applyTranslations();
      updateActiveLangBtn(lang);

      // Re-render table if data exists to translate rows
      if (allLinks.length > 0) {
        const tbody = document.querySelector('#linkTable tbody');
        tbody.innerHTML = '';
        rowMap.clear();
        allLinks.forEach((link, i) => {
          const tr = renderRow(link, i);
          tbody.appendChild(tr);
          rowMap.set(link.href, tr);

          // If analysis done, re-apply status
          const existingRes = analysisResults.find(r => r.url === link.href);
          if (existingRes) {
            updateStatusCell(tr, existingRes, link);
            if (existingRes.status >= 400 || existingRes.status === 'Error') {
              // Color logic usually in updateStatusCell
            }
          }
        });
        if (!isScanning) {
          applyFilters();
        }
      }
    });
  });

  // Theme Toggle
  document.getElementById('themeToggle').addEventListener('click', () => {
    const isDark = document.body.classList.toggle('dark-mode');
    chrome.storage.local.set({ theme: isDark ? 'dark' : 'light' });
    updateThemeIcon();
  });
}

function updateThemeIcon() {
  const btn = document.getElementById('themeToggle');
  const isDark = document.body.classList.contains('dark-mode');
  btn.innerHTML = isDark ? '☀️' : '🌙';
}

function updateActiveLangBtn(lang) {
  document.querySelectorAll('.lang-btn').forEach(b => b.classList.remove('active'));
  const active = document.querySelector(`.lang-btn[data-lang="${lang}"]`);
  if (active) active.classList.add('active');
}

// --- CORE SCAN LOGIC ---

async function startScan() {
  const btn = document.getElementById('scanBtn');
  if (isScanning) return;

  isScanning = true;
  btn.disabled = true;
  btn.innerHTML = `<span class="spinner">⏳</span> ${t('btn_scanning')}`;

  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js']
    });

    chrome.tabs.sendMessage(tab.id, { action: "getLinks" }, async (response) => {
      if (chrome.runtime.lastError || !response) {
        alert(t('alert_connection'));
        resetUI();
        return;
      }

      allLinks = response.links;
      analysisResults.length = 0; // Preserve reference for export handlers
      document.querySelector('#linkTable tbody').innerHTML = '';
      rowMap.clear();

      if (allLinks.length === 0) {
        alert(t('alert_no_links'));
        resetUI();
        return;
      }

      const tbody = document.querySelector('#linkTable tbody');
      allLinks.forEach((link, i) => {
        const tr = renderRow(link, i);
        tbody.appendChild(tr);
        rowMap.set(link.href, tr);
      });

      updateStats(0, 0, 0);
      await processBatch(allLinks);
    });

  } catch (e) {
    console.error(e);
    alert(t('alert_permission'));
    resetUI();
  }
}

async function processBatch(links) {
  const progressBar = document.getElementById('progressBar');
  let processed = 0;
  let brokenCount = 0;

  for (let i = 0; i < links.length; i += batchSize) {
    const batch = links.slice(i, i + batchSize);

    if (mozToken) {
      chrome.runtime.sendMessage({
        action: "getMozMetrics",
        urls: batch.map(b => b.href),
        token: mozToken
      }, (metrics) => {
        if (metrics) updateDaCells(metrics);
      });
    }

    await Promise.all(batch.map(async (link) => {
      const result = await checkUrlViaBackground(link.href);

      const fullResult = {
        ...link,
        statusCode: result.status,
        finalStatus: result.finalStatus,
        isRedirect: result.isRedirect,
        redirectChain: result.redirectChain,
        duration: result.duration,
        contentType: result.contentType,
        contentLength: result.contentLength,
        infoType: link.zone,
        anchorText: link.text,
        url: link.href,
        isSafe: true,
        ...result
      };

      analysisResults.push(fullResult);
      if (result.finalStatus >= 400 || result.status === 'Error') brokenCount++;

      const row = rowMap.get(link.href);
      if (row) {
        updateStatusCell(row, result, link);
      }

      processed++;
      updateStats(processed, allLinks.length, brokenCount);
    }));

    if (scanDelay > 0 && (i + batchSize < links.length)) {
      await new Promise(r => setTimeout(r, scanDelay));
    }
  }

  finishScan();
}

function checkUrlViaBackground(url) {
  return new Promise(resolve => {
    chrome.runtime.sendMessage({ action: "checkUrl", url: url }, (res) => {
      resolve(res || { status: 'Error', error: 'No response' });
    });
  });
}

function updateDaCells(metrics) {
  metrics.forEach(m => {
    const row = rowMap.get(m.url);
    if (!row) return;
    const daCell = row.cells[1];
    if (daCell) {
      daCell.innerHTML = `<strong>${m.da.toFixed(0)}</strong>`;
      if (m.da >= daThreshold) {
        daCell.style.color = 'var(--success-text)';
        daCell.style.background = 'var(--success-bg)';
      }
    }
  });
}

function finishScan() {
  isScanning = false;
  resetUI();
  document.getElementById('exportActions').classList.add('visible');
  document.getElementById('highlightToggle').disabled = false;
  applyFilters();

  // Save to History
  if (analysisResults.length > 0) {
    saveToHistory();
  }
}

function resetUI() {
  isScanning = false;
  const btn = document.getElementById('scanBtn');
  btn.disabled = false;
  btn.innerHTML = `<span style="font-size:16px">🔍</span> ${t('btn_scan')}`;
}

function updateStats(processed, total, broken) {
  document.getElementById('statTotal').textContent = `${processed} / ${total}`;

  const pct = total === 0 ? 0 : Math.round((processed / total) * 100);
  document.getElementById('statPercent').textContent = `${pct}%`;
  document.getElementById('progressBar').style.width = `${pct}%`;
}


// --- FILTERS & SETTINGS Logic ---

function setupFilters() {
  // Debounce helper
  const debounce = (func, wait) => {
    let timeout;
    return (...args) => {
      clearTimeout(timeout);
      timeout = setTimeout(() => func.apply(this, args), wait);
    };
  };

  document.getElementById('domainFilter').addEventListener('input', debounce(applyFilters, CONFIG.FILTER_DEBOUNCE_MS));

  document.querySelectorAll('.link-type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.link-type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      applyFilters();
    });
  });

  document.querySelectorAll('.status-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.status-tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      applyFilters();
    });
  });

  document.getElementById('highlightToggle').addEventListener('change', async (e) => {
    let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (e.target.checked) {
      chrome.tabs.sendMessage(tab.id, { action: "highlight", results: analysisResults });
    } else {
      chrome.tabs.sendMessage(tab.id, { action: "clearHighlight" });
    }
  });

  // Table Interaction (Delegated)
  document.getElementById('linkTable').addEventListener('click', async (e) => {
    const btn = e.target.closest('.btn-locate');
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      const url = btn.dataset.url;
      let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      chrome.tabs.sendMessage(tab.id, { action: "scrollTo", url: url });
    }
  });
}

function applyFilters() {
  const text = document.getElementById('domainFilter').value.toLowerCase();
  const type = document.querySelector('.link-type-btn.active').dataset.filter;
  const statusTab = document.querySelector('.status-tab.active').dataset.tab;

  const rows = document.querySelectorAll('#linkTable tbody tr');
  let visibleConfig = 0;

  let cOk = 0, cBroken = 0, cRedir = 0;

  rows.forEach(row => {
    const url = (row.dataset.url || '').toLowerCase();
    const lType = (row.dataset.linkType || '').toLowerCase();

    const isOk = row.classList.contains('st-ok');
    const isBroken = row.classList.contains('st-broken');
    const isRedir = row.classList.contains('st-redirect');

    if (isOk) cOk++;
    if (isBroken) cBroken++;
    if (isRedir) cRedir++;

    let matchText = url.includes(text);
    let matchType = (type === 'all') || (type === lType);
    let matchStatus = true;

    if (statusTab === 'ok') matchStatus = isOk;
    if (statusTab === 'broken') matchStatus = isBroken;
    if (statusTab === 'redirect') matchStatus = isRedir;

    if (matchText && matchType && matchStatus) {
      row.style.display = '';
      visibleConfig++;
    } else {
      row.style.display = 'none';
    }
  });

  const totalEl = document.getElementById('countAll');
  if (totalEl) totalEl.textContent = rows.length;
  document.getElementById('countOk').textContent = cOk;
  document.getElementById('countBroken').textContent = cBroken;
  document.getElementById('countRedirect').textContent = cRedir;
}

function setupSettingsModal() {
  const modal = document.getElementById('settingsModal');
  const openBtn = document.getElementById('settingsBtn');
  const closeBtn = document.getElementById('closeSettings');
  const saveBtn = document.getElementById('saveSettings');

  openBtn.addEventListener('click', () => modal.classList.add('open'));
  closeBtn.addEventListener('click', () => modal.classList.remove('open'));
  modal.addEventListener('click', (e) => {
    if (e.target === modal) modal.classList.remove('open');
  });

  saveBtn.addEventListener('click', () => {
    const token = document.getElementById('mozToken').value.trim();
    const da = document.getElementById('daThreshold').value;
    const speed = document.getElementById('scanSpeed').value;

    chrome.storage.sync.set({ mozToken: token }, () => {
      chrome.storage.local.set({
        daThreshold: da,
        scanSpeed: speed
      }, () => {
        mozToken = token;
        daThreshold = da;
        scanDelay = parseInt(speed);
        alert(t('alert_save'));
        modal.classList.remove('open');
      });
    });
  });
}

// --- HISTORY MANAGEMENT ---
const MAX_HISTORY_ENTRIES = 20;

async function saveToHistory() {
  const currentUrl = await getCurrentTabUrl();
  const entry = {
    url: currentUrl,
    timestamp: Date.now(),
    totalLinks: analysisResults.length,
    brokenLinks: analysisResults.filter(r => r.finalStatus >= 400 || r.status === 'Error').length,
    results: analysisResults.slice() // Copy of results
  };

  chrome.storage.local.get(['scanHistory'], (data) => {
    let history = data.scanHistory || [];
    history.unshift(entry); // Add to beginning
    if (history.length > MAX_HISTORY_ENTRIES) {
      history = history.slice(0, MAX_HISTORY_ENTRIES); // Keep only latest
    }
    chrome.storage.local.set({ scanHistory: history });
  });
}

async function getCurrentTabUrl() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0]?.url || 'Unknown';
}

function loadHistory(callback) {
  chrome.storage.local.get(['scanHistory'], (data) => {
    callback(data.scanHistory || []);
  });
}

function loadScanFromHistory(index) {
  loadHistory((history) => {
    if (history[index]) {
      const entry = history[index];
      analysisResults.length = 0;
      entry.results.forEach(r => analysisResults.push(r));
      allLinks = entry.results.map(r => ({ href: r.url, text: r.anchorText, zone: r.infoType, type: r.type }));

      // Re-render table
      const tbody = document.querySelector('#linkTable tbody');
      tbody.innerHTML = '';
      rowMap.clear();

      entry.results.forEach((result, i) => {
        const link = { href: result.url, text: result.anchorText, zone: result.infoType, type: result.type };
        const tr = renderRow(link, i);
        tbody.appendChild(tr);
        rowMap.set(result.url, tr);
        updateStatusCell(tr, result, link);
      });

      updateStats(entry.totalLinks, entry.totalLinks, entry.brokenLinks);
      document.getElementById('exportActions').classList.add('visible');
      applyFilters();

      // Close modal
      document.getElementById('historyModal').classList.remove('open');
    }
  });
}

function deleteHistoryEntry(index) {
  loadHistory((history) => {
    history.splice(index, 1);
    chrome.storage.local.set({ scanHistory: history }, () => {
      renderHistoryList();
    });
  });
}

function renderHistoryList() {
  const container = document.getElementById('historyList');
  loadHistory((history) => {
    container.innerHTML = ''; // Clear current content

    if (history.length === 0) {
      const msg = document.createElement('p');
      msg.style.textAlign = 'center';
      msg.style.color = 'var(--text-muted)';
      msg.textContent = 'Nessuna scansione salvata.';
      container.appendChild(msg);
      return;
    }

    history.forEach((entry, idx) => {
      const date = new Date(entry.timestamp).toLocaleString();
      const domain = new URL(entry.url).hostname;

      const div = document.createElement('div');
      div.className = 'history-entry';
      div.style.cssText = 'display:flex; justify-content:space-between; align-items:center; padding:10px; border-bottom:1px solid var(--border);';

      // Info Area (Click to Load)
      const infoDiv = document.createElement('div');
      infoDiv.style.flex = '1';
      infoDiv.style.cursor = 'pointer';

      const title = document.createElement('strong');
      title.style.fontSize = '13px';
      title.textContent = domain;

      const metaDate = document.createElement('div');
      metaDate.style.fontSize = '11px';
      metaDate.style.color = 'var(--text-muted)';
      metaDate.textContent = date;

      const metaStats = document.createElement('div');
      metaStats.style.fontSize = '11px';
      metaStats.textContent = `🔗 ${entry.totalLinks} links | 🔴 ${entry.brokenLinks} broken`;

      infoDiv.appendChild(title);
      infoDiv.appendChild(metaDate);
      infoDiv.appendChild(metaStats);

      infoDiv.addEventListener('click', () => loadScanFromHistory(idx));

      // Delete Button
      const delBtn = document.createElement('button');
      delBtn.style.cssText = 'background:var(--danger-bg); color:var(--danger); border:none; padding:4px 8px; border-radius:4px; cursor:pointer; margin-left:10px;';
      delBtn.textContent = '✕';

      delBtn.addEventListener('click', (e) => {
        e.stopPropagation(); // Prevent loading
        deleteHistoryEntry(idx);
      });

      div.appendChild(infoDiv);
      div.appendChild(delBtn);
      container.appendChild(div);
    });
  });
}

// Global assignments not needed anymore
// window.loadScanFromHistory = loadScanFromHistory;
// window.deleteHistoryEntry = deleteHistoryEntry;