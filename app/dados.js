/* CR1E.Collab · versão de teste
   Login (Firebase Authentication), dados da rede (Firestore) e envios para o Drive da CR1E.Coisas (Apps Script).
   As chaves abaixo são públicas por natureza: quem protege os dados são as regras do Firestore e a checagem de login no script do Drive. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, updateProfile, signOut, deleteUser, EmailAuthProvider, reauthenticateWithCredential } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, collection, addDoc, onSnapshot, query, orderBy, limit, updateDoc, deleteDoc, arrayUnion, arrayRemove, serverTimestamp, where, getDocs, increment } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const FIREBASE_CONFIG = window.CR1E_CONFIG?.firebase;
/* dados de outras pessoas passam pela limpeza de seguro.js antes de chegar na tela */
const L = (v) => (window.CR1E_LIMPA ? window.CR1E_LIMPA(v) : v);
const DRIVE_URL = window.CR1E_CONFIG?.drive || '';

if (!FIREBASE_CONFIG) throw new Error('CR1E.Collab: configuração do Firebase ausente');
const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
auth.languageCode = 'pt-BR';
const db = getFirestore(app);

const MSG = {
  'auth/email-already-in-use': 'Já existe uma conta com esse e-mail. Toque em "Já tenho senha" para entrar.',
  'auth/user-disabled': 'O CR1E.Collab está fora do ar por enquanto. Tente de novo mais tarde.',
  'auth/invalid-email': 'Esse e-mail não parece válido.',
  'auth/weak-password': 'A senha precisa ter 8 caracteres ou mais, com pelo menos um número.',
  'auth/password-does-not-meet-requirements': 'A senha precisa ter 8 caracteres ou mais, com pelo menos um número.',
  'auth/missing-password': 'Escreva a sua senha.',
  'auth/invalid-credential': 'E-mail ou senha não conferem.',
  'auth/wrong-password': 'E-mail ou senha não conferem.',
  'auth/user-not-found': 'Não encontramos uma conta com esse e-mail.',
  'auth/too-many-requests': 'Muitas tentativas. Espere alguns minutos e tente de novo.',
  'auth/network-request-failed': 'Sem conexão. Verifique a internet e tente de novo.',
};
const msg = (err) => MSG[err && err.code] || 'Algo deu errado. Tente de novo em instantes.';

/* fotos para a rede: a maior resolução que cabe no limite do banco (o original vai para o Drive) */
const shrink = (dataUrl, max = 1280, cap = 225000) => new Promise((ok) => {
  if (!dataUrl) return ok('');
  if (dataUrl.length <= cap) return ok(dataUrl);
  const im = new Image();
  im.onload = () => { const c = document.createElement('canvas'); let dim = max, q = .86, d = '';
    for (let n = 0; n < 12; n++) { const m = Math.min(1, dim / Math.max(im.naturalWidth, im.naturalHeight)); c.width = Math.round(im.naturalWidth * m); c.height = Math.round(im.naturalHeight * m); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); d = c.toDataURL('image/jpeg', q); if (d.length <= cap) break; if (q > .7) q -= .06; else dim = Math.round(dim * .86); }
    ok(d); };
  im.onerror = () => ok(''); im.src = dataUrl;
});

/* envio para o Drive: texto vai para a planilha, arquivos para a pasta da pessoa */
async function drive(type, data, files = []) {
  if (!DRIVE_URL || !auth.currentUser) return false;
  try {
    const idToken = await auth.currentUser.getIdToken();
    const r = await fetch(DRIVE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ idToken, type, data, files }) });
    const j = await r.json().catch(() => ({}));
    return !!j.ok;
  } catch (e) { return false; }
}
const fileOf = (name, dataUrl) => dataUrl ? { name, mime: 'image/jpeg', b64: dataUrl.split(',')[1] } : null;

/* perfil público (sem e-mail) */
const pub = (S) => ({ hd: S.hd || '', name: S.name, role: S.realRole || S.role, sk: S.sk, hb: S.hb, want: S.want, cvBio: S.cvBio || '', cv: S.cv || [], links: S.links || [], uf: S.uf || '', cid: S.cid || '', caps: (S.caps || []).map((c) => String(c || '').slice(0, 120)), conns: [...(S.follow || [])], follow: [...(S.follow || [])], chats: [...(S.chats || [])], done: true, updated: serverTimestamp() });

