import { handleServiceError } from "../lib/error";
import { mutateChatMessage } from "../repository/chatroom";
import { ServiceResponse } from "../type/general";

export async function changeChatMessage(input: Parameters<typeof mutateChatMessage>[0]): Promise<ServiceResponse<Awaited<ReturnType<typeof mutateChatMessage>>>> {
  try { return { success: true, data: await mutateChatMessage(input) }; }
  catch (error) { return handleServiceError(error); }
}
