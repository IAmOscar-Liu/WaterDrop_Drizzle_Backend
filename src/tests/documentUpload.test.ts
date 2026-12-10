import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { AddressInfo } from "node:net";
import { crc32 } from "node:zlib";
import express, { ErrorRequestHandler } from "express";
import { documentDisposition, documentFilename, DOCUMENT_MIME_TYPES, MAX_DOCUMENT_BYTES, validateDocument } from "../lib/documentUpload";
import { documentUploadBody, uploadDocument } from "../middleware/file";
import validateZod from "../middleware/validateZod";

// Small valid stored ZIP archives exercise Office container detection without external tools.
function officeZip(kind: "word" | "xl") {
  const entries = ["[Content_Types].xml", kind === "word" ? "word/document.xml" : "xl/workbook.xml"];
  const local: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry);
    const contentType = kind === "word" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml";
    const data = Buffer.from(entry === "[Content_Types].xml"
      ? `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/${entries[1]}" ContentType="${contentType}"/></Types>` : "<document/>");
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22); header.writeUInt16LE(name.length, 26);
    local.push(header, name, data);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6);
    directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(name.length, 28);
    directory.writeUInt32LE(offset, 42); central.push(directory, name);
    offset += header.length + name.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

async function run() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "waterdrop-documents-"));
  const makeFile = async (name: string, bytes: Buffer, mimetype = "application/octet-stream") => {
    const local = path.join(temp, name);
    await fs.writeFile(local, bytes);
    return { originalname: name, path: local, size: bytes.length, mimetype } as Express.Multer.File;
  };
  try {
    const fixtures = {
      "quotation.PDF": Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"),
      "說明.txt": Buffer.from("中文內容\nUTF-8 😀"),
      "quotation.docx": officeZip("word"),
      "quotation.xlsx": officeZip("xl"),
      "legacy.doc": Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(512), Buffer.from("WordDocument", "utf16le")]),
      "legacy.xls": Buffer.concat([Buffer.from("d0cf11e0a1b11ae1", "hex"), Buffer.alloc(512), Buffer.from("Workbook", "utf16le")]),
    };
    for (const [name, bytes] of Object.entries(fixtures)) {
      assert.equal(await validateDocument(await makeFile(name, bytes)), DOCUMENT_MIME_TYPES[path.extname(name).toLowerCase()]);
    }
    for (const [name, bytes] of [
      ["fake.pdf", Buffer.from("not a pdf")], ["binary.txt", Buffer.from([0, 1, 2])],
      ["invalid.txt", Buffer.from([0xff, 0xfe])], ["renamed.docx", officeZip("xl")],
      ["blocked.docm", officeZip("word")], ["empty.txt", Buffer.alloc(0)],
      ["wrong.doc", fixtures["legacy.xls"]],
    ] as [string, Buffer][]) {
      await assert.rejects(validateDocument(await makeFile(name, bytes)));
    }
    const pdf = await makeFile("valid.pdf", fixtures["quotation.PDF"], "image/jpeg");
    await assert.rejects(validateDocument(pdf), /MIME/);
    await assert.rejects(validateDocument({ ...pdf, size: MAX_DOCUMENT_BYTES + 1 }), /50 MiB/);
    const roomPath = "chat/3fa85f64-5717-4562-b3fc-2c963f66afa6";
    assert.equal(documentUploadBody.safeParse({ path: roomPath }).success, true);
    for (const invalid of ["../chat/id", "chat/id", `${roomPath}/nested`, "images/id", `CHAT/${roomPath.split("/")[1]}`]) {
      assert.equal(documentUploadBody.safeParse({ path: invalid }).success, false);
    }
    assert.equal(documentFilename(Buffer.from("中文.pdf").toString("latin1")), "中文.pdf");
    assert.match(documentDisposition("中文.pdf"), /filename\*=UTF-8''%E4%B8%AD%E6%96%87.pdf/);
    assert(!documentDisposition('bad\r\n"name.txt').includes("\r"));

    const app = express();
    const uploadedPaths: string[] = [];
    app.post("/upload", uploadDocument, (req, _, next) => { uploadedPaths.push(req.file!.path); next(); },
      validateZod({ body: documentUploadBody }), async (req, res, next) => {
        try { res.json({ mimeType: await validateDocument(req.file!) }); } catch (error) { next(error); }
      });
    app.use(((error, _, res, __) => res.status(error.statusCode ?? 500).json({ error: error.message })) as ErrorRequestHandler);
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    try {
      const send = async (name: string, bytes: Buffer, directory: string) => {
        const form = new FormData();
        form.set("file", new Blob([new Uint8Array(bytes)]), name);
        form.set("path", directory);
        return fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/upload`, { method: "POST", body: form });
      };
      assert.equal((await send("中文.txt", Buffer.from("hello 中文"), roomPath)).status, 200);
      assert.equal((await send("bad.txt", Buffer.from("text"), "../outside")).status, 400);
      assert.equal((await send("fake.pdf", Buffer.from("not PDF"), roomPath)).status, 400);
      assert.equal((await send("script.exe", Buffer.from("executable"), roomPath)).status, 400);
      assert.equal((await send("big.txt", Buffer.alloc(MAX_DOCUMENT_BYTES + 1, 65), roomPath)).status, 413);
      await new Promise((resolve) => setTimeout(resolve, 30));
      for (const local of uploadedPaths) await assert.rejects(fs.access(local));
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
    console.log("Document validation, multipart limits and cleanup tests passed");
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
