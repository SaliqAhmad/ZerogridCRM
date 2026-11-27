import { readFileSync, writeFileSync } from "node:fs";
const file = "src/components/app/dashboard-calendar.tsx";
let code = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const start = code.indexOf("            <section\n");
const bodyStart = code.indexOf("              {calendar.isPending ? (", start);
const sectionEnd = code.indexOf("            </section>", bodyStart);
const render = code.indexOf('  return (\n    <Card className="@container');
if ([start, bodyStart, sectionEnd, render].some((index) => index === -1)) throw new Error("Agenda section not found");
const agendaBody = code.slice(bodyStart, sectionEnd)
  .replace('                      key={\u0060\${selected}:\${selectedMember}:\${kind}\u0060}\n', '')
  .replace('min-h-0 max-h-[clamp(9rem,24dvh,16rem)] divide-y overflow-y-auto overscroll-contain focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring @min-[54rem]:max-h-none', 'divide-y focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring');
const agenda = '  const agendaSummary = data ? ' + String.fromCharCode(96) + '$' + '{openItems.length} $' + '{countLabel(openItems.length, "item")} due' + String.fromCharCode(96) + ' : "Tasks and workflow deadlines";\n' +
  '  const agendaBody = (\n<div className="min-h-0 overflow-y-auto overscroll-contain border-t">\n' + agendaBody + '</div>\n);\n';
code = code.slice(0, start) + code.slice(sectionEnd + '            </section>\n'.length);
const sidebarClose = code.lastIndexOf('      </CardContent>');
const floatingPanels = [
  '      {isMobile ? (',
  '        <Sheet open={agendaOpen} onOpenChange={setAgendaOpen}>',
  '          <SheetContent',
  '            id={agendaId}',
  '            side="bottom"',
  '            className="flex max-h-[75dvh] flex-col gap-0 overflow-hidden rounded-t-xl p-0 pb-[env(safe-area-inset-bottom)]"',
  '            onCloseAutoFocus={focusDate}',
  '          >',
  '            <div className="shrink-0 space-y-1 px-4 pt-4 pr-14 pb-3">',
  '              <SheetTitle>Agenda for {label}</SheetTitle>',
  '              <SheetDescription>{agendaSummary}</SheetDescription>',
  '            </div>',
  '            {agendaBody}',
  '          </SheetContent>',
  '        </Sheet>',
  '      ) : (',
  '        <Popover open={agendaOpen} onOpenChange={setAgendaOpen}>',
  '          <PopoverAnchor virtualRef={dateTrigger} />',
  '          <PopoverContent',
  '            id={agendaId}',
  '            aria-labelledby={agendaId + "-title"}',
  '            side="right"',
  '            align="start"',
  '            sideOffset={8}',
  '            collisionPadding={12}',
  '            onInteractOutside={() => { restoreFocus.current = false; }}',
  '            onCloseAutoFocus={focusDate}',
  '            className="flex w-80 max-h-[min(26rem,var(--radix-popover-content-available-height))] flex-col overflow-hidden p-0"',
  '          >',
  '            <div className="flex shrink-0 items-center justify-between gap-2 py-2 pr-1 pl-3">',
  '              <div>',
  '                <h3 id={agendaId + "-title"} className="text-sm font-semibold">Agenda for {label}</h3>',
  '                <p className="text-xs text-muted-foreground">{agendaSummary}</p>',
  '              </div>',
  '              <Button type="button" variant="ghost" size="icon" aria-label="Close agenda" onClick={() => setAgendaOpen(false)}>',
  '                <X aria-hidden="true" />',
  '              </Button>',
  '            </div>',
  '            {agendaBody}',
  '          </PopoverContent>',
  '        </Popover>',
  '      )}',
].join('\n');
code = code.slice(0, sidebarClose + '      </CardContent>'.length) + '\n' + floatingPanels + code.slice(sidebarClose + '      </CardContent>'.length);
code = code.slice(0, render) + agenda + '\n' + code.slice(render);
writeFileSync(file, code);
