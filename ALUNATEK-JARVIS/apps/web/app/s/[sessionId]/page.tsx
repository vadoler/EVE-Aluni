import { JarvisWorkspace } from "@/app/_components/jarvis-workspace";

export default async function SessionPage({
  params,
}: {
  readonly params: Promise<{ readonly sessionId: string }>;
}) {
  const { sessionId } = await params;
  return <JarvisWorkspace key={sessionId} sessionId={sessionId} />;
}
