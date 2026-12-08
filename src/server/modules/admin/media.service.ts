import { put } from '@vercel/blob';
import { randomUUID } from 'node:crypto';
import { env } from '@/server/core/env';
import { badRequest, unavailable } from '@/server/core/errors';
import { defineModel } from '@/server/core/model';
import { audit } from '@/server/core/telemetry';

const MAX_BYTES = 4 * 1024 * 1024;

/** The type is decided from the file's own signature, never from its name or declared MIME type. */
const SIGNATURES: Array<{ ext: string; mime: string; match: (b: Buffer) => boolean }> = [
  { ext: 'jpg', mime: 'image/jpeg', match: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'png', mime: 'image/png', match: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: 'webp', mime: 'image/webp', match: (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
  { ext: 'glb', mime: 'model/gltf-binary', match: (b) => b.toString('ascii', 0, 4) === 'glTF' },
];

export const detectFileType = (data: Buffer) => SIGNATURES.find((s) => s.match(data));

export const Media = defineModel<{ url: string; name: string; mime: string; size: number; uploadedBy: string }>(
  'VehicleMedia', { url: String, name: String, mime: String, size: Number, uploadedBy: String }, [[{ createdAt: -1 }]],
);

export class MediaService {
  /** `folder` is chosen by server code. Binary data goes to object storage, never into MongoDB. */
  async upload(userId: string, file: File, folder: 'catalog' | 'vehicles') {
    const token = env().BLOB_READ_WRITE_TOKEN;
    if (!token) throw unavailable('STORAGE_NOT_CONFIGURED', 'Image storage is not configured (BLOB_READ_WRITE_TOKEN)');
    if (file.size > MAX_BYTES) throw badRequest('Files must be 4 MB or smaller');
    const data = Buffer.from(await file.arrayBuffer());
    const type = detectFileType(data);
    if (!type || (folder === 'vehicles' && type.ext === 'glb')) throw badRequest('Upload a JPEG, PNG or WebP image');
    const blob = await put(`${folder}/${randomUUID()}.${type.ext}`, data, { access: 'public', contentType: type.mime, token });
    if (folder === 'catalog') {
      await Media.create({ url: blob.url, name: file.name.slice(0, 100), mime: type.mime, size: file.size, uploadedBy: userId });
      await audit(userId, 'media.upload', blob.url);
    }
    return { url: blob.url };
  }

  list() {
    return Media.find().sort({ createdAt: -1 }).limit(200);
  }
}

export const mediaService = new MediaService();

export async function fileFrom(request: Request): Promise<File> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES + 10_000) throw badRequest('Files must be 4 MB or smaller');
  const form = await request.formData().catch(() => { throw badRequest('Send the file as multipart form data'); });
  const file = form.get('file');
  if (!(file instanceof File)) throw badRequest('Missing "file"');
  return file;
}
