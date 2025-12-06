/**
 * TaliaLink - Advanced SEO Link Analysis Chrome Extension
 * 
 * @copyright Copyright (c) 2024 TaliaLink
 * @license MIT
 * @version 1.6.0
 */

import { CONFIG } from './config.js';

export class Logger {
    static LOG_LEVELS = {
        ERROR: 0,
        WARN: 1,
        INFO: 2,
        DEBUG: 3
    };

    static currentLevel = Logger.LOG_LEVELS.INFO;

    static log(level, context, message, data = null) {
        if (level > Logger.currentLevel) return;

        const timestamp = new Date().toISOString();
        const levelName = Object.keys(Logger.LOG_LEVELS).find(
            k => Logger.LOG_LEVELS[k] === level
        );

        const logEntry = {
            timestamp,
            level: levelName,
            context,
            message,
            data
        };

        // Console output
        const method = level === 0 ? 'error' : level === 1 ? 'warn' : 'log';
        // Use consistent styling if supported, or just plain text
        console[method](`[TaliaLink:${context}] ${message}`, data || '');

        // Persist Errors
        if (level === 0) {
            Logger.saveError(logEntry);
        }
    }

    static error(context, message, data) {
        Logger.log(Logger.LOG_LEVELS.ERROR, context, message, data);
    }

    static warn(context, message, data) {
        Logger.log(Logger.LOG_LEVELS.WARN, context, message, data);
    }

    static info(context, message, data) {
        Logger.log(Logger.LOG_LEVELS.INFO, context, message, data);
    }

    static debug(context, message, data) {
        Logger.log(Logger.LOG_LEVELS.DEBUG, context, message, data);
    }

    static saveError(logEntry) {
        chrome.storage.local.get(['errorLogs'], (res) => {
            const errors = res.errorLogs || [];
            errors.unshift(logEntry);
            if (errors.length > CONFIG.MAX_ERROR_LOGS) errors.pop();
            chrome.storage.local.set({ errorLogs: errors });
        });
    }
}
