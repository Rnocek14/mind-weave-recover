import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../src',import.meta.url))
const [bundle]=(await build({entryPoints:[fileURLToPath(new URL('./entry.js',import.meta.url))],loader:{'.jpg':'dataurl','.png':'dataurl','.webp':'dataurl'},alias:{'@/hooks/useTextToSpeech':fileURLToPath(new URL('./speech-stop.js',import.meta.url)),'@/contexts/KidsModeContext':fileURLToPath(new URL('./adult.js',import.meta.url)),'@/integrations/supabase/client':fileURLToPath(new URL('./no-client.js',import.meta.url)),'@':root},bundle:true,write:false,format:'iife',globalName:'Planner',minify:true,legalComments:'inline',define:{'import.meta.env.DEV':'false','window.localStorage':'null','process.env.NODE_ENV':'"production"'},drop:['console']})).outputFiles
const html=readFileSync(new URL('./lesson-template.html',import.meta.url),'utf8')
const result=html.replace("import * as Planner from './planner.js'",()=>bundle.text.replace(/<\/script/gi,'<\\/script'))
writeFileSync(process.argv[2]||'Communities-Preview.html',result)
