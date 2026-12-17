// Run after the source banks change. This emits IDs only, never patient data.
import {build} from 'esbuild'
import {writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const base=fileURLToPath(new URL('../src',import.meta.url))
const result=await build({stdin:{contents:`
 import {getMinimalPairTrials} from './data/minimalPairsBank'
 import {TRAINING_PHOTO_BANK} from './data/photoBank'
 export const keys={'minimal-pairs':getMinimalPairTrials().map(t=>t.pair.id),'photo-naming':TRAINING_PHOTO_BANK.map(t=>t.id)}
`,resolveDir:base},bundle:true,write:false,format:'esm',alias:{'@':base},loader:{'.jpg':'empty','.png':'empty','.webp':'empty'},define:{'import.meta.env.DEV':'false'},drop:['console']})
const {keys}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const values=Object.entries(keys).flatMap(([slug,ids])=>[...new Set(ids)].sort().map(id=>{
 if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id))throw Error(id)
 return "('"+slug+"','"+id+"')"
}))
writeFileSync(new URL('./catalog.sql',import.meta.url),'insert into ns_communities.catalog(exercise,item_key) values\n'+values.join(',\n')+';\n')
