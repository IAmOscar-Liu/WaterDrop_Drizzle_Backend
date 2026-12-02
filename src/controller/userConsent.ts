import { Request, Response } from "express";
import { RequestWithId } from "../type/request";
import { sendJsonResponse } from "../lib/general";
import service from "../services/userConsent";

function noStore(res: Response) { res.setHeader("Cache-Control", "no-store"); }
export default {
  current: async (_: Request, res: Response) => { noStore(res); sendJsonResponse(res, await service.current()); },
  status: async (req: RequestWithId, res: Response) => { noStore(res); sendJsonResponse(res, await service.status(req.userId!)); },
  accept: async (req: RequestWithId, res: Response) => { noStore(res); sendJsonResponse(res, await service.accept(req.userId!, req.body)); },
  list: async (req: Request, res: Response) => {
    noStore(res); sendJsonResponse(res, await service.list(Number(req.query.page), Number(req.query.limit), req.query.status as "draft" | "published" | undefined));
  },
  detail: async (req: Request, res: Response) => { noStore(res); sendJsonResponse(res, await service.detail(req.params.id)); },
  upload: async (req: RequestWithId, res: Response) => { noStore(res); sendJsonResponse(res, await service.upload(req.file!.buffer, req.body.version, req.body.title, req.userId!)); },
  publish: async (req: RequestWithId, res: Response) => { noStore(res); sendJsonResponse(res, await service.publish(req.params.id, req.body.expectedPolicyRevision, req.userId!)); },
  enforcement: async (req: RequestWithId, res: Response) => { noStore(res); sendJsonResponse(res, await service.enforcement(req.body.enabled, req.body.expectedPolicyRevision, req.userId!)); },
  preview: async (req: Request, res: Response) => {
    noStore(res);
    const result = await service.preview(req.params.id);
    if (!result.success) return sendJsonResponse(res, result);
    // Preview runs no uploaded JavaScript and cannot access the admin origin.
    res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.type("html").send(result.data);
  },
};
