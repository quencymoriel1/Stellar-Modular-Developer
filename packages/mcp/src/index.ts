import { createInterface } from 'node:readline';
import { StellarAgentTools } from './tools';

export * from './tools';

const SERVER_INFO = { name: 'stellar-modular-developer', version: '2.0.0' };
const PROTOCOL_VERSION = '2024-11-05';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const TOOL_DEFINITIONS = [
  {
    name: 'stellar_list_monetized_services',
    description:
      'List APIs registered on the Stellar Modular Developer contract, including providers and pricing.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'stellar_pay_and_call_endpoint',
    description:
      'Call an x402-monetized endpoint. Probes for HTTP 402, settles the payment on Stellar, and returns the response.',
    inputSchema: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'Full URL of the proxied endpoint (e.g. http://localhost:4020/p/weather_api).',
        },
        method: {
          type: 'string',
          enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
          default: 'GET',
        },
        body: {
          type: 'object',
          description: 'Optional JSON request body (ignored for GET).',
        },
      },
      required: ['url'],
      additionalProperties: false,
    },
  },
];

function runMcpServer(): void {
  const tools = new StellarAgentTools();
  console.error('Stellar Modular Developer MCP server started (stdio).');

  const send = (message: unknown): void => {
    process.stdout.write(`${JSON.stringify(message)}\n`);
  };

  const sendError = (
    id: JsonRpcRequest['id'],
    code: number,
    message: string
  ): void => {
    if (id === undefined || id === null) return;
    send({ jsonrpc: '2.0', id, error: { code, message } });
  };

  const handle = async (request: JsonRpcRequest): Promise<void> => {
    const { id, method, params = {} } = request;

    switch (method) {
      case 'initialize':
        send({
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        });
        return;

      case 'notifications/initialized':
      case 'notifications/cancelled':
        return;

      case 'ping':
        send({ jsonrpc: '2.0', id, result: {} });
        return;

      case 'tools/list':
        send({ jsonrpc: '2.0', id, result: { tools: TOOL_DEFINITIONS } });
        return;

      case 'tools/call': {
        const name = params.name;
        const args = (params.arguments ?? {}) as Record<string, unknown>;
        if (typeof name !== 'string') {
          sendError(id, -32602, 'tools/call requires a string "name"');
          return;
        }

        try {
          let result: unknown;
          if (name === 'stellar_list_monetized_services') {
            result = await tools.listServices();
          } else if (name === 'stellar_pay_and_call_endpoint') {
            if (typeof args.url !== 'string') {
              throw new Error('argument "url" is required');
            }
            result = await tools.payAndCall(
              args.url,
              typeof args.method === 'string' ? args.method : 'GET',
              args.body
            );
          } else {
            sendError(id, -32602, `Unknown tool: ${name}`);
            return;
          }

          send({
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
              isError: false,
            },
          });
        } catch (err) {
          send({
            jsonrpc: '2.0',
            id,
            result: {
              content: [
                {
                  type: 'text',
                  text: err instanceof Error ? err.message : String(err),
                },
              ],
              isError: true,
            },
          });
        }
        return;
      }

      default:
        sendError(id, -32601, `Method not found: ${method}`);
    }
  };

  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let request: JsonRpcRequest;
    try {
      request = JSON.parse(trimmed) as JsonRpcRequest;
    } catch {
      sendError(null, -32700, 'Invalid JSON');
      return;
    }

    void handle(request).catch((err: unknown) => {
      console.error(`[MCP] Unhandled error: ${err instanceof Error ? err.message : err}`);
      sendError(request.id, -32603, 'Internal error');
    });
  });
}

if (require.main === module) {
  runMcpServer();
}
