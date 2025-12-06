/**
 * TaliaLink - Advanced SEO Link Analysis Chrome Extension
 * Site Audit Crawler Module
 * 
 * @copyright Copyright (c) 2024 TaliaLink
 * @license MIT
 * @version 1.6.0
 */

export class Crawler {
    constructor(config) {
        this.startUrl = config.startUrl;
        this.mode = config.mode || 'url'; // 'url' or 'sitemap'
        this.maxDepth = config.maxDepth || 2;
        this.maxPages = config.maxPages || 100;
        this.onProgress = config.onProgress || (() => { });
        this.onComplete = config.onComplete || (() => { });

        this.visited = new Set();
        this.linkCache = new Map(); // Cache link check results
        this.queue = [];
        this.results = [];
        this.isRunning = false;

        try {
            this.baseDomain = new URL(this.startUrl).hostname;
        } catch (e) {
            this.baseDomain = '';
        }
    }


    async start() {
        if (this.isRunning) return;
        this.isRunning = true;
        this.visited.clear();
        this.linkCache.clear();
        this.results = [];

        if (this.mode === 'sitemap') {
            await this.fetchSitemap(this.startUrl);
        } else {
            this.queue = [{ url: this.startUrl, depth: 0 }];
        }

        await this.processQueue();
    }

    async fetchSitemap(url) {
        try {
            this.onProgress({ status: 'fetching_sitemap', url: url, scanned: 0, queue: 0 });
            // Use fetchPage logic to get XML content
            const response = await new Promise((resolve, reject) => {
                chrome.runtime.sendMessage({ action: "fetchPageContent", url: url }, res => {
                    if (res && res.success) resolve(res.html);
                    else reject(new Error(res ? res.error : "Network Error"));
                });
            });

            const parser = new DOMParser();
            const xml = parser.parseFromString(response, "text/xml");
            const locs = xml.querySelectorAll("loc");

            locs.forEach(loc => {
                const link = loc.textContent.trim();
                if (link) this.queue.push({ url: link, depth: 0 });
            });

            // If queue is empty, maybe it's a sitemap index? 
            // For now assume standard sitemap.
            if (this.queue.length === 0) {
                console.warn("No URLs found in sitemap.");
            }

        } catch (e) {
            console.error("Sitemap Error", e);
            this.results.push({ url: url, status: 'Error', error: "Sitemap Fetch Error: " + e.message, depth: 0, links: 0, brokenLinks: 0, brokenDetails: [] });
        }
    }

    stop() {
        this.isRunning = false;
    }

    async processQueue() {
        // Concurrency Settings
        const MAX_CONCURRENT_PAGES = 3;
        const processing = new Set();
        // Delay to prevent rate limiting/congestion
        const DELAY_MS = 200;

        while (this.isRunning && (this.queue.length > 0 || processing.size > 0)) {
            if (this.results.length >= this.maxPages) break;

            // Fill slots
            while (this.isRunning && processing.size < MAX_CONCURRENT_PAGES && this.queue.length > 0 && this.results.length < this.maxPages) {
                const item = this.queue.shift();
                const normalizedUrl = this.normalizeUrl(item.url);

                if (this.visited.has(normalizedUrl)) continue;
                this.visited.add(normalizedUrl);

                // Add slight random delay to stagger requests
                await this.delay(Math.random() * DELAY_MS);

                const promise = this.processPage(item).then(() => {
                    processing.delete(promise);
                });
                processing.add(promise);
            }

            // Wait for at least one to finish before looping to refill
            if (processing.size > 0) {
                await Promise.race(processing);
            } else {
                break; // No processing and empty queue
            }
        }

        this.isRunning = false;
        this.onComplete(this.results);
    }

    async processPage(current) {
        try {
            this.onProgress({
                status: 'fetching',
                url: current.url,
                scanned: this.results.length,
                queue: this.queue.length
            });

            // Retry logic for main page fetch
            let pageData = null;
            let fetchError = null;
            for (let attempt = 0; attempt < 3; attempt++) {
                try {
                    pageData = await this.fetchPage(current.url);
                    break;
                } catch (e) {
                    fetchError = e;
                    if (attempt < 2) await this.delay(1000); // Wait 1s before retry
                }
            }

            if (!pageData) throw fetchError || new Error("Failed to fetch after 3 attempts");

            // Get unique links on this page
            const uniqueLinks = [...new Set(pageData.links)];

            // Check ALL links
            const brokenLinks = [];
            const linksToCheck = uniqueLinks;
            const batchSize = 10;

            for (let i = 0; i < linksToCheck.length; i += batchSize) {
                if (!this.isRunning) break;
                const batch = linksToCheck.slice(i, i + batchSize);

                const batchResults = await Promise.all(batch.map(link => this.checkLink(link)));

                batchResults.forEach((result, batchIndex) => {
                    const linkUrl = batch[batchIndex];
                    if (result.broken) {
                        brokenLinks.push({ url: linkUrl, status: result.status });
                    }
                });
            }

            this.results.push({
                url: current.url,
                status: pageData.status,
                title: pageData.title,
                links: uniqueLinks.length,
                internalLinks: uniqueLinks.filter(l => this.isInternal(l)), // Save edges for Graph
                depth: current.depth,
                brokenLinks: brokenLinks.length,
                brokenDetails: brokenLinks
            });

            // Queue internal links
            if (current.depth < this.maxDepth) {
                for (const link of uniqueLinks) {
                    if (this.isInternal(link) && !this.visited.has(this.normalizeUrl(link))) {
                        this.queue.push({ url: link, depth: current.depth + 1 });
                    }
                }
            }

        } catch (error) {
            console.error(`Crawl error for ${current.url}:`, error.message);
            this.results.push({
                url: current.url,
                status: 'Error',
                error: error.message,
                depth: current.depth,
                links: 0,
                brokenLinks: 0,
                brokenDetails: []
            });
        }
    }

