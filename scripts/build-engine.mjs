import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
const root=fileURLToPath(new URL('../',import.meta.url))
const read=file=>readFileSync(join(root,file),'utf8').replaceAll('\r\n','\n')
const hash=data=>createHash('sha256').update(data).digest('hex')
const files=['phrases','world-phrases','roles','water-sounds','sounds','audio-water','audio']
const source=files.map(name=>read('src/'+name+'.js')).join('\n;\n')
const code='// HALO Engine · MIT · see LICENSE\nconst core={HaloSamples:{select(){throw Error("Procedural only")}}}\n{\nconst globalThis=core,module=undefined\n;'+source+'\n}\n'+read('sdk/performance.mjs')
if(Buffer.byteLength(code)>1048576) throw Error('SDK exceeds size budget')
const {capabilities}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))
const out=join(root,'artifacts','halo-engine')
mkdirSync(out,{recursive:true})
const license=read('LICENSE')
writeFileSync(join(out,'halo-engine.mjs'),code)
writeFileSync(join(out,'LICENSE'),license)
writeFileSync(join(out,'manifest.json'),JSON.stringify({...capabilities,files,sha256:hash(code),licenseSha256:hash(license)},null,2)+'\n')
console.log(out,Buffer.byteLength(code))

