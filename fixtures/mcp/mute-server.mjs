/**
 * A server that says nothing at all.
 *
 * It is the shape of a program that is not a server: it starts, stays alive and never writes a line.
 * The client has to give up on its own deadline rather than wait for a greeting that never comes.
 */
process.stdin.resume();
setInterval(() => undefined, 60_000);
