// URL-level guard for the operator-selected ordinary (persistent) selected chat service mode.
// This cannot inspect account-level chat mode; the native host repeats this check.
export function isSelectedProviderTemporaryChatAddress(value) {
  try {
    const url = new URL(value);
    return ["chatgpt.com", "www.chatgpt.com", "chat.openai.com"].includes(url.hostname)
      && [...url.searchParams.keys()].some(key => /^temporary[-_]?chat$/i.test(key));
  } catch { return false; }
}

export function resolveBrowserAddress(value) {
  const input=value.trim();
  if(!input)return null;

  const local=/^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?=[:/?#]|$)/i;
  const host=/^(?:[^\s/:?#]+\.[^\s/:?#]+|\[[\da-f:]+\])(?=[:/?#]|$)/i;
  const explicit=/^https?:\/\//i.test(input);
  const localAddress=local.test(input);
  const hostAddress=host.test(input);
  if(explicit||localAddress||hostAddress){
    try{
      const address=new URL(explicit?input:`${localAddress?"http":"https"}://${input}`);
      return address.username||address.password||isSelectedProviderTemporaryChatAddress(address.href)?null:address.href;
    }catch{return null;}
  }
  // Never turn a disallowed protocol or a credential-bearing address into a query.
  if(/^[a-z][a-z\d+.-]*:/i.test(input)||input.includes("://"))return null;
  const search=new URL("https://www.bing.com/search");
  search.searchParams.set("q",input);
  return search.href;
}

// The main chat tab is protected from address-bar navigation away from
// selected chat service. Supporting tabs remain ordinary web pages.
export function shouldOpenSupportingTab(activeTab,address){
 if(activeTab!=="main")return false;
 try{
  const u=new URL(address);
  return !["chatgpt.com","www.chatgpt.com","chat.openai.com"].includes(u.hostname);
 }catch{return true;}
}