let unsub = [];
const A = {
  msg,
  user: () => auth.currentUser,
  async signUp(name, email, pass) {
    if (window.CR1E_CONFIG && window.CR1E_CONFIG.inscricoes === false) { const e = new Error('inscrições fechadas'); e.code = 'cr1e/fechado'; throw e; }
    const c = await createUserWithEmailAndPassword(auth, email, pass);
    await updateProfile(c.user, { displayName: name }).catch(() => {});
    await sendEmailVerification(c.user, { url: location.origin + '/app/' }).catch(() => {});
    await setDoc(doc(db, 'private', c.user.uid), { email, name, created: serverTimestamp() }, { merge: true }).catch(() => {});
    return c.user;
  },
  async signIn(email, pass) {
    const c = await signInWithEmailAndPassword(auth, email, pass);
    return A.loadProfile(c.user.uid);
  },
  async loadProfile(uid) {
    const s = await getDoc(doc(db, 'profiles', uid || auth.currentUser.uid));
    return s.exists() ? (uid && auth.currentUser && uid !== auth.currentUser.uid ? L(s.data()) : s.data()) : null;
  },
  /* estado do app (estúdio, salvos, candidaturas, briefings…): fica na conta para ser o mesmo no celular e no computador */
  async loadState(uid) {
    try { const s = await getDoc(doc(db, 'private', uid || auth.currentUser.uid)); return s.exists() ? (s.data().app || null) : null; } catch (e) { console.warn('estado: leitura', e && e.code); return null; }
  },
  async saveState(st) { const u = auth.currentUser; if (!u) return; await setDoc(doc(db, 'private', u.uid), { app: st, appAt: serverTimestamp() }, { merge: true }); },
  /* banco de sugestões: palavras novas do cadastro (opção Outro) para virar categoria */
  sugestao: (S, tipo, valor) => addDoc(collection(db, 'sugestoes'), { tipo, valor, uid: auth.currentUser ? auth.currentUser.uid : '', nome: S.name || '', perfil: S.realRole || S.role || '', ts: serverTimestamp() }),
  reset: (email) => sendPasswordResetEmail(auth, email),
  /* exclui a conta: confirma a senha, apaga perfil, dados privados e publicações, e por fim o acesso */
  async deleteAccount(pass) {
    const u = auth.currentUser; if (!u) throw new Error('sem-login');
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, pass));
    unsub.forEach((f) => f()); unsub = [];
    try { const ps = await getDocs(query(collection(db, 'posts'), where('uid', '==', u.uid))); await Promise.all(ps.docs.map((x) => deleteDoc(x.ref).catch(() => {}))); } catch (e) {}
    await deleteDoc(doc(db, 'profiles', u.uid)).catch(() => {});
    await deleteDoc(doc(db, 'private', u.uid)).catch(() => {});
    await deleteUser(u);
  },
  async logout() { unsub.forEach((u) => u()); unsub = []; await signOut(auth); },
  /* salva o perfil na rede e manda o registro para o Drive */
  async saveProfile(S, event) {
    const u = auth.currentUser; if (!u) return;
    /* o perfil inteiro precisa caber em 1 MB no Firestore: 3 fotos de até ~225 KB, capa ~170 KB, avatar ~50 KB */
    const avatar = await shrink(S.avatar, 560, 50000), fotos = await Promise.all((S.fotos || []).map((f) => shrink(f, 1280, 225000))); const cover = await shrink(S.cover, 1400, 170000);
    await setDoc(doc(db, 'profiles', u.uid), { ...pub(S), avatar, fotos, cover, ...(event === 'cadastro' ? { created: serverTimestamp(), consent: true } : {}) }, { merge: true });
    if (event) {
      const files = event === 'cadastro' || event === 'fotos' ? [fileOf('perfil.jpg', S.avatar), fileOf('capa.jpg', S.cover), ...(S.fotos || []).map((f, i) => fileOf(`trabalho-${i + 1}.jpg`, f))].filter(Boolean) : [];
      drive(event === 'cadastro' ? 'Cadastros' : 'Perfis', { evento: event, nome: S.name, perfil: S.realRole || S.role, cidade: [S.cid, S.uf].filter(Boolean).join(', '), areas_habilidades: (S.role === 'empresa' ? S.want : S.sk).join(', '), gostos: (S.hb || []).join(', '), bio: S.cvBio || '', curriculo: (S.cv || []).map((c) => `${c.a} · ${c.t} · ${c.o}`).join(' | '), links: (S.links || []).map((l) => `${l.n}: ${l.u}`).join(' | ') }, files);
    }
  },
  drive,
  /* rede: perfis, mural e fórum de quem está no teste */
  listen(hooks) {
    unsub.forEach((u) => u()); unsub = [];
    unsub.push(onSnapshot(query(collection(db, 'profiles'), limit(300)), (snap) => {
      const me = auth.currentUser && auth.currentUser.uid;
      hooks.profiles(snap.docs.filter((d) => d.id !== me).map((d) => ({ ...L(d.data()), uid: d.id })));
    }, (er) => { console.warn('perfis', er && er.code); hooks.profiles(null); }));
    unsub.push(onSnapshot(query(collection(db, 'posts'), orderBy('ts', 'desc'), limit(100)), (snap) => hooks.posts(snap.docs.map((d) => ({ ...L(d.data()), id: d.id }))), () => {}));
    unsub.push(onSnapshot(query(collection(db, 'forum'), orderBy('ts', 'desc'), limit(100)), (snap) => hooks.forum(snap.docs.map((d) => ({ ...L(d.data()), id: d.id }))), () => {}));
    if (hooks.collabs) unsub.push(onSnapshot(query(collection(db, 'collabs'), orderBy('ts', 'desc'), limit(200)), (snap) => hooks.collabs(snap.docs.map((d) => ({ ...L(d.data()), id: d.id }))), () => hooks.collabs(null)));
  },
  async post(S, t, img) {
    const u = auth.currentUser; await addDoc(collection(db, 'posts'), { uid: u.uid, name: S.name, t, img: img || '', likes: [], reposts: [], replies: [], ts: serverTimestamp() });
    drive('Mural', { nome: S.name, texto: t });
  },
  togglePost: (id, field, on) => updateDoc(doc(db, 'posts', id), { [field]: on ? arrayUnion(auth.currentUser.uid) : arrayRemove(auth.currentUser.uid) }),
  async replyPost(S, id, t) {
    const u = auth.currentUser; await updateDoc(doc(db, 'posts', id), { replies: arrayUnion({ uid: u.uid, name: S.name, t, at: Date.now() }) });
    drive('Mural', { nome: S.name, resposta: t, publicacao: id });
  },
  delPost: (id) => deleteDoc(doc(db, 'posts', id)),
  resendVerify: () => auth.currentUser ? sendEmailVerification(auth.currentUser, { url: location.origin + '/app/' }) : Promise.resolve(),
  async topic(S, cat, t, m) {
    const u = auth.currentUser; await addDoc(collection(db, 'forum'), { uid: u.uid, cat, t, msgs: [{ uid: u.uid, name: S.name, t: m, at: Date.now() }], ts: serverTimestamp() });
    drive('Fórum', { nome: S.name, categoria: cat, assunto: t, mensagem: m });
  },
  async reply(S, id, t, topicTitle) {
    const u = auth.currentUser; await updateDoc(doc(db, 'forum', id), { msgs: arrayUnion({ uid: u.uid, name: S.name, t, at: Date.now() }) });
    drive('Fórum', { nome: S.name, assunto: topicTitle || id, resposta: t });
  },
  /* conversa entre dois contatos */
  /* collabs: grupos para criar junto (coleção "collabs") */
  async collabNew(S, c) {
    const u = auth.currentUser; const names = { [u.uid]: S.name }; (c.people || []).forEach((p) => { names[p.uid] = p.name; });
    const r = await addDoc(collection(db, 'collabs'), { uid: u.uid, t: c.t, kind: c.kind, d: c.d || '', open: c.open !== false, members: [u.uid, ...(c.join || [])], invites: (c.invite || []).filter((x) => x !== u.uid), names, msgs: [], tasks: [], doc: c.doc || '', docBy: '', edital: c.edital || null, from: c.from || '', ts: serverTimestamp() });
    drive('Collabs', { nome: S.name, collab: c.t, tipo: c.kind }); return r.id;
  },
  collabUpd: (id, patch) => updateDoc(doc(db, 'collabs', id), patch),
  collabMsg: (S, id, t) => updateDoc(doc(db, 'collabs', id), { msgs: arrayUnion({ uid: auth.currentUser.uid, name: S.name, t, at: Date.now() }) }),
  collabJoin: (S, id) => updateDoc(doc(db, 'collabs', id), { members: arrayUnion(auth.currentUser.uid), invites: arrayRemove(auth.currentUser.uid), ['names.' + auth.currentUser.uid]: S.name }),
  collabLeave: (id) => updateDoc(doc(db, 'collabs', id), { members: arrayRemove(auth.currentUser.uid), invites: arrayRemove(auth.currentUser.uid) }),
  collabInvite: (id, p) => updateDoc(doc(db, 'collabs', id), { invites: arrayUnion(p.uid), ['names.' + p.uid]: p.name }),
  collabDel: (id) => deleteDoc(doc(db, 'collabs', id)),
  chatId: (a, b) => [a, b].sort().join('_'),
  listenChat(otherUid, cb) {
    const u = auth.currentUser; if (!u || !otherUid) return () => {};
    return onSnapshot(doc(db, 'chats', A.chatId(u.uid, otherUid)), (s) => cb(s.exists() ? (L(s.data()).msgs || []) : []), () => cb([]));
  },
  async sendChat(S, otherUid, t, img) {
    const u = auth.currentUser, id = A.chatId(u.uid, otherUid), m = { uid: u.uid, name: S.name, t: t || '', at: Date.now() }; if (img) m.img = img;
    await setDoc(doc(db, 'chats', id), { members: [u.uid, otherUid].sort(), msgs: arrayUnion(m) }, { merge: true });
  },
};
window.CR1E_AUTH = A;

