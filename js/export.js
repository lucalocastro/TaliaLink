/**
 * Export functionality for CSV, JSON, Markdown
 */
import { escapeHtml } from './utils.js';

export function setupExportHandlers(analysisResults) {
    // Export CSV
    document.getElementById('downloadCsvBtn').addEventListener('click', () => {
        if (analysisResults.length === 0) return alert('Nessun dato.');
        const headers = ['Anchor,URL,Status,FinalStatus,Type,Rel,TargetBlank,IsSafe,Duration,Size,Zone,Contrasto'];
        const rows = analysisResults.map(r =>
            `"${(r.anchorText || '').replace(/"/g, '""')}","${(r.url || '').replace(/"/g, '""')}",${r.statusCode},${r.finalStatus},${r.type},${r.rel},${r.hasTargetBlank},${r.isSafe},${r.duration || 0},${r.contentLength || 0},${r.infoType || ''}`
        );
        const blob = new Blob([headers.concat(rows).join('\n')], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = 'report.csv';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
    });

    // Export JSON
    document.getElementById('downloadJsonBtn').addEventListener('click', () => {
        if (analysisResults.length === 0) return alert('Nessun dato.');
        const blob = new Blob([JSON.stringify(analysisResults, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url; a.download = 'report.json';
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
    });

    // Export MD
    document.getElementById('copyMdBtn').addEventListener('click', () => {
        if (analysisResults.length === 0) return alert('Nessun dato.');
        let md = '# Link Report\n\n| Anchor | URL | Status | Final |\n|---|---|---|---|\n';
        analysisResults.forEach(r => md += `| ${(r.anchorText || '').trim() || 'No Text'} | ${r.url} | ${r.statusCode} | ${r.finalStatus} |\n`);
        navigator.clipboard.writeText(md);
        alert('Report Markdown copiato negli appunti!');
    });

    // Copy Broken links
    document.getElementById('copyBrokenBtn').addEventListener('click', () => {
        const broken = analysisResults.filter(r => r.finalStatus != 200).map(r => r.url);
        if (broken.length > 0) {
            navigator.clipboard.writeText(broken.join('\n'));
            const btn = document.getElementById('copyBrokenBtn');
            const originalText = btn.innerHTML;
            btn.innerHTML = "✅ Copiati!";
            setTimeout(() => btn.innerHTML = originalText, 2000);
        } else {
            alert("Nessun link rotto trovato!");
        }
    });
}
