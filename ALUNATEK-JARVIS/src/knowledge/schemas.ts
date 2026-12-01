import { z } from "zod";

export const knowledgeSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(256).refine((value) => !/[\u0000-\u001f\u007f]/.test(value)),
  limit: z.number().int().min(1).max(8).default(5),
}).strict();

const sourceTypeSchema = z.enum(["user_provided", "url_reference", "file_reference", "internal_reference"]);
export const knowledgeSearchOutputSchema = z.object({
  query: z.string().max(256),
  results: z.array(z.object({
    citation: z.object({
      citationId: z.string().min(1).max(300), documentId: z.string().uuid(),
      documentTitle: z.string().min(1).max(200), chunkId: z.string().uuid(),
      chunkIndex: z.number().int().nonnegative(), sourceType: sourceTypeSchema,
      sourceId: z.string().min(1).max(256), sourceReference: z.string().max(512).nullable(),
    }).strict(),
    content: z.string().min(1).max(1_000),
    score: z.number().finite().nonnegative(),
  }).strict()).max(8),
}).strict();
