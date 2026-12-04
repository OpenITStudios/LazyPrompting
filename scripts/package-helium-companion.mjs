/* Package the single production Companion for Helium. Legacy desktop consumers are unchanged. */
import {randomBytes} from "node:crypto";
import {mkdir,readFile,copyFile,writeFile,rm} from "node:fs/promises";
import {resolve,dirname,join,win32} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const canonical=join(root,"apps/desktop/browser-extension/chatgpt-composer");
const output=join(root,"artifacts/runtime/helium-companion");
export function heliumManifest(input){
 const entry=input?.content_scripts?.[0];
 const assets=Array.isArray(entry?.js)&&Array.isArray(entry?.css)?[...entry.js,...entry.css]:[];
 const validAsset=path=>typeof path==="string"&&/^companion\/[a-z][a-z0-9-]*\.(js|css)$/.test(path);
 if(input?.manifest_version!==3||input?.content_scripts?.length!==1||
    !Array.isArray(input.host_permissions)||input.host_permissions.length!==1||
    input.host_permissions[0]!=="https://chatgpt.com/*"||
    !Array.isArray(input.permissions)||input.permissions.length!==0||
    !Array.isArray(entry?.js)||!Array.isArray(entry?.css)||
    Object.keys(input).some(key=>!["manifest_version","name","version","description","permissions","host_permissions","content_scripts"].includes(key))||
    Object.keys(entry).some(key=>!["matches","js","css","run_at","all_frames"].includes(key))||
    !input.content_scripts[0].js?.includes("companion/history-visibility.js")||
    !input.content_scripts[0].js?.includes("companion/toolbar.js")||
    input.name!=="LazyPrompting Companion"||
    entry?.matches?.length!==1||entry.matches[0]!=="https://chatgpt.com/*"||
    entry.run_at!=="document_start"||entry.all_frames!==false||
    assets.some(path=>!validAsset(path))||new Set(assets).size!==assets.length||
    entry.js.some(path=>!path.endsWith(".js"))||entry.css.some(path=>!path.endsWith(".css"))||
    assets.includes("companion/native-session.js"))
  throw Error("HELIUM_CANONICAL_MANIFEST_REQUIRED");
 // One Helium output; legacy bundled WebView2 source manifest stays unchanged.
 return {...input,incognito:"not_allowed",
  optional_permissions:["nativeMessaging"],
  background:{service_worker:"companion/native-worker.mjs",type:"module"},
  action:{default_popup:"companion/pairing.html"},
  content_scripts:[{...entry,js:[...entry.js,"companion/native-session.js"]}]
 };
}
// Draft the host manifest from explicit installer/operator inputs only.
// No registry, browser profile, extension permissions or credential access.
export function nativeHostManifest(executable,extensionId){
 if(typeof executable!=="string"||!/^[A-Za-z]:[\\/]/.test(executable)||
    /[<>:"|?*\x00-\x1f]/.test(executable.slice(2))||
    win32.basename(executable).toLowerCase()!=="lazyprompting-desktop.exe")
  throw Error("HELIUM_HOST_EXECUTABLE_PATH_REQUIRED");
 if(typeof extensionId!=="string"||!/^[a-p]{32}$/.test(extensionId))
  throw Error("HELIUM_EXTENSION_ID_REQUIRED");
 return {name:"com.openitstudios.lazyprompting",
  description:"LazyPrompting metadata relay",path:win32.normalize(executable),
  type:"stdio",allowed_origins:[`chrome-extension://${extensionId}/`]};
}
export async function packageHelium({sourceDir=canonical,outputDir=output}={}){
 const manifest=heliumManifest(JSON.parse(await readFile(join(sourceDir,"manifest.json"),"utf8")));
 const files=[...manifest.content_scripts[0].js,...manifest.content_scripts[0].css,
  manifest.background.service_worker,manifest.action.default_popup,
  "companion/native-peer.mjs","companion/pairing.mjs",
  "companion/wake.html","companion/wake.mjs"];
 await mkdir(dirname(outputDir),{recursive:true});
 // Exclusive ownership: never enter cleanup if an output already exists.
 await mkdir(outputDir);
 try{
  await mkdir(join(outputDir,"companion"));
  for(const path of files)await copyFile(join(sourceDir,path),join(outputDir,path));
  // The local package is an installation credential. Never publish it.
  const key=randomBytes(32);
  try{
   await writeFile(join(outputDir,"companion/native-install-key.bin"),key,{flag:"wx",mode:0o600});
  }finally{key.fill(0);}
  // Publish the loadable manifest only after all assets are copied.
  await writeFile(join(outputDir,"manifest.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx"});
  return outputDir;
 }catch(error){
  try{await rm(outputDir,{recursive:true,force:true});}
  catch(cleanup){throw new AggregateError([error,cleanup],"HELIUM_PACKAGE_CLEANUP_FAILED: "+outputDir);}
  throw error;
 }
}
async function main(args){
 if(args.length===3&&args[0]==="--native-host-manifest"){
  console.log(JSON.stringify(nativeHostManifest(args[1],args[2]),null,2));
  return;
 }
 if(args.length!==0)throw Error("HELIUM_PACKAGE_ARGUMENTS_INVALID");
 console.log("Helium unpacked extension: "+await packageHelium());
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
 main(process.argv.slice(2))
 .catch(error=>{console.error("Packaging stopped: "+error.message);process.exitCode=1;});

