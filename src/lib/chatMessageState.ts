export function isDeletedChatMessage(message: { deletedAt?: Date | null }) {
  return message.deletedAt != null;
}

// Runtime config is read per operation/projection; all clients receive this same
// value and its resolved deadline rather than maintaining another app constant.
export function chatMessageMutationWindowMinutes(): number | null {
  const configured = process.env.CHAT_MESSAGE_MUTATION_WINDOW_MINUTES?.trim();
  if (!configured) return null;
  const minutes = Number(configured);
  if (!/^\d+$/.test(configured) || !Number.isSafeInteger(minutes) || minutes > 52_560_000) {
    throw new Error("CHAT_MESSAGE_MUTATION_WINDOW_MINUTES must be a nonnegative integer of at most 52560000, or blank for unlimited");
  }
  return minutes;
}

export function chatMessageMutationPolicy(createdAt: Date, deleted: boolean) {
  const mutationWindowMinutes = chatMessageMutationWindowMinutes();
  return {
    mutationWindowMinutes,
    mutationExpiresAt: deleted || mutationWindowMinutes === null ? null
      : new Date(createdAt.getTime() + mutationWindowMinutes * 60_000).toISOString(),
  };
}

// Retained events may have been created with an older environment setting.
export function refreshChatEventPolicy(payload: Record<string, unknown>): Record<string, unknown> {
  const project = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const message = value as Record<string, unknown>;
    const createdAt = new Date(String(message.createdAt));
    if (Number.isNaN(createdAt.getTime())) return value;
    return { ...message, ...chatMessageMutationPolicy(createdAt, message.isDeleted === true || message.deletedAt != null) };
  };
  const room = payload.room && typeof payload.room === "object" && !Array.isArray(payload.room)
    ? payload.room as Record<string, unknown> : null;
  return { ...payload,
    ...(payload.message ? { message: project(payload.message) } : {}),
    ...(payload.changedMessage ? { changedMessage: project(payload.changedMessage) } : {}),
    ...(room?.lastMessage ? { room: { ...room, lastMessage: project(room.lastMessage) } } : {}),
  };
}
