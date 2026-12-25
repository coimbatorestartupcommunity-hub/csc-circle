import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach } from "vitest";
import { cleanup } from "@testing-library/react";

// Tests must be hermetic: never load .env.local / .env.production.local here. Those files hold
// production credentials (and "[SENSITIVE]" placeholders from `vercel env pull`), which made local
// runs differ from CI and could point unit tests at the live database.

// globals:false means React Testing Library's automatic cleanup is not wired
// up, so rendered trees would otherwise persist across tests and their effects
// (polling intervals, timeouts, window listeners in components such as the
// member notification menu) keep running. When a later file's jsdom environment
// is torn down, a leaked timer fires against a missing `window`, surfacing as a
// cross-file "window is not defined" unhandled error. Unmount after every test
// so each component's useEffect cleanup clears its timers and listeners.
afterEach(() => {
  cleanup();
});

// Every test is a new visitor: nothing is remembered from forms of the test before.
beforeEach(() => {
  if (typeof window !== "undefined") window.localStorage.clear();
});
