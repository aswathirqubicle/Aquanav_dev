// Signed-form attachments on employee and project feedback.
//
// The stored path never leaves the server: list and save responses carry the
// original file name and mime type only, and the file is fetched through an
// authenticated download route that applies the same access rule as viewing
// the feedback.

import fs from "fs";
import path from "path";
import type { NextFunction, Request, Response } from "express";
import { feedbackUpload } from "../middleware/upload";

export type AttachmentColumns = {
  attachmentPath: string | null;
  attachmentOriginalName: string | null;
  attachmentMimeType: string | null;
};

export const NO_ATTACHMENT: AttachmentColumns = {
  attachmentPath: null,
  attachmentOriginalName: null,
  attachmentMimeType: null,
};

/** Accepts one optional "attachment" file; upload errors become a 400. JSON bodies pass straight through. */
export function acceptFeedbackAttachment(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  feedbackUpload.single("attachment")(req, res, (err: any) => {
    if (err) {
      const message =
        err.code === "LIMIT_FILE_SIZE"
          ? "File exceeds the 25MB limit"
          : err.message;
      return res.status(400).json({ message });
    }
    next();
  });
}

export function attachmentColumnsFrom(
  file: Express.Multer.File,
): AttachmentColumns {
  return {
    attachmentPath: file.path,
    attachmentOriginalName: file.originalname,
    attachmentMimeType: file.mimetype,
  };
}

/** Best effort: a missing or locked file must never fail the request. */
export function removeStoredFile(storedPath: string | null | undefined) {
  if (!storedPath) return;
  fs.promises
    .unlink(path.resolve(process.cwd(), storedPath))
    .catch(() => {});
}

/** Removes the file multer just saved, for requests refused after the upload. */
export function discardUpload(req: Request) {
  if (req.file) removeStoredFile(req.file.path);
}

/** What the browser sees: the stored path is replaced by a flag. */
export function toClientFeedback<T extends { attachmentPath?: string | null }>(
  row: T,
): Omit<T, "attachmentPath"> & { hasAttachment: boolean } {
  const { attachmentPath, ...rest } = row;
  return { ...rest, hasAttachment: !!attachmentPath };
}

export function sendFeedbackAttachment(res: Response, row: AttachmentColumns) {
  if (!row.attachmentPath) {
    return res.status(404).json({ message: "No attachment on this feedback" });
  }
  const absolute = path.resolve(process.cwd(), row.attachmentPath);
  const uploadsRoot = path.resolve(process.cwd(), "uploads") + path.sep;
  if (!absolute.startsWith(uploadsRoot) || !fs.existsSync(absolute)) {
    return res.status(404).json({ message: "Attachment file not found" });
  }
  return res.download(
    absolute,
    row.attachmentOriginalName || path.basename(absolute),
  );
}
