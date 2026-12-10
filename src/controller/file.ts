import { Request, Response } from "express";
import { getUserContentAssetPath } from "../lib/userContentAssets";
import consentService from "../services/userConsent";
import fileService from "../services/file";
import { sendJsonResponse } from "../lib/general";
import { RequestWithId } from "../type/request";

class FileController {
  async uploadDocument(req: RequestWithId, res: Response) {
    const result = await fileService.uploadDocument(req.file!, req.body.path, {
      kind: req.authIdentity === "account" ? "account" : "user",
      id: req.userId ?? "",
    });
    return sendJsonResponse(res, result);
  }
  async renderUserConsentDocument(_: Request, res: Response) {
    res.setHeader("Cache-Control", "no-store");
    const result = await consentService.current();
    if (!result.success) return sendJsonResponse(res, result);
    if (result.data.currentVersion?.documentUrl) return res.redirect(302, result.data.currentVersion.documentUrl);
    // Pre-cutover compatibility only. Once seeded, document bytes are served by R2.
    res.sendFile(getUserContentAssetPath("consent"));
  }

  async uploadImage(req: Request, res: Response) {
    const file = req.file;
    const { path } = req.body;
    if (!file) {
      return sendJsonResponse(res, {
        success: false,
        statusCode: 400,
        message: "No file provided",
      });
    }

    if (!file.mimetype.startsWith("image/")) {
      return sendJsonResponse(res, {
        success: false,
        statusCode: 400,
        message: "Invalid file type. Only images are allowed.",
      });
    }

    const result = await fileService.uploadFile(
      file,
      path ? `images/${path}` : "images"
    );
    sendJsonResponse(res, result);
  }

  async uploadVideo(req: Request, res: Response) {
    const file = req.file;
    const { path } = req.body;
    if (!file) {
      return sendJsonResponse(res, {
        success: false,
        statusCode: 400,
        message: "No file provided",
      });
    }

    if (!file.mimetype.startsWith("video/")) {
      return sendJsonResponse(res, {
        success: false,
        statusCode: 400,
        message: "Invalid file type. Only videos are allowed.",
      });
    }
    const result = await fileService.uploadFile(
      file,
      path ? `videos/${path}` : "videos"
    );
    sendJsonResponse(res, result);
  }
}

export default new FileController();
