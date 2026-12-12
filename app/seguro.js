/* CR1E.Collab · limpeza de dados que chegam do banco.
   Tudo o que outra pessoa escreveu passa por aqui antes de aparecer na tela, no app e no painel:
   - texto: < > e " viram ‹ › ”, para ninguém conseguir injetar código numa página (XSS);
   - imagens: só fotos de verdade (data:image/png|jpeg|webp|gif em base64, ou https);
   - links: só http(s) e mailto, nunca "javascript:".
   Campos que o app só coloca em caixas de texto (value) ficam como estão. */
(() => {
  const IMG = new Set(['img', 'avatar', 'cover', 'image', 'foto']);
  const IMG_LIST = new Set(['fotos']);
  const URL_KEYS = new Set(['u', 'url', 'link', 'href']);
  const RAW = new Set(['doc']);
  const okImg = (s) => /^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=\s]+$/.test(s) || /^https:\/\/[^\s"'<>()\\]+$/i.test(s);
  const okUrl = (s) => /^(https?:\/\/|mailto:)[^\s"'<>\\]+$/i.test(s);
  const txt = (s) => s.replace(/</g, '‹').replace(/>/g, '›').replace(/"/g, '”').replace(/`/g, 'ˋ');
  const plain = (v) => v && typeof v === 'object' && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
  function limpa(v, key, parent) {
    if (typeof v === 'string') {
      if (IMG.has(key) || IMG_LIST.has(parent)) return v === '' || okImg(v) ? v : '';
      if (URL_KEYS.has(key)) return v === '' || okUrl(v) ? v : '';
      if (RAW.has(key)) return v;
      return txt(v);
    }
    if (Array.isArray(v)) return v.map((x) => limpa(x, '', key));
    if (plain(v)) { const o = {}; for (const k of Object.keys(v)) { if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue; o[k] = limpa(v[k], k, key); } return o; }
    return v; /* números, datas do Firestore (Timestamp) etc. */
  }
  Object.defineProperty(window, 'CR1E_LIMPA', { value: (v) => limpa(v, '', ''), writable: false, configurable: false });
})();
