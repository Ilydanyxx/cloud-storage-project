import { readFile } from 'node:fs/promises';
import { setTimeout } from 'node:timers/promises';
import {
  CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import pg from 'pg';

export const db = new pg.Pool({ connectionTimeoutMillis: 3000 });
db.on('error', (error) => console.error('PostgreSQL:', error.message));

const bucket = process.env.S3_BUCKET || 'cloud-files';
const s3 = new S3Client({
  endpoint: `${process.env.S3_SSL === 'true' ? 'https' : 'http'}://${process.env.S3_ENDPOINT || 'localhost'}:${process.env.S3_PORT || 9000}`,
  region: 'us-east-1',
  forcePathStyle: true,
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY,
    secretAccessKey: process.env.S3_SECRET_KEY,
  },
});

function objectKey({ user_id, id }) {
  return `${user_id}/${id}`;
}

export const storage = {
  async check() {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  },
  async put(file, content) {
    await s3.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey(file), Body: content }));
  },
  async get(file) {
    const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey(file) }));
    return Body;
  },
  async remove(file) {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey(file) }));
  },
};

export async function initializeStorage() {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  await db.query(schema);

  // The MinIO container can start before its S3 endpoint accepts requests.
  for (let attempt = 1; ; attempt++) {
    try {
      await storage.check().catch(async (error) => {
        if (error.$metadata?.httpStatusCode !== 404) throw error;
        await s3.send(new CreateBucketCommand({ Bucket: bucket }));
      });
      return;
    } catch (error) {
      if (attempt === 15) throw error;
      await setTimeout(2000);
    }
  }
}
