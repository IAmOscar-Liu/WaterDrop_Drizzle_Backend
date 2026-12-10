import { v4 as uuidv4 } from "uuid";
import { uploadFile } from "../lib/cloudflare";
import { handleServiceError } from "../lib/error";
import { ServiceResponse } from "../type/general";
import fs from "fs/promises";
import path from "path";
import { documentDisposition, validateDocument } from "../lib/documentUpload";
import { assertDocumentUploadAccess } from "../repository/file";
import { ChatroomActor } from "../repository/chatroom";

class Fileservice {
  async uploadDocument(file: Express.Multer.File, directory: string, actor: ChatroomActor): Promise<ServiceResponse<string>> {
    try {
      await assertDocumentUploadAccess(directory, actor);
      const mimetype = await validateDocument(file);
      return await this.uploadFile({ ...file, mimetype }, `files/${directory}`, documentDisposition(file.originalname));
    } catch (error) {
      return handleServiceError(error);
    } finally {
      await fs.unlink(file.path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") console.error("Document cleanup failed", error);
      });
    }
  }

  async uploadFile(
    file: Express.Multer.File | undefined,
    directory?: string,
    contentDisposition?: string
  ): Promise<ServiceResponse<string>> {
    if (!file) {
      return {
        success: false,
        statusCode: 400,
        message: "No file provided",
      };
    }

    // Use the original file extension for the key in Cloudflare
    const fileExtension = path.extname(file.originalname);
    let key = `${uuidv4()}${fileExtension}`;
    if (directory) {
      // Remove leading/trailing slashes to prevent empty path segments
      const cleanDirectory = directory.replace(/^\/|\/$/g, "");
      key = `${cleanDirectory}/${key}`;
    }
    const localPath = file.path;
    const mimetype = file.mimetype;

    try {
      const fileUrl = await uploadFile({ localPath, key, mimetype, contentDisposition });

      return {
        success: true,
        data: fileUrl,
      };
    } catch (error) {
      return handleServiceError(error);
    } finally {
      // Clean up the locally saved file after upload succeeds or fails
      try {
        await fs.unlink(localPath);
        console.log(`Successfully deleted temporary file: ${localPath}`);
      } catch (cleanupError) {
        console.error(
          `Error deleting temporary file ${localPath}:`,
          cleanupError
        );
      }
    }
  }
}

export default new Fileservice();
