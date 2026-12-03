/* Package the single production Companion for Helium. Legacy desktop consumers are unchanged. */
import {mkdir,readFile,copyFile,writeFile} from "node:fs/promises";
import {resolve,dirname,join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const canonical=join(root,"apps/desktop/browser-extension/chatgpt-composer");
const output=join(root,"artifacts/runtime/helium-companion");
export function heliumManifest(input){
 const entry=input?.content_scripts?.[0];
 const assets=[...(entry?.js??[]),...(entry?.css??[])];
 const validAsset=path=>typeof path==="string"&&/^companion\/[a-z][a-z0-9-]*\.(js|css)$/.test(path);
 if(input?.manifest_version!==3||input?.content_scripts?.length!==1||
    input?.host_permissions?.join()!=="https://chatgpt.com/*"||
    input?.permissions?.length!==0||
    !input.content_scripts[0].js?.includes("companion/history-visibility.js")||
    !input.content_scripts[0].js?.includes("companion/toolbar.js")||
    input.action||input.options_page||input.background||
    input.name!=="LazyPrompting Companion"||
    entry?.matches?.length!==1||entry.matches[0]!=="https://chatgpt.com/*"||
    entry.run_at!=="document_start"||entry.all_frames!==false||
    !Array.isArray(entry.js)||!Array.isArray(entry.css)||
    entry.js.some(path=>!path.endsWith(".js"))||entry.css.some(path=>!path.endsWith(".css"))||
    assets.some(path=>!validAsset(path))||new Set(assets).size!==assets.length||
    input.externally_connectable||input.optional_permissions?.length||input.optional_host_permissions?.length)
  throw Error("HELIUM_CANONICAL_MANIFEST_REQUIRED");
 // One Helium output; legacy bundled WebView2 source manifest stays unchanged.
 return {...input,incognito:"not_allowed",
  optional_permissions:["nativeMessaging"],
  background:{service_worker:"companion/native-worker.mjs",type:"module"},
  action:{default_popup:"companion/pairing.html"},
  content_scripts:[{...entry,js:[...entry.js,"companion/native-session.js"]}]
 };
}
export async function packageHelium(){
 const manifest=heliumManifest(JSON.parse(await readFile(join(canonical,"manifest.json"),"utf8")));
 await mkdir(dirname(output),{recursive:true});
 await mkdir(output); // no silent replacement of an existing package
 await mkdir(join(output,"companion"));
 const files=[...manifest.content_scripts[0].js,...manifest.content_scripts[0].css,
  manifest.background.service_worker,manifest.action.default_popup,
  "companion/native-peer.mjs","companion/native-trust.mjs","companion/pairing.mjs",
  "companion/wake.html","companion/wake.mjs"];
 for(const path of files)await copyFile(join(canonical,path),join(output,path));
 await writeFile(join(output,"manifest.json"),JSON.stringify(manifest,null,2)+"\n");
 return output;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
 packageHelium().then(folder=>console.log("Helium unpacked extension: "+folder))
 .catch(error=>{console.error("Packaging stopped: "+error.message);process.exitCode=1;});

