// The renderer chooses its React build at import time. Respect an explicit development build.
process.env.NODE_ENV ??= 'production';
await import('./start.tsx');
export {};
