/**
 * TaliaLink - Advanced SEO Link Analysis Chrome Extension
 *
 * @copyright Copyright (c) 2024 TaliaLink
 * @license MIT
 * @version 1.6.0
 */

import { t, setLang, applyTranslations } from './js/i18n.js';
import { Crawler } from './js/crawler.js';
import { NetworkGraph } from './js/graph.js';
import { CONFIG } from './js/config.js';

let auditCrawler = null;

document.addEventListener('DOMContentLoaded', async () => {
    // 1. Initialize i18n
    const data = await chrome.storage.local.get(['lang', 'theme']);
    const lang = data.lang || 'en';
    const theme = data.theme || 'light';

    setLang(lang);
    applyTranslations();

    // Apply Theme (dashboard also needs dark mode CSS support if possible, but I focused on popup.html CSS)
    // If I want dark mode in dashboard, I should add class to body.
    if (theme === 'dark') document.body.classList.add('dark-mode');

    // 2. Load Content
    renderMonitoredList();
    loadSettings();
    loadLogs();

    // 3. Navigation Tabs
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));

            btn.classList.add('active');
            document.getElementById('tab-' + btn.dataset.tab).classList.add('active');
        });
    });

    // 4. UA Settings
    const uaSelect = document.getElementById('uaSelect');
    const uaCustom = document.getElementById('uaCustom');

    uaSelect.addEventListener('change', () => {
        if (uaSelect.value === 'custom') uaCustom.style.display = 'block';
        else uaCustom.style.display = 'none';
        saveSettingsState();
    });

    uaCustom.addEventListener('input', saveSettingsState);

    // 5. Settings Toggles
    const emailToggle = document.getElementById('toggleEmailNotif');
    const browserToggle = document.getElementById('toggleBrowserNotif');
    const emailConfigBox = document.getElementById('emailConfigBox');

    emailToggle.addEventListener('change', (e) => {
        if (e.target.checked) emailConfigBox.classList.remove('hidden');
        else emailConfigBox.classList.add('hidden');
        saveSettingsState();
    });

    browserToggle.addEventListener('change', saveSettingsState);

    // 6. Monitor Actions
    document.getElementById('addUrlBtn').addEventListener('click', addUrl);
    document.getElementById('saveEmailConfig').addEventListener('click', saveEmailConfig);
    document.getElementById('testEmailBtn').addEventListener('click', sendTestEmail);
    document.getElementById('runCheckNow').addEventListener('click', runManualCheck);
    document.getElementById('clearLogsBtn').addEventListener('click', clearLogs);

    // 7. Close Dashboard
    document.getElementById('closeDashboardBtn').addEventListener('click', () => {
        window.close();
        // Fallback for some contexts
        setTimeout(() => alert("Please close the tab."), 500);
        // Fallback for some contexts
        setTimeout(() => alert("Please close the tab."), 500);
    });

    // 8. Audit Actions
    // 8. Audit Actions
    document.getElementById('startAuditBtn').addEventListener('click', startAudit);
    document.getElementById('stopAuditBtn').addEventListener('click', stopAudit);
    document.getElementById('startBulkBtn').addEventListener('click', startBulkCheck);
});

