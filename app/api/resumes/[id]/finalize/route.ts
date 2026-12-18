import { apiError, apiOk, notFound, withUser } from "@/lib/resumes/api";
import { getFailureMessage } from "@/lib/resumes/messages";
import { finalizeUpload } from "@/lib/resumes/service";

/** Reading may use 15 seconds, after a wait of up to 10 for a free worker. */
export const maxDuration = 60;

/** Takes only the resume id. Everything else is read from the database and from Storage. */
export async function POST(request: Request, { params }: RouteContext<"/api/resumes/[id]/finalize">) {
  return withUser(request, async () => {
    const result = await finalizeUpload((await params).id);
    switch (result.status) {
      case "ready":
      case "processing":
        return apiOk({ status: result.status });
      case "rejected":
        return apiError(422, "rejected", getFailureMessage(result.failureCode));
      case "upload-missing":
        return apiError(409, "upload_missing", "The upload didn’t finish. Try again.");
      case "busy":
        return apiError(503, "busy", "We’re reading a lot of resumes right now. Try again in a moment.");
      case "not-found":
        return notFound();
    }
  });
}
