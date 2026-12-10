import { Router } from "express";
import mutler from "multer";
import fileController from "../controller/file";
import isAuth from "../middleware/isAuth";
import { documentUploadBody, uploadDocument } from "../middleware/file";
import validateZod from "../middleware/validateZod";

const router = Router();

const upload = mutler({ dest: "./uploads/" });

/**
 * @swagger
 * components:
 *   requestBodies:
 *     DocumentUpload:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file, path]
 *             additionalProperties: false
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *                 description: PDF, UTF-8 TXT, XLS, XLSX, DOC or DOCX. Maximum 50 MiB. Macro-enabled extensions are not accepted.
 *               path:
 *                 type: string
 *                 pattern: '^(chat|product)/[0-9a-fA-F-]{36}$'
 *                 example: chat/3fa85f64-5717-4562-b3fc-2c963f66afa6
 *                 description: chat/<chatRoomId> or product/<productId>. Chat requires access to an active room. Product requires a seller-scoped account or platform admin and an existing product.
 *   responses:
 *     DocumentUploaded:
 *       description: Public file URL. Send it in the existing chat attachments array with name, canonical mimeType and size in bytes. Uploading alone does not send a chat message or attach a document to product data.
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [success, data]
 *             properties:
 *               success:
 *                 type: boolean
 *                 example: true
 *               data:
 *                 type: string
 *                 format: uri
 *                 example: https://pub-your-bucket.r2.dev/files/chat/3fa85f64-5717-4562-b3fc-2c963f66afa6/document.pdf
 * /api/file/document/upload:
 *   post:
 *     tags: [File]
 *     summary: Upload a chat document from the app
 *     description: App users may upload only to an active chatroom they can access. Product uploads require an account identity. Download URLs are public.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       $ref: '#/components/requestBodies/DocumentUpload'
 *     responses:
 *       '200':
 *         $ref: '#/components/responses/DocumentUploaded'
 *       '400':
 *         description: Invalid document or multipart fields.
 *       '401':
 *         description: Authentication required.
 *       '403':
 *         description: Product upload requires a permitted account.
 *       '404':
 *         description: Chatroom or product unavailable.
 *       '413':
 *         description: File exceeds 50 MiB.
 */

router.post("/document/upload", isAuth, uploadDocument,
  validateZod({ body: documentUploadBody }), fileController.uploadDocument);

router.get("/user-consent", fileController.renderUserConsentDocument);

router.post(
  "/image/upload",
  isAuth,
  upload.single("file"),
  fileController.uploadImage
);

router.post(
  "/video/upload",
  isAuth,
  upload.single("file"),
  fileController.uploadVideo
);

export default router;
