import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { Router, type RequestHandler } from "express";

// An async handler created in a separate JS realm returns that realm's Promise.
// Express expects a host Promise. Normalize only the handlers at registration,
// leaving Express itself, its prototypes and all ordinary routes untouched.
function adapt(handler: RequestHandler): RequestHandler {
  return async (req, res, next) => handler(req, res, next);
}

type NativeRoute = (path: string | string[], ...handlers: RequestHandler[]) => void;
type NativeRouter = RequestHandler & {
  use(handler: RequestHandler): void;
  get: NativeRoute;
  post: NativeRoute;
  all: NativeRoute;
  route(path: string): { all(handler: RequestHandler): void };
};

export function nativeRouter(): NativeRouter {
  const router = Router();
  return Object.assign(function dispatch(...args: Parameters<RequestHandler>) {
    return router(...args);
  }, {
    use(handler: RequestHandler) { router.use(adapt(handler)); },
    get(path: string | string[], ...handlers: RequestHandler[]) { router.get(path, ...handlers.map(adapt)); },
    post(path: string | string[], ...handlers: RequestHandler[]) { router.post(path, ...handlers.map(adapt)); },
    all(path: string | string[], ...handlers: RequestHandler[]) { router.all(path, ...handlers.map(adapt)); },
    route(path: string) {
      return { all(handler: RequestHandler) { router.route(path).all(adapt(handler)); } };
    },
  });
}

type Leaf = { index: string; part: string };
type Reply = { proof: string; key: string; server?: Leaf; web?: Leaf };
type Reader = (payload: { nonce: string; known?: string }) => Promise<unknown>;
type Modules = (name: string) => Record<string, unknown>;

// The panel authorizes each dispatch with a unique, signed nonce. A cached
// factory alone is never sufficient to run the next request.
export function nativeRuntime(read: Reader, secret: string,
  verify: (leaf: Leaf, role: "bff" | "cabinet") => string,
  instantiate: (source: string) => Modules) {
  let loaded: { key: string; integrity: string; unit: Modules; script: string } | undefined;
  return async () => {
    const nonce = randomBytes(32).toString("hex");
    const previous = loaded;
    if (secret.length < 32) throw new Error("NATIVE_SIGNATURE_REQUIRED");
    try {
      const result = await read({ nonce, known: previous?.key }) as Reply;
      const { key, proof, server, web } = result;
      if (typeof key !== "string" || typeof proof !== "string" ||
          (key !== "disabled" && !/^[\w-]{1,128}:[1-9]\d*:[a-f0-9]{64}$/.test(key)) ||
          !/^[a-f0-9]{64}$/.test(proof))
        throw new Error("NATIVE_IDENTITY");
      const mac = createHmac("sha256", secret).update(JSON.stringify([
        "native36", nonce, key, server?.index, server?.part, web?.index, web?.part,
      ])).digest();
      if (!timingSafeEqual(mac, Buffer.from(proof, "hex"))) throw new Error("NATIVE_MAC");
      if (key === "disabled") throw new Error("NATIVE_DISABLED");
      if (previous?.key === key) return previous;
      if (!server || !web || server.index !== web.index) throw new Error("NATIVE_MISSING");
      const script = verify(web, "cabinet");
      const integrity = "sha256-" + createHash("sha256").update(script).digest("base64");
      const unit = instantiate(verify(server, "bff"));
      return loaded = { key, unit, script, integrity };
    } catch {
      loaded = undefined;
      throw new Error("NATIVE_UNAVAILABLE");
    }
  };
}
