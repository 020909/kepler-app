/**
 * The channel a skill read is reached by.
 *
 * It lives in its own module so the tool's declaration and the IPC handler name the same constant
 * without importing each other: a tool that named a channel the registrar did not register would be
 * a door with no room behind it, and `tests/channels.test.ts` is built to catch exactly that.
 */
export const SKILL_READ = 'kepler:skills:read';
