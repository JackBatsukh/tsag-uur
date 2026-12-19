import { DurableObject } from "cloudflare:workers";

/**
 * One shared room for every open Tsag-uur tab ("main"). It only says that
 * something changed, e.g. {"type":"grid-updated","datasetId":"…"}; clients
 * then reload the real data over HTTP. Sockets use the Hibernation API, so
 * idle connections cost no duration while nothing is being broadcast, and
 * "ping" is answered by the runtime without waking the object.
 */
export type LiveMessage = { readonly type: "grid-updated"; readonly datasetId: string };

const MAX_SOCKETS = 5_000;

export class LiveHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) {
      return new Response("Busy", { status: 503, headers: { "Retry-After": "60" } });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Called by JobRunner after it publishes new data. */
  broadcast(message: LiveMessage): number {
    const text = JSON.stringify(message);
    let delivered = 0;
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(text);
        delivered += 1;
      } catch {
        // A socket that is already closing; the runtime removes it.
      }
    }
    return delivered;
  }

  connections(): number {
    return this.ctx.getWebSockets().length;
  }

  // Clients never need to send anything but "ping" (auto-answered).
  webSocketMessage(socket: WebSocket): void {
    socket.close(1003, "Unsupported");
  }

  webSocketClose(socket: WebSocket): void {
    try {
      // 1005/1006 are reserved and cannot be sent back; 1000 always can.
      socket.close(1000, "Closed");
    } catch {
      // Already closed.
    }
  }

  webSocketError(socket: WebSocket): void {
    try {
      socket.close(1011, "Error");
    } catch {
      // Already closed.
    }
  }
}

export function liveHub(env: Env): DurableObjectStub<LiveHub> {
  return env.LIVE.get(env.LIVE.idFromName("main"));
}
