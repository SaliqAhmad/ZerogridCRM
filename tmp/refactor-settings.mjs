import ts from 'typescript';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const file='src/routes/_authenticated/settings.tsx';
const text=readFileSync(file,'utf8');
const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const imports=source.statements.filter(ts.isImportDeclaration);
const name=n=>ts.isFunctionDeclaration(n)?n.name?.text:ts.isVariableStatement(n)?n.declarationList.declarations[0]?.name.getText(source):'';
const declarations=source.statements.filter(n=>!ts.isImportDeclaration(n));
function relevantImports(body){
 const ast=ts.createSourceFile('body.tsx',body,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const names=new Set();function walk(n){if(ts.isIdentifier(n))names.add(n.text);ts.forEachChild(n,walk)}walk(ast);
 return imports.flatMap(n=>{
  const c=n.importClause;if(!c)return [n.getText(source)];
  const parts=[];if(c.name&&names.has(c.name.text))parts.push(c.name.text);
  const bindings=c.namedBindings;
  if(bindings&&ts.isNamedImports(bindings)){const used=bindings.elements.filter(e=>names.has(e.name.text));if(used.length)parts.push('{ '+used.map(e=>e.getText(source)).join(', ')+' }')}
  else if(bindings&&names.has(bindings.name.text))parts.push(bindings.getText(source));
  return parts.length?[`import ${c.isTypeOnly?'type ':''}${parts.join(', ')} from ${n.moduleSpecifier.getText(source)};`]:[];
 }).join('\n');
}
const groups={
 'roles-manager':['ROLE_EDITOR_MODULES','RolesManager','CreateRoleDialog','EditRoleDialog'],
 'audit-log':['ACTION_LABELS','describe','AuditLog'],
 'workflow-settings-manager':['ColorPresetSelector','WorkflowSettingsManager'],
};
mkdirSync('src/components/app/settings',{recursive:true});
for(const [path,names]of Object.entries(groups)){
 const component={ 'roles-manager':'RolesManager','audit-log':'AuditLog','workflow-settings-manager':'WorkflowSettingsManager'}[path];
 const nodes=declarations.filter(n=>names.includes(name(n)));
 const body=nodes.map(n=>n.getFullText(source)).join('\n').replace(`function ${component}(`,`export function ${component}(`);
 writeFileSync(`src/components/app/settings/${path}.tsx`,relevantImports(body)+'\n\n'+body+'\n');
}
const removed=new Set(Object.values(groups).flat());
const body=declarations.filter(n=>!removed.has(name(n))).map(n=>n.getFullText(source)).join('\n');
writeFileSync(file,relevantImports(body)+'\n'+Object.entries(groups).map(([path,names])=>`import { ${names.find(n=>['RolesManager','AuditLog','WorkflowSettingsManager'].includes(n))} } from "@/components/app/settings/${path}";`).join('\n')+'\n'+body+'\n');
console.log('Extracted Settings components without editing their function bodies.');
