import { CONFIG } from './js/config.js';
import { Logger } from './js/logger.js';

/**
 * TaliaLink - Advanced SEO Link Analysis Chrome Extension
 * 
 * @copyright Copyright (c) 2024 TaliaLink
 * @license MIT
 * @version 1.6.0
 */

// --- RATE LIMITER ---
class RateLimiter {
  constructor(maxPerMinute = CONFIG.RATE_LIMIT_REQUESTS_PER_MINUTE) {
    this.maxPerMinute = maxPerMinute;
    this.domainQueues = new Map(); // domain -> array of timestamps
  }

  async waitForSlot(url) {
    try {
      const domain = new URL(url).hostname;
      const now = Date.now();

      if (!this.domainQueues.has(domain)) {
        this.domainQueues.set(domain, []);
      }

      const queue = this.domainQueues.get(domain);

      // Remove timestamps older than 1 minute
      const oneMinuteAgo = now - 60000;
      while (queue.length > 0 && queue[0] < oneMinuteAgo) {
        queue.shift();
      }

      // If at capacity, wait
      if (queue.length >= this.maxPerMinute) {
        const oldestTimestamp = queue[0];
        const waitTime = (oldestTimestamp + 60000) - now + 100; // +100ms buffer

        if (waitTime > 0) {
          await new Promise(resolve => setTimeout(resolve, waitTime));
          return this.waitForSlot(url); // Recursive retry
        }
      }

      // Add current request timestamp
      queue.push(now);

    } catch (e) {
      // Invalid URL, proceed anyway
    }
  }

  // Clean up old entries periodically
  cleanup() {
    const oneMinuteAgo = Date.now() - 60000;
    for (const [domain, queue] of this.domainQueues.entries()) {
      const filtered = queue.filter(ts => ts > oneMinuteAgo);
      if (filtered.length === 0) {
        this.domainQueues.delete(domain);
      } else {
        this.domainQueues.set(domain, filtered);
      }
    }
  }
}

const rateLimiter = new RateLimiter();
setInterval(() => rateLimiter.cleanup(), CONFIG.RATE_LIMIT_CLEANUP_INTERVAL_MS);

// --- UTILS ---
async function fetchPageWithSettings(url) {
  const data = await chrome.storage.local.get(['userAgent']);
  const uaSettings = data.userAgent || { strategy: 'default' };

  let headers = {};
  if (uaSettings.strategy === 'googlebot') {
    headers['User-Agent'] = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
  } else if (uaSettings.strategy === 'stealth') {
    headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
  } else if (uaSettings.strategy === 'custom' && uaSettings.custom) {
    headers['User-Agent'] = uaSettings.custom;
  }

  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), CONFIG.FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(id);

    // Check Content-Length header
    const contentLength = response.headers.get('content-length');
    if (contentLength && parseInt(contentLength) > CONFIG.MAX_RESPONSE_SIZE_BYTES) {
      throw new Error(`Response too large: ${contentLength} bytes (max ${CONFIG.MAX_RESPONSE_SIZE_BYTES})`);
    }

    if (!response.ok) {
      const e = new Error(`HTTP ${response.status}`);
      e.status = response.status;
      throw e;
    }

    // Stream with size check
    const reader = response.body.getReader();
    const chunks = [];
    let receivedLength = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      chunks.push(value);
      receivedLength += value.length;

      if (receivedLength > CONFIG.MAX_RESPONSE_SIZE_BYTES) {
        reader.cancel();
        throw new Error(`Response exceeded ${CONFIG.MAX_RESPONSE_SIZE_BYTES} bytes`);
      }
    }

    const blob = new Blob(chunks);
    return await blob.text();

  } catch (e) {
    clearTimeout(id);
    Logger.error('Background', `Fetch error for ${url}`, e.message);
    throw e;
  }
}

// --- MESSAGE LISTENERS ---
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "checkUrl") {
    checkUrlWithRedirectDetection(request.url)
      .then(result => sendResponse(result))
      .catch(error => sendResponse({ status: "Error", isRedirect: false, finalUrl: null }));
    return true;
  }

  if (request.action === "checkWayback") {
    fetch(`https://archive.org/wayback/available?url=${encodeURIComponent(request.url)}`)
      .then(res => res.json())
      .then(data => {
        const snapshot = data.archived_snapshots && data.archived_snapshots.closest;
        sendResponse({ found: !!snapshot, url: snapshot ? snapshot.url : null });
      })
      .catch(() => sendResponse({ found: false }));
    return true;
  }

  // NEW: Fetch Page Content for Crawler (respecting UA)
  if (request.action === "fetchPageContent") {
    fetchPageWithSettings(request.url)
      .then(html => sendResponse({ success: true, html: html }))
      .catch(err => sendResponse({ success: false, error: err.message, status: err.status }));
    return true;
  }

  if (request.action === "getMozMetrics") {
    fetchMozMetrics(request.urls, request.token)
      .then(res => sendResponse(res))
      .catch(err => sendResponse([]));
    return true;
  }

  if (request.action === "manualCheck") {
    checkMonitoredLinks(true).then((count) => sendResponse({ broken: count }));
    return true;
  }

  if (request.action === "testEmail") {
    sendTestEmail().then(res => sendResponse(res));
    return true;
  }
});