    isValidTargetUrl(url) {
        try {
            const u = new URL(url);
            if (!['http:', 'https:'].includes(u.protocol)) return false;

            const host = u.hostname;
            // Block Localhost
            if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]') return false;

            // Block Private IPs (Simple Regex)
            // 10.x.x.x
            if (host.startsWith('10.')) return false;
            // 192.168.x.x
            if (host.startsWith('192.168.')) return false;
            // 172.16.x.x - 172.31.x.x
            if (host.match(/^172\.(1[6-9]|2[0-9]|3[0-1])\./)) return false;

            return true;
        } catch (e) {
            return false;
        }
    }

    async checkLink(url) {
        // Validation (SSRF Protection)
        if (!this.isValidTargetUrl(url)) {
            const result = { status: 'Blocked', broken: true, error: 'Invalid or blocked URL' };
            this.linkCache.set(url, result);
            return result;
        }

        // Use cache
        if (this.linkCache.has(url)) {
            return this.linkCache.get(url);
        }

        const doCheck = () => new Promise(resolve => {
            chrome.runtime.sendMessage({ action: "checkUrl", url: url }, (res) => {
                let result;
                if (!res || res.status === 'Error') {
                    result = { status: 'Error', broken: true, error: res ? res.error : 'No response' };
                } else {
                    const status = res.isRedirect ? res.finalStatus : res.status;
                    const isBroken = status >= 400 || status === 'Error';
                    result = {
                        status: status,
                        broken: isBroken,
                        finalUrl: res.finalUrl,
                        isRedirect: res.isRedirect
                    };
                }
                resolve(result);
            });
        });

        // Simple retry for checkLink errors (transient)
        let res = await doCheck();
        if (res.status === 'Error') {
            await this.delay(500);
            res = await doCheck();
        }

        this.linkCache.set(url, res);
        return res;
    }

    async fetchPage(url) {
        return new Promise((resolve, reject) => {
            chrome.runtime.sendMessage({ action: "fetchPageContent", url: url }, async (response) => {
                if (!response || !response.success) {
                    reject(new Error(response ? (response.error || `HTTP ${response.status}`) : "Network Error"));
                    return;
                }

                const html = response.html;
                const parser = new DOMParser();
                const doc = parser.parseFromString(html, 'text/html');

                const title = doc.querySelector('title')?.textContent || '';

                // Detect <base> tag for correct relative parsing
                const baseTag = doc.querySelector('base[href]');
                const baseUrl = baseTag ? new URL(baseTag.getAttribute('href'), url).href : url;

                // Extract all links and resolve relative URLs
                const links = [];
                doc.querySelectorAll('a[href]').forEach(a => {
                    try {
                        const href = a.getAttribute('href');
                        if (href && !href.startsWith('#') && !href.startsWith('javascript:') && !href.startsWith('mailto:')) {
                            // Resolve against baseUrl (which defaults to page url if no <base> tag)
                            const absoluteUrl = new URL(href, baseUrl).href;
                            if (absoluteUrl.startsWith('http')) {
                                links.push(absoluteUrl);
                            }
                        }
                    } catch (e) {
                        // Invalid URL, skip
                    }
                });

                resolve({ status: 200, title, links });
            });
        });
    }

    normalizeUrl(url) {
        try {
            const u = new URL(url);
            let path = u.pathname;
            // DONT remove trailing slash! It breaks relative URL resolution (new URL('foo', 'bar') vs 'bar/')
            // if (path.endsWith('/') && path.length > 1) path = path.slice(0, -1);

            // Sort query params or remove them? Keeping them is safer for now but might cause loops.
            // Let's at least remove hash which URL() does, but let's be explicit
            u.hash = '';

            return `${u.origin}${path}${u.search}`;
        } catch (e) {
            return url;
        }
    }

    isInternal(url) {
        try {
            const u = new URL(url);
            return u.hostname === this.baseDomain || u.hostname.endsWith(`.${this.baseDomain}`);
        } catch (e) {
            return false;
        }
    }

    delay(ms) {
        return new Promise(r => setTimeout(r, ms));
    }
}
