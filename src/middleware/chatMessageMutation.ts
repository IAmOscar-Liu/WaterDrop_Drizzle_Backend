import { z } from "zod";
import { uuid } from "./admin/common";

export const chatMessageMutationValidation = {
  params: z.object({ chatRoomId: uuid, messageId: uuid }).strict(),
  editBody: z.object({ content: z.string().max(10000).nullable(), expectedVersion: z.number().int().positive().optional() }).strict(),
  deleteBody: z.object({ expectedVersion: z.number().int().positive().optional() }).strict().default({}),
};
