import { ProfileAvatar } from "@/components/app/profile-avatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { countLabel } from "@/lib/count-label";
import { cn } from "@/lib/utils";

export type AssigneeIdentity = { id: string; name: string; avatarPath?: string | null | undefined };

export function AssigneeAvatars({
  people,
  label = "Assignees",
  maxVisible = 4,
  compactMobileName = false,
}: {
  people: AssigneeIdentity[];
  label?: string;
  maxVisible?: number;
  compactMobileName?: boolean;
}) {
  if (!people.length) return null;
  const nameOnly = compactMobileName && people.length === 1;
  const visible = people.slice(0, maxVisible);
  const remaining = people.length - visible.length;
  const description =
    people.length === 1
      ? people[0]!.name
      : `${people.length} ${countLabel(people.length, "person", "people")}`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${label}, ${description}. View names`}
          className="inline-flex min-h-8 items-center rounded-full px-0.5 align-middle outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-11"
        >
          <TooltipProvider delayDuration={180}>
            {visible.map((person, index) => (
              <Tooltip key={person.id}>
                <TooltipTrigger asChild>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "group/avatar relative block shrink-0 rounded-full hover:z-10",
                      index > 0 && "-ml-1.5",
                    )}
                  >
                    <ProfileAvatar
                      name={person.name}
                      path={person.avatarPath}
                      className="size-7 border-2 border-card text-xs transition-transform motion-safe:group-hover/avatar:-translate-y-0.5 motion-reduce:transition-none"
                    />
                  </span>
                </TooltipTrigger>
                <TooltipContent className="z-[80] max-w-60 break-words">
                  {person.name}
                </TooltipContent>
              </Tooltip>
            ))}
          </TooltipProvider>
          {remaining > 0 && (
            <span
              aria-hidden="true"
              className="relative -ml-1.5 grid size-7 shrink-0 place-items-center rounded-full border-2 border-card bg-muted text-[10px] font-semibold text-foreground"
            >
              +{remaining}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={nameOnly ? "center" : "start"}
        side={nameOnly ? "left" : "bottom"}
        sideOffset={nameOnly ? 2 : 4}
        aria-label={label}
        className={cn("z-[75] w-60 p-2", nameOnly && "assignee-name-popover")}
        onOpenAutoFocus={(event) => {
          if (nameOnly && window.matchMedia("(max-width: 639px)").matches) event.preventDefault();
        }}
      >
        {nameOnly && <p className="sm:hidden">{description}</p>}
        <div className={nameOnly ? "hidden sm:contents" : "contents"}>
          <p className="px-2 py-1 text-xs font-semibold text-muted-foreground">{label}</p>
          <ul
            tabIndex={0}
            className="max-h-56 overflow-y-auto overscroll-contain rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {people.map((person) => (
              <li key={person.id} className="flex min-h-9 items-center gap-2 px-2 py-1 text-sm">
                <ProfileAvatar
                  name={person.name}
                  path={person.avatarPath}
                  className="size-6 shrink-0 text-xs"
                />
                <span className="min-w-0 break-words">{person.name}</span>
              </li>
            ))}
          </ul>
        </div>
      </PopoverContent>
    </Popover>
  );
}
