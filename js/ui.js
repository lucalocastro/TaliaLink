/**
 * UI Rendering and Helpers
 */
import { escapeHtml, truncate } from './utils.js';
import { t } from './i18n.js';

export function createBadge(type, text, title = '') {
    return `<span class="badge ${type}" title="${title}">${escapeHtml(text)}</span>`;
}

export function renderRow(link, index) {
    const tr = document.createElement('tr');
    tr.dataset.url = link.href.toLowerCase();
    tr.dataset.linkType = link.type.toLowerCase();
    tr.id = `row-${index}`;

    const safeHref = escapeHtml(link.href);
    const safeText = escapeHtml(link.text);
    const safeAnchor = escapeHtml(truncate(link.text, 60));

    // Translate Zone
    let safeZone = link.zone;
    // Simple mapping or pass-through
    // 'NAV', 'FOOTER', 'SIDEBAR', 'BODY'
    // We can just leave them uppercase or map them? User didn't strictly ask for zone translation but "tutto in inglese".
    // Let's assume zones are fine or map if we had keys.
    safeZone = escapeHtml(safeZone);

    // Favicon (Google S2)
    const uObj = new URL(link.href);
    const faviconUrl = `https://www.google.com/s2/favicons?domain=${uObj.hostname}`;

    const zoneBadge = link.zone ? createBadge(`badge-zone zone-${safeZone}`, safeZone) : '';
    const dupBadge = link.count > 1 ? createBadge('badge-dup', `x${link.count}`, `${link.count}`) : '';

    // Calculate SEO Badges / Warnings
    let seoWarnings = '';
    const trustedDomains = ['google.com', 'facebook.com', 'twitter.com', 'linkedin.com', 'youtube.com', 'instagram.com', 'amazon.com', 'wikipedia.org', 'microsoft.com', 'apple.com'];
    const isTrusted = trustedDomains.some(d => uObj.hostname.includes(d));

    if (link.type === 'External') {
        if (!link.hasTargetBlank) seoWarnings += `<span class="seo-warning">${t('warn_target')}</span> `;
        if (!link.isSafe && !isTrusted) seoWarnings += `<span class="seo-warning">${t('danger_unsafe')}</span>`;
    }
    if (link.contrast && link.contrast < 4.5) {
        seoWarnings += `<span class="seo-warning warn-contrast">LOW CONTRAST</span> `;
    }
    if (seoWarnings) seoWarnings = `<div class="seo-warnings">${seoWarnings}</div>`;

    // REL Badges
    const rels = link.rel.split(' ');
    const badgesHtml = rels.map(r => {
        let cls = 'badge-dofollow';
        const safeR = escapeHtml(r);
        if (r === 'NoFollow') cls = 'badge-nofollow';
        else if (r === 'Sponsored') cls = 'badge-sponsored';
        else if (r === 'UGC') cls = 'badge-ugc';
        return `<span class="badge ${cls}">${safeR}</span>`;
    }).join('');

    // Type Translation
    const typeLabel = link.type === 'Internal' ? t('filter_int') : t('filter_ext');

    tr.innerHTML = `
      <td>
        <div style="display:flex; align-items:center; gap:8px;">
           <div style="display:flex; flex-direction:column; gap:2px; align-items:center;">
             <img src="${faviconUrl}" width="16" height="16" style="border-radius:2px;" onerror="this.style.display='none'">
             <button class="btn-locate" data-url="${safeHref}" title="${t('btn_locate') || 'Locate'}" style="border:none; background:none; cursor:pointer; font-size:14px; padding:0;">👁️</button>
           </div>
           <div style="flex:1; min-width:0;">
             ${dupBadge}
             <a href="${safeHref}" target="_blank" class="cell-anchor" title="${safeText}">${safeAnchor || '[Vuoto]'}</a>
             <a href="${safeHref}" target="_blank" class="cell-url">${safeHref}</a>
             ${seoWarnings}
           </div>
        </div>
      </td>
      <td class="cell-da">-</td>
      <td>
        <span class="badge ${link.type === 'Internal' ? 'badge-internal' : 'badge-external'}">${typeLabel}</span>
        <div style="margin-top:4px;">${zoneBadge}</div>
      </td>
      <td>${badgesHtml}</td>
      <td class="cell-status"><span class="status-pill st-wait">${t('status_wait')}</span></td>
    `;
    return tr;
}

