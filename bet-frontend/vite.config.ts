import { defineConfig } from 'vite';

// The browser talks to /api; Vite forwards the same path to the API service.
const proxy = {
  '/api': {
    target: 'http://127.0.0.1:8765',
    changeOrigin: true,
  },
};

export default defineConfig({ plugins:[reviewLocations()], server: { proxy }, preview: { proxy } });
import ts from 'typescript'

// Only static locations are attached. Never expose source text or absolute paths.
function reviewLocations() {
  return {
    name: 'review-locations',
    enforce: 'pre' as const,
    transform(code:string,id:string) {
      const file=id.replaceAll('\\','/').split('/src/').pop()
      if(!file || file===id || !/\.[jt]sx$/.test(file) || id.includes('node_modules') || file.startsWith('review/'))return
      const root=ts.createSourceFile(file,code,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX)
      const edits:{at:number,line:number,component:string}[]=[]
      function visit(n:ts.Node){
        if((ts.isJsxSelfClosingElement(n)||ts.isJsxOpeningElement(n)) && /^[a-z]/.test(n.tagName.getText(root))){
          let component='',node:ts.Node|undefined=n.parent
          while(node){
            if((ts.isFunctionDeclaration(node)||ts.isVariableDeclaration(node)||ts.isClassDeclaration(node))&&node.name&&ts.isIdentifier(node.name)&&/^[A-Z]/.test(node.name.text)){
              component=node.name.text
              break
            }
            node=node.parent
          }
          edits.push({component,at:n.tagName.end,line:root.getLineAndCharacterOfPosition(n.getStart(root)).line+1})
        }
        ts.forEachChild(n,visit)
      }
      visit(root)
      for(const {at,line,component} of edits.reverse())code=code.slice(0,at)+' data-review-src="'+file+':'+line+'"'+(component?' data-review-component="'+component+'"':'')+code.slice(at)
      return {code,map:null}
    }
  }
}
