import { z } from 'zod';

// Runs before the app's own code. Zod otherwise tests whether `new Function` works the first time it builds
// a schema; under the app's Content Security Policy (no eval) that test is blocked and reported as a
// violation on every page. With jitless it never tries, and parsing is the same, without the compiled fast path.
z.config({ jitless: true });
