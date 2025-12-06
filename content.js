if (window.hasOcchialiniChecker) {
  // Script already loaded
} else {
  window.hasOcchialiniChecker = true;

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {

    // 1. ESTRAZIONE LINK & JS DETECTION
    if (request.action === "getLinks") {
      (async () => {
        let rawHtml = '';
        try {
          const response = await fetch(window.location.href);
          rawHtml = await response.text();
        } catch (e) {
          // Ignored
        }

        // Estrai tutti gli href dal sorgente grezzo (Regex semplice)
        const sourceHrefs = new Set();
        const regex = /href=["']([^"']+)["']/g;
        let match;
        while ((match = regex.exec(rawHtml)) !== null) {
          sourceHrefs.add(match[1]); // Cattura il valore esatto dell'attributo
        }

        // Helper Functions (Zone & Contrast)
        function getZone(el) {
          let p = el.parentElement;
          while (p) {
            const tag = p.tagName.toLowerCase();
            if (tag === 'nav' || p.className.includes('nav') || p.className.includes('menu')) return 'NAV';
            if (tag === 'footer' || p.className.includes('footer')) return 'FOOTER';
            if (tag === 'aside' || p.className.includes('sidebar') || p.id.includes('sidebar')) return 'SIDEBAR';
            if (tag === 'main' || tag === 'article' || p.className.includes('content') || p.id.includes('content') || p.className.includes('body')) return 'BODY';
            p = p.parentElement;
          }
          return 'BODY'; // Default fallback
        }

        function parseColor(c) {
          if (!c) return null;
          const m = c.match(/\d+(\.\d+)?/g);
          if (m && m.length >= 3) return { r: +m[0], g: +m[1], b: +m[2], a: m[3] ? +m[3] : 1 };
          return null;
        }

        function getLum(c) {
          const v = [c.r, c.g, c.b].map(x => {
            x /= 255;
            return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
          });
          return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
        }

        const links = document.querySelectorAll("a");
        const urlMap = new Map();
        const currentHostname = window.location.hostname;

        links.forEach(link => {
          const href = link.href;
          if (!href || !(href.startsWith("http"))) return; // Ignore js: mailto: tel:

          // --- Type Calculation ---
          let linkType = 'External';
          try {
            const u = new URL(href);
            if (u.hostname === currentHostname || u.hostname.endsWith('.' + currentHostname)) {
              linkType = 'Internal';
            }
          } catch (e) { }

          const rawHref = link.getAttribute('href') || '';
          const isJsOnly = rawHtml && !sourceHrefs.has(rawHref);

          // --- 1. Link Zoning ---
          const zone = getZone(link);

          // --- 2. Contrast Checker ---
          let contrast = 21; // Default Max
          try {
            const style = window.getComputedStyle(link);
            const fg = parseColor(style.color);
            if (fg) {
              let bg = null;
              let p = link;
              // Traverse up to find non-transparent bg
              while (p && p !== document) {
                const s = window.getComputedStyle(p);
                const c = parseColor(s.backgroundColor);
                if (c && c.a > 0) { // If visible
                  bg = c;
                  break;
                }
                p = p.parentElement;
              }
              if (!bg) bg = { r: 255, g: 255, b: 255 }; // Assume White if no root bg

              const l1 = getLum(fg) + 0.05;
              const l2 = getLum(bg) + 0.05;
              contrast = (Math.max(l1, l2) / Math.min(l1, l2));
            }
          } catch (e) { }

          // --- 3. Rel & Safety ---
          const text = link.innerText.trim() || (link.querySelector('img') ? "[IMMAGINE]" : "[Vuoto]");
          const relAttribute = link.getAttribute('rel') || '';
          const lowerRel = relAttribute.toLowerCase();

          const isNofollow = lowerRel.includes('nofollow');
          const isSponsored = lowerRel.includes('sponsored');
          const isUGC = lowerRel.includes('ugc');

          const targetAttr = link.getAttribute('target');
          const hasTargetBlank = targetAttr === '_blank';
          const hasNoopener = lowerRel.includes('noopener');
          const hasNoreferrer = lowerRel.includes('noreferrer');

          let relTypes = [];
          if (isNofollow) relTypes.push('NoFollow');
          if (isSponsored) relTypes.push('Sponsored');
          if (isUGC) relTypes.push('UGC');
          if (relTypes.length === 0) relTypes.push('DoFollow');

          // --- AGGREGATION (Duplicate Handling) ---
          if (!urlMap.has(href)) {
            urlMap.set(href, {
              text: text,
              href: href,
              type: linkType, // NEW FIELD
              rel: relTypes.join(' '),
              hasTargetBlank: hasTargetBlank,
              isSafe: !hasTargetBlank || (hasNoopener || hasNoreferrer),
              isJsOnly: isJsOnly,
              zone: zone,
              contrast: contrast,
              count: 0
            });
          }

          const entry = urlMap.get(href);
          entry.count++;
          // Maintain Lowest Contrast Found
          if (contrast < entry.contrast) entry.contrast = contrast;
          // Maintain "Best" Zone (Body > Nav > Sidebar > Footer)
          const zP = { 'BODY': 4, 'NAV': 3, 'SIDEBAR': 2, 'FOOTER': 1 };
          if ((zP[zone] || 0) > (zP[entry.zone] || 0)) entry.zone = zone;
        });

        const linkData = Array.from(urlMap.values());
        sendResponse({ links: linkData });
      })();
      return true; // Keep channel open
    }

    // 2. EVIDENZIAZIONE (VISUAL HIGHLIGHT)
    if (request.action === "highlight") {
      const results = request.results; // Riceve i dati filtrati dal popup
      const links = document.querySelectorAll("a");

      // Mappa veloce per trovare i risultati
      const resultMap = new Map();
      results.forEach(res => resultMap.set(res.url, res));

      links.forEach(link => {
        const data = resultMap.get(link.href);
        if (data) {
          link.style.transition = "outline 0.2s ease";
          link.style.borderRadius = "2px";
          link.setAttribute('data-original-title', link.title || '');

          const status = data.finalStatus;

          // Logica Colori
          if (status != 200 && status != '200') {
            // ERRORE (Rosso)
            link.style.outline = "3px solid #ef4444";
            link.style.backgroundColor = "rgba(239, 68, 68, 0.1)";
            link.title = `⚠️ BROKEN: ${status}`;
          } else if (data.rel === 'NoFollow') {
            // NOFOLLOW (Giallo)
            link.style.outline = "2px dashed #f59e0b";
            link.title = `✋ NoFollow`;
          } else {
            // OK (Verde)
            link.style.outline = "2px solid #10b981";
            link.title = `✅ OK (200)`;
          }
        }
      });
    }

    // 4. SCROLL TO (LOCATE)
    if (request.action === "scrollTo") {
      const targetUrl = request.url;
      const links = document.querySelectorAll("a");
      for (const link of links) {
        if (link.href === targetUrl) {
          link.scrollIntoView({ behavior: "smooth", block: "center" });

          // Flash effect
          const originalTrans = link.style.transition;
          const originalOutline = link.style.outline;
          const originalShadow = link.style.boxShadow;

          link.style.transition = "all 0.5s";
          link.style.outline = "5px solid #f43f5e"; // Bright pink
          link.style.boxShadow = "0 0 20px rgba(244, 63, 94, 0.6)";

          setTimeout(() => {
            link.style.outline = originalOutline;
            link.style.boxShadow = originalShadow;
            setTimeout(() => {
              link.style.transition = originalTrans;
            }, 500);
          }, 2000);
          break; // Scroll to first match
        }
      }
    }

    // 3. PULIZIA EVIDENZIAZIONE
    if (request.action === "clearHighlight") {
      document.querySelectorAll("a").forEach(link => {
        link.style.outline = "";
        link.style.backgroundColor = "";
        if (link.hasAttribute('data-original-title')) {
          link.title = link.getAttribute('data-original-title');
          link.removeAttribute('data-original-title');
        }
      });
    }
  });
}