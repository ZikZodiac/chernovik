import { z } from 'zod';

// Configure before IPC schemas are evaluated under the renderer's no-eval CSP.
z.config({ jitless: true });
