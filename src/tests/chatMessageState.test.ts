import assert from "node:assert/strict";
import { chatMessageMutationWindowMinutes, isDeletedChatMessage, refreshChatEventPolicy } from "../lib/chatMessageState";

const previous = process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES;
try {
  delete process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES;
  assert.equal(chatMessageMutationWindowMinutes(), null);
  for (const [input, expected] of [["", null], [" ", null], ["0", 0], ["10", 10], [" 30 ", 30]] as const) {
    process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = input;
    assert.equal(chatMessageMutationWindowMinutes(), expected);
  }
  for (const input of ["-1", "1.5", "NaN", "Infinity", "abc", "1e2", "52560001"]) {
    process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = input;
    assert.throws(chatMessageMutationWindowMinutes, /CHAT_MESSAGE_MUTATION_WINDOW_MINUTES/);
  }
  assert.equal(isDeletedChatMessage({ deletedAt: null }), false);
  assert.equal(isDeletedChatMessage({ deletedAt: new Date() }), true);
  process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = "30";
  const old = { createdAt: "2026-12-09T12:00:00.000Z", updatedAt: "2026-12-09T12:20:00.000Z", mutationWindowMinutes: 10, mutationExpiresAt: "2026-12-09T12:10:00.000Z" };
  const replay = refreshChatEventPolicy({ message: old, room: { lastMessage: old } });
  assert.equal((replay.message as any).mutationWindowMinutes, 30);
  assert.equal((replay.room as any).lastMessage.mutationExpiresAt, "2026-12-09T12:30:00.000Z");
  assert.equal(old.mutationWindowMinutes, 10, "Replay projection must not mutate stored snapshots");
  console.log("Chat message policy configuration and deletion-state tests passed");
} finally {
  if (previous === undefined) delete process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES;
  else process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES = previous;
}
