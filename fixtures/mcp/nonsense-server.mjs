/**
 * A program that is not an MCP server at all: it prints a sentence a person would understand and
 * exits. The client has to refuse the handshake rather than parse the sentence as a protocol error.
 */
process.stdout.write('hello, I am not an MCP server\n');
process.exit(0);
