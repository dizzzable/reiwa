import { gameRequest, type Game } from "@/lib/api-client/extension-game";

// Both cabinet views share one query. A null reply can mean that the BFF
// timed out. Only an authoritative list may retire the player's drafts.
export async function loadGameList(account: string, signal: AbortSignal, previous?: Game[]) {
  const reply = await gameRequest(account, { action: "list" }, signal, previous);
  if (!reply) throw new Error("Missing game list");
  return reply.games;
}
