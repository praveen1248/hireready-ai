import { apiOk, notFound, withUser } from "@/lib/resumes/api";
import { deleteResume } from "@/lib/resumes/service";

export async function DELETE(request: Request, { params }: RouteContext<"/api/resumes/[id]">) {
  return withUser(request, async () => ((await deleteResume((await params).id)) ? apiOk({ status: "deleted" }) : notFound()));
}
