import { Crawler } from '../js/crawler.js';
import { CONFIG } from '../js/config.js';

describe('Crawler Security', () => {
    let crawler;

    beforeEach(() => {
        crawler = new Crawler({ startUrl: 'https://example.com' });
    });

    test('isValidTargetUrl blocks non-http protocols', () => {
        expect(crawler.isValidTargetUrl('ftp://example.com')).toBe(false);
        expect(crawler.isValidTargetUrl('file:///etc/passwd')).toBe(false);
        expect(crawler.isValidTargetUrl('javascript:alert(1)')).toBe(false);
    });

    test('isValidTargetUrl blocks localhost and private IPs', () => {
        expect(crawler.isValidTargetUrl('http://localhost:3000')).toBe(false);
        expect(crawler.isValidTargetUrl('http://127.0.0.1')).toBe(false);
        expect(crawler.isValidTargetUrl('http://192.168.1.1')).toBe(false);
        expect(crawler.isValidTargetUrl('http://10.0.0.5')).toBe(false);
        expect(crawler.isValidTargetUrl('http://[::1]')).toBe(false);
    });

    test('isValidTargetUrl allows valid public URLs', () => {
        expect(crawler.isValidTargetUrl('https://google.com')).toBe(true);
        expect(crawler.isValidTargetUrl('https://example.com/page')).toBe(true);
    });
});
