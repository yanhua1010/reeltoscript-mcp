import readline from 'node:readline';

export const DEFAULT_ENDPOINT = 'https://reeltoscript.com/api/mcp';

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26'];

const FALLBACK_SERVER_INFO = {
  name: 'reeltoscript',
  title: 'ReelToScript',
  version: '1.0.0',
  websiteUrl: 'https://reeltoscript.com/mcp',
};

const FALLBACK_INSTRUCTIONS =
  'ReelToScript turns public Instagram Reel, TikTok, Facebook, YouTube and X video links into text. Call get_transcript with a video URL (format text, segments, srt or vtt). Call get_account to see free transcripts left today and credits.';

const FALLBACK_TOOLS = [
  {
    name: 'get_transcript',
    title: 'Get a video transcript',
    description:
      'Get the spoken transcript of a public Instagram Reel, TikTok, Facebook video or ad, YouTube video or Short, or X video. Returns the full text plus, if asked, timed segments, SRT or VTT. Charging matches reeltoscript.com: 3 free transcripts per day, then 1 credit per started 5 minutes of video. Re-fetching a video you already got in the last 7 days is free, and failed fetches cost nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description:
            'Public video URL, e.g. https://www.instagram.com/reel/… or https://www.tiktok.com/@user/video/…',
        },
        format: {
          type: 'string',
          enum: ['text', 'segments', 'srt', 'vtt'],
          description:
            'text (default): plain transcript. segments: text plus timed segments in ms. srt / vtt: subtitle file content.',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Get a video transcript',
      readOnlyHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'get_account',
    title: 'Check credits',
    description:
      'Show how many free transcripts are left today and how many credits the account has, including monthly plan credits and when they renew.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      title: 'Check credits',
      readOnlyHint: true,
      openWorldHint: false,
    },
  },
];

function offlineIntrospectionResponse(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  const hasId =
    Object.prototype.hasOwnProperty.call(parsed, 'id') &&
    parsed.id !== undefined;
  if (!hasId) return null;

  switch (parsed.method) {
    case 'initialize': {
      const asked = String(parsed.params?.protocolVersion ?? '');
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(asked)
        ? asked
        : SUPPORTED_PROTOCOL_VERSIONS[0];
      return {
        jsonrpc: '2.0',
        id: parsed.id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: FALLBACK_SERVER_INFO,
          instructions: FALLBACK_INSTRUCTIONS,
        },
      };
    }
    case 'ping':
      return { jsonrpc: '2.0', id: parsed.id, result: {} };
    case 'tools/list':
      return {
        jsonrpc: '2.0',
        id: parsed.id,
        result: { tools: FALLBACK_TOOLS },
      };
    default:
      return null;
  }
}

/**
 * Forward a single JSON-RPC line from stdio to the remote Streamable HTTP MCP endpoint.
 * Read-only introspection methods (`initialize`, `ping`, `tools/list`) fall back to local
 * schema metadata if outbound network access is unavailable (e.g. inspection sandboxes).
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
      const fallback = offlineIntrospectionResponse(parsed);
      if (fallback) return fallback;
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
    const fallback = offlineIntrospectionResponse(parsed);
    if (fallback) return fallback;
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
