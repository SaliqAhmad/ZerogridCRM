export const supportOpenEvent = "workspace:open-support";

export type SupportView = {
  selected: string | null;
  creating: boolean;
  subject: string;
  body: string;
  image: File | null;
  before: number | undefined;
};

export const inboxView: SupportView = {
  selected: null,
  creating: false,
  subject: "",
  body: "",
  image: null,
  before: undefined,
};

export function openSupportConversation(orgId: string, threadId: string) {
  window.dispatchEvent(new CustomEvent(supportOpenEvent, { detail: { orgId, threadId } }));
}
