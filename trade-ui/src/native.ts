/** The app's side of the bridge: `Mt5Native` is put on the page by TradeActivity (Kotlin). */
interface Mt5Native {
  /** Hands a request to the expert advisor; returns its number. */
  post(text: string): string;
  /** What the app knows of the hidden MetaTrader, as `NativeState` JSON. */
  state(): string;
  /** Starts MetaTrader hidden, with the login given (`ConnectRequest` JSON). */
  connect(request: string): void;
  stop(): void;
  /** Back to the installed programs. */
  openPrograms(): void;
  /** Saves a PNG (base64) in the phone's pictures; returns where it went, or '' when it could not. */
  saveImage(name: string, base64: string): string;
  /** Puts an alert on the phone's notification bar. */
  alert(title: string, text: string): void;
  /** Answers a chart tool call of the MCP server (`reqId` from the app): the result as JSON. */
  mcpDone(reqId: string, json: string): void;
  /** The tools the MCP server lists, as JSON (sent once, at start). */
  mcpTools(json: string): void;
  /** The MCP server on the phone: its address and its token, as JSON `{"url","token"}`. */
  mcpInfo(): string;
}

declare global {
  interface Window {
    Mt5Native?: Mt5Native;
    /** Called by the app for a chart tool of the MCP server: its answer goes back by `mcpDone`. */
    tcMcp?: (reqId: string, name: string, argsJson: string) => void;
    /** Called by the app: an answer is ready, a new live.json, or the app's own state. */
    __mt5?: (kind: 'res' | 'live' | 'state', payload: string) => void;
  }
}

export interface ConnectRequest {
  terminal: string;
  login: string;
  password: string;
  server: string;
}

export interface TerminalChoice {
  key: string;
  name: string;
  path: string;
}

export interface NativeState {
  /** stopped: not running · starting: Wine and MetaTrader are coming up · running: the expert advisor answers. */
  phase: 'stopped' | 'starting' | 'running';
  terminals: TerminalChoice[];
  terminal: string;
  login: string;
  server: string;
  /** Why the last start failed, as a code the page has words for, or as MetaTrader wrote it. */
  problem: string;
  /** The latest lines of MetaTrader's own journal. */
  journal: string[];
}

export const EMPTY_STATE: NativeState = { phase: 'stopped', terminals: [], terminal: '', login: '', server: '', problem: '', journal: [] };

export class BridgeError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

type Fields = Record<string, string | number | undefined>;

const waiting = new Map<string, () => void>();
let onLive: (text: string) => void = () => {};
let onState: (state: NativeState) => void = () => {};

window.__mt5 = (kind, payload) => {
  if (kind === 'res') waiting.get(payload)?.();
  else if (kind === 'live') onLive(payload);
  else onState(readState(payload));
};

function readState(text: string): NativeState {
  try {
    return { ...EMPTY_STATE, ...(JSON.parse(text) as Partial<NativeState>) };
  } catch {
    return EMPTY_STATE;
  }
}

export const native = {
  listen(live: (text: string) => void, state: (state: NativeState) => void): void {
    onLive = live;
    onState = state;
  },
  state: (): NativeState => readState(window.Mt5Native?.state() ?? ''),
  connect: (request: ConnectRequest): void => window.Mt5Native?.connect(JSON.stringify(request)),
  stop: (): void => window.Mt5Native?.stop(),
  openPrograms: (): void => window.Mt5Native?.openPrograms(),
  saveImage: (name: string, base64: string): string => window.Mt5Native?.saveImage(name, base64) ?? '',
  /** An alert of a chart, on the phone's notification bar (the app's own side; nothing when the page runs in a browser). */
  alert: (title: string, text: string): void => window.Mt5Native?.alert(title, text),
  mcpDone: (reqId: string, json: string): void => window.Mt5Native?.mcpDone(reqId, json),
  mcpTools: (json: string): void => window.Mt5Native?.mcpTools(json),
  mcpInfo: (): { url: string; token: string } | null => {
    try {
      return JSON.parse(window.Mt5Native?.mcpInfo() ?? 'null');
    } catch {
      return null;
    }
  },

  /** Asks the expert advisor; rejects with a `BridgeError` when it refuses or does not answer. */
  async request<T>(fields: Fields, timeoutMs = 20_000): Promise<T> {
    const text = Object.entries(fields)
      .filter(([, value]) => value !== undefined && value !== '')
      // One "key=value" a line: a line break in a value would start another key.
      .map(([key, value]) => `${key}=${String(value).replace(/[\r\n]+/g, ' ')}`)
      .join('\n');
    const id = window.Mt5Native?.post(`${text}\n`) ?? '';
    if (!id) throw new BridgeError('MetaTrader is not running.', 'stopped');
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new BridgeError('MetaTrader did not answer.', 'timeout')), timeoutMs);
        waiting.set(id, () => {
          clearTimeout(timer);
          resolve();
        });
      });
    } finally {
      waiting.delete(id);
    }
    const response = await fetch(`/bridge/${id}.res`);
    if (!response.ok) throw new BridgeError('MetaTrader did not answer.', 'timeout');
    const answer = (await response.json()) as { ok: boolean; code?: string; error?: string } & T;
    if (!answer.ok) throw new BridgeError(answer.error ?? 'MetaTrader refused the request.', answer.code ?? '');
    return answer;
  },
};
