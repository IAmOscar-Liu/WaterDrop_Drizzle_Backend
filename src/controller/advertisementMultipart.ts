import { Response } from "express";
import { RequestWithId } from "../type/request";
import { sendJsonResponse } from "../lib/general";
import service from "../services/advertisementMultipart";

export default async function writeAdvertisementMultipart(req: RequestWithId, res: Response) {
  sendJsonResponse(res, await service.write({ payload: req.body, files: req.files as Express.Multer.File[],
    accountId: req.userId ?? "", requestKey: res.locals.advertisementMultipartKey,
    advertisementId: req.params.id ? String(req.params.id).toLowerCase() : undefined }));
}