// --- Bulk Check ---
async function startBulkCheck() {
    const input = document.getElementById('bulkInput').value;
    const urls = input.split('\n').map(u => u.trim()).filter(u => u.length > 0);

    if (urls.length === 0) return alert("Please enter at least one URL.");

    const btn = document.getElementById('startBulkBtn');
    const status = document.getElementById('bulkStatus');
    const bar = document.getElementById('bulkProgressBar');
    const track = document.getElementById('bulkProgressTrack');
    const tbody = document.querySelector('#bulkTable tbody');

    btn.disabled = true;
    track.style.display = 'block';
    bar.style.width = '0%';
    tbody.innerHTML = '';

    // Config
    const batchSize = 5;
    let processed = 0;

    // Reuse Crawler.checkLink logic? 
    // We can instantiate a dummy crawler just to access checkLink or reimplement it.
    // Better: Reimplement simple check loop here or use Crawler checkLink if static?
    // Let's us Crawler instance since it handles background communication well.
    const crawler = new Crawler({ startUrl: 'http://dummy.com' });
    // We won't use .start(), just .checkLink()

    for (let i = 0; i < urls.length; i += batchSize) {
        const batch = urls.slice(i, i + batchSize);
        status.innerText = `Checking ${processed}/${urls.length}...`;

        const results = await Promise.all(batch.map(async (url) => {
            const startTime = Date.now();
            // Validate URL scheme
            if (!url.startsWith('http')) url = 'https://' + url;

            const res = await crawler.checkLink(url);
            res.duration = Date.now() - startTime;
            res.url = url;
            return res;
        }));

        // Render Rows
        results.forEach(r => {
            const tr = document.createElement('tr');
            const statusClass = (r.status >= 400 || r.status === 'Error') ? 'status-err' : 'status-ok';
            const redir = r.isRedirect ? '↪ Yes' : '-';

            tr.innerHTML = `
                <td><a href="${r.url}" target="_blank" style="color:var(--text-main); text-decoration:none;">${r.url}</a></td>
                <td><span class="${statusClass}">${r.status}</span></td>
                <td>${redir}</td>
                <td>${r.duration}ms</td>
            `;
            tbody.appendChild(tr);
        });

        processed += batch.length;
        bar.style.width = `${Math.round((processed / urls.length) * 100)}%`;
    }

    status.innerHTML = `<span style="color:var(--success)">Done! Checked ${urls.length} links.</span>`;
    btn.disabled = false;
}

// --- URL Management ---
function getMonitoredUrls(cb) {
    chrome.storage.local.get(['monitoredUrls'], (res) => cb(res.monitoredUrls || []));
}

function renderMonitoredList() {
    const tbody = document.querySelector('#monitorTable tbody');
    const empty = document.getElementById('emptyState');

    getMonitoredUrls((urls) => {
        tbody.innerHTML = '';
        if (urls.length === 0) {
            empty.style.display = 'block';
        } else {
            empty.style.display = 'none';
            urls.forEach((item, index) => {
                const tr = document.createElement('tr');

                // URL Cell
                const tdUrl = document.createElement('td');
                const a = document.createElement('a');
                a.href = item.url; // Safe in href property
                a.target = "_blank";
                a.style.color = "var(--primary)";
                a.style.textDecoration = "none";
                a.textContent = item.url; // Safe text
                tdUrl.appendChild(a);
                tr.appendChild(tdUrl);

                // Date Cell
                const tdDate = document.createElement('td');
                tdDate.textContent = item.lastChecked ? new Date(item.lastChecked).toLocaleString() : '-';
                tr.appendChild(tdDate);

                // Status Cell
                const tdStatus = document.createElement('td');
                const spanStatus = document.createElement('span');
                if (item.lastStatus === 200) {
                    spanStatus.className = 'status-ok';
                    spanStatus.textContent = '✔ 200 OK';
                } else if (item.lastStatus) {
                    spanStatus.className = 'status-err';
                    spanStatus.textContent = `✖ ${item.lastStatus}`;
                } else {
                    spanStatus.style.color = '#cbd5e1';
                    spanStatus.textContent = t('status_wait');
                }
                tdStatus.appendChild(spanStatus);
                tr.appendChild(tdStatus);

                // Action Cell
                const tdAction = document.createElement('td');
                const btnDel = document.createElement('button');
                btnDel.className = 'btn-del';
                btnDel.textContent = '❌';
                // Direct binding, no dataset idx need if we bind directly to item/index logic here or in loop
                btnDel.addEventListener('click', () => deleteUrl(index));
                tdAction.appendChild(btnDel);
                tr.appendChild(tdAction);

                tbody.appendChild(tr);
            });
        }
    });
}

function addUrl() {
    const input = document.getElementById('newUrlInput');
    const url = input.value.trim();
    if (!url) return;

    try {
        new URL(url); // Validation
        getMonitoredUrls((urls) => {
            // Avoid duplicates
            if (!urls.find(u => u.url === url)) {
                urls.push({ url: url, lastChecked: null, lastStatus: null });
                chrome.storage.local.set({ monitoredUrls: urls }, () => {
                    input.value = '';
                    renderMonitoredList();
                    log('INFO', `URL Added: ${url}`);
                });
            } else {
                alert('URL already exists!');
            }
        });
    } catch (e) {
        alert('Invalid URL (include http://)');
    }
}

