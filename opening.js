// The UI can run while the rest of the document is still streaming.
// Wait only for data at the tail. Keep standalone files as recovery paths.
export async function openingBytes(id, fallback) {
  if (document.readyState === 'loading') {
    await new Promise(resolve => document.addEventListener('DOMContentLoaded',resolve,{once:true}));
  }
  const block = document.getElementById(id);
  if (block) {
    try {
      const text = block.textContent;
      const bytes = Uint8Array.fromBase64
        ? Uint8Array.fromBase64(text)
        : Uint8Array.from(atob(text), c => c.charCodeAt(0));
      if (bytes.length === Number(block.dataset.size)) return bytes.buffer;
    } catch { /* Retry via the standalone resource. */ }
    finally { block.remove(); }
  }
  return fallback();
}
