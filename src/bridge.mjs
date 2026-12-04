import readline from 'node:readline';

export const DEFAULT_ENDPOINT = 'https://reeltoscript.com/api/mcp';

/**
 * Forward a single JSON-RPC line from stdio to the remote Streamable HTTP MCP endpoint.
 */
export async function forwardLine(
  line,
  { endpoint = DEFAULT_ENDPOINT, apiKey = '', fetchImpl = fetch } = {}
) {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    };
  }

  const hasId =
    !Array.isArray(parsed) &&
    parsed !== null &&
    typeof parsed === 'object' &&
    Object.prototype.hasOwnProperty.call(parsed, 'id') &&
    parsed.id !== undefined;

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers,
      body: trimmed,
    });

    if (res.status === 202) {
      return null;
    }

    const text = await res.text();
    if (!text.trim()) {
      return null;
    }

    try {
      return JSON.parse(text);
    } catch {
      if (!hasId) return null;
      return {
        jsonrpc: '2.0',
        id: parsed.id,
        error: {
          code: -32000,
          message: `Invalid JSON response from MCP server (HTTP ${res.status})`,
        },
      };
    }
  } catch (error) {
    if (!hasId) return null;
    return {
      jsonrpc: '2.0',
      id: parsed.id,
      error: {
        code: -32000,
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
}

/**
 * Start a newline-delimited JSON-RPC stdio bridge to the remote MCP endpoint.
 */
export function startStdioBridge({
  endpoint = DEFAULT_ENDPOINT,
  apiKey = '',
  input = process.stdin,
  output = process.stdout,
  errorOutput = process.stderr,
  fetchImpl = fetch,
} = {}) {
  const rl = readline.createInterface({
    input,
    crlfDelay: Number.POSITIVE_INFINITY,
  });

  // Serialize line handling so responses preserve request order over stdio.
  let queue = Promise.resolve();

  rl.on('line', (line) => {
    queue = queue
      .then(async () => {
        const response = await forwardLine(line, {
          endpoint,
          apiKey,
          fetchImpl,
        });
        if (response !== null) {
          output.write(`${JSON.stringify(response)}\n`);
        }
      })
      .catch((err) => {
        errorOutput.write(
          `[reeltoscript-mcp] bridge error: ${err instanceof Error ? err.message : String(err)}\n`
        );
      });
  });

  return {
    close: () => rl.close(),
    done: () => queue,
  };
}