function deleteUrl(index) {
    getMonitoredUrls((urls) => {
        const removed = urls.splice(index, 1);
        chrome.storage.local.set({ monitoredUrls: urls }, () => {
            renderMonitoredList();
            log('INFO', `URL Removed: ${removed[0].url}`);
        });
    });
}

// --- Settings ---
function loadSettings() {
    chrome.storage.local.get(['settings', 'userAgent'], (res) => {
        const s = res.settings || {};
        const ua = res.userAgent || { strategy: 'default', custom: '' };

        document.getElementById('toggleBrowserNotif').checked = s.browserNotif || false;
        document.getElementById('toggleEmailNotif').checked = s.emailNotif || false;

        // Load UA
        const uaSelect = document.getElementById('uaSelect');
        uaSelect.value = ua.strategy;
        document.getElementById('uaCustom').value = ua.custom || '';
        if (ua.strategy === 'custom') document.getElementById('uaCustom').style.display = 'block';

        if (s.emailNotif) document.getElementById('emailConfigBox').classList.remove('hidden');
    });

    // Load Sensitive Config from SYNC (More secure than local)
    chrome.storage.sync.get(['emailConfig'], (res) => {
        const c = res.emailConfig || {};
        document.getElementById('cjsService').value = c.serviceId || '';
        document.getElementById('cjsTemplate').value = c.templateId || '';
        document.getElementById('cjsKey').value = c.publicKey || '';
        document.getElementById('emailDest').value = c.toEmail || '';
    });
}

function saveSettingsState() {
    const settings = {
        browserNotif: document.getElementById('toggleBrowserNotif').checked,
        emailNotif: document.getElementById('toggleEmailNotif').checked
    };

    let customUA = document.getElementById('uaCustom').value.trim();

    // VALIDATION
    if (customUA.length > CONFIG.MAX_USER_AGENT_LENGTH) {
        alert(`User Agent too long (max ${CONFIG.MAX_USER_AGENT_LENGTH} chars). Truncated.`);
        customUA = customUA.substring(0, CONFIG.MAX_USER_AGENT_LENGTH);
        document.getElementById('uaCustom').value = customUA;
    }
    // Prevent Header Injection (newlines)
    if (customUA.match(/[\r\n]/)) {
        alert("User Agent cannot contain newlines.");
        customUA = customUA.replace(/[\r\n]+/g, '');
        document.getElementById('uaCustom').value = customUA;
    }

    const userAgent = {
        strategy: document.getElementById('uaSelect').value,
        custom: customUA
    };

    chrome.storage.local.set({ settings: settings, userAgent: userAgent });
}

function saveEmailConfig() {
    const config = {
        serviceId: document.getElementById('cjsService').value.trim(),
        templateId: document.getElementById('cjsTemplate').value.trim(),
        publicKey: document.getElementById('cjsKey').value.trim(),
        toEmail: document.getElementById('emailDest').value.trim()
    };

    // Save to SYNC
    chrome.storage.sync.set({ emailConfig: config }, () => {
        alert(t('alert_save') + "\n\n(Credentials saved securely in Chrome Sync Storage)");
        log('INFO', 'Email Config Updated (Secure Sync)');
    });
}

// --- Actions ---
function sendTestEmail() {
    chrome.runtime.sendMessage({ action: "testEmail" }, (res) => {
        if (res.success) alert('Test Email Sent!');
        else alert('Error: ' + JSON.stringify(res.error));
    });
}

function runManualCheck() {
    const btn = document.getElementById('runCheckNow');
    btn.disabled = true;
    btn.innerText = "⏳ Checking...";

    chrome.runtime.sendMessage({ action: "manualCheck" }, (res) => {
        btn.disabled = false;
        btn.innerText = t('btn_check_now');
        renderMonitoredList();
        loadLogs();
        alert(`Check Complete! ${res.broken} broken links.`);
    });
}

