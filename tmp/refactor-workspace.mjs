import ts from 'typescript';import {readFileSync,writeFileSync} from 'node:fs';
const file='src/components/app/workspace.tsx';let text=readFileSync(file,'utf8');
const orgStart=text.indexOf('/** Organization logo from storage');
const org=text.slice(orgStart);text=text.slice(0,orgStart);
writeFileSync('src/components/app/org-logo.tsx','import { useState } from "react";\nimport { Building2 } from "lucide-react";\nimport { cn } from "@/lib/utils";\n'+org);
const navStart=text.indexOf('type NavItem =');const navEnd=text.indexOf('export function WorkspaceShell',navStart);
const nav=text.slice(navStart,navEnd).replace('const NAV:','export const NAV:');text=text.slice(0,navStart)+text.slice(navEnd);
writeFileSync('src/components/app/workspace-navigation-items.ts','import { Contact, FileText, Inbox, KeyRound, LayoutDashboard, ListChecks, MessagesSquare, Settings, Users, Users2 } from "lucide-react";\nimport type { PermissionKey } from "@/lib/permissions";\n'+nav);
const start=text.indexOf('  const navigation = (mobile: boolean) => {');
const end=text.indexOf('\n  return (\n    <WorkspaceContext.Provider',start);
let body=text.slice(start,end);
body=body.slice(body.indexOf('    return ('),body.lastIndexOf('\n  };'));
body=body.replaceAll('checkPermission(', 'hasPermission(').replaceAll('(taskCountData?.count ?? 0)','taskCount').replaceAll('(taskCountData?.unread ?? 0)','unreadTaskCount').replaceAll('setMobileNavOpen(false)','onNavigate()').replaceAll('onSelect={signOut}','onSelect={onSignOut}');
writeFileSync('src/components/app/workspace-navigation.tsx',`import { Link } from "@tanstack/react-router";
import { LogOut, UserRound } from "lucide-react";
import type { SessionSummary, Membership } from "@/lib/orgs.functions";
import type { PermissionKey } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { OrgLogo } from "./org-logo";
import { ProfileAvatar } from "./profile-avatar";
import { NAV } from "./workspace-navigation-items";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

type NavigationProps = {
 session: SessionSummary; activeOrg: Membership; isAdmin: boolean;
 hasPermission: (key: PermissionKey) => boolean; pathname: string;
 collapsed: boolean; mobile: boolean; inboxCount: number;
 taskCount: number; unreadTaskCount: number;
 onNavigate: () => void; onSignOut: () => Promise<void>;
};
export function WorkspaceNavigation({session,activeOrg,isAdmin,hasPermission,pathname,collapsed,mobile,inboxCount,taskCount,unreadTaskCount,onNavigate,onSignOut}: NavigationProps) {
${body}
}
`);
text=text.slice(0,start)+`  const navigationProps = {
    session, activeOrg, isAdmin, hasPermission: checkPermission, pathname, inboxCount,
    taskCount: taskCountData?.count ?? 0, unreadTaskCount: taskCountData?.unread ?? 0,
    onNavigate: () => setMobileNavOpen(false), onSignOut: signOut,
  };
`+text.slice(end);
text=text.replace('{navigation(false)}','<WorkspaceNavigation {...navigationProps} mobile={false} collapsed={sidebarCollapsed} />').replace('{navigation(true)}','<WorkspaceNavigation {...navigationProps} mobile collapsed={false} />');
// Preserve the existing OrgLogo import API for callers.
text+='\nexport { OrgLogo } from "./org-logo";\n';
const ast=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const used=new Set();for(const n of ast.statements)if(!ts.isImportDeclaration(n)){const walk=x=>{if(ts.isIdentifier(x))used.add(x.text);ts.forEachChild(x,walk)};walk(n)}
const imports=ast.statements.filter(ts.isImportDeclaration).flatMap(n=>{const c=n.importClause;if(!c)return[n.getText(ast)];const parts=[];if(c.name&&used.has(c.name.text))parts.push(c.name.text);if(c.namedBindings&&ts.isNamedImports(c.namedBindings)){const found=c.namedBindings.elements.filter(x=>used.has(x.name.text));if(found.length)parts.push('{ '+found.map(x=>x.getText(ast)).join(', ')+' }')}return parts.length?[`import ${c.isTypeOnly?'type ':''}${parts.join(', ')} from ${n.moduleSpecifier.getText(ast)};`]:[]});
const rest=ast.statements.filter(n=>!ts.isImportDeclaration(n)).map(n=>n.getFullText(ast)).join('\n');
writeFileSync(file,imports.join('\n')+'\nimport { NAV } from "./workspace-navigation-items";\nimport { WorkspaceNavigation } from "./workspace-navigation";\n'+rest);
console.log('Extracted shared workspace navigation and logo.');