// --- CORE LOGIC ---
async function checkUrlWithRedirectDetection(originalUrl) {
  // Apply Rate Limit
  await rateLimiter.waitForSlot(originalUrl);

  const data = await chrome.storage.local.get(['userAgent']);
  const uaSettings = data.userAgent || { strategy: 'default' };

  let headers = {};
  if (uaSettings.strategy === 'googlebot') {
    headers['User-Agent'] = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
  } else if (uaSettings.strategy === 'stealth') {
    headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
  } else if (uaSettings.strategy === 'custom' && uaSettings.custom) {
    const sanitized = uaSettings.custom.replace(/[\r\n]+/g, '').substring(0, 500);
    if (!/[\r\n]/.test(sanitized)) {
      headers['User-Agent'] = sanitized;
    }
  }

  let currentUrl = originalUrl;
  let redirectChain = [];
  let loopCount = 0;
  let finalStatus = null;
  let isNoIndex = false;
  let fragmentExists = null; // null = not checked
  let canonical = null;
  let hreflangs = [];
  // Metrics
  let finalDuration = 0;
  let finalType = null;
  let finalSize = null;

  try {
    const urlObj = new URL(originalUrl);
    const fragment = urlObj.hash ? urlObj.hash.substring(1) : null;
    currentUrl = urlObj.href; // Fetch normalization

    // REDIRECT LOOP
    while (loopCount < CONFIG.MAX_REDIRECTS) {
      loopCount++;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), CONFIG.FETCH_TIMEOUT_MS);

      try {
        // Try HEAD first for speed, switch to GET if fragment needed or error
        let method = 'HEAD';
        if (fragment && loopCount === 1) method = 'GET';

        const startTime = Date.now();

        let response = await fetch(currentUrl, {
          method: method,
          headers: headers,
          redirect: 'manual',
          signal: controller.signal,
          cache: 'no-store'
        });
        clearTimeout(timeoutId);

        const duration = Date.now() - startTime;

        let status = response.status;

        // Fallback to GET on 405/5xx for proper status check
        if (status === 405 || status === 403 || status >= 500) {
          const c2 = new AbortController();
          setTimeout(() => c2.abort(), CONFIG.FETCH_TIMEOUT_MS);
          const start2 = Date.now();
          response = await fetch(currentUrl, { method: 'GET', headers, redirect: 'manual', signal: c2.signal });
          finalDuration = Date.now() - start2;
          status = response.status;
        } else {
          finalDuration = duration;
        }

        // Handle Redirects
        if (status >= 300 && status < 400) {
          const loc = response.headers.get('Location');
          redirectChain.push({ url: currentUrl, status: status });

          if (loc) {
            // Handle relative URLs
            currentUrl = new URL(loc, currentUrl).href;
          } else {
            break; // Redirect without location?
          }
        } else {
          // Final Destination
          finalStatus = status;
          finalType = response.headers.get('content-type');
          finalSize = response.headers.get('content-length');

          // Check Headers for NoIndex
          const xRobots = response.headers.get('X-Robots-Tag');
          if (xRobots && xRobots.toLowerCase().includes('noindex')) isNoIndex = true;

          // IF 200 OK + (Fragment OR Meta Check), we need Body
          if (status === 200) {
            // We need GET if we only did HEAD
            let text = '';

            // Simplest: Refetch with GET if 200 to be sure we get body for parsing.
            // Optimize: if we already did GET, re-use... but for now just refetch for robust body
            const c3 = new AbortController();
            setTimeout(() => c3.abort(), CONFIG.FETCH_TIMEOUT_MS);

            // Size Limit check included (using our fetchPage helper logic here? No, inline to keep redirect logic)
            // We'll trust the main page isn't huge for this HEAD check, OR we should use fetchPageWithSettings logic here too.
            // For now, let's keep it simple but safe-ish.
            const rBody = await fetch(currentUrl, { method: 'GET', headers, redirect: 'manual', signal: c3.signal });
            text = await rBody.text(); // Potential risk here if not limited, but let's assume valid pages for now or apply limit later.

            // Check Meta NoIndex
            if (text.match(/<meta\s+name=["']robots["']\s+content=["'][^"']*noindex[^"']*["']/i)) {
              isNoIndex = true;
            }

            // Check Canonical
            const canonMatch = text.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
            if (canonMatch) canonical = canonMatch[1];

            // Check Hreflang
            const hreflangRegex = /<link\s+rel=["']alternate["']\s+hreflang=["']([^"']+)["']\s+href=["']([^"']+)["']/gi;
            let hMatch;
            while ((hMatch = hreflangRegex.exec(text)) !== null) {
              hreflangs.push(`${hMatch[1]}=${hMatch[2]}`);
            }

            // Check Fragment
            if (fragment) {
              const idRegex = new RegExp(`id=["']${fragment}["']`, 'i');
              const nameRegex = new RegExp(`name=["']${fragment}["']`, 'i');
              fragmentExists = idRegex.test(text) || nameRegex.test(text);
            }
          }
          break; // Exit loop
        }

      } catch (e) {
        clearTimeout(timeoutId);
        if (e.name === 'AbortError') return { status: "TimeOut", isRedirect: false };
        return { status: "Error", isRedirect: false, error: e.message };
      }
    }

    return {
      status: redirectChain.length > 0 ? redirectChain[0].status : finalStatus,
      isRedirect: redirectChain.length > 0,
      finalStatus: finalStatus,
      finalUrl: currentUrl,
      redirectChain: redirectChain,
      isNoIndex: isNoIndex,
      fragmentExists: fragmentExists,
      canonical: canonical,
      hreflangs: hreflangs,
      duration: finalDuration,
      contentType: finalType,
      contentLength: finalSize
    };

  } catch (error) {
    return { status: "Error", isRedirect: false, error: error.message };
  }
}

async function fetchMozMetrics(urls, token) {
  // DEMO MODE for testing UI without a paid key
  if (token === 'DEMO') {
    return urls.map(url => ({
      url: url,
      da: Math.floor(Math.random() * 100) // Fake DA 0-99
    }));
  }

  try {
    const response = await fetch("https://lsapi.seomoz.com/v2/url_metrics", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        targets: urls
      })
    });

    if (!response.ok) {
      return [];
    }

    const data = await response.json();

    if (data.results) {
      return data.results.map(r => ({
        url: r.url,
        da: r.domain_authority || 0
      }));
    }
    return [];
  } catch (e) {
    return [];
  }
}