export function updateStatusCell(row, result, link) {
    const cell = row.querySelector('.cell-status');
    if (!cell) return;

    let statusHtml = '';
    const statusCode = result.status;
    const finalStatus = result.finalStatus || statusCode;
    const isRedirect = result.isRedirect;

    let pillClass = 'st-wait';
    let pillText = statusCode;

    if (typeof statusCode === 'string') {
        pillClass = 'st-broken';
        pillText = t('status_error'); // Generic error label if string? Or literal if useful
        if (statusCode === 'TimeOut') pillText = 'TimeOut';
        else if (statusCode !== 'Error') pillText = statusCode; // Preserve specific errors
        row.classList.add('st-broken');
    } else if (statusCode === 0) {
        pillClass = 'st-broken';
        pillText = t('status_error');
        row.classList.add('st-broken');
    } else {
        if (isRedirect) {
            pillClass = 'st-redirect';
            pillText = `${statusCode} &rarr; ${finalStatus}`;
            row.classList.add('st-redirect');
        } else if (statusCode >= 200 && statusCode < 300) {
            pillClass = 'st-ok';
            pillText = `${statusCode} OK`;
            row.classList.add('st-ok');
        } else {
            pillClass = 'st-broken';
            pillText = `${statusCode} ${t('status_error')}`;
            row.classList.add('st-broken');
        }
    }

    // Redirect Chain Button
    if (isRedirect && result.redirectChain) {
        statusHtml += `
         <div class="redirect-wrapper">
           <span class="status-pill ${pillClass}">
               ${statusCode} <span style="font-size:10px">➡</span> ${finalStatus}
           </span>
           <div class="redirect-tooltip">
             <strong>Redirect Chain:</strong>
             ${result.redirectChain.map(s => `<div class="chain-step">${s.status} : ${truncate(s.url, 40)}</div>`).join('')}
             <div class="chain-step">➡ ${finalStatus || '?'} : ${truncate(result.finalUrl, 40)}</div>
           </div>
         </div>
       `;
    } else {
        statusHtml += `<span class="status-pill ${pillClass}" title="${result.error || ''}">${pillText}</span>`;
    }

    const uObj = new URL(link.href);
    const isAds = link.href.includes('aff=') || link.href.includes('utm_source');
    const isPhish = link.href.includes('.tk');

    if (isAds) statusHtml += ` <span class="badge badge-sponsored">💲 ${t('text_ads')}</span>`;
    if (isPhish) statusHtml += ` <span class="danger-alert">⚠️ ${t('danger_tld')}</span>`;

    const ext = uObj.pathname.split('.').pop().toLowerCase();
    if (['exe', 'zip', 'rar', 'dmg'].includes(ext)) {
        statusHtml += `<div class="danger-alert">⚠️ ${t('danger_download')}</div>`;
    }

    let metaHtml = '<div class="meta-row">';
    if (result.duration) {
        const isSlow = result.duration > 1000;
        const latClass = isSlow ? 'meta-slow' : 'meta-fast';
        metaHtml += `<span class="${latClass}">⚡ ${Math.round(result.duration)}ms</span>`;
    }
    if (result.contentType) {
        let type = result.contentType.split(';')[0].split('/')[1] || 'unk';
        if (result.contentType.includes('html')) type = 'HTML';
        metaHtml += `<span class="meta-tag">📄 ${type.toUpperCase().substring(0, 5)}</span>`;
    }
    if (result.contentLength) {
        const mb = (result.contentLength / (1024 * 1024));
        const sizeStr = mb >= 1 ? `${mb.toFixed(2)}MB` : `${(result.contentLength / 1024).toFixed(0)}KB`;
        metaHtml += `<span class="meta-tag">📦 ${sizeStr}</span>`;
    }
    metaHtml += '</div>';
    statusHtml += metaHtml;

    if (link.isJsOnly) {
        const anchorCell = row.querySelector('.cell-anchor');
        if (anchorCell && !anchorCell.innerHTML.includes('badge-js')) {
            anchorCell.parentElement.innerHTML += ` <span class="badge badge-js" title="Generato via JS">JS</span>`;
        }
    }

    cell.innerHTML = statusHtml;
}
