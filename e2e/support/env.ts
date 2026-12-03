/** Ports and URLs shared by playwright.config.ts and the tests. */
export const API_PORT = 4100;
export const WEB_PORT = 5180;
export const SINK_PORT = 8026;
export const MAILPIT_URL = process.env.MAILPIT_URL ?? `http://localhost:${SINK_PORT}`;
export const API_URL = `http://localhost:${API_PORT}`;