// --- Logging ---
function log(level, msg) {
    const entry = { ts: new Date().toISOString(), level, msg };
    chrome.storage.local.get(['monitorLogs'], (res) => {
        const logs = res.monitorLogs || [];
        logs.unshift(entry);
        if (logs.length > 50) logs.pop(); // Keep last 50
        chrome.storage.local.set({ monitorLogs: logs }, loadLogs);
    });
}

function loadLogs() {
    chrome.storage.local.get(['monitorLogs'], (res) => {
        const container = document.getElementById('logsContainer');
        container.innerHTML = '';
        const logs = res.monitorLogs || [];
        logs.forEach(l => {
            const cls = l.level === 'ERROR' ? 'log-err' : 'log-info';
            const div = document.createElement('div');
            div.className = 'log-entry';
            div.innerHTML = `<span class="log-ts">[${l.ts.substring(11, 19)}]</span> <span class="${cls}">${l.level}</span>: ${l.msg}`;
            container.appendChild(div);
        });
    });
}

function clearLogs() {
    chrome.storage.local.set({ monitorLogs: [] }, loadLogs);
}

// --- Audit Logic ---
async function startAudit() {
    const url = document.getElementById('auditUrl').value.trim();
    const depth = parseInt(document.getElementById('auditDepth').value);
    const maxPages = parseInt(document.getElementById('auditMaxPages').value);
    const mode = document.getElementById('auditMode').value; // 'url' or 'sitemap'

    if (!url) return alert("Enter a URL");

    // Reset UI
    document.querySelector('#auditTable tbody').innerHTML = '';
    document.getElementById('auditProgressArea').style.display = 'block';
    document.getElementById('startAuditBtn').disabled = true;
    document.getElementById('auditProgressBar').style.width = '5%';
    document.getElementById('auditStatusText').innerText = "Initializing...";

    // Reset View Controls
    document.getElementById('auditViewControls').style.display = 'none';
    document.getElementById('auditGraphContainer').style.display = 'none';
    document.getElementById('auditTableContainer').style.display = 'block';

    // Config
    auditCrawler = new Crawler({
        startUrl: url,
        mode: mode,
        maxDepth: depth,
        maxPages: maxPages,
        onProgress: (stats) => {
            // Visualize progress (approximate since we don't know total pages)
            // We use maxPages as the denominator for visual limit
            let pct = Math.round((stats.scanned / maxPages) * 100);
            if (pct > 100) pct = 100;
            document.getElementById('auditProgressBar').style.width = `${pct}%`;
            document.getElementById('auditStats').innerText = `Scanned: ${stats.scanned} | Queue: ${stats.queue}`;
            document.getElementById('auditStatusText').innerText = `Scanning: ${stats.url}`;

            // Optional: Render rows in real-time? For now update table at end or periodically.
        },
        onComplete: (results) => {
            document.getElementById('auditStatusText').innerText = "Complete!";
            document.getElementById('startAuditBtn').disabled = false;
            document.getElementById('auditProgressBar').style.width = '100%';

            // Show result controls
            document.getElementById('auditViewControls').style.display = 'flex';
            renderAuditResults(results);

            // Init Graph
            if (!window.netGraph) window.netGraph = new NetworkGraph('networkGraph');
            window.netGraph.setDataFromCrawler(results);
        }
    });

    auditCrawler.start();
}

// Graph Toggles
document.getElementById('viewTableBtn').addEventListener('click', () => {
    document.getElementById('auditTableContainer').style.display = 'block';
    document.getElementById('auditGraphContainer').style.display = 'none';
    document.getElementById('viewTableBtn').classList.add('active');
    document.getElementById('viewGraphBtn').classList.remove('active');
});

document.getElementById('viewGraphBtn').addEventListener('click', () => {
    document.getElementById('auditTableContainer').style.display = 'none';
    document.getElementById('auditGraphContainer').style.display = 'block';
    document.getElementById('viewTableBtn').classList.remove('active');
    document.getElementById('viewGraphBtn').classList.add('active');
    if (window.netGraph) window.netGraph.resize();
});