/* registro de acesso (para o painel de administração): e-mail, último acesso, quantas vezes e tipo de aparelho */
let touched = '';
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
onAuthStateChanged(auth, (u) => {
  if (!u || touched === u.uid) return; touched = u.uid;
  const dev = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) ? 'celular' : 'computador';
  setDoc(doc(db, 'private', u.uid), { email: u.email || '', lastAt: serverTimestamp(), visits: increment(1), dev, days: arrayUnion(hoje()) }, { merge: true }).catch(() => {});
  trView();
});

/* uso por pessoa (só para o painel de administração): páginas abertas, tempo com o app aberto e o caminho da última visita.
   Acumula em memória e grava no máximo a cada minuto, ou quando o app sai da tela. */
const TR = { v: {}, s: 0, t: {}, cur: '', path: [] };
const trAdd = (k) => { if (!/^[a-z_]{2,40}$/.test(k)) return; TR.v[k] = (TR.v[k] || 0) + 1; TR.cur = k; TR.path.push(k); if (TR.path.length > 30) TR.path.shift(); };
function trView() { trAdd((location.hash.slice(1) || 'inicio').split(/[?&]/)[0]); }
window.CR1E_TRACK = (k) => trAdd(String(k || '').toLowerCase());
addEventListener('hashchange', trView);
setInterval(() => { if (document.visibilityState === 'visible' && auth.currentUser) { TR.s += 15; if (TR.cur) TR.t[TR.cur] = (TR.t[TR.cur] || 0) + 15; } }, 15000);
async function trFlush() {
  const u = auth.currentUser; if (!u) return; const v = TR.v, s = TR.s, tm = TR.t; if (!Object.keys(v).length && !s) return; TR.v = {}; TR.s = 0; TR.t = {};
  const views = {}, time = {}; Object.entries(v).forEach(([k, n]) => { views[k] = increment(n); }); Object.entries(tm).forEach(([k, n]) => { time[k] = increment(n); });
  try { await setDoc(doc(db, 'private', u.uid), { stats: { views, time, secs: increment(s) }, lastPath: TR.path.slice(-15), lastAt: serverTimestamp(), days: arrayUnion(hoje()) }, { merge: true }); }
  catch (e) { Object.entries(v).forEach(([k, n]) => { TR.v[k] = (TR.v[k] || 0) + n; }); Object.entries(tm).forEach(([k, n]) => { TR.t[k] = (TR.t[k] || 0) + n; }); TR.s += s; }
}
setInterval(trFlush, 60000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') trFlush(); });
addEventListener('pagehide', () => { trFlush(); });

/* sessão: quem já entrou antes volta direto para o app */
let first = true;
onAuthStateChanged(auth, async (u) => {
  if (!first) return; first = false;
  let prof = null, state = null;
  if (u) { try { prof = await A.loadProfile(u.uid); } catch (e) { console.warn('perfil: leitura', e && e.code); } state = await A.loadState(u.uid); }
  window.__cr1eResolve && window.__cr1eResolve({ A, user: u, prof, state });
});
