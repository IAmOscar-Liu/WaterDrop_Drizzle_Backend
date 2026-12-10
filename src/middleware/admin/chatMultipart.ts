import { z } from "zod";
import { chatMultipartPayload } from "../chatMultipart";

export const adminChatMultipartPayload = chatMultipartPayload.omit({ senderType: true }).extend({
  senderType: z.enum(["admin", "seller"]).optional(),
});
