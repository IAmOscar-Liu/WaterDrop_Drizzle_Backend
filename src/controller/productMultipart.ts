import { Response } from "express";
import { RequestWithId } from "../type/request";
import { sendJsonResponse } from "../lib/general";
import service from "../services/productMultipart";

export default async function writeProductMultipart(req: RequestWithId, res: Response) {
  sendJsonResponse(res, await service.write({ payload: req.body, files: req.files as Express.Multer.File[],
    accountId: req.userId ?? "", requestKey: res.locals.productMultipartKey,
    productId: req.params.id ? String(req.params.id).toLowerCase() : undefined }));
}