function stopAudit() {
    if (auditCrawler) auditCrawler.stop();
    document.getElementById('auditStatusText').innerText = "Stopped.";
    document.getElementById('startAuditBtn').disabled = false;
}

function renderAuditResults(results) {
    const tbody = document.querySelector('#auditTable tbody');
    tbody.innerHTML = '';

    results.forEach((r, idx) => {
        const tr = document.createElement('tr');

        // URL
        const tdUrl = document.createElement('td');
        const a = document.createElement('a');
        a.href = r.url;
        a.target = "_blank";
        a.style.color = "var(--text-main)";
        a.style.textDecoration = "none";
        a.style.fontSize = "13px";
        a.textContent = r.url;
        tdUrl.appendChild(a);
        tr.appendChild(tdUrl);

        // Status
        const tdStatus = document.createElement('td');
        const spanStatus = document.createElement('span');
        spanStatus.className = (r.status >= 400 || r.status === 'Error') ? 'status-err' : 'status-ok';
        spanStatus.textContent = r.status;
        tdStatus.appendChild(spanStatus);
        tr.appendChild(tdStatus);

        // Links Count
        const tdLinks = document.createElement('td');
        tdLinks.textContent = r.links || 0;
        tr.appendChild(tdLinks);

        // Broken Links Count
        const tdBroken = document.createElement('td');
        const brokenCount = r.brokenLinks || 0;
        if (brokenCount > 0) {
            const btn = document.createElement('button');
            btn.className = 'btn-broken';
            btn.style.background = 'var(--danger-bg)';
            btn.style.color = 'var(--danger)';
            btn.style.border = 'none';
            btn.style.padding = '4px 10px';
            btn.style.borderRadius = '6px';
            btn.style.cursor = 'pointer';
            btn.style.fontWeight = '600';
            btn.textContent = `${brokenCount} ⬇`;

            // Interaction logic closure
            btn.onclick = () => {
                const detailRow = document.getElementById(`broken-detail-${idx}`);
                if (detailRow) {
                    const isHidden = detailRow.style.display === 'none';
                    detailRow.style.display = isHidden ? 'table-row' : 'none';
                    btn.textContent = isHidden ? `${brokenCount} ⬆` : `${brokenCount} ⬇`;
                }
            };
            tdBroken.appendChild(btn);
        } else {
            const span = document.createElement('span');
            span.className = 'status-ok';
            span.textContent = '0';
            tdBroken.appendChild(span);
        }
        tr.appendChild(tdBroken);

        // Depth
        const tdDepth = document.createElement('td');
        tdDepth.textContent = r.depth;
        tr.appendChild(tdDepth);

        tbody.appendChild(tr);

        // Detail Row
        if (brokenCount > 0) {
            const detailRow = document.createElement('tr');
            detailRow.id = `broken-detail-${idx}`;
            detailRow.style.display = 'none';

            const tdDetail = document.createElement('td');
            tdDetail.colSpan = 5;
            tdDetail.style.background = 'var(--danger-bg)';
            tdDetail.style.padding = '12px 20px';

            const title = document.createElement('strong');
            title.style.color = 'var(--danger)';
            title.textContent = 'Broken Links on this page:';
            tdDetail.appendChild(title);

            const ul = document.createElement('ul');
            ul.style.margin = '8px 0 0 20px';
            ul.style.padding = '0';
            ul.style.fontSize = '12px';

            r.brokenDetails.forEach(b => {
                const li = document.createElement('li');
                li.style.margin = '4px 0';

                const statusSpan = document.createElement('span');
                statusSpan.style.color = 'var(--danger)';
                statusSpan.style.fontWeight = '600';
                statusSpan.textContent = `[${b.status}] `;
                li.appendChild(statusSpan);

                const linkA = document.createElement('a');
                linkA.href = b.url;
                linkA.target = '_blank';
                linkA.style.color = 'var(--text-main)';
                linkA.textContent = b.url;
                li.appendChild(linkA);

                ul.appendChild(li);
            });

            tdDetail.appendChild(ul);
            detailRow.appendChild(tdDetail);
            tbody.appendChild(detailRow);
        }
    });
}

