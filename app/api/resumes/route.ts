import { z } from "zod";
import { apiError, apiOk, withUser } from "@/lib/resumes/api";
import { startUpload } from "@/lib/resumes/service";

// Anything else in the body, such as a user id or a path, is dropped.
const bodySchema = z.object({ filename: z.string(), size: z.number(), mimeType: z.string() });

/** Creates a pending resume and returns a one-time upload token for its file. */
export async function POST(request: Request) {
  return withUser(request, async (user) => {
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return apiError(400, "invalid_request", "Choose a PDF or DOCX file.");

    const result = await startUpload(user, body.data);
    if (result.status === "invalid") return apiError(422, "invalid_file", result.message);
    if (result.status === "limit-reached") {
      return apiError(409, "limit_reached", "You can keep up to 10 resumes. Remove one, then try again.");
    }
    return apiOk(result.ticket, 201);
  });
}
