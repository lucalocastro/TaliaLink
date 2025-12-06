/**
 * Utility functions for string manipulation and safety
 */

export function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

export function truncate(str, len = 60) {
    if (!str) return '';
    return str.length > len ? str.substring(0, len) + '...' : str;
}
