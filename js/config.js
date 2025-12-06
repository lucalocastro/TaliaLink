/**
 * TaliaLink - Advanced SEO Link Analysis Chrome Extension
 * 
 * @copyright Copyright (c) 2024 TaliaLink
 * @license MIT
 * @version 1.6.0
 */

export const CONFIG = {
    // Network
    FETCH_TIMEOUT_MS: 8000,
    MAX_RESPONSE_SIZE_BYTES: 10 * 1024 * 1024, // 10MB
    MAX_REDIRECTS: 15,

    // Rate Limiting
    RATE_LIMIT_REQUESTS_PER_MINUTE: 60,
    RATE_LIMIT_CLEANUP_INTERVAL_MS: 5 * 60 * 1000, // 5 min

    // Crawler
    CRAWLER_MAX_CONCURRENT_PAGES: 3,
    CRAWLER_DELAY_MS: 200,
    CRAWLER_RETRY_ATTEMPTS: 3,
    CRAWLER_RETRY_DELAY_MS: 1000,

    // Storage
    MAX_SCAN_HISTORY_ENTRIES: 20,
    MAX_MONITOR_LOGS: 50,
    MAX_ERROR_LOGS: 100,

    // UI
    FILTER_DEBOUNCE_MS: 300,
    BATCH_SIZE: 5,

    // Security
    MAX_USER_AGENT_LENGTH: 500,
    TRUSTED_DOMAINS: [
        'google.com', 'facebook.com', 'twitter.com',
        'linkedin.com', 'youtube.com', 'instagram.com',
        'amazon.com', 'wikipedia.org', 'microsoft.com', 'apple.com'
    ]
};
