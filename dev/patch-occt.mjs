#!/usr/bin/env node
// Rebuilds editor/vendor/occt/replicad_single.js from the original glue of replicad-opencascadejs 1.2.1 (licenses/original/).
//
// Why: Orca's plugin frames forbid dynamic code evaluation ('unsafe-eval'; only 'wasm-unsafe-eval' is allowed). The Emscripten "embind" glue
// builds two kinds of wrapper functions with `new Function(...)` (craftInvokerFunction and the emval method caller). This patch replaces both with
// closures that do exactly what the generated functions did, so no string is ever evaluated. The WebAssembly file (replicad_single.wasm, which holds
// all of OpenCascade) is NOT touched (it is only gzip-compressed). The patched file stays LGPL-2.1 (see THIRD_PARTY_NOTICES.md).
//
//   node dev/patch-occt.mjs          writes the patched file;   node dev/patch-occt.mjs --check   verifies it is up to date
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'licenses', 'original', 'replicad_single-1.2.1.js')
const out = join(root, 'editor', 'vendor', 'occt', 'replicad_single.js')

export const BANNER =
  '/* replicad-opencascadejs 1.2.1 glue (LGPL-2.1), MODIFIED on 2026-11-21: embind no longer calls the Function constructor (two places; Orca forbids unsafe-eval).\n' +
  '   Rebuilt from licenses/original/replicad_single-1.2.1.js by dev/patch-occt.mjs. The .wasm file is unmodified (only gzip-compressed). */\n'

// Place 1, the invoker of every bound C++ function: from `e=b.length-2;n=[];l=["fn"];` (where the generated source starts to be assembled)
// to the call of `new Function`. The replacement does what the generated function does: wire `this` and each argument, call the invoker with
// (fn, this?, args...), release temporaries (a destructor stack, or each type's own destructor), unwire the result.
const A1_START = 'e=b.length-2;n=[];l=["fn"];'
const A1_END = 'b=(new Function(q,n+"}\\n"))(...d);'
const R1 =
  'var $pNA=b.length-2,$pHT=k,$pDS=m,$pRET=c,$pV=d.slice(),$pBL=b.length,$pDT=[];' +
  'if(!$pDS){for(var $pz=$pHT?1:2;$pz<$pBL;++$pz)if(b[$pz].lb!==null)$pDT.push($pz)}' +
  'b=function(...$pA){var $pds=$pDS?[]:null,$ptw;if($pHT)$ptw=$pV[6]($pds,this);var $paw=[];' +
  'for(var $pi=0;$pi<$pNA;++$pi)$paw[$pi]=$pV[7+$pi]($pds,$pA[$pi]);' +
  'var $prv=$pHT?$pV[2]($pV[3],$ptw,...$paw):$pV[2]($pV[3],...$paw);' +
  'if($pDS)$pV[4]($pds);else for(var $pj=0;$pj<$pDT.length;++$pj){var $pk=$pDT[$pj];$pV[7+$pNA+$pj]($pk===1?$ptw:$paw[$pk-2])}' +
  'if($pRET)return $pV[5]($prv)};'

// Place 2, the emval method callers (val::call / val::new_ ...). The arguments are converted before the receiver is looked up here, the original
// does it the other way round; that cannot be seen, because val::call keeps the handle alive while its arguments are converted. From `a=g.map((m,l)=>{var n=\`argFromPtr...` to the call of `new Function`.
const A2_START = 'var h={toValue:Z};a=g.map((m,l)=>{var n=`argFromPtr${l}`;h[n]=m;'
const A2_END = 'c=(new Function(Object.keys(h),k))(...Object.values(h));'
const R2 =
  'var $pAF=g,$pCASE=c,$pRET2=!b.yc,$pRW=e;' +
  'c=function($ph,$pmn,$pdr,$pargs){var $pvals=$pAF.map(($pf,$pi)=>$pf($pargs+($pi?$pi*8:0)));var $pr;' +
  'switch($pCASE){case 0:$pr=Z($ph)(...$pvals);break;case 2:$pr=new (Z($ph))(...$pvals);break;case 3:$pr=$pvals.length?$pvals[$pvals.length-1]:void 0;break;case 1:$pr=Z($ph)[jd($pmn)](...$pvals);break}' +
  'if($pRET2)return gd($pRW,$pdr,$pr)};'

function replaceRange(text, start, end, replacement) {
  const i = text.indexOf(start)
  if (i < 0 || text.indexOf(start, i + 1) >= 0) throw new Error('the expected start (exactly once) is not in the original file: ' + start.slice(0, 60))
  const j = text.indexOf(end, i)
  if (j < 0 || text.indexOf(end, j + 1) >= 0) throw new Error('the expected end (exactly once) is not in the original file: ' + end.slice(0, 60))
  return text.slice(0, i) + replacement + text.slice(j + end.length)
}

export function patch(original) {
  return BANNER + replaceRange(replaceRange(original, A1_START, A1_END, R1), A2_START, A2_END, R2)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const patched = patch(readFileSync(src, 'utf8'))
  if (process.argv.includes('--check')) {
    const same = readFileSync(out, 'utf8') === patched
    console.log(same ? 'up to date' : 'OUT OF DATE: run node dev/patch-occt.mjs')
    process.exit(same ? 0 : 1)
  }
  writeFileSync(out, patched)
  console.log('wrote', out)
}
