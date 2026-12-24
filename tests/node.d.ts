declare module 'node:fs' { const fs: { readFileSync(path: string): Uint8Array }; export default fs; }
