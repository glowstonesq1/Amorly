import type {
  ApiErrorCode,
  Credentials,
  CreateSpaceRequest,
  CreateSpaceResponse,
  Intent,
  IntentResponse,
  JoinRequest,
  JoinResponse,
  ServerMessage,
  SpaceView,
} from "@amorly/protocol";

/** fetch itself failed (offline, DNS, server unreachable). Intents are queued on this. */
export class NetworkError extends Error {
  constructor() {
    super("network");
    this.name = "NetworkError";
  }
}

/** The server answered with an error code. "unauthorized" means the Space is gone or this Device was revoked. */
export class ApiFailure extends Error {
  constructor(public readonly code: ApiErrorCode) {
    super(code);
    this.name = "ApiFailure";
  }
}

export interface SocketHandlers {
  onMessage: (m: ServerMessage) => void;
  onOpen: () => void;
  onClose: () => void;
}

/** One interface, two implementations: client.ts (the Worker) and mock.ts (in memory, VITE_MOCK=1). */
export interface Api {
  createSpace(req: CreateSpaceRequest): Promise<CreateSpaceResponse>;
  join(req: JoinRequest): Promise<JoinResponse>;
  getSpace(c: Credentials): Promise<SpaceView>;
  /** Resolves with the server's answer, including `{ ok: false }` rule errors. Throws NetworkError or ApiFailure("unauthorized"). */
  intent(c: Credentials, intent: Intent): Promise<IntentResponse>;
  uploadBlob(c: Credentials, blob: Blob): Promise<{ blobId: string }>;
  /** Fetches the image with the Authorization header and returns an object URL. */
  blobUrl(c: Credentials, blobId: string): Promise<string>;
  vapidKey(): Promise<string>;
  pushSubscribe(c: Credentials, sub: PushSubscriptionJSON): Promise<void>;
  pushUnsubscribe(c: Credentials): Promise<void>;
  endSpace(c: Credentials): Promise<void>;
  /** Live updates. Returns a function that closes the socket for good. */
  connect(c: Credentials, h: SocketHandlers): () => void;
}