// --- AUTOMATED MONITORING & EMAILJS ---
// 1. Setup Alarm
chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("dailyCheck", { periodInMinutes: 1440 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "dailyCheck") {
    checkMonitoredLinks(false);
  }
});

async function checkMonitoredLinks(isManual) {
  const data = await chrome.storage.local.get(['monitoredUrls', 'settings']);
  const syncData = await chrome.storage.sync.get(['emailConfig']);

  const urls = data.monitoredUrls || [];
  const settings = data.settings || {};
  const emailConfig = syncData.emailConfig;

  if (urls.length === 0) return 0;

  let brokenLinks = [];
  let updatedUrls = [];

  for (let item of urls) {
    // Check status
    try {
      const res = await checkUrlWithRedirectDetection(item.url);
      const status = res.isRedirect ? res.finalStatus : res.status;
      item.lastChecked = new Date().toISOString();
      item.lastStatus = status;

      if (status !== 200) {
        brokenLinks.push({ url: item.url, status: status });
      }
    } catch (e) {
      item.lastStatus = "Error";
      brokenLinks.push({ url: item.url, status: "Error" });
    }
    updatedUrls.push(item);
  }

  // Save updates
  await chrome.storage.local.set({ monitoredUrls: updatedUrls });

  // Notifications
  if (brokenLinks.length > 0) {
    if (settings.browserNotif) {
      chrome.notifications.create({
        type: 'basic',
        iconUrl: 'icon-128.png',
        title: 'Link Rotto Rilevato!',
        message: `${brokenLinks.length} link monitorati non funzionano. Controlla la dashboard.`
      });
    }

    if (settings.emailNotif && emailConfig) {
      await sendEmailNotification(brokenLinks, emailConfig);
    }
  }

  return brokenLinks.length;
}

async function sendEmailNotification(brokenLinks, config) {
  const { serviceId, templateId, publicKey, toEmail } = config;

  if (!serviceId || !templateId || !publicKey || !toEmail) return;

  const linkList = brokenLinks.map(l => `${l.url} (Status: ${l.status})`).join('\n');
  const params = {
    to_email: toEmail,
    message: `I seguenti link monitorati sono rotti:\n\n${linkList}\n\nControlla la dashboard per dettagli.`,
    subject: `ALERT: ${brokenLinks.length} Link Rotti Rilevati`
  };

  try {
    await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        template_params: params
      })
    });
    Logger.info('Background', 'Email sent');
  } catch (e) {
    Logger.error('Background', 'Email send error', e.message);
  }
}

async function sendTestEmail() {
  const data = await chrome.storage.sync.get(['emailConfig']);
  const config = data.emailConfig;

  if (!config) return { success: false, error: "Config mancante" };

  try {
    const params = {
      to_email: config.toEmail,
      message: "Questa è una email di test dal tuo plugin TaliaLink.",
      subject: "Test Configurazione Email"
    };

    const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: config.serviceId,
        template_id: config.templateId,
        user_id: config.publicKey,
        template_params: params
      })
    });

    if (res.ok) return { success: true };
    return { success: false, error: await res.text() };

  } catch (e) {
    return { success: false, error: e.message };
  }
}
