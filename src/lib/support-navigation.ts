export const supportOpenEvent = "workspace:open-support";

export function openSupportConversation(orgId: string, threadId: string) {
  window.dispatchEvent(new CustomEvent(supportOpenEvent, { detail: { orgId, threadId } }));
}
