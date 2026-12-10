import db from "../lib/initDB";
import { handleServiceError } from "../lib/error";
import { personalizeChatMessages } from "../repository/chatMessageOwnership";
import type { ChatroomActor } from "../repository/chatroom";
import type { ServiceResponse } from "../type/general";

export async function personalizeChatResponse<T>(result: ServiceResponse<T>, actor: ChatroomActor): Promise<ServiceResponse<T>> {
  if (!result.success) return result;
  try { return { ...result, data: await personalizeChatMessages(db, result.data, actor) }; }
  catch (error) { return handleServiceError(error); }
}
