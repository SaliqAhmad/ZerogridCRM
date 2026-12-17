import { businessDay } from "@/lib/crm-time";
export function groupChatMessage(
  current: { authorId: string | null; createdAt: string; deletedAt?: string | null },
  previous?: { authorId: string | null; createdAt: string; deletedAt?: string | null },
) {
  if (
    !current.authorId ||
    !previous?.authorId ||
    !previous ||
    current.deletedAt ||
    previous.deletedAt ||
    current.authorId !== previous.authorId
  )
    return false;
  const now = new Date(current.createdAt),
    before = new Date(previous.createdAt);
  const gap = now.getTime() - before.getTime();
  return gap >= 0 && gap <= 5 * 60_000 && businessDay(now) === businessDay(before);
}
