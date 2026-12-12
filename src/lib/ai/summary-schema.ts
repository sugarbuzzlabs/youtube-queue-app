import { z } from 'zod';

export const summarySchema = z.object({
  summary: z.string().trim().min(1),
  key_topics: z.array(z.string().trim().min(1).max(100)).min(3).max(8),
}).superRefine((value, context) => {
  if (new Set(value.key_topics.map((tag) => tag.toLowerCase())).size !== value.key_topics.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Topic labels must be unique' });
  }
});

export function parseSummary(input: unknown) {
  const parsed = summarySchema.parse(input);
  return { summary: parsed.summary, keyTopics: parsed.key_topics };
}
