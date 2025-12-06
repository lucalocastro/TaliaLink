import { jest } from '@jest/globals';

global.chrome = {
    runtime: {
        sendMessage: jest.fn(),
        onMessage: { addListener: jest.fn() }
    },
    storage: {
        local: { get: jest.fn(), set: jest.fn() },
        sync: { get: jest.fn(), set: jest.fn() }
    },
    alarms: { create: jest.fn(), onAlarm: { addListener: jest.fn() } }
};

global.fetch = jest.fn();
